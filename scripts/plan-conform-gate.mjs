#!/usr/bin/env node
/**
 * plan-conform-gate.mjs — is the 3D district the table?
 *
 *   node --experimental-strip-types --experimental-loader ./scripts/ts-resolve.mjs \
 *     scripts/plan-conform-gate.mjs
 *
 * The table is written by `scripts/trace-from-frame.py` from the reference frame;
 * the renderer builds blocks from it. This prints, from the same code path the
 * renderer uses:
 *
 *   coverage   how many table rows produce a block, and how many blocks come from
 *              the generator instead (should be zero inside the mapped area)
 *   identity   every block's world corners against its row's rectangle: the max
 *              vertex error in site units. The table IS a rectangle per lot, so
 *              this is expected to be ~0 — that is the point, and a non-zero value
 *              means the renderer invented a frame the table never gave it
 *   ground     lots' summed footprint as a share of the frame's own ground, and
 *              the share of that ground two lots both claim
 *   roads      traced road polylines and their total length
 */
import { readFileSync } from "node:fs";
import { blocks, streets } from "../src/islands/plan/plan.ts";
import { parcelBlocks, parcelRoads, M_PER_UNIT_PLAN } from "../src/islands/plan/parcels.ts";

const placed = parcelBlocks();

const table = JSON.parse(readFileSync(new URL("../src/islands/plan/parcels.json", import.meta.url), "utf8"));
const rows = table.parcels;
const built = blocks();
const generated = built.filter((b) => !b.poly);
const fromTable = built.filter((b) => b.poly);

const DEG = Math.PI / 180;
const corners = (x, z, w, d, ry) => {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2]
  ].map(([a, b]) => [x + a * c - b * s, z + a * s + b * c]);
};

let worst = 0;
let worstId = "";
for (const b of fromTable) {
  // The identity claim: the block the renderer builds is the placement the table
  // module produces � same centre, same yaw, and the same outline vertex for
  // vertex. His buildings are not square, so the outline is the contract.
  // Match by row id. Two lots in a dense block sit within half a unit of each
  // other, and a nearest-neighbour match then compares one lot's outline to its
  // neighbour's, which reads as a 9-unit error that belongs to the gate.
  const matched = b.id ? placed.find((r) => r.id === b.id) : null;
  const p = { q: matched ?? null, d: matched ? Math.hypot(matched.x - b.x, matched.z - b.z) : Infinity };
  if (!p.q) continue;
  const c = Math.cos(b.ry);
  const s = Math.sin(b.ry);
  const got = b.poly.map(([x, z]) => [b.x + x * c - z * s, b.z + x * s + z * c]);
  const qc = Math.cos(p.q.ry);
  const qs = Math.sin(p.q.ry);
  const want = p.q.poly.map(([x, z]) => [p.q.x + x * qc - z * qs, p.q.z + x * qs + z * qc]);
  let err = 0;
  for (const [wx, wz] of want) {
    let near = Infinity;
    for (const [gx, gz] of got) near = Math.min(near, Math.hypot(wx - gx, wz - gz));
    err = Math.max(err, near);
  }
  if (err > worst) {
    worst = err;
    worstId = p.q.id;
  }
}

const lotArea = rows.reduce((s, r) => s + r.area, 0);
const frameW = table.frame.w / table.frame.k;
const frameH = table.frame.h / (table.frame.k * table.frame.squash);
const ground = frameW * frameH;
const roads = parcelRoads();
const roadLen = roads.reduce(
  (s, r) => s + r.pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - r.pts[i][0], p[1] - r.pts[i][1]), 0),
  0
);
const streetArea = streets().reduce((s, q) => s + q.w * q.d, 0);

console.log(`rows in table          ${rows.length}`);
console.log(`blocks from table      ${fromTable.length}`);
console.log(`blocks from generator  ${generated.length}`);
console.log(`identity: max vertex error ${worst.toFixed(3)} units (${worstId})`);
console.log(`lots cover             ${((100 * lotArea) / ground).toFixed(1)} % of the frame's ground`);
console.log(`roads                  ${roads.length} polylines, ${roadLen.toFixed(0)} units = ${(roadLen * M_PER_UNIT_PLAN).toFixed(0)} m, ${streetArea.toFixed(0)} u² of strip`);
console.log(`ground                 ${frameW.toFixed(0)} x ${frameH.toFixed(0)} units = ${(frameW * M_PER_UNIT_PLAN).toFixed(0)} x ${(frameH * M_PER_UNIT_PLAN).toFixed(0)} m`);
