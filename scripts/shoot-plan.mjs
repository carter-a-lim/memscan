#!/usr/bin/env node
/**
 * The plan view, photographed: the three settled framings and the push between
 * two of them, stepped from the route's own driver at 1440 x 900.
 *
 *   node scripts/shoot-plan.mjs --out=renders/MEMS-29/plan
 *   node scripts/shoot-plan.mjs --only=stills
 *   node scripts/shoot-plan.mjs --only=push --url=http://127.0.0.1:4441
 *
 * The driver is `window.__plan` (contract: ready, step, hold, orbit, telemetry,
 * calls, fps, push). A pose is stepped, two frames are allowed to land, and the
 * page is photographed: nothing here depends on a rAF recording, so a capture is
 * a still of a still.
 *
 * Every image gets a sidecar naming the commit it came from and its own luma, and
 * the run writes one JSON with all of them. A capture is only deliverable if the
 * commit in its sidecar is the head - this script prints the head it recorded and
 * the dirty flag beside it, so a stale file cannot pass as new.
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}

const base = (argv.url || "http://127.0.0.1:4441").replace(/\/$/, "");
const route = argv.route || "/plan";
const out = resolve(argv.out || "renders/MEMS-29/plan");
const only = argv.only || "all";
const width = Number(argv.w || 1440);
const height = Number(argv.h || 900);
const fps = Number(argv.fps || 60);

const git = (args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};
const head = git(["rev-parse", "--short", "HEAD"]);
const dirty = git(["status", "--porcelain"]).length > 0;

/** Mean and percentile luma of one image, decoded the way the gates read a frame. */
function luma(file) {
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-vf", "scale=160:100:flags=area", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
    { maxBuffer: 1 << 24 }
  );
  const n = raw.length;
  const hist = new Float64Array(256);
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    hist[raw[i]] += 1;
    sum += raw[i];
  }
  const at = (p) => {
    let acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v];
      if (acc / n >= p) return v;
    }
    return 255;
  };
  return {
    mean: Number((sum / n).toFixed(2)),
    p05: at(0.05),
    p50: at(0.5),
    p95: at(0.95),
    dark: Number(((Array.from(hist.slice(0, 10)).reduce((a, b) => a + b, 0) / n) * 100).toFixed(2))
  };
}

mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=default", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const logs = [];
page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 120000 });
await page.evaluate(() => {
  document.documentElement.dataset.capture = "1";
});

const renderer = await page.evaluate(() => {
  const c = document.querySelector("canvas");
  const gl = c?.getContext("webgl2") || c?.getContext("webgl");
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown";
});

const settle = () =>
  page.evaluate(
    () =>
      new Promise((r) => {
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)));
      })
  );

const shots = [];

if (only === "all" || only === "stills") {
  for (const [name, label] of [
    ["plan", "a-plan"],
    ["lower", "b-lower"],
    ["near", "c-near"]
  ]) {
    await page.evaluate((n) => window.__plan.step(n), name);
    await settle();
    const file = join(out, `${label}.png`);
    await page.screenshot({ path: file, type: "png" });
    const tele = await page.evaluate(() => window.__plan.telemetry());
    shots.push({ file, pose: name, ...tele, luma: luma(file) });
    console.log(`${label.padEnd(8)} ${JSON.stringify(tele.pos)}  luma ${luma(file).mean}`);
  }
}

if (only === "all" || only === "push") {
  const seconds = await page.evaluate(() => window.__plan.push);
  const frames = Math.round(seconds * fps);
  const dir = join(out, "push");
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const lums = [];
  for (let i = 0; i <= frames; i += 1) {
    const t = i / fps;
    await page.evaluate((tt) => window.__plan.step({ t: tt }), t);
    await settle();
    const file = join(dir, `f${String(i).padStart(4, "0")}.png`);
    await page.screenshot({ path: file, type: "png" });
    if (i % 30 === 0 || i === frames) {
      const l = luma(file);
      lums.push({ frame: i, t: Number(t.toFixed(3)), ...l });
    }
  }
  const mp4 = join(out, "plan-push-5s.mp4");
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-framerate", String(fps),
    "-i", join(dir, "f%04d.png"),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "slow",
    "-movflags", "+faststart", mp4
  ]);
  const webm = join(out, "plan-push-5s.webm");
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-framerate", String(fps),
    "-i", join(dir, "f%04d.png"),
    "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "34", "-row-mt", "1", "-pix_fmt", "yuv420p", webm
  ]);
  writeFileSync(
    join(out, "plan-push.capture.json"),
    JSON.stringify({ commit: head, dirty, fps, frames, seconds, renderer, luma: lums }, null, 1)
  );
  const mean = lums.reduce((a, b) => a + b.mean, 0) / lums.length;
  console.log(`push     ${frames + 1} frames, ${seconds} s at ${fps} fps, mean luma ${mean.toFixed(1)}`);
  console.log(`         ${mp4}`);
  console.log(`         ${webm}`);
}

writeFileSync(
  join(out, "plan.capture.json"),
  JSON.stringify({ commit: head, dirty, size: [width, height], renderer, shots, logs: logs.slice(-40) }, null, 1)
);

const start = await page.evaluate(() => window.__plan.telemetry());
console.log(`\nhead ${head}${dirty ? " + dirty worktree" : ""}   renderer ${renderer}`);
console.log(`calls ${start.calls}   fps ${start.fps.toFixed(1)}`);
if (logs.length) console.log(`console:\n  ${logs.slice(-12).join("\n  ")}`);

await browser.close();
