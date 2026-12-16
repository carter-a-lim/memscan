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
export const EYE = 1.7;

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
  [0, -4, 0, 46, "hide"],
  [6.6, -4, 0, 48, "hide"],
  [7.2, -8, 0, 54, "run"],
  [7.6, -9, 0.6, 60.5, "leap"],
  [8.4, -10, -60, 96, "fall"],
  [8.6, -11, -90, 130, "fall"]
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
  // 1 — the opening descent, settling on the sign.
  { id: "drop-in", t: 0.0, pos: [-4, 88, 120], look: [-4, 40, -30], fov: 56 },
  { id: "drop-in", t: 1.6, pos: [-4, 16, 62], look: [-4, 44, -30], fov: 52 },
  { id: "settle", t: 2.6, pos: [-4, EYE, 96], look: [-4, 40, SIGN.z], fov: 50 },
  { id: "settle", t: 3.4, pos: [-4, EYE, 94], look: [-4, 38, SIGN.z], fov: 50 },

  // 2 — the head turns: left, back, right, back, then down at the edge.
  { id: "glance-left", t: 4.0, pos: [-4.4, EYE, 94], look: [-80, -40, 60], fov: 50 },
  { id: "back", t: 4.4, pos: [-4.2, EYE, 93], look: [-4, 38, SIGN.z], fov: 50 },
  { id: "glance-right", t: 5.0, pos: [-3.6, EYE, 92], look: [90, 10, 80], fov: 50 },
  { id: "back", t: 5.4, pos: [-4, EYE, 90], look: [-4, 34, SIGN.z], fov: 50 },
  { id: "edge-down", t: 6.2, pos: [-6, EYE, 84], look: [-7, -90, 40], fov: 50 },

  // 3 — the walk to the edge, the jump, and the hand-off.
  { id: "walk", t: 6.6, pos: [-7, EYE, 78], look: [-8, -100, 44], fov: 50 },
  { id: "edge", t: 7.0, pos: [-9, EYE, 58.4], look: [-9.4, -90, 62], fov: 50 },
  { id: "hand-off", t: 7.6, pos: [-9, EYE, 59.4], look: [-9.6, -110, 80], fov: 50 },
  { id: "hand-off", t: 8.4, pos: [-9, EYE, 59.6], look: [-10.4, -140, 130], fov: 50 },

  // 6 — the fishbowl, and the alley with no transition.
  { id: "fishbowl", t: 0, pos: [2, STREET > 0 ? EYE : EYE, 470], look: [0, 130, 200], fov: 86 },
  { id: "alley", t: 0, pos: [2, EYE, 476], look: [ALLEY.x, 6, ALLEY.z + 20], fov: 62 }
];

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
  settle: 3.4,
  edge: 6.2,
  handOff: 7.6,
  fallStart: 8.4,
  crash: 4.6
};
