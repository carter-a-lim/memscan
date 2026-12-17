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
 * The chute he falls through: a projecting storey of the face with a service void
 * in it, and the four pieces that leave that void open.
 *
 * It exists for one job. The film has to change from his eyes to a camera beside
 * him, and Carter's way of doing it is world geometry rather than a camera move:
 * he falls into a hole in a structure, the frame is nothing but its walls for a
 * moment, the hidden cut happens inside that, and he is already beside the camera
 * when the walls clear. The lateral exit is gone.
 *
 * The sizes are measured, not chosen. The camera beside him sits
 * `RIG_Z_REL` (4.5 m in `motion.ts`) out from his line and looks back down the
 * face's normal, so `z1` has to reach past that lens for its own view to be wall
 * rather than him. The hole is placed on the fall line itself — his x runs −4 to 0
 * and his z sits at 143.4 to 146.0 through this stretch — with room on every side
 * so the lens never sees its edges while it is inside. `scripts/wipe-coverage.mjs`
 * is what says whether any of that is true: it casts a frustum of rays at these
 * boxes for every film frame and prints the covered share.
 */
export const CHUTE = {
  /** Across the face, wide enough that no edge of it is ever in the frame. */
  x0: -32,
  x1: 22,
  /** From the face's own plane, out past the third-person lens (z1 > body.z + 4.5). */
  z0: DECK.z1 + 0.06,
  z1: 148.3,
  /** Below the deck: 3.2 m down to 10.6 m down. */
  y0: -10.6,
  y1: -3.2,
  /** The void he goes through, on the fall line. */
  /**
   * 2.4 m wide, not 3.4: the lens hangs 1.2 m from each side wall here, and at that
   * distance the walls enter the frame edges and slide past obliquely. At 1.7 m
   * they sat outside a 74-degree horizontal frame and the void had no edges at all,
   * which is why the covered stretch was a flat field with nothing moving in it.
   */
  hole: { x0: -4.6, x1: -2.2, z0: 144.6, z1: 147.9 },
  /**
   * Storey edges on the void's far wall — the wall the lens faces for the whole
   * covered stretch, 1.4 m away and, without these, one flat value with nothing
   * moving in it. Measured, not assumed: `scripts/which-wall.mjs` puts 100% of the
   * frame on that wall from frame 668 to 695, and 0% on the side walls, which sit
   * at 90 degrees and never enter the picture. Soffit ribs 1.4 m apart: at 6.4 m/s the
   * lens would go flat wherever a wider gap left no rib on screen, and a stretch with
   * no rib in it is a freeze. One rib is always in the picture, passing at 4.6 a
   * second — about what a lift shaft's floors do at this speed.
   */
  bands: { h: 0.34, at: [-4.6, -6.0, -7.4, -8.8, -10.2], depth: 0.06, outerWidth: 20 }
};

export interface Piece {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** Which bare-tier value to draw it in. */
  tone: "body" | "inner" | "ledge";
}

/**
 * The chute as four boxes, so the void is a hole rather than a lie: left and
 * right of it across the whole depth, then the two strips in front of and behind
 * it. Both the bare scene and the coverage harness read this one list.
 */
export function chutePieces(): Piece[] {
  const { x0, x1, z0, z1, y0, y1, hole } = CHUTE;
  const h = y1 - y0;
  const cy = (y0 + y1) / 2;
  const box = (ax0: number, ax1: number, az0: number, az1: number, tone: Piece["tone"]): Piece => ({
    x: (ax0 + ax1) / 2,
    y: cy,
    z: (az0 + az1) / 2,
    w: ax1 - ax0,
    h,
    d: az1 - az0,
    tone
  });
  const pieces = [
    box(x0, hole.x0, z0, z1, "body"),
    box(hole.x1, x1, z0, z1, "body"),
    box(hole.x0, hole.x1, z0, hole.z0, "inner"),
    box(hole.x0, hole.x1, hole.z1, z1, "inner")
  ];
  // The ledges are part of the chute, not decoration beside it: they sit on the
  // void's walls and the coverage harness reads them as solid, which is what they
  // are.
  const { h: bh, at, depth, outerWidth: OUTER_RIB_W } = CHUTE.bands;
  for (const y of at) {
    // Inside the void, and again on the block's outer skin. The outer run is wide:
    // the rig looks at that skin from 2 m and 2 m to the side of the void, so ribs
    // cut to the void's own width sit outside its frame and the cover's picture
    // changes scale and level at the cut with nothing there to carry the flow.
    for (const [z, w] of [
      [hole.z1 - depth / 2, hole.x1 - hole.x0],
      [z1 + depth / 2, OUTER_RIB_W]
    ]) {
      pieces.push({
        x: (hole.x0 + hole.x1) / 2,
        y,
        z,
        w,
        h: bh,
        d: depth,
        tone: "ledge"
      });
    }
  }
  return pieces;
}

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
