import { ShaderMaterial, Vector3 } from "three";
import { NEON, RAMP } from "../world/manifest";
import { BARREL, BARREL_GLSL, toRaw } from "../world/toon";

/**
 * The figure's material: the city's mass shader, made to follow a skeleton.
 *
 * `massMaterial` in `world/toon.ts` cannot move to a skinned mesh. Its vertex
 * shader is a plain transform, and a figure is 23 joint matrices and a bind
 * matrix — give it the city material and every limb stands in its bind pose
 * forever. Rather than teach the tower shader to skin (the towers never will,
 * and that file belongs to the city), this is the same look rebuilt for a body,
 * with the three chunks that make skinning work in a ShaderMaterial:
 * `skinning_pars_vertex`, `skinnormal_vertex`, `skinning_vertex`.
 *
 * What it copies from the city material, deliberately, so the figure is *of this
 * site* and not an asset dropped into it:
 *
 *   - three flat steps of one RAMP triple and nothing between them. No gradient,
 *     no soft terminator, no lights. A face is light, base or shade.
 *   - a screen-space Ben-Day at a fixed 2.9 px period, on the shaded and base
 *     bands only, never on the lit one. `gl_FragCoord`, so the dot period holds
 *     whether he fills a third of the frame or a tenth of it.
 *   - the ink itself is not here. `Post` draws it, because `registerMass` puts
 *     this mesh into the normal/depth pass, which is the chain MEMS-17 proved
 *     follows a deformation and carries a crease.
 *   - a cyan rim where a face turns away, because a dark figure against a dark
 *     sky has no other silhouette: the register says an ink line on a dark mass
 *     is invisible, and a rim is what holds him.
 */

/**
 * The same rule the city's materials obey: a value written into the beauty
 * render target is linear, a value written to the canvas is sRGB. `Post` samples
 * that target and converts back, so a material that forgets this step is
 * gamma-corrected twice and comes out pale — the "washed figure" look, which
 * reads as a lighting problem and is an arithmetic one.
 */
const SRGB_GLSL = /* glsl */ `
  float srgbToLinear1(float c) {
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
  }
  vec3 srgbToLinear(vec3 c) {
    return vec3(srgbToLinear1(c.r), srgbToLinear1(c.g), srgbToLinear1(c.b));
  }
`;

const VERTEX = /* glsl */ `
  ${BARREL_GLSL}
  #include <common>
  #include <skinning_pars_vertex>

  uniform vec3 uLightWorld;

  varying vec3 vN;
  varying vec3 vL;
  varying vec3 vViewPos;

  void main() {
    // skinbase_vertex is the one that is easy to forget and impossible to see:
    // without it boneMatX does not exist, skinnormal_vertex has nothing to
    // multiply by, the program fails to link, and the figure draws as nothing —
    // the ink pass still draws his silhouette from the depth pass, so the frame
    // looks like a successful outline over an empty body.
    #include <skinbase_vertex>
    #include <beginnormal_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    gl_Position = barrelProject(gl_Position);

    vN = normalize(normalMatrix * objectNormal);
    vL = normalize((viewMatrix * vec4(uLightWorld, 0.0)).xyz);
    vViewPos = -mvPosition.xyz;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uShade;
  uniform vec3 uBase;
  uniform vec3 uLight;
  uniform vec3 uRim;
  uniform float uRimOn;
  uniform float uScreenOn;
  uniform vec3 uScreen;
  uniform float uToneBase;
  uniform float uToneShadow;
  uniform float uCellRef;
  uniform float uPxScale;
  uniform float uToLinear;

  varying vec3 vN;
  varying vec3 vL;
  varying vec3 vViewPos;

  ${SRGB_GLSL}

  void main() {
    vec3 n = normalize(vN);
    vec3 L = normalize(vL);
    float d = dot(n, L);

    // Three steps, hard edges, one curve: the terminator is a line, not a
    // falloff. Thresholds are tight because the figure is small in frame — a
    // band that only appears at a glancing angle is a band nobody sees.
    float band = d > 0.42 ? 2.0 : (d > -0.06 ? 1.0 : 0.0);
    vec3 col = band > 1.5 ? uLight : (band > 0.5 ? uBase : uShade);

    // Ben-Day on the two darker bands. Period fixed in 1440-reference pixels,
    // turned 45 degrees so it cannot align with a limb's own edge and read as a
    // stripe. The lit band stays clean, which is what keeps a face un-screened.
    if (uScreenOn > 0.5 && band < 1.5) {
      float tone = band > 0.5 ? uToneBase : uToneShadow;
      float cell = uCellRef * uPxScale;
      vec2 p = gl_FragCoord.xy / cell;
      vec2 q = vec2(p.x + p.y, p.y - p.x) * 0.70710678118;
      vec2 f = fract(q) - 0.5;
      float dist = length(f);
      float r = 0.62 * sqrt(max(0.0, 1.0 - tone));
      float aa = 0.3 / cell;
      float dotMask = 1.0 - smoothstep(r - aa, r + aa, dist);
      col = mix(col, uScreen, dotMask);
    }

    // Rim: only on faces turned away from the lens, and narrow. A wide rim on a
    // slim figure is a halo, and a halo is glow blooming over a face.
    if (uRimOn > 0.5) {
      vec3 v = normalize(vViewPos);
      float edge = 1.0 - abs(dot(n, v));
      col = mix(col, uRim, smoothstep(0.86, 0.995, edge) * 0.9);
    }

    if (uToLinear > 0.5) col = srgbToLinear(col);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const SHARED_VERTEX_UNIFORMS = () => ({
  uLightWorld: { value: new Vector3(-0.42, 0.47, 0.78).normalize() }
});

/** Fractions of the band that the Ben-Day reads as density, as the city uses. */
const TONE = { base: 0.96, shadow: 0.88 };

export type CharacterSlot = "L3" | "L4" | "LIT" | "RED" | "HOLO";

/**
 * A body slot. `L3` is the plum body, `L4` the indigo coat and hair; the two
 * emissive slots are flat and unlit, because everything bright on this site
 * emits rather than reflects.
 */
export function characterMass(family: "L3" | "L4", opts: { rim?: string | null } = {}) {
  const steps = RAMP[family];
  const material = new ShaderMaterial({
    uniforms: {
      ...SHARED_VERTEX_UNIFORMS(),
      uShade: { value: toRaw(steps.shade) },
      uBase: { value: toRaw(steps.base) },
      uLight: { value: toRaw(steps.light) },
      uScreen: { value: toRaw(steps.light) },
      uRim: { value: toRaw(opts.rim ?? NEON.cyan) },
      uRimOn: { value: opts.rim === null ? 0 : 1 },
      uScreenOn: { value: 1 },
      uToneBase: { value: TONE.base },
      uToneShadow: { value: TONE.shadow },
      uCellRef: { value: 2.9 },
      uPxScale: { value: 1 },
      uBarrel: BARREL,
      uToLinear: { value: 0 }
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    toneMapped: false,
    transparent: false,
    depthWrite: true
  });
  material.userData.registerMass = true;
  material.onBeforeRender = (renderer) => {
    const height = renderer?.domElement?.height || 900;
    material.uniforms.uPxScale.value = height / 900;
    material.uniforms.uToLinear.value = renderer.getRenderTarget() ? 1 : 0;
  };
  return material;
}

/**
 * An emitting slot: the wrist panel, the seam light, the projection. Flat, one
 * tone, no banding — an emitter has no shaded side, and a shadow on a light
 * source is the corny thing the register forbids.
 */
export function characterEmit(hex: string, opts: { scan?: boolean } = {}) {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: toRaw(hex) },
      uScan: { value: opts.scan ? 1 : 0 },
      uPxScale: { value: 1 },
      uBarrel: BARREL,
      uToLinear: { value: 0 }
    },
    vertexShader: /* glsl */ `
      ${BARREL_GLSL}
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        #include <skinbase_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        gl_Position = barrelProject(gl_Position);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uScan;
      uniform float uPxScale;
      uniform float uToLinear;
      ${SRGB_GLSL}
      void main() {
        vec3 col = uColor;
        // A three-pixel horizontal scan on the projection only: a line, not a
        // gradient, and at the same reference period as the halftone.
        if (uScan > 0.5) {
          float line = step(0.5, fract(gl_FragCoord.y / (3.0 * uPxScale)));
            col *= 0.86 + 0.14 * line;
        }
        if (uToLinear > 0.5) col = srgbToLinear(col);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    toneMapped: false,
    transparent: false,
    depthWrite: true
  });
}
