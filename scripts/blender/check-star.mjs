/**
 * Proof for the star clip.
 *
 *   node scripts/blender/check-star.mjs
 *   node scripts/blender/check-star.mjs --glb path/to/character.glb
 *
 * The star clip is the one clip in the character that has to survive a fourteen
 * second beat: the driver wraps it while the camera holds, so anything the clip
 * does not do, the frame does not do either. Five things are checked here, each
 * of which has already been wrong once:
 *
 *   budget     180 KiB delivered, 9 000 triangles
 *   joints     the 23 names of the published contract, and nothing else
 *   clips      every clip's name and duration in file order, and star's length,
 *              which is moving between the short and the fall-length form
 *   bytes      what each clip costs, from the accessors its samplers read
 *   winding    every connected island in bind pose encloses positive volume, so
 *              the second orientation pass has nothing left to flip — an island
 *              wound inward is a face set the renderer culls, which reads as a
 *              hole in the model
 *
 * The file is decoded through the site's own loader (three + GLTFLoader +
 * MeshoptDecoder), because the contract is what the site can read, not what a
 * modelling tool can write.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const DEFAULT_GLB = path.join(process.cwd(), "public", "models", "character-carter.glb");

const BUDGET_FILE = 180 * 1024;
const BUDGET_TRIS = 9000;

// Copied from check-character.mjs, which owns the published contract. The
// motion pass drives the rig by these names; a renamed bone is a silent zero.
const BONES = [
  "root", "hips", "spine", "chest", "neck", "head",
  "armLU", "armLF", "handL", "armRU", "armRF", "handR",
  "legLU", "legLF", "footL", "legRU", "legRF", "footR",
  "hairA", "hairB", "coatTail", "watch", "holo"
];

// The clip is being re-authored: either the short loop it has always been, or
// the full length of the fall band it sits inside. Both are legal, and the
// check says which one it found.
const STAR_FORMS = [
  { seconds: 1.1667, label: "the short loop" },
  { seconds: 13.5, label: "the fall-length form" }
];
const STAR_TOLERANCE = 0.02;

// glTF component types and accessor shapes, for the byte table. The accessors
// carry no byteLength of their own, so the payload is counted as the decoded
// data the sampler reads: count x components x element size.
const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const FILE = path.resolve(arg("--glb") ?? DEFAULT_GLB);

// -- read -------------------------------------------------------------------

const bytes = readFileSync(FILE);
const jsonLength = bytes.readUInt32LE(12);
const doc = JSON.parse(bytes.toString("utf8", 20, 20 + jsonLength));

globalThis.self = globalThis;
await MeshoptDecoder.ready;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const gltf = await new Promise((resolve, reject) =>
  loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "", resolve, reject)
);

const problems = [];
const fail = (msg) => problems.push(msg);
const num = (v, width) => String(v).padStart(width);

// -- budget and geometry ----------------------------------------------------

const skinned = [];
gltf.scene.traverse((o) => {
  if (o.isSkinnedMesh) skinned.push(o);
});
if (skinned.length === 0) fail("no skinned mesh in the file");

let tris = 0;
let verts = 0;
for (const sm of skinned) {
  const position = sm.geometry.attributes.position;
  const index = sm.geometry.index;
  verts += position.count;
  tris += ((index ? index.count : position.count) / 3) | 0;
}
const size = statSync(FILE).size;
if (size > BUDGET_FILE) fail(`file is ${(size / 1024).toFixed(1)} KiB, over the ${BUDGET_FILE / 1024} KiB cap`);
if (tris > BUDGET_TRIS) fail(`${tris} triangles, over the ${BUDGET_TRIS} cap`);

// -- joints -----------------------------------------------------------------

const joints = skinned.length ? skinned[0].skeleton.bones.map((b) => b.name) : [];
const missing = BONES.filter((b) => !joints.includes(b));
const extra = joints.filter((b) => !BONES.includes(b));
if (missing.length) fail(`bones missing from the rig: ${missing.join(", ")}`);
if (extra.length) fail(`bones not in the published contract: ${extra.join(", ")}`);

// -- clips ------------------------------------------------------------------

const clips = gltf.animations;
const star = clips.find((c) => c.name === "star");
const clipsByName = new Map(doc.animations.map((a) => [a.name, a]));

const pad = (s, n) => String(s).padEnd(n);
const rows = [];
console.log(
  `${path.basename(FILE)}  ·  ${(size / 1024).toFixed(1)} KiB / ${BUDGET_FILE / 1024}` +
    `  ·  ${tris} tris / ${BUDGET_TRIS}  ·  ${verts} verts` +
    `  ·  ${joints.length} joints  ·  ${clips.length} clips  ·  ${(size / Math.max(tris, 1)).toFixed(1)} B/tri`
);
console.log("");
console.log("clips, in file order");
console.log(`  ${pad("name", 12)}${num("dur", 8)}${num("channels", 10)}${num("samplers", 10)}`);
for (const clip of clips) {
  const anim = clipsByName.get(clip.name);
  rows.push({ clip, anim });
  console.log(
    `  ${pad(clip.name, 12)}${num(`${clip.duration.toFixed(3)}s`, 8)}` +
      `${num(anim?.channels.length ?? "-", 10)}${num(anim?.samplers.length ?? "-", 10)}`
  );
}

if (!star) {
  fail(`clip "star" is missing (have ${clips.map((c) => c.name).join(", ") || "none"})`);
} else {
  const form = STAR_FORMS.find((f) => Math.abs(star.duration - f.seconds) <= STAR_TOLERANCE);
  if (form) {
    console.log(
      `\n  star ${star.duration.toFixed(4)} s — ${form.label}, ${Math.abs(star.duration - form.seconds).toFixed(4)} s from ${form.seconds}`
    );
  } else {
    fail(
      `clip "star" is ${star.duration.toFixed(4)} s, which is neither ${STAR_FORMS[0].seconds} ± ${STAR_TOLERANCE}` +
        ` nor ${STAR_FORMS[1].seconds} ± ${STAR_TOLERANCE}`
    );
  }
}

// -- animation bytes --------------------------------------------------------

/**
 * Decoded payload of the accessors one animation's samplers read, counted once
 * per accessor: the six clips share the same table, and a sampler that reads a
 * keyframe list twice still stores it once.
 */
function animationBytes(anim) {
  if (!anim) return { accessors: 0, bytes: 0 };
  const ids = new Set();
  for (const sampler of anim.samplers) {
    ids.add(sampler.input);
    ids.add(sampler.output);
  }
  let total = 0;
  for (const id of ids) {
    const accessor = doc.accessors[id];
    const element = COMPONENT_BYTES[accessor.componentType];
    const components = TYPE_COMPONENTS[accessor.type];
    if (!element || !components) throw new Error(`accessor ${id} is ${accessor.type}/${accessor.componentType}`);
    total += accessor.count * element * components;
  }
  return { accessors: ids.size, bytes: total };
}

const measured = rows.map(({ clip, anim }) => ({ name: clip.name, duration: clip.duration, ...animationBytes(anim) }));
const animationTotal = measured.reduce((n, m) => n + m.bytes, 0);

console.log("");
console.log("animation bytes — decoded accessor payload, deduped per clip");
console.log(
  `  ${pad("clip", 12)}${num("dur", 8)}${num("accessors", 11)}${num("KiB", 10)}${num("share", 8)}${num("KiB/s", 11)}`
);
for (const m of measured) {
  console.log(
    `  ${pad(m.name, 12)}${num(`${m.duration.toFixed(3)}s`, 8)}${num(m.accessors, 11)}` +
      `${num((m.bytes / 1024).toFixed(1), 10)}${num(`${((m.bytes / animationTotal) * 100).toFixed(1)}%`, 8)}` +
      `${num((m.bytes / 1024 / Math.max(m.duration, 1e-6)).toFixed(1), 11)}`
  );
}
console.log(`  ${pad("total", 12)}${num("", 8)}${num("", 11)}${num((animationTotal / 1024).toFixed(1), 10)}`);
console.log(
  `  ${(animationTotal / 1024).toFixed(1)} KiB decoded, ${((animationTotal / size) * 100).toFixed(1)}% of the` +
    ` ${(size / 1024).toFixed(1)} KiB file — which stores these accessors meshopt-compressed, so decoded bytes are not file bytes`
);

// -- winding ----------------------------------------------------------------

/**
 * Signed volume of every connected island, in bind pose.
 *
 * Two traps, both of which have to be undone before a volume means anything.
 *
 * Quantisation: Meshopt stores positions as integers, and the skin matrices are
 * what divide the scale back out, so `getVertexPosition` is the only honest
 * source for a position — the raw attribute and `matrixWorld` alone both lie.
 *
 * Topology: the mesh is flat-shaded, 8 502 vertices for 4 334 triangles, so a
 * component over raw vertex indices is a single face and a face encloses
 * nothing. Coincident vertices are welded first (they are bit-identical here,
 * so the weld is not a tolerance call), which recovers the 91 islands the model
 * is actually built from.
 *
 * The divergence formula sums tetrahedra with the origin, so it is only
 * translation-free for a closed surface: measured about the world origin, a
 * flat quad at 1.2 m reads as a solid 700 cm³. Each island is therefore measured
 * about its own centroid, where the tetrahedra cancel to zero unless the island
 * encloses something.
 */
gltf.scene.updateMatrixWorld(true);
const v = new Vector3();
const a3 = new Vector3();
const b3 = new Vector3();
const c3 = new Vector3();
const parts = [];
let rawVertices = 0;
let weldedPositions = 0;

for (const sm of skinned) {
  const position = sm.geometry.attributes.position;
  const index = sm.geometry.index;
  const slot = (Array.isArray(sm.material) ? sm.material[0] : sm.material)?.name ?? "?";
  const count = position.count;
  const corners = index ? index.count : count;
  sm.skeleton.update();

  const world = new Float64Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    sm.getVertexPosition(i, v).applyMatrix4(sm.matrixWorld);
    world[i * 3] = v.x;
    world[i * 3 + 1] = v.y;
    world[i * 3 + 2] = v.z;
  }
  rawVertices += count;

  const welded = new Map();
  const representative = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    const key = `${Math.round(world[i * 3] * 1e4)},${Math.round(world[i * 3 + 1] * 1e4)},${Math.round(world[i * 3 + 2] * 1e4)}`;
    let id = welded.get(key);
    if (id === undefined) {
      id = i;
      welded.set(key, i);
    }
    representative[i] = id;
  }
  weldedPositions += welded.size;

  const parent = new Int32Array(count);
  for (let i = 0; i < count; i += 1) parent[i] = i;
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const corner = (n) => representative[index ? index.getX(n) : n];
  for (let n = 0; n + 2 < corners; n += 3) {
    const a = corner(n);
    union(a, corner(n + 1));
    union(a, corner(n + 2));
  }

  const sums = new Map();
  for (const id of welded.values()) {
    const root = find(id);
    let sum = sums.get(root);
    if (!sum) {
      sum = { x: 0, y: 0, z: 0, n: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      sums.set(root, sum);
    }
    for (let c = 0; c < 3; c += 1) {
      const value = world[id * 3 + c];
      sum[c === 0 ? "x" : c === 1 ? "y" : "z"] += value;
      if (value < sum.min[c]) sum.min[c] = value;
      if (value > sum.max[c]) sum.max[c] = value;
    }
    sum.n += 1;
  }

  const groups = new Map();
  for (let n = 0; n + 2 < corners; n += 3) {
    const ia = corner(n);
    const ib = corner(n + 1);
    const ic = corner(n + 2);
    const root = find(ia);
    let group = groups.get(root);
    if (!group) {
      const sum = sums.get(root);
      group = {
        slot,
        tris: 0,
        volume: 0,
        centre: new Vector3(sum.x / sum.n, sum.y / sum.n, sum.z / sum.n),
        extent: Math.hypot(sum.max[0] - sum.min[0], sum.max[1] - sum.min[1], sum.max[2] - sum.min[2])
      };
      groups.set(root, group);
    }
    const centre = group.centre;
    a3.set(world[ia * 3], world[ia * 3 + 1], world[ia * 3 + 2]).sub(centre);
    b3.set(world[ib * 3], world[ib * 3 + 1], world[ib * 3 + 2]).sub(centre);
    c3.set(world[ic * 3], world[ic * 3 + 1], world[ic * 3 + 2]).sub(centre);
    group.volume += a3.dot(b3.clone().cross(c3)) / 6;
    group.tris += 1;
  }
  parts.push(...groups.values());
}

const flat = [];
const flipped = [];
const solid = [];
for (const part of parts) {
  const epsilon = part.extent ** 3 * 1e-6;
  if (Math.abs(part.volume) <= epsilon) flat.push(part);
  else if (part.volume < 0) flipped.push(part);
  else solid.push(part);
}

console.log("");
console.log("winding — signed volume per connected island, bind pose");
console.log(
  `  ${parts.length} components after welding ${rawVertices} vertices to ${weldedPositions} positions` +
    `  ·  ${solid.length} enclose volume  ·  ${flipped.length} wound inward  ·  ${flat.length} flat`
);
const ranked = [...parts].sort((a, b) => Math.abs(b.volume) - Math.abs(a.volume));
if (ranked.length) {
  console.log(`  ${pad("slot", 8)}${num("tris", 6)}${num("volume cm³", 14)}`);
  for (const p of ranked.slice(0, 10)) {
    console.log(`  ${pad(p.slot, 8)}${num(p.tris, 6)}${num((p.volume * 1e6).toFixed(2), 14)}`);
  }
  if (ranked.length > 10) console.log(`  … and ${ranked.length - 10} more`);
  console.log(`  enclosed volume in total ${(parts.reduce((n, p) => n + p.volume, 0) * 1e6).toFixed(0)} cm³`);
}
if (flat.length) {
  console.log(
    `  ${flat.length} flat island${flat.length === 1 ? "" : "s"} (${flat.reduce((n, p) => n + p.tris, 0)} tris):` +
      " no enclosed volume, so this check cannot see their winding"
  );
}
if (flipped.length) {
  fail(`${flipped.length} island${flipped.length === 1 ? "" : "s"} wound inward (negative volume)`);
  for (const p of flipped.slice(0, 8)) {
    console.error(`    ${p.slot}  ${p.tris} tris  ${(p.volume * 1e6).toFixed(2)} cm³`);
  }
}

// -- verdict ----------------------------------------------------------------

if (problems.length) {
  console.error("\n✗ star clip:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("\nstar clip: ok");
