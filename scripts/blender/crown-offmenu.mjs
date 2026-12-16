/**
 * Write OFFMENU's crown into its own hero GLB.
 *
 *   node scripts/blender/crown-offmenu.mjs [--dry]
 *
 * The crown is authored as data — `CROWN_BOXES` in
 * `src/islands/world/skyline/crowns/offmenu.ts` — and this is how it reaches the
 * engine. `HeroModels` merges the four hero meshes by material name, so a box
 * carrying `LIT` or `RED` joins the sodium or magenta mesh and costs no draw
 * call; the only way a module of boxes can ride that merge without a line in
 * `HeroModels.tsx` (which belongs to whoever owns the scene) is to be geometry
 * in the model the merge already reads.
 *
 * What it does, in order:
 *
 *   dequantize()  every attribute out of Meshopt's integer encoding, so the
 *                 boxes and the tower can share one buffer format.
 *   flatten()     the node transform baked into the vertices: the model comes
 *                 out of the hero pipeline as one quantised node with a 37.8x
 *                 scale, and boxes appended before that would be 37.8x too big.
 *   append        one primitive per slot, reusing the existing LIT/RED/L3
 *                 materials by name, welded into the document.
 *   weld, dedup, meshopt()  the same chain `compress-heroes.mjs` runs, so the
 *                 delta is inside the 180 KiB per-hero budget.
 *
 * It is a no-op if the crown is already in the file and names its boxes in the
 * console, which is the only cheap way to read back what the data said.
 */

import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, dequantize, flatten, meshopt, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { build } from "esbuild";

const root = process.cwd();
const dry = process.argv.includes("--dry");
const GLB = path.join(root, "public/models/hero-offmenu.glb");
const SOURCE = path.join(root, "src/islands/world/skyline/crowns/offmenu.ts");

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

/** The module is TypeScript and imports the ladder; bundle it so node can read it. */
const scratch = mkdtempSync(path.join(tmpdir(), "crown-"));
const bundle = path.join(scratch, "offmenu.mjs");
await build({
  entryPoints: [SOURCE],
  bundle: true,
  format: "esm",
  platform: "node",
  logLevel: "silent",
  outfile: bundle
});
const { CROWN_BOXES } = await import(pathToFileURL(bundle).href);
rmSync(scratch, { recursive: true, force: true });

if (!Array.isArray(CROWN_BOXES) || CROWN_BOXES.length === 0) {
  console.error("✗ CROWN_BOXES is empty — nothing to write");
  process.exit(1);
}

/**
 * The twelve triangles of one box, as non-indexed positions and flat normals.
 *
 * The normals are not decoration: `HeroModels` merges each slot's geometries
 * with `mergeGeometries`, which refuses a union whose attribute sets differ, so
 * a crown box that carries POSITION alone takes the whole hero group down with
 * it — a blank frame, not a missing crown.
 */
function boxGeometry({ x, y, z, w, h, d, rotY = 0 }) {
  const half = [w / 2, h / 2, d / 2];
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const corners = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = sx * half[0];
        const lz = sz * half[2];
        corners.push([x + lx * c - lz * s, y + sy * half[1], z + lx * s + lz * c]);
      }
    }
  }
  // corner index = sx*4 + sy*2 + sz, with -1 -> 0
  const at = (a, b, e) => corners[(a ? 4 : 0) + (b ? 2 : 0) + (e ? 1 : 0)];
  const facets = [
    [[at(0, 0, 0), at(0, 1, 0), at(0, 1, 1), at(0, 0, 1)], [-1, 0, 0]], // -x
    [[at(1, 0, 0), at(1, 0, 1), at(1, 1, 1), at(1, 1, 0)], [1, 0, 0]], // +x
    [[at(0, 0, 0), at(0, 0, 1), at(1, 0, 1), at(1, 0, 0)], [0, -1, 0]], // -y
    [[at(0, 1, 0), at(1, 1, 0), at(1, 1, 1), at(0, 1, 1)], [0, 1, 0]], // +y
    [[at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)], [0, 0, -1]], // -z
    [[at(0, 0, 1), at(0, 1, 1), at(1, 1, 1), at(1, 0, 1)], [0, 0, 1]] // +z
  ];
  const positions = [];
  const normals = [];
  for (const [quad, [nx, ny, nz]] of facets) {
    const [a, b, e, f] = quad;
    const normal = [nx * c + nz * s, ny, -nx * s + nz * c];
    for (const p of [a, b, e, a, e, f]) {
      positions.push(...p);
      normals.push(...normal);
    }
  }
  return { positions, normals };
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
  "meshopt.decoder": MeshoptDecoder
});
const doc = await io.read(GLB);
const scene = doc.getRoot().listScenes()[0];
const buffer = doc.getRoot().listBuffers()[0];

const material = (slot) => {
  const found = doc.getRoot().listMaterials().find((m) => m.getName() === slot);
  if (found) return found;
  return doc.createMaterial(slot).setBaseColorFactor([1, 1, 1, 1]);
};

await doc.transform(dequantize(), flatten());

// Re-running must not stack a second crown on the first.
for (const mesh of doc.getRoot().listMeshes().filter((m) => m.getName() === "crown-offmenu")) {
  for (const node of mesh.listParents()) if (node.listParentEdges().length) node.getParent()?.removeChild(node);
  mesh.dispose();
}

const bySlot = new Map();
for (const box of CROWN_BOXES) {
  const list = bySlot.get(box.slot) ?? { positions: [], normals: [] };
  const { positions, normals } = boxGeometry(box);
  list.positions.push(...positions);
  list.normals.push(...normals);
  bySlot.set(box.slot, list);
}

/** One primitive per slot, in a mesh the hero merge reads like any other. */
const mesh = doc.createMesh("crown-offmenu");
for (const [slot, { positions, normals }] of bySlot) {
  const accessor = (name, data) =>
    doc.createAccessor(`${slot}-crown-${name}`).setType("VEC3").setArray(new Float32Array(data)).setBuffer(buffer);
  mesh.addPrimitive(
    doc
      .createPrimitive()
      .setAttribute("POSITION", accessor("position", positions))
      .setAttribute("NORMAL", accessor("normal", normals))
      .setMaterial(material(slot))
  );
}

const node = doc.createNode("crown-offmenu").setMesh(mesh);
scene.addChild(node);

const counts = [...bySlot].map(([slot, box]) => `${slot} ${box.positions.length / 27}`).join(" · ");
console.log(`boxes by slot: ${counts}`);

if (!dry) {
  await doc.transform(weld(), dedup(), meshopt({ encoder: MeshoptEncoder, level: "high" }));
  await io.write(GLB, doc);
  console.log(`wrote ${path.relative(root, GLB)}`);
}
