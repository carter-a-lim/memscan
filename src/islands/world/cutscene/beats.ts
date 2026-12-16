/**
 * The cutscene spine, as data.
 *
 * Six beats, one scroll, and a fall that does not end by itself. Everything is
 * authored in metres in a single frame: x right, y up from the street, z toward
 * the plaza. The origin is the midpoint of MEMS's south face at street level, so
 * the sign's board sits at z = 0 and the avenue runs away from it in +z.
 *
 * No component owns the camera: this file does. A beat's geometry places itself
 * in metres against `FRAME` and the camera keys here, never against a raw scroll
 * number.
 */

import { ALT_SCALE } from "../manifest";
import { STREAM } from "./content";

export { ALT_SCALE };

/** The set, in metres. One roof, one sign, one avenue, one landing. */
export const FRAME = {
  deckY: 575,
  /** The deck: it runs back from the tower, and off to the right. */
  deck: { x0: -12, x1: 90, z0: 24, z1: 60 },
  memsFace: 0,
  memsHalfWidth: 33,
  memsTip: 620,
  /** The board the name is set on, and the subtitle band under it. */
  board: { x0: -28, x1: 28, y0: 590, y1: 617, z: 0.6 },
  /** The avenue between the deck and the tower's foot. */
  avenue: 24,
  /**
   * The wall he falls beside, and the record lives on it: one lit band of
   * windows per floor, endless in both directions, close enough that its top
   * and bottom edges never enter the frame during the fall.
   */
  wall: { x: 18, z0: -60, z1: 1700, y0: 0, y1: 620 },
  /** Where he comes down: the plaza rim, the shipped 2 m station's ground track. */
  land: { x: 0, y: 0, z: 1587 },
  /** The alley mouth: the hinge of beat 5, the only warm light in the frame. */
  alley: { x: -26, z: 1655, width: 7 },
  eye: 1.7
} as const;

/**
 * Where the cutscene's own origin sits in the site's units: MEMS's south face.
 * The landing point (`FRAME.land.z` = 1 587 m) resolves to −812 units, which is
 * the shipped 2 m station's ground track, so the crash frame is the approved
 * one and no component has to be moved for the cutscene.
 */
export const ORIGIN_Z = -1309;

export type Pose = "hide" | "stand" | "turn" | "run" | "leap" | "fall" | "land" | "keel" | "sit" | "up";

/* ----------------------------------------------------------------------------
 * Bands. The document is not one fraction: the fall is a held state with its own
 * 1 600 vh of band, and the street exists only once the visitor lands.
 * -------------------------------------------------------------------------- */

export interface Band {
  id: "roof" | "jump" | "fall" | "street";
  vh: number;
  /** The stretch of camera-key phase this band covers. */
  phase: [number, number];
}

export const BANDS: Band[] = [
  { id: "roof", vh: 160, phase: [0, 0.16] },
  { id: "jump", vh: 240, phase: [0.16, 0.4] },
  { id: "fall", vh: 1600, phase: [0.4, 0.66] },
  { id: "street", vh: 260, phase: [0.78, 1] }
];

export const bandStart = (id: Band["id"]) =>
  BANDS.slice(0, BANDS.findIndex((b) => b.id === id)).reduce((sum, b) => sum + b.vh, 0);

export const STREET_START_VH = bandStart("street");
export const DOC_VH_BEFORE_LANDING = bandStart("street");
export const DOC_VH_AFTER_LANDING = STREET_START_VH + 260;

/** The fall's altitude curve: asymptotic, and it never reaches the street. */
export const FALL = { top: 560, floor: 40, reach: 0.85 };

export function fallAlt(u: number): number {
  const t = Math.min(1, Math.max(0, u) / FALL.reach);
  return FALL.floor + (FALL.top - FALL.floor) * (1 - t);
}

/** Items of the stream that have already gone past at this altitude. */
export function streamPassed(alt: number): number {
  return STREAM.filter((item) => alt <= item.altM).length;
}

export interface Beat {
  id: string;
  n: string;
  title: string;
  note: string;
  still: string;
}

export const BEATS: Beat[] = [
  { id: "roof", n: "01", title: "The roof and the sign", note: "First person. CARTER LIM across MEMS, nothing else in frame.", still: "01-roof" },
  { id: "jump", n: "02", title: "The run, the jump, the pan", note: "Two glances at the signage, then off the edge with the wrist up.", still: "02-jump" },
  { id: "fall", n: "03", title: "The fall", note: "Unbounded. The record streams past on the walls.", still: "03-fall" },
  { id: "crash", n: "04", title: "The crash", note: "Three-point landing, one bolt, flat on his back, up. Fixed.", still: "04-crash" },
  { id: "skyline", n: "05", title: "The street and the skyline", note: "The five towers are the five projects, and a side street is open.", still: "05-skyline" },
  { id: "street", n: "06", title: "The end of the street", note: "Level, down the avenue to the plaza. Contact.", still: "06-street" }
];

/* ----------------------------------------------------------------------------
 * The figure.
 * -------------------------------------------------------------------------- */

export type Vec3 = [number, number, number];

/** Named moments, in camera-key phase. */
export const AT = { boardUp: 0.16, backedUp: 0.23, edge: 0.3, cleared: 0.4, land: 0.78 } as const;

const BODY_KEYS: Array<[number, Vec3, Pose]> = [
  [0, [-4, 575, 46], "hide"],
  // He is the camera through beat 1 and the walk to the edge. The hand-off is
  // the jump: the camera stays on the parapet and he keeps going, which is the
  // only reason a first-person opening works at all.
  [0.28, [-8, 575.2, 56], "hide"],
  [0.3, [-9, 575.6, 61], "leap"],
  [0.34, [-9.6, 520, 92], "fall"],
  [0.4, [-12, 470, 340], "fall"]
];

/** The arc: his ground track as a function of altitude, launch to landing. */
export function arcAt(alt: number): Vec3 {
  const f = Math.min(1, Math.max(0, (575 - alt) / 573));
  return [-9 + 9 * f, alt, 61 + (FRAME.land.z - 61) * f];
}

/** Where he is and what he is doing, before the fall has its own state. */
export function bodyAt(phase: number): { pos: Vec3; pose: Pose } {
  const p = Math.min(0.4, Math.max(0, phase));
  for (let i = 1; i < BODY_KEYS.length; i += 1) {
    const [p1, pos1, pose1] = BODY_KEYS[i];
    if (p <= p1) {
      const [p0, pos0, pose0] = BODY_KEYS[i - 1];
      const f = (p - p0) / (p1 - p0 || 1);
      return {
        pos: [
          pos0[0] + (pos1[0] - pos0[0]) * f,
          pos0[1] + (pos1[1] - pos0[1]) * f,
          pos0[2] + (pos1[2] - pos0[2]) * f
        ],
        pose: pose1 === "hide" ? pose0 : pose1
      };
    }
  }
  return { pos: BODY_KEYS[BODY_KEYS.length - 1][1], pose: "leap" };
}

/* ----------------------------------------------------------------------------
 * Beat 4: a fixed 2.8 s. No input, no scroll.
 * -------------------------------------------------------------------------- */

export const CRASH_SECONDS = 4.6;
/** The bolt lets go of the sign's frame and is in the air from here. */
export const CRASH_BOLT = { from: 3.4, hit: 3.9 };
/** The camera reaches the floor before he does, and the lens jolts. */
export const CRASH_CAMERA_LANDS = 1.4;
/** He hits the slab. */
export const CRASH_SPLAT = 2.4;

export function crashAlt(t: number): number {
  if (t >= CRASH_SPLAT) return 0;
  const u = t / CRASH_SPLAT;
  return FALL.floor * (1 - u * u);
}

export function crashBody(t: number): { pos: Vec3; pose: Pose } {
  const alt = crashAlt(t);
  const [x, , z] = arcAt(alt);
  if (t < CRASH_SPLAT) return { pos: [x, alt, z], pose: "fall" };
  if (t < CRASH_BOLT.hit) return { pos: [0, 0, FRAME.land.z], pose: "land" };
  if (t < 4.1) return { pos: [0.6, 0, FRAME.land.z + 2.5], pose: "keel" };
  if (t < 4.4) return { pos: [0.2, 0, FRAME.land.z + 2.2], pose: "sit" };
  return { pos: [0, 0, FRAME.land.z + 3], pose: "up" };
}

/**
 * The crash shot, and the reason a first-person opening works: the camera stops
 * being him at the edge, falls ahead of him, lands first, catches itself, and
 * tilts up to watch him arrive. Its own descent is the only moment the city is
 * seen from above, so the far carpet has to read in the first second.
 */
export function crashCam(t: number): { pos: Vec3; look: Vec3 } {
  const land = FRAME.land;
  const keys: Array<[number, Vec3, Vec3]> = [
    // Leaving him, high over the avenue, city below.
    [0, [-24, 46, land.z - 120], [0, 20, land.z - 40]],
    [0.5, [-14, 34, land.z - 60], [0, 12, land.z]],
    [1.0, [-2, 18, land.z - 22], [0, 6, land.z - 2]],
    // Down, and caught.
    [CRASH_CAMERA_LANDS, [3.6, 0.55, land.z - 3.2], [-1, 0.5, land.z + 1]],
    [1.8, [3.7, 0.6, land.z - 3.0], [-0.6, 1.6, land.z + 1.5]],
    // Tilted up at him, and then he arrives.
    [CRASH_SPLAT, [3.8, 0.7, land.z - 3.0], [0, 6, land.z + 1]],
    [3.0, [4.0, 0.8, land.z - 3.1], [0, 1.0, land.z + 2]],
    [CRASH_BOLT.hit, [4.2, 0.9, land.z - 3.0], [0.4, 0.9, land.z + 2.4]],
    [4.2, [4.3, 1.2, land.z - 3.2], [0.3, 0.9, land.z + 2.6]],
    [CRASH_SECONDS, [4.2, 1.5, land.z - 3.4], [0, 1.6, land.z + 3]]
  ];
  for (let i = 1; i < keys.length; i += 1) {
    if (t <= keys[i][0]) {
      const [t0, p0, l0] = keys[i - 1];
      const [t1, p1, l1] = keys[i];
      const f = (t - t0) / (t1 - t0 || 1);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
      const mix = (a: Vec3, b: Vec3): Vec3 => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
      const pos = mix(p0, p1);
      // The lens taking the floor: 0.12 s, 0.06 m, right as it lands.
      if (t > CRASH_CAMERA_LANDS && t < CRASH_CAMERA_LANDS + 0.12) {
        const s = 1 - (t - CRASH_CAMERA_LANDS) / 0.12;
        pos[1] += Math.sin((t - CRASH_CAMERA_LANDS) * 180) * 0.06 * s;
      }
      return { pos, look: mix(l0, l1) };
    }
  }
  const last = keys[keys.length - 1];
  return { pos: last[1], look: last[2] };
}

/* ----------------------------------------------------------------------------
 * Camera keys, by phase. Beats 1, 2 and the street are staged; the fall rides.
 * -------------------------------------------------------------------------- */

export interface CamKey {
  k: number;
  pos: Vec3;
  look: Vec3;
}

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

export const CAM_KEYS: CamKey[] = [
  // 01 — first person, and the camera *is* his head: the sign above the deck's
  // far edge, then a glance left, a glance right, then down over the edge he is
  // walking at.
  { k: 0, pos: [-4, FRAME.deckY + FRAME.eye, 46], look: [-4, 604, 1] },
  { k: 0.05, pos: [-4, FRAME.deckY + FRAME.eye, 46.2], look: [-4, 602, 1] },
  { k: 0.07, pos: [-4.2, FRAME.deckY + FRAME.eye, 46.4], look: [-56, 592, 14] },
  { k: 0.1, pos: [-4.2, FRAME.deckY + FRAME.eye, 47], look: [-4, 600, 1] },
  { k: 0.12, pos: [-3.6, FRAME.deckY + FRAME.eye, 47.6], look: [42, 596, 12] },
  { k: 0.16, pos: [-4, FRAME.deckY + FRAME.eye, 49], look: [-4, 520, 26] },

  // 02 — the walk to the edge, head down at the drop, and the hand-off: the
  // camera stops at the parapet while he does not.
  { k: 0.22, pos: [-6, FRAME.deckY + FRAME.eye, 53], look: [-6, 512, 34] },
  { k: 0.27, pos: [-8, FRAME.deckY + FRAME.eye, 57], look: [-8, 470, 46] },
  { k: 0.3, pos: [-9, FRAME.deckY + 1.8, 59.2], look: [-9, 520, 76] },
  { k: 0.33, pos: [-9, FRAME.deckY + 1.8, 59.8], look: [-9.4, 470, 96] },
  { k: 0.36, pos: [-9, FRAME.deckY + 1.6, 60.2], look: [-9.8, 430, 140] },
  { k: 0.4, pos: [-9, FRAME.deckY + 1.4, 60.6], look: [-11, 400, 230] },

  // 05–06 — the street plate, once he has landed. The look-up is a fishbowl.
  { k: 0.78, pos: [4.2, 1.5, FRAME.land.z - 3.4], look: [0, 1.6, FRAME.land.z + 3] },
  { k: 0.8, pos: [2.0, 2.0, FRAME.land.z + 12], look: [-120, 240, FRAME.land.z - 420] },
  { k: 0.84, pos: [1.0, 2.0, FRAME.land.z + 18], look: [-40, 380, FRAME.land.z - 520] },
  { k: 0.88, pos: [0.6, 2.0, FRAME.land.z + 26], look: [0, 420, FRAME.land.z - 560] },
  { k: 0.9, pos: [0.2, 2.0, FRAME.land.z + 34], look: [-48, 96, FRAME.land.z + 30] },
  { k: 0.92, pos: [0.0, 2.0, FRAME.land.z + 40], look: [FRAME.alley.x - 4, 12, FRAME.alley.z + 6] },
  { k: 0.96, pos: [0.0, 2.0, FRAME.land.z + 44], look: [0, 14, FRAME.land.z - 240] },
  { k: 1, pos: [0.0, 2.0, FRAME.land.z + 46], look: [0, 12, FRAME.land.z - 260] }
];

/**
 * How the fall rides him: **parallel**, his whole silhouette against the wall.
 *
 * Carter's shot: side-on, camera parallel to him, ground never in frame — the
 * frame is his body and a wall of windows streaking upward. So the camera sits
 * beside him at his own altitude, between him and the street, level, and the
 * wall behind him is the record.
 */
function fallRide(_alt: number): { off: Vec3; aim: Vec3 } {
  return { off: [-6.5, 0.9, 0], aim: [0, 4.5, 0] };
}

/** Vertical fov, keyed on the camera phase. Beat 5 is the fishbowl. */
const FOV_KEYS: Array<[number, number]> = [
  [0, 50],
  [0.78, 50],
  [0.82, 74],
  [0.92, 72],
  [1, 58]
];

export function fovAt(phase: number): number {
  const p = Math.min(1, Math.max(0, phase));
  for (let i = 1; i < FOV_KEYS.length; i += 1) {
    if (p <= FOV_KEYS[i][0]) {
      const [k0, v0] = FOV_KEYS[i - 1];
      const [k1, v1] = FOV_KEYS[i];
      const f = (p - k0) / (k1 - k0 || 1);
      return v0 + (v1 - v0) * f;
    }
  }
  return 58;
}

/** The barrel, ramped with the fov and applied before the ink. */
export function warpAt(phase: number): number {
  const fov = fovAt(phase);
  return Math.max(0, Math.min(0.16, ((fov - 50) / 24) * 0.16));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The camera. `phase` drives the staged beats; the fall is generated from its
 * own altitude, so the camera and the body can never disagree about the drop.
 */
export function camAt(phase: number, alt: number): { pos: Vec3; look: Vec3 } {
  if (phase >= 0.4 && phase < 0.78) {
    const body = arcAt(alt);
    const { off, aim } = fallRide(alt);
    return { pos: add(body, off), look: add(body, aim) };
  }
  const p = Math.min(1, Math.max(0, phase));
  for (let i = 1; i < CAM_KEYS.length; i += 1) {
    const a = CAM_KEYS[i - 1];
    const b = CAM_KEYS[i];
    if (p <= b.k) {
      const f = p <= a.k ? 0 : (p - a.k) / (b.k - a.k || 1);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
      return {
        pos: [lerp(a.pos[0], b.pos[0], e), lerp(a.pos[1], b.pos[1], e), lerp(a.pos[2], b.pos[2], e)],
        look: [lerp(a.look[0], b.look[0], e), lerp(a.look[1], b.look[1], e), lerp(a.look[2], b.look[2], e)]
      };
    }
  }
  const last = CAM_KEYS[CAM_KEYS.length - 1];
  return { pos: last.pos, look: last.look };
}

/** Metres to world units on x/z. */
export const units = (metres: number) => metres * ALT_SCALE;

/** World z (site units) for a point authored `metres` down the avenue. */
export const unitsZ = (metres: number) => ORIGIN_Z + metres * ALT_SCALE;

/**
 * World y for a point `metres` above the street.
 *
 * The site's own convention: the street is y = 0 and the camera is the thing
 * that moves (`alt · ALT_SCALE` above it), which is why the city's rig carries
 * an offset and its components carry the opposite one. The cutscene's set is
 * authored in metres off the same street, so it needs no offset at all.
 */
export const heightUnits = (metres: number) => metres * ALT_SCALE;

/** Altitude while he is still on the roof: level, then the first 15 m of arc. */
export function altAt0(phase: number): number {
  if (phase <= 0.3) return FRAME.deckY;
  const f = Math.min(1, (phase - 0.3) / 0.1);
  return FRAME.deckY - 15 * f * f;
}

