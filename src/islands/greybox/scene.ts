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

export const DECK = { x0: -60, x1: 60, z0: 0, z1: 80 };
export const STREET = 170;
/** Eye height over the deck, and the parapet he looks over in beat 1. */
export const EYE = 1.65;
export const PARAPET = 1.0;

/** The sign tower stands across a gap from the deck; the board is on its face. */
export const SIGN = {
  x: 0,
  z: -55,
  width: 64,
  depth: 40,
  /** Above the deck. */
  height: 130,
  board: { x0: -28, x1: 28, y0: 34, y1: 62, z: -34.4 }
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
export const ALLEY = { x: -30, z: 470, width: 9, depth: 60 };

export type Pose = "hide" | "stand" | "run" | "leap" | "fall" | "splat" | "land" | "keel" | "sit" | "up";

/** Where he is and what he is doing, in seconds along the sequence. */
export const BODY: Array<[number, number, number, number, Pose]> = [
  // t, x, y, z, pose
  [0, -4, 0, 70, "hide"],
  [6.55, -4, 0, 71, "hide"],
  [6.9, -4, 0, 74, "run"],
  [8.4, -4.4, 0, 80, "run"],
  [8.9, -5, 0.5, 80.6, "leap"],
  [9.4, -6, -60, 96, "fall"],
  [9.7, -7, -90, 130, "fall"]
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
  // 1 — the opening descent, settling on the sign at eye height.
  { id: "drop-in", t: 0.0, pos: [-4, 88, 120], look: [-4, 40, -30], fov: 56 },
  { id: "drop-in", t: 1.6, pos: [-4, 16, 62], look: [-4, 44, -30], fov: 52 },
  { id: "settle", t: 2.6, pos: [-4, EYE, 70], look: [-4, 40, SIGN.z], fov: 50 },
  { id: "settle", t: 3.05, pos: [-4, EYE, 70], look: [-4, 40, SIGN.z], fov: 50 },

  // 2 — the head turns. Each one is authored the way a head actually moves:
  // a few degrees the wrong way first, a fast sweep, a slight overshoot, a
  // settle, and a hold long enough to read the sign — then the return.
  { id: "anticipate", t: 3.16, pos: [-4, EYE, 70], look: [-1.2, 41, -53] },
  { id: "glance-left", t: 3.34, pos: [-4, EYE, 70], look: [-46, 31, 6] },
  { id: "over-left", t: 3.43, pos: [-4, EYE, 70], look: [-88, 24, 43] },
  { id: "glance-left", t: 3.49, pos: [-4, EYE, 70], look: [-80, 24, 40] },
  { id: "glance-left", t: 4.06, pos: [-4, EYE, 70], look: [-80, 24, 40] },
  { id: "back", t: 4.18, pos: [-4, EYE, 70], look: [-4, 40, SIGN.z] },

  { id: "anticipate", t: 4.28, pos: [-4, EYE, 70], look: [-7.2, 41, -57] },
  { id: "glance-right", t: 4.42, pos: [-4, EYE, 70], look: [42, 27, 12] },
  { id: "over-right", t: 4.5, pos: [-4, EYE, 70], look: [95, 16, 68] },
  { id: "glance-right", t: 4.56, pos: [-4, EYE, 70], look: [90, 14, 62] },
  { id: "glance-right", t: 5.08, pos: [-4, EYE, 70], look: [90, 14, 62] },

  { id: "anticipate", t: 5.18, pos: [-4, EYE, 70], look: [-4, 44, -56] },
  { id: "edge-down", t: 5.36, pos: [-4, EYE, 70], look: [-4, 2, 62] },
  { id: "over-down", t: 5.44, pos: [-4, EYE, 70], look: [-4, -21, 112] },
  { id: "edge-down", t: 5.5, pos: [-4, EYE, 70], look: [-4, -14, 100] },
  { id: "edge-down", t: 6.15, pos: [-4, EYE, 70], look: [-4, -14, 100] },

  // 3 — the jump and the hand-off. The run between them is driven by distance.
  { id: "hand-off", t: 8.9, pos: [-4.6, EYE - 0.1, 80.4], look: [-4.8, -60, 96] },
  { id: "hand-off", t: 9.7, pos: [-5.2, EYE - 1.6, 84], look: [-7, -150, 130] },

  // 6 — the fishbowl, and the alley with no transition.
  { id: "fishbowl", t: 0, pos: [2, EYE, 470], look: [0, 130, 200], fov: 86 },
  { id: "alley", t: 0, pos: [2, EYE, 476], look: [ALLEY.x, 6, ALLEY.z + 20], fov: 62 }
];

/** The turn windows, for the counter-roll and the dip a real head turn carries. */
export const TURNS: Array<{ t0: number; t1: number; dir: number }> = [
  { t0: 3.16, t1: 3.5, dir: -1 },
  { t0: 4.28, t1: 4.58, dir: 1 },
  { t0: 5.18, t1: 5.52, dir: 0 }
];

/**
 * The approach, in metres and seconds, because a run is a distance before it is
 * a camera move: nine metres back from the edge, full speed 5.5 m/s reached in
 * three, then a last short step that dips and holds before the jump.
 */
export const RUN = {
  t0: 6.2,
  tEnd: 8.4,
  jump: 8.9,
  x: -4,
  z0: 71,
  dist: 8.2,
  vmax: 5.5,
  accelDist: 3,
  /** Stride frequency at full run, and the head it moves. */
  stride: 2.9,
  bob: 0.028,
  sway: 0.02,
  roll: 0.8,
  widen: 6,
  settle: 0.06
};

/** The fall rides him: parallel, level, six and a half metres out. */
/**
 * The fall: beside and barely behind him at his mid-height, aimed **up 25° and
 * 24° off perpendicular toward the direction of travel**, so the wall recedes
 * and the windows streak up past him. The lift is constant, not keyed on the
 * altitude: at 25° of pitch the frame's bottom edge is the horizon at every
 * metre of the drop, which is the one thing that keeps the ground out of frame.
 */
export function rideFall(body: [number, number, number]): { pos: [number, number, number]; look: [number, number, number] } {
  const pos: [number, number, number] = [body[0] - 4.6, body[1] - 0.4, body[2] - 1.5];
  return { pos, look: [pos[0] + 23, pos[1] + 5.5, pos[2] + 1] };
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
  { t: 1.4, pos: [3.4, -166.75, 582], look: [-0.4, -169.4, 592] },
  { t: 2.4, pos: [3.5, -166.7, 582.4], look: [-0.2, -168.9, 592.6] },
  { t: 3.4, pos: [3.6, -166.7, 582.6], look: [0, -169.4, 593] },
  { t: 3.9, pos: [3.4, -166.65, 582.8], look: [0.4, -169.5, 593.4] },
  { t: 4.6, pos: [3.2, -166.6, 583.2], look: [0, -169.4, 594] }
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
