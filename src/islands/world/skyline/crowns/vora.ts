/**
 * VORA's crown, in the tower's own frame.
 *
 * VORA is a split twin: a west shaft that stops at 248 m under a stepped roof,
 * an east shaft that carries on to a cantilevered crown, and an 18 m gap
 * between them with the exposed lift core standing in it. The gap is the thing
 * no other tower on the plaza has, so this crown is lighting for the gap first
 * and a rim second.
 *
 * The fishbowl camera stands 160 units out and 0.7 units up, on the tower's +X
 * side, which is the side the east shaft occupies: from there the east shaft
 * covers the gap and only the slot's far lip is seen down the well. The gap is
 * therefore lit to read from the plaza and the orbit, and at the fishbowl it
 * reads as the stepped edge of the shaft it belongs to. What is lit, in order
 * of how far it carries:
 *
 *  - the mouth's two lips, 4 m of sodium down the street face of each shaft hard
 *    against the slot, stepping inward as each shaft sets back. Two lines with
 *    darkness between them is the twin, stated once at 1.7 px per metre here
 *    (7 px) and still a line at the orbit.
 *  - the core inside the slot, in magenta: two bars on its street face, so the
 *    gap is lit from within and the slot is not a painted stripe — it has a back.
 *  - the crown's top edges, sodium: the plate's shoulder at 344 m and the deck's
 *    lid at 361 m, 2.4 m fascias standing 0.5 m proud. From the street these
 *    are the silhouette; from 380 m and the orbit they are the lines the crown
 *    is read by.
 *  - one line on the plate's soffit, because the underside of the cantilever is
 *    most of the crown the street camera sees.
 *
 * Measured on frame 1739 at 1440x900: the lit crown is 98 x 68 px, its longest
 * stroke 71 px at 2-3 px thick, sodium at L* 82 against a sky of L* 1.8.
 *
 * Nothing stands in the gap: the lips sit on the shafts' own faces and the
 * magenta on the core, which is the model's own structure. Every bar is 0.5-0.6
 * m proud and 2.4-4 m through, so no light crosses a mass face — the darkness
 * between the lips is what makes the twin read.
 *
 * Units: authored in metres and multiplied by `ALT_SCALE`, so the boxes land in
 * the frame `public/models/hero-vora.glb` is written in (`x` right, `y` up from
 * the foot, `z` toward the street).
 */
import { ALT_SCALE } from "../../manifest";
import type { CrownBox } from "../crown";

/** Metres to site units, the units the hero GLBs are baked in. */
const M = ALT_SCALE;

/** The crown's levels, straight off `scripts/blender/hero_vora.py`. */
const PLATE = { y0: 326, y1: 344, x0: 15, x1: 65, z0: -22, z1: 22 };
const DECK = { y0: 356, y1: 361, x0: 16, x1: 64, z0: -22, z1: 22 };

/**
 * The twins and the slot between them. Both inner faces step away from the slot
 * as the shafts rise — 18 m at the foot, 32 m above 150, 40 m above 214 — so the
 * gap widens upward and the lighting follows the step, not a straight line.
 * Heights and half-widths are `hero_vora.py`'s own.
 */
const WEST: ReadonlyArray<readonly [number, number, number, number]> = [
  [38, 150, -9, -26],
  [150, 214, -16, -21.5],
  [214, 248, -24, -18.5]
];
// The east shaft's last step (268-326) is under the crown plate's 4 m cantilever,
// so its lip is lit only where the overhang does not shade it — a bar there
// reads as a dashed line. The lip stops at the shoulder instead.
const EAST: ReadonlyArray<readonly [number, number, number, number]> = [
  [38, 176, 9, -27],
  [176, 268, 16, -22.5]
];
const CORE = { half: 5.5, street: -7, y0: 40, y1: 242 };

/** A centred box: metres in, site units out. */
const box = (slot: CrownBox["slot"], x: number, y: number, z: number, w: number, h: number, d: number): CrownBox => ({
  x: x * M,
  y: y * M,
  z: z * M,
  w: w * M,
  h: h * M,
  d: d * M,
  slot
});

/**
 * A fascia round all four edges of a rectangle: its outer face `out` metres
 * beyond the rectangle, `t` metres thick, `h` tall, centred on `y`. The two long
 * bars run the full span and the short ones sit between them, so a corner is
 * one box thick and not three.
 */
function fascia(
  slot: CrownBox["slot"],
  r: { x0: number; x1: number; z0: number; z1: number },
  y: number,
  h: number,
  t: number,
  out: number
): CrownBox[] {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const span = r.x1 - r.x0 + 2 * (out + t);
  const reach = r.z1 - r.z0 + 2 * (out + t);
  return [
    box(slot, cx, y, r.z1 + out + t / 2, span, h, t),
    box(slot, cx, y, r.z0 - out - t / 2, span, h, t),
    box(slot, r.x1 + out + t / 2, y, cz, t, h, reach),
    box(slot, r.x0 - out - t / 2, y, cz, t, h, reach)
  ];
}

/** A flat band on a ceiling, `w` wide and `inset` in from the edge: four bars
 *  seen from underneath, the crown's only line the street camera can read. */
function soffit(
  slot: CrownBox["slot"],
  r: { x0: number; x1: number; z0: number; z1: number },
  y: number,
  h: number,
  w: number,
  inset: number
): CrownBox[] {
  const x0 = r.x0 + inset;
  const x1 = r.x1 - inset;
  const z0 = r.z0 + inset;
  const z1 = r.z1 - inset;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return [
    box(slot, cx, y, z1 - w / 2, x1 - x0, h, w),
    box(slot, cx, y, z0 + w / 2, x1 - x0, h, w),
    box(slot, x1 - w / 2, y, cz, w, h, z1 - z0 - 2 * w),
    box(slot, x0 + w / 2, y, cz, w, h, z1 - z0 - 2 * w)
  ];
}

/** A vertical bar on a street-facing wall: `w` wide, `proud` off the wall. */
function jamb(slot: CrownBox["slot"], x: number, zWall: number, w: number, y0: number, y1: number, proud = 0.6): CrownBox {
  return box(slot, x, (y0 + y1) / 2, zWall - proud / 2, w, y1 - y0, proud);
}

export const CROWN_BOXES: CrownBox[] = [
  // The twin, stated as two stepped lines: each shaft's inner edge lit on its
  // own street face, flush with the slot, so the gap widens with the tower.
  ...WEST.map(([y0, y1, inner, wall]) => jamb("LIT", inner + 2, wall, 4, y0, y1)),
  ...EAST.map(([y0, y1, inner, wall]) => jamb("LIT", inner + 2, wall, 4, y0, y1)),

  // The core, seen down the slot: two magenta bars on its street face, so the
  // gap has a lit back and the tower has depth.
  jamb("RED", -CORE.half + 0.7, CORE.street, 1.4, CORE.y0, CORE.y1, 0.5),
  jamb("RED", CORE.half - 0.7, CORE.street, 1.4, CORE.y0, CORE.y1, 0.5),

  // The crown's top edges: the plate's shoulder and the deck's lid.
  ...fascia("LIT", PLATE, PLATE.y1 - 1.2, 2.4, 0.6, 0.5),
  ...fascia("LIT", DECK, DECK.y1 - 1.2, 2.4, 0.6, 0.5),

  // The cantilever's underside, which is most of the crown the street sees: one
  // flat band just inside the plate's edge, 3 m across.
  ...soffit("LIT", PLATE, PLATE.y0 - 0.3, 0.8, 2.4, 1.2)
];
