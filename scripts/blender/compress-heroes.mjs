/**
 * Compress the hero GLBs: weld, dedupe, quantize, Meshopt.
 *
 *   node scripts/blender/compress-heroes.mjs [-- --only vora] [-- --level high]
 *
 * Why this exists. The shipped GLBs were authored as flat-shaded quads, so every
 * triangle carried three vertices with a full 32-bit position and a full 32-bit
 * normal: ~54 bytes per triangle. That byte cost, not the design, was the
 * triangle ceiling — a 200 KiB asset could hold about 3 700 triangles.
 *
 * The chain here is what buys the density:
 *
 *   weld()    — rejoins the vertices Blender split per face, keeping flat
 *               normals intact (the key is position + normal + uv).
 *   dedup()   — one accessor per identical vertex buffer.
 *   meshopt() — gltf-transform's Meshopt pass quantizes positions to 14 bits and
 *               normals to 8, then compresses the buffers with EXT_meshopt_
 *               compression. Measured on the hero set: 55 B/tri -> ~9 B/tri.
 *
 * The GLB then needs three's MeshoptDecoder at load time (wired in
 * src/islands/world/HeroModels.tsx). Important consequence: Meshopt output is
 * **quantized**, so at runtime the position attribute is a normalised Int16
 * buffer and the dequantisation lives in a node transform. Any code that copies
 * those attributes into a float buffer must dequantise first — see the note in
 * HeroModels.tsx.
 *
 * Idempotent: a file that already carries EXT_meshopt_compression is left byte
 * for byte alone. Re-running is a no-op, and a rebuild of a single hero only
 * touches that hero.
 */

import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const root = process.cwd();
const argv = process.argv.slice(2);
const only = (() => {
  const i = argv.indexOf("--only");
  return i >= 0 ? argv[i + 1] : null;
})();
const level = (() => {
  const i = argv.indexOf("--level");
  return i >= 0 ? (argv[i + 1] === "medium" ? "medium" : "high") : "high";
})();

const slotsFile = path.join(root, "src/islands/world/heroes.json");
const slots = JSON.parse(readFileSync(slotsFile, "utf8"));
const files = slots
  .map((slot) => path.join("public", slot.file.replace(/^\//, "")))
  .filter((file) => !only || file.toLowerCase().includes(only.toLowerCase()));

// A hero that is rebuilt before its slot exists would otherwise come out of the
// build plain and silently, which is how four heroes shipped at 55 B/tri.
if (only && files.length === 0) {
  console.error(
    `✗ --only ${only} matches no slot in src/islands/world/heroes.json — ` +
      `add the slot first, or the build will leave the GLB uncompressed`
  );
  process.exit(1);
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
  "meshopt.decoder": MeshoptDecoder,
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

const rows = [];
let failed = false;

for (const file of files) {
  const absolute = path.join(root, file);
  const before = statSync(absolute).size;
  const doc = await io.read(absolute);
  const trisBefore = triangles(doc);
  const compressed = doc
    .getRoot()
    .listExtensionsUsed()
    .some((ext) => ext.extensionName === "EXT_meshopt_compression");

  let after = before;
  if (compressed) {
    rows.push({ file, status: "already", before, after, trisBefore, trisAfter: trisBefore });
    continue;
  }

  const materialsBefore = doc.getRoot().listMaterials().map((m) => m.getName()).sort().join(",");
  await doc.transform(weld(), dedup(), meshopt({ encoder: MeshoptEncoder, level }));
  const bytes = await io.writeBinary(doc);
  const materialsAfter = doc.getRoot().listMaterials().map((m) => m.getName()).sort().join(",");
  const trisAfter = triangles(doc);

  if (materialsBefore !== materialsAfter) {
    console.error(`✗ ${file}: material slots changed (${materialsBefore} -> ${materialsAfter})`);
    failed = true;
    continue;
  }
  if (trisAfter !== trisBefore) {
    console.error(`✗ ${file}: triangle count changed (${trisBefore} -> ${trisAfter})`);
    failed = true;
    continue;
  }
  if (bytes.length >= before) {
    console.error(`✗ ${file}: compression made the file larger (${before} -> ${bytes.length})`);
    failed = true;
    continue;
  }

  writeFileSync(absolute, bytes);
  after = bytes.length;
  rows.push({ file, status: "compressed", before, after, trisBefore, trisAfter });
}

const table = rows.map((row) => ({
  file: path.basename(row.file),
  status: row.status,
  "KiB before": +(row.before / 1024).toFixed(1),
  "KiB after": +(row.after / 1024).toFixed(1),
  saved: `${Math.round((1 - row.after / row.before) * 100)}%`,
  tris: row.trisAfter,
  "B/tri": +(row.after / row.trisAfter).toFixed(1),
}));

console.table(table);
const totalBefore = rows.reduce((sum, row) => sum + row.before, 0);
const totalAfter = rows.reduce((sum, row) => sum + row.after, 0);
console.log(
  `${rows.length} file(s): ${(totalBefore / 1024).toFixed(1)} KiB -> ${(totalAfter / 1024).toFixed(1)} KiB ` +
    `(${Math.round((1 - totalAfter / totalBefore) * 100)}% smaller, ${(totalAfter / rows.reduce((s, r) => s + r.trisAfter, 0)).toFixed(1)} B/tri)`
);

if (failed) process.exit(1);
console.log("hero compression: ok");
