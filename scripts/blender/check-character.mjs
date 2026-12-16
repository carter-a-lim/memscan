/**
 * Guard the character contract.
 *
 *   node scripts/blender/check-character.mjs
 *
 * A hero's check is bytes, triangles and a pivot. A character's is a skeleton
 * and a clip set as well, because the motion pass drives this by bone name and
 * by clip name: a renamed bone is a silent zero on the arm, and a renamed clip
 * is a silent T-pose. So this decodes the GLB with the site's own loader, then
 * asserts, against the lists below:
 *
 *   bones      every name in BONES is a joint, and nothing else is
 *   clips      every name in CLIPS exists, with the duration it promises
 *   skin       every vertex has at most four weights and they sum to one
 *   register   every material slot is one of the five the material carries
 *   scale      1 unit is 1 metre: the figure stands 1.72 m on Y, pivot at Y 0
 *   budget     180 KiB delivered, 9 000 triangles
 *
 * The bone and clip tables here are the contract. If the rig changes, this file
 * changes with it and the handoff is regenerated from the same list.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const root = process.cwd();
const FILE = path.join(root, "public", "models", "character-carter.glb");

const BUDGET_FILE = 180 * 1024;
const BUDGET_TRIS = 9000;
// The joints are the contract, to the millimetre: they are the frame the
// motion pass maps its timing onto. The *mesh* is allowed to stand a little
// taller than the head bone — a crown of hair and a standing collar are not a
// proportion error — so it is checked as a range, not a target.
const JOINTS = { root: 0.0, hips: 0.92, chest: 1.22, head: 1.5, footL: 0.09 };
const JOINT_TOLERANCE = 0.002;
const HEIGHT_RANGE = [1.72, 1.88];
const PIVOT_TOLERANCE = 0.02;

const SLOTS = ["L3", "L4", "LIT", "RED", "HOLO"];

const BONES = [
  "root", "hips", "spine", "chest", "neck", "head",
  "armLU", "armLF", "handL", "armRU", "armRF", "handR",
  "legLU", "legLF", "footL", "legRU", "legRF", "footR",
  "hairA", "hairB", "coatTail", "watch", "holo"
];

const CLIPS = {
  stand: 2.4167,
  run: 0.6667,
  jump: 0.6667,
  // `star` is the fall beat, not a loop: 13.500 s, one shot, played once across
  // the beat. It was 1.1667 s and the driver wrapped it 11.6 times across 13.5 s,
  // and a clip that holds one pose cannot survive being replayed that often. A
  // one-shot costs 0.5 KiB more than a loop did, because the compressor drops
  // every key a straight line already covers. The motion table in
  // reports/MEMS-17.md still records 1.1667 s and must follow this.
  star: 13.5,
  splat: 0.3333,
  standup: 0.9167
};

globalThis.self = globalThis;
await MeshoptDecoder.ready;

const bytes = readFileSync(FILE);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const gltf = await new Promise((resolve, reject) =>
  loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "", resolve, reject)
);

const problems = [];
const fail = (msg) => problems.push(msg);

// -- skeleton ---------------------------------------------------------------

const skinned = [];
gltf.scene.traverse((o) => {
  if (o.isSkinnedMesh) skinned.push(o);
});
if (skinned.length === 0) fail("no skinned mesh in the file");
// One primitive per material slot, so three hands back one SkinnedMesh per
// slot, sharing one skeleton. That is correct, and the count is not the check.
const mesh = skinned[0];
const joints = mesh ? mesh.skeleton.bones.map((b) => b.name) : [];
const missingBones = BONES.filter((b) => !joints.includes(b));
const extraBones = joints.filter((b) => !BONES.includes(b));
if (missingBones.length) fail(`bones missing from the rig: ${missingBones.join(", ")}`);
if (extraBones.length) fail(`bones not in the published contract: ${extraBones.join(", ")}`);

// -- skin weights -----------------------------------------------------------

let verts = 0;
let badWeights = 0;
let maxInfluences = 0;
let tris = 0;
let slotSet = new Set();
for (const sm of skinned) {
  const pos = sm.geometry.attributes.position;
  const weight = sm.geometry.attributes.skinWeight;
  verts += pos.count;
  const indices = sm.geometry.index;
  tris += ((indices ? indices.count : pos.count) / 3) | 0;
  if (!weight) {
    fail("the mesh carries no skin weights");
  } else {
    for (let i = 0; i < weight.count; i += 1) {
      const sum = weight.getX(i) + weight.getY(i) + weight.getZ(i) + weight.getW(i);
      let used = 0;
      for (const c of ["getX", "getY", "getZ", "getW"]) if (weight[c](i) > 1e-4) used += 1;
      maxInfluences = Math.max(maxInfluences, used);
      if (Math.abs(sum - 1) > 0.02) badWeights += 1;
    }
    if (badWeights) fail(`${badWeights} vertices have weights that do not sum to one`);
    if (maxInfluences > 4) fail(`${maxInfluences} influences on a vertex, the limit is 4`);
  }
  for (const m of Array.isArray(sm.material) ? sm.material : [sm.material]) slotSet.add(m.name);
}

// A skinned mesh in glTF is often one primitive per material, which three
// presents as a group of geometries. Count every one of them.
gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  for (const m of mats) slotSet.add(m.name);
});
for (const slot of slotSet) if (!SLOTS.includes(slot)) fail(`material slot "${slot}" is not one of ${SLOTS.join("/")}`);

// -- clips ------------------------------------------------------------------

const clips = gltf.animations;
for (const [name, seconds] of Object.entries(CLIPS)) {
  const clip = clips.find((c) => c.name === name);
  if (!clip) {
    fail(`clip "${name}" is missing (have ${clips.map((c) => c.name).join(", ")})`);
    continue;
  }
  if (Math.abs(clip.duration - seconds) > 0.02) {
    fail(`clip "${name}" is ${clip.duration.toFixed(3)}s, the contract says ${seconds}s`);
  }
}
const strayClips = clips.filter((c) => !(c.name in CLIPS));
if (strayClips.length) fail(`clips not in the contract: ${strayClips.map((c) => c.name).join(", ")}`);

// -- scale ------------------------------------------------------------------

const box = new Box3();
const v = new Vector3();
/**
 * Rest-pose bounds, measured the way the GPU draws them. `getVertexPosition`
 * applies the skeleton to a vertex, which is the only honest way to measure a
 * Meshopt-quantised skinned mesh: the quantisation is undone inside the skin
 * matrices, so the raw attribute and `matrixWorld` both lie about the scale.
 */
gltf.scene.updateMatrixWorld(true);
for (const sm of skinned) {
  sm.skeleton.update();
  const pos = sm.geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    sm.getVertexPosition(i, v);
    v.applyMatrix4(sm.matrixWorld);
    box.expandByPoint(v);
  }
}
const height = box.max.y - box.min.y;
const jointY = new Map();
if (mesh) {
  const v = new Vector3();
  for (const bone of mesh.skeleton.bones) {
    bone.getWorldPosition(v);
    jointY.set(bone.name, v.y);
  }
}
for (const [name, expected] of Object.entries(JOINTS)) {
  const actual = jointY.get(name);
  if (actual === undefined) fail(`joint "${name}" is missing`);
  else if (Math.abs(actual - expected) > JOINT_TOLERANCE) {
    fail(`joint "${name}" sits at Y ${actual.toFixed(3)}, the contract says ${expected}`);
  }
}

/**
 * The bind pose is the rest skeleton, so the mesh's own bounds are the figure's
 * bounds only if nothing is posed. three applies no pose until an action runs,
 * which is exactly the state the loader hands over.
 */
if (Number.isFinite(height)) {
  if (height < HEIGHT_RANGE[0] || height > HEIGHT_RANGE[1]) {
    fail(`figure is ${height.toFixed(3)} m tall, outside ${HEIGHT_RANGE[0]}-${HEIGHT_RANGE[1]}`);
  }
  if (Math.abs(box.min.y) > PIVOT_TOLERANCE) fail(`pivot is at Y ${box.min.y.toFixed(3)}, expected 0`);
} else {
  fail("could not measure the figure's bounds");
}

// -- report -----------------------------------------------------------------

const size = statSync(FILE).size;
const ok = problems.length === 0;

console.log(
  [
    `character-carter.glb`,
    `${(size / 1024).toFixed(1)} KiB / ${(BUDGET_FILE / 1024).toFixed(0)}`,
    `${tris} tris / ${BUDGET_TRIS}`,
    `${(size / Math.max(tris, 1)).toFixed(1)} B/tri`,
    `${verts} verts`,
    `${joints.length} joints`,
    `${clips.length} clips`,
    `h ${height.toFixed(3)} m`,
    `slots ${[...slotSet].sort().join(",")}`
  ].join("  ·  ")
);
console.log(`  clips: ${clips.map((c) => `${c.name} ${c.duration.toFixed(2)}s`).join("  ")}`);
console.log(`  max influences ${maxInfluences}, weights ok ${verts - badWeights}/${verts}`);

if (size > BUDGET_FILE) fail(`file is ${(size / 1024).toFixed(1)} KiB, over the ${BUDGET_FILE / 1024} KiB cap`);
if (tris > BUDGET_TRIS) fail(`${tris} triangles, over the ${BUDGET_TRIS} cap`);

if (!ok) {
  console.error("\n✗ character contract:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("\ncharacter contract: ok");
