/**
 * The greybox spine, standalone: the numbers first, the boxes after.
 *
 * Nothing here imports the city, the ink pass, the RAMP or the hero models.
 * Meters, one frame: x right, y up from the roof deck (the deck's top is y = 0),
 * z toward the plaza. The street is STREET metres below the deck.
 *
 * The camera keys and the durations in this file are the deliverable: they lift
 * straight into the real spine once the timing is agreed, and if the greybox and
 * the real build ever disagree about a duration, this table is what settles it.
 */

export const DECK = { x0: -60, x1: 60, z0: 0, z1: 141.5 };
export const STREET = 170;
/** Eye height over the deck, and the parapet he looks over in beat 1. */
export const EYE = 1.65;
export const PARAPET = 0.85;

/**
 * The sign tower stands across the gap past the parapet, so the descent settles
 * with the name filling the top of the picture and he runs **under it** to the
 * edge he jumps from — one direction, no swivel, the name never passing behind
 * the camera. The board sits low enough on the tower to stay in frame from eye
 * height on the deck.
 */
export const SIGN = {
  x: 0,
  z: 205,
  width: 64,
  depth: 40,
  /** Above the deck. */
  height: 130,
  board: { x0: -28, x1: 28, y0: 14, y1: 40, z: 184.4 }
};

/** The wall the fall runs against: a window grid, endless enough. */
export const WALL = { x: 20, z0: -60, z1: 760, cols: 200, rows: 46, cell: { w: 3.2, h: 3.4 }, relief: 3.2 };

/** Five tower boxes for the fishbowl, and the alley mouth between two of them. */
export const TOWERS: Array<[number, number, number, number]> = [
  // x, z, width, height (all at the street)
  [-46, 520, 34, 120],
  [-16, 640, 40, 92],
  [8, 700, 30, 150],
  [40, 600, 36, 104],
  [66, 540, 28, 78]
];
export const ALLEY = { x: 0, z: 596, width: 9, depth: 60 };

export type Pose = "hide" | "stand" | "run" | "leap" | "fall" | "splat" | "land" | "keel" | "sit" | "up";

/** Where he is and what he is doing, in seconds along the sequence. */
export const BODY: Array<[number, number, number, number, Pose]> = [
  // t, x, y, z, pose
  [0, -4, 0, 110, "hide"],
  [9.0, -4, 0, 140, "hide"],
  [9.2, -5, 0.5, 143.5, "leap"],
  [9.5, -6, -60, 160, "fall"],
  [9.55, -7, -90, 170, "fall"]
];

export interface Shot {
  id: string;
  /** Seconds into the sequence. */
  t: number;
  /** Camera position and the point it aims at, in metres. */
  pos: [number, number, number];
  look: [number, number, number];
  fov?: number;
}

/**
 * The camera, keyed on time. Beats 1–3 and 6 are staged; the fall rides him
 * (see `rideFall`), and the crash has its own table.
 */
export const SHOTS: Shot[] = [
  // 1 — the opening descent, arriving on the deck already moving: the last key
  // is four metres past the settle, so there is no still frame between the
  // descent and the run.
  { id: "drop-in", t: 0.0, pos: [-4, 88, 130], look: [-4, 30, 190], fov: 56 },
  { id: "drop-in", t: 1.6, pos: [-4, 26, 118], look: [-4, 22, 190], fov: 52 },
  { id: "settle", t: 2.35, pos: [-4, 2.05, 113.1], look: [-4, 8, 190], fov: 52 },
  { id: "settle", t: 2.6, pos: [-4, EYE, 114.5], look: [-4, 4, 192], fov: 52 },

  // 3 — the jump and the hand-off. Beats 2 and 3 between them are the run.
  { id: "hand-off", t: 8.75, pos: [-4.6, EYE - 0.1, 143.4], look: [-4.8, -60, 159.8] },
  { id: "hand-off", t: 9.55, pos: [-5.2, EYE - 1.6, 147.8], look: [-7, -150, 193.8] },

  // 6 — the fishbowl, and the alley with no transition.
  // Heights here are street-relative, not deck-relative: a street shot placed at
  // eye height above the deck is 170 m up in the air and sees nothing.
  { id: "fishbowl", t: 0, pos: [3.2, -STREET + 3.4, 583.2], look: [40, -74, 600], fov: 100 },
  { id: "alley", t: 0, pos: [0, -STREET + 1.8, 588], look: [ALLEY.x, -STREET + 6, ALLEY.z + 22], fov: 62 }
];

/**
 * The glances, and they happen inside the run because that is what a person
 * does: the head turns while the feet keep going. Travel 400 ms, hold 450,
 * return 300 — and the return runs straight into the next look rather than
 * stopping at centre.
 */
export const GLANCES: Array<{ t: number; travel: number; hold: number; ret: number; yaw: number; pitch: number; dir: number }> = [
  { t: 3.15, travel: 0.4, hold: 0.45, ret: 0.3, yaw: -42, pitch: -6, dir: -1 },
  { t: 4.85, travel: 0.4, hold: 0.45, ret: 0.3, yaw: 42, pitch: -6, dir: 1 }
];

/** The turn windows, for the counter-roll and the dip a real head turn carries. */


/**
 * The approach, in metres and seconds, because a run is a distance before it is
 * a camera move: nine metres back from the edge, full speed 5.5 m/s reached in
 * three, then a last short step that dips and holds before the jump.
 */
export const RUN = {
  t0: 2.6,
  tEnd: 8.2,
  jump: 8.95,
  x: -4,
  z0: 114.5,
  dist: 26.8,
  vmax: 5.5,
  accelDist: 3,
  /** The last two metres are a deceleration, head already coming down. */
  brakeDist: 4,
  /** Stride frequency at full run, and the head it moves. */
  stride: 2.9,
  bob: 0.028,
  sway: 0.02,
  roll: 0.8,
  widen: 6,
  settle: 0.06,
  /** Through a turned head the bob drops to 65% and the roll goes against the body. */
  turnedBob: 0.65,
  /** The push: crouch, extend, hang, then catch. Seconds, and metres of eye. */
  push: { crouch: 0.2, extend: 0.12, hang: 0.08, catch: 0.13, down: 0.07, up: 0.1, land: 0.04 }
};

/** The fall rides him: parallel, level, six and a half metres out. */
/**
 * The fall: under him and to his side, pitched up 18° at his chest with the
 * wall behind and above. Looking up is the whole trick now that he is
 * horizontal — at this pitch nothing below him can enter the field of view.
 */
export function rideFall(body: [number, number, number]): { pos: [number, number, number]; look: [number, number, number] } {
  // He is flat: chest to the ground, spine down the drop. So the camera sits
  // under him and to his side and looks **up** at his chest, which is what
  // keeps the ground out of frame for the whole fall.
  const pos: [number, number, number] = [body[0] - 5.2, body[1] - 1.7, body[2] - 2.4];
  return { pos, look: [body[0] + 0.3, body[1] + 0.15, body[2] + 1.1] };
}

/** The crash: the camera lands first, catches itself, and only then looks up. */
export interface CrashKey {
  t: number;
  pos: [number, number, number];
  look: [number, number, number];
}
export const CRASH: CrashKey[] = [
  // It leaves him and falls alone.
  { t: 0.0, pos: [-26, -58.2, 540], look: [0, -131.4, 600] },
  { t: 0.7, pos: [-12, -118.2, 590], look: [0, -167.4, 614] },
  // It lands a little high and a little back, straightens, and composes a
  // careful shot down at empty asphalt seven metres ahead — so the ground is
  // in frame before he is, and he falls into it from the top of the picture.
  { t: 1.4, pos: [3.4, -166.75, 582], look: [-0.4, -168.55, 592] },
  { t: 2.4, pos: [3.5, -166.7, 582.4], look: [-0.2, -168.1, 592.6] },
  { t: 3.4, pos: [3.6, -166.7, 582.6], look: [0, -168.6, 593] },
  { t: 3.9, pos: [3.4, -166.65, 582.8], look: [0.4, -168.7, 593.4] },
  { t: 4.6, pos: [3.2, -166.6, 583.2], look: [0, -168.6, 594] }
];

export interface Beat {
  id: string;
  title: string;
  /** Scroll band in viewport heights, or a fixed duration in seconds. */
  vh?: number;
  seconds?: number;
  note: string;
}

export const BEATS: Beat[] = [
  { id: "1", title: "the opening descent, settling on the sign", vh: 240, note: "3.4 s of settle after a 1.6 s drop-in" },
  { id: "2", title: "the head turns, then down at the edge", vh: 300, note: "left, back, right, back, down" },
  { id: "3", title: "the jump, and the camera stays behind", vh: 180, note: "walk, launch, hand-off" },
  { id: "4", title: "the fall, held", vh: 1400, note: "parallel side-track, no ground in frame, ends only on the landing input" },
  { id: "5", title: "the crash: camera first, then him", seconds: 4.6, note: "lands at 1.4 s and catches itself; he arrives at 2.4 s" },
  { id: "6", title: "the fishbowl, then the alley with no transition", vh: 260, note: "fov 86 at the look-up, head down to the alley, 62 at the end" }
];

export const AT = {
  settle: 3.05,
  edge: 6.15,
  handOff: 8.9,
  fallStart: 9.7,
  crash: 4.6
};
