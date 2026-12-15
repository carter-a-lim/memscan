import {
  BackSide,
  Color,
  DataTexture,
  FloatType,
  MeshToonMaterial,
  NearestFilter,
  RGBAFormat,
  ShaderMaterial,
  Vector3
} from "three";
import { NEON, VALUES } from "./manifest";

const c = (hex: string) => new Color(hex);

/**
 * The banded material: no lights, no textures, three flat values selected by a
 * quantised N.L and one hard rim on the side the light is. Every pixel it emits
 * is one of the eight palette values or one of the four neon lines, which is
 * what keeps a frame inside the spec's value-count gate.
 *
 * L is the spec's light in view space: 20 deg right of centre, 35 deg up.
 */
export function bandedMaterial(bands: [string, string, string], rim: string | null): ShaderMaterial {
  const [dark, mid, light] = bands.map(c);
  return new ShaderMaterial({
    uniforms: {
      uDark: { value: new Vector3(dark.r, dark.g, dark.b) },
      uMid: { value: new Vector3(mid.r, mid.g, mid.b) },
      uLight: { value: new Vector3(light.r, light.g, light.b) },
      uRim: { value: rim ? new Vector3(c(rim).r, c(rim).g, c(rim).b) : new Vector3() },
      uRimOn: { value: rim ? 1 : 0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      void main() {
        vN = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uDark, uMid, uLight, uRim;
      uniform float uRimOn;
      varying vec3 vN;
      void main() {
        vec3 n = normalize(vN);
        vec3 L = normalize(vec3(0.30, 0.55, 0.78));
        float d = dot(n, L);
        vec3 col = d > 0.46 ? uLight : (d > 0.04 ? uMid : uDark);
        // One rim, on the light side, where the surface turns away from the
        // lens. 1-2 px, never two rims.
        float edge = 1.0 - abs(n.z);
        float side = smoothstep(-0.02, 0.28, n.x);
        col = mix(col, uRim, smoothstep(0.60, 0.86, edge) * side * uRimOn);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    toneMapped: false,
    transparent: true,
    depthWrite: true
  });
}

/**
 * The alternative: MeshToonMaterial with a three-texel gradient map holding the
 * same palette values in linear space. One directional light, no ambient — a
 * backlit painting means the near faces are silhouettes anyway.
 */
export function toonMaterial(bands: [string, string, string]): MeshToonMaterial {
  const texels = new Float32Array(3 * 4);
  bands.forEach((hex, i) => {
    const col = c(hex);
    texels[i * 4 + 0] = col.r;
    texels[i * 4 + 1] = col.g;
    texels[i * 4 + 2] = col.b;
    texels[i * 4 + 3] = 1;
  });
  const gradient = new DataTexture(texels, 3, 1, RGBAFormat, FloatType);
  gradient.minFilter = NearestFilter;
  gradient.magFilter = NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return new MeshToonMaterial({
    color: 0xffffff,
    gradientMap: gradient,
    toneMapped: false,
    transparent: true,
    depthWrite: true
  });
}

/**
 * The inverted hull. Expanded along the screen radial from the object's own
 * centre rather than along the vertex normal: a box's hard normals split the
 * hull at every corner, and a 2 px outline that breaks at corners is worse than
 * no outline at all. Radially dilated back faces give one clean silhouette.
 */
export function hullMaterial(thickness: { value: number }): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uThickness: thickness },
    vertexShader: /* glsl */ `
      uniform float uThickness;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec2 origin = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xy;
        vec2 d = mv.xy - origin;
        float l = length(d);
        mv.xy += (l > 1e-4 ? d / l : vec2(1.0, 0.0)) * uThickness;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      void main() { gl_FragColor = vec4(0.0196, 0.0078, 0.0392, 1.0); }
    `,
    side: BackSide,
    toneMapped: false,
    depthWrite: true
  });
}

/** Palette shorthand for the hero set: dark face, lit face, fill. */
export const HERO_BANDS = {
  window: [VALUES.K0, VALUES.K1, VALUES.L3] as [string, string, string],
  frame: [VALUES.K0, VALUES.K0, VALUES.K1] as [string, string, string],
  sill: [VALUES.K0, VALUES.K1, VALUES.L3] as [string, string, string],
  door: [VALUES.K0, VALUES.K0, VALUES.K1] as [string, string, string],
  sign: [VALUES.K0, VALUES.K0, VALUES.K0] as [string, string, string]
};

export const RIM = {
  window: NEON.sodium,
  frame: NEON.cyan,
  sill: NEON.sodium,
  door: NEON.cyan,
  sign: null
};
