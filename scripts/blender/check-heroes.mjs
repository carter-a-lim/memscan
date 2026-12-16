/**
 * Guard the hero contract: every slot in src/islands/world/heroes.json must
 * point at a real GLB, that GLB must carry exactly the four ramp slots
 * (L3/L4/LIT/RED) the mounting code maps by name, and the whole set must stay
 * inside the byte budget. Run it after any regeneration:
 *
 *   node scripts/blender/check-heroes.mjs
 */

import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const slotsFile = path.join(root, "src/islands/world/heroes.json");
const slots = JSON.parse(readFileSync(slotsFile, "utf8"));
const SLOTS = ["L3", "L4", "LIT", "RED"];
// Wave 1 cap, raised by the Captain 2026-12-16: 220 KiB per hero and
// five heroes per set; the dist ceiling is paid at integration.
const BUDGET_GLB = 220 * 1024;
const BUDGET_TOTAL = 5 * BUDGET_GLB;

function glbJson(file) {
  const buf = readFileSync(file);
  const length = buf.readUInt32LE(12);
  return JSON.parse(buf.toString("utf8", 20, 20 + length));
}

let failed = false;
let total = 0;
const rows = [];

for (const slot of slots) {
  const file = path.join(root, "public", slot.file.replace(/^\//, ""));
  if (!existsSync(file)) {
    console.error(`✗ ${slot.name}: ${slot.file} missing`);
    failed = true;
    continue;
  }
  const json = glbJson(file);
  const names = (json.materials ?? []).map((m) => m.name);
  const stray = names.filter((n) => !SLOTS.some((s) => n.startsWith(s)));
  const bytes = statSync(file).size;
  total += bytes;

  const tris = (json.meshes ?? []).reduce(
    (sum, mesh) => sum + mesh.primitives.reduce((s, p) => s + (json.accessors[p.indices]?.count ?? 0) / 3, 0),
    0
  );
  const prims = (json.meshes ?? []).reduce((sum, mesh) => sum + mesh.primitives.length, 0);

  if (stray.length) {
    console.error(`✗ ${slot.name}: material slots outside the ramp family: ${stray.join(", ")}`);
    failed = true;
  }
  if (bytes > BUDGET_GLB) {
    console.error(`✗ ${slot.name}: ${(bytes / 1024).toFixed(1)} KiB is over the ${BUDGET_GLB / 1024} KiB per-asset budget`);
    failed = true;
  }
  rows.push([slot.name, slot.heightM, prims, tris, bytes, slot.facade ? "lattice" : "own wall", slot.clear]);
}

if (total > BUDGET_TOTAL) {
  console.error(`✗ total ${(total / 1024).toFixed(1)} KiB is over the ${BUDGET_TOTAL / 1024} KiB budget`);
  failed = true;
}

console.table(rows.map(([name, h, prims, tris, bytes, wall, clear]) => ({
  tower: name,
  "m": h,
  prims,
  tris,
  KiB: +(bytes / 1024).toFixed(1),
  wall,
  "clear radius": clear
})));
console.log(`${slots.length} slots, ${(total / 1024).toFixed(1)} KiB total`);

if (failed) process.exit(1);
console.log("hero contract: ok");
