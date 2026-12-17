/**
 * The plan-to-descent transition, stepped and photographed from the built page.
 *
 *   node scripts/film-descent.mjs --out=C:/Users/carte/.capy/artifacts/captain-cyberpunk-site/renders/film
 *
 * Why this exists. A scripted wheel sweep of `/cutscene` photographs nothing: the
 * page cannot scroll. `.cut-scroll` is 2 230 vh tall and `document.body` reports
 * 22 251 px of content, but `html` and `body` are both `overflow: hidden` with a
 * 100% height, so `documentElement.scrollHeight` reads 900 and `window.scrollTo`
 * and the wheel are both inert (`window.scrollY` stays 0, `__cutscene.t()` stays
 * 0 after 60 wheel events). The page's real input path is its own clock:
 * `window.__cutscene.step(t)` sets the film's time directly, and `telemetry()`
 * returns the camera that was drawn at it. So this harness drives the transition
 * as a time parameter, one rendered frame per step, and never touches the wheel.
 *
 * What it writes.
 *   <out>/frames/d####.png    one per film frame, viewport 1440x900, dsf 1
 *   <out>/fov.tsv             the fov channel, sampled from the page
 *   <out>/aim.tsv             the aim's pitch, yaw and their rates, per frame
 *   <out>/sidecar.json        git head, cadence, every frame's telemetry, hashes
 *   <out>/film.mp4            the frames at 60/s, when ffmpeg is on PATH
 *
 * Gates printed at the end, so a run is readable without opening the sidecar:
 *   - page errors during the sweep (a capture with one is not a capture)
 *   - distinct frames by sha256 (identical frames mean the clock never moved)
 *   - the sidecar's head against `git rev-parse HEAD`, and the dist's mtime
 *     against the head commit time (a stale dist is old code called new)
 *   - fov(t): the table, max |dfov/dt|, and the second difference at both ends,
 *     against the contract's own smootherstep 25 -> 50 over the descent's 2.6 s
 *   - the aim at the 2.6 s seam, because a gate that reads only position cannot
 *     see a camera: pitch and yaw are read off the page's own pos/look columns
 *
 *   --url      server root                    http://127.0.0.1:4321
 *   --route    path on the server             /cutscene/
 *   --out      output directory               renders/film
 *   --api      driver window key              __cutscene
 *   --fps      film frame rate                60
 *   --from     first film second              0
 *   --to       last film second               3.0
 *   --pad      seconds of headroom either side 0.25 (sampled, not photographed)
 *   --size     viewport WxH                   1440x900
 *   --fov-only skip the frames                 0
 *   --encode   write film.mp4                  1
 *   --headless 0 to watch the run              1
 *   --allow-stale  accept a dist older than head
 */
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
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
    const [k, v] = arg.split("=");
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const base = (argv.url || process.env.URL || "http://127.0.0.1:4321").replace(/\/$/, "");
const route = argv.route || "/cutscene/";
const api = argv.api || "__cutscene";
const outArg = argv.out || "renders/film";
const out = isAbsolute(outArg) ? outArg : resolve(root, outArg);
const fps = Number(argv.fps || 60);
const from = Number(argv.from || 0);
const to = Number(argv.to || 3.0);
const pad = Number(argv.pad || 0.25);
const [vw, vh] = (argv.size || "1440x900").split("x").map(Number);
const fovOnly = argv["fov-only"] === "1";
const encode = argv.encode !== "0";
const headless = argv.headless !== "0";
const allowStale = argv["allow-stale"] === "1";

/** The transition under test, and the contract it has to meet. */
const DESCENT = { from: 0, to: 2.6, fov0: 25, fov1: 50 };
const SMOOTHER = (x) => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * u * (u * (u * 6 - 15) + 10);
};
/** The contract's curve, in degrees, for checking the page against it. */
const contractFov = (t) => DESCENT.fov0 + (DESCENT.fov1 - DESCENT.fov0) * SMOOTHER(Math.min(1, Math.max(0, t / (DESCENT.to - DESCENT.from))));

const git = (args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
};
const head = git(["rev-parse", "HEAD"]);
const headTime = Number(git(["log", "-1", "--format=%ct", "HEAD"])) * 1000;
const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);

const pad4 = (n) => String(n).padStart(4, "0");
const tOfFrame = (i) => i / fps;

await mkdir(out, { recursive: true });
const framesDir = join(out, "frames");
if (!fovOnly) {
  await rm(framesDir, { recursive: true, force: true });
  await mkdir(framesDir, { recursive: true });
}

const distIndex = join(root, "dist", route.replace(/^\/|\/$/g, ""), "index.html");
const distStat = await stat(distIndex).catch(() => null);
const distTime = distStat ? distStat.mtimeMs : 0;
const stale = !fovOnly && distTime < headTime;

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (headless) args.push("--use-angle=d3d11", "--use-gl=angle");

/**
 * The fov channel is sampled a quarter second either side of the transition as
 * well, so the seam at 2.6 s and the frames before 0 s are both read.
 */
const fovFrom = Math.max(0, Math.min(from, DESCENT.from - pad));
const fovTo = Math.max(to, DESCENT.to + pad);
const fovN = Math.round((fovTo - fovFrom) * fps) + 1;

/**
 * The frame contract, read rather than retyped: `frame.ts` owns the map from
 * cutscene metres to world units and `manifest.ts` owns the scale. The aim is
 * only visible as a direction once the camera's world position is put back into
 * cutscene metres, and this is that map. If the constants cannot be read the
 * aim columns are skipped rather than guessed.
 */
const FRAME_CONSTANTS = await (async () => {
  try {
    const frame = await readFile(join(root, "src/islands/world/cutscene/frame.ts"), "utf8");
    const manifest = await readFile(join(root, "src/islands/world/manifest.ts"), "utf8");
    const num = (src, re) => {
      const m = src.match(re);
      return m ? Number(m[1]) : null;
    };
    const blockMaxH = num(manifest, /export const BLOCK_MAX_H\s*=\s*(-?[\d.]+)/);
    const alt = manifest.match(/export const ALT_SCALE\s*=\s*([^;]+);/);
    const scale = alt && blockMaxH ? Function("BLOCK_MAX_H", `return ${alt[1]};`)(blockMaxH) : null;
    const street = num(frame, /export const STREET\s*=\s*(-?[\d.]+)/);
    const eye = num(frame, /export const EYE\s*=\s*(-?[\d.]+)/);
    const originZ = num(frame, /export const ORIGIN_Z\s*=\s*(-?[\d.]+)/);
    if (!scale || street === null || eye === null || originZ === null) return null;
    return { scale, street, eye, originZ };
  } catch {
    return null;
  }
})();
const toCutscene = (p) =>
  FRAME_CONSTANTS ? [p[0] / FRAME_CONSTANTS.scale, p[1] / FRAME_CONSTANTS.scale - FRAME_CONSTANTS.street, (p[2] - FRAME_CONSTANTS.originZ) / FRAME_CONSTANTS.scale] : null;
const aimOf = (s) => {
  const cam = toCutscene(s.pos);
  if (!cam) return null;
  const d = [s.look[0] - cam[0], s.look[1] - cam[1], s.look[2] - cam[2]];
  const flat = Math.hypot(d[0], d[2]);
  return { cam, range: Math.hypot(flat, d[1]), pitch: (Math.atan2(d[1], flat) * 180) / Math.PI, yaw: (Math.atan2(d[0], d[2]) * 180) / Math.PI };
};

const startedAt = new Date().toISOString();
const t0 = Date.now();
const browser = await chromium.launch({ channel: "chrome", headless, args });
const errors = [];
const rows = [];
const fovSamples = [];
let gpu = "none";
let chromeState = null;
let distinct = 0;

try {
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(`${base}${route}`, { waitUntil: "load" });
  gpu = await page.evaluate(() => {
    const c = document.createElement("canvas").getContext("webgl2");
    const d = c && c.getExtension("WEBGL_debug_renderer_info");
    return d ? String(c.getParameter(d.UNMASKED_RENDERER_WEBGL)) : "none";
  });
  const ready = await page
    .waitForFunction((key) => Boolean(window[key] && window[key].ready), api, { timeout: 120000 })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    console.log(`FAIL  ${route} never reported window.${api}.ready`);
    if (errors.length) console.log(errors.slice(0, 8).join("\n"));
    process.exitCode = 1;
  }
  await page.waitForFunction((key) => Number(window[key].fps?.() ?? 0) > 0, api, { timeout: 15000 }).catch(() => undefined);
  // The scene defers heroes and fades in over ~0.4 s; a capture started in the
  // first painted frame photographs a half-mounted set.
  await page.waitForTimeout(1200);

  // What is over the render, so the sidecar says what a frame contains. The
  // record and the HUD are DOM, and a film of the transition is not a film of a
  // paragraph, so their painted state is recorded rather than assumed.
  chromeState = await page.evaluate(() => {
    const seen = (el) => {
      if (!el) return { present: false };
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        present: true,
        display: s.display,
        visibility: s.visibility,
        opacity: s.opacity,
        zIndex: s.zIndex,
        box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
      };
    };
    return {
      mode: document.documentElement.dataset.mode ?? null,
      record: seen(document.querySelector("#record")),
      hud: seen(document.querySelector(".cut-hud")),
      stage: seen(document.querySelector("#cutstage")),
      scroll: {
        innerHeight: window.innerHeight,
        documentScrollHeight: document.documentElement.scrollHeight,
        bodyScrollHeight: document.body.scrollHeight,
        scrollY: window.scrollY
      }
    };
  });

  const step = async (t) => {
    await page.evaluate(
      async ({ key, tt }) => {
        window[key].step(tt);
        // Two rAFs: the driver reads its clock in useFrame and the post pass
        // draws at priority 2, so one frame is only finished on the second.
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      },
      { key: api, tt: t }
    );
    return page.evaluate((key) => window[key].telemetry(), api);
  };

  const first = from;
  const last = to;
  const n = Math.round((last - first) * fps) + 1;
  const hashes = new Set();


  for (let k = 0; k < fovN; k += 1) {
    const t = tOfFrame(Math.round(fovFrom * fps) + k);
    const tele = await step(t);
    fovSamples.push({
      t,
      fov: Number(tele.fov),
      alt: null,
      pos: tele.pos,
      look: tele.look,
      written: Number(tele.t)
    });
    const filmed = t >= first - 1e-9 && t <= last + 1e-9;
    if (!filmed || fovOnly) continue;
    const file = `d${pad4(Math.round(t * fps))}.png`;
    const buf = await page.screenshot({ path: join(framesDir, file) });
    const sha = createHash("sha256").update(buf).digest("hex");
    hashes.add(sha);
    rows.push({
      frame: Math.round(t * fps) + 1,
      file,
      t: Number(t.toFixed(6)),
      band: tele.band,
      pose: tele.pose,
      pos: tele.pos,
      rot: tele.rot,
      look: tele.look,
      body: tele.body,
      fov: tele.fov,
      cut: tele.cut,
      calls: null,
      sha256: sha.slice(0, 16),
      bytes: buf.length
    });
    if (rows.length % 30 === 0) console.log(`  ${rows.length}/${n}  t ${t.toFixed(3)}  fov ${tele.fov}`);
  }
  distinct = hashes.size;

  // Draw calls and fps are measured after the sweep, on the last frame holding.
  const live = await page.evaluate((key) => ({ calls: window[key].calls(), fps: window[key].fps() }), api);
  if (rows.length) {
    rows[rows.length - 1].calls = live.calls;
    rows[rows.length - 1].fps = live.fps;
  }
  await page.close();
} finally {
  await browser.close();
}

const endedAt = new Date().toISOString();
const seconds = (Date.now() - t0) / 1000;

/* ---------------------------------------------------------------- the fov channel */

const h = 1 / fps;
const near = (a, b) => Math.abs(a - b) < 1e-9;
const at = (t) => fovSamples.find((s) => near(s.t, t));
const dfov = (t) => {
  const a = at(t - h);
  const b = at(t + h);
  return a && b ? (b.fov - a.fov) / (2 * h) : null;
};
const secondDiff = (t, step) => {
  const a = at(t - 2 * step);
  const b = at(t - step);
  const c = at(t);
  return a && b && c ? (c.fov - 2 * b.fov + a.fov) / (step * step) : null;
};
const secondDiffFwd = (t, step) => {
  const a = at(t);
  const b = at(t + step);
  const c = at(t + 2 * step);
  return a && b && c ? (c.fov - 2 * b.fov + a.fov) / (step * step) : null;
};
const contractSecondDiff = (t, step, fwd) => {
  const f = (x) => contractFov(x);
  return fwd
    ? (f(t + 2 * step) - 2 * f(t + step) + f(t)) / (step * step)
    : (f(t) - 2 * f(t - step) + f(t - 2 * step)) / (step * step);
};

const inWindow = fovSamples.filter((s) => s.t >= DESCENT.from - 1e-9 && s.t <= DESCENT.to + 1e-9);
const slopes = [];
for (const s of inWindow) {
  const v = dfov(s.t);
  if (v !== null) slopes.push({ t: s.t, v });
}
const peak = slopes.reduce((a, b) => (Math.abs(b.v) > Math.abs(a.v) ? b : a), { t: 0, v: 0 });
const worst = inWindow.reduce((a, b) => (Math.abs(b.fov - contractFov(b.t)) > Math.abs(a.fov - contractFov(a.t)) ? b : a), inWindow[0]);
/**
 * The channel's own resolution, not a guess. `Drive` writes the camera's fov only
 * when it has moved by more than 0.01 deg, and `telemetry()` reports it rounded to
 * 0.01, so a sample can sit up to 0.015 deg off the curve it was drawn from.
 */
const quantum = 0.015;

/**
 * Two window lengths, because the second difference is a finite difference of a
 * curve whose fourth derivative is not zero: at h it reports f''(t) plus an
 * h^2/12 truncation term. The contract curve is differenced the same way at the
 * same h, so the measurement is read against the shape rather than against zero.
 */
const STEPS = [0.2, 0.1];
const ends = STEPS.map((step) => ({
  step,
  start: {
    measured: secondDiffFwd(DESCENT.from, step),
    contract: contractSecondDiff(DESCENT.from, step, true),
    slope1: (at(DESCENT.from + h)?.fov ?? NaN) - (at(DESCENT.from)?.fov ?? NaN),
    slopeH: ((at(DESCENT.from + step)?.fov ?? NaN) - (at(DESCENT.from)?.fov ?? NaN)) / step
  },
  end: {
    measured: secondDiff(DESCENT.to, step),
    contract: contractSecondDiff(DESCENT.to, step, false),
    slope1: (at(DESCENT.to)?.fov ?? NaN) - (at(DESCENT.to - h)?.fov ?? NaN),
    slopeH: ((at(DESCENT.to)?.fov ?? NaN) - (at(DESCENT.to - step)?.fov ?? NaN)) / step
  }
}));
const quantumSecond = (4 * quantum) / (STEPS[0] * STEPS[0]);

/* ---------------------------------------------------------------- the aim */

const aimRows = fovSamples
  .map((s) => {
    const a = aimOf(s);
    return a ? { t: s.t, cam: a.cam, range: a.range, pitch: a.pitch, yaw: a.yaw } : null;
  })
  .filter(Boolean);
for (let i = 0; i < aimRows.length; i += 1) {
  const prev = aimRows[i - 1];
  aimRows[i].dpitch = prev ? (aimRows[i].pitch - prev.pitch) * fps : null;
  aimRows[i].dyaw = prev ? (aimRows[i].yaw - prev.yaw) * fps : null;
}
/**
 * The seam at the end of the descent: the last frame before 2.6 s and the first
 * at it. A rate printed here is what one frame of aim change is worth per
 * second; a hand-off that holds has it near the band's own rate, not ten times it.
 */
const seam = (() => {
  const at6 = aimRows.find((r) => near(r.t, DESCENT.to));
  const before = aimRows.filter((r) => r.t < DESCENT.to - 1e-9).pop();
  if (!at6 || !before) return null;
  const mid = aimRows.filter((r) => r.t < DESCENT.to - 0.1 - 1e-9).slice(-20);
  const typical = (k) => {
    const v = mid.map((r) => Math.abs(r[k])).filter((x) => Number.isFinite(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  };
  return {
    t: DESCENT.to,
    from: before.t,
    pitchBefore: before.pitch,
    pitchAt: at6.pitch,
    pitchStep: at6.pitch - before.pitch,
    pitchRate: (at6.pitch - before.pitch) * fps,
    yawStep: at6.yaw - before.yaw,
    yawRate: (at6.yaw - before.yaw) * fps,
    rangeBefore: before.range,
    rangeAt: at6.range,
    eyeAtSeam: at6.cam[1],
    typicalPitchRate: typical("dpitch"),
    typicalYawRate: typical("dyaw")
  };
})();
const peakPitch = aimRows.reduce((a, b) => (Math.abs(b.dpitch ?? 0) > Math.abs(a.dpitch ?? 0) ? b : a), { t: 0, dpitch: 0 });


/* ---------------------------------------------------------------- the film */

let film = null;
if (encode && !fovOnly && rows.length) {
  film = join(out, "film.mp4");
  try {
    execFileSync(
      "ffmpeg",
      [
        "-y", "-v", "error",
        "-framerate", String(fps),
        "-i", join(framesDir, "d%04d.png"),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16",
        "-movflags", "+faststart",
        film
      ],
      { stdio: "pipe" }
    );
  } catch (e) {
    film = null;
    console.log(`encode: ffmpeg failed (${String(e.message).split("\n")[0]})`);
  }
}

/* ---------------------------------------------------------------- the sidecar */

const sidecar = {
  what: "plan-to-descent transition, stepped from the built page",
  route,
  api: `window.${api}`,
  driver: "window.__cutscene.step(t)",
  viewport: `${vw}x${vh}`,
  deviceScaleFactor: 1,
  cadence: { fps, secondsPerFrame: 1 / fps, kind: "stepped film clock, one rendered frame per step" },
  window: { from, to, frames: rows.length, filmSeconds: rows.length ? rows.length / fps : 0 },
  head,
  headShort: head.slice(0, 7),
  branch,
  distIndex,
  distMtime: new Date(distTime).toISOString(),
  headCommitTime: new Date(headTime).toISOString(),
  distOlderThanHead: stale,
  gpu,
  page: chromeState,
  distinctFrames: distinct,
  errors,
  fov: {
    contract: `one smootherstep ${DESCENT.fov0} -> ${DESCENT.fov1} over ${DESCENT.to - DESCENT.from} s, zero slope at both ends`,
    roundingQuantum: quantum,
    samples: fovSamples,
    peakSlope: { t: peak.t, value: Number(peak.v.toFixed(3)) },
    peakContract: Number(((DESCENT.fov1 - DESCENT.fov0) * 1.875 / (DESCENT.to - DESCENT.from)).toFixed(3)),
    worstDeviation: { t: worst.t, fov: worst.fov, contract: Number(contractFov(worst.t).toFixed(4)), delta: Number(Math.abs(worst.fov - contractFov(worst.t)).toFixed(5)) },
    secondDifference: { steps: STEPS, ends, quantumBoundAtLargestStep: Number(quantumSecond.toFixed(2)) }
  },
  frames: rows,
  film,
  startedAt,
  endedAt,
  seconds: Number(seconds.toFixed(1))
};
sidecar.aim = FRAME_CONSTANTS
  ? {
      contract: "frame.ts worldFrame, read from source: world = [x*S, (STREET+y)*S, ORIGIN_Z + z*S]",
      constants: FRAME_CONSTANTS,
      seam,
      peakPitchRate: { t: peakPitch.t, value: Number((peakPitch.dpitch ?? 0).toFixed(1)) },
      rows: aimRows
    }
  : { skipped: "frame constants not found in src/islands/world/" };
await writeFile(join(out, "sidecar.json"), JSON.stringify(sidecar, null, 1) + "\n");
await writeFile(
  join(out, "fov.tsv"),
  ["t\tfov\tdfov_dt\tfov_contract"]
    .concat(
      fovSamples.map((s) => {
        const v = dfov(s.t);

        return `${s.t.toFixed(4)}\t${s.fov.toFixed(2)}\t${v === null ? "" : v.toFixed(3)}\t${contractFov(s.t).toFixed(4)}`;
      })
    )
    .join("\n") + "\n"
);

const NL = String.fromCharCode(10);
if (aimRows.length) {
  const cols = ["t", "pitch_deg", "yaw_deg", "pitch_rate_deg_s", "yaw_rate_deg_s", "range_m", "cam_y_cutscene"];
  const fmt = (r) =>
    [
      r.t.toFixed(4),
      r.pitch.toFixed(3),
      r.yaw.toFixed(3),
      Number.isFinite(r.dpitch) ? r.dpitch.toFixed(2) : "",
      Number.isFinite(r.dyaw) ? r.dyaw.toFixed(2) : "",
      r.range.toFixed(2),
      r.cam[1].toFixed(3)
    ].join("\t");
  await writeFile(join(out, "aim.tsv"), [cols.join("\t"), ...aimRows.map(fmt)].join(NL) + NL);
}

/* ---------------------------------------------------------------- the table */

console.log(`\nroute ${route}  ${api}  head ${head.slice(0, 7)}${branch === "HEAD" ? " (detached)" : ` on ${branch}`}  ${vw}x${vh}  ${rows.length || fovN} frames  ${seconds.toFixed(1)} s`);
console.log(`gpu   ${gpu}`);
if (chromeState) {
  console.log(
    `page  mode ${chromeState.mode}  record ${chromeState.record.display}/${chromeState.record.opacity} z${chromeState.record.zIndex}  ` +
      `hud ${chromeState.hud.display}/${chromeState.hud.opacity} z${chromeState.hud.zIndex}`
  );
  console.log(
    `scroll innerHeight ${chromeState.scroll.innerHeight}  documentElement.scrollHeight ${chromeState.scroll.documentScrollHeight}  ` +
      `body.scrollHeight ${chromeState.scroll.bodyScrollHeight}  scrollY ${chromeState.scroll.scrollY}`
  );
}

if (!fovOnly) {
  console.log(`\n| frame | t | band | pose | fov | pos (world m) | look (cutscene m) |`);
  console.log(`| --- | --- | --- | --- | --- | --- | --- |`);
  for (const r of rows) {
    if (r.frame % 10 !== 1 && r.frame !== rows[rows.length - 1].frame) continue;
    console.log(
      `| ${r.frame} | ${r.t.toFixed(3)} | ${r.band} | ${r.pose} | ${r.fov.toFixed(2)} | ${r.pos.map((x) => x.toFixed(2)).join(", ")} | ${r.look.map((x) => x.toFixed(2)).join(", ")} |`
    );
  }
  console.log(`\ndistinct frames by sha256  ${distinct} of ${rows.length}${distinct === rows.length ? "  (every frame differs)" : "  ** REPEATED FRAMES **"}`);
}

console.log(`\nfov(t)  sampled at ${fps}/s from window.${api}.telemetry().fov`);
console.log(`| t | fov | dfov/dt deg/s | contract |`);
console.log(`| --- | --- | --- | --- |`);
for (const s of fovSamples) {
  // Every tenth of a second, plus the ends, the midpoint, and the seam at 2.6 s.
  const tenth = Math.abs(s.t * 10 - Math.round(s.t * 10)) < 1e-6;
  if (!tenth && ![DESCENT.from, 1.3, DESCENT.to, fovTo].some((x) => near(s.t, x))) continue;
  const v = dfov(s.t);
  console.log(`| ${s.t.toFixed(3)} | ${s.fov.toFixed(2)} | ${v === null ? "—" : v.toFixed(2)} | ${contractFov(s.t).toFixed(3)} |`);
}
console.log(`\nmax |dfov/dt|  ${Math.abs(peak.v).toFixed(3)} deg/s at t ${peak.t.toFixed(3)}  (contract peak ${((DESCENT.fov1 - DESCENT.fov0) * 1.875 / (DESCENT.to - DESCENT.from)).toFixed(3)})`);
console.log(`worst deviation from the contract curve  ${Math.abs(worst.fov - contractFov(worst.t)).toFixed(5)} deg at t ${worst.t.toFixed(3)}  (driver rounding quantum ${quantum})`);
console.log(`second difference at both ends  (channel resolution +-${quantum} deg; the contract is differenced the same way, so read the measurement against it)`);
console.log(`| end | h s | measured deg/s^2 | contract deg/s^2 | gap | slope over 1 frame | slope over h |`);
console.log(`| --- | --- | --- | --- | --- | --- | --- |`);
for (const e of ends) {
  for (const [name, v] of [["start", e.start], ["end", e.end]]) {
    const gap = v.measured === null ? null : v.measured - v.contract;
    console.log(
      `| ${name} | ${e.step} | ${v.measured === null ? "-" : v.measured.toFixed(3)} | ${v.contract.toFixed(3)} | ${gap === null ? "-" : gap.toFixed(3)} | ${v.slope1.toFixed(4)} deg | ${v.slopeH.toFixed(3)} deg/s |`
    );
  }
}
console.log(`quantisation bound on the second difference  +-${quantumSecond.toFixed(2)} deg/s^2 at h=${STEPS[0]}, +-${((4 * quantum) / (STEPS[1] * STEPS[1])).toFixed(2)} at h=${STEPS[1]}`);
if (seam) {
  console.log(
    `aim  calibration: at t ${DESCENT.to.toFixed(3)} the camera stands at cutscene y ${seam.eyeAtSeam.toFixed(3)} m against EYE ${FRAME_CONSTANTS.eye}  (delta ${Math.abs(seam.eyeAtSeam - FRAME_CONSTANTS.eye).toFixed(3)} m)`
  );
  console.log(`| | t | pitch deg | aim range m | pitch rate deg/s |`);
  console.log(`| --- | --- | --- | --- | --- |`);
  console.log(`| typical, 0.1 s before the seam | ${seam.from.toFixed(3)} | ${seam.pitchBefore.toFixed(3)} | ${seam.rangeBefore.toFixed(2)} | ${seam.typicalPitchRate.toFixed(1)} |`);
  console.log(`| seam | ${seam.t.toFixed(3)} | ${seam.pitchAt.toFixed(3)} | ${seam.rangeAt.toFixed(2)} | ${seam.pitchRate.toFixed(1)} |`);
  console.log(
    `seam step  ${seam.pitchStep.toFixed(3)} deg of pitch and ${seam.yawStep.toFixed(3)} deg of yaw in one frame; the aim point moves from ${seam.rangeBefore.toFixed(1)} m ahead to ${seam.rangeAt.toFixed(1)} m ahead`
  );
  console.log(`peak pitch rate over the window  ${Math.abs(peakPitch.dpitch ?? 0).toFixed(1)} deg/s at t ${peakPitch.t.toFixed(3)}`);
}
console.log(`\nsidecar ${join(out, "sidecar.json")}`);
if (film) console.log(`film    ${film}`);
if (errors.length) {
  console.log(`\nFAIL  ${errors.length} page error(s) during the sweep:`);
  console.log(errors.slice(0, 8).join("\n"));
}
if (stale && !allowStale) {
  console.log(`\nFAIL  dist was built at ${new Date(distTime).toISOString()}, before head ${head.slice(0, 7)} (${new Date(headTime).toISOString()}); rebuild before capturing.`);
}
if (errors.length || (stale && !allowStale) || (!fovOnly && distinct === 0)) process.exitCode = 1;
