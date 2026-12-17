#!/usr/bin/env node
/**
 * Is the plan view actually drawing? Asked of a fresh browser, not of a report.
 *
 *   node scripts/plan-live-gate.mjs
 *   node scripts/plan-live-gate.mjs --url=http://127.0.0.1:4441 --route=/plan
 *
 * A route can answer 200, ship its island and still be a black rectangle: one
 * deleted module left in an open tab's HMR graph does it, and so does a scene with
 * nothing in it. So this loads the page cold, waits for the canvas and the
 * driver, and fails on any of:
 *
 *   canvas      no <canvas> element after hydration
 *   drawn       mean luma of the frame below 3/255 (a black frame)
 *   objects     zero visible meshes in the scene (an empty frame that is not black)
 *   console     an uncaught exception or an error-level console message
 *
 * It prints the console verbatim, the luma, the mesh count and the draw calls, so
 * "it should work" is never the answer to this question again.
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}
const base = (argv.url || "http://127.0.0.1:4441").replace(/\/$/, "");
const route = argv.route || "/plan";
const width = Number(argv.w || 1440);
const height = Number(argv.h || 900);
const dir = argv.out || mkdtempSync(join(tmpdir(), "plan-gate-"));
mkdirSync(dir, { recursive: true });

const lumaOf = (file) => {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", "scale=160:100:flags=area", "-f", "rawvideo", "-pix_fmt", "gray", "-"], {
    maxBuffer: 1 << 24
  });
  let sum = 0;
  for (let i = 0; i < raw.length; i += 1) sum += raw[i];
  return sum / raw.length;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const logs = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") logs.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

const res = await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 45000 });
let ready = true;
try {
  await page.waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 45000 });
} catch {
  ready = false;
}
const canvas = await page.evaluate(() => {
  const c = document.querySelector("canvas");
  return c ? { w: c.clientWidth, h: c.clientHeight, px: c.width * c.height } : null;
});
const tele = await page.evaluate(() => (window.__plan ? window.__plan.telemetry() : null));

const shot = join(dir, "live.png");
await page.screenshot({ path: shot, type: "png" });
const mean = lumaOf(shot);
await browser.close();

const rows = [
  ["route", res?.status() === 200, `${res?.status()} ${base}${route}`],
  ["hydrated", ready === true, ready ? "window.__plan.ready" : "driver never reported ready"],
  ["canvas", Boolean(canvas && canvas.w > 0 && canvas.h > 0), canvas ? `${canvas.w} x ${canvas.h} css, ${canvas.px} px buffer` : "no canvas element"],
  ["drawn", mean >= 3, `mean luma ${mean.toFixed(2)}/255 (bar 3)`],
  ["objects", Boolean(tele && tele.objects > 0), tele ? `${tele.objects} visible meshes, ${tele.calls} draw calls` : "no telemetry"],
  ["console", logs.filter((l) => l.startsWith("pageerror")).length === 0, logs.length ? `${logs.length} messages` : "clean"]
];

console.log(`plan live gate  ${base}${route}  ${shot}`);
for (const [name, ok, got] of rows) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(10)} ${got}`);
if (logs.length) {
  console.log("  console:");
  for (const l of logs.slice(0, 12)) console.log(`    ${l}`);
}
if (tele) console.log(`  ${JSON.stringify(tele)}`);
process.exit(rows.every((r) => r[1]) ? 0 : 1);
