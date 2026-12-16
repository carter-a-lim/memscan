/**
 * A mass that skins, when the program it is handed does not.
 *
 * `mass()`'s vertex program is the city's: it has no skinning chunks, so a
 * SkinnedMesh drawn with it stays in its bind pose while the ink prepass — which
 * renders the same mesh through `MeshNormalMaterial` under `scene.overrideMaterial`
 * and gets `USE_SKINNING` from the object — bends. The outline would follow the
 * pose and the body would not, which is the one thing the gate is here to catch.
 *
 * A compatibility wrapper over `kit.mass`, and only that: it patches a program
 * when the program does not already skin, and hands it back untouched when it
 * does. The proper fix is three lines in `toon.ts`, another owner's file; the
 * day `MASS_VERTEX` carries these chunks itself, a blind splice here would
 * include `getBoneMatrix` a second time and the program would stop linking.
 * `patchMassVertex` is the whole of the splice, and it is idempotent on purpose.
 *
 * `transformed` is a `vec3` because that is three's contract: `skinning_vertex`
 * ends with `transformed = ( bindMatrixInverse * skinned ).xyz`, which a `vec4`
 * cannot hold.
 */

import type { ShaderMaterial } from "three";
import { mass, type Step } from "../kit";
import type { MassOptions } from "../../toon";

/** The attribute declarations and helpers the skinning chunks expect. */
const PARS = /* glsl */ `#include <skinning_pars_vertex>`;

/** A program whose vertex stage already skins, whichever way it got there. */
const SKINS = /skinning_pars_vertex|skinning_vertex|skinbase_vertex|getBoneMatrix/;

/**
 * Splice three's skinning chunks into a mass vertex stage, once.
 *
 * Returns the source unchanged when it already skins — that is what keeps this
 * a no-op beside a `MASS_VERTEX` that has learned to skin itself — and also
 * when the program no longer has the shape the substitutions below expect.
 */
export function patchMassVertex(source: string): string {
  if (SKINS.test(source)) return source;
  if (!source.includes("void main() {") || !source.includes("vec4(position, 1.0)")) return source;
  return `${PARS}\n${source}`
    .replace(
      "void main() {",
      [
        "void main() {",
        "  vec3 objectNormal = vec3( normal );",
        "  vec3 transformed = vec3( position );",
        "  #include <skinbase_vertex>",
        "  #include <skinning_vertex>",
        "  #include <skinnormal_vertex>"
      ].join("\n")
    )
    .replaceAll("position.y", "transformed.y")
    .replaceAll("vec4(position, 1.0)", "vec4(transformed, 1.0)")
    .replaceAll("normalMatrix * normal", "normalMatrix * objectNormal")
    .replaceAll("mat3(modelMatrix) * normal", "mat3(modelMatrix) * objectNormal");
}

export function skinnedMass(step: Step = "L4", opts: MassOptions = {}) {
  const material = mass(step, { ao: false, ...opts }) as ShaderMaterial;
  const patched = patchMassVertex(material.vertexShader);
  if (patched !== material.vertexShader) material.vertexShader = patched;
  else if (!SKINS.test(material.vertexShader)) {
    console.warn("[figure] mass vertex program changed shape; skinning patch did not apply");
  }
  return material;
}
