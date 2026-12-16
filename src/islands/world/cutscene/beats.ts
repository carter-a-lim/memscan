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
  deck: { x0: -12, x1: 90, z0: 24, z1: 114 },
  memsFace: 0,
  memsHalfWidth: 33,
  memsTip: 620,
  /** The board the name is set on, and the subtitle band under it. */
  board: { x0: -28, x1: 28, y0: 590, y1: 617, z: 0.6 },
  /** The avenue between the deck and the tower's foot. */
  avenue: 24,
  /** Where he comes down: the plaza rim, the shipped 2 m station's ground track. */
  land: { x: 0, y: 0, z: 1587 },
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
  [0, [-4, 575, 44], "hide"],
  [0.16, [-4, 575, 44], "stand"],
  [0.23, [-4, 575, 47], "turn"],
  [0.25, [-5.4, 575, 46], "run"],
  [0.295, [-12, 575.2, 44], "run"],
  [0.3, [-12.6, 575.6, 44], "leap"],
  [0.4, [-19, 570, 96], "leap"]
];

/** The arc: his ground track as a function of altitude, launch to landing. */
export function arcAt(alt: number): Vec3 {
  const f = Math.min(1, Math.max(0, (575 - alt) / 573));
  return [-12.6 + 12.6 * f, alt, 44 + (FRAME.land.z - 44) * f];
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

export const CRASH_SECONDS = 2.8;
/** The bolt lets go of the sign's frame and is in the air from here. */
export const CRASH_BOLT = { from: 1.55, hit: 1.95 };

export function crashAlt(t: number): number {
  if (t >= 0.55) return 0;
  const u = t / 0.55;
  return FALL.floor * (1 - u * u);
}

export function crashBody(t: number): { pos: Vec3; pose: Pose } {
  const alt = crashAlt(t);
  const [x, y, z] = arcAt(alt);
  if (t < 0.55) return { pos: [x, y, z], pose: "fall" };
  if (t < CRASH_BOLT.hit) return { pos: [0, 0, 1587], pose: "land" };
  if (t < 2.15) return { pos: [0.6, 0, 1589.5], pose: "keel" };
  if (t < 2.55) return { pos: [0.2, 0, 1589.2], pose: "sit" };
  return { pos: [0, 0, 1590.5], pose: "up" };
}

/** The crash shot: a ground plate that holds still through the gag. */
export function crashCam(t: number): { pos: Vec3; look: Vec3 } {
  const keys: Array<[number, Vec3, Vec3]> = [
    [0, [5.2, 42, 1580], [0, 34, 1587]],
    [0.34, [4.8, 14, 1581], [0, 9, 1587]],
    [0.55, [4.2, 1.6, 1584], [0.2, 0.9, 1587]],
    [1.5, [4.6, 1.9, 1583], [0.4, 0.7, 1588]],
    [2.2, [4.4, 2.6, 1583], [0.2, 1.0, 1589]],
    [2.8, [4.0, 3.2, 1583], [0, 2.4, 1591]]
  ];
  for (let i = 1; i < keys.length; i += 1) {
    if (t <= keys[i][0]) {
      const [t0, p0, l0] = keys[i - 1];
      const [t1, p1, l1] = keys[i];
      const f = (t - t0) / (t1 - t0 || 1);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
      const mix = (a: Vec3, b: Vec3): Vec3 => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
      const pos = mix(p0, p1);
      // The floor taking the weight, not a glitch: 0.12 s, 0.06 m.
      if (t > 0.55 && t < 0.67) {
        const s = 1 - (t - 0.55) / 0.12;
        pos[1] += Math.sin((t - 0.55) * 180) * 0.06 * s;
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
  // 01 — first person, up the tower's face.
  { k: 0, pos: [0, FRAME.deckY + FRAME.eye, 48.5], look: [0, 604, 1] },
  { k: 0.16, pos: [0, FRAME.deckY + FRAME.eye - 0.1, 47.9], look: [0, 598, 1] },

  // 02a — the camera lets go of the eye and swings back and right.
  { k: 0.19, pos: [-0.6, 577.9, 56], look: [-4, 576.4, 45] },
  { k: 0.23, pos: [-1.5, 577.8, 62], look: [-4, 576.2, 47] },
  // 02b — tracking the run, with a gaze that goes left and comes back.
  { k: 0.255, pos: [-2.4, 577.4, 55], look: [-9.5, 574.6, 44], },
  { k: 0.27, pos: [-3.0, 577.2, 52], look: [-30, 586, 30] },
  { k: 0.285, pos: [-3.6, 577.0, 50], look: [-11.4, 575.2, 43] },
  // 02c — the pan to his flank as he clears the parapet.
  { k: 0.35, pos: [-16, 575.0, 46], look: [-15, 573.0, 70] },
  { k: 0.4, pos: [-25, 573.6, 52], look: [-19, 570.0, 96] },

  // 05–06 — the street plate, once he has landed.
  { k: 0.78, pos: [4.0, 3.2, 1583], look: [0, 2.4, 1591] },
  { k: 0.8, pos: [1.0, 2.0, 1604], look: [-560, 210, 940] },
  { k: 0.84, pos: [1.0, 2.0, 1604], look: [-240, 300, 420] },
  { k: 0.88, pos: [1.2, 2.0, 1604], look: [0, 430, 60] },
  { k: 0.92, pos: [1.2, 2.0, 1604], look: [330, 260, 240] },
  { k: 0.96, pos: [1.2, 2.0, 1603], look: [0, 14, 1310] },
  { k: 1, pos: [1.2, 2.0, 1601.5], look: [0, 12, 1310] }
];

/** How the fall rides him: further out and higher up top, closer near the floor. */
function fallRide(alt: number): { off: Vec3; aim: Vec3 } {
  const f = Math.min(1, Math.max(0, (FALL.top - alt) / (FALL.top - FALL.floor)));
  const off: Vec3 = [6.5 + 1.5 * f, 8.5 - 3.5 * f, -12 + 4 * f];
  const aim: Vec3 = [-1 + f, -7 + 4 * f, 20 - 6 * f];
  return { off, aim };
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

