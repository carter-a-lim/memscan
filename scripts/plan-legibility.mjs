#!/usr/bin/env node
/**
 * Does the plan read as a plan? Four answers, measured on the capture.
 *
 *   node --experimental-strip-types scripts/plan-legibility.mjs --shot=renders/MEMS-29/plan/a-plan.png
 *   node --experimental-strip-types scripts/plan-legibility.mjs --shot=... --r=900 --json
 *
 * A look-straight-down still cannot tell anyone whether the layout reads, so this
 * asks the questions the order asks, on the frame itself, with the plan's own
 * geometry projected through the same lens that drew it:
 *
 *   height   from directly overhead nothing is taller than anything else, so the
 *            drawing has to say it: a shadow's length is the height. For every
 *            block this walks the shadow bearing on the image and measures the
 *            dark run behind it, then reports the median observed/predicted length
 *            and the correlation. Bar: median within 0.6..1.4 and r >= 0.55.
 *   value    roof luma against height, the second cue: r and the tall/short ratio.
 *            Bar: r >= 0.2 (reported, not gated hard - the shadow carries this).
 *   network  a road network is one connected thing: the share of the frame that is
 *            lit street outside every footprint, and the share of that mask in its
 *            largest connected component. Bar: largest >= 60 % of the mask.
 *   edge     the silhouette closes where the city ends: across the district's
 *            boundary, the share of a 40-px band that sits in the middle of the
 *            ladder. Bar: fade <= 0.35. Sides that leave the frame are skipped.
 *
 * The decode is ffmpeg, the projection is three's own camera, and the boxes are
 * `plan.ts`'s own blocks - so what this measures is what the frame drew.
 */
import { execFileSync } from "node:child_process";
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
const shot = argv.shot;
if (!shot) {
  console.error("--shot=<png> is required");
  process.exit(2);
}
const W = Number(argv.w || 1440);
const H = Number(argv.h || 900);
const JSON_ONLY = argv.json === "1";

const THREE = await import("three");
const { blocks, PLAN } = await import(pathToFileURL(join(root, "src/islands/plan/plan.ts")).href);
const { POSES, AIM } = await import(pathToFileURL(join(root, "src/islands/plan/push.ts")).href);

/** A pose by name, or a spherical one at `--r` / `--el` for the live route. */
const poseFrom = (name) => POSES[name] ?? POSES.plan;
let pose = poseFrom(argv.pose || "plan");
if (argv.r) {
  const az = Number(argv.az || 0);
  const el = Number(argv.el || 1.6);
  const r = Number(argv.r);
  const a = (az * Math.PI) / 180;
  const e = (el * Math.PI) / 180;
  pose = { pos: [AIM[0] + r * Math.sin(e) * Math.sin(a), AIM[1] + r * Math.cos(e), AIM[2] + r * Math.sin(e) * Math.cos(a)], look: AIM };
}

const camera = new THREE.PerspectiveCamera(50, W / H, 0.5, 20000);
camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
camera.up.set(0, 1, 0);
camera.lookAt(AIM[0], AIM[1], AIM[2]);
camera.updateMatrixWorld(true);
camera.updateProjectionMatrix();

const project = (x, y, z) => {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, front: v.z < 1 };
};
const inFrame = (p, m = 6) => p.front && p.x >= m && p.x <= W - m && p.y >= m && p.y <= H - m;

const raw = execFileSync(
  "ffmpeg",
  ["-v", "error", "-i", shot, "-vf", `scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  { maxBuffer: 1 << 28 }
);
const luma = new Float32Array(W * H);
for (let i = 0; i < W * H; i += 1) {
  luma[i] = (0.2126 * raw[i * 3] + 0.7152 * raw[i * 3 + 1] + 0.0722 * raw[i * 3 + 2]);
}
const at = (x, y) => luma[Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))];

/** The plan's own light: one bearing, one elevation, and the shadow's length law. */
const SHADOW_REACH = 1 / Math.tan((42 * Math.PI) / 180);
const BEARING = (218 * Math.PI) / 180;
const dirX = Math.sin(BEARING);
const dirZ = -Math.cos(BEARING);

const city = blocks();
const DECAY = Number(argv.decay || 30);

/* ----------------------------------------------------- 1. the shadow, walked */

const walks = [];
for (const b of city) {
  const edge = project(b.x + dirX * (b.d / 2), 0, b.z + dirZ * (b.d / 2));
  const tip = project(b.x + dirX * (b.d / 2) + dirX * b.h * SHADOW_REACH, 0, b.z + dirZ * (b.d / 2) + dirZ * b.h * SHADOW_REACH);
  if (!inFrame(edge) || !inFrame(tip)) continue;
  const dx = tip.x - edge.x;
  const dy = tip.y - edge.y;
  const len = Math.hypot(dx, dy);
  if (len < 8) continue;
  const ux = dx / len;
  const uy = dy / len;
  let run = 0;
  for (let s = 3; s < len * 2.4; s += 1) {
    if (at(edge.x + ux * s, edge.y + uy * s) <= DECAY) run = s;
    else if (run && s - run > 10) break;
  }
  walks.push({ h: b.h, predicted: len, observed: run });
}
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const pearson = (xs, ys) => {
  const n = xs.length;
  if (n < 4) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxy / Math.sqrt(Math.max(1e-9, sxx * syy));
};
const ratios = walks.map((w) => w.observed / Math.max(1, w.predicted));
const shadowRatio = median(ratios);
const shadowR = pearson(walks.map((w) => w.predicted), walks.map((w) => w.observed));

/* --------------------------------------------------------- 2. roof value */

const roofRows = [];
for (const b of city) {
  const c = project(b.x, b.h, b.z);
  if (!inFrame(c, 24)) continue;
  const half = Math.abs(project(b.x + b.w / 2, b.h, b.z).x - c.x);
  if (half < 7) continue;
  let sum = 0;
  for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) sum += at(c.x + dx, c.y + dy);
  roofRows.push({ h: b.h, v: sum / 25 });
}
const roofR = pearson(roofRows.map((r) => r.h), roofRows.map((r) => r.v));
const sorted = [...roofRows].sort((a, b) => a.h - b.h);
const dec = Math.max(1, Math.floor(sorted.length / 10));
const low = sorted.slice(0, dec).reduce((a, b) => a + b.v, 0) / dec;
const high = sorted.slice(-dec).reduce((a, b) => a + b.v, 0) / dec;

/* ------------------------------------------------------------ 3. network */

const inside = new Uint8Array(W * H);
for (const b of city) {
  const cs = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const c = Math.cos(b.ry);
    const s = Math.sin(b.ry);
    const lx = (sx * b.w) / 2;
    const lz = (sz * b.d) / 2;
    cs.push(project(b.x + lx * c + lz * s, 0, b.z - lx * s + lz * c));
  }
  if (!cs.every((p) => p.front)) continue;
  const x0 = Math.max(0, Math.floor(Math.min(...cs.map((p) => p.x))));
  const x1 = Math.min(W - 1, Math.ceil(Math.max(...cs.map((p) => p.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...cs.map((p) => p.y))));
  const y1 = Math.min(H - 1, Math.ceil(Math.max(...cs.map((p) => p.y))));
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) inside[y * W + x] = 1;
}

const LIT = Number(argv.lit || 40);
const mask = new Uint8Array(W * H);
let lit = 0;
for (let i = 0; i < W * H; i += 1) {
  if (!inside[i] && luma[i] >= LIT) {
    mask[i] = 1;
    lit += 1;
  }
}
const seen = new Uint8Array(W * H);
const stack = new Int32Array(W * H);
let largest = 0;
let pieces = 0;
for (let start = 0; start < W * H; start += 1) {
  if (!mask[start] || seen[start]) continue;
  let top = 0;
  stack[top++] = start;
  seen[start] = 1;
  let size = 0;
  while (top > 0) {
    const i = stack[--top];
    size += 1;
    const x = i % W;
    const y = (i - x) / W;
    if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
    if (x < W - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
    if (y > 0 && mask[i - W] && !seen[i - W]) { seen[i - W] = 1; stack[top++] = i - W; }
    if (y < H - 1 && mask[i + W] && !seen[i + W]) { seen[i + W] = 1; stack[top++] = i + W; }
  }
  if (size >= 200) pieces += 1;
  largest = Math.max(largest, size);
}

/* --------------------------------------------------------------- 4. edge */

const quad = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
for (const b of city) {
  const p = project(b.x, 0, b.z);
  if (!p.front) continue;
  quad.x0 = Math.min(quad.x0, p.x);
  quad.x1 = Math.max(quad.x1, p.x);
  quad.y0 = Math.min(quad.y0, p.y);
  quad.y1 = Math.max(quad.y1, p.y);
}
let middle = 0;
let sampled = 0;
const BAND = 40;
const walkBand = (x0, y0, ux, uy, steps, sides) => {
  for (let i = 0; i < steps; i += 1) {
    const x = x0 + ux * i;
    const y = y0 + uy * i;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const v = at(x, y);
    sides.total += 1;
    if (v >= 12 && v <= 72) middle += 1;
  }
};
const sides = { total: 0 };
if (quad.x0 > BAND) for (let i = 0; i < 120; i += 1) walkBand(quad.x0, quad.y0 + ((quad.y1 - quad.y0) * i) / 120, 1, 0, BAND, sides);
if (quad.x1 < W - BAND) for (let i = 0; i < 120; i += 1) walkBand(quad.x1, quad.y0 + ((quad.y1 - quad.y0) * i) / 120, -1, 0, BAND, sides);
if (quad.y0 > BAND) for (let i = 0; i < 120; i += 1) walkBand(quad.x0 + ((quad.x1 - quad.x0) * i) / 120, quad.y0, 0, 1, BAND, sides);
if (quad.y1 < H - BAND) for (let i = 0; i < 120; i += 1) walkBand(quad.x0 + ((quad.x1 - quad.x0) * i) / 120, quad.y1, 0, -1, BAND, sides);
sampled = sides.total;
const fadeShare = sampled ? middle / sampled : 1;

/* -------------------------------------------------------------- print */

const report = {
  shot,
  pose: argv.r ? `r${argv.r}` : argv.pose || "plan",
  blocks: city.length,
  shadow: { walked: walks.length, medianRatio: Number(shadowRatio.toFixed(2)), r: Number(shadowR.toFixed(2)) },
  roof: { sampled: roofRows.length, r: Number(roofR.toFixed(2)), lowDecile: Number(low.toFixed(1)), highDecile: Number(high.toFixed(1)), ratio: Number((high / Math.max(1e-6, low)).toFixed(2)) },
  network: { litShare: Number(((lit / (W * H)) * 100).toFixed(2)), largestShare: Number(((largest / Math.max(1, lit)) * 100).toFixed(1)), pieces },
  edge: { fadeShare: Number(fadeShare.toFixed(3)), sampled, quad: [quad.x0, quad.x1, quad.y0, quad.y1].map((v) => Number(v.toFixed(0))) }
};

const bars = [
  ["shadow · length", report.shadow.medianRatio >= 0.6 && report.shadow.medianRatio <= 1.4, `median observed/predicted ${report.shadow.medianRatio} over ${walks.length} walks (bar 0.6..1.4)`],
  ["shadow · r", report.shadow.r >= 0.55, `r ${report.shadow.r} (bar 0.55)`],
  ["value · roof r", report.roof.r >= 0.2, `r ${report.roof.r}, tall/short x${report.roof.ratio} (bar 0.2, reported)`],
  ["network · one piece", report.network.largestShare >= 60, `${report.network.largestShare}% in the largest of ${report.network.pieces} pieces (bar 60%)`],
  ["edge · closed", report.edge.fadeShare <= 0.35, `fade ${report.edge.fadeShare} over ${sampled} samples (bar 0.35)`]
];

if (JSON_ONLY) {
  console.log(JSON.stringify({ ...report, pass: bars.every((b) => b[1]) }));
} else {
  console.log(`plan legibility  ${report.pose}  ${shot}  (${city.length} blocks, ${walks.length} shadows walked)`);
  for (const [name, ok, got] of bars) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(20)} ${got}`);
  console.log(`  lit street ${report.network.litShare}% of frame`);
  console.log(`  ${JSON.stringify(report)}`);
}

process.exit(bars.every((b) => b[1]) ? 0 : 1);
