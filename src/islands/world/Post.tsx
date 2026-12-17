import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshNormalMaterial,
  NearestFilter,
  Object3D,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget
} from "three";
import { NEON, RAMP } from "./manifest";
import { world } from "./state";
import { LIGHT_WORLD, isMassMaterial } from "./toon";

const INK = (() => {
  const hex = RAMP.INK.base;
  return new Vector3(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255
  );
})();

const SRGB = (hex: string) => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255
];

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D tBeauty;
  uniform sampler2D tNormal;
  uniform sampler2D tDepth;
  uniform vec2 uRes;
  uniform mat4 uInvProj;
  uniform vec3 uLightView;
  uniform float uDNear;
  uniform float uDFar;
  uniform vec3 uInk;
  uniform float uInkBase;
  uniform float uChromaPx;
  uniform float uGrain;
  uniform vec3 uRim;
  uniform float uMatte;
  uniform float uGrey;
  uniform float uBloom;
  uniform float uHaze;
  varying vec2 vUv;

  float linearToSrgb1(float c) {
    c = clamp(c, 0.0, 1.0);
    return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1.0 / 2.4) - 0.055;
  }
  vec3 linearToSrgb(vec3 c) {
    return vec3(linearToSrgb1(c.r), linearToSrgb1(c.g), linearToSrgb1(c.b));
  }
  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }
  float rawDepth(ivec2 p) {
    return texelFetch(tDepth, p, 0).x;
  }
  float linDepth(ivec2 p) {
    float z = rawDepth(p);
    if (z >= 0.99995) return -1.0;
    vec2 uv = (vec2(p) + 0.5) / uRes;
    vec4 view = uInvProj * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    return -view.z / view.w;
  }
  vec3 normalAt(ivec2 p) {
    if (rawDepth(p) >= 0.99995) return vec3(0.0, 0.0, 1.0);
    vec3 n = texelFetch(tNormal, p, 0).rgb * 2.0 - 1.0;
    float l = length(n);
    return l > 1e-4 ? n / l : vec3(0.0, 0.0, 1.0);
  }
  float bandOf(vec3 n) {
    float d = dot(n, normalize(uLightView));
    return d >= 0.42 ? 2.0 : (d >= 0.04 ? 1.0 : 0.0);
  }

  // Screen-space edge width: the neighbour radius is in 1440-reference pixels
  // converted to buffer pixels, and the depth jump is normalised by the edge's
  // own fwidth() gradient. This keeps the stroke 1.5-2.5 px at 1440 under a
  // perspective lens at any distance or pitch.
  float depthEdge(ivec2 p, int rp, float dc, float grad) {
    ivec2 maxP = ivec2(uRes) - 1;
    vec3 nc = normalAt(p);
    float e = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = i == 0 ? ivec2(rp, 0) : (i == 1 ? ivec2(-rp, 0) : (i == 2 ? ivec2(0, rp) : ivec2(0, -rp)));
      ivec2 np = clamp(p + o, ivec2(0), maxP);
      float dn = linDepth(np);
      if (dn < 0.0) {
        e = 1.0;
      } else {
        float jump = abs(dc - dn);
        // Two coplanar masses with the same facing are a geometry seam, not a
        // drawn break. Suppress its hairline; real silhouettes still cross a
        // depth jump or a normal turn.
        float same = dot(nc, normalAt(np));
        if (same > 0.995 && jump < max(dc * 0.02, grad * float(rp) * 2.5)) continue;
        float norm = jump / max(grad * float(rp) * 2.5, 1e-5);
        float rel = jump / max(dc, 1e-4) / 0.06;
        e = max(e, smoothstep(0.5, 1.0, max(norm, rel)));
      }
    }
    return e;
  }

  float normalEdge(ivec2 p, int rp) {
    ivec2 maxP = ivec2(uRes) - 1;
    if (rawDepth(p) >= 0.99995) return 0.0;
    vec3 nc = normalAt(p);
    float bc = bandOf(nc);
    float e = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = i == 0 ? ivec2(rp, 0) : (i == 1 ? ivec2(-rp, 0) : (i == 2 ? ivec2(0, rp) : ivec2(0, -rp)));
      ivec2 np = clamp(p + o, ivec2(0), maxP);
      if (rawDepth(np) >= 0.99995) continue;
      vec3 nn = normalAt(np);
      float nd = 1.0 - dot(nc, nn);
      float turn = smoothstep(0.35, 0.6, nd);
      float bd = abs(bc - bandOf(nn));
      float major = max(turn, bd > 0.5 ? 0.85 : 0.0);
      e = max(e, major);
    }
    return e;
  }

  void main() {
    ivec2 ip = clamp(ivec2(floor(gl_FragCoord.xy)), ivec2(0), ivec2(uRes) - 1);
    vec4 beauty = texelFetch(tBeauty, ip, 0);
    vec3 col = linearToSrgb(beauty.rgb);
    float alpha = beauty.a;

    // The bright pass: only a neighbour already above the highlight band can
    // spill, so the core throws light and a lit parapet does not.
    if (uBloom > 0.001) {
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853981;
        for (int r = 0; r < 2; r++) {
          vec2 off = vec2(cos(a), sin(a)) * (r == 0 ? 3.0 : 8.0) * (uRes.y / 900.0);
          ivec2 q = clamp(ip + ivec2(off), ivec2(0), ivec2(uRes) - 1);
          vec3 c = linearToSrgb(texelFetch(tBeauty, q, 0).rgb);
          float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
          acc += c * smoothstep(0.62, 0.95, y);
        }
      }
      col += acc / 16.0 * uBloom;
    }

    float raw = rawDepth(ip);
    bool geo = raw < 0.99995;
    float dc = linDepth(ip);
    // Unconditional derivative before any branch, so fwidth is well-defined.
    float grad = max(fwidth(dc), max(dc, 0.0) * 0.0006);

    if (geo) {
      float refBuf = uRes.y / 900.0;

      // Neon rim. A black outline on a black mass is nothing, so a silhouette
      // against the night is held by a line of the city's own glow: every mass
      // edge with sky, or the haze the far city dissolves into, above it gets a
      // two-pixel rim. It is a line, never a wash.
      int rimReach = max(1, int(floor(2.0 * refBuf + 0.5)));
      float skyAbove = 0.0;
      for (int k = 1; k <= 3; k++) {
        ivec2 q = ip + ivec2(0, k);
        float dq = rawDepth(q) >= 0.99995 ? uHaze + 1.0 : linDepth(q);
        if (dq > uHaze && k <= rimReach) skyAbove = 1.0;
      }

      float maxPx = uRes.x - 1.0;
      float t = clamp((dc - uDNear) / max(uDFar - uDNear, 1e-4), 0.0, 1.0);
      // Explicit near > mid > far weight multiplier: 2.5 -> 2.0 -> 1.5 px.
      float weight = t < 0.5 ? mix(1.35, 1.15, t * 2.0) : mix(1.15, 1.0, (t - 0.5) * 2.0);
      // A low-frequency wobble keeps the stroke from reading as a ruled
      // vector outline; the depth/normal edge still sets where the line sits.
      float wobble =
        sin(gl_FragCoord.x * 0.11 + gl_FragCoord.y * 0.047 + dc * 0.013) * 0.45 +
        sin(gl_FragCoord.x * 0.031 - gl_FragCoord.y * 0.083) * 0.25;
      float inkPx = max(1.4, uInkBase * weight + wobble);
      int rInk = max(1, int(floor(inkPx * refBuf + 0.5)));
      int rNorm = max(1, int(floor(inkPx * 0.5 * refBuf + 0.5)));
      int rInkReach = max(1, int(floor((inkPx + uChromaPx) * refBuf + 0.5)));
      int rNormReach = max(1, int(floor((inkPx * 0.5 + uChromaPx) * refBuf + 0.5)));
      float ink = max(depthEdge(ip, rInk, dc, grad), normalEdge(ip, rNorm));
      float reach = max(ink, max(depthEdge(ip, rInkReach, dc, grad), normalEdge(ip, rNormReach)));

      // Chroma split: 2 px R/B shift on strong edge shoulders only; zero on
      // flats and zero on the sky (geo is false there).
      if (reach > 0.001) {
        int shift = max(1, int(floor(uChromaPx * refBuf + 0.5)));
        ivec2 lp = ivec2(int(clamp(float(ip.x - shift), 0.0, maxPx)), ip.y);
        ivec2 rp = ivec2(int(clamp(float(ip.x + shift), 0.0, maxPx)), ip.y);
        float rr = linearToSrgb1(texelFetch(tBeauty, lp, 0).r);
        float bb = linearToSrgb1(texelFetch(tBeauty, rp, 0).b);
        col = mix(col, vec3(rr, col.g, bb), reach);
      }
      // The rim sits under the ink so an edge still reads as a drawn line.
      col = mix(col, uRim, skyAbove);
      col = mix(col, uInk, ink);
    }

    // A geometry matte for the gates: white where nothing was drawn, black where
    // a surface is. It is how a gate tells a mass from a column of air.
    if (uMatte > 0.5) {
      float d = rawDepth(ivec2(gl_FragCoord.xy));
      gl_FragColor = vec4(vec3(d >= 0.99995 ? 1.0 : 0.0), 1.0);
      return;
    }

    // Grain: +-3 levels, but held back where the frame is nearly black. A
    // uniform 3 levels on a value of 4 is 1.7 L* of spread, which is more than a
    // value step and reads as a gradient that is not there. Grain belongs on
    // exposure, so it scales with what it sits on.
    float grainOn = smoothstep(0.0, 0.05, dot(col, vec3(0.2126, 0.7152, 0.0722)));
    float g = (hash21(floor(gl_FragCoord.xy)) - 0.5) * 2.0 * uGrain * grainOn;
    col = clamp(col + vec3(g), 0.0, 1.0);

    // Six greys, on rungs that keep the dark end separable: the film's own
    // ladder is five bands inside a decade and a half of light, and a plan
    // view has to hold a roof against a street at the bottom of it.
    if (uGrey > 0.5) {
      float y = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float r = y < 0.045 ? 0.0 : y < 0.10 ? 0.05 : y < 0.18 ? 0.11 : y < 0.32 ? 0.2 : y < 0.55 ? 0.36 : y < 0.8 ? 0.6 : 0.86;
      col = vec3(r);
    }
    gl_FragColor = vec4(col, alpha);
  }
`;

function isMeshMass(mesh: Mesh): boolean {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return mats.some((m) => isMassMaterial(m));
}

function under(obj: Object3D, root: Object3D | null): boolean {
  if (!root) return false;
  let p: Object3D | null = obj;
  while (p) {
    if (p === root) return true;
    p = p.parent;
  }
  return false;
}

/**
 * Depth-edge ink outline, chroma split and grain — one post pass for the world.
 * Mass meshes alone are rendered into the normal/depth target, so ink lands on
 * mass silhouettes and major interior breaks, never on sky, windows, signage or
 * props, and never as a uniform sticker outline. All widths are in 1440-
 * reference pixels (fwidth-normalised edges), so perspective and distance
 * cannot distort them.
 */
export function Post({ dpr = 1 }: { dpr?: number }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

  const built = useMemo(() => {
    const w = Math.max(1, Math.round(size.width * dpr));
    const h = Math.max(1, Math.round(size.height * dpr));

    const rtND = new WebGLRenderTarget(w, h, {
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      format: RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false
    });
    rtND.depthTexture = new DepthTexture(w, h);
    rtND.depthTexture.minFilter = NearestFilter;
    rtND.depthTexture.magFilter = NearestFilter;

    const rtBeauty = new WebGLRenderTarget(w, h, {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      format: RGBAFormat,
      type: HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false
    });

    const normal = new MeshNormalMaterial();
    normal.toneMapped = false;

    const material = new ShaderMaterial({
      uniforms: {
        tBeauty: { value: rtBeauty.texture },
        tNormal: { value: rtND.texture },
        tDepth: { value: rtND.depthTexture },
        uRes: { value: new Vector2(w, h) },
        uInvProj: { value: new Matrix4() },
        uLightView: { value: new Vector3() },
        uDNear: { value: 1 },
        uDFar: { value: 100 },
        uHaze: { value: 1400 },
        uInk: { value: INK.clone() },
        uInkBase: { value: new URLSearchParams(location.search).get("ink") === "0" ? 0 : 2.0 },
        uChromaPx: { value: new URLSearchParams(location.search).get("ink") === "0" ? 0 : 2.0 },
        uGrain: { value: new URLSearchParams(location.search).get("ink") === "0" ? 0 : 3 / 255 },
        uRim: { value: new Vector3(...SRGB(NEON.cyan)) },
        uMatte: { value: new URLSearchParams(location.search).has("matte") ? 1 : 0 },
        /**
         * The greybox tier: six greys, no chroma split. A plan read is a value
         * read, and a colour frame can hide a layout that does not work - the
         * blocks separate from the streets here or they do not separate at all.
         */
        uGrey: { value: new URLSearchParams(location.search).get("tier") === "grey" ? 1 : 0 },
        /**
         * A tight bright-pass on the emissives: the plaza's core is a light
         * source and a map with a flat disc where the core should be reads as a
         * diagram. Eight taps in two rings and a hard threshold, so it adds to a
         * bright thing and never lifts a face.
         */
        uBloom: { value: new URLSearchParams(location.search).get("tier") === "grey" ? 0 : 0.9 }
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: false,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });

    const quad = new Mesh(new PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const quadScene = new Scene();
    quadScene.add(quad);
    const quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

    return { rtND, rtBeauty, normal, material, quad, quadScene, quadCam, w, h };
  }, [size.width, size.height, dpr]);

  useEffect(
    () => () => {
      built.rtND.dispose();
      built.rtBeauty.dispose();
      built.normal.dispose();
      built.material.dispose();
      built.quad.geometry.dispose();
    },
    [built]
  );

  useFrame(() => {
    const meshes: Mesh[] = [];
    scene.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh);
    });
    const masses = meshes.filter(isMeshMass);
    const anyMass = masses.length > 0;

    // Distance range drives the explicit near>mid>far ink weight falloff,
    // not the projection's own scaling.
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const v = new Vector3();
    let dMin = Infinity;
    let dMax = -Infinity;
    if (anyMass) {
      for (const mesh of masses) {
        if (!mesh.visible) continue;
        v.setFromMatrixPosition(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        const d = -v.z;
        if (d > 0) {
          dMin = Math.min(dMin, d);
          dMax = Math.max(dMax, d);
        }
      }
    }
    if (!Number.isFinite(dMin)) {
      dMin = camera.near;
      dMax = camera.far;
    }
    if (dMax - dMin < 1e-3) dMax = dMin + 1e-3;

    const u = built.material.uniforms;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uLightView.value.copy(LIGHT_WORLD).transformDirection(camera.matrixWorldInverse);
    u.uDNear.value = dMin;
    u.uDFar.value = dMax;
    const fog = scene.fog as { far?: number } | null;
    u.uHaze.value = typeof fog?.far === "number" ? fog.far * 0.88 : 1e9;

    // Normal/depth pass: masses only — plates, sky, heroes, windows, sign,
    // rain and props are hidden for this pass.
    const hidden: Mesh[] = [];
    for (const mesh of meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      let keep: boolean;
      if (anyMass) {
        keep = mats.some((m) => isMassMaterial(m));
      } else {
        keep =
          !under(mesh, world.layerRoot) &&
          !under(mesh, world.heroRoot) &&
          mats.every((m) => m && !m.transparent && !(m as { map?: unknown }).map);
      }
      if (!keep && mesh.visible) {
        mesh.visible = false;
        hidden.push(mesh);
      }
    }
    const layerVisible = world.layerRoot?.visible ?? true;
    if (world.layerRoot) world.layerRoot.visible = false;

    scene.overrideMaterial = built.normal;
    gl.setRenderTarget(built.rtND);
    gl.clear();
    gl.render(scene, camera);
    scene.overrideMaterial = null;
    if (world.layerRoot) world.layerRoot.visible = layerVisible;
    for (const mesh of hidden) mesh.visible = true;

    // Beauty into a half-float linear target; the composite encodes sRGB once,
    // after posterise-equivalent flat values, so ladder hexes stay exact.
    gl.setRenderTarget(built.rtBeauty);
    gl.clear();
    gl.render(scene, camera);

    gl.setRenderTarget(null);
    gl.clear();
    gl.autoClear = false;
    gl.render(built.quadScene, built.quadCam);
    gl.autoClear = true;
  }, 1);

  return null;
}

export const PostPass = Post;
export const PostEdge = Post;
export default Post;
