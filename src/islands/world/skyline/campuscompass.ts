/**
 * CAMPUSCOMPASS — the crown, lit to be read from the street.
 *
 * The model is a hillside campus in six setbacks: a 26 m base, six terraces of
 * 26 m that step back 7 m and in 3 m apiece, and a beacon on top — a crown
 * block at 182–200 m, a viewing deck that stands 4 m proud of it, and a mast.
 *
 * At the fishbowl's street camera this tower is 466 m out and its crown sits
 * 24.9° up, near the frame's right edge, so it is read as a rim, a silhouette
 * and little else. Measured on that frame at 1440 x 900, the 38 m deck spans
 * 118 px while the 2.6 m band lands on 2-3 px — and because the camera looks
 * *up* at the deck, a lit soffit would foreshorten to cos 65° of its depth
 * while a vertical face keeps its height. So the crown is built out of vertical
 * light and edges:
 *
 *   - the deck's edge is a 2.6 m parapet band lit all the way round, with a
 *     0.5 m cap standing 1.2 m proud of it — the crown's own line, and the only
 *     element here over the 1.6 m accent thickness, because a 1.6 m rim is
 *     1.3 px at this distance and reads as an antialiased rumour;
 *   - a lit column runs up each face of the crown block from its belt into the
 *     deck, so the block under the dial reads as the pivot of the thing rather
 *     than as a box;
 *   - four risers stand on the ring at the cardinals, 3.4 m proud, so the
 *     crown's silhouette is a compass rose seen from underneath; the one on the
 *     −x face is RED — the marker light no other tower in the fishbowl carries;
 *   - and the setbacks are lit only where they are the silhouette: the top
 *     three terrace edges, on the two faces the street camera can see, each
 *     abutting the 0.8 m lit upstand the model already carries so the edge
 *     reads as one 2.1 m line.
 *
 * Nothing here is a wash. Every box is an opaque, self-lit bar, a parapet band
 * or a riser; the mass slots are untouched, so "dark stays dark" holds, no
 * accent lies over a face, and the ink pass still has a face to score against.
 * Every box merges into the four hero meshes the towers are already merged
 * into, so the draw calls do not move.
 *
 * Coordinates are the model's own — x right, y up from the tower's foot, z
 * toward the street — and the numbers below are metres, the units
 * `scripts/blender/hero_campuscompass.py` authored, converted once here by
 * ALT_SCALE so the crown and the GLB cannot drift apart.
 */
import { ALT_SCALE } from "../manifest";
import type { CrownBox } from "./crown";

/** Metres to site units — the only conversion in this file. */
const M = (metres: number) => metres * ALT_SCALE;

/** A box by two corners in the model's frame, in metres. */
function span(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  slot: CrownBox["slot"]
): CrownBox {
  return {
    x: M((x0 + x1) / 2),
    y: M((y0 + y1) / 2),
    z: M((z0 + z1) / 2),
    w: M(Math.abs(x1 - x0)),
    h: M(Math.abs(y1 - y0)),
    d: M(Math.abs(z1 - z0)),
    slot
  };
}

// The model's own anchors, read off hero_campuscompass.py's SPEC: base 26 m,
// six terraces of 26 m, a crown block to 200 m, a deck 4 m proud all round.
const DECK = { x: 19, z0: -34, z1: -6, top: 202.5 };
const BLOCK = { x: 15, z0: -30, z1: -10, y0: 182, y1: 200 };
const BACK = -36;
/** The top three terraces — half-width, roof height, and where each steps to. */
const TERRACES = [
  { hx: 34, top: 130, front: 1 },
  { hx: 31, top: 156, front: -6 },
  { hx: 28, top: 182, front: -13 }
];

const RIM = { t: 0.6, h: 2.6 };
const CAP = { h: 0.5, out: 1.2 };
const RISER = { h: 3.4, w: 9, t: 1.0 };
const BELT = 2;
const COLUMN = 2;

const capY = DECK.top + RIM.h;
const capTop = capY + CAP.h;
const mid = (DECK.z0 + DECK.z1) / 2;
const outX = DECK.x + RIM.t + CAP.out;
const outZ0 = DECK.z0 - RIM.t - CAP.out;
const outZ1 = DECK.z1 + RIM.t + CAP.out;

const boxes: CrownBox[] = [
  // -- the ring: the deck's edge, lit all the way round -------------------
  span(-DECK.x, DECK.x, DECK.top, capY, DECK.z0 - RIM.t, DECK.z0, "LIT"),
  span(-DECK.x, DECK.x, DECK.top, capY, DECK.z1, DECK.z1 + RIM.t, "LIT"),
  span(-DECK.x - RIM.t, -DECK.x, DECK.top, capY, DECK.z0 - RIM.t, DECK.z1 + RIM.t, "LIT"),
  span(DECK.x, DECK.x + RIM.t, DECK.top, capY, DECK.z0 - RIM.t, DECK.z1 + RIM.t, "LIT"),

  // -- and its cap, 1.2 m outboard: the line the frame actually gets ------
  span(-DECK.x - RIM.t - CAP.out, DECK.x + RIM.t + CAP.out, capY, capTop, DECK.z0 - RIM.t - CAP.out, DECK.z0 - RIM.t, "LIT"),
  span(-DECK.x - RIM.t - CAP.out, DECK.x + RIM.t + CAP.out, capY, capTop, DECK.z1 + RIM.t, DECK.z1 + RIM.t + CAP.out, "LIT"),
  span(-DECK.x - RIM.t - CAP.out, -DECK.x - RIM.t, capY, capTop, DECK.z0 - RIM.t, DECK.z1 + RIM.t, "LIT"),
  span(DECK.x + RIM.t, DECK.x + RIM.t + CAP.out, capY, capTop, DECK.z0 - RIM.t, DECK.z1 + RIM.t, "LIT"),

  // -- the cardinals: four risers on the ring, the −x one in red ----------
  span(-RISER.w / 2, RISER.w / 2, capTop, capTop + RISER.h, outZ0 - RISER.t, outZ0, "LIT"),
  span(-RISER.w / 2, RISER.w / 2, capTop, capTop + RISER.h, outZ1, outZ1 + RISER.t, "LIT"),
  span(-outX - RISER.t, -outX, capTop, capTop + RISER.h, mid - RISER.w / 2, mid + RISER.w / 2, "RED"),
  span(outX, outX + RISER.t, capTop, capTop + RISER.h, mid - RISER.w / 2, mid + RISER.w / 2, "LIT"),

  // -- the belt at the crown block's foot --------------------------------
  span(-BLOCK.x - 0.7, BLOCK.x + 0.7, BLOCK.y0, BLOCK.y0 + BELT, BLOCK.z0 - 0.7, BLOCK.z0, "LIT"),
  span(-BLOCK.x - 0.7, BLOCK.x + 0.7, BLOCK.y0, BLOCK.y0 + BELT, BLOCK.z1, BLOCK.z1 + 0.7, "LIT"),
  span(-BLOCK.x - 0.7, -BLOCK.x, BLOCK.y0, BLOCK.y0 + BELT, BLOCK.z0, BLOCK.z1, "LIT"),
  span(BLOCK.x, BLOCK.x + 0.7, BLOCK.y0, BLOCK.y0 + BELT, BLOCK.z0, BLOCK.z1, "LIT"),

  // -- the pivot: a lit column up each face, belt to deck ----------------
  span(-COLUMN, COLUMN, BLOCK.y0 + BELT, BLOCK.y1, BLOCK.z0 - 0.6, BLOCK.z0, "LIT"),
  span(-COLUMN, COLUMN, BLOCK.y0 + BELT, BLOCK.y1 - 4, BLOCK.z1, BLOCK.z1 + 0.6, "LIT"),
  span(-BLOCK.x - 0.6, -BLOCK.x, BLOCK.y0 + BELT, BLOCK.y1, mid - COLUMN, mid + COLUMN, "LIT"),
  span(BLOCK.x, BLOCK.x + 0.6, BLOCK.y0 + BELT, BLOCK.y1, mid - COLUMN, mid + COLUMN, "LIT")
];

// -- the setbacks: the top three terrace edges, on the two faces we see ---
for (const { hx, top, front } of TERRACES) {
  boxes.push(span(-hx - RIM.t, hx + RIM.t, top - 1.3, top - 0.1, BACK - 0.7, BACK - 0.3, "LIT"));
  // and the same edge on the flank, where each step is the silhouette
  boxes.push(span(-hx - 0.7, -hx - 0.3, top - 1.3, top - 0.1, BACK, front, "LIT"));
}

export const CROWN_BOXES: CrownBox[] = boxes;
