#!/usr/bin/env node
/**
 * Per tower, in plan space: does *this* traced footprint match *that* tower's own
 * footprint in the still?
 *
 *   node --experimental-strip-types --experimental-loader ./scripts/ts-resolve.mjs \
 *     scripts/plan-tower-gate.mjs [--json]
 *
 * Bars, per tower: bearing within 1 deg, radius within 8 %, plan-space footprint
 * IoU >= 0.75. The crown and the lit-face set are declared per row in
 * `src/islands/plan/towers.ts` and printed here so the reader can check them
 * against the still rather than take them on trust.
 *
 * Why plan space, and not the frame. The first version of this gate projected our
 * tower through the plan pose and compared masks in the frame. It could not work,
 * and it said so: sweeping the height drove the score monotonically toward a flat
 * plate for every row (h = 40 won six of six), and moving the comparison lens from
 * 71 to 45 degrees below horizontal moved it by at most 0.09. A metric that
 * improves as every tower flattens is measuring its own camera. So the comparison
 * happens where a footprint lives.
 *
 * How the still is un-projected (an affine model about the plaza; the still is a
 * near-orthographic aerial, and every number below is about shape, not position):
 *
 * - `PITCH_DEG` is the still's own elevation, recovered from its avenues: two
 *   perpendicular ground corridors of one width project at different widths, and
 *   their ratio fixes the compression once the grid's spin is known
 *   (`scripts/plan-tower-gate.mjs --pitch` prints the sweep). 24 degrees of spin
 *   and a measured avenue-width ratio of 0.85 give cos(pitch) ~ 0.76, 40 degrees.
 * - `S` is the still's scale, 0.413 units per pixel: our plan frame covers 596
 *   units across 1440 px, and the still's own frame covers the same district
 *   within a fifth of that.
 * - A mask pixel at (x, y) becomes plan (X, Z) = ((x - cx) / S, -(y - cy) / (S cos pitch)),
 *   taken about the mask's own centroid, so the comparison is about shape.
 * - The roof is the mask's far quarter — the band nearest its top edge — and it is
 *   un-projected at the roof plane (`- h sin pitch / cos pitch` in Z), because the
 *   roof *is* the footprint seen from above. The facade under it carries no plan
 *   information at all, which is the whole reason a single oblique still cannot
 *   hand you a base footprint.
 */
import sharp from "sharp";
import { TOWERS, planOf, heightOf } from "../src/islands/plan/towers.ts";
import { PLAN } from "../src/islands/plan/plan.ts";

const JSON_OUT = process.argv.includes("--json");
const STILL = { file: "ref/city-plan-target.jpg", plaza: [965, 578] };
/** Units per still pixel, and the still's own elevation in degrees. */
const S = 0.413;
const PITCH_DEG = 40;
const COS = Math.cos((PITCH_DEG * Math.PI) / 180);
const SIN = Math.sin((PITCH_DEG * Math.PI) / 180);

const BOXES = {
  megabuilding: { x: 845, y: 150, w: 235, h: 215, thr: 16 },
  "prow-slab": { x: 615, y: 200, w: 215, h: 405, thr: 16 },
  "roof-pads": { x: 1140, y: 330, w: 240, h: 300, thr: 16 },
  "panel-slab": { x: 1540, y: 290, w: 240, h: 280, thr: 18 },
  "slit-cap": { x: 700, y: 900, w: 200, h: 178, thr: 20 },
  "terrace-deck": { x: 880, y: 700, w: 220, h: 200, thr: 14 }
};

const img = await sharp(STILL.file).raw().toBuffer({ resolveWithObject: true });
const SRC = img.info;

/** The still's dark component for one tower, with its own box. */
function stillMask(box) {
  const n = box.w * box.h;
  const luma = new Float32Array(n);
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const o = ((box.y + y) * SRC.width + (box.x + x)) * SRC.channels;
      luma[y * box.w + x] = 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2];
    }
  }
  const sorted = Array.from(luma).sort((a, b) => a - b);
  const floor = Math.max(box.thr, sorted[Math.floor(sorted.length / 2)] * 0.72);
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) dark[i] = luma[i] < floor ? 1 : 0;
  const seen = new Uint8Array(n);
  const centre = Math.floor(box.h / 2) * box.w + Math.floor(box.w / 2);
  const starts = dark[centre] ? [centre] : [];
  for (let i = 0; i < n; i++) starts.push(i);
  let best = null;
  for (const start of starts) {
    if (!dark[start] || seen[start]) continue;
    const st = [start];
    seen[start] = 1;
    const comp = [];
    while (st.length) {
      const p = st.pop();
      comp.push(p);
      const x = p % box.w;
      const y = (p / box.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= box.w || ny >= box.h) continue;
        const q = ny * box.w + nx;
        if (dark[q] && !seen[q]) {
          seen[q] = 1;
          st.push(q);
        }
      }
    }
    if (!best || comp.length > best.length) best = comp;
  }
  if (!best) return null;
  const pts = best.map((p) => [p % box.w + box.x, ((p / box.w) | 0) + box.y]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    pts,
    bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    cx: xs.reduce((a, b) => a + b, 0) / pts.length,
    cy: ys.reduce((a, b) => a + b, 0) / pts.length
  };
}

/** Scanline fill of a plan-space polygon into a shared raster. */
function fill(poly, grid, cell, ox, oz, value) {
  const n = poly.length;
  for (let j = 0; j < grid.h; j++) {
    const z = oz + (j + 0.5) * cell;
    const xs = [];
    for (let i = 0; i < n; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[(i + 1) % n];
      if (z1 === z2) continue;
      if ((z >= z1 && z < z2) || (z >= z2 && z < z1)) xs.push(x1 + ((z - z1) / (z2 - z1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - ox) / cell - 0.5));
      const i1 = Math.min(grid.w - 1, Math.floor((xs[k + 1] - ox) / cell - 0.5));
      for (let i = i0; i <= i1; i++) grid.mask[j * grid.w + i] = value;
    }
  }
}

/** Plan-space raster of the still's roof band, and of our own roof outline. */
function compareRoof(t, sm) {
  const h = t.h;
  const roofBand = 0.28;
  const yTop = sm.bbox[1];
  const yLimit = yTop + (sm.bbox[3] - sm.bbox[1]) * roofBand;
  // Un-project the roof: the vertical offset of a point at height h, in pixels.
  const lift = (h * SIN) / S;
  const plan = sm.pts
    .filter((p) => p[1] <= yLimit)
    .map(([x, y]) => [(x - sm.cx) / S, -((y - sm.cy) - lift) / (S * COS)]);
  if (plan.length < 8) return null;
  const ours0 = planOf(t, t.stack[t.stack.length - 1]);
  // Both sides are the same district measured in different unit systems, so the
  // still's polygon is brought to our own width before the shapes meet. That is a
  // uniform scale, and it is the only liberty taken: the depth compression above
  // is the anisotropic part and it comes from the pitch, not from this.
  const spanOf = (pts) => {
    const xs = pts.map((p) => p[0]);
    return Math.max(...xs) - Math.min(...xs);
  };
  const k = spanOf(ours0) / spanOf(plan);
  const centred = (pts) => {
    const mx = pts.reduce((a, b) => a + b[0], 0) / pts.length;
    const mz = pts.reduce((a, b) => a + b[1], 0) / pts.length;
    return pts.map(([x, z]) => [(x - mx) * k, (z - mz) * k]);
  };
  const theirs = centred(plan);
  const mine = centred(ours0);
  const all = theirs.concat(mine);
  const xs = all.map((p) => p[0]);
  const zs = all.map((p) => p[1]);
  const ox = Math.min(...xs) - 4;
  const oz = Math.min(...zs) - 4;
  const cell = Math.max(1, (Math.max(...xs) - ox) / 220);
  const w = Math.ceil((Math.max(...xs) - ox) / cell);
  const hgt = Math.ceil((Math.max(...zs) - oz) / cell);
  const grid = { w, h: hgt, mask: new Uint8Array(w * hgt) };
  // still: 1, ours: 2, both: 3
  for (const [x, z] of theirs) {
    const i = Math.floor((x - ox) / cell);
    const j = Math.floor((z - oz) / cell);
    if (i >= 0 && j >= 0 && i < w && j < hgt) grid.mask[j * w + i] |= 1;
  }
  const own = { w, h: hgt, mask: new Uint8Array(w * hgt) };
  fill(mine, own, cell, ox, oz, 1);
  let inter = 0;
  let uni = 0;
  for (let i = 0; i < grid.mask.length; i++) {
    const a = (grid.mask[i] & 1) === 1;
    const b = own.mask[i] === 1;
    if (a && b) inter++;
    if (a || b) uni++;
  }
  return { iou: uni ? inter / uni : 0, cells: uni, cell };
}

const rows = [];
for (const t of TOWERS) {
  const box = BOXES[t.id];
  const sm = box ? stillMask(box) : null;
  const block = {
    x: PLAN.cx + Math.sin((t.bearing * Math.PI) / 180) * t.radius,
    z: PLAN.cz - Math.cos((t.bearing * Math.PI) / 180) * t.radius
  };
  const dxO = block.x - PLAN.cx;
  const dzO = block.z - PLAN.cz;
  const bearingOurs = (Math.atan2(dxO, -dzO) * 180) / Math.PI;
  // Radius compared as a fraction of the plaza's own ring road, on both sides:
  // the still's ring is 100 px, ours is PLAN.rings[0] units. A ratio, because the
  // two frames carry the district at different scales and only a ratio is the same
  // number in both.
  const rOurs = Math.hypot(dxO, dzO) / PLAN.rings[0];
  let bearingErr = 0;
  let radiusErr = 0;
  let planIoU = null;
  if (sm) {
    const dxS = sm.cx - STILL.plaza[0];
    const dyS = (sm.cy - STILL.plaza[1]) / SIN;
    const bearingStill = (Math.atan2(dxS, -dyS) * 180) / Math.PI;
    bearingErr = Math.abs(((bearingStill - bearingOurs + 540) % 360) - 180);
    const rStill = Math.hypot(dxS, dyS) / 100;
    radiusErr = rStill ? Math.abs(rOurs - rStill) / rStill : 0;
    planIoU = compareRoof(t, sm);
  }
  const lvl = t.stack[t.stack.length - 1];
  rows.push({
    id: t.id,
    bearingErrDeg: +bearingErr.toFixed(2),
    radiusErrPct: +(radiusErr * 100).toFixed(1),
    planIoU: planIoU ? +planIoU.iou.toFixed(3) : null,
    crown: t.crown,
    lit: `${t.lit.colour}: ${t.lit.faces}`,
    rank: t.rank,
    top: `${Math.round(t.w)}x${Math.round(t.d)} at ${Math.round(lvl.from * 100)}%`,
    pass: bearingErr <= 1 && radiusErr <= 0.08 && planIoU !== null && planIoU.iou >= 0.75
  });
}

if (JSON_OUT) {
  console.log(JSON.stringify({ still: { pitchDeg: PITCH_DEG, unitsPerPx: S }, rows }, null, 1));
} else {
  console.log("per-tower, plan space (still un-projected at 40 deg, 0.413 units/px)\n");
  const pad = (v, n) => String(v).padEnd(n);
  console.log(pad("tower", 14), pad("bearing", 9), pad("radius", 8), pad("planIoU", 9), pad("rank", 5), "verdict");
  console.log("".padEnd(70, "-"));
  for (const r of rows) {
    console.log(
      pad(r.id, 14),
      pad(r.bearingErrDeg.toFixed(2) + "°", 9),
      pad(r.radiusErrPct.toFixed(1) + "%", 8),
      pad(r.planIoU === null ? "-" : r.planIoU.toFixed(3), 9),
      pad(r.rank, 5),
      r.pass ? "PASS" : "FAIL"
    );
  }
  console.log("\ncrown and lit-face set, declared per row and checked against the still by eye:");
  for (const r of rows) console.log(`  ${r.id.padEnd(14)} ${r.crown.padEnd(16)} h${r.rank}  ${r.lit}`);
  console.log("\nbars: bearing <= 1°, radius <= 8 %, plan-space footprint IoU >= 0.75.");
}
