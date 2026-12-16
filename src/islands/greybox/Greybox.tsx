/**
 * The greybox cutscene: flat boxes, one light, no post, no ink.
 *
 * The whole point is the motion, so this file is the camera and the figure and
 * nothing else. Six beats on one scroll; the fall is held and ends only when the
 * visitor lands. Every number lives in `scene.ts`.
 */

import { useEffect, useMemo, useRef } from "react";
import { CamTrack, addDrift, operatorDrift, type CamKey } from "./camera";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Color, Group, InstancedMesh, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three";
import {
  ALLEY,
  AT,
  BEATS,
  BODY,
  CRASH,
  DECK,
  EYE,
  GLANCES,
  RUN,
  SHOTS,
  SIGN,
  STREET,
  TOWERS,
  WALL,
  rideFall,
  type Pose
} from "./scene";

const GREY = {
  deck: "#4a4f56",
  mass: "#31353a",
  far: "#2a2d31",
  wall: "#3a3e44",
  window: "#a8b0ba",
  windowDark: "#6c747d",
  ledge: "#c3c9d1",
  lit: "#e6e8ec",
  warm: "#e2cf9e",
  body: "#c6c9ce"
};

const BAND = { lead: 830, fall: 1400, street: 260 };
/** Seconds the recorder gives each band when it steps the sequence itself. */
const SPAN = { fall: 13.5, street: 2.6 };

/** The descent, splined: one path, tangents shared with the run it hands to. */
const DESCENT: CamKey[] = SHOTS.filter((k) => k.id === "drop-in" || k.id === "settle").map((k) => ({ t: k.t, pos: k.pos, look: k.look }));
const TOTAL_DOC = BAND.lead + BAND.fall + BAND.street;

export interface Stats {
  ready: boolean;
  band: string;
  t: number;
  alt: number;
  calls: number;
  fps: number;
  cam?: number[];
  body?: number[];
  pose?: string;
  look?: number[];
  roll?: number;
  fov?: number;
  n?: number;
  scrollTo: (vh: number) => void;
  feed: (px: number) => void;
  land: () => void;
  sample?: (t: number) => unknown;
  step?: (t: number | null) => void;
  timeline?: { seconds: number; lead: number; fall: number; crash: number; street: number };
  telemetry?: () => Record<string, unknown>;
  frame?: Record<string, unknown>;
}

export const stats: Stats = {
  ready: false,
  band: "lead",
  t: 0,
  alt: 0,
  calls: 0,
  fps: 0,
  scrollTo: () => undefined,
  feed: () => undefined,
  land: () => undefined
};

declare global {
  interface Window {
    __greybox?: Stats;
  }
}

const vh = (n: number) => (n / 100) * window.innerHeight;

/* ---------------------------------------------------------------- the set */

/** One instanced grid for the window wall: a few thousand cells, one draw call. */
function WallCells({ cells }: { cells: Array<[number, number, number, number]> }) {
  const ref = useRef<InstancedMesh | null>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    const q = new Quaternion();
    const s = new Vector3(1, 1, 1);
    cells.forEach(([z, y, proud, odd], i) => {
      m.compose(new Vector3(WALL.x - 0.6 - proud, y, z), q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new Color(odd ? GREY.window : GREY.windowDark));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [cells]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, cells.length]}>
      <boxGeometry args={[0.7, 2.0, 3.4]} />
      <meshBasicMaterial vertexColors />
    </instancedMesh>
  );
}

/**
 * The floor, so the run has speed. Paving seams, lane dashes and a few cracks,
 * all instanced into one draw call: a plane of one grey shows nothing about
 * forward motion, and the eye needs something streaming under the camera.
 */
function DeckMarks() {
  const ref = useRef<InstancedMesh | null>(null);
  const marks = useMemo(() => {
    const out: Array<[number, number, number, number, number, number, string]> = [];
    // x, z, width, depth, yaw, height, colour
    for (let z = 20; z <= 82; z += 2.4) out.push([-14, z, 46, 0.07, 0, 0.01, GREY.mass]);
    for (let x = -36; x <= 18; x += 3) out.push([x, 52, 0.06, 62, 0, 0.01, GREY.mass]);
    // Two lane dashes running the way he runs, so the deck streams past.
    for (let z = 24; z <= 82; z += 4) {
      out.push([-9.5, z, 0.16, 2.2, 0, 0.012, GREY.windowDark]);
      out.push([1.5, z, 0.16, 2.2, 0, 0.012, GREY.windowDark]);
    }
    // Cracks: short, off-axis, and only a few.
    const cracks: Array<[number, number, number]> = [[-18, 61, 0.5], [-2, 74, -0.7], [7, 47, 0.9], [-24, 70, 0.3], [12, 66, -0.4]];
    for (const [x, z, r] of cracks) out.push([x, z, 0.05, 5.5, r, 0.011, GREY.mass]);
    return out;
  }, []);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    const q = new Quaternion();
    marks.forEach(([x, z, w, d, yaw, y, colour], i) => {
      q.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
      m.compose(new Vector3(x, y, z), q, new Vector3(w, 1, d));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new Color(colour));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [marks]);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, marks.length]}>
      <boxGeometry args={[1, 0.012, 1]} />
      <meshBasicMaterial vertexColors />
    </instancedMesh>
  );
}

function Set() {
  const deckW = DECK.x1 - DECK.x0;
  const deckD = DECK.z1 - DECK.z0;
  const wall = useMemo(() => {
    const cells: Array<[number, number, number, number]> = [];
    // z down the fall, y down the wall, a relief band every third floor, and an
    // alternating pair of greys: without relief and contrast a fall has no speed.
    const stepZ = (WALL.z1 - WALL.z0) / WALL.cols;
    for (let c = 0; c < WALL.cols; c += 1) {
      for (let r = 0; r < WALL.rows; r += 1) {
        const proud = r % 3 === 0 ? 0.8 : r % 3 === 1 ? -0.35 : 0.25;
        cells.push([WALL.z0 + c * stepZ, -196 + r * WALL.cell.h * 1.15, proud, (c + r) % 2]);
      }
    }
    return cells;
  }, []);

  return (
    <group name="greybox-set">
      {/* The roof he stands on, and its edge. */}
      <mesh position={[(DECK.x0 + DECK.x1) / 2, -0.6, (DECK.z0 + DECK.z1) / 2]}>
        <boxGeometry args={[deckW, 1.2, deckD]} />
        <meshBasicMaterial color={GREY.deck} />
      </mesh>
      <DeckMarks />
      {/* The street, dressed just enough that the crash has a surface to land on. */}
      {[-22, -14, -6, 2, 10, 18].map((x) => (
        <mesh key={`lane${x}`} position={[x, -STREET + 0.03, 596]}>
          <boxGeometry args={[0.18, 0.03, 9]} />
          <meshBasicMaterial color={GREY.windowDark} />
        </mesh>
      ))}
      {[-30, 26].map((x) => (
        <mesh key={`kerb${x}`} position={[x, -STREET + 0.04, 596]}>
          <boxGeometry args={[0.4, 0.05, 46]} />
          <meshBasicMaterial color={GREY.window} />
        </mesh>
      ))}
      {/* The deck's furniture, so a glance at speed has something to catch:
          vents, a stair head, two aerials. Eight boxes, one of each kind. */}
      {[[-22, 132, 5, 1.1, 4], [16, 126, 4, 1.6, 6], [-30, 118, 6, 0.9, 3], [26, 138, 3, 2.2, 3], [-38, 140, 8, 1.2, 5], [34, 120, 5, 1.0, 4]].map(([x, z, w, h, d], i) => (
        <mesh key={`prop${i}`} position={[x, h / 2, z]}>
          <boxGeometry args={[w, h, d]} />
          <meshBasicMaterial color={i % 2 ? GREY.mass : GREY.wall} />
        </mesh>
      ))}
      {[[-12, 136], [9, 124]].map(([x, z], i) => (
        <mesh key={`aerial${i}`} position={[x, 3.5, z]}>
          <boxGeometry args={[0.18, 7, 0.18]} />
          <meshBasicMaterial color={GREY.windowDark} />
        </mesh>
      ))}
      {/* The lip: without it the deck and the void are the same dark value. */}
      <mesh position={[(DECK.x0 + DECK.x1) / 2, 0.04, DECK.z1 - 0.35]}>
        <boxGeometry args={[deckW, 0.09, 0.7]} />
        <meshBasicMaterial color={GREY.windowDark} />
      </mesh>
      <mesh position={[(DECK.x0 + DECK.x1) / 2, 0.5, DECK.z0 + 0.2]}>
        <boxGeometry args={[deckW, 1.0, 0.4]} />
        <meshBasicMaterial color={GREY.mass} />
      </mesh>
      {/* Bulkhead and tank, so the roof edge has something beside it. */}
      <mesh position={[-30, 2.6, 52]}>
        <boxGeometry args={[10, 4, 9]} />
        <meshBasicMaterial color={GREY.mass} />
      </mesh>
      <mesh position={[30, 3.4, 44]}>
        <boxGeometry args={[5, 6, 5]} />
        <meshBasicMaterial color={GREY.mass} />
      </mesh>

      {/* The tower the name is on, across the gap. */}
      <mesh position={[SIGN.x, SIGN.height / 2, SIGN.z]}>
        <boxGeometry args={[SIGN.width, SIGN.height, SIGN.depth]} />
        <meshBasicMaterial color={GREY.mass} />
      </mesh>
      {/* The board: flat, lit, with blocks where the letters go. */}
      <mesh position={[0, (SIGN.board.y0 + SIGN.board.y1) / 2, SIGN.board.z]}>
        <boxGeometry args={[SIGN.board.x1 - SIGN.board.x0, SIGN.board.y1 - SIGN.board.y0, 0.6]} />
        <meshBasicMaterial color={GREY.warm} />
      </mesh>
      {[-21, -12, -3, 7, 17].map((x, i) => (
        <mesh key={i} position={[x, (SIGN.board.y0 + SIGN.board.y1) / 2 + 4, SIGN.board.z + 0.5]}>
          <boxGeometry args={[7, 14, 0.5]} />
          <meshBasicMaterial color={GREY.mass} />
        </mesh>
      ))}

      {/* The wall the fall runs against: a grid of window boxes. */}
      <mesh position={[WALL.x + 2, -60, (WALL.z0 + WALL.z1) / 2]}>
        <boxGeometry args={[4, 160, WALL.z1 - WALL.z0]} />
        <meshBasicMaterial color={GREY.wall} />
      </mesh>
      <WallCells cells={wall} />
      {Array.from({ length: 26 }, (_, i) => (
        <mesh key={`ledge${i}`} position={[WALL.x - 1.1, -196 + i * WALL.cell.h * 1.9, (WALL.z0 + WALL.z1) / 2]}>
          <boxGeometry args={[1.2, 0.35, WALL.z1 - WALL.z0]} />
          <meshBasicMaterial color={GREY.ledge} />
        </mesh>
      ))}

      {/* The street, the five crowns, and the alley mouth. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -STREET, 1200]}>
        <planeGeometry args={[9000, 9000]} />
        <meshBasicMaterial color={GREY.far} />
      </mesh>
      {TOWERS.map(([x, z, w, h], i) => (
        <mesh key={i} position={[x, -STREET + h / 2, z]}>
          <boxGeometry args={[w, h, w]} />
          <meshBasicMaterial color={GREY.mass} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[ALLEY.x + side * (ALLEY.width / 2 + 11), -STREET + 26, ALLEY.z + ALLEY.depth / 2]}>
          <boxGeometry args={[22, 52, ALLEY.depth]} />
          <meshBasicMaterial color={GREY.mass} />
        </mesh>
      ))}
      <mesh position={[ALLEY.x, -STREET + 5, ALLEY.z + ALLEY.depth - 2]}>
        <boxGeometry args={[ALLEY.width, 10, 0.6]} />
        <meshBasicMaterial color={GREY.warm} />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------- the figure */

type Joints = Record<string, Group | null>;

const POSE = (pose: Pose): Record<string, [number, number, number]> => {
  switch (pose) {
    case "run":
      return { chest: [-6, 0, 0], armL: [-50, 0, 12], foreL: [-60, 0, 0], armR: [50, 0, -12], foreR: [-40, 0, 0], legL: [-46, 0, 0], shinL: [56, 0, 0], legR: [46, 0, 0], shinR: [10, 0, 0] };
    case "leap":
      return { chest: [10, 0, 0], armL: [-120, 0, 24], foreL: [-20, 0, 0], armR: [-120, 0, -24], foreR: [-20, 0, 0], legL: [-40, 0, 6], shinL: [80, 0, 0], legR: [-20, 0, -6], shinR: [60, 0, 0] };
    case "fall":
      // The star: arms and legs out, and the root lays the body flat.
      return { chest: [0, 0, 0], armL: [0, 0, 84], foreL: [0, 0, 8], armR: [0, 0, -84], foreR: [0, 0, -8], legL: [4, 0, 34], shinL: [10, 0, 0], legR: [4, 0, -34], shinR: [10, 0, 0] };
    case "splat":
      // Nothing here is vertical: arms out to the sides, legs out, and the root
      // squash in SQUASH flattens the whole rig onto the asphalt. If this
      // silhouette could be mistaken for a standing man it is not a splat.
      return { chest: [0, 0, 0], armL: [0, 0, 92], foreL: [0, 0, 6], armR: [0, 0, -92], foreR: [0, 0, -6], legL: [0, 0, 58], shinL: [0, 0, -8], legR: [0, 0, -58], shinR: [0, 0, 8] };
    case "land":
      return { chest: [22, 0, 0], armL: [-40, 0, 30], foreL: [-10, 0, 0], armR: [-10, 0, -46], foreR: [-70, 0, 0], legL: [-90, 0, 10], shinL: [100, 0, 0], legR: [-90, 0, -10], shinR: [100, 0, 0] };
    case "keel":
      return { chest: [-4, 0, 0], armL: [-140, 0, 70], foreL: [-10, 0, 0], armR: [-140, 0, -70], foreR: [-10, 0, 0], legL: [10, 0, 30], shinL: [20, 0, 0], legR: [10, 0, -30], shinR: [20, 0, 0] };
    case "sit":
      return { chest: [-14, 0, 0], armL: [-20, 0, 30], foreL: [-90, 0, 0], armR: [-20, 0, -30], foreR: [-90, 0, 0], legL: [-80, 0, 14], shinL: [80, 0, 0], legR: [-80, 0, -14], shinR: [80, 0, 0] };
    case "up":
      return { chest: [-4, 0, 0], armL: [-6, 0, 8], foreL: [-14, 0, 0], armR: [-6, 0, -8], foreR: [-14, 0, 0], legL: [2, 0, 3], shinL: [-4, 0, 0], legR: [-2, 0, -3], shinR: [0, 0, 0] };
    default:
      return { chest: [-2, 0, 0], armL: [-5, 0, 8], foreL: [-14, 0, 0], armR: [-5, 0, -8], foreR: [-14, 0, 0], legL: [2, 0, 3], shinL: [-4, 0, 0], legR: [-2, 0, -3], shinR: [0, 0, 0] };
  }
};

// The fall is authored to the lens, not to the body. The camera looks along +x,
// so turning him a quarter turn about the vertical stands his spine upright and
// lays his arms along +-z: every limb lies in the picture plane and none of it
// foreshortens into the view vector. Any root tilt reintroduces exactly that.
const YAW: Partial<Record<Pose, number>> = { fall: 0 };
// Face down and spine along the drop: a skydiver, not a man in a lift shaft.
const FALL_TILT = Math.PI / 2;
// Squash and stretch, on the ground: wider than tall, at every frame.
const SQUASH: Partial<Record<Pose, [number, number, number]>> = { splat: [1.55, 0.26, 1.55] };
const TILT: Partial<Record<Pose, number>> = { fall: FALL_TILT, keel: -Math.PI / 2 };

function Figure({ joints, host }: { joints: React.RefObject<Joints>; host: React.RefObject<Group | null> }) {
  const box = (color: string) => <meshBasicMaterial color={color} />;
  return (
    <group ref={host} visible={false}>
      <group ref={(n) => void (joints.current.root = n)}>
        <group ref={(n) => void (joints.current.hips = n)} position={[0, 0.92, 0]}>
          <mesh position={[0, -0.1, 0]}><boxGeometry args={[0.34, 0.26, 0.22]} />{box(GREY.body)}</mesh>
          <group ref={(n) => void (joints.current.legL = n)} position={[0.11, -0.06, 0]}>
            <mesh position={[0, -0.22, 0]}><boxGeometry args={[0.16, 0.44, 0.16]} />{box(GREY.body)}</mesh>
            <group ref={(n) => void (joints.current.shinL = n)} position={[0, -0.44, 0]}>
              <mesh position={[0, -0.21, 0]}><boxGeometry args={[0.14, 0.42, 0.14]} />{box(GREY.body)}</mesh>
            </group>
          </group>
          <group ref={(n) => void (joints.current.legR = n)} position={[-0.11, -0.06, 0]}>
            <mesh position={[0, -0.22, 0]}><boxGeometry args={[0.16, 0.44, 0.16]} />{box(GREY.body)}</mesh>
            <group ref={(n) => void (joints.current.shinR = n)} position={[0, -0.44, 0]}>
              <mesh position={[0, -0.21, 0]}><boxGeometry args={[0.14, 0.42, 0.14]} />{box(GREY.body)}</mesh>
            </group>
          </group>
          <group ref={(n) => void (joints.current.chest = n)} position={[0, 0.3, 0]}>
            <mesh position={[0, 0.1, 0]}><boxGeometry args={[0.44, 0.38, 0.24]} />{box(GREY.body)}</mesh>
            <group ref={(n) => void (joints.current.head = n)} position={[0, 0.3, 0]}>
              <mesh position={[0, 0.14, 0]}><boxGeometry args={[0.24, 0.28, 0.26]} />{box(GREY.body)}</mesh>
            </group>
            <group ref={(n) => void (joints.current.armL = n)} position={[0.24, 0.22, 0]}>
              <mesh position={[0, -0.16, 0]}><boxGeometry args={[0.12, 0.32, 0.12]} />{box(GREY.body)}</mesh>
              <group ref={(n) => void (joints.current.foreL = n)} position={[0, -0.32, 0]}>
                <mesh position={[0, -0.15, 0]}><boxGeometry args={[0.1, 0.3, 0.1]} />{box(GREY.body)}</mesh>
              </group>
            </group>
            <group ref={(n) => void (joints.current.armR = n)} position={[-0.24, 0.22, 0]}>
              <mesh position={[0, -0.16, 0]}><boxGeometry args={[0.12, 0.32, 0.12]} />{box(GREY.body)}</mesh>
              <group ref={(n) => void (joints.current.foreR = n)} position={[0, -0.32, 0]}>
                <mesh position={[0, -0.15, 0]}><boxGeometry args={[0.1, 0.3, 0.1]} />{box(GREY.body)}</mesh>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

/* --------------------------------------------------------------- the drive */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const rad = (d: number) => (d * Math.PI) / 180;

/**
 * Cubic-bezier easing, solved the way the browser does it. The built-in curves
 * are too weak for a camera: `ease` is almost symmetric, and a symmetric curve
 * is why an equal-in-and-out pan reads as machinery.
 */
const bezier = (x1: number, y1: number, x2: number, y2: number) => {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number) => ((ay * u + by) * u + cy) * u;
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return (x: number) => {
    let u = clamp(x);
    for (let n = 0; n < 6; n += 1) {
      const d = dx(u);
      if (Math.abs(d) < 1e-4) break;
      u -= (sx(u) - x) / d;
    }
    return sy(clamp(u));
  };
};
/** Settling into place, and the drawer that brings the opening descent in. */
const ARRIVE = bezier(0.23, 1, 0.32, 1);
const DRAWER = bezier(0.32, 0.72, 0, 1);
/** Movement across the frame: fast out of the gate, long tail into the settle. */
const ACROSS = bezier(0.77, 0, 0.175, 1);
const easeSegment = (id: string) => (id === "settle" ? DRAWER : id === "hand-off" ? ARRIVE : id === "back" ? ACROSS : ACROSS);

function Driver({ joints, host }: { joints: React.RefObject<Joints>; host: React.RefObject<Group | null> }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const tRef = useRef(0);
  const mode = useRef<"lead" | "fall" | "crash" | "street">("lead");
  const crashT = useRef(0);
  const bobPh = useRef(0);
  const track = useRef(new CamTrack(DESCENT));
  const forced = useRef<number | null>(null);
  const leadAtRef = useRef<(t: number) => { pos: [number, number, number]; look: [number, number, number]; fov: number; roll: number; pose: Pose; body: [number, number, number] }>(() => ({ pos: [0, 0, 0], look: [0, 0, -1], fov: 50, roll: 0, pose: "hide", body: [0, 0, 0] }));
  const speed = useRef(0);
  const extra = useRef(0);
  const fps = useRef({ at: 0, n: 0 });

  useEffect(() => {
    const land = () => {
      if (mode.current !== "fall") return;
      mode.current = "crash";
      crashT.current = 0;
    };
    stats.scrollTo = (target: number) => {
      window.scrollTo({ top: Math.round(vh(target)), behavior: "instant" as ScrollBehavior });
    };
    stats.feed = (px: number) => {
      extra.current += px;
    };
    stats.land = land;
    stats.sample = (tt: number) => leadAtRef.current(tt);
    stats.timeline = { seconds: AT.fallStart + SPAN.fall + AT.crash + SPAN.street, lead: AT.fallStart, fall: SPAN.fall, crash: AT.crash, street: SPAN.street };
    stats.step = (tt: number | null) => {
      forced.current = tt;
    };
    stats.telemetry = () => ({ ...(stats.frame ?? {}) });
    window.__greybox = stats;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "l") land();
    };
    const onWheel = (e: WheelEvent) => {
      if (mode.current !== "fall") return;
      const bottom = window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2;
      if (bottom) extra.current += e.deltaY;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
      delete window.__greybox;
    };
  }, []);

  /**
   * The lead, as a pure function of time: the descent splined, then the run as
   * a distance, then a cut onto the fall rig. Pure so that the boundary
   * velocities can be measured at any t rather than guessed at.
   */
  const leadAt = (t: number): { pos: [number, number, number]; look: [number, number, number]; fov: number; roll: number; pose: Pose; body: [number, number, number] } => {
    const drift = operatorDrift(t);
    if (t < RUN.t0) {
      const c = track.current.at(t);
      return { pos: addDrift(c.pos, t), look: c.look, fov: 50 + 4 * (1 - Math.min(1, t / 2.6)), roll: drift.roll, pose: "hide", body: [RUN.x, 0, RUN.z0] };
    }
    if (t < RUN.jump) {
      // Full speed from the first frame: the descent hands over at 5.5 m/s, so
      // there is no acceleration out of rest and no seam to hear.
      // Constant speed out of the handover, then one linear brake that lands him
      // on the parapet at rest exactly at RUN.tEnd. The brake is geometry, not a
      // clamp: a clamp would stop 5.5 m/s dead in a frame.
      const T = RUN.tEnd - RUN.t0;
      const tb = Math.min(T * 0.6, (2 * RUN.brakeDist) / RUN.vmax);
      const cruiseEnd = T - tb;
      const tr = t - RUN.t0;
      const sCruise = RUN.dist - (RUN.vmax * tb) / 2;
      let s: number;
      let v: number;
      if (tr <= 0) {
        s = 0;
        v = RUN.vmax;
      } else if (tr < cruiseEnd) {
        s = RUN.vmax * tr;
        v = RUN.vmax;
      } else {
        const u = Math.min(1, (tr - cruiseEnd) / tb);
        s = sCruise + RUN.vmax * tb * (u - (u * u) / 2);
        v = RUN.vmax * (1 - u);
      }
      s = Math.min(s, RUN.dist);
      let turned = 0;
      let yawOff = 0;
      let pitchOff = 0;
      let headRoll = 0;
      for (const g of GLANCES) {
        const tIn = t - g.t;
        if (tIn < 0) continue;
        let k = 0;
        if (tIn < g.travel) k = ACROSS(tIn / g.travel) * 1.018;
        else if (tIn < g.travel + g.hold) k = 1;
        else if (tIn < g.travel + g.hold + g.ret) k = 1 - ARRIVE((tIn - g.travel - g.hold) / g.ret);
        else continue;
        turned = Math.max(turned, Math.min(1, k));
        yawOff += g.yaw * k;
        pitchOff += g.pitch * k;
        headRoll += rad(-1.8 * g.dir) * k;
      }
      const ph = Math.PI * 2 * RUN.stride * tr;
      const amp = (v / RUN.vmax) * (1 - (1 - RUN.turnedBob) * turned);
      const sway = RUN.sway * Math.sin(ph / 2) * amp;
      let lift = 0;
      const push = RUN.push;
      const p = t - RUN.tEnd;
      if (p > 0) {
        const c1 = push.crouch;
        const c2 = c1 + push.extend;
        const c3 = c2 + push.hang;
        const c4 = c3 + push.catch;
        if (p < c1) lift = -push.down * ARRIVE(p / c1);
        else if (p < c2) lift = -push.down + (push.down + push.up) * ACROSS((p - c1) / push.extend);
        else if (p < c3) lift = push.up;
        else if (p < c4) lift = push.up - push.land * ARRIVE((p - c3) / push.catch);
        else lift = push.up - push.land;
      }
      // Over the edge with him for a fifth of a second before the cut: the
      // fall rig is already diving when the edit lands, so the edit is invisible.
      const overEdge = t > RUN.tEnd + RUN.push.crouch + RUN.push.extend + RUN.push.hang + RUN.push.catch ? t - (RUN.tEnd + RUN.push.crouch + RUN.push.extend + RUN.push.hang + RUN.push.catch) : 0;
      const dropped = -0.5 * 60 * overEdge * overEdge;
      const arrive = Math.min(1, Math.max(0, (s - RUN.dist * 0.55) / (RUN.dist * 0.45)));
      const ahead = 14 - 4 * arrive;
      const yaw = rad(yawOff);
      const eye = [RUN.x + sway, EYE + RUN.bob * Math.sin(ph) * amp + lift - 0.02 * arrive + dropped, RUN.z0 + s + overEdge * 3];
      return {
        pos: addDrift(eye as [number, number, number], t),
        look: [eye[0] + Math.sin(yaw) * ahead - 5 * arrive, EYE - 0.26 + ahead * Math.tan(rad(pitchOff)) - 2.4 * arrive - overEdge * 30, RUN.z0 + s + Math.cos(yaw) * ahead],
        fov: 50 + RUN.widen * (v / RUN.vmax),
        roll: drift.roll + rad(RUN.roll) * Math.sin(ph / 2 + 0.6) * amp * (1 - 2 * turned) + headRoll,
        pose: "hide",
        body: [RUN.x, 0, RUN.z0 + s]
      };
    }
    // The cut: no lerp. The fall rig is already moving when the edit lands.
    const fall = [RUN.x - 1, -(t - RUN.jump) * 26, RUN.z0 + RUN.dist + (t - RUN.jump) * 16] as [number, number, number];
    const ride = rideFall(fall);
    return { pos: addDrift(ride.pos, t), look: ride.look, fov: 50, roll: drift.roll, pose: "fall", body: fall };
  };

  leadAtRef.current = leadAt;

  useFrame((state, raw) => {
    const dt = Math.min(raw, 0.05);
    const docVh = mode.current === "street" || mode.current === "crash" ? TOTAL_DOC : BAND.lead + BAND.fall;
    document.documentElement.style.setProperty("--doc-vh", `${docVh}vh`);
    // Deterministic capture: when a sequence time is forced, every band is
    // derived from it and nothing waits on wall time or on a scroll event.
    const f = forced.current;
    if (f !== null) {
      if (f < AT.fallStart) {
        mode.current = "lead";
      } else if (f < AT.fallStart + SPAN.fall) {
        mode.current = "fall";
      } else if (f < AT.fallStart + SPAN.fall + AT.crash) {
        mode.current = "crash";
        crashT.current = f - AT.fallStart - SPAN.fall;
      } else {
        mode.current = "street";
      }
    }
    const forcedPos =
      f === null
        ? null
        : f < AT.fallStart
          ? (f / AT.fallStart) * BAND.lead
          : f < AT.fallStart + SPAN.fall
            ? BAND.lead + ((f - AT.fallStart) / SPAN.fall) * BAND.fall
            : f < AT.fallStart + SPAN.fall + AT.crash
              ? BAND.lead + BAND.fall
              : BAND.lead + BAND.fall + ((f - AT.fallStart - SPAN.fall - AT.crash) / SPAN.street) * BAND.street;
    const pos = forcedPos ?? clamp((window.scrollY / window.innerHeight) * 100, 0, docVh);

    let camPos: [number, number, number] = [0, 0, 0];
    let camLook: [number, number, number] = [0, 0, -1];
    let fov = 50;
    let pose: Pose = "hide";
    let bodyPos: [number, number, number] = [0, 0, 0];
    let band = "lead";
    let camRoll = 0;

    if (mode.current === "crash") {
      crashT.current = forced.current !== null ? Math.min(AT.crash, crashT.current) : Math.min(AT.crash, crashT.current + dt);
      band = "crash";
      const t = crashT.current;
      let i = 1;
      while (i < CRASH.length && t > CRASH[i].t) i += 1;
      const a = CRASH[i - 1];
      const b = CRASH[Math.min(i, CRASH.length - 1)];
      const f = b.t === a.t ? 0 : clamp((t - a.t) / (b.t - a.t));
      const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
      const mix = (u: number[], w: number[]) => [u[0] + (w[0] - u[0]) * e, u[1] + (w[1] - u[1]) * e, u[2] + (w[2] - u[2]) * e] as [number, number, number];
      camPos = addDrift(mix(a.pos, b.pos), t);
      camLook = mix(a.look, b.look);
      // A held composition is still a held breath: it keeps creeping forward.
      camPos[2] += t * 0.45;
      // The lens taking the floor, 0.12 s of it.
      if (t > 1.4 && t < 1.52) camPos[1] += Math.sin((t - 1.4) * 180) * 0.06 * (1 - (t - 1.4) / 0.12);
      pose = t < 2.4 ? "fall" : t < 3.3 ? "splat" : t < 3.9 ? "keel" : t < 4.3 ? "sit" : "up";
      // He lands in the open stretch of street, not against a tower base: the
      // crash shot needs asphalt behind him as well as under him.
      bodyPos = t < 2.4 ? [0, -STREET + 40 * (1 - (t / 2.4) ** 2), 592] : [0, -STREET, 592];
      if (crashT.current >= AT.crash) {
        mode.current = "street";
        stats.scrollTo(BAND.lead + BAND.fall + 2);
      }
    } else if (mode.current === "fall" || (mode.current === "lead" && pos > BAND.lead)) {
      mode.current = "fall";
      band = "fall";
      const u = (pos - BAND.lead) / BAND.fall + extra.current / vh(BAND.fall);
      // Asymptotic: he never reaches the street on his own.
      const alt = -STREET + 40 + (STREET - 40) * (1 - clamp(u / 0.9));
      const z = 96 + (592 - 96) * clamp(alt === -STREET + 40 ? 1 : (96 - alt) / 96);
      bodyPos = [-10, alt, z];
      pose = "fall";
      const ride = rideFall(bodyPos);
      camPos = addDrift(ride.pos, tRef.current + u * 12);
      camLook = ride.look;
      band = "fall";
      void BEATS;
    } else if (mode.current === "street") {
      band = "street";
      const u = clamp((pos - (BAND.lead + BAND.fall)) / BAND.street);
      const fish = SHOTS.find((s) => s.id === "fishbowl")!;
      const alley = SHOTS.find((s) => s.id === "alley")!;
      const f = u < 0.62 ? u / 0.62 : (u - 0.62) / 0.38;
      const a = u < 0.62 ? fish : alley;
      const b = u < 0.62 ? fish : alley;
      void b;
      camPos = [a.pos[0], a.pos[1], a.pos[2] + u * 6];
      camLook = [
        a.look[0] * (u < 0.62 ? 1 : 1 - f),
        a.look[1] + (u < 0.62 ? 0 : -a.look[1] * f),
        a.look[2] + (u < 0.62 ? 0 : (alley.look[2] - a.look[2]) * f)
      ];
      fov = u < 0.62 ? 62 + 24 * f : 86 - 24 * f;
      pose = "up";
      bodyPos = [2, -STREET, 470 + u * 30];
    } else {
      // Beats 1–3: one path. The descent is a spline, the run is a distance,
      // and they meet with the same velocity in both — see leadAt below.
      band = "lead";
      const t = (pos / BAND.lead) * AT.fallStart;
      tRef.current = t;
      const f = leadAt(t);
      camPos = f.pos;
      camLook = f.look;
      fov = f.fov;
      camRoll += f.roll;
      pose = f.pose;
      bodyPos = f.body;
    }

    camera.position.set(camPos[0], camPos[1], camPos[2]);
    camera.lookAt(camLook[0], camLook[1], camLook[2]);
    if (camRoll !== 0) camera.rotateZ(camRoll);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    // The figure.
    const h = host.current;
    if (h) {
      h.visible = pose !== "hide";
      h.position.set(bodyPos[0], bodyPos[1], bodyPos[2]);
      h.rotation.set(0, YAW[pose] ?? Math.PI, 0);
      h.rotateX(TILT[pose] ?? 0);
      const sq = SQUASH[pose] ?? [1, 1, 1];
      const k = 1 - Math.exp(-16 * dt);
      h.scale.set(
        h.scale.x + (sq[0] - h.scale.x) * k,
        h.scale.y + (sq[1] - h.scale.y) * k,
        h.scale.z + (sq[2] - h.scale.z) * k
      );
      const target = POSE(pose);
      for (const [name, group] of Object.entries(joints.current)) {
        if (!group) continue;
        const want = target[name] ?? [0, 0, 0];
        group.rotation.x += (rad(want[0]) - group.rotation.x) * (1 - Math.exp(-14 * dt));
        group.rotation.y += (rad(want[1]) - group.rotation.y) * (1 - Math.exp(-14 * dt));
        group.rotation.z += (rad(want[2]) - group.rotation.z) * (1 - Math.exp(-14 * dt));
      }
    }

    stats.band = band;
    stats.t = tRef.current;
    stats.alt = -bodyPos[1];
    stats.cam = camPos.map((n) => Math.round(n * 10) / 10);
    stats.body = bodyPos.map((n) => Math.round(n * 10) / 10);
    stats.pose = pose;
    stats.look = camLook.map((n) => Math.round(n * 10) / 10);
    stats.roll = Math.round((camRoll * 180) / Math.PI * 10) / 10;
    stats.fov = fov;
    stats.frame = {
      t: tRef.current,
      band,
      pose,
      pos: [camera.position.x, camera.position.y, camera.position.z].map((n) => Math.round(n * 1000) / 1000),
      rot: [camera.rotation.x, camera.rotation.y, camera.rotation.z].map((n) => Math.round(n * 10000) / 10000),
      fov: Math.round(camera.fov * 100) / 100
    };
    stats.calls = gl.info.render.calls;
    stats.n = (stats.n ?? 0) + 1;
    const now = state.clock.elapsedTime;
    fps.current.n += 1;
    if (now - fps.current.at > 0.5) {
      stats.fps = Math.round(fps.current.n / (now - fps.current.at));
      fps.current = { at: now, n: 0 };
    }
    stats.ready = true;
  });

  return null;
}

/* ------------------------------------------------------------------- route */

function Hud() {
  const alt = useRef<HTMLSpanElement | null>(null);
  const band = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (alt.current) alt.current.textContent = `${Math.max(0, Math.round(stats.alt))} m`;
      if (band.current) band.current.textContent = stats.band;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="gb-hud">
      <p>
        <span ref={alt}>0 m</span> · <span ref={band}>lead</span>
      </p>
      <button type="button" onClick={() => stats.land()}>
        Land
      </button>
    </div>
  );
}

export default function Greybox() {
  const joints = useRef<Joints>({});
  const host = useRef<Group | null>(null);
  return (
    <>
    <Canvas camera={{ fov: 50, near: 0.1, far: 4000 }} style={{ position: "fixed", inset: 0 }}>
      <color attach="background" args={["#16181c"]} />
      <hemisphereLight args={["#c9ced6", "#22252a", 1.15]} />
      <directionalLight position={[60, 120, 30]} intensity={1.5} />
      <directionalLight position={[-80, 40, -60]} intensity={0.5} />
      <Set />
      <Figure joints={joints} host={host} />
      <Driver joints={joints} host={host} />
    </Canvas>
    <Hud />
    </>
  );
}
