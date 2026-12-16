/**
 * A mass that skins.
 *
 * `mass()`'s vertex program is the city's: it has no skinning chunks, so a
 * SkinnedMesh drawn with it stays in its bind pose while the ink prepass — which
 * renders the same mesh through `MeshNormalMaterial` under `scene.overrideMaterial`
 * and gets `USE_SKINNING` from the object — bends. The outline would follow the
 * pose and the body would not, which is the one thing the gate is here to catch.
 *
 * So the vertex program gets the chunks it is missing and nothing else: same
 * fragment shader, same ladder bands, same `registerMass`, same ink. The proper
 * fix is three lines in `toon.ts`, which is another owner's file; this keeps the
 * figure correct until it lands.
 */

import type { ShaderMaterial } from "three";
import { mass, type Step } from "../kit";
import type { MassOptions } from "../../toon";

/** The attribute declarations and helpers the skinning chunks expect. */
const PARS = /* glsl */ `
#include <skinning_pars_vertex>
`;

export function skinnedMass(step: Step = "L4", opts: MassOptions = {}) {
  const material = mass(step, { ao: false, ...opts }) as ShaderMaterial;
  const source = material.vertexShader;
  if (!source.includes("vec4(position, 1.0)")) {
    console.warn("[figure] mass vertex program changed shape; skinning patch did not apply");
    return material;
  }
  material.vertexShader = `${PARS}\n${source}`
    .replace(
      "void main() {",
      [
        "void main() {",
        "  vec3 objectNormal = vec3( normal );",
        "  vec4 transformed = vec4( position, 1.0 );",
        "  #include <skinbase_vertex>",
        "  #include <skinning_vertex>",
        "  #include <skinnormal_vertex>"
      ].join("\n")
    )
    .replaceAll("normalMatrix * normal", "normalMatrix * objectNormal")
    .replaceAll("mat3(modelMatrix) * normal", "mat3(modelMatrix) * objectNormal")
    .replaceAll("position.y", "transformed.y")
    .replaceAll("vec4(position, 1.0)", "transformed");
  return material;
}
