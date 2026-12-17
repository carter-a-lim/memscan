#!/usr/bin/env node
/**
 * Diagnostic: classify the reference still's cells as street-light or block, and
 * write the mask as a PNG so a person can see whether the classification agrees
 * with the picture. Scratch tooling — nothing here ships.
 *
 *   node scripts/plan-ref-mask.mjs [--cell=24] [--out=renders/MEMS-29/debug/mask.png]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import sharp from "sharp";

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}

const SRC = argv.from || "ref/city-plan-target.jpg";
const CELL = Number(argv.cell || 24);
const OUT = argv.out || "renders/MEMS-29/debug/mask.png";
const W = 1440;
const H = 900;

const { data } = await sharp(SRC).resize(W, H, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const luma = new Float32Array(W * H);
const sat = new Float32Array(W * H);
for (let i = 0; i < W * H; i += 1) {
  const r = data[i * 3];
  const g = data[i * 3 + 1];
  const b = data[i * 3 + 2];
  luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  sat[i] = mx === 0 ? 0 : (mx - mn) / mx;
}

const COLS = Math.floor(W / CELL);
const ROWS = Math.floor(H / CELL);
const mean = new Float32Array(COLS * ROWS);
const hot = new Float32Array(COLS * ROWS);
for (let cy = 0; cy < ROWS; cy += 1) {
  for (let cx = 0; cx < COLS; cx += 1) {
    let s = 0;
    let h = 0;
    let n = 0;
    for (let y = cy * CELL; y < (cy + 1) * CELL; y += 1) {
      for (let x = cx * CELL; x < (cx + 1) * CELL; x += 1) {
        const i = y * W + x;
        s += luma[i];
        if (luma[i] > 70 && sat[i] > 0.35) h += 1;
        n += 1;
      }
    }
    mean[cy * COLS + cx] = s / n;
    hot[cy * COLS + cx] = h / n;
  }
}

const CELL_T = Number(argv.luma || 26);
const HOT_T = Number(argv.hot || 0.16);
const street = new Uint8Array(COLS * ROWS);
for (let i = 0; i < COLS * ROWS; i += 1) street[i] = mean[i] >= CELL_T || hot[i] >= HOT_T ? 1 : 0;

const sorted = Array.from(mean).sort((a, b) => a - b);
const q = (p) => sorted[Math.round((sorted.length - 1) * p)].toFixed(1);
console.log(`cells ${COLS}x${ROWS} @ ${CELL}px  mean luma q10 ${q(0.1)} q50 ${q(0.5)} q75 ${q(0.75)} q90 ${q(0.9)}`);
let streetN = 0;
for (let i = 0; i < street.length; i += 1) streetN += street[i];
console.log(`street cells ${streetN} / ${street.length} = ${((streetN / street.length) * 100).toFixed(1)} %`);

// Mask image: the reference dimmed under the classification, so a disagreement shows.
const rgb = Buffer.alloc(W * H * 3);
for (let cy = 0; cy < ROWS; cy += 1) {
  for (let cx = 0; cx < COLS; cx += 1) {
    const on = street[cy * COLS + cx];
    for (let y = cy * CELL; y < (cy + 1) * CELL; y += 1) {
      for (let x = cx * CELL; x < (cx + 1) * CELL; x += 1) {
        const i = y * W + x;
        const base = data[i * 3] * 0.35 + 8;
        rgb[i * 3] = on ? 240 : base * 0.4;
        rgb[i * 3 + 1] = on ? 220 : base * 0.5;
        rgb[i * 3 + 2] = on ? 90 : base;
      }
    }
  }
}
mkdirSync(dirname(resolve(OUT)), { recursive: true });
await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).png().toFile(resolve(OUT));
console.log(`mask -> ${OUT}`);
