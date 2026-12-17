/**

 * The plan, measured off the reference still â€” the one set of numbers every layer

 * of this view reads.

 *

 * The reference (`ref/city-plan-target.jpg`) is one district seen from almost

 * directly above: a warm circular node at the centre of the frame, four wide lit

 * corridors leaving it, a ring road round the node, and the rest of the district a

 * dense mesh of large blocks with wide lit streets between them. Nothing about it

 * is radial: the mesh is a rectangular grid rotated off the frame's axes, and the

 * four corridors are the two grid lines that happen to run through the node. So

 * the layout below is that grid, with the two centre lines widened to primaries and

 * the ring roads cut through it as corridors.

 *

 * The numbers, measured off that frame at 1440Ã—900 and converted at 1 unit =

 * 596 units per 1440 px frame (2.42 px per unit):

 *

 *   node disc        160 px across  = 66 units, r 33 â€” measured, drawn a touch larger

 *   bright bands     median 6 u, q75 15 u, q90 29 u â€” so secondaries ~9, primaries ~26

 *   block            55-100 units (135-240 px): the still's blocks are big enough

 *                    that their plan shape is legible at this scale, which is the

 *                    whole reason it does not read as a blockout

 *   grid             rotated 24Â° off the frame's axes

 *

 * A block's own shape (chamfer, L, T, U, stepped, ellipse) is `plan-shapes.ts`, and

 * its prism stack is `plan-forms.ts`; this file only decides where it stands and

 * how big the envelope is. Everything is deterministic: the same numbers every run,

 * so a capture can be compared with the one before it.

 */



import { M_PER_UNIT_PLAN, gapRoads, heroParcels, parcelBlocks, parcelRoads } from "./parcels";

import { TOWERS } from "./towers";



/** Site units to metres, the same conversion the map and the gates print in. */

export const M_PER_UNIT = 1.18;



export type V3 = [number, number, number];



/**

 * The district's scale against the still, and the correction that closed the

 * trace's last gap.

 *

 * Measured two independent ways, the still's own rulers agree: its plaza ring is

 * 100 px across a 104-unit ring road (1.04 units/px) and its street pitch is 73 px

 * across our 78-unit grid (1.07 units/px). At that scale its corporate set is

 * 1.7-2.6x our widths and 2.0-3.5x our radii â€” our district was drawn at about

 * two-fifths of the reference's scale around the same plaza, which is why a

 * footprint-to-footprint IoU could not pass no matter how exactly the towers were

 * traced. Pulling the camera back could not have fixed it: the defect is a ratio,

 * and a lens moves both sides of it together.

 *

 * So everything that belongs to the district grows by `SITE` â€” the grid, the ring

 * bands, the street widths and the corporate set. The node and its plaza deck do

 * not, because those are the two things the still measures directly (a 160 px

 * disc). The camera distance follows the district, not the plaza, and the plaza

 * therefore reads smaller in frame than it used to: 6-8 % of the width against

 * the still's 10 %, where it was 14 %.

 */

export const SITE = 2.3;



/**

 * How far out the district stands, as a multiple of the plaza's own ring.

 *

 * `SITE` fixed how *big* the corporate set is. This fixes where it stands, and the

 * two are separate: the still's towers are 1.15x our sizes after `SITE` but 1.7x

 * further out, measured as a fraction of the plaza's ring (ours sat at 1.0-2.2

 * rings, the still's at 3.0-7.4). Because the frame follows the district, the two

 * numbers cannot be one number.

 */

export const RADIAL = 1;



/*

 * Why RADIAL is 1 and not 1.75, measured. Pushing the district out to the still's

 * own spread (its corporate set at 3.0-7.4 plaza-ring radii against our 1.0-2.2)

 * leaves a wide empty apron in frame: our plaza deck carries a medallion and four

 * avenues and nothing else, where the still's plaza is a built place with its own

 * structures. The frame at RADIAL 1.75 read as an empty gold crossing ringed by

 * distant blocks; at 1 it reads as a district closing on its plaza. The towers

 * standing that far back is a thing the *plaza* has to earn first, by growing its

 * own apron furniture, and that is the next piece of work rather than a number to

 * turn up tonight.

 */



export const PLAN = {

  /** The core's centre, which is also the frame's centre in every pose. */

  cx: 0,

  cz: -900,

  /**

   * The warm disc's radius, and the ring the avenues start from. Measured, not

   * chosen: at the plan pose a 38-unit disc projects 293 px across, and the

   * reference's node is 160 px, so the core is 21 units.

   */

  core: 120,

  /**

   * Two ring roads round the node. The inner one is the road the plaza is

   * surrounded by; the outer one is the second ring the still shows through the

   * mesh.

   */

  rings: [120.2, 202.9] as const,

  ringWidth: 13,

  /**

   * Four primaries, not eight. Carter read the still and counted four; the eight

   * were my prose, not the picture. Here they are the two grid lines through the

   * node, each giving two arms.

   */

  avenues: 4,

  /**

   * The grid's own rotation, **traced off Carter's annotated frame** at 15.5Â°.

   *

   * The 24Â° was ours. Bright-road pixels were sampled on rings 1.4-3.2 plaza radii

   * out and the eight strongest bearings were merged: 15.5, 105.5, 123.0, 143.5,

   * 211.0, 277.5, 313.0, 335.5. Fitting a perpendicular cross to them puts the

   * spin at 15.5Â°, with two arms landing exactly on traced peaks (15.5, 105.5) and

   * the other two 15.5Â° and 8.0Â° off theirs â€” an oblique still cannot hold a

   * perpendicular cross, so the fit minimises total error rather than hitting all

   * four. Carter's own read is that the roads are more rotated than we had them:

   * they now are, and the anchor sits 25.8Â° clear of the nearest primary, so the

   * Arasaka compound stands in a wedge with roads passing either side of it.

   */

  spin: (15.5 * Math.PI) / 180,

  /** Wide enough to read as a corridor, not a lane: 26 units â‰ˆ 63 px in frame. */

  avenueWidth: 26 * SITE,

  /** A street between two blocks: the still's q75 band. */

  streetWidth: 9 * SITE,

  /** Block pitch along the grid. A block is this less the street either side. */

  pitch: 78 * SITE,

  /** How far the mesh reaches, and the dark field beyond it. */

  reach: 560 * SITE,

  field: 720 * SITE

} as const;



export interface Block {

  x: number;

  z: number;

  /** Yaw, radians â€” the grid's own angle, so a block lines up with its street. */

  ry: number;

  w: number;

  d: number;

  h: number;

  /** Ladder family: the plum masses and the indigo ones, mixed as the still mixes them. */

  tone: "L3" | "L4";

  /** 0..1, out from the core: drives emission, never albedo. */

  ring: number;

  /** Which cell of the grid this block came from, so layers can group without sharing state. */

  sector: number;

  /** 0 near the node, 1 mid, 2 out: drives height and roof detail. */

  band: number;

  /** Set on the corporate set: the row in `towers.ts` this block is, so its plan

   *  and its stack come from the trace instead of the generator. */

  tower?: string;

  /**

   * The lot's outline in this block's own frame, when the block came from the

   * drawn parcel table. The mass extrudes this instead of a seeded shape, so the

   * building stands on the lot the map shows and not near it. Blocks that keep

   * the generator have no `poly` and still get their shape from `plan-shapes.ts`.

   */

  poly?: Array<[number, number]>;

  /** The table row this block came from, so a gate can match by identity, not by distance. */
  id?: string;

}



const seed = (n: number) => {

  // `Math.abs` is the whole fix for the negative heights: a block's key can be a

  // negative number (the grid indexes run either side of zero), the multiply kept

  // the sign, and every draw from that generator came back negative â€” so

  // `heightFor` could return a negative height, which `form()` then clamped to a

  // 4-unit stub. 19 of 101 parcels were stubs and no gate could see it; the 2D map

  // printed a negative metre value and made it obvious.

  let s = Math.abs(n * 2654435761) % 2147483647 || 11;

  return () => {

    s = (s * 16807) % 2147483647;

    return s / 2147483647;

  };

};



/**

 * Street width for one grid line, indexed from the centre line out.

 * The two lines through the node are the primaries; everything else is a

 * secondary, jittered so no two streets are the same width.

 */

const lineWidth = (index: number): number => {

  if (index === 0) return PLAN.avenueWidth;

  const g = seed(4801 + Math.abs(index) * 131);

  return PLAN.streetWidth - 2.5 + g() * 5;

};



/**

 * The frame's landmarks, exported because a gate has to ray-test them: the

 * medallion must be screened by the big one at the plan pose and clear of it by

 * the near pose, and that is a measurement, not a look.

 */

/**

 * The corporate set, exported because a gate has to ray-test it: the medallion

 * must stand clear of every one of these at the plan pose, and that is a

 * measurement, not a look.

 *

 * The positions and the envelopes are the trace's (`towers.ts`), not a taste:

 * each row is a tower read off the still, with its bearing, its radius, its

 * measured width and its height rank.

 */

export const LANDMARKS: Array<{ id: string; a: number; r: number; w: number; d: number; h: number }> =

  heroParcels().map((p) => ({

    id: p.tower as string,

    // Measured, not authored: the same table the renderer builds from, so a gate

    // that ray-tests these is testing where the towers actually stand.

    a: Math.atan2(p.x - PLAN.cx, -(p.z - PLAN.cz)),

    r: Math.hypot(p.x - PLAN.cx, p.z - PLAN.cz),

    w: p.w,

    d: p.d,

    h: p.height / M_PER_UNIT

  }));



/** Height, from the band and the block's own draw: near masses are the tall ones. */

const heightFor = (r: number, g: () => number): number => {

  // The apron: low terraces only, so the disc is not walled in.

  if (r < 345 * RADIAL) return 50 + g() * 37;

  // The district tops out under the corporate set: the tower ladder is anchored at

  // 800 m (see `heightM` in `towers.ts`), so a block may not stand as tall as the

  // megabuilding. 130 units is 415 m.

  const cap = 130;

  if (r < 271 * RADIAL) return Math.min(cap, (62 + g() * 74) * SITE * 0.55);

  if (r < 534 * RADIAL) return Math.min(cap, (34 + g() * 62) * SITE * 0.55);

  return Math.min(cap, (16 + g() * 40) * SITE * 0.55);

};



/**

 * The grid and the rings, then the four landmarks.

 *

 * Cells sit *between* the street lines, never on them: `streets()` draws its

 * strips along the grid lines at multiples of the pitch, so a block centred on a

 * line stands on its own road and the gutter between it and its neighbour is

 * ground nobody painted. Half a pitch of offset is the whole difference between

 * a lit street between two blocks and a black seam, and it is the layout's own

 * grid either way â€” the same pitch, the same spin, the same four arms.

 *

 * One cell holds one plate. The compound that used to be two slender masses in

 * one wedge is `plan-forms.ts`' job now â€” a podium over the whole plate with one

 * to three shafts on it â€” so the plate takes the whole lot the cell was given,

 * from kerb to kerb, and no lot is left between one building and the next.

 */

/**

 * The district the renderer builds.

 *

 * Two sources, in this order: the drawn parcel table (`parcels.ts`, exported by

 * `map.ts`), then the generator below. The table wins wherever it speaks, which

 * is everywhere the map has been drawn; the generator stands behind it as the

 * fallback for a build with no table. `scripts/plan-conform-gate.mjs` prints the

 * share each source covers, so "the 3D conforms to the map" is a number and not

 * an assertion.

 */

export function blocks(): Block[] {

  const fromParcels = conforming();

  if (fromParcels.length) return fromParcels;

  return generated();

}



/**

 * One block per drawn lot: the polygon, its own yaw, and the height the drawing

 * printed. Nothing here re-seeds a footprint â€” a rebuild of the district is the

 * same district because the table is the table.

 *

 * The corporate lots keep their traced stack (`LANDMARKS`), which is the same

 * trace the map draws their podium from, so those six are conformed on both

 * sides rather than two ways.

 */

function conforming(): Block[] {

  const rows = parcelBlocks();

  if (!rows.length) return [];

  const out: Block[] = [];

  rows.forEach((p, index) => {

    const r = Math.hypot(p.x - PLAN.cx, p.z - PLAN.cz);

    if (r > PLAN.reach) return;

    // Tone is a hash of the lot's own id, so a lot cannot change family between

    // builds and the two ladder meshes stay mixed the way the still mixes them.

    let key = 7;

    for (let i = 0; i < p.id.length; i += 1) key = (key * 31 + p.id.charCodeAt(i)) % 2147483647;

    const g = seed(key);

    out.push({

      x: p.x,

      z: p.z,

      ry: p.ry,

      w: p.w,

      d: p.d,

      h: Math.max(4, p.height / M_PER_UNIT_PLAN),

      tone: p.tower ? "L4" : g() < 0.44 ? "L3" : "L4",

      ring: Math.min(1, r / PLAN.reach),

      sector: index,

      band: r < 271 * RADIAL ? 0 : r < 534 * RADIAL ? 1 : 2,

      poly: p.poly,

      id: p.id,

      tower: p.tower

    });

  });

  return out;

}



/** The generator: the district built from the grid and the rings. */

function generated(): Block[] {

  const out: Block[] = [];

  const cos = Math.cos(PLAN.spin);

  const sin = Math.sin(PLAN.spin);

  // Integer, deliberately: a fractional bound walks the grid in fractional

  // indices, the block seed then goes negative, and `seed()` hands back negative

  // values until a whole row of parcels has a negative height. `form()` clamps

  // those to a 4-unit stub, so nothing crashed and no gate caught it â€” the 2D map

  // printed a negative height in metres and made it visible. Fixing the walk moves

  // every block by up to one cell; that is a correction, not a regression.

  const half = Math.floor(PLAN.reach / PLAN.pitch);



  const toWorld = (u: number, v: number): [number, number] => [

    PLAN.cx + u * cos - v * sin,

    PLAN.cz + u * sin + v * cos

  ];



  /**

   * The ring: inside the outer ring road the district is a circle of buildings

   * standing shoulder to shoulder round the plaza, not a grid. Carter's read of

   * the still is exact â€” the blocks only start once you are outside that ring.

   * The ring is three bands of masses, each cut to its own arc, so the circle is

   * made of buildings that touch rather than a wall.

   *

   * A band's blocks are placed the way a grid cell is: the block is the band less

   * a lane between neighbours and less the ring road's own kerb, so the band

   * reads as a row of frontages and what is left between two of them is a street.

   * The four avenues are still clear â€” a block whose arc the avenue runs through

   * is cut back on that side rather than dropped, which is what left a wedge of

   * empty lot at every crossing before.

   */

  const BANDS: Array<{ r0: number; r1: number; arc: number }> = [

    // The plaza's apron. The still keeps a wide open deck round the node, with the

    // corporate towers standing back from it; our first ring used to start 52 units

    // out and build to 136, which walled the medallion in at any lens below 30

    // degrees off vertical (measured: `scripts/plan-occlusion-gate.mjs`, 100 %

    // blocked at 46 degrees). The ring now starts at the apron edge and the band

    // stays low, so the index has a sight line of its own.

    { r0: 120 * RADIAL, r1: 230 * RADIAL, arc: 143 },

    { r0: 260 * RADIAL, r1: 465 * RADIAL, arc: 179 },

    { r0: 501 * RADIAL, r1: 616 * RADIAL, arc: 212 }

  ];

  const wrap = (a: number): number => {

    let x = a;

    while (x > Math.PI) x -= Math.PI * 2;

    while (x < -Math.PI) x += Math.PI * 2;

    return x;

  };

  for (let b = 0; b < BANDS.length; b += 1) {

    const band = BANDS[b];

    const rc = (band.r0 + band.r1) / 2;

    const count = Math.max(6, Math.round((Math.PI * 2 * rc) / band.arc));

    const step = (Math.PI * 2) / count;

    for (let k = 0; k < count; k += 1) {

      const g = seed(10427 + b * 977 + k * 131);

      const depth = (band.r1 - band.r0) * (0.9 + g() * 0.07);

      const r = rc + (g() - 0.5) * Math.max(0, band.r1 - band.r0 - depth);

      let ang = k * step + step * 0.5 + (g() - 0.5) * step * 0.06;

      let chord = ((Math.PI * 2 * r) / count) * (0.91 + g() * 0.07);



      // The arm corridors: cut this block back where an avenue runs through its

      // arc, on the side the avenue is, and keep the rest of the frontage.

      let a0 = ang - (chord / 2 + 0.6) / r;

      let a1 = ang + (chord / 2 + 0.6) / r;

      const clear = Math.asin(Math.min(1, (PLAN.avenueWidth / 2 + 1) / r));

      for (let i = 0; i < PLAN.avenues; i += 1) {

        const arm = PLAN.spin + (i / PLAN.avenues) * Math.PI * 2;

        const da = wrap(arm - ang);

        if (Math.abs(da) > Math.PI / 2) continue;

        const m0 = ang + da - clear;

        const m1 = ang + da + clear;

        if (m1 <= a0 || m0 >= a1) continue;

        if (da > 0) a1 = Math.min(a1, m0);

        else a0 = Math.max(a0, m1);

      }

      chord = (a1 - a0) * r;

      ang = (a0 + a1) / 2;

      if (chord < 11) continue;



      const x = PLAN.cx + Math.sin(ang) * r;

      const z = PLAN.cz - Math.cos(ang) * r;

      out.push({

        x,

        z,

        ry: -ang,

        w: chord,

        d: depth,

        h: heightFor(r, g),

        tone: g() < 0.42 ? "L3" : "L4",

        ring: Math.min(1, r / PLAN.reach),

        sector: -3 - b,

        band: b === 2 ? 1 : 0

      });

    }

  }



  for (let i = -half - 1; i <= half; i += 1) {

    for (let j = -half - 1; j <= half; j += 1) {

      // The cell's free span: from the far side of the street on its low edge to

      // the near side of the street on its high edge.

      const u0 = i * PLAN.pitch + lineWidth(i) / 2;

      const u1 = (i + 1) * PLAN.pitch - lineWidth(i + 1) / 2;

      const v0 = j * PLAN.pitch + lineWidth(j) / 2;

      const v1 = (j + 1) * PLAN.pitch - lineWidth(j + 1) / 2;

      const w = u1 - u0;

      const d = v1 - v0;

      if (w < 12 || d < 12) continue;

      const [bx, bz] = toWorld((u0 + u1) / 2, (v0 + v1) / 2);

      const r = Math.hypot(bx - PLAN.cx, bz - PLAN.cz);

      if (r > PLAN.reach) continue;

      // Inside the ring road the district is the ring, not the grid.

      if (r < 501 * RADIAL) continue;



      const g = seed(7919 * (i * 61 + j * 17 + 3) + 101);

      const band = r < 271 * RADIAL ? 0 : r < 534 * RADIAL ? 1 : 2;

      out.push({

        x: bx,

        z: bz,

        ry: PLAN.spin,

        w,

        d,

        h: heightFor(r, g) * (band === 0 ? 1 : 0.9 + g() * 0.2),

        tone: g() < 0.44 ? "L3" : "L4",

        ring: Math.min(1, r / PLAN.reach),

        sector: i * 31 + j,

        band

      });

    }

  }



  // The landmarks, from the exported table: the tower that owns the frame and the

  // corporate wall that crowds the node. Without them a mesh is a texture.

  for (const m of LANDMARKS) {

    const t = TOWERS.find((row) => row.id === m.id)!;

    const x = PLAN.cx + Math.sin(m.a) * m.r;

    const z = PLAN.cz - Math.cos(m.a) * m.r;

    out.push({

      x,

      z,

      ry: PLAN.spin + (t.yaw * Math.PI) / 180,

      w: m.w,

      d: m.d,

      h: m.h,

      tone: "L4",

      ring: 0.1,

      sector: -2,

      band: 0,

      tower: t.id

    });

  }



  return out;

}



/**

 * The streets as lit ground: one strip per grid line, cut where it crosses the

 * plaza.

 *

 * A street here is not painted on a plane, it is the floor of the gap the blocks

 * leave â€” which is why its width is the same number the blocks were cut back by.

 * The still's ground is the brightest thing in the district apart from the node

 * itself, so these strips are what makes the mesh read from above at all.

 */

export interface Street {

  x: number;

  z: number;

  w: number;

  d: number;

  ry: number;

  /** True for the two lines through the node: the primaries. */

  major: boolean;

}

/**

 * Which network the street layer draws.

 *

 * The table's own chains, by default. `?streets=gaps` installs the network the

 * block gaps themselves derive, and every strip, kerb row and traffic mark below

 * is then read off that instead — one renderer, one set of numbers, a

 * street width that comes out of the payload rather than out of `PLAN`.

 */

let gaps = false;



export function selectGapStreets(on: boolean): void {

  if (gaps === on) return;

  gaps = on;

  SEGMENTS = null;

}



const network = () => (gaps ? gapRoads() : parcelRoads());



/**

 * The streets, from the frame's own light chains.

 *

 * `scripts/trace-from-frame.py` segments the bright seams between masses and

 * skeletonises them; the polylines in the table are that skeleton. A street here

 * is therefore the gap the lots leave, drawn where the reference draws its

 * chains — not a grid line and a spin angle. Each polyline becomes a strip per

 * segment, so a bent street stays bent.

 */

export function streets(): Street[] {

  const out: Street[] = [];

  for (const road of network()) {

    const width = road.width ?? PLAN.streetWidth;

    const pts = road.pts;

    for (let i = 0; i < pts.length - 1; i += 1) {

      const [x1, z1] = pts[i];

      const [x2, z2] = pts[i + 1];

      const len = Math.hypot(x2 - x1, z2 - z1);

      if (len < 6) continue;

      const r = Math.hypot((x1 + x2) / 2 - PLAN.cx, (z1 + z2) / 2 - PLAN.cz);

      out.push({

        x: (x1 + x2) / 2,

        z: (z1 + z2) / 2,

        w: len,

        d: width,

        ry: Math.atan2(z2 - z1, x2 - x1),

        major: r < PLAN.rings[1] * 2.2

      });

    }

  }

  return out;

}



/**

 * Every street segment, once, for the point tests below.

 *

 * Held until the network is swapped: a point test still reading the traced roads

 * after `?streets=gaps` would lay infill across the very gaps it is drawing.

 */

let SEGMENTS: Array<[number, number, number, number]> | null = null;

const roadSegments = (): Array<[number, number, number, number]> => {

  if (SEGMENTS) return SEGMENTS;

  const out: Array<[number, number, number, number]> = [];

  for (const road of network()) {

    for (let i = 0; i < road.pts.length - 1; i += 1) {

      const [x1, z1] = road.pts[i];

      const [x2, z2] = road.pts[i + 1];

      out.push([x1, z1, x2, z2]);

    }

  }

  SEGMENTS = out;

  return out;

};



/** True when a point stands in a street, with a margin â€” used to keep infill off

 *  the road surface. */

export function onStreet(x: number, z: number, pad = 0): boolean {

  const limit = PLAN.streetWidth / 2 + pad;

  for (const [x1, z1, x2, z2] of roadSegments()) {

    const dx = x2 - x1;

    const dz = z2 - z1;

    const len2 = dx * dx + dz * dz;

    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / len2)) : 0;

    if (Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz)) <= limit) return true;

  }

  return false;

}

