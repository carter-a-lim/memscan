/**
 * Guard the hero contract: every slot in src/islands/world/heroes.json must
 * point at a real GLB, that GLB must carry exactly the four ramp slots
 * (L3/L4/LIT/RED) the mounting code maps by name, decode with the same Meshopt
 * decoder the site loads, and the whole set must stay inside the byte budget.
 *
 *   node scripts/blender/check-heroes.mjs
 *
 * Budgets, raised by MEMS-10 when the encoding changed:
 *
 *   180 KiB  per hero, delivered          (was 200 KiB)
 *   1.4 MiB  the five-hero set            (was 700 KiB)
 *   400 KiB  any single file in public    (the site's own asset ceiling)
 *
 * The byte ceilings are only half the guard. A hero's quality is triangles, and
 * bytes-per-triangle is what decides how many of them a KiBiByte buys: flat
 * normals used to cost ~54 B/tri, and Meshopt output costs ~9. So the table
 * prints bytes, triangles and the ratio side by side, and the per-hero line
 * fails only on the ceilings — a 2 866-triangle hero is legal, just small.
 */

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const root = process.cwd();
const slotsFile = path.join(root, "src/islands/world/heroes.json");
const slots = JSON.parse(readFileSync(slotsFile, "utf8"));
const SLOTS = ["L3", "L4", "LIT", "RED"];
const BUDGET_HERO = 180 * 1024;
const BUDGET_SET = 1.4 * 1024 * 1024;
const BUDGET_ASSET = 400 * 1024;

// The site's own scale, from ALT_SCALE in manifest.ts: 1 GLB unit is 1 site unit
// and 1 metre is 0.3132 of one.
const ALT_SCALE = (1.7 * 70.0) / 380.0;

function glbJson(file) {
  const buf = readFileSync(file);
  const length = buf.readUInt32LE(12);
  return JSON.parse(buf.toString("utf8", 20, 20 + length));
}

globalThis.self = globalThis;
await MeshoptDecoder.ready;

/** Decode a GLB with the site's own loader and decoder. Throws on a bad file. */
async function decode(file) {
  const buf = readFileSync(file);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((resolve, reject) =>
    loader.parse(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      "",
      resolve,
      reject
    )
  );
  return gltf;
}

/**
 * World bounds of a decoded scene, dequantising normalised attributes first.
 * A quantised attribute is an integer buffer plus a node transform, so a plain
 * Box3.setFromObject would measure the raw integers — 32767 times too big.
 */
function worldBounds(gltf) {
  const box = new Box3();
  const v = new Vector3();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((object) => {
    if (!object.isMesh) return;
    const position = object.geometry.attributes.position;
    // getX() already denormalises a quantised attribute, so no scale here: the
    // only thing left is the node transform Meshopt's quantisation wrote.
    for (let i = 0; i < position.count; i += 1) {
      v.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(object.matrixWorld);
      box.expandByPoint(v);
    }
  });
  return box;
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
    (sum, mesh) =>
      sum + mesh.primitives.reduce((s, p) => s + (json.accessors[p.indices]?.count ?? 0) / 3, 0),
    0
  );
  const prims = (json.meshes ?? []).reduce((sum, mesh) => sum + mesh.primitives.length, 0);
  const compressed = (json.extensionsUsed ?? []).includes("EXT_meshopt_compression");

  if (stray.length) {
    console.error(`✗ ${slot.name}: material slots outside the ramp family: ${stray.join(", ")}`);
    failed = true;
  }
  if (bytes > BUDGET_HERO) {
    console.error(`✗ ${slot.name}: ${(bytes / 1024).toFixed(1)} KiB is over the ${BUDGET_HERO / 1024} KiB per-hero budget`);
    failed = true;
  }
  // An uncompressed GLB is not a style choice: flat-shaded plain export costs
  // ~55 B/tri where Meshopt costs ~9, so it is six times the first load for the
  // same geometry, and the site's loader expects the decoder path either way.
  if (!compressed) {
    const per = tris > 0 ? (bytes / tris).toFixed(1) : "?";
    console.error(
      `✗ ${slot.name}: plain-encoded at ${per} B/tri — run "npm run heroes" ` +
        `(or node scripts/blender/compress-heroes.mjs) before committing`
    );
    failed = true;
  }

  let decodedTris = 0;
  let heightM = 0;
  let minY = 0;
  try {
    const gltf = await decode(file);
    const box = worldBounds(gltf);
    heightM = (box.max.y - box.min.y) / ALT_SCALE;
    minY = box.min.y;
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return;
      const geometry = object.geometry;
      decodedTris += (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
    });
    if (decodedTris !== tris) {
      console.error(`✗ ${slot.name}: decode sees ${decodedTris} tris, JSON says ${tris}`);
      failed = true;
    }
    if (Math.abs(minY) > 0.02) {
      console.error(`✗ ${slot.name}: pivot is not at the base — min Y ${minY.toFixed(3)}`);
      failed = true;
    }
    if (Math.abs(heightM - slot.heightM) > slot.heightM * 0.1) {
      console.error(`✗ ${slot.name}: ${heightM.toFixed(1)} m on disk vs ${slot.heightM} m in the slot`);
      failed = true;
    } else if (Math.abs(heightM - slot.heightM) > slot.heightM * 0.03) {
      console.warn(`· ${slot.name}: ${heightM.toFixed(1)} m on disk vs ${slot.heightM} m in the slot (within 10%)`);
    }
  } catch (error) {
    console.error(`✗ ${slot.name}: does not decode — ${error.message ?? error}`);
    failed = true;
  }

  rows.push({
    tower: slot.name,
    "m": heightM ? Math.round(heightM) : slot.heightM,
    prims,
    tris: decodedTris || tris,
    KiB: +(bytes / 1024).toFixed(1),
    "B/tri": +((decodedTris || tris) > 0 ? bytes / (decodedTris || tris) : 0).toFixed(1),
    enc: compressed ? "meshopt" : "plain",
    wall: slot.facade ? "lattice" : "own wall",
  });
}

// Any single file in public is subject to the site's own 400 KiB ceiling.
const oversized = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (statSync(full).size > BUDGET_ASSET) oversized.push([full, statSync(full).size]);
  }
};
if (existsSync(path.join(root, "public"))) walk(path.join(root, "public"));
for (const [file, bytes] of oversized) {
  console.error(`✗ ${path.relative(root, file)}: ${(bytes / 1024).toFixed(1)} KiB is over the 400 KiB asset ceiling`);
  failed = true;
}

if (total > BUDGET_SET) {
  console.error(`✗ total ${(total / 1024).toFixed(1)} KiB is over the ${(BUDGET_SET / 1024).toFixed(1)} KiB set budget`);
  failed = true;
}

console.table(rows);
console.log(
  `${slots.length} slots, ${(total / 1024).toFixed(1)} KiB total of ${(BUDGET_SET / 1024).toFixed(1)} KiB, ` +
    `${rows.reduce((sum, row) => sum + row.tris, 0)} triangles`
);

if (failed) process.exit(1);
console.log("hero contract: ok");
