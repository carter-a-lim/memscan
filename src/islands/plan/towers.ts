/**
 * The corporate set, traced off the still.
 *
 * Carter's words: "i want the big towers to look exactly like the reference image
 * ones." So these six towers and the megabuilding are not generated. Every row is
 * read off `ref/city-plan-target.jpg` (`scripts/plan-tower-trace.mjs` prints the
 * measurements that put the numbers here), and the geometry in `PlanBlocks` is
 * built from this table, so the table is the source of truth: change a number,
 * the render changes; the next person can check it against the still.
 *
 * What was measured, and how:
 *
 * - **bearing** — the angle from the plaza centre in the still's frame, taken as
 *   `atan2(dx, -dy)` so 0° is the far side of the plaza (the megabuilding) and
 *   ±180° is the camera side. The still is oblique, so `dy` is first divided by
 *   the far-near stretch (`K`), measured by making the new outline agree with the
 *   still's own street edges.
 * - **radius** — the same offset, scaled by frame: the still's offset from the
 *   plaza centre as a fraction of its half-height, multiplied by our own half
 *   height at the plan pose (400 · tan 25° = 186.5 units). That keeps a tower in
 *   the same part of the frame as the reference instead of copying a pixel
 *   distance across two different camera distances.
 * - **width** — the tower's own dark component's width in frame, at 0.413 units
 *   per still pixel (our 596-unit-wide plan frame over 1440 px).
 * - **height rank** — occlusion order and how much flank shows in the still: the
 *   megabuilding is rank 1, `east_panels` and `south_slits` are the low ones.
 *   Absolute units follow from the rank, on the ladder the district already uses.
 * - **crown** and **lit** — read off the image, listed per row.
 *
 * No frame, logo, character or typeface is copied. Only the layout and the
 * building shapes are read from the picture.
 */

export type Pt = [number, number];

export interface Tower {
  /** Stable id: also the trace's key in `scripts/plan-tower-trace.mjs`. */
  id: string;
  /** What the still shows, in words — the copy the wall can use. */
  name: string;
  /** Degrees, 0 = far side of the plaza, ±180 = camera side. */
  bearing: number;
  /**
   * World units from the plaza centre, and the envelope, all measured on Carter's
   * annotated frame against **its plaza ring (110 px radius)** — the ruler he asked
   * for. One plaza radius is our 104-unit ring, so a measurement of 2.39 radii is
   * 249 units. These are final world units; nothing multiplies them again.
   */
  radius: number;
  w: number;
  d: number;
  /** Design height, world units. */
  h: number;
  /** Height rank in the still, 1 = tallest. */
  rank: number;
  /**
   * Height in metres, which is the axis that is judged by eye.
   *
   * The ladder is anchored, not scaled: the tallest is 800 m — a 1966 m megabuilding
   * was the cartoon the 2.3 footprint scale produced — and each rank falls
   * geometrically at 0.82, so the sixth lands near 300 m. `plan.ts` converts these
   * back into site units, so no footprint scale can leak into the height axis
   * again. `terrace-deck` is the one exception and it is deliberate: it is a
   * plaza-edge deck in the still, and it is the mass the medallion's sight line
   * clears by, so it is held at 70 m rather than at its rank's 297.
   */
  heightM: number;
  /** The tower's own yaw off the grid, degrees, read off its edges in the still. */
  yaw: number;
  /** Crown treatment as it appears in the image. */
  crown: "stepped-cap" | "spine" | "flat-machinery" | "roof-panel-row" | "slit-cap" | "terrace";
  /** Which faces carry light, and in what colour — part of the trace. */
  lit: { faces: string; colour: "paper" | "cyan" | "sodium" | "magenta" | "red" };
  /** The plan, in the tower's own frame, world units. */
  podium: Pt[];
  /** The shaft standing on the podium. */
  shaft: Pt[];
  /** The stack, bottom to top, as fractions of `h` and a plan-inset amount. */
  stack: Array<{ plan: "podium" | "shaft" | "cap"; from: number; to: number; inset: number }>;
  /** Where this row came from in the still, for the next person. */
  source: string;
}

/** An inset copy of an outline, centred on the shape's own centroid. */
function inset(pts: Pt[], by: number): Pt[] {
  let sx = 0;
  let sz = 0;
  for (const [x, z] of pts) {
    sx += x;
    sz += z;
  }
  const cx = sx / pts.length;
  const cz = sz / pts.length;
  return pts.map(([x, z]) => {
    const dx = x - cx;
    const dz = z - cz;
    const m = Math.hypot(dx, dz) || 1;
    return [x - (dx / m) * by, z - (dz / m) * by] as Pt;
  });
}

/** A rectangle centred on the origin, with its corners cut back by `c`. */
function octagon(w: number, d: number, c: number): Pt[] {
  const hw = w / 2;
  const hd = d / 2;
  const k = Math.min(c, Math.min(hw, hd) * 0.8);
  return [
    [-hw + k, -hd],
    [hw - k, -hd],
    [hw, -hd + k],
    [hw, hd - k],
    [hw - k, hd],
    [-hw + k, hd],
    [-hw, hd - k],
    [-hw, -hd + k]
  ];
}

/** A slab with a prow: one end drawn to a point, the way the north-west mass runs. */
function prow(length: number, width: number, nose: number): Pt[] {
  const l = length / 2;
  const w = width / 2;
  return [
    [-l, -w],
    [l - nose, -w * 0.55],
    [l, 0],
    [l - nose, w * 0.55],
    [-l, w],
    [-l, -w * 0.2]
  ];
}

/** An L: a wide deck with one arm running off it, the way the south-east mass sits. */
function ell(armW: number, armD: number, deckW: number, deckD: number): Pt[] {
  return [
    [-armW / 2, -armD / 2],
    [deckW - armW / 2, -armD / 2],
    [deckW - armW / 2, deckD - armD / 2],
    [-armW / 2, deckD - armD / 2]
  ];
}

export const TOWERS: Tower[] = [
  {
    // The defining one: the wide podium carrying the arc emblem, the monolithic
    // shaft above it, twin lit vents on the cap and a beacon at each shoulder.
    id: "megabuilding",
    heightM: 800,
    yaw: 0,
    name: "The megabuilding",
    bearing: 349.7,
    radius: 249,
    w: 213,
    d: 241,
    h: 268,
    rank: 1,
    crown: "stepped-cap",
    lit: { faces: "podium skirt band, twin cap vents, shoulder beacons", colour: "paper" },
    podium: octagon(96, 84, 16),
    shaft: octagon(62, 54, 8),
    stack: [
      { plan: "podium", from: 0, to: 0.2, inset: 0 },
      { plan: "shaft", from: 0.2, to: 0.84, inset: 0 },
      { plan: "shaft", from: 0.84, to: 1, inset: 7 }
    ],
    source: "still px 845-1070 x 160-360, roof strip at 160-200, emblem podium 740-1120 x 300-420"
  },
  {
    // The north-west slab: long, drawn to a prow at its plaza end, a raised spine
    // along the ridge and red markers down it.
    id: "prow-slab",
    heightM: 656,
    yaw: 40,
    name: "The prow slab",
    bearing: 309.7,
    radius: 412,
    w: 193,
    d: 231,
    h: 236,
    rank: 2,
    crown: "spine",
    lit: { faces: "prow edge line and the ridge spine", colour: "cyan" },
    podium: prow(130, 58, 30),
    shaft: prow(112, 46, 34),
    stack: [
      { plan: "podium", from: 0, to: 0.16, inset: 0 },
      { plan: "shaft", from: 0.16, to: 0.92, inset: 0 },
      { plan: "shaft", from: 0.92, to: 1, inset: 9 }
    ],
    source: "still px 615-796 x 200-456, prow at the south end, beacons along the ridge"
  },
  {
    // Two low pads with a chamfer each, roofs given over to machinery frames and
    // beacon dots. This is the squat pair east of the plaza.
    id: "roof-pads",
    heightM: 362,
    yaw: 10,
    name: "The roof pads",
    bearing: 58.4,
    radius: 326,
    w: 213,
    d: 161,
    h: 168,
    rank: 5,
    crown: "flat-machinery",
    lit: { faces: "roof machinery rails, beacon dots", colour: "red" },
    podium: octagon(80, 62, 10),
    shaft: octagon(56, 46, 7),
    stack: [
      { plan: "podium", from: 0, to: 0.22, inset: 0 },
      { plan: "shaft", from: 0.22, to: 0.94, inset: 0 },
      { plan: "shaft", from: 0.94, to: 1, inset: 6 }
    ],
    source: "still px 1187-1379 x 370-491, two pads, thin white rails and red dots on the roofs"
  },
  {
    // The long slab out east: a row of lit roof bays down its length and one
    // magenta line along the ridge.
    id: "panel-slab",
    heightM: 441,
    yaw: 30,
    name: "The panel slab",
    bearing: 75.7,
    // Traced at 6.30 plaza radii, which at the 46-degree plan pose stands outside
    // the frame entirely (it is the slab the still shows at its right edge). Held
    // at 380 so it reads as a tower rather than a postcode, and recorded as a
    // deviation from the trace rather than quietly rounded.
    radius: 380,
    w: 122,
    d: 236,
    h: 188,
    rank: 4,
    crown: "roof-panel-row",
    lit: { faces: "five roof bays in a receding row, ridge line", colour: "magenta" },
    podium: octagon(100, 40, 8),
    shaft: octagon(88, 30, 6),
    stack: [
      { plan: "podium", from: 0, to: 0.14, inset: 0 },
      { plan: "shaft", from: 0.14, to: 0.9, inset: 0 },
      { plan: "shaft", from: 0.9, to: 1, inset: 5 }
    ],
    source: "still px 1540-1779 x 290-569, five lit roof bays in a row, magenta ridge"
  },
  {
    // Near side, west of the axis: a chamfered cap with paired magenta slits, the
    // only strong magenta in the corporate set.
    id: "slit-cap",
    heightM: 538,
    yaw: -12,
    name: "The slit cap",
    bearing: 198,
    radius: 200,
    w: 64,
    d: 54,
    h: 196,
    rank: 3,
    crown: "slit-cap",
    lit: { faces: "four paired slits on the cap, plinth line", colour: "magenta" },
    podium: octagon(64, 54, 8),
    shaft: octagon(50, 42, 7),
    stack: [
      { plan: "podium", from: 0, to: 0.18, inset: 0 },
      { plan: "shaft", from: 0.18, to: 0.9, inset: 0 },
      { plan: "shaft", from: 0.9, to: 1, inset: 6 }
    ],
    source: "still px 700-853 x 938-1077, paired magenta slits on the chamfered cap"
  },
  {
    // The near-side deck: a broad arm of roof with a lit terrace band and a row of
    // beacons, low enough to sit under the reveal.
    id: "terrace-deck",
    heightM: 70,
    yaw: 22,
    name: "The terrace deck",
    bearing: 175.1,
    radius: 256,
    w: 158,
    d: 133,
    // A deck, not a tower: in the still this one is a broad roof with the terrace
    // band along its edge, and the still shows it clipping the plaza's near edge.
    // It is also the only mass near the camera axis, so its height is what the
    // medallion's sight line has to clear: at the 46-degree plan pose the ray to
    // the disc's near rim is 50 units up where this deck's far edge stands, so a
    // 34-unit deck at 110 units out leaves the index whole and clickable, and the
    // occlusion gate prints it. Heights and radii tried on the way: 60 units hid
    // 69 % of the medallion, 44 hid 23 %, 34 at the traced 102 hid 15 %, and 34 at
    // 94 hid 15-23 % — nearer the plaza is worse, because the sight line is lower
    // there. 110 is the far end of the radius bar and it clears.
    h: 34,
    rank: 6,
    crown: "terrace",
    lit: { faces: "terrace band along the roof edge, beacon row", colour: "cyan" },
    podium: octagon(92, 62, 10),
    shaft: ell(40, 46, 76, 46),
    stack: [
      { plan: "podium", from: 0, to: 0.3, inset: 0 },
      { plan: "shaft", from: 0.3, to: 0.86, inset: 0 },
      { plan: "shaft", from: 0.86, to: 1, inset: 4 }
    ],
    source: "still px 880-1099 x 743-891, green-lit terrace along the roof edge, red dots"
  }
];

/** The tower with this id, or null — the trace is the only source of these. */
export function tower(id: string): Tower | null {
  return TOWERS.find((t) => t.id === id) ?? null;
}

/** The polygon of one stack level, already inset for its own setback. */
export function planOf(t: Tower, level: Tower["stack"][number]): Pt[] {
  const base = level.plan === "podium" ? t.podium : t.shaft;
  const out = level.inset > 0 ? inset(base, level.inset) : base;
  // The podium's own plan is the widest rung, so every level is safe to extrude
  // at the block's yaw without a vertex leaving the box the block was given.
  return out;
}

/** Height in world units of one stack level. */
export function heightOf(t: Tower, level: Tower["stack"][number]): { y0: number; h: number } {
  return { y0: t.h * level.from, h: Math.max(1, t.h * (level.to - level.from)) };
}
