/**
 * The film, fast: real time, off the canvas, not evidence.
 *
 * `record-cutscene.mjs` is the master tier. It steps the clock one frame at a
 * time and reads 1 824 framebuffers back at 1440×900, which is exact and pricey:
 * about eleven minutes for thirty seconds of film. Every camera fix tonight paid
 * that price again, which is the wrong trade when the question is "does this pan
 * feel right".
 *
 * This is the other tier. It plays the sequence at whatever the browser gives us,
 * records the canvas with `MediaRecorder`, and hands back something you can watch
 * in under a minute. It is NOT frame-exact: frames are whatever rAF delivered, the
 * timestamps are the browser's, and a dropped frame is simply missing. So:
 *
 *   iterate on preview, sign off on master.
 *
 * No measurement is ever taken from a preview, and no preview is ever presented as
 * the film. The filename says which tier it is, and so does the sidecar.
 *
 *   node scripts/preview-cutscene.mjs --route=/cutscene
 *   node scripts/preview-cutscene.mjs --size=720x450 --fps=30 --out=renders/x/preview-1.webm
 *
 *   --url      dev server root                  http://127.0.0.1:4321
 *   --route    path on the dev server           /cutscene
 *   --api      window key override              __cutscene
 *   --out      the webm                         renders/preview/cutscene-preview.webm
 *   --mp4      also convert to this mp4         (empty: no conversion)
 *   --size     viewport                         1440x900
 *   --fps      captureStream's requested rate   60
 *   --bitrate  MediaRecorder kbps               12000
 *   --speed    1 plays at 1×; 2 plays at double  1
 *   --headless 0 to watch it                    1
 *
 * One Chrome at a time, same as the master tier.
 */
import { chromium } from "playwright";
import { claim, luma, lumaLine, mode, provenance } from "./provenance.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    // Keep everything after the first "=", so a query string survives: --route=/cutscene?bare=1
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
const out = resolve(root, argv.out || "renders/preview/cutscene-preview.webm");
const mp4 = argv.mp4 ? resolve(root, argv.mp4) : null;
const [w, h] = (argv.size || "1440x900").split("x").map(Number);
const fps = Number(argv.fps || 60);
const kbps = Number(argv.bitrate || 12000);
const speed = Number(argv.speed || 1);
const headless = argv.headless !== "0";

const t0 = Date.now();
const report = (line) => console.log(line);

const browser = await chromium.launch({
  headless,
  args: ["--use-gl=angle", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"]
});
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

await page.goto(`${base}${route}`, { waitUntil: "load" });
await page.waitForFunction((key) => Boolean(window[key]?.ready), api, { timeout: 120000 });

const renderer = await page.evaluate(() => {
  const gl = document.querySelector("canvas")?.getContext("webgl2");
  const dbg = gl?.getExtension("WEBGL_debug_renderer_info");
  return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "unknown";
});

/* The sequence, played at wall-clock speed and recorded off the canvas. */
const result = await page.evaluate(
  async ({ key, fps, kbps, speed }) => {
    const cc = window[key];
    const canvas = document.querySelector("canvas");
    if (!canvas) throw new Error("no canvas");
    const total = 30.4;
    // The driver's clock is the film's; play it at 1× (or `speed`×) and let the
    // browser hand us whatever frames it hands us.
    const stream = canvas.captureStream(fps);
    const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) =>
      MediaRecorder.isTypeSupported(m)
    );
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: kbps * 1000 });
    const chunks = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const done = new Promise((res) => (rec.onstop = res));
    rec.start(250);
    const wall = performance.now();
    let drawn = 0;
    await new Promise((res) => {
      const tick = () => {
        const t = Math.min(total - 1 / 60, ((performance.now() - wall) / 1000) * speed);
        cc.step(t);
        drawn += 1;
        if (t >= total - 1 / 60) return res();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    rec.stop();
    await done;
    const blob = new Blob(chunks, { type: mime });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 1) s += String.fromCharCode(buf[i]);
    return { data: btoa(s), mime, frames: drawn, wall: (performance.now() - wall) / 1000 };
  },
  { key: api, fps, kbps, speed }
);

await mkdir(dirname(out), { recursive: true });
await writeFile(out, Buffer.from(result.data, "base64"));

let duration = null;
if (mp4) {
  await mkdir(dirname(mp4), { recursive: true });
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", out, "-r", String(fps), "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", mp4], {
    stdio: ["ignore", "ignore", "inherit"]
  });
  const probe = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames,duration,width,height", "-of", "default=nw=1", mp4], {
    encoding: "utf8"
  });
  duration = Object.fromEntries(
    probe
      .trim()
      .split("\n")
      .map((l) => l.split("="))
      .filter((p) => p.length === 2)
  );
}

const prov = provenance();
const lum = mp4 ? luma(mp4) : null;
const sidecar = {
  tier: "preview",
  commit: prov.commit,
  short: prov.short,
  dirty: prov.dirty,
  at: prov.at,
  luma: lum,
  evidence: false,
  route,
  size: `${w}x${h}`,
  fps_requested: fps,
  speed,
  frames_drawn: result.frames,
  wall_seconds: Math.round(result.wall * 10) / 10,
  encode_seconds: Math.round((Date.now() - t0) / 100) / 10,
  renderer,
  webm: out,
  mp4,
  probe: duration,
  console_errors: errors,
  note: "Real-time canvas capture. Frames are whatever rAF delivered: not frame-exact, never evidence. Use record-cutscene.mjs for the master."
};
await writeFile(out.replace(/\.webm$/, ".preview.json"), JSON.stringify(sidecar, null, 2));
// The commit goes into the CAPTURE sidecar too, beside the file a report points
// at, so nothing downstream can mistake a 13:30 render for tonight's.
const claimed = claim(mp4 ?? out, prov, {
  tier: "preview",
  evidence: false,
  mode: mode(route),
  route,
  size: `${w}x${h}`,
  frames_drawn: result.frames,
  probe: duration,
  luma: lum
}, { strict: argv.strict === "1" });

report(`tier      preview (not evidence)`);
report(`gpu       ${renderer}`);
report(`drawn     ${result.frames} frames in ${result.wall.toFixed(1)} s of wall clock at ${speed}x`);
report(`webm      ${out}`);
if (mp4) report(`mp4       ${mp4}${duration ? `  ${duration.nb_read_frames ?? "?"} frames  ${duration.duration ?? "?"} s  ${duration.width}x${duration.height}` : ""}`);
report(`commit    ${prov.short}${prov.dirty ? " (dirty worktree)" : " (clean worktree)"}`);
report(lumaLine(lum));
if (claimed.stale) report(`STALE     replaced a capture written from ${String(claimed.before?.commit).slice(0, 8)}`);
report(`capture   ${claimed.sidecar}`);
report(`total     ${Math.round((Date.now() - t0) / 100) / 10} s`);
if (errors.length) report(`console   ${errors.length} error(s): ${errors[0]}`);
await browser.close();
