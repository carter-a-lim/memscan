/**
 * The anchor: the compound Carter circled on his own copy of the still.
 *
 * He marked one building on `ref/city-plan-annotated.png` and called it "one of the
 * big buildings". That makes it the first polygon on the map and the thing the rest
 * of the district is drawn off, so its numbers are measured from his frame rather
 * than from prose:
 *
 * - the plaza's own ring in that frame fits a circle of **110 px radius** at
 *   (988, 562), and that radius is the **scale unit** here — one plaza radius.
 * - the circled stroke, taken as a connected component of its own colour, has a
 *   bounding box of **225 x 255 px**, so the compound is **2.05 plaza radii across
 *   and 2.32 deep**.
 * - its centre sits **2.39 radii** from the plaza centre at a bearing of **-10.3°**
 *   (which is 349.7° in the map's convention, north up).
 *
 * The shape is his description read against the pixels: a wide rectilinear mass
 * with chamfered outer corners, a stepped front edge facing the plaza, an inset
 * courtyard notch at its base, roof blocks on top, and the lit deck along its foot.
 *
 * Everything is expressed in plaza radii, so the map can put it at our own plaza's
 * 104-unit ring without a second conversion.
 */

export interface AnchorShape {
  /** World polygon, plaza radii, x east and z south, centred on the compound. */
  outline: Array<[number, number]>;
  /** Roof blocks, inside the outline. */
  roofs: Array<Array<[number, number]>>;
  /** The courtyard notch cut out of the base, drawn as a hairline. */
  notch: Array<[number, number]>;
  /** The lit deck along the foot, drawn as a hairline band. */
  deck: Array<[number, number]>;
}

export const ANCHOR = {
  id: "north-compound",
  name: "North compound",
  /** Degrees, north up; measured off the annotated frame. */
  bearingDeg: 349.7,
  /** To the compound's centre, in plaza radii. */
  radiusRadii: 2.39,
  /** Measured width and depth, in plaza radii. */
  w: 2.05,
  d: 2.32,
  /** Everything the outline below is built from, kept so it can be re-checked. */
  source: {
    file: "ref/city-plan-annotated.png",
    plazaPx: { x: 988, y: 562, r: 110 },
    strokePx: { x0: 829, y0: 176, x1: 1053, y1: 430, px: 2939 },
    note: "the streaming watermark in that frame's top-right corner is ignored, not traced"
  }
} as const;

/** The compound's plan, in plaza radii, centred on itself. */
export function anchorShape(): AnchorShape {
  const hw = ANCHOR.w / 2;
  const hd = ANCHOR.d / 2;
  const c = 0.16; // corner chamfer
  const step = 0.26; // how far the outer bays step back from the front face
  const notch = 0.3; // half width of the courtyard notch
  const notchD = 0.28;

  // Clockwise from the north-west corner. The front (south) edge carries the two
  // steps and the notch, which is what makes the base read as a compound rather
  // than a slab: the bays either side sit back from the centre block.
  const outline: Array<[number, number]> = [
    [-hw + c, -hd],
    [hw - c, -hd],
    [hw, -hd + c],
    [hw, hd - step - c],
    [hw - c, hd - step],
    [hw - step, hd - step],
    [hw - step, hd],
    [notch, hd],
    [notch, hd - notchD],
    [-notch, hd - notchD],
    [-notch, hd],
    [-hw + step, hd],
    [-hw + step, hd - step],
    [-hw + c, hd - step],
    [-hw, hd - step - c],
    [-hw, -hd + c]
  ];

  // Three roof blocks: the tall centre and two lower wings, which is what the
  // still shows on top of it.
  const wing = hw - step - 0.1;
  const roofs: Array<Array<[number, number]>> = [
    [
      [-notch - 0.06, -hd + 0.12],
      [notch + 0.06, -hd + 0.12],
      [notch + 0.06, hd - 0.5],
      [-notch - 0.06, hd - 0.5]
    ],
    [
      [-wing, -hd + 0.12],
      [-notch - 0.12, -hd + 0.12],
      [-notch - 0.12, hd - step - 0.12],
      [-wing, hd - step - 0.12]
    ],
    [
      [notch + 0.12, -hd + 0.12],
      [wing, -hd + 0.12],
      [wing, hd - step - 0.12],
      [notch + 0.12, hd - step - 0.12]
    ]
  ];

  const notchShape: Array<[number, number]> = [
    [-notch, hd - notchD],
    [notch, hd - notchD],
    [notch, hd],
    [-notch, hd]
  ];

  const deck: Array<[number, number]> = [
    [-hw + step, hd],
    [hw - step, hd],
    [hw - step, hd + 0.14],
    [-hw + step, hd + 0.14]
  ];

  return { outline, roofs, notch: notchShape, deck };
}

/** The compound's centre in world units, from the map's own plaza ring. */
export function anchorCentre(ringUnits: number, cx: number, cz: number): { x: number; z: number } {
  const a = (ANCHOR.bearingDeg * Math.PI) / 180;
  const r = ANCHOR.radiusRadii * ringUnits;
  return { x: cx + Math.sin(a) * r, z: cz - Math.cos(a) * r };
}

/** Scale a plaza-radius shape into world units and place it on the map. */
export function placeAnchor(pts: Array<[number, number]>, ringUnits: number, centre: { x: number; z: number }): Array<[number, number]> {
  return pts.map(([x, z]) => [centre.x + x * ringUnits, centre.z + z * ringUnits] as [number, number]);
}
