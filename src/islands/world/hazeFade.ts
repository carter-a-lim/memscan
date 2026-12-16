import type { Material } from "three";
import { Color } from "three";
import { SKY } from "./manifest";

/**
 * A point of light dissolves into the haze with distance.
 *
 * The marker lights along the crowns and masts are deliberately unfogged: at
 * the plaza they are the one thing in the frame that is still visible through
 * the night, and that is what makes the place findable. From two kilometres up
 * the same choice is what turns the sprawl into confetti, a hundred thousand
 * sub-pixel dots at full brightness over near-black ground, so the city reads as
 * noise rather than as mass.
 *
 * Fog cannot do this, because the material is unfogged on purpose, so the fade
 * is measured per fragment in view space and the colour stepped into the haze
 * instead of the light simply switched off. A distant light then reads as a
 * point of glow in the violet field: the sprawl becomes a field of light and
 * the plaza's bloom still carries the frame.
 */
export function hazeFade<T extends Material>(material: T, amount = 1, near = 600, far = 2400): T {
  const haze = new Color(SKY.fog);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHaze = { value: haze };
    shader.uniforms.uHazeAmt = { value: amount };
    shader.uniforms.uHazeNear = { value: near };
    shader.uniforms.uHazeFar = { value: far };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vHazeDepth;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvHazeDepth = -mvPosition.z;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec3 uHaze;\nuniform float uHazeAmt;\nuniform float uHazeNear;\nuniform float uHazeFar;\nvarying float vHazeDepth;"
      )
      .replace(
        "#include <dithering_fragment>",
        "#include <dithering_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, uHazeAmt * smoothstep(uHazeNear, uHazeFar, vHazeDepth));"
      );
  };
  material.customProgramCacheKey = () => `hazeFade:${amount}:${near}:${far}`;
  return material;
}
