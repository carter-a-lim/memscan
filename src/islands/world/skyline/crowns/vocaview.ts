/**
 * VOCAVIEW's crown, lit so the tower names itself from the street.
 *
 * The model is a glazed shaft inside a mullion frame, a floor plate every 7.6 m,
 * an observation deck 88 m across at 246 m, and a roof canopy that cantilevers
 * 20 m out over the plaza face. The model already lights the deck's *bottom*
 * ring and the floor edges; what it leaves dark is everything above them — and
 * from below, at 453 m, that dark top is the whole crown.
 *
 * So the crown is built out of the edges the drawing stops at, and it is
 * deliberately three lines, not a lattice:
 *
 *  - **the deck's head** — a sodium tube round the flange's top edge at 266 m.
 *    The deck is 88 m against a 68 m shaft and the model's own ring draws its
 *    foot, so this closes the glazed storey into a lit band: the widest thing in
 *    the crown, and the one line in the frame that is wider than the tower it
 *    caps.
 *  - **the parapet** — a sodium tube on the roof's edge at 278 m, 66 m, one step
 *    in. Two rims of different width, and the setback between them is the crown:
 *    a platform, then a roof.
 *  - **the slab** — magenta, and only magenta, round the crown canopy: the mouth
 *    a camera in front of the tower reads, the cantilever's tip the plaza reads,
 *    and the two flanks that give the plate its depth. It is the one thing that
 *    belongs to this tower and no other — a crown that leaves the roof and hangs
 *    — so it is the one thing not drawn in sodium.
 *
 * Every tube is 3 m and 4 m, centred on the edge it marks: about one site unit,
 * three to six pixels at 453 m. Thinner than 2 m is an antialiased rumour at
 * that distance; thicker than 4 m stops being a line and starts being a band.
 * They are opaque `LIT`/`RED` — flat, self-lit, unfogged, no bloom — so a mass
 * face beside them stays dark. Sitting half in and half out of the mass is how a
 * tube is fixed to a building, and it keeps the light out of the geometry that
 * would otherwise swallow it.
 *
 * Coordinates are the model's own: x right, y up from the tower's foot, z toward
 * the street, in site units. The metre values are the ones `hero_vocaview.py`
 * builds to, so auditing the crown is auditing the model.
 */

import { ALT_SCALE } from "../../manifest";
import type { CrownBox } from "../crown";

/** Metres to site units. One unit is 3.193 m; the crown is authored in metres. */
const u = (metres: number) => metres * ALT_SCALE;

/** A line's section. 3 m is four pixels at 453 m; 4 m is the slab's own edge. */
const LINE = 3.0;
const LIP = 4.0;

/**
 * One tube, metres in, units out. `w/h/d` are full extents, not halves; `rotY`
 * is dropped because every bar here is axis-aligned to the tower.
 */
const bar = (
  slot: CrownBox["slot"],
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number
): CrownBox => ({ x: u(x), y: u(y), z: u(z), w: u(w), h: u(h), d: u(d), slot });

/**
 * A tube round the edge of a rectangular footprint: four mitred bars, each
 * centred on its edge so half the section stands proud of the face.
 */
const edge = (
  slot: CrownBox["slot"],
  hx: number,
  hz: number,
  y: number,
  t: number
): CrownBox[] => [
  bar(slot, 0, y, -hz, 2 * hx + t, t, t),
  bar(slot, 0, y, hz, 2 * hx + t, t, t),
  bar(slot, -hx, y, 0, t, t, 2 * hz - t),
  bar(slot, hx, y, 0, t, t, 2 * hz - t)
];

/* The model's own extents, in metres, as `hero_vocaview.py` builds them. */
const DECK = { top: 266, hx: 44, hz: 36 };
const ROOF = { top: 278, hx: 33, hz: 27 };
/** The canopy: 58 m across, cantilevered from z 5 m out to z 35 m. */
const CANOPY = { y0: 288, y1: 292, hx: 29, z0: 5, z1: 35 };

export const CROWN_BOXES: CrownBox[] = [
  // The deck's head, level with the top of the glazed storey.
  ...edge("LIT", DECK.hx, DECK.hz, DECK.top, LINE),

  // The parapet, standing on the roof's own edge.
  ...edge("LIT", ROOF.hx, ROOF.hz, ROOF.top, LINE),

  // The slab: the mouth a camera in front of the tower reads, the cantilever's
  // tip the plaza reads, and the two flanks that give the plate its depth.
  // Nothing else in the crown is magenta.
  bar("RED", 0, (CANOPY.y0 + CANOPY.y1) / 2, CANOPY.z0, 2 * CANOPY.hx + LIP, CANOPY.y1 - CANOPY.y0, LIP),
  bar("RED", 0, (CANOPY.y0 + CANOPY.y1) / 2, CANOPY.z1, 2 * CANOPY.hx + LIP, CANOPY.y1 - CANOPY.y0, LIP),
  bar("RED", -CANOPY.hx, (CANOPY.y0 + CANOPY.y1) / 2, (CANOPY.z0 + CANOPY.z1) / 2, LIP, CANOPY.y1 - CANOPY.y0, CANOPY.z1 - CANOPY.z0),
  bar("RED", CANOPY.hx, (CANOPY.y0 + CANOPY.y1) / 2, (CANOPY.z0 + CANOPY.z1) / 2, LIP, CANOPY.y1 - CANOPY.y0, CANOPY.z1 - CANOPY.z0)
];
