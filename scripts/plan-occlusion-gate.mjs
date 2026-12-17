#!/usr/bin/env node
/**
 * Does the landmark actually screen the medallion — and does it stop screening it
 * as the camera comes down?
 *
 * The beat is a reveal: at the plan pose the big tower stands between the lens and
 * the plaza, so the five-segment index is hidden; at the near pose the sight line
 * has steepened past the tower's shoulder and the medallion is clear and clickable.
 * A look cannot tell you that; this ray-casts it.
 *
 *   node --experimental-strip-types scripts/plan-occlusion-gate.mjs
 *
 * Method: the medallion's disc is sampled as a centre plus twelve rim points; for
 * every pose in `push.ts` each sample is ray-cast from the camera against every
 * landmark's box (rotated about y, standing on the ground). The share of samples a
 * landmark blocks is that pose's occlusion.
 *
 * What it gates now: the medallion is the index, so it has to be visible and
 * hit-testable at every pose. The bar is 0 % blocked at all three.
 *
 * The bar it was written for — screened at the plan pose, clear at the near pose —
 * is retired. It described a reveal that existed because the landmark stood
 * between the lens and the plaza; the trace put the landmark where the still has
 * it (bearing 359 degrees, the far side), so there is nothing to reveal and the
 * old bar was asking the scene to reproduce a mistake.
 */
import { AIM, POSES } from "../src/islands/plan/push.ts";
import { LANDMARKS, PLAN } from "../src/islands/plan/plan.ts";

const SAMPLES = 13;
const CENTRE = [PLAN.cx, PLAN.cz];
const R = PLAN.core;

/** Landmarks as boxes: centre x/z, half extents along the grid's own axes, height. */
import { TOWERS } from "../src/islands/plan/towers.ts";

const boxes = LANDMARKS.map((m) => {
  const traced = TOWERS.find((t) => t.id === m.id);
  const a = m.a;
  return {
    x: PLAN.cx + Math.sin(a) * m.r,
    z: PLAN.cz - Math.cos(a) * m.r,
    hw: m.w / 2,
    hd: m.d / 2,
    h: m.h,
    ry: PLAN.spin + ((traced?.yaw ?? 0) * Math.PI) / 180
  };
});

/** Slab test against one rotated box: does the ray from `o` to `p` hit it? */
function hits(o, p, b) {
  const dx = p[0] - o[0];
  const dy = p[1] - o[1];
  const dz = p[2] - o[2];
  const c = Math.cos(b.ry);
  const s = Math.sin(b.ry);
  // Into the box's own frame.
  const ox = (o[0] - b.x) * c + (o[2] - b.z) * s;
  const oz = -(o[0] - b.x) * s + (o[2] - b.z) * c;
  const vx = dx * c + dz * s;
  const vz = -dx * s + dz * c;
  const lo = [-(b.hw), 0, -b.hd];
  const hi = [b.hw, b.h, b.hd];
  const oo = [ox, o[1], oz];
  const vv = [vx, dy, vz];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i += 1) {
    if (Math.abs(vv[i]) < 1e-9) {
      if (oo[i] < lo[i] || oo[i] > hi[i]) return false;
      continue;
    }
    let a = (lo[i] - oo[i]) / vv[i];
    let bb = (hi[i] - oo[i]) / vv[i];
    if (a > bb) [a, bb] = [bb, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, bb);
    if (t0 > t1) return false;
  }
  return t1 > 0.001 && t0 < 0.999;
}

const samples = [[CENTRE[0], 0, CENTRE[1]]];
for (let i = 0; i < SAMPLES - 1; i += 1) {
  const a = (i / (SAMPLES - 1)) * Math.PI * 2;
  samples.push([CENTRE[0] + Math.cos(a) * R, 0, CENTRE[1] + Math.sin(a) * R]);
}

const rows = [];
for (const [name, pose] of Object.entries(POSES)) {
  let block = 0;
  const byWho = new Set();
  for (const s of samples) {
    for (let i = 0; i < boxes.length; i += 1) {
      if (hits(pose.pos, s, boxes[i])) {
        block += 1;
        byWho.add(i);
        break;
      }
    }
  }
  rows.push({ pose: name, block: Math.round((block / samples.length) * 100), byWho });
}

const bars = rows.map((r) => ({ name: `${r.pose} clear`, got: r.block, want: "== 0", ok: r.block === 0 }));

console.log("plan occlusion gate   medallion disc sampled at centre + 12 rim points");
for (const r of rows) console.log(`  ${r.pose.padEnd(6)} ${String(r.block).padStart(3)} % blocked   by landmark ${[...r.byWho].join(",") || "none"}`);
for (const b of bars) console.log(`  ${b.ok ? "PASS" : "FAIL"}  ${b.name.padEnd(16)} ${String(b.got).padStart(3)} %  (want ${b.want})`);
const aim = POSES.plan.pos;
console.log(`  landmark 0 at ${boxes[0].x.toFixed(0)}, ${boxes[0].z.toFixed(0)} h ${boxes[0].h}; camera ${aim.map((v) => v.toFixed(0)).join(", ")}; aim ${AIM.join(", ")}`);
process.exit(bars.every((b) => b.ok) ? 0 : 1);
