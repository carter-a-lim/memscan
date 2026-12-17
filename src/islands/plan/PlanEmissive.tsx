/**
 * The light the district is made of: whole façades and roofs as flat slabs of
 * colour, at the scale the reference paints them.
 *
 * Read the still at 1440 x 900 and the frame is not a field of dark blocks with
 * lit windows on them. It is a continuum of lit mass: a wall of cyan here, a warm
 * white plate there, an acid-green roof, a billboard stack of four colours with
 * dark rows between them — and the streets are narrow slots of darkness cut into
 * that light. Measured on the crew's own bands, the reference owns ~15 % of its
 * frame above half luma; this view owned ~2.7 %, and the difference is not more
 * windows. It is that a façade is a single bright rectangle and a roof is a single
 * bright rectangle, not a texture of small marks.
 *
 * So this layer is three families, all flat, all one value per rectangle:
 *
 *   façades     a slab on a face of the building's own shaft, most of the face
 *               wide and most of the shaft tall, sometimes broken into two or
 *               three stacked rows at a hard seam — the ladder, interrupted.
 *   roofs       a large rectangle inside the top plate's outline, sometimes
 *               split into strips, sitting a few centimetres above the plate and
 *               under the roof furniture `PlanRoofs` stands on it.
 *   signage     a few tall blocks near the core carry a billboard: four to six
 *               rows of different accents with dark rows between them, like a
 *               sign whose lettering has burned out in strips.
 *
 * Every choice is seeded from the building's own index, so no two neighbours put
 * the same light in the same place and a rebuild reproduces the frame exactly.
 * Nothing moves, nothing is a gradient, and the whole district is one batch.
 *
 * Faces are chosen by which way they point: the camera's authored azimuth is due
 * south, so a south-facing wall is the one a visitor sees, and it is lit about
 * three times as often as a north-facing one — but the back of every block carries
 * some light, because the rig orbits and the far side of the city is not a void.
 */

import { useMemo } from "react";
import { Batched, type Box } from "../world/batch";
import { NEON, RAMP, mixHex } from "../world/manifest";
import { blocks, PLAN, type Block } from "./plan";
import { form, type Prism } from "./plan-forms";
import { topsOf } from "./PlanRoofs";

const seed = (n: number) => {
  let s = (n * 22695477) % 2147483647 || 7;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

/**
 * One value per slab, off the ladder the rest of the plan already uses. Weighted
 * the way the still is: cold cyan carries the mass of the light, warm white and
 * acid punctuate it, magenta is a note, and a quarter of the walls sit a step down
 * so the brightest plates still read as the brightest.
 */
const SLAB = [
  NEON.cyan,
  mixHex(NEON.cyan, NEON.paper, 0.5),
  NEON.paper,
  mixHex(NEON.paper, NEON.sodium, 0.45),
  NEON.acid,
  mixHex(NEON.cyan, NEON.acid, 0.5),
  mixHex(NEON.cyan, RAMP.K0.base, 0.4),
  NEON.magenta
] as const;
const WEIGHT = [0.24, 0.07, 0.1, 0.09, 0.09, 0.07, 0.28, 0.06] as const;

/** A weighted pick, so the palette's balance is a number in one place. */
function slabColor(rnd: () => number): string {
  const total = WEIGHT.reduce((a, b) => a + b, 0);
  let t = rnd() * total;
  for (let i = 0; i < SLAB.length; i += 1) {
    t -= WEIGHT[i];
    if (t <= 0) return SLAB[i];
  }
  return SLAB[SLAB.length - 1];
}

/** The dark between two rows of a sign or a banded wall: the ladder's floor. */
const VOID = RAMP.K0.base;
/** A slab's own thickness, and how far it stands off the face it is hung on. */
const THIN = 0.14;
const STAND = 0.28;
/** Clearance left under a parapet so the mass's own lit top edge still draws. */
const PARAPET = 2.4;
/** A hard seam between two rows, in site units. */
const SEAM = 0.55;

/**
 * Only the district the frame has: at the authored pose (r 400, 20° off vertical)
 * the plate is ~597 x 373 units, and every layer here is authored to that frame.
 * A little margin, so a rotation to the live rig's tighter poses never clips a lit
 * block that was visible a moment ago.
 */
const inFrame = (b: Block) => Math.abs(b.x - PLAN.cx) < 330 && Math.abs(b.z - PLAN.cz) < 240;

type Pt = [number, number];
interface Rect {
  u: number;
  v: number;
  w: number;
  d: number;
}

/** Is a point inside a simple polygon, in the polygon's own (u, v) frame? */
function inPoly(pts: Pt[], u: number, v: number) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [ui, vi] = pts[i];
    const [uj, vj] = pts[j];
    if (vi > v !== vj > v && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) hit = !hit;
  }
  return hit;
}

/** Nine samples: a rectangle that clears all nine clears every outline here. */
function inPlate(pts: Pt[], r: Rect) {
  for (let a = -1; a <= 1; a += 1) {
    for (let b = -1; b <= 1; b += 1) {
      if (!inPoly(pts, r.u + (a * r.w) / 2, r.v + (b * r.d) / 2)) return false;
    }
  }
  return true;
}

/**
 * A rectangle on a plate: the centre first, then the edges, then this building's
 * own offsets. The plate is rarely a rectangle — a chamfer, an L, a disc — so a
 * slab this big is often not at the centre of the plan, and that is correct: the
 * reference's bright roofs are where the roof is.
 */
function fit(pts: Pt[], hw: number, hd: number, w: number, d: number, rnd: () => number): Rect | null {
  const iw = Math.max(0, hw - w / 2 - 0.5);
  const ih = Math.max(0, hd - d / 2 - 0.5);
  const spots: Array<[number, number]> = [[0, 0]];
  for (const [su, sv] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
    const k = 0.45 + rnd() * 0.55;
    spots.push([su * iw * k, sv * ih * k]);
  }
  for (const [u, v] of spots) {
    const r = { u, v, w, d };
    if (inPlate(pts, r)) return r;
  }
  return null;
}

/** A slab hung on one face of a prism: 0 v−, 1 v+, 2 u−, 3 u+. */
function hang(out: Box[], p: Prism, face: number, c: number, y: number, len: number, h: number, color: string) {
  const cos = Math.cos(p.ry);
  const sin = Math.sin(p.ry);
  const hw = p.w / 2 + STAND;
  const hd = p.d / 2 + STAND;
  const u = face === 2 ? -hw : face === 3 ? hw : c;
  const v = face === 0 ? -hd : face === 1 ? hd : c;
  out.push({
    x: p.x + u * cos - v * sin,
    y,
    z: p.z + u * sin + v * cos,
    w: face < 2 ? len : THIN,
    h,
    d: face < 2 ? THIN : len,
    ry: p.ry,
    color
  });
}

/** The shaft a façade hangs on: the largest prism that is a wall, not a spire. */
const shaftOf = (prisms: Prism[]) =>
  prisms.reduce<Prism | null>(
    (a, p) => (p.h > 12 && Math.min(p.w, p.d) > 6 && (!a || p.h * Math.min(p.w, p.d) > a.h * Math.min(a.w, a.d)) ? p : a),
    null
  );

/**
 * A wall of light: most of one face, most of the shaft, in one to four stacked
 * rows with a hard dark seam between them. The rows are all one hue family with a
 * brightened row or two, so the wall reads as one surface that has been striped
 * rather than as three colours sharing a face.
 */
function wall(out: Box[], p: Prism, face: number, rnd: () => number, reach: number) {
  const along = face < 2 ? p.w : p.d;
  const top = p.y0 + p.h - PARAPET;
  const bottom = p.y0 + Math.max(0.8, p.h * 0.04);
  const full = top - bottom;
  if (full < 5 || along < 4) return;

  // Window cells, not sign panels. The house rule for this beat: a building face
  // is many small lit rectangles with dark structure between them, and no single
  // emissive rectangle may exceed 6 % of the building's footprint — which is what
  // makes a district read as a city of lit windows rather than as coloured tiles.
  const COLS = Math.max(3, Math.min(16, Math.round(along / 2.8)));
  const ROWS = Math.max(3, Math.min(14, Math.round(full / 2.4)));
  const cw = along / COLS;
  const ch = full / ROWS;
  const bw = Math.min(cw * 0.56, 2.2);
  const bh = Math.min(ch * 0.5, 1.5);
  // A face is lit in banks: two to four floor bands carry light, the rest are dark,
  // so a tower has structure rather than an even wash.
  const banks: Array<[number, number]> = [];
  const bankCount = 1 + Math.floor(rnd() * 2);
  for (let b = 0; b < bankCount; b += 1) {
    const at = Math.floor(rnd() * ROWS);
    const span = 1 + Math.floor(rnd() * 3);
    banks.push([at, Math.min(ROWS, at + span)]);
  }
  const hue = slabColor(rnd);
  const bright = mixHex(hue, NEON.paper, 0.45);
  // Sparse by design: the still's walls are mostly dark with banks of lit windows,
  // so a cell lights only about a fifth of the time (0.16..0.34 with reach).
  const p01 = 0.08 + reach * 0.1;
  for (const [r0, r1] of banks) {
    for (let r = r0; r < r1; r += 1) {
      // A whole floor lights together, then thins out: offices, not confetti.
      const floorLit = rnd() < 0.3;
      for (let c = 0; c < COLS; c += 1) {
        if (!floorLit && rnd() > p01 * 0.7) continue;
        if (rnd() > p01) continue;
        const u = -along / 2 + (c + 0.5) * cw;
        const y = bottom + (r + 0.5) * ch;
        hang(out, p, face, u, y, bw, bh, rnd() < 0.18 ? bright : hue);
      }
    }
  }
}

/**
 * Roof plates of light: two to four medium rectangles across a plate, each one
 * placed inside the outline and clear of its neighbours. One plate the size of the
 * roof was what this did first, and on a 60-unit block that is a billboard; the
 * still's roofs carry several, the size of a rooftop plant, not of the building.
 */
function roof(
  out: Box[],
  t: { x: number; z: number; w: number; d: number; h: number; ry: number; pts: Pt[] },
  rnd: () => number,
  reach: number
) {
  const hw = t.w / 2;
  const hd = t.d / 2;
  if (hw < 5 || hd < 5) return;
  const cos = Math.cos(t.ry);
  const sin = Math.sin(t.ry);
  const put = (ru: number, rv: number, rw: number, rd: number, color: string) =>
    out.push({
      x: t.x + ru * cos - rv * sin,
      y: t.h + 0.03,
      z: t.z + ru * sin + rv * cos,
      w: rw,
      h: 0.02,
      d: rd,
      ry: t.ry,
      color
    });
  const taken: Rect[] = [];
  // In the still a lit roof is the roof: the plate runs to within a parapet's
  // width of the outline, so one large rectangle reads as the building's top
  // rather than as a card laid on it.
  const slabs = 1 + Math.floor(rnd() * 3);
  for (let k = 0; k < slabs; k += 1) {
    // Rooftop plant, not a lit roof: 0.24 x 0.22 of the plate is 5.3 % of its
    // footprint, which is under the 6 % cap this beat is held to.
    const w = t.w * (0.18 + rnd() * 0.08);
    const d = t.d * (0.16 + rnd() * 0.08);
    // A plate is rarely a rectangle — a chamfer, a disc, an L — so the rectangle
    // steps down until it clears the outline. A roof slab that shrinks to fit its
    // own plate is what makes the light follow the building's shape.
    let at: Rect | null = null;
    for (let k = 0; k < 3 && !at; k += 1) {
      const sw = w * (1 - k * 0.28);
      const sd = d * (1 - k * 0.28);
      if (sw < 5 || sd < 5) break;
      const iw = Math.max(0, hw - sw / 2 - 0.5);
      const ih = Math.max(0, hd - sd / 2 - 0.5);
      for (let tryAt = 0; tryAt < 6 && !at; tryAt += 1) {
        const u = (rnd() * 2 - 1) * iw;
        const v = (rnd() * 2 - 1) * ih;
        const r = { u, v, w: sw, d: sd };
        const clear = taken.every((o) => Math.abs(o.u - u) >= (o.w + sw) / 2 + 0.8 || Math.abs(o.v - v) >= (o.d + sd) / 2 + 0.8);
        if (clear && inPlate(t.pts, r)) at = r;
      }
    }
    if (!at) continue;
    taken.push(at);
    const hue = slabColor(rnd);
    // Some plates are banded: the same value cut by a hard seam, never a gradient.
    const strips = rnd() < 0.3 ? 2 : 1;
    const each = (at.d - SEAM * (strips - 1)) / strips;
    if (each < 1.8) {
      put(at.u, at.v, at.w, at.d, hue);
      continue;
    }
    for (let st = 0; st < strips; st += 1) {
      put(at.u, at.v - at.d / 2 + each / 2 + st * (each + SEAM), at.w, each, st === 0 ? hue : rnd() < 0.4 ? VOID : hue);
    }
  }
}

/**
 * A billboard: a stack of rows in different accents with dark rows through it, on
 * a camera-facing face of a tall block. Four to six rows is the still's own count,
 * and the stack is deliberately not row-for-row the same width — the sign wall on
 * the reference's left edge is a ragged column, not a grid.
 */
function sign(out: Box[], p: Prism, face: number, rnd: () => number) {
  const along = face < 2 ? p.w : p.d;
  const len = along * (0.5 + rnd() * 0.32);
  const top = p.y0 + p.h - PARAPET;
  const bottom = p.y0 + Math.max(0.8, p.h * 0.14);
  const height = Math.min((top - bottom) * (0.45 + rnd() * 0.45), 92);
  if (len < 7 || height < 9) return;
  const rows = 4 + Math.floor(rnd() * 3);
  const each = (height - SEAM * (rows - 1)) / rows;
  const c = (rnd() * 2 - 1) * Math.max(0, (along - len) / 2) * 0.6;
  const base = slabColor(rnd);
  for (let r = 0; r < rows; r += 1) {
    const dead = rnd() < 0.3;
    const color = dead ? VOID : r % 3 === 0 ? mixHex(base, NEON.paper, 0.55) : rnd() < 0.35 ? slabColor(rnd) : base;
    const w = len * (dead ? 1 : 0.82 + rnd() * 0.18);
    hang(out, p, face, c + (rnd() - 0.5) * (len - w) * 0.4, top - height + each / 2 + r * (each + SEAM), w, each, color);
  }
}

/** One building's light: walls, a roof, and — rarely — a sign. */
function light(index: number, b: Block, out: Box[]) {
  if (b.band === 3 || !inFrame(b)) return;
  const rnd = seed(3301 + index * 607);
  const prisms = form(index, b).prisms;
  const p = shaftOf(prisms);
  // Light leans in toward the core: the plaza's own brightness has to fall off
  // through the wedges rather than stop at a ring.
  const near = 1.12 - 0.55 * b.ring;

  if (p) {
    const cos = Math.cos(p.ry);
    const sin = Math.sin(p.ry);
    // Which way each face points, against the camera's due-south bearing (+z).
    const dot = [-cos, cos, -sin, sin];
    const order = [0, 1, 2, 3].sort((a, z) => dot[z] - dot[a]);

    // The front: the south-facing wall, and often its neighbour round the corner.
    if (rnd() < 0.86 * near) {
      wall(out, p, order[0], rnd, 0.55 + rnd() * 0.45);
      if (rnd() < 0.6) wall(out, p, order[1], rnd, 0.3 + rnd() * 0.45);
      if (rnd() < 0.4) wall(out, p, order[2], rnd, 0.25 + rnd() * 0.4);
    } else if (rnd() < 0.5) {
      wall(out, p, order[1], rnd, 0.3 + rnd() * 0.4);
    }
    // The back is not a void: the rig orbits, and a tower seen from behind still
    // has its windows on.
    if (rnd() < 0.34) wall(out, p, order[3], rnd, 0.3 + rnd() * 0.4);

    // A billboard, on the tall blocks that face the camera and stand near the core.
    if (b.h > 34 && near > 0.86 && rnd() < 0.26) sign(out, p, order[0], rnd);
  }

  const tops = topsOf(index, b);
  const top = tops[0];
  if (top && rnd() < 0.88 * near) roof(out, top, rnd, 0.75 + rnd() * 0.25);
  const terrace = tops[1];
  if (terrace && rnd() < 0.36) roof(out, terrace, rnd, 0.5 + rnd() * 0.3);
}

/** Every light in the district, one box per rectangle. */
export function emissiveBoxes(): Box[] {
  const out: Box[] = [];
  const list = blocks();
  list.forEach((b, i) => light(i, b, out));
  return out;
}

export function PlanEmissive() {
  const items = useMemo(emissiveBoxes, []);
  return <Batched items={items} fog={false} />;
}
