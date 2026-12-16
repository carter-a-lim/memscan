/**
 * The skinned-ink gate, on the real pass.
 *
 * One question, never judged anywhere: does `Post`'s screen-space ink draw the
 * deformed silhouette of a skinned body, or the bind pose? The greybox has no
 * ink pass, so the answer has to come from the real one.
 *
 * The route renders the real character (`public/models/character-carter.glb`,
 * the model the greybox mounts, one skinned mesh and five material slots),
 * held on the `run` clip at a local time with a bent knee and elbow, on the
 * fall's own camera from his body, over three masses on the ladder, through
 * `<Post dpr={1} />` exactly as `Stage` mounts it. Then it measures the frame
 * from inside the page:
 *
 *   silhouette   his own depth mask, rendered from the same camera into a
 *                target and read back — the mass slots alone (what the ink
 *                prepass sees) and the whole figure (what the eye sees)
 *   ink          pixels within 6/255 of RAMP.INK in all three channels, minus
 *                the ink the same frame draws with him hidden
 *   stroke       the ink run either side of the silhouette, corrected for the
 *                edge's own lean
 *   continuity   the share of his boundary with ink within 2 px of it
 *   halftone     the Ben-Day lattice on his shaded band, and its absence on
 *                the lit one
 *
 * `?mat=plain` gives the body the mass material the tree hands out today
 * (`kit.mass`, no skinning chunks): the beauty pass then draws the bind pose
 * while the prepass, which three skins from the object, draws the deformed one.
 * That pair is the failure the gate exists to catch, and it is measured too.
 *
 * `?pose=stand` is the near-straight reference; `?figure=off` drops the body;
 * `?mask=1` draws the frame back at 4x with its masks on it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  AnimationMixer,
  Raycaster,
  BoxGeometry,
  Fog,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  Vector2,
  PerspectiveCamera,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  type AnimationAction,
  type AnimationClip,
  type Bone,
  type Object3D,
  type WebGLRenderer
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { Post } from "../Post";
import { isMassMaterial } from "../toon";
import { emitter, mass } from "./kit";
import { NEON, RAMP, SKY } from "../manifest";

/** The fall's lens, in cutscene metres, from `rideFall` in greybox/scene.ts. */
export const GATE_CAM = {
  /** body + (−5.2, −1.7, −2.4), the fall rig's own offset. */
  offset: [-5.2, -1.7, -2.4] as [number, number, number],
  /** His chest, 1.30 m over the soles of a 1.8 m figure. */
  look: [0, 1.3, 0] as [number, number, number],
  fov: 50
};

/**
 * Local times, pinned. `run` is 0.6667 s of stride sampled at 24 fps; at
 * t = 0 his right knee is 84° at the joint and his left elbow 85°, both folded
 * roughly square, and `stand` at t = 0 is 178°/171° — the straight reference.
 * Both are the numbers `scanClips` reads off the bones, printed by `?scan=1`.
 */
export const RUN_T = 0;
export const STAND_T = 0;
/** Three-quarter front-left, so the knee folds in view and the lit flank shows. */
export const GATE_YAW = 0.52;

const FIGURE = "/models/character-carter.glb";

/** `kit.mass` as it ships: no skinning chunks, so a SkinnedMesh stays in bind pose. */
function plainMass(step: "L3" | "L4") {
  return mass(step);
}

/**
 * The same mass program with three's skinning chunks spliced into its vertex
 * stage. `figure/skin.ts` attempts this and declares `transformed` as a `vec4`,
 * which `skinning_vertex` then assigns a `vec3` to — it does not compile, and
 * it is mounted nowhere, so the gate carries its own corrected copy rather than
 * patching another owner's file.
 */
function skinnedMass(step: "L3" | "L4") {
  const material = mass(step) as ShaderMaterial;
  const source = material.vertexShader;
  if (!source.includes("vec4(position, 1.0)")) {
    console.warn("[ink-gate] mass vertex program changed shape; skinning patch did not apply");
    return material;
  }
  material.vertexShader = [
    "#include <skinning_pars_vertex>",
    source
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
      .replaceAll("mat3(modelMatrix) * normal", "mat3(modelMatrix) * objectNormal")
  ].join("\n");
  return material;
}

type MatMode = "skin" | "plain";

interface Body {
  root: Group;
  mixer: AnimationMixer;
  clips: AnimationClip[];
  bones: Record<string, Object3D>;
  meshes: Mesh[];
}

/** One character load, materials by slot name, clips by name, nothing retimed. */
function buildBody(scene: Group, mat: MatMode): Body {
  const meshes: Mesh[] = [];
  const bones: Record<string, Object3D> = {};
  scene.traverse((o) => {
    if ((o as Bone).isBone) bones[o.name] = o;
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    meshes.push(mesh);
    mesh.frustumCulled = false;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const swapped = list.map((m) => {
      const name = m.name;
      if (name === "L3" || name === "L4") return mat === "skin" ? skinnedMass(name) : plainMass(name);
      if (name === "LIT") return emitter(NEON.sodium);
      if (name === "RED") return emitter(NEON.magenta);
      if (name === "HOLO") return emitter(NEON.cyan);
      console.warn(`[ink-gate] unmapped character slot "${name}"`);
      return m;
    });
    (mesh as Mesh & { material: unknown }).material = Array.isArray(mesh.material) ? swapped : swapped[0];
  });
  const root = new Group();
  root.name = "ink-gate-figure";
  root.add(scene);
  root.rotation.y = GATE_YAW;
  return { root, mixer: new AnimationMixer(scene), clips: [], bones, meshes };
}

const DEG = 180 / Math.PI;

function angleAt(body: Body, a: string, joint: string, b: string) {
  const pa = body.bones[a].getWorldPosition(new Vector3());
  const pj = body.bones[joint].getWorldPosition(new Vector3());
  const pb = body.bones[b].getWorldPosition(new Vector3());
  const u = pa.sub(pj).normalize();
  const w = pb.sub(pj).normalize();
  return Math.acos(Math.min(1, Math.max(-1, u.dot(w)))) * DEG;
}

/** Interior angles at the knee and elbow, per clip, per sample: how the pose was chosen. */
function scanClips(body: Body) {
  const out: Array<{ clip: string; t: number; kneeL: number; kneeR: number; elbowL: number; elbowR: number }> = [];
  for (const clip of body.clips) {
    const action = body.mixer.clipAction(clip);
    action.reset().play();
    action.setEffectiveWeight(1);
    for (let i = 0; i < 24; i += 1) {
      const t = (clip.duration * i) / 24;
      action.time = t;
      body.mixer.update(0);
      body.root.updateMatrixWorld(true);
      out.push({
        clip: clip.name,
        t: Number(t.toFixed(4)),
        kneeL: Number(angleAt(body, "legLU", "legLF", "footL").toFixed(1)),
        kneeR: Number(angleAt(body, "legRU", "legRF", "footR").toFixed(1)),
        elbowL: Number(angleAt(body, "armLU", "armLF", "handL").toFixed(1)),
        elbowR: Number(angleAt(body, "armRU", "armRF", "handR").toFixed(1))
      });
    }
    action.stop();
  }
  return out;
}

/* ------------------------------------------------------------------------- */
/* measurement, in the page, on the frame Post just composited                */
/* ------------------------------------------------------------------------- */

const INK = [6, 5, 12];
const NEAR = 6;
/** The figure's own L4 bands, for telling its faces apart from the walls'. */
const L4 = { light: [32, 40, 66], base: [26, 31, 60], shade: [14, 17, 36] };

type Frame = Uint8Array;

const px = (b: Frame, i: number) => [b[i], b[i + 1], b[i + 2]];
const isInk = (b: Frame, i: number) =>
  Math.abs(b[i] - INK[0]) <= NEAR && Math.abs(b[i + 1] - INK[1]) <= NEAR && Math.abs(b[i + 2] - INK[2]) <= NEAR;
const near = (c: number[], t: number[], tol: number) =>
  Math.abs(c[0] - t[0]) <= tol && Math.abs(c[1] - t[1]) <= tol && Math.abs(c[2] - t[2]) <= tol;

function srgbToLinear(c: number) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}
function lstar(b: Frame, i: number) {
  const y = 0.2126 * srgbToLinear(b[i]) + 0.7152 * srgbToLinear(b[i + 1]) + 0.0722 * srgbToLinear(b[i + 2]);
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

interface Mask {
  m: Uint8Array;
  bbox: { x0: number; y0: number; x1: number; y1: number; w: number; h: number } | null;
  count: number;
}

interface Measure {
  size: [number, number];
  /** the mass slots alone: the body the ink prepass is given */
  mass: { bbox: Mask["bbox"]; px: number };
  /** the body the beauty pass drew, from its own band colours */
  drawn: { bbox: Mask["bbox"]; px: number };
  /** every slot: the body the eye sees */
  figure: { bbox: Mask["bbox"]; px: number };
  inkFigurePx: number;
  inkBackgroundPx: number;
  stroke: { out: number; in: number; band: number; rows: number; runs: number[] };
  /** the ink's own target: the mass slots, exact */
  continuity: number;
  /** every slot, exact */
  continuityFigure: number;
  /** the body the beauty pass drew, from its band colours */
  continuityDrawn: number;
  boundaryPx: number;
  precision: number;
  centroid: { sil: [number, number]; ink: [number, number] } | null;
  edges: Array<{ y: number; silL: number; silR: number; inkL: number; inkR: number }>;
  halftone: {
    windows: number;
    period: number;
    snr: number;
    baseL: number;
    baseSd: number;
    basePx: number;
    litN: number;
    dotPx: number;
    litPatch: number;
    litPx: number;
    litPeriod: number;
    litSnr: number;
    litSd: number;
    litFaceSnr: number;
    litFacePeriod: number;
    litFacePx: number;
  };
  flexion: { kneeL: number; kneeR: number; elbowL: number; elbowR: number };
}

function maskOf(buf: Frame, W: number, H: number, threshold: number): Mask {
  const m = new Uint8Array(W * H);
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  let count = 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const i = ((H - 1 - y) * W + x) * 4;
      if (buf[i] < threshold) continue;
      m[y * W + x] = 1;
      count += 1;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { m, count, bbox: x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

function measure(
  A: Frame,
  B: Frame,
  massMask: Mask,
  figureMask: Mask,
  W: number,
  H: number,
  flexion: Measure["flexion"]
): Measure {
  const off = (x: number, y: number) => ((H - 1 - y) * W + x) * 4;
  const inkA = new Uint8Array(W * H);
  const inkB = new Uint8Array(W * H);
  const inkFig = new Uint8Array(W * H);
  let inkFigurePx = 0;
  let inkBackgroundPx = 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const i = off(x, y);
      const k = y * W + x;
      inkA[k] = isInk(A, i) ? 1 : 0;
      inkB[k] = isInk(B, i) ? 1 : 0;
      if (inkA[k]) {
        if (inkB[k]) inkBackgroundPx += 1;
        else {
          inkFig[k] = 1;
          inkFigurePx += 1;
        }
      }
    }
  }

  const empty: Measure = {
    size: [W, H],
    mass: { bbox: massMask.bbox, px: massMask.count },
    drawn: { bbox: massMask.bbox, px: massMask.count },
    figure: { bbox: figureMask.bbox, px: figureMask.count },
    inkFigurePx,
    inkBackgroundPx,
    stroke: { out: 0, in: 0, band: 0, rows: 0, runs: [] },
    continuity: 0,
    continuityFigure: 0,
    continuityDrawn: 0,
    boundaryPx: 0,
    precision: 0,
    centroid: null,
    edges: [],
    halftone: { windows: 0, period: 0, snr: 0, baseL: 0, baseSd: 0, basePx: 0, litN: 0, dotPx: 0, litPatch: 0, litPx: 0, litPeriod: 0, litSnr: 0, litSd: 0, litFaceSnr: 0, litFacePeriod: 0, litFacePx: 0 },
    flexion
  };
  const bbox = massMask.bbox;
  if (!bbox) return empty;

  const inkAt = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H && inkFig[y * W + x] === 1;
  const nearInk = (x: number, y: number) => {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) if (inkAt(x + dx, y + dy)) return true;
    }
    return false;
  };
  /** Boundary pixels and how many of them have ink within 2 px. */
  const coverage = (mask: Uint8Array, box: NonNullable<Mask["bbox"]>) => {
    let total = 0;
    let covered = 0;
    for (let y = Math.max(0, box.y0 - 1); y <= Math.min(H - 1, box.y1 + 1); y += 1) {
      for (let x = Math.max(0, box.x0 - 1); x <= Math.min(W - 1, box.x1 + 1); x += 1) {
        if (!mask[y * W + x]) continue;
        const edge =
          x === 0 || y === 0 || x === W - 1 || y === H - 1 ||
          !mask[y * W + x - 1] || !mask[y * W + x + 1] || !mask[(y - 1) * W + x] || !mask[(y + 1) * W + x];
        if (!edge) continue;
        total += 1;
        if (nearInk(x, y)) covered += 1;
      }
    }
    return { total, covered };
  };

  // ---------------------------------------------------------------------
  // The body the beauty pass actually drew, from its own band colours: the
  // mass program paints three flat L4 steps, so "did the beauty pass draw the
  // deformed body?" is a question about those pixels, not about the geometry
  // the prepass skins. Holes are filled, because a halftone dot or a
  // chroma-shifted pixel is not a hole.
  // ---------------------------------------------------------------------
  const drawn = new Uint8Array(W * H);
  const outside = new Uint8Array(W * H);
  const x0d = Math.max(0, bbox.x0 - 12);
  const y0d = Math.max(0, bbox.y0 - 12);
  const x1d = Math.min(W - 1, bbox.x1 + 12);
  const y1d = Math.min(H - 1, bbox.y1 + 12);
  for (let y = y0d; y <= y1d; y += 1) {
    for (let x = x0d; x <= x1d; x += 1) {
      const c = px(A, off(x, y));
      // tol 6: the L3 wall behind him is within 10 of every L4 step, so a wider
      // match would take the backdrop for the body.
      if (near(c, L4.base, 6) || near(c, L4.shade, 6) || near(c, L4.light, 6)) drawn[y * W + x] = 1;
    }
  }
  // Flood the region from its border through everything not drawn; anything the
  // flood never reaches is enclosed by the body and belongs to it.
  {
    const stack: number[] = [];
    for (let x = x0d; x <= x1d; x += 1) stack.push(y0d * W + x, y1d * W + x);
    for (let y = y0d; y <= y1d; y += 1) stack.push(y * W + x0d, y * W + x1d);
    while (stack.length) {
      const k = stack.pop()!;
      if (outside[k] || drawn[k]) continue;
      const yy = Math.floor(k / W);
      const xx = k % W;
      if (xx < x0d || xx > x1d || yy < y0d || yy > y1d) continue;
      outside[k] = 1;
      stack.push(k + 1, k - 1, k + W, k - W);
    }
    for (let y = y0d; y <= y1d; y += 1) {
      for (let x = x0d; x <= x1d; x += 1) {
        const k = y * W + x;
        if (!outside[k]) drawn[k] = 1;
      }
    }
  }
  let drawnCount = 0;
  let dx0 = W;
  let dy0 = H;
  let dx1 = -1;
  let dy1 = -1;
  for (let y = y0d; y <= y1d; y += 1) {
    for (let x = x0d; x <= x1d; x += 1) {
      if (!drawn[y * W + x]) continue;
      drawnCount += 1;
      if (x < dx0) dx0 = x;
      if (x > dx1) dx1 = x;
      if (y < dy0) dy0 = y;
      if (y > dy1) dy1 = y;
    }
  }
  const drawnBox = dx1 < 0 ? null : { x0: dx0, y0: dy0, x1: dx1, y1: dy1, w: dx1 - dx0 + 1, h: dy1 - dy0 + 1 };
  const covDrawn = drawnBox ? coverage(drawn, drawnBox) : { total: 0, covered: 0 };
  const covMass = coverage(massMask.m, bbox);
  const covFigure = figureMask.bbox ? coverage(figureMask.m, figureMask.bbox) : { total: 0, covered: 0 };

  const rowRuns = (mask: Uint8Array, box: NonNullable<Mask["bbox"]>) => {
    const rows: Array<{ y: number; sil: Array<[number, number]> }> = [];
    for (let y = box.y0; y <= box.y1; y += 1) {
      const s: Array<[number, number]> = [];
      let start = -1;
      for (let x = 0; x < W; x += 1) {
        const on = mask[y * W + x] === 1;
        if (on && start < 0) start = x;
        if (!on && start >= 0) {
          s.push([start, x - 1]);
          start = -1;
        }
      }
      if (start >= 0) s.push([start, W - 1]);
      rows.push({ y, sil: s });
    }
    return rows;
  };

  // The drawn body's own extent, row by row: the boundary that has to carry ink.
  const edges: Measure["edges"] = [];
  if (drawnBox) {
    const drawnRows = rowRuns(drawn, drawnBox);
    const fromD = drawnBox.y0 + Math.floor(drawnBox.h * 0.5);
    const strideD = Math.max(1, Math.floor((drawnBox.y1 - fromD) / 30));
    for (const row of drawnRows) {
      if (row.y < fromD || (row.y - fromD) % strideD !== 0 || !row.sil.length) continue;
      const outerL = row.sil[0][0];
      const outerR = row.sil[row.sil.length - 1][1];
      let inkL = NaN;
      let inkR = NaN;
      for (let x = outerL - 5; x <= outerL + 2; x += 1) if (inkAt(x, row.y)) inkL = Math.min(Number.isNaN(inkL) ? x : inkL, x);
      for (let x = outerR - 2; x <= outerR + 5; x += 1) if (inkAt(x, row.y)) inkR = Math.max(Number.isNaN(inkR) ? x : inkR, x);
      edges.push({ y: row.y, silL: outerL, silR: outerR, inkL, inkR });
    }
  }

  // Stroke: against the geometry's own outline, which is where the line belongs.
  const runs: number[] = [];
  const outs: number[] = [];
  const ins: number[] = [];
  const geoRows = rowRuns(massMask.m, bbox);
  const fromRow = bbox.y0 + Math.floor(bbox.h * 0.55);
  const stride = Math.max(1, Math.floor((bbox.y1 - fromRow) / 26));
  const edgeIn = (x: number, intervals: Array<[number, number]>) => {
    if (!intervals.length) return NaN;
    if (intervals[0][1] >= x - 2 && intervals[0][0] <= x + 2) return intervals[0][0];
    const last = intervals[intervals.length - 1];
    if (last[1] >= x - 2 && last[0] <= x + 2) return last[1];
    return NaN;
  };
  for (let r = 0; r < geoRows.length; r += 1) {
    const row = geoRows[r];
    if (row.y < fromRow || (row.y - fromRow) % stride !== 0 || !row.sil.length) continue;
    const outerL = row.sil[0][0];
    const outerR = row.sil[row.sil.length - 1][1];
    // A scanline crosses a band of width t over t/cos(phi) px, phi being the
    // edge's own lean off vertical, so a run is only a width where it is steep.
    for (const [edge, dir] of [
      [outerL, -1],
      [outerR, 1]
    ] as Array<[number, number]>) {
      const above = geoRows[Math.max(0, r - 2)];
      const below = geoRows[Math.min(geoRows.length - 1, r + 2)];
      const ax = edgeIn(edge, above.sil);
      const bx = edgeIn(edge, below.sil);
      const lean = Number.isNaN(ax) || Number.isNaN(bx) ? 9 : Math.abs((bx - ax) / 4);
      if (lean > 0.7) continue;
      const cos = 1 / Math.sqrt(1 + lean * lean);
      let out = 0;
      let inn = 0;
      for (let k = 1; k <= 8 && inkAt(edge + dir * k, row.y); k += 1) out += 1;
      for (let k = 0; k <= 8 && inkAt(edge - dir * k, row.y); k += 1) inn += 1;
      if (out + inn === 0) continue;
      outs.push(out * cos);
      ins.push(inn * cos);
      runs.push((out + inn) * cos);
    }
  }
  const med = (list: number[]) => {
    const v = list.slice().sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : 0;
  };

  let sx = 0;
  let sy = 0;
  let ix = 0;
  let iy = 0;
  let inkNear = 0;
  for (let y = y0d; y <= y1d; y += 1) {
    for (let x = x0d; x <= x1d; x += 1) {
      const k = y * W + x;
      if (drawn[k]) {
        sx += x;
        sy += y;
      }
      if (inkFig[k]) {
        ix += x;
        iy += y;
        if (nearInk(x, y)) inkNear += 1;
      }
    }
  }

  // Halftone: four-fold matched filter on flat windows inside the body only.
  const T = 24;
  const hann = new Float32Array(T);
  for (let i = 0; i < T; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (T - 1));
  const win = new Float32Array(T * T);
  const power = (kx: number, ky: number) => {
    let re = 0;
    let im = 0;
    for (let y = 0; y < T; y += 1) {
      const wy = hann[y];
      const row = y * T;
      for (let x = 0; x < T; x += 1) {
        const val = win[row + x] * wy * hann[x];
        const a = 2 * Math.PI * (kx * x + ky * y);
        re += val * Math.cos(a);
        im += val * Math.sin(a);
      }
    }
    return (re * re + im * im) / (T * T);
  };
  const periodAt = (x: number, y: number) => {
    let mean = 0;
    for (let j = 0; j < T; j += 1) for (let i = 0; i < T; i += 1) mean += lstar(A, off(x + i, y + j));
    mean /= T * T;
    let step = 0;
    for (let j = 0; j < T; j += 1) {
      for (let i = 0; i < T; i += 1) {
        const val = lstar(A, off(x + i, y + j)) - mean;
        win[j * T + i] = val;
        if (i > 0) step = Math.max(step, Math.abs(val - win[j * T + i - 1]));
      }
    }
    const probes: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * Math.PI * 2 + 0.21;
      probes.push(power(Math.cos(ang) * 0.33, Math.sin(ang) * 0.33));
    }
    probes.sort((a, b) => a - b);
    const floor = probes[Math.floor(probes.length / 2)] || 1e-12;
    let bestD = 0;
    let best = 0;
    for (let d = 2.2; d <= 3.61; d += 0.02) {
      const r = 1 / d;
      const s =
        power(r * Math.SQRT1_2, r * Math.SQRT1_2) +
        power(-r * Math.SQRT1_2, r * Math.SQRT1_2) +
        power(r * Math.SQRT1_2, -r * Math.SQRT1_2) +
        power(-r * Math.SQRT1_2, -r * Math.SQRT1_2);
      if (s / 4 > best) {
        best = s / 4;
        bestD = d;
      }
    }
    return { d: bestD, snr: best / floor, mean, step };
  };

  const dotWindows: Array<{ d: number; snr: number }> = [];
  let baseL = 0;
  let baseN = 0;
  for (let y = bbox.y0 + 4; y + T < bbox.y1 - 3; y += 8) {
    for (let x = bbox.x0 + 4; x + T < bbox.x1 - 3; x += 8) {
      let inside = 0;
      for (let j = 0; j < T && inside >= 0; j += 4) {
        for (let i = 0; i < T; i += 4) {
          if (!massMask.m[(y + j) * W + x + i]) {
            inside = -1;
            break;
          }
          const c = px(A, off(x + i, y + j));
          if (near(c, L4.base, 5) || near(c, L4.shade, 5)) inside += 1;
        }
      }
      if (inside <= 0) continue;
      const r = periodAt(x, y);
      if (r.step > 14) continue;
      baseL += r.mean;
      baseN += 1;
      if (r.snr >= 4) dotWindows.push({ d: r.d, snr: r.snr });
    }
  }
  const ds = dotWindows.map((w) => w.d).sort((a, b) => a - b);

  // The lit band: the body's own light step must carry no screen. Measured on
  // every pixel of the figure that sits on that step — the flank is a sliver,
  // never a window — against the same statistic on its base step, which the
  // screen does cover.
  const spread = (hex: number[], tol: number) => {
    let n = 0;
    let sum = 0;
    let sq = 0;
    for (let y = bbox.y0; y <= bbox.y1; y += 1) {
      for (let x = bbox.x0; x <= bbox.x1; x += 1) {
        if (!massMask.m[y * W + x]) continue;
        const i = off(x, y);
        if (!near(px(A, i), hex, tol)) continue;
        const l = lstar(A, i);
        n += 1;
        sum += l;
        sq += l * l;
      }
    }
    const mean = n ? sum / n : 0;
    return { n, sd: n > 4 ? Math.sqrt(Math.max(0, sq / n - mean * mean)) : 0, mean };
  };
  const baseBand = spread(L4.base, 3);
  const litBand = spread(L4.light, 3);
  // The lit band and the halftone highlight dots are the *same hex* — the
  // screen's dots are the mass's own light step — so colour alone cannot tell
  // a lit face from a screen. A face is a connected region; a dot is a blob of
  // three or four pixels on the lattice. The largest connected run of the
  // light step is the band; anything smaller is the screen.
  const lightAt = (x: number, y: number) => massMask.m[y * W + x] === 1 && near(px(A, off(x, y)), L4.light, 3);
  const seen = new Uint8Array(W * H);
  let litN = 0;
  let litPx = 0;
  let dotPx = 0;
  let litPeriod = 0;
  let litSnr = 0;
  let litPatch = 0;
  let litSd = 0;
  let bandCx = 0;
  let bandCy = 0;
  for (let y = bbox.y0; y <= bbox.y1; y += 1) {
    for (let x = bbox.x0; x <= bbox.x1; x += 1) {
      if (!lightAt(x, y)) continue;
      litN += 1;
      const k = y * W + x;
      if (seen[k]) continue;
      const stack = [k];
      seen[k] = 1;
      let size = 0;
      let sx = 0;
      let sy = 0;
      while (stack.length) {
        const cur = stack.pop()!;
        const cy2 = Math.floor(cur / W);
        const cx2 = cur % W;
        size += 1;
        sx += cx2;
        sy += cy2;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1]
        ]) {
          const nx = cx2 + dx;
          const ny = cy2 + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nk = ny * W + nx;
          if (seen[nk] || !lightAt(nx, ny)) continue;
          seen[nk] = 1;
          stack.push(nk);
        }
      }
      if (size > litPx) {
        dotPx = litPx;
        litPx = size;
        bandCx = sx / size;
        bandCy = sy / size;
      } else if (size > dotPx) dotPx = size;
    }
  }
  if (litPx >= 40) {
    const px0 = Math.min(Math.max(Math.round(bandCx) - (T >> 1), 0), W - T - 1);
    const py0 = Math.min(Math.max(Math.round(bandCy) - (T >> 1), 0), H - T - 1);
    let hit = 0;
    let sq = 0;
    let mean = 0;
    for (let j = 0; j < T; j += 1) {
      for (let i = 0; i < T; i += 1) {
        if (near(px(A, off(px0 + i, py0 + j)), L4.light, 4)) hit += 1;
        mean += lstar(A, off(px0 + i, py0 + j));
      }
    }
    litPatch = hit / (T * T);
    mean /= T * T;
    for (let j = 0; j < T; j += 1) {
      for (let i = 0; i < T; i += 1) sq += (lstar(A, off(px0 + i, py0 + j)) - mean) ** 2;
    }
    litSd = Math.sqrt(sq / (T * T));
    if (litPatch >= 0.3) {
      const r = periodAt(px0, py0);
      litPeriod = r.d;
      litSnr = r.snr;
    }
  }

  // The lit face carries no screen — measured where a face is big enough to
  // hold the filter: a lit plane of the same material program, on the backdrop,
  // at the same altitude and pixel scale as the body.
  let litFaceSnr = 0;
  let litFacePeriod = 0;
  let litFacePx = 0;
  for (let y = 8; y + T < H - 8 && !litFacePx; y += 6) {
    for (let x = 8; x + T < W - 8; x += 6) {
      let hit = 0;
      for (let j = 0; j < T; j += 1) {
        for (let i = 0; i < T; i += 1) {
          const c = px(A, off(x + i, y + j));
          if (near(c, L4.light, 4) || near(c, [42, 30, 59], 4)) hit += 1;
        }
      }
      if (hit / (T * T) < 0.97) continue;
      const r = periodAt(x, y);
      litFaceSnr = r.snr;
      litFacePeriod = r.d;
      litFacePx = hit;
      break;
    }
  }

  return {
    ...empty,
    drawn: { bbox: drawnBox, px: drawnCount },
    figure: { bbox: figureMask.bbox, px: figureMask.count },
    stroke: {
      out: med(outs),
      in: med(ins),
      band: med(runs),
      rows: edges.length,
      runs: runs.map((v) => Number(v.toFixed(2)))
    },
    continuity: covMass.total ? covMass.covered / covMass.total : 0,
    continuityFigure: covFigure.total ? covFigure.covered / covFigure.total : 0,
    continuityDrawn: covDrawn.total ? covDrawn.covered / covDrawn.total : 0,
    boundaryPx: covMass.total,
    edges,
    precision: inkFigurePx ? inkNear / inkFigurePx : 0,
    centroid: {
      sil: [sx / Math.max(1, drawnCount), sy / Math.max(1, drawnCount)],
      ink: [ix / Math.max(1, inkFigurePx), iy / Math.max(1, inkFigurePx)]
    },
    halftone: {
      windows: dotWindows.length,
      period: ds.length ? ds[Math.floor(ds.length / 2)] : 0,
      snr: dotWindows.length ? Math.max(...dotWindows.map((w) => w.snr)) : 0,
      baseL: baseN ? baseL / baseN : 0,
      baseSd: baseBand.sd,
      basePx: baseBand.n,
      litN,
      dotPx,
      litPatch,
      litPx,
      litPeriod,
      litSnr,
      litSd,
      litFaceSnr,
      litFacePeriod,
      litFacePx
    }
  };
}

interface GateState {
  ready: boolean;
  error: string | null;
  frames: number;
  body: Body | null;
  backdrop: Mesh[] | null;
  figureMasks: { mass: Mask; whole: Mask } | null;
  result: Measure | null;
  scan: ReturnType<typeof scanClips> | null;
  probe: number[][] | null;
  hit?: (x: number, y: number) => unknown;
  info: { pose: string; mat: string; figure: boolean; camera: number[] };
}

const gate: GateState = {
  ready: false,
  error: null,
  frames: 0,
  body: null,
  backdrop: null,
  figureMasks: null,
  result: null,
  scan: null,
  probe: null,
  info: { pose: "", mat: "", figure: true, camera: [] }
};

declare global {
  interface Window {
    __inkGate?: GateState;
  }
}

/**
 * `?mask=1` draws the frame back with its masks on it — ink in red, the mass
 * silhouette edge green where ink reaches it and magenta where it does not, and
 * the slots the ink pass cannot see outlined in cyan — at 4x around the figure.
 */
function paint(frame: Frame, W: number, H: number) {
  const r = gate.result;
  if (!r?.figure.bbox) return;
  const m = 14;
  const x0 = Math.max(0, r.figure.bbox.x0 - m);
  const y0 = Math.max(0, r.figure.bbox.y0 - m);
  const w = Math.min(W - x0, r.figure.bbox.w + 2 * m);
  const h = Math.min(H - y0, r.figure.bbox.h + 2 * m);
  const zoom = 4;
  const canvas = document.createElement("canvas");
  canvas.width = w * zoom;
  canvas.height = h * zoom;
  canvas.style.cssText = `position:fixed;left:0;top:0;z-index:9;width:${w * zoom}px;height:${h * zoom}px;image-rendering:pixelated;background:#000`;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(w * zoom, h * zoom);
  const off = (x: number, y: number) => ((H - 1 - y) * W + x) * 4;
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (isInk(frame, off(x0 + x, y0 + y))) ink[y * w + x] = 1;
  const isEdge = (mask: Uint8Array, x: number, y: number) =>
    mask[(y0 + y) * W + x0 + x] === 1 &&
    (x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
      !mask[(y0 + y) * W + x0 + x - 1] || !mask[(y0 + y) * W + x0 + x + 1] ||
      !mask[(y0 + y - 1) * W + x0 + x] || !mask[(y0 + y + 1) * W + x0 + x]);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = off(x0 + x, y0 + y);
      let r8 = frame[i];
      let g8 = frame[i + 1];
      let b8 = frame[i + 2];
      const emEdge = gate.figureMasks && isEdge(gate.figureMasks.whole.m, x, y) && !isEdge(gate.figureMasks.mass.m, x, y);
      if (emEdge) {
        r8 = 40;
        g8 = 220;
        b8 = 255;
      }
      if (ink[y * w + x]) {
        r8 = 255;
        g8 = 40;
        b8 = 40;
      }
      if (gate.figureMasks && isEdge(gate.figureMasks.mass.m, x, y)) {
        let near = false;
        for (let dy = -2; dy <= 2 && !near; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && ink[yy * w + xx]) {
              near = true;
              break;
            }
          }
        }
        r8 = 255;
        g8 = near ? 220 : 0;
        b8 = near ? 60 : 255;
      }
      for (let dy = 0; dy < zoom; dy += 1) {
        for (let dx = 0; dx < zoom; dx += 1) {
          const o = ((y * zoom + dy) * w * zoom + x * zoom + dx) * 4;
          img.data[o] = r8;
          img.data[o + 1] = g8;
          img.data[o + 2] = b8;
          img.data[o + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Two masses on the ladder, one lit face, and one nearer edge for the stroke weight. */
function Backdrop() {
  const meshes = useMemo(() => {
    const back = new Mesh(new BoxGeometry(26, 18, 0.8), mass("L3"));
    back.position.set(-1.2, 6.4, 3.4);
    const lit = new Mesh(new BoxGeometry(0.8, 22, 14), mass("L3"));
    lit.position.set(3.2, 6.6, -0.6);
    const near = new Mesh(new BoxGeometry(0.5, 11, 0.5), mass("L4"));
    near.position.set(-2.82, 1.2, -2.91);
    for (const m of [back, lit, near]) m.frustumCulled = false;
    gate.backdrop = [back, lit, near];
    return [back, lit, near];
  }, []);
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
}

function Figure({ pose, mat, show }: { pose: "run" | "stand"; mat: MatMode; show: boolean }) {
  const host = useRef<Group | null>(null);
  const [body, setBody] = useState<Body | null>(null);

  useEffect(() => {
    let alive = true;
    new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .load(
        FIGURE,
        (g) => {
          if (!alive) return;
          const built = buildBody(g.scene, mat);
          built.clips = g.animations;
          built.root.visible = show;
          if (host.current) host.current.add(built.root);
          setBody(built);
        },
        undefined,
        (e) => {
          gate.error = `character failed to load: ${String(e)}`;
          console.error("[ink-gate] character model failed to load", e);
        }
      );
    return () => {
      alive = false;
    };
  }, [mat, show]);

  useFrame(() => {
    if (!body) return;
    gate.body = body;
    const clip = body.clips.find((c) => c.name === pose);
    if (!clip) return;
    const action: AnimationAction = body.mixer.clipAction(clip);
    if (!action.isRunning()) {
      action.reset();
      action.setLoop(2201, Infinity);
      action.setEffectiveWeight(1);
      action.play();
    }
    // Pinned, not sampled: the same local time every frame, so the capture is a still.
    action.time = pose === "run" ? RUN_T : STAND_T;
    body.mixer.update(0);
  });

  return <group ref={host} name="ink-gate-host" />;
}

function Aim() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  useEffect(() => {
    camera.position.set(GATE_CAM.offset[0], GATE_CAM.offset[1], GATE_CAM.offset[2]);
    camera.lookAt(GATE_CAM.look[0], GATE_CAM.look[1], GATE_CAM.look[2]);
    camera.fov = GATE_CAM.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    gate.info.camera = camera.position.toArray();
  }, [camera]);
  return null;
}

/**
 * The reading of the frame Post just composited.
 *
 * Two consecutive frames: one with him, one without — nothing else moves
 * between them, so the difference between the two ink layers is his ink. Then
 * his silhouette is rendered straight from his own geometry, white on black,
 * in two passes: the mass slots the ink prepass is given, and every slot the
 * eye sees.
 */
function Readout() {
  const gl = useThree((s) => s.gl) as WebGLRenderer;
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const step = useRef(0);
  const held = useRef<Uint8Array | null>(null);
  const rt = useRef<WebGLRenderTarget | null>(null);
  const white = useMemo(() => new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }), []);

  const silhouette = (W: number, H: number, massOnly: boolean): Mask => {
    const body = gate.body;
    const backdrop = gate.backdrop ?? [];
    if (!rt.current) {
      rt.current = new WebGLRenderTarget(W, H, { minFilter: NearestFilter, magFilter: NearestFilter, format: RGBAFormat });
    }
    const hiddenBackdrop = backdrop.filter((m) => m.visible);
    hiddenBackdrop.forEach((m) => (m.visible = false));
    const hiddenFigure: Mesh[] = [];
    for (const m of body?.meshes ?? []) {
      if (massOnly && !isMassMaterial(m.material) && m.visible) {
        m.visible = false;
        hiddenFigure.push(m);
      }
    }
    scene.overrideMaterial = white;
    gl.setRenderTarget(rt.current);
    gl.clear();
    gl.render(scene, camera);
    const buf = new Uint8Array(W * H * 4);
    gl.getContext().readPixels(0, 0, W, H, gl.getContext().RGBA, gl.getContext().UNSIGNED_BYTE, buf);
    gl.setRenderTarget(null);
    scene.overrideMaterial = null;
    hiddenBackdrop.forEach((m) => (m.visible = true));
    hiddenFigure.forEach((m) => (m.visible = true));
    return maskOf(buf, W, H, 128);
  };

  useFrame(() => {
    const body = gate.body;
    if (!body) return;
    gate.frames += 1;
    if (step.current < 4) {
      step.current += 1;
      return;
    }
    const ctx = gl.getContext();
    const W = ctx.drawingBufferWidth;
    const H = ctx.drawingBufferHeight;

    if (step.current === 4) {
      const buf = new Uint8Array(W * H * 4);
      ctx.readPixels(0, 0, W, H, ctx.RGBA, ctx.UNSIGNED_BYTE, buf);
      held.current = buf;
      body.root.visible = false;
      step.current = 5;
      return;
    }
    if (step.current === 5 && held.current) {
      const B = new Uint8Array(W * H * 4);
      ctx.readPixels(0, 0, W, H, ctx.RGBA, ctx.UNSIGNED_BYTE, B);
      body.root.visible = true;
      const flexion = {
        kneeL: angleAt(body, "legLU", "legLF", "footL"),
        kneeR: angleAt(body, "legRU", "legRF", "footR"),
        elbowL: angleAt(body, "armLU", "armLF", "handL"),
        elbowR: angleAt(body, "armRU", "armRF", "handR")
      };
      gate.figureMasks = { mass: silhouette(W, H, true), whole: silhouette(W, H, false) };
      gate.result = measure(held.current, B, gate.figureMasks.mass, gate.figureMasks.whole.m ? gate.figureMasks.whole : gate.figureMasks.mass, W, H, flexion);
      gate.scan = gate.scan ?? scanClips(body);
      if (new URLSearchParams(location.search).has("mask")) paint(held.current, W, H);
      if (new URLSearchParams(location.search).has("probe") && gate.result.mass.bbox) {
        const b = gate.result.mass.bbox;
        const y = Math.round(b.y0 + b.h * 0.35);
        gate.probe = [];
        for (let x = b.x0 - 2; x <= b.x1 + 2; x += 2) {
          const i = ((H - 1 - y) * W + x) * 4;
          gate.probe.push([x, held.current[i], held.current[i + 1], held.current[i + 2], B[i], B[i + 1], B[i + 2]]);
        }
      }
      gate.hit = (sx: number, sy: number) => {
        const rc = new Raycaster();
        rc.setFromCamera(new Vector2((sx / W) * 2 - 1, -(sy / H) * 2 + 1), camera);
        return rc.intersectObjects(scene.children, true).slice(0, 3).map((h) => {
          const m = (h.object as Mesh).material as ShaderMaterial | undefined;
          return {
            name: h.object.name || (h.object.parent?.name ?? "?"),
            mat: m?.name,
            base: m?.uniforms?.uBase?.value ? Array.from(m.uniforms.uBase.value as ArrayLike<number>) : null
          };
        });
      };
      gate.ready = true;
      window.__inkGate = gate;
      step.current = 6;
    }
  }, 2);

  return null;
}

export default function InkGate() {
  const query = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);
  const pose = query.get("pose") === "stand" ? "stand" : "run";
  const mat: MatMode = query.get("mat") === "plain" ? "plain" : "skin";
  const show = query.get("figure") !== "off";
  gate.ready = false;
  gate.result = null;
  gate.figureMasks = null;
  gate.info = { pose, mat, figure: show, camera: [] };

  return (
    <Canvas
      dpr={1}
      gl={{ antialias: true, alpha: false, stencil: false, depth: true, powerPreference: "high-performance" }}
      camera={{ fov: GATE_CAM.fov, near: 0.05, far: 200, position: [GATE_CAM.offset[0], GATE_CAM.offset[1], GATE_CAM.offset[2]] }}
      onCreated={({ gl, scene, camera }) => {
        gl.setClearColor(0x000000, 1);
        scene.fog = new Fog(SKY.fog, 40, 220);
        (camera as PerspectiveCamera).lookAt(GATE_CAM.look[0], GATE_CAM.look[1], GATE_CAM.look[2]);
        (camera as PerspectiveCamera).updateMatrixWorld();
      }}
    >
      <Aim />
      <Backdrop />
      {show ? <Figure pose={pose} mat={mat} show={show} /> : null}
      <Readout />
      <Post dpr={1} />
    </Canvas>
  );
}
