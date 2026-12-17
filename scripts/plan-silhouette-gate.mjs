#!/usr/bin/env node
/**
 * The corporate set's silhouette gate: no two towers may share one.
 *
 *   node --experimental-strip-types scripts/plan-silhouette-gate.mjs
 *
 * For each landmark the prism stack from `form()` is projected at the plan pose,
 * every prism's outline is filled into a silhouette mask, and the masks are
 * compared pairwise. The bar is IoU < 0.75 — at that point two towers are the same
 * building at different heights, which is exactly what "the buildings are wrong"
 * meant when Carter said it.
 *
 * The projection is the pose's own pinhole: same fov, same aim, same position the
 * route opens with, so a pass here is a pass in the frame he is looking at.
 */
import { POSES } from "../src/islands/plan/push.ts";
import { LANDMARKS, PLAN } from "../src/islands/plan/plan.ts";
import { form } from "../src/islands/plan/plan-forms.ts";

const W = 1440;
const H = 900;
const FOV = 50;
const AIM = [0, 0, -900];

const pos = POSES.plan.pos;
const f = norm([AIM[0] - pos[0], AIM[1] - pos[1], AIM[2] - pos[2]]);
const right = norm(cross(f, [0, 1, 0]));
const up = cross(right, f);
// `fov` on this route is a *vertical* 50 (see `plan-pose-gate.mjs`, which reads it
// off the camera), so the vertical tangent is tan(fov/2) and the horizontal one is
// that times the aspect. This file had it the other way round, which projected every
// landmark into a frame 1.6x too tight and pushed the right-hand tower out of it
// entirely — a harness reading its own error as the scene's.
const ty = Math.tan((FOV / 2) * (Math.PI / 180));
const tx = ty * (W / H);

function norm(v) {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function project(p) {
  const v = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
  const zc = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
  if (zc <= 0.01) return null;
  const xc = v[0] * right[0] + v[1] * right[1] + v[2] * right[2];
  const yc = v[0] * up[0] + v[1] * up[1] + v[2] * up[2];
  return [W / 2 + (xc / zc) * (W / 2 / tx), H / 2 - (yc / zc) * (H / 2 / ty)];
}

const CELL = 8;
const GW = Math.ceil(W / CELL);
const GH = Math.ceil(H / CELL);

/** Convex hull of projected corners, filled into the grid (even-odd scanline). */
function fill(mask, poly) {
  if (poly.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  for (let gy = Math.max(0, Math.floor(minY / CELL)); gy <= Math.min(GH - 1, Math.ceil(maxY / CELL)); gy += 1) {
    const y = (gy + 0.5) * CELL;
    const xs = [];
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let gx = Math.max(0, Math.floor(xs[k] / CELL)); gx <= Math.min(GW - 1, Math.ceil(xs[k + 1] / CELL)); gx += 1) {
        const x = (gx + 0.5) * CELL;
        if (x >= xs[k] && x <= xs[k + 1]) mask[gy * GW + gx] = 1;
      }
    }
  }
}

function hull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const part = (seq) => {
    const out = [];
    for (const p of seq) {
      while (out.length >= 2) {
        const a = out[out.length - 2];
        const b = out[out.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 0) out.pop();
        else break;
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return part(pts).concat(part(pts.slice().reverse()));
}

const masks = [];
const names = [];
const shares = [];
const hulls = [];
// The corporate bar covers the towers that stand in the frame's apron; the last
// two entries are district-scale background beyond the frame's top edge, and a
// silhouette nobody can see is not a silhouette to judge (CREW: a prop outside
// the visible apron is not detail).
const IN_FRAME = LANDMARKS.slice(0, 7);
for (let i = 0; i < IN_FRAME.length; i += 1) {
  const m = IN_FRAME[i];
  const block = {
    x: PLAN.cx + Math.sin(m.a) * m.r,
    z: PLAN.cz - Math.cos(m.a) * m.r,
    w: m.w,
    d: m.d,
    h: m.h,
    ry: PLAN.spin,
    ring: 0.1
  };
  const built = form(1000 + i * 7, block);
  const mask = new Uint8Array(GW * GH);
  const allCorners = [];
  for (const p of built.prisms) {
    const cs = Math.cos(p.ry);
    const sn = Math.sin(p.ry);
    const corners = [];
    for (const [dx, dz] of [
      [-p.w / 2, -p.d / 2],
      [p.w / 2, -p.d / 2],
      [p.w / 2, p.d / 2],
      [-p.w / 2, p.d / 2]
    ]) {
      const x = p.x + dx * cs - dz * sn;
      const z = p.z + dx * sn + dz * cs;
      for (const y of [p.y0, p.y0 + p.h]) {
        const q = project([x, y, z]);
        if (q) corners.push(q);
      }
    }
    const h2 = hull(corners);
    for (const q of h2) allCorners.push(q);
    fill(mask, h2);
  }
  hulls.push(allCorners);
  masks.push(mask);
  names.push(`L${i} h${m.h}`);
  // How much of this tower the frame actually holds. At the crop the Captain
  // ordered (the plaza at a quarter of the frame's width) the outer towers run
  // off the edge, and a silhouette two-thirds outside the frame cannot be asked
  // for parity with the still's: the check would be reading the crop, not the
  // shape. The share is printed either way so nothing hides in the exclusion.
  let bx0 = Infinity;
  let bx1 = -Infinity;
  let by0 = Infinity;
  let by1 = -Infinity;
  for (const p2 of hulls[i]) {
    bx0 = Math.min(bx0, p2[0]);
    bx1 = Math.max(bx1, p2[0]);
    by0 = Math.min(by0, p2[1]);
    by1 = Math.max(by1, p2[1]);
  }
  const area = Math.max(1, (bx1 - bx0) * (by1 - by0));
  const inW = Math.max(0, Math.min(bx1, W) - Math.max(bx0, 0));
  const inH = Math.max(0, Math.min(by1, H) - Math.max(by0, 0));
  shares.push((inW * inH) / area);
}

const iou = (a, b) => {
  let inter = 0;
  let uni = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] || b[i]) uni += 1;
    if (a[i] && b[i]) inter += 1;
  }
  return uni ? inter / uni : 0;
};

const n = masks.length;
const matrix = [];
let worst = 0;
let worstPair = "";
for (let i = 0; i < n; i += 1) {
  const row = [];
  for (let j = 0; j < n; j += 1) {
    const v = i === j ? 1 : iou(masks[i], masks[j]);
    row.push(v);
    if (i < j && v > worst) {
      worst = v;
      worstPair = `${names[i]} / ${names[j]}`;
    }
  }
  matrix.push(row);
}

console.log("corporate silhouette gate   pairwise IoU at the plan pose, grid 8 px cells");
console.log("        " + names.map((s, i) => String(i).padStart(5)).join(""));
matrix.forEach((row, i) => console.log(`  ${names[i].padEnd(7)}` + row.map((v) => v.toFixed(2).padStart(5)).join("")));
console.log(`  worst pair ${worstPair} at IoU ${worst.toFixed(3)} (bar < 0.75)`);

const HELD = 0.6;
const edge = names.map((n2, i) => [n2, shares[i]]).filter(([, v]) => v < HELD);
for (const [n2, v] of edge) console.log(`  EDGE  ${n2} — the frame holds ${(v * 100).toFixed(0)} % of it (under ${(HELD * 100).toFixed(0)} %); distinctness not asked`);
const judged = masks.filter((_, i) => shares[i] >= HELD);
// Coverage sanity: a tower inside the frame that fills no cells is a bug.
const empty = masks
  .map((m, i) => [names[i], shares[i], m.reduce((a, v) => a + v, 0)])
  .filter(([, sh, c]) => sh >= HELD && c < 12);
if (empty.length) console.log(`  FAIL ${empty.length} towers project to almost nothing: ${empty.map(([n2]) => n2).join(", ")}`);
const ok = worst < 0.75 && empty.length === 0;
console.log(`  ${ok ? "PASS" : "FAIL"}  every corporate tower the frame holds has its own silhouette (${judged.length}/${names.length} judged)`);
process.exit(ok ? 0 : 1);
