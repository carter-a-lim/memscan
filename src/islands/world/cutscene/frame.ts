/**
 * The cutscene's own frame, in metres, and the one map into the city.
 *
 * The locked motion is authored in its own units: x right, y up from the roof
 * deck (the deck's top is y = 0), z toward the plaza, the street STREET metres
 * below the deck. Every camera key, every body position and every prop in this
 * directory is in those units. Nothing here is in site units.
 *
 * The city is metres too, at ALT_SCALE. So the map is a translation and one
 * uniform scale, applied once, to the whole set:
 *
 *   world = [x · S, (STREET + y) · S, ORIGIN_Z + z · S]
 *
 * `y = −STREET` (the cutscene's street) is world y = 0, which is the ground the
 * city already stands on. That is the point of the frame: the fall ends on real
 * asphalt and the street beat plays in the real canyon, with no second lift for
 * anything to disagree about. The deck sits 170 m up, which is where a block of
 * the procedural city tops out, so the roof is a real roof.
 */

import { ALT_SCALE } from "../manifest";

/** Metres of altitude to site units. One scale, all three axes. */
export const SET_SCALE = ALT_SCALE;

/** The deck's top, and the street below it. */
export const STREET = 170;
export const EYE = 1.65;
export const PARAPET = 0.85;

/** Deck, in cutscene metres: the roof he runs on, and the edge he leaves by. */
export const DECK = { x0: -60, x1: 60, z0: 0, z1: 141.5 };

/**
 * The sign across the gap: a tower past the parapet, its board low enough to
 * stay in frame from eye height on the deck (bottom at 14 m, top at 40 m).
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

/** The facade the fall runs beside: east of the avenue, deck-high and long. */
export const WALL = { x: 20, z0: -60, z1: 760, cell: { w: 3.2, h: 3.4 } };

/**
 * The alley mouth he lands in front of, and the lit shopfront inside it.
 *
 * It sits at the foot of the tower he jumped off, 20 m south of that face: the
 * fall is vertical now (the Captain's call, and the measurements' — the old
 * arena put the crash 451 m down the avenue so that the fall read sideways), so
 * the street the crash lands in is the one at MEMS's own base and the alley
 * comes with it. The street is a 20 m slot between the tower and the cross-block
 * the alley is cut through, which is a canyon the fishbowl can still look up.
 */
export const ALLEY = { x: 0, z: 168, width: 9, depth: 60 };

/**
 * Where cutscene z = 0 sits in the city: MEMS's south face, on the avenue the
 * descent already lands on.
 *
 * Measured off the placed model, not picked: `hero-mems.glb` is 47.6 × 194.2 ×
 * 40.4 units about its origin, standing at z −1330, so its south face is at
 * −1328.9 + 20.2 = **−1308.7**. The deck's back edge meets that face, which is
 * what makes the roof a terrace on the megatower rather than a plate floating
 * over the district, and it puts the whole set inside MEMS's 118-unit clear
 * radius, where the procedural massing keeps out.
 */
export const ORIGIN_Z = -1309;

export const worldFrame = (p: readonly [number, number, number]): [number, number, number] => [
  p[0] * SET_SCALE,
  (STREET + p[1]) * SET_SCALE,
  ORIGIN_Z + p[2] * SET_SCALE
];

/** Cutscene metres to site units, for a length rather than a point. */
export const units = (metres: number) => metres * SET_SCALE;
