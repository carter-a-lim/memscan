/**
 * The fishbowl's four measurements, taken rather than asserted.
 *
 *   node scripts/fishbowl-gates.mjs --url=http://127.0.0.1:4322
 *   node scripts/fishbowl-gates.mjs --only=five --frame=1824
 *
 * Against the built dist (`npm run build`, then `npm run preview` — this script
 * never starts a server), in four parts:
 *
 *   1 gate7   the descent's m2 stations (2.3 / 47 / 380 m) on `/`: the leading
 *             accent hue's ownership. Delegated to `scripts/gates.mjs` and
 *             parsed from its gate 7 line — the measure already exists and is
 *             the one the head's reference numbers were taken with.
 *   2 five    the five-in-frame proof at a cutscene frame: each tower rendered
 *             alone (twice, so a capture that loses a tower to a load race is
 *             not believed), none rendered twice as the null test, and all five
 *             as the cross-check; a per-tower diff against the none-capture and
 *             one annotated PNG.
 *   3 calls   draw calls and fps at the film's four settled stations at three
 *             sizes, after a full walk, read from `window.__cutscene` the way
 *             `scripts/shoot-cutscene.mjs` reads it.
 *   4 heroes  `scripts/blender/check-heroes.mjs`, bytes and triangles per hero,
 *             against the milestone's 180 KiB cap.
 *
 * Isolation is the shipped flag, not a harness trick: `HeroModels` reads
 * `?hero=<slug>` and renders that one tower, `?hero=none` renders no hero
 * geometry at all. Both are fetched through `window.__heroes.ready`, because
 * the towers arrive on an idle callback after `__cutscene.ready` and a step
 * taken earlier photographs a frame with no towers in it — 101 calls where 107
 * are due. That race is what `scripts/fishbowl-shot.mjs` exists to avoid and
 * what this script waits out.
 *
 * One consequence, stated because it moves pixels: `massMaterial` reads each
 * merged mesh's own bounding box for the contact AO band and the parapet cap,
 * so with four towers gone the kept tower's mass shading is computed against
 * its own box rather than the family's — an unavoidable consequence of
 * filtering the slot list before the bake, which is what the flag does. The
 * diff therefore measures "this tower, alone" against "no hero geometry at
 * all", which is what it is labelled as.
 *
 * One Chrome at a time: the GPU is shared, so every capture in this script is
 * sequential and each page is closed before the next opens.
 *
 * Output goes outside the repository by default: `~/.capy/work/fishbowl-measure`
 * holds `measure.md`, the PNGs and `measure.json`. Nothing here is a repo
 * artefact; the script is.
 */
import { chromium } from "playwright";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const run = promisify(execFile);

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    const [k, v] = arg.split("=");
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const base = (argv.url || process.env.URL || "http://127.0.0.1:4322").replace(/\/$/, "");
const out = argv.out || join(homedir(), ".capy", "work", "fishbowl-measure");
const only = new Set((argv.only || "gate7,five,calls,heroes").split(",").map((s) => s.trim()));
const shots = join(out, "png");
const sizes = (argv.size || "1440x900,768x1024,390x844").split(",").map((s) => s.split("x").map(Number));
const [W, H] = (argv.frameSize || "1440x900").split("x").map(Number);

/**
 * The head's readings, carried here so the table prints both sides and a
 * difference that needs saying is visible in the run's own output.
 */
const HEAD = {
  gate7: { "2.3": 2.91, "47": 6.14, "380": 2.63 },
  calls: { 1440: [170, 86, 145, 147], 768: [158, 74, 117, 145], 390: [156, 74, 115, 143] },
  fps: 60,
  heroKiB: 180
};

const STATIONS = [
  { name: "roof", frame: 156 },
  { name: "fall", frame: 900 },
  { name: "crash", frame: 1537 },
  { name: "street", frame: 1824 }
];
/** The tilt-up ends at u = 0.45 of the 2.6 s street move: frame 1739 is the fishbowl. */
const FISHBOWL = 1739;
const fiveFrames = argv.frame ? [Number(argv.frame)] : [FISHBOWL, 1824];

await mkdir(shots, { recursive: true });

/* ------------------------------------------------------------------ helpers */

const pad = (n) => String(n).padStart(4, "0");
const tOf = (frame) => (frame - 1) / 60;
const twoFrames = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

const launch = () =>
  chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--hide-scrollbars", "--force-device-scale-factor=1", "--use-angle=d3d11", "--use-gl=angle"]
  });

const gpuOf = (page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas").getContext("webgl2");
    const d = c && c.getExtension("WEBGL_debug_renderer_info");
    return d ? String(c.getParameter(d.UNMASKED_RENDERER_WEBGL)) : "none";
  });

/**
 * The descent curve, read as source text rather than imported: importing the
 * island module into the page makes Vite reload it (see `compare-cutscene.mjs`
 * for the same lesson), and this file's numbers are data.
 */
const descentSrc = await readFile(join(root, "src/islands/world/descent.ts"), "utf8");
const altBlock = descentSrc.slice(descentSrc.indexOf("const ALT_KEYS"), descentSrc.indexOf("];", descentSrc.indexOf("const ALT_KEYS")));
const ALT_KEYS = [...altBlock.matchAll(/\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
if (ALT_KEYS.length < 2) throw new Error("could not read ALT_KEYS out of descent.ts");
const altitudeAt = (k) => {
  const t = Math.min(1, Math.max(0, k));
  for (let i = 1; i < ALT_KEYS.length; i += 1) {
    const [k1, y1] = ALT_KEYS[i];
    if (t <= k1) {
      const [k0, y0] = ALT_KEYS[i - 1];
      const f = (t - k0) / (k1 - k0 || 1);
      return Math.exp(Math.log(y0) + (Math.log(y1) - Math.log(y0)) * f);
    }
  }
  return ALT_KEYS[ALT_KEYS.length - 1][1];
};
/** The scroll fraction whose altitude is `alt`: the curve is monotonic. */
const kForAlt = (alt) => {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (altitudeAt(mid) > alt) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

const heroesSrc = JSON.parse(await readFile(join(root, "src/islands/world/heroes.json"), "utf8"));
const SLUGS = heroesSrc.map((s) => s.slug);

/* ------------------------------------------------------- 1. gate 7, descent */

/** Each m2 station of the descent, shot at 1440x900 on `/`, then gated. */
const gate7 = [];
let scrollRepair = null;
async function measureGate7(browser, gpu) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const noise = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForFunction(() => Number(document.documentElement.dataset.frames || 0) > 8, null, { timeout: 45000 });
  await page.waitForTimeout(1200);

  /**
   * The scroll container has to exist before an altitude can be reached, and in
   * this build it does not: `src/pages/ink-gate.astro` carries an unscoped
   * `html, body { height: 100%; overflow: hidden }`, and `cssCodeSplit: false`
   * bundles every page's CSS into one sheet, so the descent's own document
   * cannot scroll on any route. Measured, not assumed: computed `overflow-y` is
   * `hidden` on `html` and `body` and `documentElement.scrollHeight` is exactly
   * the viewport's 900 px before this runs. Restoring the two properties the
   * leak overwrote is the whole repair; the pixels at a given `--k` are the
   * layout's own.
   */
  const repaired = await page.evaluate(() => {
    const before = {
      htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
      scrollHeight: document.documentElement.scrollHeight
    };
    if (before.htmlOverflowY !== "visible" && before.htmlOverflowY !== "auto") {
      document.documentElement.style.overflow = "visible";
      document.documentElement.style.height = "auto";
      document.body.style.overflow = "visible";
      document.body.style.height = "auto";
    }
    return { ...before, after: document.documentElement.scrollHeight };
  });
  if (repaired.htmlOverflowY !== "visible" && repaired.htmlOverflowY !== "auto") {
    console.log(`  scroll container repaired: overflow-y ${repaired.htmlOverflowY}, scrollHeight ${repaired.scrollHeight} -> ${repaired.after}`);
  }

  for (const alt of [380, 47, 2.3]) {
    const k = kForAlt(alt);
    const want = Math.max(1, Math.round(alt));
    await page.evaluate((kk) => {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(0, Math.round(max * kk));
    }, k);
    await page.waitForFunction((w) => Number(document.getElementById("alt-value")?.textContent || 0) === w, want, { timeout: 15000 });
    await page.waitForTimeout(1800);
    await twoFrames(page);
    const read = await page.evaluate(() => ({
      alt: Number(document.getElementById("alt-value")?.textContent || 0),
      k: getComputedStyle(document.documentElement).getPropertyValue("--k").trim(),
      frames: Number(document.documentElement.dataset.frames || 0)
    }));
    if (read.alt !== want) throw new Error(`descent never settled at ${want} m (HUD reads ${read.alt})`);
    const file = `png/descent-${String(alt).replace(".", "p")}m-${W}x${H}.png`;
    await page.screenshot({ path: join(out, file) });
    gate7.push({ alt, k: Number(read.k) || k, hud: read.alt, file, frames: read.frames });
    console.log(`  descent ${String(alt).padStart(5)} m  k ${k.toFixed(4)}  HUD ${read.alt}  ${file}`);
  }
  if (noise.length) console.log(`  descent console:\n  ${noise.slice(0, 6).join("\n  ")}`);
  await page.close();

  // The measure is gates.mjs's, called once over the three frames and parsed.
  const paths = gate7.map((g) => join(out, g.file));
  const { stdout } = await run("node", [join(root, "scripts/gates.mjs"), ...paths], { cwd: root, maxBuffer: 8 << 20 });
  const blocks = stdout.split(/\n(?=\S)/);
  for (const row of gate7) {
    const name = row.file.split("/").pop();
    const block = blocks.find((b) => b.startsWith(name)) ?? "";
    const line = block.split("\n").find((l) => /^\s+7\s/.test(l)) ?? "";
    // "  7  accent owns      PASS  sodium 2.01% vs cyan 0.76% = 2.64x, 2 competing"
    const m = line.match(/(PASS|FAIL)\s+(\w+) ([\d.]+)% vs (\w+|-) ([\d.]+)% = ([\d.]+|Infinity)x, (\d+) competing/);
    if (!m) throw new Error(`gate 7 line unreadable for ${name}:\n${block}`);
    row.verdict = m[1];
    row.lead = { hue: m[2], share: Number(m[3]) };
    row.next = { hue: m[4], share: Number(m[5]) };
    row.ratio = Number(m[6]);
    row.competing = Number(m[7]);
    row.head = HEAD.gate7[String(row.alt)];
    row.delta = row.head ? (row.ratio - row.head) / row.head : null;
    console.log(`  gate 7 ${String(row.alt).padStart(5)} m  ${row.lead.hue} ${row.lead.share.toFixed(2)}% vs ${row.next.hue} ${row.next.share.toFixed(2)}% = ${row.ratio.toFixed(2)}x  (head ${row.head}x)`);
  }
  gate7.gpu = gpu;
  scrollRepair = repaired;
}

/* ------------------------------------------- 2. five in frame, by isolation */

/**
 * One capture of one cutscene frame with a chosen set of hero towers present.
 * `keep` is a slug, or `null` for no hero geometry at all.
 */
async function shootTowers(browser, frame, keep, file) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const noise = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));
  const query = keep === "all" ? "" : `?hero=${keep === null ? "none" : keep}`;
  await page.goto(`${base}/cutscene${query}`, { waitUntil: "load" });
  const ready = await page
    .waitForFunction(() => window.__cutscene?.ready === true, null, { timeout: 60000 })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    await page.close();
    throw new Error(`/cutscene never reported ready (${query || "all"})`);
  }
  /**
   * The heroes arrive on an idle callback after the driver answers, so a step
   * taken as soon as `__cutscene.ready` flips photographs a frame with no
   * towers in it — 101 calls instead of 107, which reads as "this tower draws
   * nothing". `window.__heroes.ready` is the only correct signal; a wall-clock
   * delay is a guess that fails at low fps. This is the same wait
   * `scripts/fishbowl-shot.mjs` makes, and the reason that script exists.
   */
  const heroes = await page
    .waitForFunction(() => window.__heroes?.ready === true, null, { timeout: 60000 })
    .then(() => page.evaluate(() => window.__heroes))
    .catch(() => null);
  if (!heroes) throw new Error(`the hero merge never landed (${query || "all"})`);
  await page.waitForFunction(() => Number(window.__cutscene.fps() || 0) > 0, null, { timeout: 8000 }).catch(() => undefined);
  await page.evaluate(async (t) => {
    window.__cutscene.step(t);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, tOf(frame));
  await page.waitForTimeout(400);
  await twoFrames(page);
  const stats = await page.evaluate(() => ({ calls: window.__cutscene.calls(), tele: window.__cutscene.telemetry(), heroes: window.__heroes }));
  await page.screenshot({ path: join(out, file) });
  await page.close();
  return { file, calls: stats.calls, tele: stats.tele, heroes: stats.heroes, noise };
}

/**
 * Diff each isolation capture against the none-capture, in one page: decode,
 * count, bound, then draw the five boxes and their masks on the none frame.
 */
async function diffAndAnnotate(browser, noneFile, noneRepeat, allFile, isos, labels, png) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  /**
   * The frames are served to the measuring page over a routed origin rather
   * than passed as base64: a dozen 1.5 MB data URLs in one evaluate is past the
   * message limit (it fails as "the source image cannot be decoded" on the
   * last one), and a routed file is a file the page fetched, not a copy of a
   * buffer. CORS is open so the canvas stays readable.
   */
  const served = new Map();
  const outputs = isos.flatMap((i) => i.files);
  for (const f of [noneFile, noneRepeat, allFile, ...outputs]) {
    served.set(f.split("/").pop(), await readFile(join(out, f)));
  }
  await page.route("http://capture.local/**", async (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
    if (!name) {
      return route.fulfill({ body: "<!doctype html><html><body></body></html>", contentType: "text/html", headers: { "access-control-allow-origin": "*" } });
    }
    const body = served.get(name);
    if (!body) return route.fulfill({ status: 404, body: "not found", headers: { "access-control-allow-origin": "*" } });
    return route.fulfill({ body, contentType: "image/png", headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto("http://capture.local/");
  const a = noneFile.split("/").pop();
  const b = noneRepeat.split("/").pop();
  const every = allFile.split("/").pop();
  const others = isos.map((i) => i.files.map((f) => f.split("/").pop()));

  const result = await page.evaluate(
    async ({ a, b, every, others, labels, W, H }) => {
      const load = async (name) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = `http://capture.local/${name}`;
        await img.decode().catch((error) => {
          throw new Error(`could not decode ${name}: ${error.message} (${img.naturalWidth}x${img.naturalHeight})`);
        });
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return { img, ctx, data: ctx.getImageData(0, 0, c.width, c.height).data };
      };
      /**
       * The film's grain is seeded per frame, so two captures of the same
       * pinned frame differ on a few hundred isolated single pixels at up to
       * 250/255 (measured: 545 px at 1739, 592 at 1824, and not one of them has
       * three changed neighbours). Every tower is a connected region, so the
       * measure counts a pixel as changed only when it is at least 8/255 off
       * and sits in a changed cluster — three of its eight neighbours changed
       * too. The null test runs through the same pipeline and must come out at
       * zero, which is what makes the per-tower numbers attributable.
       */
      const CHANGED = 8;
      const delta = (A, B) => {
        const d = new Uint8Array(A.length / 4);
        for (let p = 0, i = 0; p < d.length; p += 1, i += 4) {
          d[p] = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
        }
        return d;
      };
      const clustered = (d, W, H) => {
        const mask = new Uint8Array(W * H);
        for (let y = 1; y < H - 1; y += 1) {
          for (let x = 1; x < W - 1; x += 1) {
            const p = y * W + x;
            if (d[p] < CHANGED) continue;
            let n = 0;
            for (let dy = -1; dy <= 1; dy += 1) {
              for (let dx = -1; dx <= 1; dx += 1) {
                if (!dx && !dy) continue;
                if (d[p + dy * W + dx] >= CHANGED) n += 1;
              }
            }
            if (n >= 3) mask[p] = 1;
          }
        }
        return mask;
      };
      const extent = (mask, W, H) => {
        let px = 0;
        let x0 = W;
        let y0 = H;
        let x1 = -1;
        let y1 = -1;
        for (let y = 0; y < H; y += 1) {
          for (let x = 0; x < W; x += 1) {
            if (!mask[y * W + x]) continue;
            px += 1;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
        return px ? { px, x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { px: 0, bbox: null };
      };

      const base = await load(a);
      const again = await load(b);
      const nullDelta = delta(base.data, again.data);
      let nullPx = 0;
      let nullWorst = 0;
      for (let p = 0; p < nullDelta.length; p += 1) {
        if (nullDelta[p] > 0) nullPx += 1;
        if (nullDelta[p] > nullWorst) nullWorst = nullDelta[p];
      }
      const nullKept = clustered(nullDelta, W, H).reduce((n, v) => n + v, 0);

      for (let i = 0; i < base.data.length; i += 4) {
        const d = Math.max(
          Math.abs(base.data[i] - again.data[i]),
          Math.abs(base.data[i + 1] - again.data[i + 1]),
          Math.abs(base.data[i + 2] - again.data[i + 2])
        );
        if (d > 0) nullPx += 1;
        if (d > nullWorst) nullWorst = d;
      }

      const total = W * H;
      const towers = [];
      const masks = [];
      /**
       * Every isolation is captured twice and the masks are OR-ed. A single
       * capture can come back with the tower absent (one run lost OFFMENU at
       * 1739 to a load that beat the screenshot), and a second look is cheaper
       * than a number nobody should believe. A tower that is genuinely not in
       * the frame is empty in both attempts and is reported as empty.
       */
      for (let k = 0; k < others.length; k += 1) {
        const mask = new Uint8Array(total);
        let raw = 0;
        let hits = 0;
        for (const name of others[k]) {
          const iso = await load(name);
          const d = delta(base.data, iso.data);
          for (let p = 0; p < d.length; p += 1) if (d[p] >= CHANGED) raw += 1;
          const m = clustered(d, W, H);
          let any = 0;
          for (let p = 0; p < m.length; p += 1) {
            if (m[p]) {
              mask[p] = 1;
              any += 1;
            }
          }
          if (any) hits += 1;
        }
        masks.push(mask);
        const e = extent(mask, W, H);
        towers.push({
          label: labels[k],
          raw,
          px: e.px,
          hits,
          attempts: others[k].length,
          share: (e.px / total) * 100,
          bbox: e.px ? { x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, w: e.w, h: e.h } : null
        });
      }

      /**
       * Coverage: everything that changes when all five leave at once, against
       * the union of what each single tower explains. If the singles leave a
       * region unexplained, hero presence is moving something other than its own
       * geometry (the mass shader reads each mesh's bbox, so this is the check
       * that would catch it reaching past the tower).
       */
      const all = await load(every);
      const allMask = clustered(delta(base.data, all.data), W, H);
      let allPx = 0;
      let covered = 0;
      for (let p = 0; p < allMask.length; p += 1) {
        if (!allMask[p]) continue;
        allPx += 1;
        let n = 0;
        for (const m of masks) if (m[p]) n += 1;
        if (n > 0) covered += 1;
      }

      // Union and overlap: a pixel two towers both changed is not two pixels.
      let union = 0;
      let overlap = 0;
      for (let p = 0; p < total; p += 1) {
        let n = 0;
        for (const m of masks) if (m[p]) n += 1;
        if (n > 0) union += 1;
        if (n > 1) overlap += 1;
      }

      // Annotate: the none frame, each tower's mask tinted, its box stroked.
      const colours = ["#35E0E0", "#FF2A5A", "#FFC24A", "#F5E23A", "#FFF4DC"];
      const ctx = base.ctx;
      const img = ctx.getImageData(0, 0, W, H);
      const rgb = colours.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
      for (let p = 0, i = 0; p < total; p += 1, i += 4) {
        let owner = -1;
        for (let k = 0; k < masks.length; k += 1) if (masks[k][p]) owner = k;
        if (owner < 0) continue;
        const c = rgb[owner];
        img.data[i] = Math.round(img.data[i] * 0.35 + c[0] * 0.65);
        img.data[i + 1] = Math.round(img.data[i + 1] * 0.35 + c[1] * 0.65);
        img.data[i + 2] = Math.round(img.data[i + 2] * 0.35 + c[2] * 0.65);
      }
      ctx.putImageData(img, 0, 0);
      ctx.font = "600 18px monospace";
      ctx.textBaseline = "top";
      for (let k = 0; k < towers.length; k += 1) {
        const t = towers[k];
        const c = colours[k % colours.length];
        if (t.bbox) {
          ctx.strokeStyle = c;
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 5]);
          ctx.strokeRect(t.bbox.x0 + 0.5, t.bbox.y0 + 0.5, t.bbox.w - 1, t.bbox.h - 1);
          ctx.setLineDash([]);
        }
        const text = `${t.label} ${t.share.toFixed(2)}%`;
        const w = ctx.measureText(text).width + 12;
        const x = 12;
        const y = 12 + k * 28;
        ctx.fillStyle = "rgba(0,0,0,0.72)";
        ctx.fillRect(x - 6, y - 4, w, 26);
        ctx.fillStyle = c;
        ctx.fillRect(x - 6, y - 4, 4, 26);
        ctx.fillText(text, x + 4, y);
      }
      return {
        nullPx,
        nullWorst,
        nullKept,
        allPx,
        covered,
        unexplained: allPx - covered,
        towers,
        union,
        unionShare: (union / total) * 100,
        overlap,
        overlapShare: (overlap / total) * 100,
        png: base.ctx.canvas.toDataURL("image/png")
      };
    },
    { a, b, every, others, labels, W, H }
  );
  await writeFile(join(out, png), Buffer.from(result.png.split(",")[1], "base64"));
  await page.close();
  return result;
}

const five = [];
async function measureFive(browser) {
  for (const frame of fiveFrames) {
    const tag = `f${pad(frame)}`;
    const none = `png/plot-${tag}-none.png`;
    const noneRepeat = `png/plot-${tag}-none-repeat.png`;
    const allFile = `png/plot-${tag}-all.png`;
    const first = await shootTowers(browser, frame, null, none);
    const second = await shootTowers(browser, frame, null, noneRepeat);
    const isos = [];
    for (const slug of SLUGS) {
      const files = [`png/plot-${tag}-${slug}.png`, `png/plot-${tag}-${slug}-b.png`];
      const shots = [];
      for (const file of files) shots.push(await shootTowers(browser, frame, slug, file));
      isos.push({ slug, files, calls: shots[0].calls, callsB: shots[1].calls });
      console.log(`  ${tag} ${slug.padEnd(18)} calls ${shots[0].calls}/${shots[1].calls}  ${files.join(" ")}`);
    }
    const labels = SLUGS.map((s) => s.replace(/^hero-/, "").toUpperCase());
    const allShot = await shootTowers(browser, frame, "all", allFile);
    const diff = await diffAndAnnotate(browser, none, noneRepeat, allFile, isos, labels, `five-in-frame-${tag}.png`);
    const row = {
      frame,
      noneCalls: first.calls,
      repeatCalls: second.calls,
      allCalls: allShot.calls,
      allPx: diff.allPx,
      covered: diff.covered,
      unexplained: diff.unexplained,
      t: first.tele?.t,
      fov: first.tele?.fov,
      band: first.tele?.band,
      pos: first.tele?.pos,
      nullPx: diff.nullPx,
      nullWorst: diff.nullWorst,
      nullKept: diff.nullKept,
      towers: diff.towers.map((t, i) => ({ slug: SLUGS[i], calls: isos[i].calls, ...t })),
      union: diff.union,
      unionShare: diff.unionShare,
      overlap: diff.overlap,
      overlapShare: diff.overlapShare,
      png: `five-in-frame-${tag}.png`
    };
    five.push(row);
    console.log(
      `  ${tag} null: ${row.nullPx} px differ (worst ${row.nullWorst}/255), ${row.nullKept} survive the cluster filter; hero union ${row.union} px ${row.unionShare.toFixed(2)}%; overlap ${row.overlap} px; all-five ${row.allCalls} calls vs none ${row.noneCalls}; coverage ${row.covered}/${row.allPx} (${((row.covered / Math.max(1, row.allPx)) * 100).toFixed(1)}%)`
    );
    for (const t of row.towers) {
      console.log(
        `  ${tag} ${t.slug.replace(/^hero-/, "").padEnd(14)} ${String(t.px).padStart(7)} px ${t.share.toFixed(2).padStart(6)}% (raw ${String(t.raw).padStart(6)})  bbox ${t.bbox ? `${t.bbox.w}x${t.bbox.h} at ${t.bbox.x0},${t.bbox.y0}` : "— no pixel changed"}`
      );
    }
  }
}

/* ----------------------------------------------- 3. calls and fps, stations */

/**
 * The four settled stations at each size, walked frame by frame and read from
 * `window.__cutscene` — the same read `scripts/shoot-cutscene.mjs` makes
 * (function-or-value unwrap, after two frames), transcribed rather than spawned
 * so this script's output directory can live outside the repo.
 */
const calls = [];
async function measureCalls(browser) {
  for (const [w, h] of sizes) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const noise = [];
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text()}`);
    });
    page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));
    await page.goto(`${base}/cutscene`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__cutscene && window.__cutscene.ready === true, null, { timeout: 45000 });
    await page.waitForFunction(() => Number(window.__cutscene.fps() || 0) > 0, null, { timeout: 8000 }).catch(() => undefined);
    // A quiet half-second before the walk, so the film is at rest.
    await page.waitForTimeout(700);

    let cursor = 0;
    for (const st of STATIONS) {
      await page.evaluate(
        async ({ from, to }) => {
          for (let f = from; f <= to; f += 1) {
            window.__cutscene.step((f - 1) / 60);
            await new Promise((r) => requestAnimationFrame(r));
          }
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        },
        { from: cursor + 1, to: st.frame }
      );
      cursor = st.frame;
      const live = await page.evaluate(() => {
        const s = window.__cutscene;
        const fn = (v) => (typeof v === "function" ? v() : v);
        return { calls: fn(s.calls), fps: fn(s.fps), tele: fn(s.telemetry) };
      });
      // Hold the station for a full fps window and read it again: the first read
      // is the one comparable with the head's table, the second is the one that
      // describes the frame standing still.
      await page.waitForTimeout(650);
      const held = await page.evaluate(() => {
        const s = window.__cutscene;
        const fn = (v) => (typeof v === "function" ? v() : v);
        return { calls: fn(s.calls), fps: fn(s.fps) };
      });
      const file = `png/station-${st.name}-${pad(st.frame)}-${w}x${h}.png`;
      await page.screenshot({ path: join(out, file) });
      calls.push({
        size: `${w}x${h}`,
        station: st.name,
        frame: st.frame,
        t: live.tele?.t,
        band: live.tele?.band,
        pose: live.tele?.pose,
        fov: live.tele?.fov,
        calls: live.calls,
        fps: live.fps,
        heldCalls: held.calls,
        heldFps: held.fps,
        file
      });
      console.log(
        `  ${String(w).padStart(4)}x${String(h).padEnd(4)} ${st.name.padEnd(7)} ${pad(st.frame)}  calls ${String(live.calls).padStart(3)}  fps ${String(live.fps).padStart(3)}  (held ${String(held.calls).padStart(3)} / ${String(held.fps).padStart(3)})  ${file}`
      );
    }
    if (noise.length) console.log(`  ${w}x${h} console:\n  ${noise.slice(0, 6).join("\n  ")}`);
    await page.close();
  }
}

/* ------------------------------------------------------ 4. the hero budget */

const heroes = { rows: [], total: null, failed: false, stderr: "" };
async function measureHeroes() {
  const res = await run("node", [join(root, "scripts/blender/check-heroes.mjs")], { cwd: root, maxBuffer: 8 << 20 }).catch(
    (e) => ({ stdout: e.stdout ?? "", stderr: e.stderr ?? "", code: e.code ?? 1 })
  );
  heroes.failed = Boolean(res.code);
  /**
   * The script prints a console.table. Columns are read by header name rather
   * than by position, because a table parsed by index is a table that silently
   * reads the wrong column the first time a field is added.
   */
  const lines = String(res.stdout).split(/\r?\n/);
  const header = lines.find((l) => l.includes("│") && l.includes("tower") && l.includes("tris"));
  const clean = (cell) => cell.trim().replace(/^'|'$/g, "");
  if (header) {
    const keys = header.split("│").map(clean);
    const at = (name) => keys.indexOf(name);
    for (const line of lines) {
      if (!line.includes("│") || line === header) continue;
      const cells = line.split("│").map(clean);
      if (cells.length !== keys.length) continue;
      const tower = cells[at("tower")];
      if (!tower || !/^[A-Z]/.test(tower)) continue;
      const KiB = Number(cells[at("KiB")]);
      const file = heroesSrc.find((s) => s.name === tower);
      heroes.rows.push({
        tower,
        bytes: file ? (await stat(join(root, "public", file.file.replace(/^\//, "")))).size : null,
        heightM: Number(cells[at("m")]),
        prims: Number(cells[at("prims")]),
        tris: Number(cells[at("tris")]),
        KiB,
        bptri: Number(cells[at("B/tri")]),
        enc: cells[at("enc")],
        over: KiB - HEAD.heroKiB
      });
    }
  }
  const summary = String(res.stdout).match(/([\d.]+) KiB total of ([\d.]+) KiB/);
  if (summary) heroes.total = { used: Number(summary[1]), cap: Number(summary[2]) };
  heroes.stderr = String(res.stderr).trim();
}

/* --------------------------------------------------------------- the run */

const browser = await launch();
const started = Date.now();
let gpu = "none";
try {
  const probe = await browser.newPage();
  gpu = await gpuOf(probe);
  await probe.close();
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) {
    throw new Error(`software raster (${gpu}) — a software render is not a capture`);
  }
  console.log(`memscan fishbowl gates   ${base}   gpu ${gpu}\n`);

  if (only.has("gate7")) {
    console.log("1 · gate 7 at the descent's m2 stations (built dist, route /)");
    await measureGate7(browser, gpu);
  }
  if (only.has("five")) {
    console.log(`\n2 · five in frame (built dist, route /cutscene)`);
    await measureFive(browser);
  }
  if (only.has("calls")) {
    console.log(`\n3 · draw calls and fps at the four stations (built dist, route /cutscene, walked)`);
    await measureCalls(browser);
  }
} finally {
  await browser.close();
}
if (only.has("heroes")) {
  console.log("\n4 · hero budget (scripts/blender/check-heroes.mjs)");
  await measureHeroes();
  for (const r of heroes.rows) {
    console.log(`  ${r.tower.padEnd(18)} ${String(r.heightM).padStart(4)} m  ${String(r.tris).padStart(6)} tris  ${r.KiB.toFixed(1).padStart(6)} KiB  ${r.enc}`);
  }
}

/* --------------------------------------------------- the ladder, in the build */

/**
 * CREW's rule is that a capture counts only once the built dist carries the
 * ladder. Counting the hexes in the build is the first half of that, and doing
 * it here is cheaper than trusting a note: every RAMP/NEON hex, counted
 * case-insensitively across `dist`.
 */
const LADDER = ["FFC24A", "FFF4DC", "35E0E0", "FF2A5A", "F5E23A", "1A1F3C", "241733", "3B1B3F", "05060F"];
async function bundleHexes() {
  const files = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else files.push(full);
    }
  };
  await walk(join(root, "dist"));
  const text = (await Promise.all(files.map((f) => readFile(f, "utf8").catch(() => "")))).join(" ").toUpperCase();
  return LADDER.map((hex) => [hex, text.split(hex).length - 1]);
}

/* ------------------------------------------------------------- the report */

const secs = ((Date.now() - started) / 1000).toFixed(0);
const f = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "—");
const outish = [];

outish.push(`# The fishbowl, measured`, "");
outish.push(`Run \`scripts/fishbowl-gates.mjs\` against the built \`dist\` (\`npm run build\`, \`npm run preview\`) at ${base}.`, "");
outish.push(`GPU ${gpu}. ${secs} s of capture. Every number below is from a PNG this run wrote or from a script this run called; the head's readings sit beside them.`, "");
  const hexes = await bundleHexes();
  outish.push(
    `> The bundle carries the ladder before anything was measured: every RAMP/NEON hex is counted in \`dist\` — ${hexes
      .map(([hex, n]) => `\`#${hex}\` ${n}`)
      .join(" · ")}. ${hexes.every(([, n]) => n > 0) ? "All nine present." : "**A hex is missing from the build.**"}`,
    ""
  );
  console.log(`  ladder in dist: ${hexes.map(([hex, n]) => `${hex}:${n}`).join(" ")}`);

if (only.has("gate7") && gate7.length) {
  outish.push(`## 1 · Gate 7 at the descent's m2 stations`, "");
  outish.push(`Measured on the built dist, route \`/\`, 1440×900, scrolled to each altitude and confirmed against the HUD's \`alt-value\`. The measure is \`scripts/gates.mjs\`'s gate 7, called over the three frames and parsed — not re-implemented.`, "");
  if (scrollRepair && scrollRepair.htmlOverflowY !== "visible" && scrollRepair.htmlOverflowY !== "auto") {
    outish.push(
      `**The scroll container was repaired for this section, and that is a finding, not housekeeping.** Before the repair, computed \`overflow-y\` on \`html\` and \`body\` was \`${scrollRepair.htmlOverflowY}\` and \`documentElement.scrollHeight\` was \`${scrollRepair.scrollHeight}\` px — the viewport's own height — so no route on the built dist can scroll at all. \`src/pages/ink-gate.astro\` declares an unscoped \`html, body { height: 100%; overflow: hidden }\`, and \`cssCodeSplit: false\` puts every page's CSS in one sheet, so the capture route's style disables the whole site's scroll. The harness restores \`overflow: visible; height: auto\` on both elements; the layout then scrolls to \`${scrollRepair.after}\` px and every altitude below is read off the HUD at that scroll.`,
      ""
    );
  }
  outish.push(`| altitude | k | ` + `lead | next | ratio | head | verdict |`);
  outish.push(`| --- | --- | --- | --- | --- | --- | --- |`);
  for (const r of gate7) {
    const honest = r.verdict === "PASS" && Math.abs(r.delta ?? 0) <= 0.1;
    const moved = r.verdict === "PASS" && Math.abs(r.delta ?? 0) > 0.1;
    outish.push(
      `| ${r.alt} m | ${r.k.toFixed(4)} | ${r.lead.hue} ${f(r.lead.share)}% | ${r.next.hue} ${f(r.next.share)}% | **${f(r.ratio)}×** | ${r.head}× | ${
        honest ? "owns the frame, holds" : moved ? "owns the frame, moved" : "**does not own**"
      } |`
    );
  }
  outish.push("");
}

if (only.has("five") && five.length) {
  outish.push(`## 2 · The five-in-frame proof`, "");
  outish.push(
    `Isolation is the shipped \`?hero=\` flag: \`?hero=none\` for the base frame and \`?hero=<slug>\` for one tower, each capture taken after \`window.__heroes.ready\` (the towers arrive on an idle callback, and a frame stepped before the merge has no towers in it). Every capture is taken twice and the two changed-masks OR-ed. Each isolation is diffed against the none-capture; the null test (none captured twice) is the floor.`,
    ""
  );
  for (const row of five) {
    outish.push(`### Frame ${row.frame} — the ${row.frame === FISHBOWL ? "fishbowl tilt-up (fov " + f(row.fov, 1) + "°, u→0.45)" : "street station"}`, "");
    outish.push(`Band \`${row.band}\`, fov ${f(row.fov, 1)}, pos ${(row.pos ?? []).map((n) => f(n, 1)).join(", ")}. Draw calls with no hero geometry: ${row.noneCalls}.`, "");
    outish.push(
      row.nullPx === 0
        ? `**Null test: two captures of the same pinned frame with no hero geometry are pixel-identical (0 px differ).** The measure is still the filter below: a pixel counts only if it is ≥8/255 off and has three or more changed neighbours, which every tower silhouette does and no scattered grain does — on the runs where the grain's seed does differ, that filter is what keeps the per-tower numbers attributable (0 of ~1 150 grain pixels survive it).`
        : `**Null test: two captures of the same pinned frame with no hero geometry differ on ${row.nullPx} px (worst channel Δ ${row.nullWorst}/255) — the grain pass, seeded per frame — and ${row.nullKept} of those survive the changed-cluster filter.** That filter is the measure: a pixel counts only if it is ≥8/255 off and has three or more changed neighbours, which no grain pixel does and every tower silhouette does.`,
      ""
    );
    outish.push(`| tower | calls (alone) | changed px | share of frame | raw diff px (both) | capture | bbox | where |`);
    outish.push(`| --- | --- | --- | --- | --- | --- | --- | --- |`);
    for (const t of row.towers) {
      const where = t.bbox ? `x ${t.bbox.x0}–${t.bbox.x1}, y ${t.bbox.y0}–${t.bbox.y1}` : "**no changed pixel in either capture — off-screen, occluded, or too dark to alter one**";
      outish.push(
        `| ${t.slug.replace(/^hero-/, "").toUpperCase()} | ${t.calls} | ${t.px} | ${f(t.share)}% | ${t.raw} | ${t.hits}/${t.attempts} | ${t.bbox ? `${t.bbox.w} × ${t.bbox.h}` : "—"} | ${where} |`
      );
    }
    outish.push("");
    outish.push(`Union of all five: **${row.union} px, ${f(row.unionShare)}% of the frame**; ${row.overlap} px changed by more than one tower (${f(row.overlapShare)}% of the frame). Annotated: \`${row.png}\`.`, "");
    outish.push(
      `Cross-check, all five leaving at once: ${row.allPx} px change, of which the five single-tower masks explain **${row.covered} (${f((row.covered / Math.max(1, row.allPx)) * 100, 1)}%)**, leaving ${row.unexplained} px unexplained. Draw calls: all five ${row.allCalls}, none ${row.noneCalls}.`,
      ""
    );
  }
}

if (only.has("calls") && calls.length) {
  outish.push(`## 3 · Draw calls and fps at the four stations`, "");
  outish.push(`Built dist, route \`/cutscene\`, each size walked frame by frame from 1 to the station (\`--walk\`), read from \`window.__cutscene.calls\` / \`.fps\` after two frames exactly as \`scripts/shoot-cutscene.mjs\` reads them. "held" is the same read after the station stands for 650 ms.`, "");
  for (const [w, h] of sizes) {
    const rows = calls.filter((c) => c.size === `${w}x${h}`);
    if (!rows.length) continue;
    const headRow = HEAD.calls[w];
    outish.push(`### ${rows[0].size}`, "");
    outish.push(`| station | frame | calls | head | Δ | fps | held fps |`);
    outish.push(`| --- | --- | --- | --- | --- | --- | --- |`);
    rows.forEach((r, i) => {
      const head = headRow ? headRow[i] : null;
      outish.push(
        `| ${r.station} | ${r.frame} | ${r.calls} | ${head ?? "—"} | ${head === null ? "—" : r.calls - head > 0 ? `+${r.calls - head}` : String(r.calls - head)} | ${r.fps} | ${r.heldFps} |`
      );
    });
    outish.push("");
  }
}

if (only.has("heroes") && heroes.rows.length) {
  outish.push(`## 4 · The hero budget`, "");
  outish.push(`\`node scripts/blender/check-heroes.mjs\`. Cap for the milestone: **${HEAD.heroKiB} KiB per hero** (the script's own default).`, "");
  outish.push(`| hero | height | primitives | triangles | bytes | B/tri | of ${HEAD.heroKiB} KiB |`);
  outish.push(`| --- | --- | --- | --- | --- | --- | --- |`);
  for (const r of heroes.rows) {
    outish.push(
      `| ${r.tower} | ${r.heightM} m | ${r.prims} | ${r.tris.toLocaleString("en-US")} | ${r.bytes === null ? "—" : r.bytes.toLocaleString("en-US")} B (${r.KiB.toFixed(1)} KiB) | ${r.bptri} | ${r.over < 0 ? `${(-r.over).toFixed(1)} KiB under` : `**${r.over.toFixed(1)} KiB over**`} |`
    );
  }
  if (heroes.total) outish.push("", `Set: ${heroes.total.used.toFixed(1)} KiB of ${heroes.total.cap.toFixed(1)} KiB. Script exit: ${heroes.failed ? "**non-zero**" : "zero"}.`, "");
}

/* ------------------------------------------------- what was not measurable */

const gaps = [];
if (scrollRepair && scrollRepair.htmlOverflowY !== "visible" && scrollRepair.htmlOverflowY !== "auto") {
  gaps.push(
    `**The built dist does not scroll.** \`html\`/\`body\` computed \`overflow-y: ${scrollRepair.htmlOverflowY}\`, \`scrollHeight\` ${scrollRepair.scrollHeight} px. Cause: \`src/pages/ink-gate.astro\`'s unscoped \`html, body { height: 100%; overflow: hidden }\` reaching every page through \`cssCodeSplit: false\`. Section 1's numbers are the dist's pixels with those two properties restored by the harness; a visitor cannot reach any descent station on this branch. Not this script's file to fix.`
  );
}
for (const row of five) {
  if (row.nullKept > 0) {
    gaps.push(`**Frame ${row.frame}'s null test did not come out clean after the cluster filter: ${row.nullKept} px.** Per-tower counts at that frame carry a noise floor and should be read with it.`);
  }
  const dark = row.towers.filter((t) => t.px === 0);
  if (dark.length) {
    gaps.push(`**Frame ${row.frame}: ${dark.map((t) => t.slug.replace(/^hero-/, "").toUpperCase()).join(", ")} changed not one pixel** — in frame or out of it, this tower contributes nothing to this shot.`);
  }
}
const slow = calls.filter((c) => c.heldFps < HEAD.fps || c.fps < HEAD.fps);
if (slow.length) {
  gaps.push(`${slow.length} row(s) read under ${HEAD.fps} fps: ${slow.map((c) => `${c.size} ${c.station} ${c.fps}/${c.heldFps}`).join(", ")}. The GPU is shared with other agents on this machine, so a low window is a claim about the machine unless it repeats.`);
}
if (heroes.failed) gaps.push("`check-heroes.mjs` exited non-zero — its own stderr is in `measure.json` (`heroes.stderr`).");

if (gaps.length) {
  outish.push(`## What this run could not measure, or measured with a caveat`, "");
  for (const g of gaps) outish.push(`- ${g}`);
  outish.push("");
}

await writeFile(join(out, "measure.json"), JSON.stringify({ base, gpu, secs: Number(secs), scrollRepair, gate7, five, calls, heroes }, null, 2));
await writeFile(join(out, "measure.md"), outish.join("\n"));
console.log(`\nwrote ${join(out, "measure.md")} and measure.json (${secs} s)`);
if (gate7.gpu) console.log(`gpu   ${gpu}`);
