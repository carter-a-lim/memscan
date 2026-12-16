/**
 * The skin gate, on the file it polices: `figure/skin.ts`.
 *
 * One question, and it is a question about a compiled program, not about how a
 * frame looks: does the mass program that file hands out link, and does the body
 * it paints stand where three's own skinning puts it?
 *
 * The route loads the real character (`public/models/character-carter.glb`),
 * holds it on the `run` clip at a pinned local time — the frame MEMS-21
 * measured, the right knee folded to 84° — and draws it three ways from the
 * fall's camera, each into its own target, each read back as a silhouette:
 *
 *   skin    `skinnedMass()` from `./skin`, the program under test
 *   plain   `kit.mass` as it ships, no skinning chunks: the control. The body
 *           stays in its bind pose, so a yardstick that cannot separate these
 *           two is not measuring the skin at all
 *   normal  `MeshNormalMaterial`, which three skins from the object itself —
 *           the reference silhouette, and the one the ink pass already draws
 *
 * The link log is taken from the GL context verbatim through
 * `renderer.debug.onShaderError`, never paraphrased: `?log=1` writes it to the
 * page and the runner writes it to a file.
 *
 * `?pass=skin|plain|normal` leaves one pass on the canvas, for the frame.
 */
import { useEffect, useRef } from "react";
import {
  AnimationMixer,
  Bone,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshNormalMaterial,
  PerspectiveCamera,
  RGBAFormat,
  Scene,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
  type AnimationAction,
  type Material,
  type Object3D,
  type ShaderMaterial
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mass } from "../kit";
import { patchMassVertex, skinnedMass } from "./skin";

/** The one character in the repo, and the one the greybox mounts. */
export const FIGURE = "/models/character-carter.glb";
/** The fall's lens from `rideFall`, in cutscene metres — the same as MEMS-21's. */
export const CAM = {
  offset: [-5.2, -1.7, -2.4] as [number, number, number],
  look: [0, 1.3, 0] as [number, number, number],
  fov: 50
};
/** Three-quarter front-left: the folded knee sits in view, not behind the hip. */
export const YAW = 0.52;
/** `run` is 0.6667 s of stride; at t = 0 the right knee is 84°, the left elbow 85°. */
export const RUN_T = 0;
/** Square, and big enough that a pixel is a pixel at the fall's framing. */
export const VIEW = 900;

export type Pass = "skin" | "plain" | "normal";

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  h: number;
}

export interface Silhouette {
  /** Screen pixels, y down. `null` when the pass drew nothing. */
  bbox: Box | null;
  px: number;
}

/** What the GL context said about a program that would not link. */
export interface ShaderFailure {
  link: boolean;
  programLog: string;
  vertexLog: string;
  fragmentLog: string;
  vertexSource: string;
  fragmentSource: string;
}

/** How far one silhouette sits from another, edge by edge, in px. */
export interface Agreement {
  dx0: number;
  dy0: number;
  dx1: number;
  dy1: number;
  max: number;
  px: number;
}

export interface SkinResult {
  size: [number, number];
  pose: string;
  flexion: { kneeL: number; kneeR: number; elbowL: number; elbowR: number };
  link: { ok: boolean; failures: number };
  skin: Silhouette;
  plain: Silhouette;
  normal: Silhouette;
  agree: { skin: Agreement | null; plain: Agreement | null };
  /** The splice run twice over the same source: it must be a no-op the second time. */
  patch: { once: number; twice: number; chunks: number; idempotent: boolean; skins: boolean };
}

export interface SkinGateState {
  ready: boolean;
  error: string | null;
  failures: ShaderFailure[];
  result: SkinResult | null;
}

declare global {
  interface Window {
    __skinGate?: SkinGateState;
  }
}

const slotsOf = (mesh: Mesh): string[] =>
  (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => (m as Material).name ?? "");

const isMassSlot = (slot: string) => slot === "L3" || slot === "L4";

const DEG = 180 / Math.PI;

/** Interior angle at a joint, from three world positions: how folded the pose is. */
function angleAt(a: Object3D | undefined, joint: Object3D | undefined, b: Object3D | undefined) {
  if (!a || !joint || !b) return 0;
  const pa = a.getWorldPosition(new Vector3());
  const pj = joint.getWorldPosition(new Vector3());
  const pb = b.getWorldPosition(new Vector3());
  const u = pa.sub(pj).normalize();
  const w = pb.sub(pj).normalize();
  return Math.acos(Math.min(1, Math.max(-1, u.dot(w)))) * DEG;
}

/**
 * Render one pass into a target and read it back. The mass program writes
 * alpha 1 on every fragment and the target clears to alpha 0, so the mask is
 * the alpha channel exactly — no threshold to argue about, and a program that
 * failed to link writes nothing at all, which is a mask of zero pixels.
 */
function silhouette(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, rt: WebGLRenderTarget) {
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  const buf = new Uint8Array(VIEW * VIEW * 4);
  gl.readPixels(0, 0, VIEW, VIEW, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  renderer.setRenderTarget(null);

  let x0 = VIEW;
  let y0 = VIEW;
  let x1 = -1;
  let y1 = -1;
  let count = 0;
  for (let row = 0; row < VIEW; row += 1) {
    const y = VIEW - 1 - row;
    for (let x = 0; x < VIEW; x += 1) {
      if (buf[(row * VIEW + x) * 4 + 3] < 8) continue;
      count += 1;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const bbox: Box | null = count === 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  return { bbox, px: count };
}

function agree(a: Silhouette, b: Silhouette): Agreement | null {
  if (!a.bbox || !b.bbox) return null;
  const dx0 = Math.abs(a.bbox.x0 - b.bbox.x0);
  const dy0 = Math.abs(a.bbox.y0 - b.bbox.y0);
  const dx1 = Math.abs(a.bbox.x1 - b.bbox.x1);
  const dy1 = Math.abs(a.bbox.y1 - b.bbox.y1);
  return { dx0, dy0, dx1, dy1, max: Math.max(dx0, dy0, dx1, dy1), px: Math.abs(a.px - b.px) };
}

/**
 * The splice, run twice over one program.
 *
 * The second call stands for the day `MASS_VERTEX` carries these chunks itself:
 * it must find them already there and hand the source back verbatim, rather
 * than include `getBoneMatrix` again and fail the link.
 */
function splice(): SkinResult["patch"] {
  const plain = (mass("L4") as ShaderMaterial).vertexShader;
  const once = patchMassVertex(plain);
  const twice = patchMassVertex(once);
  return {
    once: once.length,
    twice: twice.length,
    chunks: (twice.match(/#include <skinning_pars_vertex>/g) ?? []).length,
    idempotent: once === twice,
    skins: /vec3 transformed = vec3\( position \);/.test(once)
  };
}

export async function mount(canvas: HTMLCanvasElement): Promise<() => void> {
  const gate: SkinGateState = { ready: false, error: null, failures: [], result: null };
  window.__skinGate = gate;

  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.setSize(VIEW, VIEW, false);
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    gate.failures.push({
      link: gl.getProgramParameter(program, gl.LINK_STATUS) === true,
      programLog: (gl.getProgramInfoLog(program) ?? "").trim(),
      vertexLog: (gl.getShaderInfoLog(vs) ?? "").trim(),
      fragmentLog: (gl.getShaderInfoLog(fs) ?? "").trim(),
      vertexSource: gl.getShaderSource(vs) ?? "",
      fragmentSource: gl.getShaderSource(fs) ?? ""
    });
  };

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(FIGURE);
  const figure = new Group();
  figure.name = "skin-gate-figure";
  figure.rotation.y = YAW;
  figure.add(gltf.scene);

  const meshes: Mesh[] = [];
  const bones: Record<string, Object3D> = {};
  gltf.scene.traverse((o) => {
    if ((o as Bone).isBone) bones[o.name] = o;
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    mesh.userData.slots = slotsOf(mesh);
    meshes.push(mesh);
  });

  const scene = new Scene();
  scene.add(figure);
  const camera = new PerspectiveCamera(CAM.fov, 1, 0.05, 200);
  camera.position.set(CAM.offset[0], CAM.offset[1], CAM.offset[2]);
  camera.lookAt(CAM.look[0], CAM.look[1], CAM.look[2]);
  camera.updateMatrixWorld(true);

  const idle = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
  const normal = new MeshNormalMaterial();

  /** Every slot on one program, so all three passes cover the same geometry. */
  const dress = (pass: Pass) => {
    for (const mesh of meshes) {
      const slots = mesh.userData.slots as string[];
      const list = slots.map((slot) => {
        if (pass === "normal") return normal;
        if (!isMassSlot(slot)) return idle;
        return (pass === "skin" ? skinnedMass(slot as "L3" | "L4") : mass(slot as "L3" | "L4")) as Material;
      });
      (mesh as Mesh & { material: Material | Material[] }).material = slots.length > 1 ? list : list[0];
    }
  };

  const mixer = new AnimationMixer(gltf.scene);
  const clip = gltf.animations.find((c) => c.name === "run");
  if (!clip) throw new Error(`the figure carries no run clip (has ${gltf.animations.map((c) => c.name).join(", ")})`);
  const action: AnimationAction = mixer.clipAction(clip);
  action.reset().setLoop(2201, Infinity).setEffectiveWeight(1).play();
  action.time = RUN_T;
  mixer.update(0);
  figure.updateMatrixWorld(true);

  const rt = new WebGLRenderTarget(VIEW, VIEW, { format: RGBAFormat });

  dress("skin");
  const skin = silhouette(renderer, scene, camera, rt);
  dress("plain");
  const plain = silhouette(renderer, scene, camera, rt);
  dress("normal");
  const ref = silhouette(renderer, scene, camera, rt);

  const wanted = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("pass");
  dress(wanted === "plain" ? "plain" : wanted === "normal" ? "normal" : "skin");
  renderer.setRenderTarget(null);
  renderer.setClearColor(0x05060f, 1);
  renderer.clear();
  renderer.render(scene, camera);

  const now = (a: string, joint: string, b: string) => angleAt(bones[a], bones[joint], bones[b]);

  gate.result = {
    size: [VIEW, VIEW],
    pose: `run @ ${RUN_T}`,
    flexion: {
      kneeL: now("legLU", "legLF", "footL"),
      kneeR: now("legRU", "legRF", "footR"),
      elbowL: now("armLU", "armLF", "handL"),
      elbowR: now("armRU", "armRF", "handR")
    },
    link: { ok: gate.failures.every((f) => f.link), failures: gate.failures.length },
    skin,
    plain,
    normal: ref,
    agree: { skin: agree(skin, ref), plain: agree(plain, ref) },
    patch: splice()
  };
  gate.ready = true;

  return () => {
    rt.dispose();
    renderer.dispose();
  };
}

export default function SkinGate() {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!canvas.current) return;
    let dispose: (() => void) | null = null;
    let alive = true;
    mount(canvas.current)
      .then((d) => {
        if (alive) dispose = d;
        else d();
      })
      .catch((e: unknown) => {
        if (window.__skinGate) window.__skinGate.error = String(e instanceof Error ? e.message : e);
        console.error("[skin-gate]", e);
      });
    return () => {
      alive = false;
      dispose?.();
    };
  }, []);
  return <canvas ref={canvas} width={VIEW} height={VIEW} style={{ width: VIEW, height: VIEW }} />;
}
