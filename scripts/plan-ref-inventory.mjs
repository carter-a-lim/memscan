#!/usr/bin/env node
/**
 * Inventory of the reference still's masses and streets, in site units.
 *
 * Dark regions are building rooftops seen from above (the still's light is on the
 * ground and on the façades, not on the roofs), so a large dark blob is a large
 * building. This measures how many there are, how big, and where — the numbers the
 * layout generator is then written against.
 *
 *   node scripts/plan-ref-inventory.mjs
 */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import sharp from "sharp";

const SRC = "ref/city-plan-target.jpg";
const W = 1440;
const H = 900;
/** The plan pose: 596 units across a 1440 frame. */
const PX_PER_UNIT = W / 596;
const CX = 0;
const CZ = -900;

const { data } = await sharp(SRC).resize(W, H, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const luma = new Float32Array(W * H);
for (let i = 0; i < W * H; i += 1) luma[i] = 0.2126 * data[i * 3] + 0.7152 * data[i * 3 + 1] + 0.0722 * data[i * 3 + 2];

/** Dominant gradient orientation: the street grid's normal. */
const bins = new Float64Array(180);
for (let y = 1; y < H - 1; y += 1) {
  for (let x = 1; x < W - 1; x += 1) {
    const i = y * W + x;
    const gx = luma[i + 1] - luma[i - 1];
    const gy = luma[i + W] - luma[i - W];
    const m = Math.hypot(gx, gy);
    if (m < 40) continue;
    let a = (Math.atan2(gy, gx) * 180) / Math.PI;
    if (a < 0) a += 180;
    bins[Math.round(a) % 180] += m;
  }
}
let peak = 0;
for (let i = 0; i < 180; i += 1) if (bins[i] > bins[peak]) peak = i;
const gridDeg = peak;
console.log(`dominant gradient orientation ${gridDeg}° (street normal), so streets run ${((gridDeg + 90) % 180).toFixed(0)}°`);

/** Dark connected components = roofs. 8-connected, min area in px². */
const MIN_AREA = Number(process.argv[2] || 2500);
const solid = new Uint8Array(W * H);
for (let i = 0; i < W * H; i += 1) solid[i] = luma[i] < 34 ? 1 : 0;

// Fill one-pixel gaps so a roof's lit window specks do not split it.
const closed = Uint8Array.from(solid);
for (let y = 1; y < H - 1; y += 1) {
  for (let x = 1; x < W - 1; x += 1) {
    const i = y * W + x;
    if (solid[i]) continue;
    let n = 0;
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) n += solid[(y + dy) * W + x + dx];
    if (n >= 6) closed[i] = 1;
  }
}

const label = new Int32Array(W * H).fill(-1);
const comps = [];
const stack = [];
for (let i = 0; i < W * H; i += 1) {
  if (!closed[i] || label[i] >= 0) continue;
  const id = comps.length;
  let area = 0;
  let sx = 0;
  let sy = 0;
  let x0 = W;
  let x1 = 0;
  let y0 = H;
  let y1 = 0;
  stack.push(i);
  label[i] = id;
  while (stack.length) {
    const j = stack.pop();
    const x = j % W;
    const y = (j - x) / W;
    area += 1;
    sx += x;
    sy += y;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const k = ny * W + nx;
        if (!closed[k] || label[k] >= 0) continue;
        label[k] = id;
        stack.push(k);
      }
    }
  }
  comps.push({ id, area, cx: sx / area, cy: sy / area, x0, x1, y0, y1 });
}

const big = comps.filter((c) => c.area >= MIN_AREA).sort((a, b) => b.area - a.area);
const total = big.reduce((a, c) => a + c.area, 0);
console.log(`roof blobs >= ${MIN_AREA}px²: ${big.length}; they cover ${((total / (W * H)) * 100).toFixed(1)} % of the frame`);
console.log(`all dark cover ${((closed.reduce((a, v) => a + v, 0) / (W * H)) * 100).toFixed(1)} %`);

const px2u = (v) => v / PX_PER_UNIT;
console.log("\n  #   area px²   w×d px     w×d units    centre units (x,z)   aspect");
const rows = big.slice(0, 22);
for (let i = 0; i < rows.length; i += 1) {
  const c = rows[i];
  const w = c.x1 - c.x0 + 1;
  const d = c.y1 - c.y0 + 1;
  const ux = CX + (c.cx - W / 2) / PX_PER_UNIT;
  const uz = CZ + (c.cy - H / 2) / PX_PER_UNIT;
  console.log(
    `  ${String(i).padStart(2)}  ${String(c.area).padStart(7)}   ${String(w).padStart(4)}×${String(d).padStart(4)}    ${px2u(w).toFixed(1).padStart(5)}×${px2u(d).toFixed(1).padStart(5)}    ${ux.toFixed(0).padStart(5)}, ${uz.toFixed(0).padStart(5)}      ${(w / d).toFixed(2)}`
  );
}

/** Street widths: bright runs between roofs along the two grid directions. */
const widths = [];
for (const deg of [gridDeg + 90, gridDeg]) {
  const a = (deg * Math.PI) / 180;
  for (let t = -H / 2; t < H / 2; t += 26) {
    let run = 0;
    for (let s = -W / 2; s < W / 2; s += 1) {
      const x = Math.round(W / 2 + Math.cos(a) * s - Math.sin(a) * t);
      const y = Math.round(H / 2 + Math.sin(a) * s + Math.cos(a) * t);
      if (x < 0 || y < 0 || x >= W || y >= H) {
        if (run) widths.push(run);
        run = 0;
        continue;
      }
      if (luma[y * W + x] >= 60) run += 1;
      else {
        if (run > 3) widths.push(run);
        run = 0;
      }
    }
    if (run > 3) widths.push(run);
  }
}
widths.sort((a, b) => a - b);
const pick = (p) => px2u(widths[Math.round((widths.length - 1) * p)]);
console.log(
  `\nbright bands between roofs (n=${widths.length}): median ${px2u(widths[Math.floor(widths.length / 2)]).toFixed(1)} u, q25 ${pick(0.25).toFixed(1)}, q75 ${pick(0.75).toFixed(1)}, q90 ${pick(0.9).toFixed(1)} u`
);

const OUT = "renders/MEMS-29/debug/inventory.png";
mkdirSync(dirname(resolve(OUT)), { recursive: true });
const overlay = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H; i += 1) {
  const v = luma[i] * 0.45;
  overlay[i * 3] = v;
  overlay[i * 3 + 1] = v;
  overlay[i * 3 + 2] = v;
}
for (const c of big) {
  const col = c.area >= 20000 ? [255, 60, 60] : c.area >= 8000 ? [255, 170, 40] : [120, 220, 255];
  for (let x = c.x0; x <= c.x1; x += 1) {
    for (const y of [c.y0, c.y1]) {
      const i = y * W + x;
      overlay[i * 3] = col[0];
      overlay[i * 3 + 1] = col[1];
      overlay[i * 3 + 2] = col[2];
    }
  }
  for (let y = c.y0; y <= c.y1; y += 1) {
    for (const x of [c.x0, c.x1]) {
      const i = y * W + x;
      overlay[i * 3] = col[0];
      overlay[i * 3 + 1] = col[1];
      overlay[i * 3 + 2] = col[2];
    }
  }
}
await sharp(overlay, { raw: { width: W, height: H, channels: 3 } }).png().toFile(resolve(OUT));
console.log(`\ninventory -> ${OUT}`);
