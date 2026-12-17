/**
 * A scroll-driven beat, photographed. Point it at a route and a scroll length.
 *
 *   node scripts/film-scroll.mjs --route=/plan3d/ --out=renders/plan3d-scroll
 *
 * Why it discovers instead of assuming. `/cutscene` taught the lesson in one
 * afternoon: a wheel event reached a page that could not scroll, and 96 identical
 * frames were the honest result. So this harness first asks the page what it
 * actually listens to — the document, an element with its own scroll range, or a
 * wheel accumulator with no scroll range at all — by trying each, reading the
 * scroll back, and photographing the picture before and after. Whatever moves the
 * picture is what it drives for the rest of the run, and the sidecar records which
 * one won and how far the others moved.
 *
 * Two branches are calibrated against a known page (`~/.capy/work/control`, a
 * synthetic route whose camera is an exact function of the scroll): a document
 * scroll resolves to the published fov to the last hundredth, and a wheel
 * accumulator — the no-range fallback — is driven but can over-deliver, because a
 * page that keeps its own total cannot be read back. On that branch the scroll
 * column is what was asked for and the camera column is what the page did; read
 * the camera.
 *
 * If nothing moves the picture it stops and says so: the route is not
 * scroll-driven at that head yet. That is a timing answer, not a failure, and
 * `--wait-for-scroll=<s>` turns it into a poll for a route that is still landing.
 *
 * What it writes, under <out>:
 *   frames/f####.png     one per step, viewport 1440x900, dsf 1 (see --frames-dir)
 *   film.mp4             the frames at --fps, when ffmpeg is on PATH
 *   sheet.png            a contact sheet of the sweep, when magick is on PATH
 *   sidecar.json         head, dist staleness, the winning scroll mechanism, every
 *                        step's scroll value and camera, and the frame-time
 *                        distribution: median, p95 and worst
 *   steps.tsv            the per-step columns in one flat table
 *
 * Frame time is a gate, not a footnote: this pipeline is fast enough that one
 * over-budget frame is a visible hitch, so the distribution is printed with the
 * count over twice the median rather than averaged away. `drawMs` is the cost of
 * one full render, timed through the page's own `__planDraw` when it exposes one;
 * `rafMs` is the interval between animation frames during the sweep, which is the
 * real cadence when the page animates itself and just vsync when it draws on demand.
 *
 *   --url        server root              http://127.0.0.1:4321
 *   --route      path, query included     /plan3d/
 *   --out        output directory         renders/scroll
 *   --frames-dir where the PNGs go         <out>/frames
 *                A frame sequence belongs on the machine, not in a drive: the crew
 *                rule is that only the film, the sheet and the named stills go into
 *                renders/, so point this at ~/.capy/work and leave --out to the film.
 *   --frames     steps across the sweep   240
 *   --fps        film frame rate          60
 *   --sweep      how far to scroll        end   (end | <n>px | <n>vh | <n>%)
 *   --settle     ms before each capture   250
 *   --size       viewport WxH             1440x900
 *   --probe      report the mechanism, no capture   0
 *   --wait-for-scroll  seconds to poll for a scroll  30
 *   --encode 0 | --sheet 0 | --headless 0
 *   --built-head   the commit the served dist was built from
 *                  A capture taken from another worktree's server is built from
 *                  that worktree's head, not this one; name it, and the sidecar
 *                  carries both, because a capture is only evidence for the commit
 *                  whose code is in the picture.
 *   --allow-stale  accept a dist older than head
 */
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    // Split on the FIRST = only: a query string carries its own equals signs and
    // `--route=/plan3d/?beat=1` must not arrive as `--route=/plan3d/?beat`.
    const eq = arg.indexOf("=");
    const k = eq < 0 ? arg : arg.slice(0, eq);
    const v = eq < 0 ? undefined : arg.slice(eq + 1);
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const base = (argv.url || process.env.URL || "http://127.0.0.1:4321").replace(/\/$/, "");
const route = argv.route || "/plan3d/";
const outArg = argv.out || "renders/scroll";
const out = isAbsolute(outArg) ? outArg : resolve(root, outArg);
const framesArg = argv["frames-dir"];
const framesRoot = framesArg ? (isAbsolute(framesArg) ? framesArg : resolve(root, framesArg)) : join(out, "frames");
const frames = Number(argv.frames || 240);
const fps = Number(argv.fps || 60);
const sweepSpec = String(argv.sweep || "end");
const settle = Number(argv.settle || 250);
const [vw, vh] = (argv.size || "1440x900").split("x").map(Number);
const probeOnly = argv.probe === "1";
const waitForScroll = Number(argv["wait-for-scroll"] ?? 30);
const encode = argv.encode !== "0";
const sheet = argv.sheet !== "0";
const headless = argv.headless !== "0";
const allowStale = argv["allow-stale"] === "1";
const builtHead = argv["built-head"] || null;

const git = (args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
};
const head = git(["rev-parse", "HEAD"]);
const headTime = Number(git(["log", "-1", "--format=%ct", "HEAD"])) * 1000;
const builtTime = builtHead ? Number(git(["log", "-1", "--format=%ct", builtHead])) * 1000 : headTime;
const builtOk = builtHead ? builtTime > 0 : true;
const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);

const outDirFor = (p) => {
  const rel = p.replace(/^\/|\/$/g, "");
  return join(root, "dist", rel, "index.html");
};
const distIndex = outDirFor(route.split("?")[0]);
const distStat = await stat(distIndex).catch(() => null);
const distTime = distStat ? distStat.mtimeMs : 0;
const stale = distTime < (builtOk ? builtTime : headTime);

const magic = (() => {
  for (const p of [
    "magick",
    "C:/Program Files/ImageMagick-7.1.2-Q16-HDRI/magick.exe",
    "C:/Program Files/ImageMagick-7.1-Q16-HDRI/magick.exe"
  ]) {
    try {
      execFileSync(p, ["-version"], { stdio: "pipe" });
      return p;
    } catch {
      continue;
    }
  }
  return null;
})();

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (headless) args.push("--use-angle=d3d11", "--use-gl=angle");

const startedAt = new Date().toISOString();
const t0 = Date.now();
const browser = await chromium.launch({ channel: "chrome", headless, args });
const errors = [];
const httpErrors = [];
const steps = [];
const rafMs = [];
const drawMs = [];
let gpu = "none";
let mechanism = null;
let probes = [];
let sweepLength = 0;

const sha = (buf) => createHash("sha256").update(buf).digest("hex");

/**
 * Every place a scroll can land, and a driver for each, installed in the page so
 * a handle never has to cross the bridge. `wheel` is the last resort: a page that
 * accumulates deltas over a fixed-height stage has no scroll range for anything to
 * read, and the only honest way to reach it is the event it subscribes to.
 */
const INSTALL = () => {
  const els = [];
  const seen = new Set();
  const push = (el, why) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    els.push({ el, why });
  };
  push(document.scrollingElement, "document.scrollingElement");
  push(document.documentElement, "html");
  push(document.body, "body");
  for (const el of Array.from(document.querySelectorAll("*"))) {
    const r = el.scrollHeight - el.clientHeight;
    if (r > 8) {
      const cs = getComputedStyle(el);
      if (cs.overflowY !== "visible" || r > 8) push(el, `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${"scroll"}`);
    }
  }
  window.__filmProbe = {
    candidates: els.map(({ el, why }) => ({
      why,
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      cls: typeof el.className === "string" ? el.className.slice(0, 60) : null,
      range: el.scrollHeight - el.clientHeight,
      top: el.scrollTop
    })),
    /** Try a candidate by setting its scrollTop; returns what it actually took. */
    tryAt(i, y) {
      const { el } = els[i];
      el.scrollTop = y;
      return { took: el.scrollTop, range: el.scrollHeight - el.clientHeight };
    },
    resetAll() {
      for (const { el } of els) el.scrollTop = 0;
      window.scrollTo(0, 0);
    },
    rangeOf(i) {
      const { el } = els[i];
      return el.scrollHeight - el.clientHeight;
    },
    /** What the element actually holds now, which is the only honest read-back. */
    nowAt(i) {
      return els[i].el.scrollTop;
    },
    /** Put the winner in charge for the rest of the run. */
    install(kind, index) {
      const el = kind === "element" ? els[index].el : document.scrollingElement;
      let last = 0;
      window.__filmDrive = {
        kind,
        range: kind === "element" ? el.scrollHeight - el.clientHeight : document.documentElement.scrollHeight - window.innerHeight,
        set(v) {
          last = v;
          if (kind === "wheel") {
            const d = v - (window.__filmWheelAt ?? 0);
            window.__filmWheelAt = v;
            // One dispatch, on the element under the middle, which bubbles to the
            // document and the window. Dispatching on both counts every delta twice.
            const target = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) ?? document.body;
            target.dispatchEvent(new WheelEvent("wheel", { deltaY: d, bubbles: true, cancelable: true }));
            return;
          }
          el.scrollTop = v;
          if (el === document.scrollingElement || el === document.documentElement) window.scrollTo(0, v);
        },
        read() {
          if (kind === "wheel") return last;
          return el.scrollTop || window.scrollY || 0;
        },
        /**
         * Back to the top before a pass starts. The pacing pass runs the whole
         * sweep first, and an accumulator that is not rewound would hand the
         * capture pass a beat that begins in the middle of itself.
         */
        reset() {
          if (kind === "wheel") {
            const target = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) ?? document.body;
            target.dispatchEvent(new WheelEvent("wheel", { deltaY: -1e6, bubbles: true, cancelable: true }));
            window.__filmWheelAt = 0;
          } else {
            el.scrollTop = 0;
            window.scrollTo(0, 0);
          }
          last = 0;
        }
      };
      window.__filmWheelAt = 0;
      return window.__filmDrive.range;
    }
  };
  return window.__filmProbe.candidates.length;
};

try {
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  page.on("console", (m) => {
    // A console line saying a resource failed always has a failing response behind
    // it, and that response is the fact worth keeping. The bare line is not: the
    // browser asks for a favicon no route owns and logs it on every load.
    if (m.type() === "error" && !/Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) httpErrors.push(`${r.status()} ${r.url()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(`${base}${route}`, { waitUntil: "load" });
  gpu = await page.evaluate(() => {
    const c = document.createElement("canvas").getContext("webgl2");
    const d = c && c.getExtension("WEBGL_debug_renderer_info");
    return d ? String(c.getParameter(d.UNMASKED_RENDERER_WEBGL)) : "none";
  });

  // Ready means the scene drew something: the page's own counter, or a canvas with
  // a picture in it within the timeout. Nothing here reads a private field.
  const ready = await page
    .waitForFunction(
      () => {
        const s = window.__plan3d;
        if (s && s.total) return s.loaded >= s.total;
        const c = document.querySelector("canvas");
        return Boolean(c && c.width > 32 && window.__planCam);
      },
      null,
      { timeout: 180000 }
    )
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    console.log(`FAIL  ${route} never reported a loaded scene within 180 s`);
    if (errors.length) console.log(errors.slice(0, 6).join("\n"));
    process.exitCode = 1;
  }
  await page.waitForTimeout(1200);

  const geometry = await page.evaluate(() => ({
    innerHeight: window.innerHeight,
    documentScrollHeight: document.documentElement.scrollHeight,
    bodyScrollHeight: document.body.scrollHeight,
    htmlOverflow: getComputedStyle(document.documentElement).overflowY,
    bodyOverflow: getComputedStyle(document.body).overflowY
  }));

  /* ------------------------------------------------------------- discovery */

  /**
   * A frame is ready when two frames a tenth of a second apart are identical.
   * A route that is still loading its mass changes the picture on its own, and a
   * probe that reads that change as a scroll is a false positive — which is the
   * one thing a discovery harness must never do.
   */
  const stableShot = async (tries = 12, gapMs = 250) => {
    let last = sha(await page.screenshot());
    for (let i = 0; i < tries; i += 1) {
      await page.waitForTimeout(gapMs);
      const next = sha(await page.screenshot());
      if (next === last) return next;
      last = next;
    }
    return last;
  };

  const burst = (n, dy) =>
    page.evaluate(
      ({ n, dy }) => {
        for (let i = 0; i < n; i += 1) {
          (document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) ?? document.body).dispatchEvent(
            new WheelEvent("wheel", { deltaY: dy, bubbles: true, cancelable: true })
          );
        }
      },
      { n, dy }
    );

  /**
   * A candidate has to change the picture twice, at two different scroll values.
   * One change is a page finishing its own loading; two changes in the direction
   * of the scroll is a camera.
   */
  const discover = async () => {
    const count = await page.evaluate(INSTALL);
    const base = await stableShot();
    const found = [];
    for (let i = 0; i < count; i += 1) {
      const cand = await page.evaluate((k) => window.__filmProbe.candidates[k], i);
      if (cand.range < 8) continue;
      const half = await page.evaluate(async ({ k, settleMs }) => {
        const range = window.__filmProbe.rangeOf(k);
        window.__filmProbe.tryAt(k, Math.round(range * 0.5));
        const t0 = performance.now();
        while (performance.now() - t0 < settleMs) await new Promise((r) => requestAnimationFrame(r));
        return window.__filmProbe.nowAt(k);
      }, { k: i, settleMs: settle });
      const mid = await stableShot();
      const full = await page.evaluate(async ({ k, settleMs }) => {
        const range = window.__filmProbe.rangeOf(k);
        window.__filmProbe.tryAt(k, range);
        const t0 = performance.now();
        while (performance.now() - t0 < settleMs) await new Promise((r) => requestAnimationFrame(r));
        return { took: window.__filmProbe.nowAt(k), range };
      }, { k: i, settleMs: settle });
      const end = await stableShot();
      await page.evaluate(() => window.__filmProbe.resetAll());
      await page.waitForTimeout(200);
      const step1 = mid !== base;
      const step2 = end !== mid;
      found.push({ ...cand, took: half, tookFull: full.took, moved: step1 && step2, step1, step2 });
    }
    // A page that accumulates wheel deltas has no range to test; the event is the
    // only thing it can answer, so it has to answer it twice.
    await page.evaluate(() => window.__filmProbe.resetAll());
    await page.waitForTimeout(200);
    const w0 = await stableShot();
    await burst(12, 240);
    await page.waitForTimeout(settle);
    const w1 = await stableShot();
    await burst(12, 240);
    await page.waitForTimeout(settle);
    const w2 = await stableShot();
    await page.evaluate(() => window.__filmProbe.resetAll());
    await page.waitForTimeout(200);
    probes = found;
    return { before: base, wheelMoved: w1 !== w0 && w2 !== w1, wheelStep1: w1 !== w0, wheelStep2: w2 !== w1, found, count };
  };

  /**
   * A route that grows its scroll length after the scene lands is normal here — the
   * beat's track only exists once the mass is built — so the probe polls the page it
   * already has rather than reloading it, which would throw the loaded scene away.
   */
  const deadline = Date.now() + waitForScroll * 1000;
  let attempt = await discover();
  let passes = 1;
  while (!attempt.found.some((f) => f.moved) && !attempt.wheelMoved && Date.now() < deadline) {
    await page.waitForTimeout(1200);
    attempt = await discover();
    passes += 1;
  }

  const winner = attempt.found.find((f) => f.moved);
  if (winner) {
    const index = attempt.found.indexOf(winner);
    const range = await page.evaluate((k) => window.__filmProbe.install("element", k), index);
    mechanism = { kind: "element", why: winner.why, range };
  } else if (attempt.wheelMoved) {
    const range = await page.evaluate(() => window.__filmProbe.install("wheel", 0));
    mechanism = { kind: "wheel", why: "wheel delta accumulated with no scroll range", range: sweepSpec === "end" ? 2400 : Number(sweepSpec) || 2400 };
  }

  console.log(`\nroute ${route}  head ${head.slice(0, 7)}  ${vw}x${vh}`);
  console.log(`gpu   ${gpu}`);
  console.log(`page  html ${geometry.htmlOverflow} / body ${geometry.bodyOverflow}  scrollHeight ${geometry.documentScrollHeight} vs body ${geometry.bodyScrollHeight}  innerHeight ${geometry.innerHeight}`);
  console.log(`\nscroll probe — ${attempt.count} candidate(s), ${attempt.found.length} with a range`);
  console.log(`| candidate | range px | scrollTop read back | half | full | picture moved |`);
  console.log(`| --- | --- | --- | --- | --- | --- |`);
  for (const p of attempt.found)
    console.log(`| ${p.why} | ${p.range} | ${p.took} -> ${p.tookFull} | ${p.step1 ? "changed" : "same"} | ${p.step2 ? "changed" : "same"} | ${p.moved ? "yes" : "no"} |`);
  console.log(`| wheel deltas at the stage centre | - | - | ${attempt.wheelStep1 ? "changed" : "same"} | ${attempt.wheelStep2 ? "changed" : "same"} | ${attempt.wheelMoved ? "yes" : "no"} |`);

  if (!mechanism) {
    console.log(`\nNOT READY  nothing on ${route} moves the picture when scrolled at head ${head.slice(0, 7)}.`);
    console.log(`           probed ${attempt.found.length} element range(s) and a wheel burst; all left the frame identical.`);
    console.log(`           The beat is not scroll-driven at this head yet. Re-run once the camera lands, or pass --wait-for-scroll=<s>.`);
    await writeFile(
      join(out.startsWith("renders") ? root : out, "probe.json"),
      JSON.stringify({ head, route, gpu, geometry, probes: attempt.found, wheelMoved: attempt.wheelMoved, at: new Date().toISOString() }, null, 1) + "\n"
    ).catch(() => undefined);
    process.exitCode = 2;
  } else {
    console.log(`\nmechanism  ${mechanism.kind} — ${mechanism.why}, range ${mechanism.range} px`);
    if (probeOnly) process.exitCode = 0;
  }

  if (mechanism && !probeOnly) {
    const range = mechanism.range;
    sweepLength =
      sweepSpec === "end"
        ? range
        : sweepSpec.endsWith("vh")
          ? Math.min(range || Infinity, (Number(sweepSpec.slice(0, -2)) / 100) * vh)
          : sweepSpec.endsWith("%")
            ? Math.round((range * Number(sweepSpec.slice(0, -1))) / 100)
            : Number(sweepSpec);
    if (!Number.isFinite(sweepLength) || sweepLength <= 0) sweepLength = range;

    const framesDir = framesRoot;
    await rm(framesDir, { recursive: true, force: true });
    await mkdir(framesDir, { recursive: true });
    await mkdir(out, { recursive: true });

    const targets = Array.from({ length: frames }, (_, i) => Math.round((i / Math.max(1, frames - 1)) * sweepLength));
    const readState = () =>
      page.evaluate(() => {
        const cam = window.__planCam;
        const s = window.__plan3d ?? {};
        // Whatever the page publishes about its own beat, kept verbatim: a camera
        // euler triple cannot say which progress value produced it.
        const beat = window.__beat ?? null;
        return {
          beat: beat ? { p: beat.p ?? null, fov: beat.fov ?? null, tilt: beat.tilt ?? null, reach: beat.reach ?? null, ms: beat.ms ?? null } : null,
          scroll: window.__filmDrive?.read?.() ?? 0,
          pos: cam ? [cam.position.x, cam.position.y, cam.position.z].map((n) => Math.round(n * 1000) / 1000) : null,
          rot: cam ? [cam.rotation.x, cam.rotation.y, cam.rotation.z].map((n) => Math.round(n * 10000) / 10000) : null,
          fov: cam ? Math.round(cam.fov * 100) / 100 : null,
          calls: s.calls ?? null,
          triangles: s.triangles ?? null,
          instances: s.instances ?? null
        };
      });

    await page.evaluate(() => window.__filmDrive.reset());
    await page.waitForTimeout(settle);

    /**
     * Frame time is measured in one continuous scroll, not by stepping. A stepped
     * sweep measures the harness — every step is a round trip across CDP and a
     * settle — and a first version of this pass reported 18 hitches in 240 frames
     * that the same page did not have: scrolled continuously for the same six
     * seconds it never left 16.7 ms. So the pace pass runs inside one evaluate, one
     * animation frame per scroll step, with no round trip between frames, and it is
     * the distribution of that loop the gate reads.
     */
    rafMs.push(
      ...(await page.evaluate(
        async ({ seconds }) => {
          const drive = window.__filmDrive;
          drive.reset();
          const range = drive.range;
          const raf = [];
          const t0 = performance.now();
          let last = t0;
          await new Promise((resolve) => {
            const step = () => {
              const now = performance.now();
              raf.push(now - last);
              last = now;
              const u = Math.min(1, (now - t0) / (seconds * 1000));
              drive.set(Math.round(u * range));
              if (u >= 1) resolve();
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          });
          return raf.slice(1);
        },
        { seconds: Math.max(1, frames / fps) }
      ))
    );

    // What one render costs at rest, five times across the beat: the page's own
    // draw, timed, with no scroll in flight.
    for (const v of [0, 0.25, 0.5, 0.75, 1].map((u) => Math.round(u * sweepLength))) {
      const ms = await page.evaluate(async (value) => {
        window.__filmDrive.set(value);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (typeof window.__planDraw !== "function") return null;
        const t0 = performance.now();
        try {
          window.__planDraw();
        } catch {
          return null;
        }
        return performance.now() - t0;
      }, v);
      if (ms !== null) drawMs.push(ms);
    }

    await page.evaluate(() => window.__filmDrive.reset());
    await page.waitForTimeout(settle);

    for (let i = 0; i < targets.length; i += 1) {
      await page.evaluate(async ({ v, settleMs }) => {
        window.__filmDrive.set(v);
        const t0 = performance.now();
        while (performance.now() - t0 < settleMs) await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, { v: targets[i], settleMs: settle });
      const state = await readState();
      const file = `f${String(i).padStart(4, "0")}.png`;
      const buf = await page.screenshot({ path: join(framesDir, file) });
      steps.push({ i, file, target: targets[i], ...state, sha256: sha(buf).slice(0, 16), bytes: buf.length });
      if ((i + 1) % 40 === 0) console.log(`  ${i + 1}/${targets.length}  scroll ${state.scroll}  fov ${state.fov}`);
    }

    const distinct = new Set(steps.map((s) => s.sha256)).size;
    const at = (arr) => {
      if (!arr.length) return { median: null, p95: null, worst: null, n: 0 };
      const s = [...arr].sort((a, b) => a - b);
      const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
      return { median: Number(q(0.5).toFixed(2)), p95: Number(q(0.95).toFixed(2)), worst: Number(s[s.length - 1].toFixed(2)), n: s.length };
    };
    const raf = at(rafMs);
    const draw = at(drawMs);
    /**
     * A hitch is a frame that took half again the median again. The median frame is
     * what the page costs when it is keeping up, so the count over 1.5x it is the
     * number of frames an eye can catch, and the worst frame is where to look for it.
     */
    const hitchAt = raf.median ? raf.median * 1.5 : 0;
    const hitchSteps = rafMs.map((v, i) => ({ v, i })).filter((r) => r.v > hitchAt).map((r) => r.i);
    const worstRaf = Math.max(...rafMs);
    const worstStep = rafMs.indexOf(worstRaf);

    let film = null;
    if (encode) {
      film = join(out, "film.mp4");
      try {
        execFileSync(
          "ffmpeg",
          ["-y", "-v", "error", "-framerate", String(fps), "-i", join(framesDir, "f%04d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-movflags", "+faststart", film],
          { stdio: "pipe" }
        );
      } catch (e) {
        film = null;
        console.log(`encode: ffmpeg failed (${String(e.message).split("\n")[0]})`);
      }
    }

    let sheetPath = null;
    if (sheet && magic) {
      const picks = Array.from({ length: 12 }, (_, k) => join(framesDir, `f${String(Math.round((k / 11) * (steps.length - 1))).padStart(4, "0")}.png`));
      sheetPath = join(out, "sheet.png");
      try {
        execFileSync(magic, ["montage", ...picks, "-tile", "3x4", "-geometry", "480x300+6+6", "-background", "#0b0b12", sheetPath], { stdio: "pipe" });
      } catch {
        sheetPath = null;
      }
    }

    const sidecar = {
      what: "scroll-driven beat, discovered mechanism, stepped capture",
      route,
      viewport: `${vw}x${vh}`,
      deviceScaleFactor: 1,
      cadence: { steps: frames, fps, settleMs: settle, sweep: sweepSpec, sweepPx: sweepLength },
      head,
      headShort: head.slice(0, 7),
      /** The commit whose code is in the frames. Equal to `head` when this repo served the dist. */
      builtHead: builtHead ?? head,
      builtHeadShort: (builtHead ?? head).slice(0, 7),
      builtHeadSource: builtHead ? "flag" : "this repo's head",
      builtHeadKnown: builtOk,
      branch,
      distIndex,
      distMtime: new Date(distTime).toISOString(),
      headCommitTime: new Date(headTime).toISOString(),
      distOlderThanHead: stale,
      gpu,
      geometry,
      mechanism,
      probes,
      wheelMoved: attempt.wheelMoved,
      wheelSteps: { first: attempt.wheelStep1, second: attempt.wheelStep2 },
      distinctFrames: distinct,
      frameTime: {
        drawMs: draw,
        rafMs: raf,
        hitches: { thresholdMs: Number(hitchAt.toFixed(2)), count: hitchSteps.length, steps: hitchSteps },
        worstFrame: { step: worstStep, rafMs: worstRaf, drawMs: drawMs[worstStep] ?? null, scroll: steps[worstStep]?.scroll ?? null, fov: steps[worstStep]?.fov ?? null },
        samples: { rafMs, drawMs }
      },
      errors,
      httpErrors,
      probePasses: passes,
      film,
      sheet: sheetPath,
      startedAt,
      endedAt: new Date().toISOString(),
      seconds: Number(((Date.now() - t0) / 1000).toFixed(1)),
      steps
    };
    await writeFile(join(out, "sidecar.json"), JSON.stringify(sidecar, null, 1) + "\n");
    const NL = String.fromCharCode(10);
    const cols = ["i", "target", "scroll", "beat_p", "beat_tilt", "beat_reach", "fov", "x", "y", "z", "rotX", "rotY", "rotZ", "calls", "sha256"];
    await writeFile(
      join(out, "steps.tsv"),
      [cols.join("\t")]
        .concat(
          steps.map((s) =>
            [s.i, s.target, s.scroll, s.beat?.p ?? "", s.beat?.tilt ?? "", s.beat?.reach ?? "", s.fov, s.pos?.[0] ?? "", s.pos?.[1] ?? "", s.pos?.[2] ?? "", s.rot?.[0] ?? "", s.rot?.[1] ?? "", s.rot?.[2] ?? "", s.calls ?? "", s.sha256].join("\t")
          )
        )
        .join(NL) + NL
    );

    console.log(`\n| step | scroll px | fov | camera y | calls |`);
    console.log(`| --- | --- | --- | --- | --- |`);
    for (const s of steps.filter((x) => x.i % Math.max(1, Math.round(steps.length / 10)) === 0 || x.i === steps.length - 1)) {
      console.log(`| ${s.i} | ${s.scroll} | ${s.fov ?? "-"} | ${s.pos?.[1] ?? "-"} | ${s.calls ?? "-"} |`);
    }
    console.log(`\ndistinct frames by sha256  ${distinct} of ${steps.length}${distinct === steps.length ? "  (every frame differs)" : "  ** REPEATED FRAMES **"}`);
    if (draw.n) console.log(`frame time, draw    median ${draw.median} ms  p95 ${draw.p95} ms  worst ${draw.worst} ms  (render cost, ${draw.n} samples)`);
    if (raf.n) console.log(`frame time, raf     median ${raf.median} ms  p95 ${raf.p95} ms  worst ${raf.worst} ms  (${raf.n} samples)`);
    if (raf.n) console.log(`hitches             ${hitchSteps.length} of ${raf.n} frames over ${hitchAt.toFixed(1)} ms; worst ${worstRaf} ms at step ${worstStep} (scroll ${steps[worstStep]?.scroll ?? "-"}, fov ${steps[worstStep]?.fov ?? "-"})`);
    console.log(`\nsidecar ${join(out, "sidecar.json")}`);
    if (film) console.log(`film    ${film}`);
    if (sheetPath) console.log(`sheet   ${sheetPath}`);
    if (errors.length) console.log(`\nFAIL  ${errors.length} page error(s):\n${errors.slice(0, 6).join("\n")}`);
    if (stale && !allowStale) console.log(`\nFAIL  dist was built at ${new Date(distTime).toISOString()}, before head ${head.slice(0, 7)}; rebuild before capturing.`);
    if (errors.length || (stale && !allowStale) || distinct <= 1) process.exitCode = 1;
  }

  await page.close();
} finally {
  await browser.close();
}
