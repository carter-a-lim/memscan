/**
 * Compress the character GLB: drop the channels that carry nothing, reduce the
 * keyframes, weld, dedupe, Meshopt.
 *
 *   node scripts/blender/compress-character.mjs [-- --level high]
 *
 * A hero is static geometry and the hero chain is enough for it. A character
 * carries 23 joints x 6 clips x (translation, rotation, scale) on every frame,
 * and three of those things are pure cost:
 *
 *   scale          every bone is scale 1 for every frame of every clip. Dropping
 *                  the channels removes a third of the animation outright.
 *   redundant keys resample() removes every key a straight line already covers,
 *                  which is most of the static bones in most clips.
 *   plain bytes    meshopt() quantises and compresses the buffers, animation
 *                  included.
 *
 * Idempotent: a file already carrying EXT_meshopt_compression is left alone.
 */

import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const root = process.cwd();
const argv = process.argv.slice(2);
const level = argv.includes("--medium") ? "medium" : "high";
const absolute = path.join(root, "public", "models", "character-carter.glb");

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
  "meshopt.decoder": MeshoptDecoder
});

const before = statSync(absolute).size;
const doc = await io.read(absolute);
if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === "EXT_meshopt_compression")) {
  console.log(`character-carter.glb already compressed at ${(before / 1024).toFixed(1)} KiB`);
  process.exit(0);
}

let daggerDropped = 0;
const triangles = (d) =>
  d.getRoot().listMeshes().reduce(
    (sum, mesh) =>
      sum +
      mesh.listPrimitives().reduce((sub, prim) => {
        const indices = prim.getIndices();
        return sub + (indices ? indices.getCount() : prim.getAttribute("POSITION").getCount()) / 3;
      }, 0),
    0
  );

const trisBefore = triangles(doc);
const channelsBefore = doc.getRoot().listAnimations().reduce((s, a) => s + a.listChannels().length, 0);

for (const anim of doc.getRoot().listAnimations()) {
  for (const channel of anim.listChannels()) {
    if (channel.getTargetPath() === "scale") {
      anim.removeChannel(channel);
      daggerDropped += 1;
    }
  }
}

await doc.transform(
  resample({ tolerance: 1e-4 }),
  weld(),
  dedup(),
  prune(),
  meshopt({ encoder: MeshoptEncoder, level })
);

const bytes = await io.writeBinary(doc);
const trisAfter = triangles(doc);
const channelsAfter = doc.getRoot().listAnimations().reduce((s, a) => s + a.listChannels().length, 0);

if (trisAfter !== trisBefore) {
  console.error(`✗ triangle count changed (${trisBefore} -> ${trisAfter})`);
  process.exit(1);
}
if (bytes.length >= before) {
  console.error(`✗ compression made the file larger (${before} -> ${bytes.length})`);
  process.exit(1);
}

writeFileSync(absolute, bytes);

let clipLine = "";
try {
  clipLine = doc
    .getRoot()
    .listAnimations()
    .map((anim) => {
      let seconds = 0;
      let keys = 0;
      for (const sampler of anim.listSamplers()) {
        const input = sampler.getInput();
        if (!input) continue;
        keys += input.getCount();
        const max = input.getMax();
        if (Array.isArray(max) && typeof max[0] === "number") seconds = Math.max(seconds, max[0]);
      }
      return `${anim.getName()} ${seconds.toFixed(2)}s/${keys}k`;
    })
    .join(" · ");
} catch (error) {
  clipLine = `(clip report skipped: ${error.message})`;
}

console.log(
  `character-carter.glb ${(before / 1024).toFixed(1)} -> ${(bytes.length / 1024).toFixed(1)} KiB ` +
    `(${Math.round((1 - bytes.length / before) * 100)}% smaller, ${(bytes.length / trisAfter).toFixed(1)} B/tri)`
);
console.log(`  channels ${channelsBefore} -> ${channelsAfter} (${daggerDropped} scale dropped)`);
console.log(`  clips ${clipLine}`);
