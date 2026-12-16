/**
 * Guard the roof-sign contract.
 *
 *   node scripts/blender/check-sign.mjs
 *
 * A sign is a size decision before it is anything else: it either resolves at the
 * distance the camera holds it from or it is decoration. So this decodes the
 * delivered GLB through the site's own loader — three + MeshoptDecoder, the same
 * pair HeroModels and the cutscene use, because a Meshopt file that decodes here
 * and nowhere else is a sign nobody sees — and then asserts:
 *
 *   slots    exactly L3 and LIT. A slot the loader does not know is dropped
 *            silently, so the geometry disappears instead of tinting wrong.
 *   ink      the name is CAP metres of ink, centred, its ink box on y 0
 *   holder   present, empty of anything but its four bars, and the width the
 *            build claims, so a subtitle written later has somewhere to go
 *   scale    1 unit is 1 metre, front face toward +Z (the GLB's Y-up frame)
 *   alphabet the glyph set can set A-Z, 0-9, space, period and hyphen, every
 *            one of them with real ink in it — and it refuses the name, or a
 *            subtitle, if any character in the string is missing. The subtitle
 *            is Carter's text and arrives after this ships; that failure has to
 *            happen here and not in his hands.
 *   pixels   the cap height, projected at the two distances the camera actually
 *            holds on the roof, lands in a legible band at 149 m and still
 *            resolves at 400 m. This is the check that matters: it ties the
 *            geometry to the camera rather than to a number someone liked.
 *   budget   32 KiB and 1 400 triangles
 *
 * The size constants here are the contract. Change the lettering and this file
 * changes with it, deliberately.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const root = process.cwd();
const FILE = path.join(root, "public", "models", "sign-carter-lim.glb");
const MANIFEST = path.join(root, "scripts", "blender", "sign", "alphabet.json");

const NAME_TEXT = "CARTER LIM";
const CAP_HEIGHT = 6.0;
const NAME_WIDTH = 43.08;
const HOLDER_W = 26.71;
const HOLDER_H = 4.0;
const HOLDER_TOP = -1.6;
const DEPTH = 0.72;

const BUDGET_BYTES = 32 * 1024;
const BUDGET_TRIS = 1400;

// The camera: fov 50 vertical at 1440x900, so the frame stands 0.9326*d tall and
// px/m = 900 / (0.9326 * d).
const FOV_V = 50;
const FRAME = [1440, 900];
// 149 m is the roof settle reading: the greybox camera parks at z 114.5 looking
// at a board at z -34.4. 400 m is the building seen from the mid descent.
const ROOF_M = 149;
const ALTITUDE_M = 400;
// A sign that reads needs its caps at 30 px or better in the shot it is designed
// for; at 400 m it only has to hold as a lit block, which is 12 px.
const ROOF_PX = [30, 90];
const ALTITUDE_PX = [10, 24];

const TOL = 0.02;

const pxPerMetre = (distance) => {
  const frameHeight = 2 * distance * Math.tan((FOV_V / 2) * (Math.PI / 180));
  return FRAME[1] / frameHeight;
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

// -- the alphabet -----------------------------------------------------------
// A sign is a name today and any string tomorrow. The subtitle is Carter's text,
// written after this asset ships, so the alphabet has to be complete before it
// is asked and the failure has to be here rather than in his hands: a glyph the
// set does not carry is a `KeyError` in a Blender build he will never run.

const ALPHABET = JSON.parse(readFileSync(MANIFEST, "utf8"));
const REQUIRED = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .-";
// A probe in the shape of a subtitle: letters, digits, both marks and the space,
// so a string that sets is a string that sets everything the set claims.
const PROBE = "CARTER LIM - VOCAVIEW 47 M. CALL 019.";

const canSet = (char) => {
  const glyph = ALPHABET.glyphs[char];
  if (!glyph) return false;
  if (char === " ") return true;
  return glyph.polylines > 0 && glyph.points >= 2 && glyph.width > 0.06;
};

const describe = (char) =>
  char !== char.toUpperCase()
    ? `${JSON.stringify(char)} — a lowercase letter, and the set is uppercase display only; upper the string before it reaches the sign`
    : JSON.stringify(char);

const unsettable = (text) => [...new Set([...text])].filter((c) => !canSet(c)).map(describe);

for (const char of unsettable(REQUIRED)) fail(`the alphabet cannot set ${char}`);
for (const char of unsettable(NAME_TEXT)) fail(`the name cannot be set: ${char}`);
for (const char of unsettable(PROBE)) fail(`a subtitle cannot be set: ${char}`);

const glyphCount = Object.keys(ALPHABET.glyphs).length;
if (glyphCount < REQUIRED.length) {
  fail(`the alphabet carries ${glyphCount} characters, a full set is at least ${REQUIRED.length}`);
}
const stray = Object.keys(ALPHABET.glyphs).filter((c) => !REQUIRED.includes(c) && c !== " ");
if (stray.length) console.log(`  note: alphabet carries extras beyond REQUIRED: ${JSON.stringify(stray.join(""))}`);

// -- geometry, grouped by slot ---------------------------------------------

const slots = new Map();
let tris = 0;
let verts = 0;
gltf.scene.updateMatrixWorld(true);
gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  const pos = o.geometry.attributes.position;
  const index = o.geometry.index;
  verts += pos.count;
  tris += ((index ? index.count : pos.count) / 3) | 0;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
    for (const m of mats) {
      if (!slots.has(m.name)) slots.set(m.name, new Box3());
      slots.get(m.name).expandByPoint(v);
    }
  }
});

const names = [...slots.keys()].sort();
if (names.join(",") !== "L3,LIT") fail(`slots are ${names.join(",")}, the contract is exactly L3,LIT`);

const lit = slots.get("LIT");
const mass = slots.get("L3");
if (!lit) fail("no LIT geometry — the name is not in the file");
if (!mass) fail("no L3 geometry — the empty subtitle holder is not in the file");

// -- the name ---------------------------------------------------------------

let cap = NaN;
let nameWidth = NaN;
if (lit) {
  cap = lit.max.y - lit.min.y;
  nameWidth = lit.max.x - lit.min.x;
  if (Math.abs(cap - CAP_HEIGHT) > TOL) fail(`the name is ${cap.toFixed(2)} m of ink, the contract says ${CAP_HEIGHT} m`);
  if (Math.abs(nameWidth - NAME_WIDTH) > TOL) fail(`the name spans ${nameWidth.toFixed(2)} m, the contract says ${NAME_WIDTH} m`);
  if (Math.abs(lit.min.y) > TOL) fail(`the name's ink sits at y ${lit.min.y.toFixed(3)}, it must stand on 0`);
  const cx = (lit.min.x + lit.max.x) / 2;
  if (Math.abs(cx) > TOL) fail(`the name is centred on x ${cx.toFixed(3)}, it must be centred on 0`);
  if (lit.min.z < -TOL || lit.max.z > DEPTH + TOL) {
    fail(`the name extrudes z ${lit.min.z.toFixed(2)}..${lit.max.z.toFixed(2)}, outside 0..${DEPTH}`);
  }
}

// -- the empty holder -------------------------------------------------------

if (mass) {
  const w = mass.max.x - mass.min.x;
  const h = mass.max.y - mass.min.y;
  if (Math.abs(w - HOLDER_W) > 0.2) fail(`holder is ${w.toFixed(2)} m wide, the contract says ${HOLDER_W} m`);
  if (Math.abs(h - HOLDER_H) > TOL) fail(`holder is ${h.toFixed(2)} m tall, the contract says ${HOLDER_H} m`);
  if (Math.abs(mass.max.y - HOLDER_TOP) > 0.2) fail(`holder top is at y ${mass.max.y.toFixed(2)}, expected ${HOLDER_TOP}`);
  const hx = (mass.min.x + mass.max.x) / 2;
  if (Math.abs(hx) > TOL) fail(`holder is centred on x ${hx.toFixed(3)}, it must be centred on 0`);
  // An empty holder is four bars: 4 bars x 12 triangles, and nothing else. If
  // this grows, someone has started drawing subtitle copy into the asset.
  const massTris = countTris("L3");
  if (massTris > 48) fail(`holder carries ${massTris} triangles, an empty frame is 48 — is the subtitle being drawn in?`);
}

function countTris(slot) {
  let n = 0;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!mats.some((m) => m.name === slot)) return;
    const index = o.geometry.index;
    n += ((index ? index.count : o.geometry.attributes.position.count) / 3) | 0;
  });
  return n;
}

// -- pixels, which is the point of the whole file ---------------------------

const roofPx = cap * pxPerMetre(ROOF_M);
const altitudePx = cap * pxPerMetre(ALTITUDE_M);
if (Number.isFinite(roofPx)) {
  if (roofPx < ROOF_PX[0] || roofPx > ROOF_PX[1]) {
    fail(`caps project to ${roofPx.toFixed(1)} px at ${ROOF_M} m, outside the ${ROOF_PX[0]}-${ROOF_PX[1]} px band`);
  }
  if (altitudePx < ALTITUDE_PX[0] || altitudePx > ALTITUDE_PX[1]) {
    fail(`caps project to ${altitudePx.toFixed(1)} px at ${ALTITUDE_M} m, outside the ${ALTITUDE_PX[0]}-${ALTITUDE_PX[1]} px band`);
  }
  const blockPx = nameWidth * pxPerMetre(ROOF_M);
  if (blockPx > FRAME[0] * 0.6) fail(`the block fills ${blockPx.toFixed(0)} of ${FRAME[0]} px at the roof, over 60%`);
}

// -- budget -----------------------------------------------------------------

const size = statSync(FILE).size;
if (size > BUDGET_BYTES) fail(`${(size / 1024).toFixed(1)} KiB, over the ${BUDGET_BYTES / 1024} KiB cap`);
if (tris > BUDGET_TRIS) fail(`${tris} triangles, over the ${BUDGET_TRIS} cap`);
if (!Number.isFinite(cap)) fail("could not measure the name");

const ok = problems.length === 0;
console.log(
  [
    `sign-carter-lim.glb`,
    `${(size / 1024).toFixed(1)} KiB / ${BUDGET_BYTES / 1024}`,
    `${tris} tris / ${BUDGET_TRIS}`,
    `${verts} verts`,
    `caps ${cap.toFixed(2)} m`,
    `block ${nameWidth.toFixed(2)} m`,
    `slots ${names.join(",")}`,
    `alphabet ${glyphCount}/${REQUIRED.length}`
  ].join("  ·  ")
);
console.log(
  `  ${roofPx.toFixed(1)} px caps at ${ROOF_M} m, block ${(nameWidth * pxPerMetre(ROOF_M)).toFixed(0)} px of ${FRAME[0]}` +
    `  ·  ${altitudePx.toFixed(1)} px caps at ${ALTITUDE_M} m, block ${(nameWidth * pxPerMetre(ALTITUDE_M)).toFixed(0)} px` +
    `  ·  holder ${HOLDER_W} x ${HOLDER_H} m at y ${HOLDER_TOP}, empty`
);

if (!ok) {
  console.error("\n✗ sign contract:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("\nsign contract: ok");
