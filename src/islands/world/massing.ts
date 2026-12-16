import { BLOCK_MAX_H } from "./manifest";
import type { Volume } from "./Blocks";

/**
 * The building grammar: scale hierarchy, massing, articulation, crowns.
 *
 * The fault this replaces was one family of plain prisms in one height band: at
 * 380 m and orbit that reads as a field of boxes, texture rather than
 * architecture. Night City's drama is three tiers with a real height ratio
 * between them, two to five volumes per building with setbacks at real floor
 * counts, ledges and piers the ink pass can read, and a crown on every roof so
 * no two neighbours share a silhouette.
 *
 * `makeCity(false)` is the macro blockout â€" tiers, massing and sightlines with
 * no detail at all â€" and `makeCity(true)` bakes the detail on top of it. The
 * blockout is rendered before the detail exists, so a silhouette problem is
 * caught before it hides under cornices.
 *
 * Everything is baked into one merged geometry per building (see
 * `mergePieces`): one draw call per block in frame instead of one per volume.
 */

export type Tone = "L3" | "L4";

/** One baked volume or detail, in building-local units (y up from the ground). */
export interface Piece {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** Yaw about y, radians. */
  ry?: number;
  /** Pitch about x, radians â€" awnings, dishes, braces. */
  rx?: number;
  /** A gable: ridge along local x, base at y - h/2, apex at y + h/2. */
  wedge?: boolean;
  /** A cantilever - a crane jib has nothing under it on purpose. */
  hang?: boolean;
}

export type Tier = "wall" | "filler" | "mid" | "tower" | "hero";

export interface Building {
  x: number;
  z: number;
  tone: Tone;
  tier: Tier;
  /** Massing, articulation and crown, ready to merge. */
  pieces: Piece[];
  /** Emissive marker lights (aerials, crane tips): one instanced draw call. */
  lights: Piece[];
  /** Emissive shopfront band and its glow: one instanced draw call. */
  shop: Piece[];
  /** Roof carriers, so rooftop clutter agrees with the mass it sits on. */
  volumes: Volume[];
  /** Height above the ground, world units. */
  h: number;
}

export const HERO_MAX_H = 120;

const COLS = 11;
const ROWS = 30;
const SPACING = 56;
const NEAR_ROWS = 9;

const seed = (n: number) => {
  let s = n % 2147483647 || 7;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

const mix = (rnd: () => number, a: number, b: number) => a + rnd() * (b - a);

interface Ctx {
  pieces: Piece[];
  lights: Piece[];
  shop: Piece[];
  volumes: Volume[];
  tone: Tone;
  detail: boolean;
}

const box = (ctx: Ctx, x: number, y: number, z: number, w: number, h: number, d: number, extra?: Partial<Piece>) =>
  ctx.pieces.push({ x, y, z, w, h, d, ...extra });

/** A volume of the massing: baked into the geometry and logged for the roof. */
const volume = (
  ctx: Ctx,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  d: number,
  top: boolean,
  ry?: number
) => {
  ctx.pieces.push({ x, y: y0 + h / 2, z, w, h, d, ry });
  ctx.volumes.push({ x, y: y0 + h / 2, z, w, d, h, tone: ctx.tone, top });
  return y0 + h;
};

/** The cornice at the top of a volume: proud, one hard step. */
const cornice = (ctx: Ctx, x: number, y: number, z: number, w: number, d: number, row = 0.55) => {
  if (!ctx.detail) return;
  box(ctx, x, y + 0.28, z, w + row * 2, 0.56, d + row * 2);
};

/** Expressed floor ledges: the relief the ink pass reads at 47 m. */
const ledges = (ctx: Ctx, x: number, y0: number, z: number, w: number, d: number, y1: number) => {
  if (!ctx.detail) return;
  const every = Math.max(2.6, Math.round((y1 - y0) / 3.8) * 3.8);
  for (let y = y0 + every; y < y1 - 1.2; y += every) {
    box(ctx, x, y, z, w + 0.5, 0.22, d + 0.5);
  }
};

/** Vertical piers on a face: proud of the bays, so the corner reads at 47 m. */
const piers = (ctx: Ctx, x: number, y0: number, z: number, w: number, d: number, y1: number, count: number) => {
  if (!ctx.detail) return;
  const step = d / (count + 1);
  for (let i = 1; i <= count; i += 1) {
    for (const side of [-1, 1]) {
      box(ctx, x + side * (w / 2), (y0 + y1) / 2, z - d / 2 + step * i, 0.36, y1 - y0, 0.5);
    }
  }
};

/** The exposed core: a lit spine standing proud of one flank. */
const core = (ctx: Ctx, x: number, y0: number, z: number, w: number, d: number, y1: number) => {
  if (!ctx.detail) return;
  box(ctx, x + w / 2 + 0.9, (y0 + y1) / 2, z - d / 2 + 1.6, 1.8, y1 - y0, 2.6);
  for (let y = y0 + 1.6; y < y1; y += 2.4) {
    ctx.shop.push({ x: x + w / 2 + 0.9, y, z: z - d / 2 + 0.24, w: 1.2, h: 0.5, d: 0.12 });
  }
};

/** A parapet around the roof: a raised lip is what stops a roof reading flat. */
const parapet = (ctx: Ctx, x: number, y: number, z: number, w: number, d: number) => {
  if (!ctx.detail) return;
  const t = 0.45;
  const h = 0.9;
  box(ctx, x, y + h / 2, z - d / 2 + t / 2, w, h, t);
  box(ctx, x, y + h / 2, z + d / 2 - t / 2, w, h, t);
  box(ctx, x - w / 2 + t / 2, y + h / 2, z, t, h, d - 2 * t);
  box(ctx, x + w / 2 - t / 2, y + h / 2, z, t, h, d - 2 * t);
};

/**
 * Roof plant: a stair bulkhead, a duct run, a tank. Every roof in a city this
 * dense carries something, and on a 40-unit roof seen from 380 m that
 * something is most of what the eye has to read.
 */
const roofKit = (ctx: Ctx, rnd: () => number, x: number, y: number, z: number, w: number, d: number) => {
  if (!ctx.detail) return;
  const inset = (span: number) => mix(rnd, -span * 0.28, span * 0.28);
  const bw = mix(rnd, 4.5, 9);
  const bd = mix(rnd, 3.5, 7);
  box(ctx, x + inset(w), y + 1.6, z + inset(d), bw, 3.2, bd);
  if (rnd() < 0.7) {
    const dw = Math.min(w * 0.5, mix(rnd, 2.5, 5));
    box(ctx, x + inset(w), y + 1.1, z + inset(d), dw, 2.2, dw);
  }
  if (rnd() < 0.35) {
    const tx = x + inset(w);
    const tz = z + inset(d);
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]) {
      box(ctx, tx + dx * 1.2, y + 1.1, tz + dz * 1.2, 0.35, 2.2, 0.35);
    }
    box(ctx, tx, y + 3.2, tz, 3.4, 2.4, 3.4);
  }
};

type Crown = "mast" | "dishes" | "tank" | "crane" | "slope" | "billboard" | "helipad";

const CROWNS: Crown[] = ["mast", "dishes", "tank", "crane", "slope", "billboard", "helipad"];

const crown = (ctx: Ctx, kind: Crown, x: number, y: number, z: number, w: number, d: number, rnd: () => number) => {
  if (!ctx.detail) return;
  const px = x + mix(rnd, -w * 0.22, w * 0.22);
  const pz = z + mix(rnd, -d * 0.22, d * 0.22);
  switch (kind) {
    case "mast": {
      const h = mix(rnd, 7, 16);
      box(ctx, px, y + h / 2, pz, 0.6, h, 0.6);
      box(ctx, px, y + h - 0.6, pz, 1.8, 0.16, 0.16);
      ctx.lights.push({ x: px, y: y + h + 0.4, z: pz, w: 0.9, h: 0.9, d: 0.9 });
      break;
    }
    case "dishes": {
      box(ctx, px, y + 2.5, pz, 0.5, 5.0, 0.5);
      for (let i = 0; i < 3; i += 1) {
        const s = mix(rnd, 1.6, 2.4);
        const dx = (i - 1) * 0.85;
        ctx.pieces.push({
          x: px + dx,
          y: y + 2.2 + i * 0.9,
          z: pz + mix(rnd, -0.25, 0.25),
          w: s,
          h: 0.24,
          d: s,
          rx: mix(rnd, -0.7, -0.45),
          ry: mix(rnd, -0.35, 0.35)
        });
      }
      break;
    }
    case "tank": {
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1]
      ]) {
        box(ctx, px + dx * 1.1, y + 1.2, pz + dz * 1.1, 0.3, 2.4, 0.3);
      }
      box(ctx, px, y + 3.5, pz, 3.2, 2.2, 3.2);
      box(ctx, px, y + 4.7, pz, 3.6, 0.3, 3.6);
      break;
    }
    case "crane": {
      const h = mix(rnd, 12, 22);
      const dir = rnd() < 0.5 ? 1 : -1;
      box(ctx, px, y + h / 2, pz, 1.0, h, 1.0);
      box(ctx, px + dir * 5.5, y + h - 0.5, pz, 11, 0.7, 0.7, { hang: true });
      box(ctx, px - dir * 3.2, y + h - 0.5, pz, 4.4, 0.6, 0.6, { hang: true });
      box(ctx, px, y + h * 0.55, pz, 1.6, 0.5, 1.6);
      ctx.lights.push({ x: px + dir * 11, y: y + h - 0.5, z: pz, w: 0.8, h: 0.8, d: 0.8 });
      break;
    }
    case "slope": {
      const s = Math.min(w, d) * 0.78;
      ctx.pieces.push({ x: px, y: y + s * 0.09, z: pz, w: s, h: s * 0.18, d: s, wedge: true });
      break;
    }
    case "billboard": {
      box(ctx, px - 2.6, y + 2.6, pz, 0.4, 5.2, 0.4);
      box(ctx, px + 2.6, y + 2.6, pz, 0.4, 5.2, 0.4);
      box(ctx, px, y + 4.4, pz, 8.4, 4.4, 0.36);
      break;
    }
    case "helipad": {
      box(ctx, px, y + 0.2, pz, 7.2, 0.4, 7.2);
      box(ctx, px, y + 0.6, pz, 2.4, 0.2, 0.5);
      ctx.lights.push({ x: px - 3.4, y: y + 0.5, z: pz - 3.4, w: 0.5, h: 0.5, d: 0.5 });
      ctx.lights.push({ x: px + 3.4, y: y + 0.5, z: pz + 3.4, w: 0.5, h: 0.5, d: 0.5 });
      break;
    }
    default:
      break;
  }
};

/** A setback stack: `parts` volumes, each inset from the one below. */
const stack = (
  ctx: Ctx,
  rnd: () => number,
  bx: number,
  bz: number,
  total: number,
  parts: number,
  foot: [number, number]
) => {
  const weights: number[] = [];
  for (let p = 0; p < parts; p += 1) weights.push(0.55 + rnd());
  const sum = weights.reduce((a, b) => a + b, 0);
  let y = 0;
  let w = foot[0];
  let d = foot[1];
  for (let p = 0; p < parts; p += 1) {
    const h = Math.max(3.5, (total * weights[p]) / sum);
    const x = bx + mix(rnd, -1.2, 1.2);
    const z = bz + mix(rnd, -1.2, 1.2);
    const y0 = y;
    y = volume(ctx, x, y, z, w, h, d, p === parts - 1);
    ledges(ctx, x, y0, z, w, d, y);
    if (p < parts - 1) {
      w = Math.max(5, w * mix(rnd, 0.54, 0.78));
      d = Math.max(5, d * mix(rnd, 0.58, 0.82));
      cornice(ctx, x, y, z, w, d, 0.45);
    }
  }
  return y;
};

/** The street wall: continuous frontage, lit ground floor, awnings, blades. */
const streetWall = (ctx: Ctx, rnd: () => number, bx: number, bz: number, facing: 1 | -1) => {
  // The frontage is 34-42 wide so the inner face stands 7-11 units off the
  // descent's line: the 47 m station looks down a canyon, not into a wall.
  const w = mix(rnd, 34, 42);
  const d = mix(rnd, 34, 46);
  const base = mix(rnd, 15, 22);
  const upper = mix(rnd, 6, 14);
  let y = volume(ctx, bx, 0, bz, w, base, d, false);
  const faceX = bx + facing * (w / 2);
  const segments = Math.max(4, Math.round(d / 6));
  const step = d / segments;
  for (let i = 0; i < segments; i += 1) {
    const z = bz - d / 2 + step * (i + 0.5);
    // The lit band: a shopfront 4-6 m wide, two thin strips rather than one
    // glowing rectangle - the register's neon is a line, not a wash.
    ctx.shop.push({ x: faceX + facing * 0.1, y: 1.05, z, w: 0.12, h: 0.5, d: step * 0.8 });
    ctx.shop.push({ x: faceX + facing * 0.1, y: 1.85, z, w: 0.12, h: 0.14, d: step * 0.9 });
    box(ctx, faceX + facing * 0.55, 2.35, z, 1.5, 0.16, step * 0.92);
    if (ctx.detail && rnd() < 0.5) {
      box(ctx, faceX + facing * 0.15, 4.4, z, 0.5, 5.6, 1.5);
    }
  }
  piers(ctx, bx, 0, bz, w, d, base, 4);
  cornice(ctx, bx, y, bz, w, d);
  const w2 = w - mix(rnd, 4, 8);
  const d2 = d - mix(rnd, 3, 7);
  y = volume(ctx, bx, y, bz, w2, upper, d2, true);
  cornice(ctx, bx, y, bz, w2, d2);
  return y;
};

interface Hero {
  x: number;
  z: number;
  h: number;
  tone: Tone;
  kind: "split" | "stepped" | "core" | "rotated" | "slope" | "braced";
}

/** Five heroes, placed to break the horizon rather than to fill a grid slot. */
const HEROES: Hero[] = [
  // Five landmarks at the grammar's heights - 240, 300, 380, 420 and 600 m,
  // converted through the same yardstick the descent uses. The tallest rises
  // out of the 380 m frame; at orbit every crown is inside the frame.
  { x: 84, z: -194, h: 75, tone: "L3", kind: "split" },
  { x: -140, z: -306, h: 94, tone: "L4", kind: "stepped" },
  { x: -96, z: -520, h: 119, tone: "L3", kind: "core" },
  { x: -84, z: -760, h: 132, tone: "L4", kind: "rotated" },
  { x: 178, z: -980, h: 188, tone: "L3", kind: "slope" }
];

const heroCell = (cx: number, cz: number) => {
  const bx = (cx - 4.5) * SPACING;
  const bz = 30 - cz * SPACING;
  for (const h of HEROES) if (Math.abs(h.x - bx) < SPACING * 0.5 && Math.abs(h.z - bz) < SPACING * 0.5) return h;
  return undefined;
};

const buildHero = (ctx: Ctx, rnd: () => number, hero: Hero) => {
  const { x: bx, z: bz, h } = hero;
  const w = 42;
  const d = 38;
  switch (hero.kind) {
    case "split": {
      const y0 = volume(ctx, bx, 0, bz, w + 4, 13, d + 2, false);
      volume(ctx, bx - 11, y0, bz, 16, h - 13, 19, false);
      volume(ctx, bx + 11, y0, bz, 16, h - 26, 19, true);
      box(ctx, bx, y0 + (h - 26) * 0.58, bz, 22, 2.4, 4.4);
      cornice(ctx, bx - 11, y0 + h - 13, bz, 16, 19, 0.7);
      piers(ctx, bx - 11, y0, bz - 9.5, 16, 19, h - 13, 3);
      crown(ctx, "dishes", bx - 11, h, bz, 16, 19, rnd);
      break;
    }
    case "stepped": {
      let y = 0;
      let w2 = w + 8;
      let d2 = d + 6;
      const shares = [0.18, 0.2, 0.24, 0.38];
      for (let i = 0; i < shares.length; i += 1) {
        y = volume(ctx, bx, y, bz, w2, h * shares[i], d2, i === shares.length - 1);
        ledges(ctx, bx, y - h * shares[i], bz, w2, d2, y);
        if (i < shares.length - 1) {
          cornice(ctx, bx, y, bz, w2, d2, 0.65);
          w2 *= 0.74;
          d2 *= 0.76;
        }
      }
      crown(ctx, "mast", bx, h, bz, w2, d2, rnd);
      break;
    }
    case "core": {
      let y = volume(ctx, bx, 0, bz, w, 12, d, false);
      y = volume(ctx, bx, y, bz, w - 8, h - 12, d - 8, true);
      core(ctx, bx, 12, bz, w - 8, d - 8, h - 2);
      box(ctx, bx, h - 5, bz, w + 4, 2.2, d + 4);
      crown(ctx, "crane", bx, h, bz, w, d, rnd);
      break;
    }
    case "rotated": {
      const y0 = volume(ctx, bx, 0, bz, w + 8, 10, d + 4, false);
      const midH = (h - 10) * 0.62;
      const topH = (h - 10) * 0.38;
      const my = y0 + midH / 2;
      const ty = y0 + midH + topH / 2;
      ctx.pieces.push({ x: bx, y: my, z: bz, w: 33, h: midH, d: 29, ry: 0.2 });
      ctx.volumes.push({ x: bx, y: my, z: bz, w: 33, d: 29, h: midH, tone: ctx.tone, top: false });
      ctx.pieces.push({ x: bx, y: ty, z: bz, w: 23, h: topH, d: 21, ry: -0.16 });
      ctx.volumes.push({ x: bx, y: ty, z: bz, w: 23, d: 21, h: topH, tone: ctx.tone, top: true });
      crown(ctx, "helipad", bx, h, bz, 23, 21, rnd);
      break;
    }
    case "braced": {
      const y = volume(ctx, bx, 0, bz, w - 4, 12, d - 4, false);
      const shaft = h - 12;
      volume(ctx, bx, y, bz, w - 12, shaft, d - 12, true);
      for (let i = 0; i < 5; i += 1) {
        box(ctx, bx, y + shaft * (0.12 + i * 0.18), bz, w - 10, 0.9, 1.2);
        for (const side of [-1, 1]) {
          ctx.pieces.push({
            x: bx + side * ((w - 12) / 2),
            y: y + shaft * (0.2 + i * 0.18),
            z: bz,
            w: 0.8,
            h: shaft * 0.22,
            d: 0.8,
            rx: side * 0.9
          });
        }
      }
      crown(ctx, "mast", bx, h, bz, w - 10, d - 10, rnd);
      break;
    }
    default: {
      let y = volume(ctx, bx, 0, bz, w, 16, d, false);
      y = volume(ctx, bx, y, bz, w - 10, h - 16, d - 10, true);
      crown(ctx, "slope", bx, h, bz, w - 10, d - 10, rnd);
      break;
    }
  }
};

/**
 * Distance-to-downtown gain. A city read from orbit is a mound with peaks, not
 * a uniform field: the height band alone does not make a skyline, a gradient
 * does. Two clusters, both off the descent's axis so the canyon keeps its own
 * silhouette.
 */
const PEAKS: Array<[number, number, number, number]> = [
  [-60, -380, 250, 0.85],
  [150, -960, 300, 0.6]
];

const gain = (x: number, z: number) => {
  let g = 1;
  for (const [px, pz, r, a] of PEAKS) {
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    g += a * Math.exp(-d2 / (r * r));
  }
  return g;
};

export function makeCity(detail = true): Building[] {
  const out: Building[] = [];
  let lastCrown: Crown = "mast";

  for (let cz = 0; cz < ROWS; cz += 1) {
    for (let cx = 0; cx < COLS; cx += 1) {
      const rnd = seed(1013 + cx * 7919 + cz * 104729);
      const hero = heroCell(cx, cz);
      // The plan is not a lattice: a slow skew across the grid, so the streets
      // bend and the blocks crowd where the city is old instead of ruling a
      // perfect 56-unit grid across the frame.
      // The street corridor itself never bends: the two columns either side of
      // the descent hold their line, and the skew only reaches the blocks
      // behind them, or the 47 m frame lands inside a wall.
      const skew = Math.min(1, Math.max(0, (Math.abs(cx - 4.5) - 1) / 2));
      const skewX = (Math.sin(cz * 0.35 + cx * 0.11) * 9 + Math.sin(cz * 0.09) * 14) * skew;
      const bx = hero ? hero.x : (cx - 4.5) * SPACING + mix(rnd, -4, 4) * (skew > 0 ? 1 : 0.4) + skewX;
      const bz = hero ? hero.z : 30 - cz * SPACING + mix(rnd, -3, 3);
      // Nothing crosses the street the descent lands in: any footprint that
      // would reach inside 2.2 units of the line is pushed back out.
      // A hero stands in a setback: the blocks around it stop short, the way a
      // real megabuilding's plaza clears its neighbours.
      if (!hero && HEROES.some((hh) => Math.abs(hh.x - bx) < 52 && Math.abs(hh.z - bz) < 46)) continue;
      const tone: Tone = hero ? hero.tone : rnd() < 0.42 ? "L3" : "L4";
      const ctx: Ctx = { pieces: [], lights: [], shop: [], volumes: [], tone, detail };
      let h: number;
      let tier: Tier;

      if (hero) {
        buildHero(ctx, rnd, hero);
        h = hero.h;
        tier = "hero";
      } else if (cx === 4 || cx === 5) {
        if (cz <= 3) {
          h = streetWall(ctx, rnd, bx, bz, cx === 4 ? 1 : -1);
        } else {
          // Past the frontage the wall keeps its line but drops its depth, so
          // the corridor is still a canyon at 47 m.
          const foot: [number, number] = [mix(rnd, 32, 40), mix(rnd, 30, 42)];
          h = stack(ctx, rnd, bx, bz, mix(rnd, 16, 38), 2 + Math.floor(rnd() * 2), foot);
          cornice(ctx, bx, h, bz, foot[0] * 0.7, foot[1] * 0.7);
        }
        tier = "wall";
      } else {
        const r = rnd();
        const behind = cz < NEAR_ROWS;
        let total: number;
        let parts: number;
        if (r < (behind ? 0.3 : 0.2)) {
          total = mix(rnd, 40, 62);
          parts = 3;
          tier = "tower";
        } else if (r < (behind ? 0.78 : 0.62)) {
          total = mix(rnd, 26, 44);
          parts = 2 + Math.floor(rnd() * 2);
          tier = "mid";
        } else {
          total = mix(rnd, 14, 26);
          parts = 1 + Math.floor(rnd() * 2);
          tier = "filler";
        }
        const w = mix(rnd, 30, 52);
        const d = mix(rnd, 30, 54);
        h = stack(ctx, rnd, bx, bz, total * gain(bx, bz), parts, [w, d]);
        cornice(ctx, bx, h, bz, w * 0.62, d * 0.62);
        if (ctx.detail && rnd() < 0.22) {
          // Service kit: a duct run and its gantry on a fifth of the masses.
          box(ctx, bx + w * 0.3, h * 0.55, bz + d * 0.3, 1.4, h * 0.9, 1.4);
          box(ctx, bx + w * 0.3, h * 0.55, bz + d * 0.3, 2.4, 0.4, 2.4);
        }
        if (total > 12 && rnd() < 0.82) {
          const options = CROWNS.filter((c) => c !== lastCrown);
          const kind = options[Math.floor(rnd() * options.length) % options.length];
          crown(ctx, kind, bx, h, bz, w * 0.6, d * 0.6, rnd);
          lastCrown = kind;
        } else if (rnd() < 0.5) {
          lastCrown = "mast";
        }
      }

      const top = ctx.volumes.find((v) => v.top);
      if (top) {
        const roof = top.y + top.h / 2;
        parapet(ctx, top.x, roof, top.z, top.w, top.d);
        roofKit(ctx, rnd, top.x, roof, top.z, top.w, top.d);
      }

      out.push({ x: bx, z: bz, tone, tier, pieces: ctx.pieces, lights: ctx.lights, shop: ctx.shop, volumes: ctx.volumes, h });
    }
  }
  return out;
}

/** Roof carriers, for the rooftop clutter pass. */
export function roofVolumes(buildings: Building[]): Volume[] {
  const out: Volume[] = [];
  for (const b of buildings) for (const v of b.volumes) if (v.top) out.push(v);
  return out;
}

/**
 * Bake a building's pieces into one BufferGeometry.
 *
 * Flat-shaded boxes and gables only: the mass shader needs positions and
 * normals, and the ink pass reads the same buffers, so a new primitive has to
 * carry a correct outward normal or its outline draws inside out.
 */
export function mergePieces(pieces: Piece[]): { position: Float32Array; normal: Float32Array } {
  const pos: number[] = [];
  const nrm: number[] = [];

  const emit = (v: number[][], n: number[]) => {
    pos.push(...v[0], ...v[1], ...v[2], ...v[0], ...v[2], ...v[3]);
    for (let i = 0; i < 6; i += 1) nrm.push(...n);
  };

  for (const p of pieces) {
    const ry = p.ry ?? 0;
    const rx = p.rx ?? 0;
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const rot = (vx: number, vy: number, vz: number): number[] => {
      const x1 = vx * cx - vy * sx;
      const y1 = vx * sx + vy * cx;
      return [p.x + x1 * cy - vz * sy, p.y + y1, p.z + x1 * sy + vz * cy];
    };
    const rotn = (vx: number, vy: number, vz: number): number[] => {
      const x1 = vx * cx - vy * sx;
      const y1 = vx * sx + vy * cx;
      return [x1 * cy - vz * sy, y1, x1 * sy + vz * cy];
    };

    const hw = p.w / 2;
    const hh = p.h / 2;
    const hd = p.d / 2;

    if (p.wedge) {
      const A = rot(-hw, -hh, -hd);
      const B = rot(-hw, -hh, hd);
      const C = rot(-hw, hh, 0);
      const D = rot(hw, -hh, -hd);
      const E = rot(hw, -hh, hd);
      const F = rot(hw, hh, 0);
      pos.push(...A, ...D, ...E, ...A, ...E, ...B);
      for (let i = 0; i < 6; i += 1) nrm.push(...rotn(0, -1, 0));
      pos.push(...E, ...F, ...C, ...E, ...C, ...B);
      for (let i = 0; i < 6; i += 1) nrm.push(...rotn(0, 0.7, 0.7));
      pos.push(...D, ...A, ...C, ...D, ...C, ...F);
      for (let i = 0; i < 6; i += 1) nrm.push(...rotn(0, 0.7, -0.7));
      pos.push(...A, ...B, ...C, ...A, ...C, ...C);
      for (let i = 0; i < 6; i += 1) nrm.push(...rotn(-1, 0, 0));
      pos.push(...D, ...E, ...F, ...D, ...F, ...F);
      for (let i = 0; i < 6; i += 1) nrm.push(...rotn(1, 0, 0));
      continue;
    }

    const faces: Array<[number[][], number[]]> = [
      [
        [
          [hw, -hh, hd],
          [hw, -hh, -hd],
          [hw, hh, -hd],
          [hw, hh, hd]
        ],
        [1, 0, 0]
      ],
      [
        [
          [-hw, -hh, -hd],
          [-hw, -hh, hd],
          [-hw, hh, hd],
          [-hw, hh, -hd]
        ],
        [-1, 0, 0]
      ],
      [
        [
          [-hw, hh, hd],
          [hw, hh, hd],
          [hw, hh, -hd],
          [-hw, hh, -hd]
        ],
        [0, 1, 0]
      ],
      [
        [
          [-hw, -hh, -hd],
          [hw, -hh, -hd],
          [hw, -hh, hd],
          [-hw, -hh, hd]
        ],
        [0, -1, 0]
      ],
      [
        [
          [-hw, -hh, hd],
          [hw, -hh, hd],
          [hw, hh, hd],
          [-hw, hh, hd]
        ],
        [0, 0, 1]
      ],
      [
        [
          [hw, -hh, -hd],
          [-hw, -hh, -hd],
          [-hw, hh, -hd],
          [hw, hh, -hd]
        ],
        [0, 0, -1]
      ]
    ];
    for (const [quad, n] of faces) {
      emit(
        quad.map((v) => rot(v[0], v[1], v[2])),
        rotn(n[0], n[1], n[2])
      );
    }
  }

  return { position: new Float32Array(pos), normal: new Float32Array(nrm) };
}

export { BLOCK_MAX_H };
