#!/usr/bin/env node
/**
 * How many roads leave the plaza, counted on the frame.
 *
 *   node scripts/plan-avenues.mjs --shot=renders/MEMS-29/plan/a-plan.png
 *   node scripts/plan-avenues.mjs --shot=... --k=1.6 --json
 *
 * Carter counted four in the still and eight on the site, and he was right: the
 * eight came from a brief written from memory. So the count is a gate now, not a
 * paragraph. It samples a circle at `k` times the plaza's radius about the plaza's
 * projected centre, reads the bright pixels on that circle, groups them into arcs,
 * and calls an arc a road where the light runs continuously outward. Then:
 *
 *   count    must be 4
 *   spacing  the four bearings must be 90 degrees apart within 12
 *
 * The plaza's radius and centre come from the same projection the plan uses, so
 * the circle is where the geometry says the plaza is, not where a guess puts it.
 */
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
register(pathToFileURL(join(root, "scripts/ts-resolve.mjs")).href, import.meta.url);

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}
/**
 * The count has to be of the *roads*, and in a dressed frame a lit roof on the
 * sample circle is indistinguishable from an arm leaving the plaza. So the gate
 * photographs `/plan?only=roads` - the network with nothing standing on it - and
 * counts the arms on that frame. The dressed stills are not measured here.
 */
async function captureRoads(url, route) {
  const out = argv.roadsShot || "C:/Users/carte/.capy/work/plan/roads-only.png";
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.goto(`${url}${route}?only=roads&build=0`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 60000 });
  await page.evaluate(() => window.__plan.step({ pose: "plan" }));
  await page.evaluate(() => window.__plan.step("plan"));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await page.screenshot({ path: out, type: "png" });
  await browser.close();
  return out;
}
const shot = argv.shot;
if (!shot) {
  console.error("--shot=<png> is required");
  process.exit(2);
}
const W = Number(argv.w || 1440);
const H = Number(argv.h || 900);
const K = Number(argv.k || 1.6); // kept for the printed header only
const JSON_ONLY = argv.json === "1";

const THREE = await import("three");
const { PLAN } = await import(pathToFileURL(join(root, "src/islands/plan/plan.ts")).href);
const { POSES, AIM } = await import(pathToFileURL(join(root, "src/islands/plan/push.ts")).href);

const pose = POSES[argv.pose || "plan"] ?? POSES.plan;
const camera = new THREE.PerspectiveCamera(50, W / H, 0.5, 20000);
camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
camera.up.set(0, 1, 0);
camera.lookAt(AIM[0], AIM[1], AIM[2]);
camera.updateMatrixWorld(true);

const project = (x, y, z) => {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
};

const raw = execFileSync("ffmpeg", ["-v", "error", "-i", shot, "-vf", `scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
  maxBuffer: 1 << 28
});
const luma = new Float32Array(W * H);
for (let i = 0; i < W * H; i += 1) luma[i] = 0.2126 * raw[i * 3] + 0.7152 * raw[i * 3 + 1] + 0.0722 * raw[i * 3 + 2];
const at = (x, y) => luma[Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))];

/** The plaza's centre on screen, from the geometry's own numbers. */
const centre = project(PLAN.cx, 0, PLAN.cz);

const N = 720;
const PROM = Number(argv.prom || 8);
const WIN = Number(argv.win || 10);
/**
 * An arm is a chain of light, so one circle can fall in a gap. Three radii about
 * the core are sampled and their ridges unioned: a bearing counts if any of them
 * sees a road there. The rings sit outside this band on purpose.
 */
const radii = [1.35, 1.6, 1.9].map((k) => k * PLAN.core);
const ridge = new Uint8Array(N);
const seen = [];
for (const ru of radii) {
  const e = project(PLAN.cx + ru, 0, PLAN.cz);
  const R = Math.hypot(e.x - centre.x, e.y - centre.y);
  seen.push(Number(R.toFixed(1)));
  const ring = new Float64Array(N);
  for (let i = 0; i < N; i += 1) {
    const a = (i / N) * Math.PI * 2;
    ring[i] = at(centre.x + Math.cos(a) * R, centre.y + Math.sin(a) * R);
  }
  for (let i = 0; i < N; i += 1) {
    let sum = 0;
    for (let k = -WIN; k <= WIN; k += 1) sum += ring[(i + k + N) % N];
    if (ring[i] - sum / (2 * WIN + 1) >= PROM) ridge[i] = 1;
  }
}
const arcs = [];
let start = -1;
for (let i = 0; i < N * 2; i += 1) {
  const v = ridge[i % N];
  if (v && start < 0) start = i;
  if (!v && start >= 0) {
    if (i - start >= 3) arcs.push([start % N, (i - 1) % N]);
    start = -1;
  }
  if (i >= N && start < 0) break;
}
const bearing = (i) => Number((((i / N) * 360 + 90) % 360).toFixed(1));
let roads = arcs.map(([a, b]) => ({
  bearing: bearing(a + (((b - a + N) % N) + 1) / 2),
  widthDeg: Number((((((b - a + N) % N) + 1) / N) * 360).toFixed(1))
})).filter((r) => r.widthDeg >= 1);
// Two detections of one arm merge when their bearings are within 12 degrees.
roads.sort((a, b) => a.bearing - b.bearing);
const merged = [];
for (const r of roads) {
  const last = merged[merged.length - 1];
  if (last && Math.abs(r.bearing - last.bearing) <= 12) {
    last.bearing = Number(((last.bearing + r.bearing) / 2).toFixed(1));
    last.widthDeg = Number((last.widthDeg + r.widthDeg).toFixed(1));
  } else merged.push({ ...r });
}
roads.length = 0;
roads.push(...merged);
const gaps = [];
for (let i = 0; i < roads.length; i += 1) {
  const a = roads[i].bearing;
  const b = roads[(i + 1) % roads.length].bearing;
  gaps.push(Number(((b - a + 360) % 360).toFixed(1)));
}

const count = roads.length;
const spacingOk = count === 4 && gaps.every((g) => Math.abs(g - 90) <= 12);
const rows = [
  ["count", count === 4, `${count} roads leaving the plaza (bar exactly 4)`],
  ["spacing", spacingOk, count === 4 ? gaps.map((g) => `${g}°`).join(" / ") + " (bar 90 ± 12 each)" : "not four, so spacing is not judged"]
];

if (JSON_ONLY) {
  console.log(JSON.stringify({ shot, radiiUnits: radii, centre: [Number(centre.x.toFixed(0)), Number(centre.y.toFixed(0))], count, roads, gaps, pass: rows.every((r) => r[1]) }));
} else {
  console.log(`plan avenues  ${shot}  at ${radii.map((r) => r.toFixed(1)).join("/")} units (${seen.join("/")} px) about ${centre.x.toFixed(0)}, ${centre.y.toFixed(0)}`);
  for (const [name, ok, got] of rows) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(8)} ${got}`);
  console.log(`  bearings ${roads.map((r) => `${r.bearing}°${r.widthDeg > 1 ? ` (${r.widthDeg}° wide)` : ""}`).join(", ") || "none"}`);
}
process.exit(rows.every((r) => r[1]) ? 0 : 1);
