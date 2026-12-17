/**
 * The roofs: what makes a mass read as its own building from directly above.
 *
 * From the street a building is a wall; from overhead it is a top, and in the
 * reference the tops are slabs of light. Three families carry it — thin bright
 * rectangles at the parapet, warm-white cell fields over plant and stair cores,
 * and rows of small red dots at a regular pitch — and under them is the plant
 * itself: a deck, vents, a stair head, a mast. Count, position and rhythm all come
 * off the building's own seed, so no two neighbours put the same furniture in the
 * same order.
 *
 * The frame's brightness is carried by the other two families: a lit panel field
 * on a share of roofs, and emissive slabs on a share of façades and roof edges.
 * A slab is one flat value from the accent ladder, never a gradient, and it is
 * the thing that reads as a surface rather than a speck at 2.4 px per unit. Most
 * of a roof is left at the mass's own value: in the reference a lit roof is the
 * exception, not the rule.
 *
 * A roof is not one rectangle. A setback leaves a terrace around the plate above
 * it, a crown leaves a deck under a spire or between four posts, and an outline
 * may be chamfered, notched or round. So the surfaces are read off the form — the
 * plate each prism offers, everything standing on it, and its own outline — and
 * every element is tested against that outline before it is drawn. Nothing here
 * can overhang its building. Nothing here touches the ground.
 */

import { useMemo } from "react";
import { Batched, type Box } from "../world/batch";
import { NEON, RAMP, mixHex } from "../world/manifest";
import { blocks, type Block } from "./plan";
import { form, type Prism } from "./plan-forms";
import { footprint } from "./plan-shapes";

const seed = (n: number) => {
  let s = (n * 2246822519) % 2147483647 || 5;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

/** Warm white, one step off paper so a grid never outranks a slab. */
const WARM = mixHex(NEON.paper, NEON.sodium, 0.34);
/** Cyan-white, the cold half of the parapet family. */
const COOL = mixHex(NEON.paper, NEON.cyan, 0.42);
/** The still's one hot-red note on a roof. */
const HOT = NEON.magenta;
/** A raised box is a mass face's own value: furniture is never light. */
const PLANT = { L3: RAMP.L3.base, L4: RAMP.L4.base } as const;

/**
 * The emissive palette: the ladder's accents and the steps between them, weighted
 * so cold and warm fields carry the frame and magenta stays a punctuation. One
 * slab is one value — the mix is chosen once, never across the rectangle.
 */
const SLAB = [
  NEON.cyan,
  mixHex(NEON.cyan, NEON.paper, 0.45),
  NEON.paper,
  mixHex(NEON.paper, NEON.sodium, 0.5),
  NEON.sodium,
  mixHex(NEON.cyan, NEON.paper, 0.2),
  NEON.acid,
  mixHex(NEON.magenta, NEON.cyan, 0.3),
  NEON.magenta
] as const;
const slabColor = (r: number) => SLAB[Math.min(SLAB.length - 1, Math.floor(r * r * SLAB.length))];

/** How far in from the outline light starts, and the deeper inset a grid keeps. */
const EDGE = 0.9;
const INSET = 1.2;
/** A cell field's pitch, in site units: the lens reads one unit as ~2.4 px. */
const PITCH = [4.4, 6.6] as const;

/** Planes above the plate: a deck, flat light, then cells on top of their deck. */
const DECK_Y = 0.04;
const FLAT_Y = 0.1;
const THIN = 0.05;

type Pt = [number, number];

interface Rect {
  u: number;
  v: number;
  w: number;
  d: number;
}

/** One roof surface: the plate a prism leaves at the top, and its own outline. */
export interface Top {
  x: number;
  z: number;
  w: number;
  d: number;
  /** Top face of the plate: the plane every element sits a few centimetres above. */
  h: number;
  ry: number;
  /** The plate's outline in the building's own frame. */
  pts: Pt[];
  /** Footprints of everything standing on the plate, in the plate's frame. */
  above: Rect[];
}

const area = (p: Prism) => p.w * p.d;

/** A prism's outline, and everything standing on it, in that prism's own frame. */
function surfaceOf(index: number, p: Prism, prisms: Prism[], poly?: Array<[number, number]>): Top {
  const h = p.y0 + p.h;
  const cos = Math.cos(p.ry);
  const sin = Math.sin(p.ry);
  const above = prisms
    .filter((q) => q !== p && q.y0 >= h - 0.02)
    .map((q) => {
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      return { u: dx * cos + dz * sin, v: -dx * sin + dz * cos, w: q.w, d: q.d };
    });
  return {
    x: p.x,
    z: p.z,
    w: p.w,
    d: p.d,
    h,
    ry: p.ry,
    pts: footprint(index, { w: p.w, d: p.d, ry: p.ry, x: p.x, z: p.z, poly }).pts,
    above
  };
}

/**
 * The surfaces a building offers a roof, highest first.
 *
 * The highest prism is not always a roof — a spire, the posts of a frame, a mast
 * cluster stand above one — so a plate has to be a real floor to be asked. Below
 * the top plate every prism whose own top is left partly open by the one above it
 * is a terrace, which is the ring of roof a plan camera sees around a setback.
 */
export function topsOf(index: number, b: Block): Top[] {
  const f = form(index, b);
  const widest = Math.max(...f.prisms.map(area));
  const stack = f.prisms
    .map((p) => ({ p, h: p.y0 + p.h }))
    .sort((a, z) => z.h - a.h);
  const out: Top[] = [];
  for (const { p, h } of stack) {
    if (out.length >= 3) break;
    const a = area(p);
    if (a < Math.max(widest * 0.3, 24)) continue;
    const covers = f.prisms
      .filter((q) => q !== p && q.y0 >= h - 0.02)
      .reduce((s, q) => s + area(q), 0);
    if (out.length > 0 && covers > a * 0.82) continue;
    // A conformed block's plate is its drawn lot cut back to this prism's width,
    // the same scaling `PlanBlocks` extrudes — so the roof machinery stands on
    // the footprint the mass was actually built on.
    const sx = b.w ? p.w / b.w : 1;
    const sz = b.d ? p.d / b.d : 1;
    out.push(
      surfaceOf(
        index,
        p,
        f.prisms,
        b.poly ? b.poly.map(([x, z]) => [x * sx, z * sz] as [number, number]) : undefined
      )
    );
  }
  return out;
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
 * One surface's roofs. `tier` 0 is the building's top plate, which carries the
 * whole vocabulary; a terrace carries the field and the edge light.
 *
 * `index` seeds it. Nothing reads a global lattice, so an arrangement is this
 * building's own; only the register — inset, pitch, lift — is shared.
 */
function dress(t: Top, band: number, index: number, tier: number, out: Box[]) {
  const hw = t.w / 2;
  const hd = t.d / 2;
  if (hw < 5 || hd < 5) return;
  const rnd = seed(9109 + index * 733 + tier * 17);
  const cos = Math.cos(t.ry);
  const sin = Math.sin(t.ry);

  const put = (u: number, v: number, w: number, d: number, y: number, h: number, color: string) =>
    out.push({ x: t.x + u * cos - v * sin, y: t.h + y + h / 2, z: t.z + u * sin + v * cos, w, h, d, ry: t.ry, color });
  const flat = (u: number, v: number, w: number, d: number, y: number, color: string) =>
    put(u, v, w, d, y - THIN / 2, THIN, color);

  const taken: Rect[] = [...t.above];
  const clear = (r: Rect) =>
    inPlate(t.pts, r) &&
    taken.every(
      (o) => Math.abs(o.u - r.u) >= (o.w + r.w) / 2 + 0.45 || Math.abs(o.v - r.v) >= (o.d + r.d) / 2 + 0.45
    );
  /**
   * A footprint on this roof, clear of the outline and of everything placed.
   *
   * The plate is not a rectangle — a chamfer takes a corner, an L takes a quarter,
   * a U takes the middle out of one side — so a big field rarely sits at the
   * centre. Nine positions are tried first (centre, each edge, each corner, each
   * pulled in by this building's own jitter), then a handful of random ones.
   */
  const find = (w: number, d: number, inset: number, tries = 10): Rect | null => {
    const iw = Math.max(0, hw - inset - w / 2);
    const ih = Math.max(0, hd - inset - d / 2);
    const spots: Array<[number, number]> = [];
    for (const [su, sv] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const k = 0.5 + rnd() * 0.5;
      spots.push([su * iw * k, sv * ih * k]);
    }
    for (let k = 0; k < tries; k += 1) spots.push([(rnd() * 2 - 1) * iw, (rnd() * 2 - 1) * ih]);
    for (const [u, v] of spots) {
      const r = { u, v, w, d };
      if (clear(r)) {
        taken.push(r);
        return r;
      }
    }
    return null;
  };

  /** A rectangle on one edge of the plate: 0 v−, 1 v+, 2 u−, 3 u+; `c` runs along it. */
  const halfRun = (edge: number) => (edge < 2 ? hw - EDGE - 1.2 : hd - EDGE - 1.2);
  const edgeRect = (edge: number, c: number, len: number, deep: number): Rect => {
    const off = EDGE + deep / 2;
    if (edge === 0) return { u: c, v: -hd + off, w: len, d: deep };
    if (edge === 1) return { u: c, v: hd - off, w: len, d: deep };
    if (edge === 2) return { u: -hw + off, v: c, w: deep, d: len };
    return { u: hw - off, v: c, w: deep, d: len };
  };
  /** The longest piece of a run that clears the outline and the furniture. */
  const fitRun = (edge: number, c: number, len: number, deep: number) => {
    for (let k = 0; k < 7; k += 1) {
      if (clear(edgeRect(edge, c, len, deep))) return len;
      len *= 0.8;
    }
    return 0;
  };
  /** A run broken into two or three segments at a regular gap: a chain, not a bar. */
  const chain = (edge: number, c: number, run: number, deep: number, color: string) => {
    const k = run > 9 ? 3 : run > 5.5 ? 2 : 1;
    const gap = 0.9 + rnd() * 1.1;
    const each = (run - gap * (k - 1)) / k;
    for (let s = 0; s < k; s += 1) {
      const at = c - run / 2 + each / 2 + s * (each + gap);
      const len = fitRun(edge, at, each, deep);
      if (len > 1) {
        const r = edgeRect(edge, at, len, deep);
        flat(r.u, r.v, r.w, r.d, FLAT_Y, color);
      }
    }
  };

  /** The dark field past the network is sparser: it is the frame's edge, not its subject. */
  const lots = band !== 3;

  // ── The lit field ───────────────────────────────────────────────────────────
  // A cell field over plant, two or three cells a side at a regular pitch with a
  // thin seam between them, so the whole field reads as one slab at this lens.
  const plant = (cols: number, rows: number, tone: string) => {
    let maxP = Math.min((2 * (hw - INSET - 0.8)) / cols, (2 * (hd - INSET - 0.8)) / rows);
    while (maxP < PITCH[0] - 1.2 && cols + rows > 4) {
      if (cols > 2 && cols >= rows) cols -= 1;
      else rows -= 1;
      maxP = Math.min((2 * (hw - INSET - 0.8)) / cols, (2 * (hd - INSET - 0.8)) / rows);
    }
    if (maxP < PITCH[0] - 1.2) return;
    const pitch = Math.min(maxP, PITCH[0] + rnd() * (PITCH[1] - PITCH[0]));
    const gw = cols * pitch;
    const gd = rows * pitch;
    const at = find(gw, gd, INSET - 0.8, 10);
    if (!at) return;
    const deck = rnd() < 0.55;
    const lift = deck ? DECK_Y + 1.2 : FLAT_Y;
    if (deck) put(at.u, at.v, gw, gd, DECK_Y, 1.2, PLANT[rnd() < 0.5 ? "L3" : "L4"]);
    const seam = 0.34 + rnd() * 0.2;
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < rows; r += 1) {
        if (rnd() < 0.1) continue;
        flat(at.u - gw / 2 + pitch * (c + 0.5), at.v - gd / 2 + pitch * (r + 0.5), pitch - seam, pitch - seam, lift, tone);
      }
    }
  };

  // ── The slab ────────────────────────────────────────────────────────────────
  // One flat rectangle of emission, wide enough to read as a surface: the
  // reference's big roof panels. Sometimes it is banded into two or three strips,
  // which is the same value interrupted, not a second colour.
  const panel = () => {
    const pw = t.w * (0.42 + rnd() * 0.38);
    const pd = t.d * (0.3 + rnd() * 0.34);
    const at = find(pw, pd, INSET - 0.4, 8);
    if (!at) return;
    const color = slabColor(rnd());
    const bands = rnd() < 0.34 ? 2 : 1;
    const seam = 0.7;
    const each = (pd - seam * (bands - 1)) / bands;
    for (let b = 0; b < bands; b += 1) {
      flat(at.u, at.v - pd / 2 + each / 2 + b * (each + seam), pw, each, FLAT_Y, color);
    }
  };

  if (rnd() < (lots ? 0.5 : 0.24)) panel();
  if (rnd() < (lots ? 0.46 : 0.2)) plant(2 + (rnd() < 0.5 ? 1 : 0), 2 + (rnd() < 0.5 ? 1 : 0), rnd() < 0.5 ? WARM : COOL);

  if (tier === 0) {
    // A stair head: a small raised box with a lit landing on its top.
    if (rnd() < 0.36) {
      const s = 2.3 + rnd() * 1.5;
      const r = find(s, s, INSET + 0.4, 8);
      if (r) {
        const h = 1.3 + rnd() * 1.1;
        put(r.u, r.v, s, s, DECK_Y, h, PLANT[rnd() < 0.5 ? "L3" : "L4"]);
        flat(r.u + (rnd() - 0.5) * 0.6, r.v + (rnd() - 0.5) * 0.6, s * 0.55, s * 0.5, DECK_Y + h + 0.08, WARM);
      }
    }

    // Vents: a scatter of small boxes, one of them capped with a lamp. The count
    // is the building's; nothing rounds to a lattice.
    if (rnd() < 0.6) {
      const n = 2 + Math.floor(rnd() * 4);
      const lit = Math.floor(rnd() * n);
      for (let k = 0; k < n; k += 1) {
        const s = 0.9 + rnd() * 0.9;
        const r = find(s, s, INSET, 6);
        if (!r) break;
        const h = 0.45 + rnd() * 0.8;
        put(r.u, r.v, s, s, DECK_Y, h, PLANT[rnd() < 0.6 ? "L3" : "L4"]);
        if (k === lit) flat(r.u, r.v, s * 0.6, s * 0.6, DECK_Y + h + 0.07, rnd() < 0.5 ? COOL : WARM);
      }
    }

    // A mast: a thin post with a red beacon on top. From a plan it is a dot on a
    // stem, and on a tall roof it is the thing the eye finds first.
    if (rnd() < (lots ? 0.16 : 0.08)) {
      const m = find(1.6, 1.6, INSET, 6);
      if (m) {
        const tall = 6 + rnd() * 8;
        put(m.u, m.v, 0.34, 0.34, DECK_Y, tall, PLANT.L3);
        flat(m.u, m.v, 0.62, 0.62, DECK_Y + tall + 0.1, HOT);
      }
    }
  }

  // ── Light at the parapet ────────────────────────────────────────────────────
  // A third to two thirds of an edge, 1.1–1.7 deep: a lit parapet, never the edge
  // itself, and cut short wherever the outline turns away from it.
  const edgeA = Math.floor(rnd() * 4);
  if (rnd() < (tier === 0 ? (lots ? 0.8 : 0.55) : 0.62)) {
    const deep = 1.2 + rnd() * 0.6;
    const span = halfRun(edgeA);
    const run = span * 2 * (0.42 + rnd() * 0.38);
    if (run > 3) {
      chain(edgeA, (rnd() * 2 - 1) * Math.max(0, span - run / 2), run, deep, rnd() < 0.55 ? COOL : WARM);
      // Sometimes the light turns the corner: the still's L of parapet, and what
      // stops a roof reading as one stripe.
      if (rnd() < 0.4) {
        const e2 = (edgeA + (rnd() < 0.5 ? 1 : 3)) % 4;
        const s2 = halfRun(e2);
        const r2 = s2 * 2 * (0.2 + rnd() * 0.18);
        if (r2 > 3) chain(e2, (rnd() * 2 - 1) * Math.max(0, s2 - r2 / 2), r2, deep * 0.9, rnd() < 0.5 ? COOL : WARM);
      }
    }
  }

  // ── The red row ─────────────────────────────────────────────────────────────
  // Small dots at a regular pitch along one edge, on a side the parapet did not
  // take. Count and pitch are the building's own, so two neighbours never agree.
  if (rnd() < (tier === 0 ? (lots ? 0.4 : 0.3) : 0.26)) {
    const edge = (edgeA + 1 + Math.floor(rnd() * 3)) % 4;
    const span = halfRun(edge);
    const pitch = 2.4 + rnd() * 1.3;
    const dot = 0.55 + rnd() * 0.3;
    const n = Math.max(3, Math.min(9, Math.floor((span * 2 - 1) / pitch)));
    if (span > pitch) {
      const run = n * pitch;
      const off = (rnd() * 2 - 1) * Math.max(0, span - run / 2);
      const inset = EDGE + 0.9;
      for (let k = 0; k < n; k += 1) {
        const c = off - run / 2 + pitch * (k + 0.5);
        const r =
          edge === 0
            ? { u: c, v: -hd + inset, w: dot, d: dot }
            : edge === 1
              ? { u: c, v: hd - inset, w: dot, d: dot }
              : edge === 2
                ? { u: -hw + inset, v: c, w: dot, d: dot }
                : { u: hw - inset, v: c, w: dot, d: dot };
        if (clear(r)) flat(r.u, r.v, r.w, r.d, FLAT_Y, HOT);
      }
    }
  }
}

/**
 * The façades: the emissive slabs that carry the reference's brightness.
 *
 * A slab is a thin rectangle standing a hand's width off one face of the
 * building's own shaft — a billboard, a lit sign band, a screen. It is placed
 * inside the face's width and height so it never reaches past the mass, and it
 * never goes near the ground. Some shafts also get a neon tube up a corner, the
 * vertical line the reference draws on its towers.
 */
function skin(index: number, prisms: Prism[], band: number, out: Box[]) {
  const rnd = seed(1543 + index * 977);
  if (band === 3 || rnd() > 0.46) return;
  const shaft = prisms.reduce((a, p) => (p.h > a.h && Math.min(p.w, p.d) > 7 ? p : a), prisms[0]);
  if (!shaft || shaft.h < 16) return;
  const cos = Math.cos(shaft.ry);
  const sin = Math.sin(shaft.ry);
  const face = Math.floor(rnd() * 4);
  const along = face < 2 ? shaft.w : shaft.d;
  const across = face < 2 ? shaft.d : shaft.w;
  const at = (u: number, v: number) => ({ x: shaft.x + u * cos - v * sin, z: shaft.z + u * sin + v * cos });
  const bands = rnd() < 0.42 ? 2 + Math.floor(rnd() * 2) : 1;
  const color = slabColor(rnd());
  const reach = 0.22;
  for (let b = 0; b < bands; b += 1) {
    const fw = along * (0.4 + rnd() * 0.5) * (bands > 1 ? 0.92 : 1);
    const fh = Math.min(shaft.h * 0.42, (shaft.h / bands) * (0.36 + rnd() * 0.4));
    const cu = (rnd() * 2 - 1) * Math.max(0, (along - fw) / 2) * 0.8;
    const cy = Math.min(shaft.y0 + shaft.h - 1.2 - fh / 2, shaft.y0 + shaft.h * (0.08 + rnd() * 0.7) + fh / 2);
    const d = across / 2 + reach;
    const p =
      face === 0 ? at(cu, -d) : face === 1 ? at(cu, d) : face === 2 ? at(-d, cu) : at(d, cu);
    out.push({
      x: p.x,
      y: cy,
      z: p.z,
      w: face < 2 ? fw : 0.12,
      h: fh,
      d: face < 2 ? 0.12 : fw,
      ry: shaft.ry,
      color: b === 0 ? color : slabColor(rnd())
    });
  }

  // A tube up a corner: one pixel wide at this lens, and the thing that makes a
  // dark shaft legible where no slab reaches.
  if (rnd() < 0.34) {
    const corner = Math.floor(rnd() * 4);
    const p = at((corner & 1 ? 1 : -1) * (shaft.w / 2 - 0.8), (corner & 2 ? 1 : -1) * (shaft.d / 2 - 0.8));
    const top = shaft.y0 + shaft.h - 1.5;
    const bottom = shaft.y0 + Math.max(2, shaft.h * 0.12);
    out.push({
      x: p.x,
      y: (top + bottom) / 2,
      z: p.z,
      w: 0.34,
      h: Math.max(1, top - bottom),
      d: 0.34,
      ry: shaft.ry,
      color: rnd() < 0.5 ? NEON.cyan : NEON.magenta
    });
  }
}

/** The whole district's roof detail, one box per element. */
export function roofBoxes(): Box[] {
  const out: Box[] = [];
  const list = blocks();
  list.forEach((b, i) => {
    if (b.band !== 3) skin(i, form(i, b).prisms, b.band, out);
    topsOf(i, b).forEach((t, tier) => dress(t, b.band, i, tier, out));
  });
  return out;
}

export function PlanRoofs() {
  const items = useMemo(roofBoxes, []);
  return <Batched items={items} fog={false} />;
}
