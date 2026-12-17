#!/usr/bin/env node
/**
 * plan-edge-gate.mjs — does a lit line follow the district's silhouettes?
 *
 *   node --experimental-strip-types --experimental-loader ./scripts/ts-resolve.mjs \
 *     scripts/plan-edge-gate.mjs --shot=renders/MEMS-29/plan/plan-noedge.png
 *   ... --shot=<png> --edges=1   (the same gate run against a frame WITH the edge pass)
 *
 * The question is not "are there bright pixels on edges" — in a dense night frame
 * nearly every window cell is adjacent to a dark one, so that number is 60 % for
 * our frame and the still alike and it separates nothing. The question is whether
 * the *silhouettes* of the district are lit: so this file projects every mass's
 * outline through the live pose, rasterises the outlines into a mask, and compares
 * how bright the pixels on those outlines are against how bright the frame is:
 *
 *   OBR = (bright share on the silhouettes) / (bright share over the whole frame)
 *
 * 1.0 means the outlines are exactly as bright as the rest of the frame. An edge
 * pass drives it up; a city whose edges read from lit faces and a black void sits
 * near 1. The bar is 0.90, set from the two calibrations recorded below.
 */
import { execFileSync } from "node:child_process";
import { blocks } from "../src/islands/plan/plan.ts";
import { POSES, AIM } from "../src/islands/plan/push.ts";
import { form } from "../src/islands/plan/plan-forms.ts";

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}
const SHOT = argv.shot ?? "renders/MEMS-29/plan/plan-noedge.png";
const W = 1440;
const H = 900;
const BRIGHT = 80;
// Calibrated on this route, not guessed: the same frame measured with the edge
// pass on (renders/MEMS-29/plan/plan-centred.png) scores 0.94 and with it off
// (plan-noedge.png) 0.84. The bar sits between them at 0.90, so the gate fails
// the frame that was there before this beat and passes the one that is.
const BAR = 0.9;

const pos = POSES.plan.pos;
const len = (v) => Math.hypot(v[0], v[1], v[2]) || 1;
const nrm = (v) => v.map((x) => x / len(v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const f = nrm([AIM[0] - pos[0], AIM[1] - pos[1], AIM[2] - pos[2]]);
const right = nrm(cross(f, [0, 1, 0]));
const up = cross(right, f);
const ty = Math.tan((50 / 2) * (Math.PI / 180));
const tx = ty * (W / H);

function project(p) {
  const v = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
  const zc = dot(v, f);
  if (zc <= 0.01) return null;
  const xc = dot(v, right);
  const yc = dot(v, up);
  return [W / 2 + (xc / zc) * (W / 2 / tx), H / 2 - (yc / zc) * (H / 2 / ty)];
}

const mask = new Uint8Array(W * H);
function fillPoly(poly) {
  if (poly.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y += 1) {
    const xs = [];
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (a[1] <= y && b[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      else if (b[1] <= y && a[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.round(xs[k])); x <= Math.min(W - 1, Math.round(xs[k + 1])); x += 1) mask[y * W + x] = 1;
    }
  }
}

let prisms = 0;
for (const b of blocks()) {
  const built = form(Math.round(b.x * 7 + b.z), b);
  for (const p of built.prisms) {
    const cs = Math.cos(p.ry);
    const sn = Math.sin(p.ry);
    const poly = [];
    const outline = b.poly ?? null;
    for (const [dx, dz] of outline ?? [
      [-p.w / 2, -p.d / 2],
      [p.w / 2, -p.d / 2],
      [p.w / 2, p.d / 2],
      [-p.w / 2, p.d / 2]
    ]) {
      const sx = outline && b.w ? p.w / b.w : 1;
      const sz = outline && b.d ? p.d / b.d : 1;
      const x = p.x + dx * sx * cs - dz * sz * sn;
      const z = p.z + dx * sx * sn + dz * sz * cs;
      for (const y of [p.y0, p.y0 + p.h]) {
        const q = project([x, y, z]);
        if (q) poly.push(q);
      }
    }
    if (poly.length) {
      fillPoly(poly);
      prisms += 1;
    }
  }
}

// Boundary of the filled silhouette: a filled pixel with an unfilled neighbour
// within two cells. That is the outline the eye reads, not the roof area.
const outline = new Uint8Array(W * H);
for (let y = 2; y < H - 2; y += 1) {
  for (let x = 2; x < W - 2; x += 1) {
    if (!mask[y * W + x]) continue;
    let edge = false;
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      if (!mask[(y + dy) * W + (x + dx)]) edge = true;
    }
    if (edge) outline[y * W + x] = 1;
  }
}

const raw = execFileSync(
  "ffmpeg",
  ["-v", "error", "-i", SHOT, "-vf", `scale=${W}:${H},format=gray`, "-f", "rawvideo", "-pix_fmt", "gray", "-"],
  { maxBuffer: 1 << 26 }
);
let onOutline = 0;
let onOutlineBright = 0;
let frameBright = 0;
for (let i = 0; i < W * H; i += 1) {
  if (raw[i] >= BRIGHT) frameBright += 1;
  if (outline[i]) {
    onOutline += 1;
    if (raw[i] >= BRIGHT) onOutlineBright += 1;
  }
}
const frameShare = frameBright / (W * H);
const outlineShare = onOutline ? onOutlineBright / onOutline : 0;
const obr = frameShare ? outlineShare / frameShare : 0;
const ok = obr <= BAR;
console.log(`plan edge gate   ${prisms} prisms, ${onOutline} outline pixels on a ${W}x${H} frame`);
console.log(`  silhouette brightness ${(outlineShare * 100).toFixed(1)} % vs frame ${(frameShare * 100).toFixed(1)} %  → OBR ${obr.toFixed(2)} (bar <= ${BAR})`);
console.log(`  ${ok ? "PASS" : "FAIL"}  the district's silhouettes are not lit as outlines   ${SHOT}`);
process.exit(ok ? 0 : 1);
