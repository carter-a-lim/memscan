/**
 * The whole film, stepped: 1824 frames at 60 fps, stitched and probed.
 *
 *   node scripts/record-cutscene.mjs --route=/cutscene
 *   node scripts/record-cutscene.mjs --route=/greybox --out=renders/MEMS-21/fixture/greybox.mp4
 *
 * Every frame is asked for, one at a time, in film order, so what comes out is
 * the film's frame and not a frame that happens to share its time: the driver
 * keeps state between frames (see shoot-cutscene.mjs). The stitched file is
 * probed for frame count, duration and size before it is moved into place — a
 * truncated mux is never evidence — and the telemetry is written beside it.
 *
 *   --route     path on the dev server                /cutscene
 *   --url       dev server root                       http://127.0.0.1:4321
 *   --api       window key override                   __cutscene (__greybox on /greybox)
 *   --out       the mp4                               renders/MEMS-21/cutscene-world.mp4
 *   --size      1440x900, which is the reference size
 *   --fps       60
 *   --limit     stop after N frames, for a smoke pass
 *   --from/--to photograph one window of the film (frames still stepped from 1)
 *   --quick     the four stations and the four cuts only, as a short film
 *   --allow-gaps  mux even if frames failed (reported, never silently)
 *   --allow-software  accept a SwiftShader/llvmpipe renderer (never for evidence)
 *   --headless 0 to watch it                          headless by default
 */
import { chromium } from "playwright";
import { claim, luma, lumaLine, mode, provenance } from "./provenance.mjs";
import { mkdir, writeFile, rm, rename, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    // Keep everything after the FIRST "=", so a query string survives:
    // --route=/cutscene?bare=1&outline=1. Splitting on every "=" turned that into
    // "?bare", which silently dropped every flag after the first and is why a
    // capture could be asked for outlines and come back without them.
    const eq = arg.indexOf("=");
    const k = eq === -1 ? arg : arg.slice(0, eq);
    const v = eq === -1 ? undefined : arg.slice(eq + 1);
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const base = (argv.url || process.env.URL || "http://127.0.0.1:4321").replace(/\/$/, "");
const route = argv.route || "/cutscene";
const api = argv.api || (route.includes("greybox") ? "__greybox" : "__cutscene");
const out = argv.out || "renders/MEMS-21/cutscene-world.mp4";
const [W, H] = (argv.size || "1440x900").split("x").map(Number);
const FPS = Number(argv.fps || 60);
const limit = argv.limit ? Number(argv.limit) : null;
const quick = argv.quick === "1";
const allowGaps = argv["allow-gaps"] === "1";
const allowSoftware = argv["allow-software"] === "1";
const headless = argv.headless !== "0";
const ff = process.env.FFMPEG_DIR || "C:/ffmpeg/bin";

/** The locked film: 1824 frames, t = (n-1)/60, 30.400 s. */
const STATIONS = [156, 900, 1537, 1824];
const CUTS = [493, 583, 1393, 1669];
/** A quick pass: each station and each cut, with two frames either side to read the cut. */
const QUICK = [...new Set([...STATIONS, ...CUTS.flatMap((c) => [c - 2, c - 1, c, c + 1, c + 2])])].sort((a, b) => a - b);

// --from/--to take a window out of the film: `shotAt` is total and stateless, so
// frame 480 of a window is frame 480 of the film.
const FROM = Math.max(1, Number(argv.from ?? 1));
const TO = Math.min(1824, Number(argv.to ?? 1824));
const frames = quick
  ? QUICK
  : Array.from({ length: Math.max(0, Math.min(limit ?? 1824, TO - FROM + 1)) }, (_, i) => i + FROM);
const outAbs = join(root, out);
const workDir = join(dirname(outAbs), ".frames");
const tmpMp4 = join(dirname(outAbs), `${out.split(/[\\/]/).pop().replace(/\.mp4$/, "")}.tmp-${Date.now()}.mp4`);
const pad = (n) => String(n).padStart(4, "0");
const time = (s) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 26 });

/* --------------------------------------------------------------- the capture */
await mkdir(workDir, { recursive: true });
for (const f of await readdir(workDir)) if (f.endsWith(".png")) await rm(join(workDir, f));

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (headless) args.push("--use-angle=d3d11", "--use-gl=angle");
const browser = await chromium.launch({ channel: "chrome", headless, args });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const noise = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));

await page.goto(`${base}${route}`, { waitUntil: "load" });
const gpu = await page.evaluate(() => {
  const c = document.createElement("canvas").getContext("webgl2");
  const d = c && c.getExtension("WEBGL_debug_renderer_info");
  return d ? String(c.getParameter(d.UNMASKED_RENDERER_WEBGL)) : "none";
});
const software = /swiftshader|llvmpipe|software|basic render/i.test(gpu);
const ready = await page
  .waitForFunction((key) => window[key] && window[key].ready === true, api, { timeout: 45000 })
  .then(() => true)
  .catch(() => false);
if (!ready) {
  console.log(`FAIL  ${route} never reported window.${api}.ready within 45 s`);
  if (noise.length) console.log(noise.slice(0, 8).join("\n"));
  await browser.close();
  process.exit(1);
}
await page.waitForTimeout(1000);

console.log(
  `record ${quick ? `quick: ${frames.length} frames` : limit ? `first ${frames.length} frames` : "1824 frames"} at ${FPS} fps  ${W}x${H}  ${route}  head ${run("git", ["rev-parse", "HEAD"]).trim().slice(0, 7)}`
);
console.log(`gpu   ${gpu}${software ? "  ** SOFTWARE RENDERER **" : ""}`);

const started = Date.now();
const rows = [];
const missing = [];
let last = 0;

for (let n = 0; n < frames.length; n += 1) {
  const f = frames[n];
  const t = (f - 1) / 60;
  let live = null;
  for (let attempt = 1; attempt <= 3 && !live; attempt += 1) {
    try {
      live = await page.evaluate(
        async ({ key, tt }) => {
          window[key].step(tt);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const s = window[key];
          const fn = (v) => (typeof v === "function" ? v() : v);
          return { tele: fn(s.telemetry) ?? {}, calls: fn(s.calls), fps: fn(s.fps) };
        },
        { key: api, tt: t }
      );
      await page.screenshot({ path: join(workDir, `frame-${pad(f)}.png`) });
    } catch (e) {
      live = null;
      await page.waitForTimeout(150 * attempt);
      if (attempt === 3) {
        missing.push({ frame: f, error: String(e && e.message ? e.message : e) });
        console.log(`  frame ${f} failed after 3 attempts: ${e && e.message ? e.message : e}`);
      }
    }
  }
  if (live) {
    const tele = live.tele;
    rows.push({
      i: f,
      t: Number(tele.t ?? t),
      band: tele.band ?? null,
      pose: tele.pose ?? null,
      pos: tele.pos ?? null,
      rot: tele.rot ?? null,
      fov: tele.fov ?? null,
      cut: typeof tele.cut === "boolean" ? tele.cut : null,
      calls: Number.isFinite(live.calls) ? live.calls : null,
      fps: Number.isFinite(live.fps) ? live.fps : null
    });
  }
  const elapsed = (Date.now() - started) / 1000;
  if (n % 150 === 149 || n === frames.length - 1) {
    const rate = (n + 1) / elapsed;
    const left = (frames.length - n - 1) / rate;
    console.log(`  ${String(n + 1).padStart(4)}/${frames.length}  ${rate.toFixed(1)} frames/s  ${time(elapsed)} elapsed  ~${time(left)} left`);
  }
}
await browser.close();

/* ------------------------------------------------------- telemetry, first */
const jsonl = out.replace(/\.mp4$/, ".telemetry.jsonl");
await writeFile(join(root, jsonl), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
const captureTime = (Date.now() - started) / 1000;

if (missing.length && !allowGaps) {
  console.log(`\nFAIL  ${missing.length} frame(s) could not be captured: ${missing.slice(0, 12).map((m) => m.frame).join(", ")}. Nothing muxed.`);
  process.exit(1);
}

if (software && !allowSoftware) {
  console.log(`\nFAIL  software renderer (${gpu}); this is not a capture. Nothing muxed. --allow-software to override.`);
  process.exit(2);
}

/* --------------------------------------------------------------- the mux */
const pattern = join(workDir, "frame-%04d.png");
const t0 = Date.now();
run(`${ff}/ffmpeg.exe`, [
  "-v", "error", "-y",
  ...(quick ? [] : ["-framerate", String(FPS)]),
  // A window does not start at frame 1, and image2 will happily look for a file
  // that cannot exist rather than say so.
  ...(frames.length ? ["-start_number", String(frames[0])] : []),
  "-i", pattern,
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "medium",
  "-r", String(FPS),
  tmpMp4
]);
const muxTime = (Date.now() - t0) / 1000;

/* ------------------------------------------------------------- the probe */
const probe = JSON.parse(
  run(`${ff}/ffprobe.exe`, ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_streams", "-of", "json", tmpMp4])
).streams[0];
const got = {
  frames: Number(probe.nb_read_frames),
  seconds: Number(probe.duration),
  width: Number(probe.width),
  height: Number(probe.height),
  fps: probe.r_frame_rate
};
const wantFrames = frames.length;
const wantSeconds = wantFrames / FPS;

console.log(`\ncapture ${time(captureTime)}  mux ${muxTime.toFixed(1)} s`);
console.log(`probe   ${got.frames} frames  ${got.seconds} s  ${got.width}x${got.height}  ${got.fps}   (wanted ${wantFrames} frames, ${wantSeconds.toFixed(3)} s)`);

const framesOk = got.frames === wantFrames;
const sizeOk = got.width === W && got.height === H;
const secondsOk = Math.abs(got.seconds - wantSeconds) <= 0.02;

if (!framesOk || !sizeOk || !secondsOk) {
  console.log(`\nFAIL  the mux does not match the capture and was NOT moved into place: ${tmpMp4}`);
  console.log(`      frames ${framesOk ? "ok" : "MISMATCH"}, size ${sizeOk ? "ok" : "MISMATCH"}, seconds ${secondsOk ? "ok" : "MISMATCH"}`);
  process.exit(1);
}

// The commit this window was drawn from, written beside it before anything is
// reported: a capture is deliverable only if its sidecar names the commit and
// that commit is the head being described.
await rename(tmpMp4, outAbs);
await rm(workDir, { recursive: true, force: true });

const prov = provenance();
const lum = luma(outAbs, { stride: 5 });
const claimed = claim(outAbs, prov, {
  tier: "master",
  evidence: true,
  mode: mode(route),
  route,
  size: `${W}x${H}`,
  frames: { from: frames[0] ?? 1, to: frames[frames.length - 1] ?? 1, drawn: got.frames },
  seconds: got.seconds,
  telemetry: jsonl,
  luma: lum
}, { strict: argv.strict === "1" });

const bandAt = (f) => rows.find((r) => r.i === f);
console.log(`\nfilm    ${out}  accepted: ${got.frames} frames at ${got.fps}, ${got.seconds} s, ${got.width}x${got.height}`);
console.log(`sidecar ${jsonl}  (${rows.length} row(s))`);
console.log(`commit  ${prov.short}${prov.dirty ? " (dirty worktree)" : " (clean worktree)"}`);
console.log(lumaLine(lum));
if (claimed.stale) console.log(`STALE   replaced a capture written from ${String(claimed.before?.commit).slice(0, 8)}`);
console.log(`capture ${claimed.sidecar}`);
if (quick) {
  console.log(`        this is a QUICK pass: stations ${STATIONS.join(", ")} and cuts ${CUTS.join(", ")}, ${frames.length} of 1824 frames. It is not the film.`);
}
for (const f of [1, 156, 493, 583, 900, 1393, 1537, 1669, 1824]) {
  const r = bandAt(f);
  if (r) console.log(`  ${String(f).padStart(4)}  t ${r.t.toFixed(3)}  ${String(r.band).padEnd(6)} ${String(r.pose).padEnd(5)} calls ${r.calls}`);
}
if (missing.length) console.log(`\ngaps: ${missing.map((m) => m.frame).join(", ")} (muxed because --allow-gaps)`);
if (noise.length) console.log(`\nconsole from the route (${noise.length}):\n${noise.slice(0, 8).join("\n")}`);
