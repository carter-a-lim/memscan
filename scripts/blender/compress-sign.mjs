/**
 * Compress the roof-sign GLB: weld, dedupe, prune, Meshopt.
 *
 *   node scripts/blender/compress-sign.mjs [-- --level high]
 *
 *   before  ~54 bytes per triangle (flat-shaded quads, 32-bit positions and
 *           normals, every vertex split per face)
 *   after   ~9 bytes per triangle
 *
 * The sign is static geometry with two material slots and no animation, so the
 * chain is the hero one minus the animation passes. It stays a separate script
 * from compress-heroes.mjs because that one reads the hero slot table in
 * src/islands/world/heroes.json, and the sign is not in that table: it belongs
 * to the cutscene, not the hero set, and it must never be added to the table to
 * make a compressor work.
 *
 * Idempotent: a file that already carries EXT_meshopt_compression is left alone.
 */

import { statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const root = process.cwd();
const argv = process.argv.slice(2);
const level = (() => {
  const i = argv.indexOf("--level");
  return i >= 0 && argv[i + 1] === "medium" ? "medium" : "high";
})();

const FILE = path.join(root, "public", "models", "sign-carter-lim.glb");

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
  "meshopt.decoder": MeshoptDecoder
});

const triangles = (doc) =>
  doc
    .getRoot()
    .listMeshes()
    .reduce(
      (sum, mesh) =>
        sum +
        mesh.listPrimitives().reduce((sub, prim) => {
          const indices = prim.getIndices();
          return sub + (indices ? indices.getCount() : prim.getAttribute("POSITION").getCount()) / 3;
        }, 0),
      0
    );

const before = statSync(FILE).size;
const doc = await io.read(FILE);
if (doc.getRoot().listExtensionsUsed().some((ext) => ext.extensionName === "EXT_meshopt_compression")) {
  console.log(`sign-carter-lim.glb already compressed at ${(before / 1024).toFixed(1)} KiB`);
  process.exit(0);
}

const trisBefore = triangles(doc);
const slotsBefore = doc.getRoot().listMaterials().map((m) => m.getName()).sort().join(",");

await doc.transform(weld(), dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level }));

const bytes = await io.writeBinary(doc);
const trisAfter = triangles(doc);
const slotsAfter = doc.getRoot().listMaterials().map((m) => m.getName()).sort().join(",");

if (slotsBefore !== slotsAfter) {
  console.error(`✗ material slots changed (${slotsBefore} -> ${slotsAfter})`);
  process.exit(1);
}
if (slotsAfter !== "L3,LIT") {
  console.error(`✗ the sign carries slots ${slotsAfter}, the contract is exactly L3,LIT`);
  process.exit(1);
}
if (trisAfter !== trisBefore) {
  console.error(`✗ triangle count changed (${trisBefore} -> ${trisAfter})`);
  process.exit(1);
}
if (bytes.length >= before) {
  console.error(`✗ compression made the file larger (${before} -> ${bytes.length})`);
  process.exit(1);
}

writeFileSync(FILE, bytes);

console.log(
  `sign-carter-lim.glb ${(before / 1024).toFixed(1)} -> ${(bytes.length / 1024).toFixed(1)} KiB ` +
    `(${Math.round((1 - bytes.length / before) * 100)}% smaller, ${(bytes.length / trisAfter).toFixed(1)} B/tri, ${trisAfter} tris)`
);
