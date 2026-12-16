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

export interface FogMix {
  /** Distance at which the dissolve starts. */
  near: number;
  /** Distance at which the surface is the haze and nothing else. */
  far: number;
  /** 1 is fully dissolved at `far`; a lit edge keeps something of itself. */
  amount?: number;
  /** How much a tall fragment holds the haze off: its top is in thinner air. */
  lift?: number;
  /** The height, in units, at which that lift is complete. */
  rise?: number;
  /**
   * How much of the haze's own value a surface takes. A mass at the horizon is
   * the haze *minus* a step: at a high altitude the air above a city is lit by
   * it and is the brightest rung in the frame, so a far roof that lands exactly
   * on the air is brighter than the sky above it and the city reads as foam.
   */
  tone?: number;
}

interface FogUniforms {
  uHazeRung: { value: Color };
  uHazeStart: { value: number };
  uHazeEnd: { value: number };
  uHazeAmount: { value: number };
  uHazeLift: { value: number };
  uHazeRise: { value: number };
  uHazeTone: { value: number };
}

/**
 * A far field dissolves into the haze the sky is holding *at this altitude*.
 *
 * The value a city takes at two kilometres is not a colour that can be baked:
 * at orbit the air above the district is full of its own light and is the
 * brightest rung in the frame, and at four hundred metres the same air is dark
 * smog. Baking either one makes the far field a cut-out on a different sky, so
 * the rung is a uniform the frame writes and the shader mixes toward it by
 * distance, which leaves the field's last blocks exactly on the tone behind
 * them and the horizon dissolving instead of ending.
 *
 * Height is the second axis because a base is buried in the air and a roof is
 * not: the tallest towers keep a fraction of their own value at any distance,
 * which is what gives the far field a silhouette instead of a hedge.
 */
export function fogMix<T extends Material>(material: T, mix: FogMix): T {
  const { near, far, amount = 1, lift = 0.3, rise = 160, tone = 1 } = mix;
  material.onBeforeCompile = (shader) => {
    const uniforms: FogUniforms = {
      uHazeRung: { value: new Color(SKY.fog) },
      uHazeStart: { value: near },
      uHazeEnd: { value: far },
      uHazeAmount: { value: amount },
      uHazeLift: { value: lift },
      uHazeRise: { value: rise },
      uHazeTone: { value: tone }
    };
    Object.assign(shader.uniforms, uniforms);
    material.userData.haze = uniforms;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vHazeDepth;\nvarying float vHazeRise;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vHazeDepth = length(mvPosition.xyz);
#ifdef USE_INSTANCING
vHazeRise = max(0.0, (instanceMatrix * vec4(transformed, 1.0)).y);
#else
vHazeRise = max(0.0, transformed.y);
#endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec3 uHazeRung;
uniform float uHazeStart;
uniform float uHazeEnd;
uniform float uHazeAmount;
uniform float uHazeLift;
uniform float uHazeRise;
uniform float uHazeTone;
varying float vHazeDepth;
varying float vHazeRise;`
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
float hazeMix = smoothstep(uHazeStart, uHazeEnd, vHazeDepth);
hazeMix *= 1.0 - uHazeLift * clamp(vHazeRise / uHazeRise, 0.0, 1.0);
gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeRung * uHazeTone, hazeMix * uHazeAmount);`
      );
  };
  material.customProgramCacheKey = () => `fogMix:${near}:${far}:${amount}:${lift}:${rise}:${tone}`;
  return material;
}

/**
 * Point the far field at the tone the sky is holding this frame, over the range
 * the frame's own air is readable. Both are the scene fog's: the ground under
 * the far field dissolves on those numbers, so matching them is what keeps the
 * far edge from meeting a horizon it does not belong to.
 */
export function driveFogMix(materials: Material[], fog: { color: Color; near: number; far: number }): void {
  for (const material of materials) {
    const u = material.userData.haze as FogUniforms | undefined;
    if (!u) continue;
    u.uHazeRung.value.copy(fog.color);
    u.uHazeStart.value = fog.near;
    u.uHazeEnd.value = fog.far;
  }
}
