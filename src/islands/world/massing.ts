import { BLOCK_MAX_H, NEON, PLAZA, VALUES } from "./manifest";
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
  /** A massing volume: the roof edge of one gets its own light line. */
  cap?: boolean;
  /** The building this belongs to, 0..1: how lit its walls are. */
  site?: number;
  /** An emissive piece's own colour; the mass geometry ignores it. */
  color?: string;
  /** Facade character code (0 civic, 1 residential, 2 commercial). */
  char?: number;
}

export type Tier = "wall" | "filler" | "mid" | "tower" | "hero";

/**
 * What kind of building this is, as the facade shader reads it.
 *
 * The window field needs three different openings, not one lattice at three
 * densities: a civic slab is vertical slots in stone piers, a residential block
 * is punched windows in a wall, a commercial tower is a ribbon of glass with a
 * mullion between each bay. It is one number per building, carried per vertex.
 */
export type Character = "civic" | "residential" | "commercial";

export const CHARACTER_CODE: Record<Character, number> = {
  civic: 0,
  residential: 1,
  commercial: 2
};

export interface Building {
  x: number;
  z: number;
  tone: Tone;
  tier: Tier;
  /** Massing, articulation and crown, ready to merge. */
  pieces: Piece[];
  /** Emissive marker lights (aerials, crane tips): one instanced draw call. */
  lights: Piece[];
  /** Emissive signage — screens, ladders, crown bands, beams — fogged. */
  signs: Piece[];
  /** Emissive shopfront band and its glow: one instanced draw call. */
  shop: Piece[];
  /** Roof carriers, so rooftop clutter agrees with the mass it sits on. */
  volumes: Volume[];
  /** Height above the ground, world units. */
  h: number;
  /** Which facade grammar its windows are drawn in. */
  char: Character;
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
  /** Emissive signage: fogged, so a board at range sits in the haze like a wall. */
  signs: Piece[];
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
  ctx.pieces.push({ x, y: y0 + h / 2, z, w, h, d, ry, cap: true });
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

export type Archetype = "spire" | "mega" | "gap" | "cantilever" | "truss" | "needle" | "monolith";

/**
 * The tower language — grammar §9.
 *
 * The massing pass made downtown *blocks*: cuboid stacks at mid height with a
 * window lattice, which is an office park at 380 m and from orbit. Night City's
 * skyline is sculpted vertical masses read by silhouette first and glow second,
 * so every mid and hero tower here is one of six archetypes, and its signage is
 * part of its architecture rather than a board hung on it:
 *
 *   spire      a slender shaft with full-height fins, tapering to antennas
 *   mega       a colossal slab of stacked hab modules with a mural screen
 *   gap        a structural void two thirds up: the sky shows through
 *   cantilever twin shafts of unequal height, one leaning, joined at the top
 *   truss      an exposed steel frame of posts, gantries and braces
 *   needle     a tapered mast with ring platforms, dishes and a red tip
 *
 * Colour is the other half of the read: every mid and hero tower carries a
 * full-facade screen, a ladder of stacked signs, a lit crown band or a projector
 * beam, in magenta, cyan or acid against the indigo mass.
 */

const SIGN_INKS = [NEON.magenta, NEON.cyan, NEON.acid] as const;

const signInk = (rnd: () => number) => SIGN_INKS[Math.floor(rnd() * SIGN_INKS.length) % SIGN_INKS.length];

/** A full-façade screen: bays wide, storeys tall, mounted proud of the widest face. */
const screen = (ctx: Ctx, top: Volume, rnd: () => number, scale = 1) => {
  const ink = signInk(rnd);
  const w = Math.min(top.w * 0.66, 14) * scale;
  const hh = Math.min(top.h * 0.44, 11) * scale;
  if (w < 2.5 || hh < 2.5) return;
  const z = top.z + top.d / 2 + 0.35;
  // the board's frame, one step darker, so it reads as a screen and not a glow
  ctx.pieces.push({ x: top.x, y: top.y, z: z - 0.25, w: w + 1.4, h: hh + 1.4, d: 0.35 });
  ctx.signs.push({ x: top.x, y: top.y, z: z + 0.2, w, h: hh, d: 0.3, color: ink });
  // Bands inside it, in the board's ink and black: a screen has content, and a
  // raster of lit and dead rows is what a mural reads as at any distance.
  const rows = Math.max(3, Math.round(hh / 2.2));
  for (let i = 0; i < rows; i += 1) {
    const on = rnd() < 0.62;
    ctx.signs.push({
      x: top.x,
      y: top.y - hh / 2 + (hh / rows) * (i + 0.5),
      z: z + 0.5,
      w: w * (on ? 0.94 : 0.6 + rnd() * 0.3),
      h: (hh / rows) * (on ? 0.72 : 0.4),
      d: 0.2,
      color: on ? (rnd() < 0.22 ? NEON.paper : ink) : VALUES.K0
    });
  }
};

export interface MuralSpec {
  x: number;
  y: number;
  z: number;
  /** Size across the face and up it, in world units. */
  w: number;
  h: number;
  /** The face's own normal in the ground plane: (1,0) looks along +x. */
  nx: number;
  nz: number;
  ink: string;
  /** A field of the ink with a few black cells, instead of a band raster. */
  wash?: boolean;
}

/**
 * A board on a wall — the language each mid and hero tower carries, at the
 * size of a façade.
 *
 * Night City's chroma is not a glow over a mass: it is panels. So a mural is a
 * field of cells, each one a flat ink or a flat black with a black gap between
 * them, inside a frame one step darker than the wall. At 47 m a 20-unit board
 * is four metres of wall per panel; at 380 m the panels merge into a lit
 * rectangle and the rim is what holds it. Nothing here blends.
 */
const mural = (ctx: Ctx, rnd: () => number, b: MuralSpec) => {
  const thin = 0.34;
  const alongX = Math.abs(b.nx) < 0.5;
  const sw = alongX ? b.w : thin;
  const sd = alongX ? thin : b.w;
  const cx = b.x + b.nx * 0.28;
  const cz = b.z + b.nz * 0.28;
  // The frame: a lip proud of the board, in the mass family, so the panel is
  // set into the wall instead of floating on it.
  ctx.pieces.push({
    x: cx - b.nx * 0.22,
    y: b.y,
    z: cz - b.nz * 0.22,
    w: sw + (alongX ? 0 : 1.3),
    h: b.h + 1.3,
    d: sd + (alongX ? 1.3 : 0)
  });
  const cols = Math.max(2, Math.round(b.w / 3.2));
  const rows = Math.max(3, Math.round(b.h / 2.3));
  const cw = b.w / cols;
  const ch = b.h / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const on = b.wash ? rnd() > 0.16 : rnd() < 0.58;
      const cell = on ? (rnd() < 0.12 ? NEON.paper : b.ink) : VALUES.K0;
      const lx = alongX ? cx : cx - b.w / 2 + cw * (c + 0.5);
      const lz = alongX ? cz - b.w / 2 + cw * (c + 0.5) : cz;
      ctx.signs.push({
        x: lx,
        y: b.y - b.h / 2 + ch * (r + 0.5),
        z: lz,
        w: alongX ? thin : cw - 0.22,
        h: ch - 0.2,
        d: alongX ? cw - 0.22 : thin,
        color: cell
      });
    }
  }
  // The rim: two lines, so a board reads as a lit screen and not as paint.
  for (const s of [-1, 1]) {
    ctx.signs.push({
      x: cx,
      y: b.y + s * (b.h / 2 + 0.1),
      z: cz,
      w: sw + (alongX ? 0 : 0.1),
      h: 0.18,
      d: sd + (alongX ? 0.1 : 0),
      color: b.ink
    });
  }
};

/** A ladder of five to ten stacked signs climbing a corner. */
const ladder = (ctx: Ctx, top: Volume, rnd: () => number) => {
  const n = 5 + Math.floor(rnd() * 6);
  const span = top.h * 0.86;
  const step = span / n;
  if (step < 1.4) return;
  const side = rnd() < 0.5 ? 1 : -1;
  const x = top.x + side * (top.w / 2 + 0.4);
  const z = top.z + top.d / 2 - 1.6;
  for (let i = 0; i < n; i += 1) {
    ctx.signs.push({
      x,
      y: top.y - span / 2 + i * step + step / 2,
      z,
      w: 0.5,
      h: step * 0.62,
      d: 2.0,
      color: SIGN_INKS[i % SIGN_INKS.length]
    });
  }
};

/** A lit crown band around the top of the volume. */
const crownBand = (ctx: Ctx, top: Volume, rnd: () => number) => {
  const ink = rnd() < 0.55 ? NEON.magenta : NEON.sodium;
  const y = top.y + top.h / 2 + 0.2;
  ctx.signs.push({ x: top.x, y, z: top.z + top.d / 2 - 0.2, w: top.w, h: 0.38, d: 0.3, color: ink });
  ctx.signs.push({ x: top.x, y, z: top.z - top.d / 2 + 0.2, w: top.w, h: 0.38, d: 0.3, color: ink });
  ctx.signs.push({ x: top.x + top.w / 2 - 0.2, y, z: top.z, w: 0.3, h: 0.38, d: top.d, color: ink });
  ctx.signs.push({ x: top.x - top.w / 2 + 0.2, y, z: top.z, w: 0.3, h: 0.38, d: top.d, color: ink });
};

/** A projector beam raking up off the roof. */
const beam = (ctx: Ctx, top: Volume, rnd: () => number) => {
  const len = 24 + rnd() * 30;
  ctx.signs.push({
    x: top.x + (rnd() - 0.5) * top.w * 0.5,
    y: top.y + top.h / 2 + len * 0.32,
    z: top.z + (rnd() - 0.5) * top.d * 0.4,
    w: 0.4,
    h: 0.4,
    d: len,
    rx: -0.45,
    color: rnd() < 0.5 ? NEON.cyan : NEON.magenta
  });
};

const signage = (ctx: Ctx, rnd: () => number, top: Volume | undefined, big: boolean) => {
  if (!top) return;
  if (big) {
    // A tower carries a screen, and usually one more of the four languages.
    screen(ctx, top, rnd, 1.4);
    if (rnd() < 0.8) ladder(ctx, top, rnd);
    crownBand(ctx, top, rnd);
    if (rnd() < 0.45) beam(ctx, top, rnd);
    return;
  }
  // A mid block gets one small piece, not a billboard: at 380 m a screen on
  // every roof is a field of coloured rectangles, not a city.
  if (rnd() < 0.45) ladder(ctx, top, rnd);
  else if (rnd() < 0.4) crownBand(ctx, top, rnd);
};

const roofVolume = (ctx: Ctx) => ctx.volumes.find((v) => v.top);

/** Corporate spire: a blade of full-height fins, tapering to an antenna crown. */
const spire = (ctx: Ctx, rnd: () => number, bx: number, bz: number, h: number, w: number, d: number) => {
  let y = volume(ctx, bx, 0, bz, w * 1.18, h * 0.06, d * 1.18, false);
  const shaft = h * 0.87;
  const shares = [0.5, 0.3, 0.2];
  let ww = w;
  let dd = d;
  for (let i = 0; i < shares.length; i += 1) {
    const hh = shaft * shares[i];
    if (hh < 3) break;
    const y0 = y;
    const x = bx + i * 0.4;
    y = volume(ctx, x, y0, bz, ww, hh, dd, i === shares.length - 1);
    const finsW = Math.max(3, Math.round(ww / 6));
    for (let k = 0; k < finsW; k += 1) {
      const fz = bz - dd / 2 + (dd / (finsW + 1)) * (k + 1);
      for (const side of [-1, 1]) box(ctx, x + side * (ww / 2 + 0.3), y0 + hh / 2, fz, 0.7, hh, 0.7);
    }
    const finsD = Math.max(3, Math.round(dd / 6));
    for (let k = 0; k < finsD; k += 1) {
      const fx = x - ww / 2 + (ww / (finsD + 1)) * (k + 1);
      for (const side of [-1, 1]) box(ctx, fx, y0 + hh / 2, bz + side * (dd / 2 + 0.3), 0.7, hh, 0.7);
    }
    if (i < shares.length - 1) {
      ww *= 0.8;
      dd *= 0.82;
      cornice(ctx, x, y, bz, ww, dd, 0.5);
    }
  }
  // the crown: a ring platform, three antennas, one marker each
  const roof = y;
  box(ctx, bx, roof + 0.5, bz, ww * 1.35, 0.9, dd * 1.35);
  ctx.lights.push({ x: bx, y: roof + 1.0, z: bz + dd * 0.68, w: ww * 1.35, h: 0.24, d: 0.3, color: NEON.sodium });
  ctx.lights.push({ x: bx, y: roof + 1.0, z: bz - dd * 0.68, w: ww * 1.35, h: 0.24, d: 0.3, color: NEON.sodium });
  for (let i = 0; i < 3; i += 1) {
    const ax = bx + (i - 1) * ww * 0.28;
    const ah = 7 + rnd() * 15;
    box(ctx, ax, roof + ah / 2, bz, 0.5, ah, 0.5);
    ctx.lights.push({ x: ax, y: roof + ah + 0.4, z: bz, w: 1.1, h: 1.1, d: 1.1, color: NEON.magenta });
  }
};

/** Megabuilding: a colossal slab of hab modules, with a mural screen and a lit plinth. */
const mega = (ctx: Ctx, rnd: () => number, bx: number, bz: number, h: number, w: number, d: number) => {
  const baseH = h * 0.09;
  let y = volume(ctx, bx, 0, bz, w, baseH, d, false);
  // lit plinth: the street-level band every megabuilding has
  for (const side of [-1, 1]) {
    ctx.lights.push({ x: bx, y: baseH * 0.45, z: bz + side * (d / 2 + 0.15), w: w * 0.92, h: 0.5, d: 0.3, color: NEON.sodium });
    ctx.lights.push({ x: bx + side * (w / 2 + 0.15), y: baseH * 0.45, z: bz, w: 0.3, h: 0.5, d: d * 0.9, color: NEON.sodium });
  }
  const bodyH = h * 0.9 - y;
  y = volume(ctx, bx, y, bz, w * 0.94, bodyH, d * 0.94, true);
  // stacked hab modules: a proud band every twelve units
  for (let yy = y - bodyH + 12; yy < y - 6; yy += 12) box(ctx, bx, yy, bz, w * 0.99, 1.1, d * 0.99);
  // a recessed courtyard, framed proud on the front face
  box(ctx, bx, y - bodyH * 0.42, bz + d * 0.47, w * 0.34, bodyH * 0.26, 1.6);
  box(ctx, bx, y - bodyH * 0.42, bz + d * 0.49, w * 0.22, bodyH * 0.18, 1.2);
  signage(ctx, rnd, roofVolume(ctx), true);
};

/** Gap tower: a structural void two thirds up, with the sky showing through it. */
const gapTower = (ctx: Ctx, rnd: () => number, bx: number, bz: number, h: number, w: number, d: number) => {
  let y = volume(ctx, bx, 0, bz, w, h * 0.09, d, false);
  const lowTop = h * 0.64;
  y = volume(ctx, bx, y, bz, w * 0.94, lowTop - y, d * 0.94, false);
  const legH = h * 0.87 - lowTop;
  for (const side of [-1, 1]) volume(ctx, bx + side * w * 0.31, lowTop, bz, w * 0.26, legH, d * 0.86, false);
  // the sky lobby that caps the legs; the void between them is the read
  y = volume(ctx, bx, lowTop + legH, bz, w * 0.96, h - lowTop - legH, d * 0.92, true);
  // frame the void: a lit band under it and over it
  for (const yy of [lowTop + 0.3, lowTop + legH - 0.3]) {
    ctx.lights.push({ x: bx, y: yy, z: bz + d * 0.44, w: w * 0.9, h: 0.4, d: 0.3, color: NEON.cyan });
    ctx.lights.push({ x: bx, y: yy, z: bz - d * 0.44, w: w * 0.9, h: 0.4, d: 0.3, color: NEON.cyan });
  }
  signage(ctx, rnd, roofVolume(ctx), true);
};

/** Cantilever twin: two shafts of unequal height, one leaning, joined at the top. */
const cantilever = (ctx: Ctx, rnd: () => number, bx: number, bz: number, h: number, w: number, d: number) => {
  const baseH = h * 0.09;
  volume(ctx, bx, 0, bz, w * 1.1, baseH, d * 1.05, false);
  const aH = h * 0.84;
  volume(ctx, bx - w * 0.21, baseH, bz, w * 0.36, aH - baseH, d * 0.72, false);
  // the leaning shaft: four steps of drift, so the lean reads at distance
  const bH = h * 0.7;
  const steps = 4;
  const seg = (bH - baseH) / steps;
  for (let i = 0; i < steps; i += 1) {
    volume(ctx, bx + w * 0.24 + i * 0.85, baseH + i * seg, bz, w * 0.3, seg, d * 0.62, false);
  }
  // the cantilevered block that closes the pair
  const cH = h * 0.06;
  volume(ctx, bx + w * 0.05, aH - cH * 0.5, bz, w * 0.92, cH, d * 0.66, true);
  cornice(ctx, bx + w * 0.05, aH + cH * 0.5, bz, w * 0.92, d * 0.66, 0.5);
  signage(ctx, rnd, roofVolume(ctx), true);
};

/** Truss tower: an exposed steel frame — posts, gantries, outriggers, braces. */
const truss = (ctx: Ctx, rnd: () => number, bx: number, bz: number, h: number, w: number, d: number) => {
  let y = volume(ctx, bx, 0, bz, w * 0.72, h * 0.08, d * 0.72, false);
  const bodyTop = h * 0.88;
  y = volume(ctx, bx, y, bz, w * 0.6, bodyTop - y, d * 0.6, true);
  const bodyH = y;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) box(ctx, bx + sx * w * 0.34, bodyH / 2, bz + sz * d * 0.34, 0.9, bodyH, 0.9);
  }
  const levels = Math.max(4, Math.round(bodyH / 20));
  const gap = bodyH / levels;
  for (let i = 1; i <= levels; i += 1) {
    const yy = gap * i;
    box(ctx, bx, yy, bz, w * 0.78, 0.7, d * 0.78);
    box(ctx, bx, yy, bz + d * 0.42, w * 0.86, 0.5, 2.4, { hang: true });
    box(ctx, bx + w * 0.42, yy, bz, 2.4, 0.5, d * 0.8, { hang: true });
    // The braces only start above the first gantry: a 1.5-floor diagonal
    // rotated off the vertical reaches below its own level, and at ground level
    // that is a brace under the street.
    if (yy - gap > 0.5) {
      for (const side of [-1, 1]) {
        ctx.pieces.push({
          x: bx + side * w * 0.19,
          y: yy - gap / 2,
          z: bz + d * 0.26,
          w: 0.5,
          h: gap * 1.3,
          d: 0.5,
          rx: side * 0.5,
          hang: true
        });
      }
    }
  }
  signage(ctx, rnd, roofVolume(ctx), true);
};

/** Needle: a tapered mast with ring platforms, dishes and a red tip. */
const needle = (ctx: Ctx, rnd: () => number, bx: number, bz: number, h: number, w: number, d: number) => {
  let y = volume(ctx, bx, 0, bz, w * 0.86, h * 0.07, d * 0.86, false);
  const body = h * 0.9 - y;
  const shares = [0.46, 0.27, 0.17, 0.1];
  let ww = w * 0.66;
  let dd = d * 0.66;
  for (let i = 0; i < shares.length; i += 1) {
    const hh = body * shares[i];
    const y0 = y;
    y = volume(ctx, bx, y0, bz, ww, hh, dd, i === shares.length - 1);
    // ring platform at every joint
    box(ctx, bx, y0 + 0.3, bz, ww * 1.7, 0.7, dd * 1.7);
    ctx.lights.push({ x: bx, y: y0 + 0.6, z: bz + dd * 0.85, w: ww * 1.7, h: 0.2, d: 0.3, color: NEON.sodium });
    ww *= 0.74;
    dd *= 0.74;
  }
  // dishes and the red tip
  const roof = y;
  box(ctx, bx, roof + 2.4, bz, 0.5, 4.6, 0.5);
  for (let i = 0; i < 3; i += 1) {
    const s = 2.2 + rnd() * 1.6;
    ctx.pieces.push({
      x: bx + (i - 1) * 1.6,
      y: roof + 2.2 + i * 0.9,
      z: bz,
      w: s,
      h: 0.24,
      d: s,
      rx: -0.6,
      ry: rnd() * 0.6
    });
  }
  box(ctx, bx, roof + 9, bz, 0.4, 9, 0.4);
  ctx.lights.push({ x: bx, y: roof + 13.8, z: bz, w: 1.3, h: 1.3, d: 1.3, color: NEON.magenta });
  signage(ctx, rnd, roofVolume(ctx), true);
};


/**
 * The plaza's monolith: one straight shaft, four slight setbacks, a lit crown.
 *
 * It is a mass like every other tower, on the same material and the same pane
 * lattice, because that lattice is what makes a wall read as a building at 2 m
 * and again at 2000. Its proportions are the point — 60 x 60 m in plan against
 * 620 m of height — so no setback is allowed to widen it and nothing is hung on
 * the shaft but a crown band.
 */
const monolith = (ctx: Ctx, rnd: () => number, bx: number, bz: number, h: number, w: number, d: number) => {
  let y = volume(ctx, bx, 0, bz, w * 1.34, h * 0.032, d * 1.34, false);
  const body = h * 0.955 - y;
  const shares = [0.34, 0.28, 0.22, 0.16];
  let ww = w;
  let dd = d;
  for (let i = 0; i < shares.length; i += 1) {
    const hh = body * shares[i];
    const y0 = y;
    y = volume(ctx, bx, y0, bz, ww, hh, dd, i === shares.length - 1);
    // The setback is a joint, not a terrace: a band 0.6 deep and 1.5 wide, so
    // the silhouette steps in rather than stepping out.
    box(ctx, bx, y0 + 0.3, bz, ww + 1.4, 0.6, dd + 1.4);
    ctx.lights.push({ x: bx, y: y0 + 0.6, z: bz + dd / 2 + 0.6, w: ww + 1.2, h: 0.22, d: 0.24, color: NEON.sodium });
    ctx.lights.push({ x: bx + ww / 2 + 0.6, y: y0 + 0.6, z: bz, w: 0.24, h: 0.22, d: dd + 1.2, color: NEON.sodium });
    ww *= 0.955;
    dd *= 0.955;
  }
  const roof = y;
  // The crown: a lit band round the top, then the mast the lore puts on it.
  ctx.lights.push({ x: bx, y: roof + 0.5, z: bz + dd / 2 - 0.3, w: ww * 0.96, h: 0.9, d: 0.4, color: NEON.magenta });
  ctx.lights.push({ x: bx + ww / 2 - 0.3, y: roof + 0.5, z: bz, w: 0.4, h: 0.9, d: dd * 0.9, color: NEON.magenta });
  box(ctx, bx, roof + 3.4, bz, 0.5, 6.6, 0.5);
  ctx.lights.push({ x: bx, y: roof + 7, z: bz, w: 0.9, h: 0.9, d: 0.9, color: NEON.magenta });
  void rnd;
};

const buildArchetype = (
  ctx: Ctx,
  rnd: () => number,
  kind: Archetype,
  bx: number,
  bz: number,
  h: number,
  w: number,
  d: number
) => {
  switch (kind) {
    case "spire":
      spire(ctx, rnd, bx, bz, h, w, d);
      break;
    case "mega":
      mega(ctx, rnd, bx, bz, h, w, d);
      break;
    case "gap":
      gapTower(ctx, rnd, bx, bz, h, w, d);
      break;
    case "cantilever":
      cantilever(ctx, rnd, bx, bz, h, w, d);
      break;
    case "monolith":
      monolith(ctx, rnd, bx, bz, h, w, d);
      break;
    case "truss":
      truss(ctx, rnd, bx, bz, h, w, d);
      break;
    default:
      needle(ctx, rnd, bx, bz, h, w, d);
      break;
  }
};

/**
 * The sodium line on a roof edge. Not a sign and not a crown: a lit parapet,
 * which is what a night skyline is mostly made of at range — colour that
 * belongs to the building rather than to a board hung on it.
 */
const roofLine = (ctx: Ctx, top: Volume) => {
  const roof = top.y + top.h / 2;
  ctx.lights.push({ x: top.x, y: roof + 0.24, z: top.z - top.d / 2 + 0.2, w: top.w * 0.92, h: 0.24, d: 0.26, color: NEON.sodium });
  ctx.lights.push({ x: top.x + top.w / 2 - 0.2, y: roof + 0.24, z: top.z, w: 0.26, h: 0.24, d: top.d * 0.86, color: NEON.sodium });
};

/**
 * The five model slots, in site units, with the plaza each one keeps clear —
 * the same positions and clear radii as `heroes.json`, so a procedural tower
 * cannot grow through a Blender one.
 */
const SLOTS: Array<{ x: number; z: number; clear: number }> = [
  // The megatower stands in the plaza, so its clearance is the circle itself.
  { x: PLAZA.x, z: PLAZA.z, clear: 78 },
  { x: -310, z: -700, clear: 74 },
  { x: 340, z: -690, clear: 86 },
  { x: -540, z: -770, clear: 62 },
  { x: 540, z: -780, clear: 54 }
];

/**
 * Procedural towers in the same vocabulary, on the descent's own flanks: 210 to
 * 490 m through ALT_SCALE, four of them inside 350 units of the camera path so
 * the descent passes close enough to look up. The models stand behind these.
 */
interface Landmark {
  x: number;
  z: number;
  h: number;
  w: number;
  d: number;
  kind: Archetype;
  tone: Tone;
  /** The plan cell this tower occupies, so placement is authored not snapped. */
  cell: [number, number];
}

/**
 * The ringed cluster is the point of the descent: six corporate towers around
 * the plaza, 200-400 m, one avenue between each pair, so the circle is read as
 * a court with a wall of architecture around it. The four along the avenue hold
 * the canyon the descent comes down, and two more stand past the ring so the
 * cluster keeps depth when the establishing shot looks over it.
 *
 * Positions are the towers' own; `cell` is which plan cell they take, so a
 * tower can stand off the 56-unit lattice without a neighbour growing in it.
 */
const TOWERS: Landmark[] = [
  // The plaza's monolith: 60 x 60 m in plan, 620 m tall, on the centre's axis.
  { x: PLAZA.x, z: PLAZA.z, h: 194.4, w: 18.8, d: 18.8, kind: "monolith", tone: "L3", cell: [4, 16] },
  // The five on the ring, 235 m out, on the two flanking bearings and the far
  // three: their plinths and gates are the plaza's, their walls are masses.
  { x: PLAZA.x + Math.cos(Math.PI / 5) * 74, z: PLAZA.z + Math.sin(Math.PI / 5) * 74, h: 119, w: 20, d: 18, kind: "needle", tone: "L3", cell: [2, 16] },
  { x: PLAZA.x + Math.cos((3 * Math.PI) / 5) * 74, z: PLAZA.z + Math.sin((3 * Math.PI) / 5) * 74, h: 78, w: 17, d: 16, kind: "gap", tone: "L4", cell: [6, 16] },
  { x: PLAZA.x + Math.cos(Math.PI) * 74, z: PLAZA.z + Math.sin(Math.PI) * 74, h: 50, w: 15, d: 15, kind: "spire", tone: "L3", cell: [4, 17] },
  { x: PLAZA.x + Math.cos((7 * Math.PI) / 5) * 74, z: PLAZA.z + Math.sin((7 * Math.PI) / 5) * 74, h: 96, w: 18, d: 17, kind: "truss", tone: "L4", cell: [2, 17] },
  { x: PLAZA.x + Math.cos((9 * Math.PI) / 5) * 74, z: PLAZA.z + Math.sin((9 * Math.PI) / 5) * 74, h: 63, w: 16, d: 16, kind: "cantilever", tone: "L3", cell: [6, 17] },
  // the avenue's own shoulders
  { x: 86, z: -260, h: 78, w: 38, d: 32, kind: "spire", tone: "L3", cell: [6, 5] },
  { x: -92, z: -430, h: 120, w: 32, d: 28, kind: "truss", tone: "L4", cell: [3, 8] },
  { x: 104, z: -600, h: 88, w: 36, d: 30, kind: "gap", tone: "L3", cell: [6, 11] },
  { x: -110, z: -180, h: 70, w: 40, d: 34, kind: "mega", tone: "L4", cell: [3, 4] },
  // depth beyond the ring
  { x: 120, z: -1200, h: 98, w: 30, d: 26, kind: "needle", tone: "L3", cell: [7, 22] },
  { x: -130, z: -1300, h: 90, w: 34, d: 28, kind: "cantilever", tone: "L4", cell: [2, 24] }
];

/**
 * Chroma at the canyon's own scale, on the stretch of avenue that leads into
 * the ring. A board facing down the road is the only orientation a descent can
 * read: the canyon's side walls are seen edge-on, so the boards that carry the
 * colour are the cross-street faces, hung at façade scale.
 */
const CANYON_BOARDS: Array<{
  cz: number;
  cx: number;
  ink: string;
  w: number;
  h: number;
  wash?: boolean;
}> = [
  { cz: 11, cx: 5, ink: NEON.acid, w: 17, h: 10 },
  { cz: 12, cx: 4, ink: NEON.magenta, w: 22, h: 13 },
  { cz: 13, cx: 5, ink: NEON.cyan, w: 10, h: 15, wash: true },
  { cz: 14, cx: 4, ink: NEON.acid, w: 20, h: 11 }
];

const TOWER_INKS = [NEON.magenta, NEON.acid, NEON.cyan] as const;

const towerCell = (cx: number, cz: number) =>
  TOWERS.find((t) => t.cell[0] === cx && t.cell[1] === cz);

/** True when a footprint would stand in the plaza or on its apron. */
const inPlaza = (bx: number, bz: number) => {
  const dx = bx - PLAZA.x;
  const dz = bz - PLAZA.z;
  return dx * dx + dz * dz < (PLAZA.ring + 6) * (PLAZA.ring + 6);
};
/**
 * The boulevard's own corridor: the last 300 m of the avenue is a straight run
 * into the ring, not a canyon that closes before it. The walls stand either
 * side of it; the road itself stays open so the monolith is visible from the
 * district station and the eye has something to travel down.
 */
const onBoulevard = (bx: number, bz: number) =>
  Math.abs(bx) < 13 && bz > PLAZA.z + 54 && bz < PLAZA.z + 330;

/** True when a footprint would stand in a model's plaza. */
const inSlot = (bx: number, bz: number) =>
  SLOTS.some((s) => (s.x - bx) * (s.x - bx) + (s.z - bz) * (s.z - bz) < s.clear * s.clear);

/**
 * True when a footprint would crowd a named tower. The archetypes carry
 * outriggers, gantries and cantilevers that stand well proud of their own
 * footprint, so their setback is wider than a block's.
 */
const nearTower = (bx: number, bz: number) =>
  TOWERS.some((t) => Math.abs(t.x - bx) < t.w * 0.5 + 26 && Math.abs(t.z - bz) < t.d * 0.5 + 26);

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
      const tower = towerCell(cx, cz);
      // The plan is not a lattice: a slow skew across the grid, so the streets
      // bend and the blocks crowd where the city is old instead of ruling a
      // perfect 56-unit grid across the frame.
      // The street corridor itself never bends: the two columns either side of
      // the descent hold their line, and the skew only reaches the blocks
      // behind them, or the 47 m frame lands inside a wall.
      const skew = Math.min(1, Math.max(0, (Math.abs(cx - 4.5) - 1) / 2));
      const skewX = (Math.sin(cz * 0.35 + cx * 0.11) * 9 + Math.sin(cz * 0.09) * 14) * skew;
      const bx = tower ? tower.x : (cx - 4.5) * SPACING + mix(rnd, -4, 4) * (skew > 0 ? 1 : 0.4) + skewX;
      const bz = tower ? tower.z : 30 - cz * SPACING + mix(rnd, -3, 3);
      // A model's plaza is kept clear the way a megabuilding's setback clears
      // its neighbours, and a named tower is placed rather than rolled.
      if (!tower && (inSlot(bx, bz) || nearTower(bx, bz) || inPlaza(bx, bz) || onBoulevard(bx, bz))) continue;
      const tone: Tone = tower ? tower.tone : rnd() < 0.42 ? "L3" : "L4";
      const ctx: Ctx = { pieces: [], lights: [], signs: [], shop: [], volumes: [], tone, detail };
      let h: number;
      let tier: Tier;

      if (tower) {
        // One of the eight named towers: its archetype, its height, its site.
        buildArchetype(
          ctx,
          rnd,
          tower.kind,
          bx,
          bz,
          tower.h,
          tower.w * mix(rnd, 0.96, 1.04),
          tower.d * mix(rnd, 0.96, 1.04)
        );
        h = tower.h;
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
        const kinds: Archetype[] = ["spire", "mega", "gap", "cantilever", "truss", "needle"];
        if (r < (behind ? 0.24 : 0.16)) {
          // Downtown is the archetypes: 165-330 m before the downtown gain, so
          // the cluster has a dominant type rather than one height band.
          const total = mix(rnd, 52, 104) * Math.min(1.3, gain(bx, bz));
          const w = mix(rnd, 30, 46);
          const d = mix(rnd, 28, 42);
          buildArchetype(ctx, rnd, kinds[Math.floor(rnd() * kinds.length) % kinds.length], bx, bz, total, w, d);
          h = total;
          tier = "tower";
        } else {
          let total: number;
          let parts: number;
          if (r < (behind ? 0.8 : 0.64)) {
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
      }

      const top = ctx.volumes.find((v) => v.top);
      if (top) {
        const roof = top.y + top.h / 2;
        parapet(ctx, top.x, roof, top.z, top.w, top.d);
        roofKit(ctx, rnd, top.x, roof, top.z, top.w, top.d);
        // Half the masses carry their own lit parapet. At 380 m and at orbit
        // this is the sodium in the frame that is not a board: the city reads
        // as lit from within, block by block, instead of as dots in the dark.
        // Every roof edge, not half of them: from orbit the plan is read as a
        // net of lit parapets, and a gap in it reads as a hole in the city.
        if (ctx.detail && h > 14) roofLine(ctx, top);
        // Every mid tower carries one piece of signage as well: a sign ladder
        // on a corner or a banded crown, in one of the three sign inks.
        if (ctx.detail && tier === "mid") signage(ctx, rnd, top, false);
        // A board at façade scale on the widest volume: the near towers carry
        // one each, and a fifth of the downtown ones, so chroma appears across
        // the frame instead of only on the crown.
        const face = ctx.volumes.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a), ctx.volumes[0]);
        const wants = tower !== undefined ? true : tier === "tower" && rnd() < 0.4;
        if (ctx.detail && face && wants) {
          const bw = Math.min(face.w * 0.84, 30);
          const bh = Math.min(face.h * 0.44, 24);
          if (bw > 5 && bh > 4) {
            mural(ctx, rnd, {
              x: face.x,
              y: face.y + Math.min(face.h * 0.1, 8),
              z: face.z + face.d / 2,
              w: bw,
              h: bh,
              nx: 0,
              nz: 1,
              ink: tower ? TOWER_INKS[Math.abs(tower.x + tower.z) % 3] : SIGN_INKS[0],
              wash: tower ? Math.abs(tower.z) % 4 === 0 : rnd() < 0.4
            });
          }
        }
      }

      const board = CANYON_BOARDS.find((b) => b.cz === cz && b.cx === cx);
      if (ctx.detail && board && ctx.volumes[0]) {
        const bv = ctx.volumes[0];
        const bw = Math.min(bv.w * 0.82, board.w);
        const bh = Math.min(bv.h * 0.6, board.h);
        if (bw > 4 && bh > 3.5) {
          mural(ctx, rnd, {
            x: bv.x,
            y: bv.y + Math.min(bv.h * 0.12, 2.5),
            z: bv.z + bv.d / 2,
            w: bw,
            h: bh,
            nx: 0,
            nz: 1,
            ink: board.ink,
            wash: board.wash
          });
        }
      }

      // One figure per building: how lit its walls are. The shader reads it per
      // vertex, so a tower's windows agree with each other at any range and the
      // far city keeps bright and dark blocks instead of one flat density.
      const site = rnd();
      // The character is a property of the building, not of its pieces: a tower
      // is one grammar of opening from the plinth to the roof.
      const char =
        tower
          ? tower.kind === "monolith" || tower.kind === "spire"
            ? "civic"
            : "commercial"
          : tier === "tower"
            ? rnd() < 0.6
              ? "commercial"
              : "residential"
            : tier === "wall" || tier === "mid"
              ? rnd() < 0.72
                ? "residential"
                : "commercial"
              : rnd() < 0.55
                ? "commercial"
                : "residential";
      const code = CHARACTER_CODE[char];
      for (const piece of ctx.pieces) {
        piece.site = site;
        piece.char = code;
      }
      for (const light of ctx.lights) light.site = site;
      for (const sign of ctx.signs) sign.site = site;

      out.push({
        x: bx,
        z: bz,
        tone,
        tier,
        pieces: ctx.pieces,
        lights: ctx.lights,
        signs: ctx.signs,
        shop: ctx.shop,
        volumes: ctx.volumes,
        h,
        char
      });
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
export function mergePieces(pieces: Piece[]): {
  position: Float32Array;
  normal: Float32Array;
  /** Per vertex: (is a massing volume, its top in local units, its building,
   *  its facade character). */
  cap: Float32Array;
} {
  // Counted first, then written into typed arrays by index. The city is five
  // thousand boxes and this runs on the main thread while the page is still
  // painting: an array spread per face costs a millisecond a thousand times.
  const STRIDE = 36;
  let verts = 0;
  for (const p of pieces) verts += p.wedge ? 30 : STRIDE;

  const pos = new Float32Array(verts * 3);
  const nrm = new Float32Array(verts * 3);
  const cap = new Float32Array(verts * 4);
  let v = 0;

  const tri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number
  ) => {
    pos[v * 3] = ax; pos[v * 3 + 1] = ay; pos[v * 3 + 2] = az;
    v += 1;
    pos[v * 3] = bx; pos[v * 3 + 1] = by; pos[v * 3 + 2] = bz;
    v += 1;
    pos[v * 3] = cx; pos[v * 3 + 1] = cy; pos[v * 3 + 2] = cz;
    v += 1;
  };

  for (const p of pieces) {
    const ry = p.ry ?? 0;
    const rx = p.rx ?? 0;
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const hw = p.w / 2;
    const hh = p.h / 2;
    const hd = p.d / 2;
    const start = v;

    if (p.wedge) {
      // A ridge along local x: base at y - h/2, apex at y + h/2.
      const pts: number[][] = [
        [-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, 0],
        [hw, -hh, -hd], [hw, -hh, hd], [hw, hh, 0]
      ];
      const rot: number[][] = pts.map((q) => {
        const x1 = q[0] * cx - q[1] * sx;
        const y1 = q[0] * sx + q[1] * cx;
        return [p.x + x1 * cy - q[2] * sy, p.y + y1, p.z + x1 * sy + q[2] * cy];
      });
      const face = (ids: number[], n: number[]) => {
        const fstart = v;
        for (const id of ids) {
          const q = rot[id];
          pos[v * 3] = q[0];
          pos[v * 3 + 1] = q[1];
          pos[v * 3 + 2] = q[2];
          v += 1;
        }
        const nx1 = n[0] * cx - n[1] * sx;
        const ny1 = n[0] * sx + n[1] * cx;
        const wx = nx1 * cy - n[2] * sy;
        const wy = ny1;
        const wz = nx1 * sy + n[2] * cy;
        for (let i = fstart; i < v; i += 1) {
          nrm[i * 3] = wx;
          nrm[i * 3 + 1] = wy;
          nrm[i * 3 + 2] = wz;
        }
      };
      face([0, 3, 4, 0, 4, 1], [0, -1, 0]);
      face([4, 5, 2, 4, 2, 1], [0, 0.7, 0.7]);
      face([3, 0, 2, 3, 2, 5], [0, 0.7, -0.7]);
      face([0, 1, 2, 0, 2, 2], [-1, 0, 0]);
      face([3, 4, 5, 3, 5, 5], [1, 0, 0]);
    } else {
      // Six quads, each two triangles, in the box's own frame.
      const corners = [
        [hw, -hh, -hd], [hw, -hh, hd], [hw, hh, hd], [hw, hh, -hd],
        [-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]
      ];
      const order = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 4, 5, 1, 4, 1, 0, 6, 5, 1, 6, 1, 2, 3, 2, 1, 3, 1, 0, 4, 7, 3, 4, 3, 0];
      const norms = [
        [1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0],
        [-1, 0, 0], [-1, 0, 0], [-1, 0, 0], [-1, 0, 0], [-1, 0, 0], [-1, 0, 0],
        [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0],
        [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0],
        [0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1],
        [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1]
      ];
      for (let i = 0; i < STRIDE; i += 1) {
        const c = corners[order[i]];
        const x1 = c[0] * cx - c[1] * sx;
        const y1 = c[0] * sx + c[1] * cx;
        pos[(start + i) * 3] = p.x + x1 * cy - c[2] * sy;
        pos[(start + i) * 3 + 1] = p.y + y1;
        pos[(start + i) * 3 + 2] = p.z + x1 * sy + c[2] * cy;
        const n = norms[i];
        const nx1 = n[0] * cx - n[1] * sx;
        const ny1 = n[0] * sx + n[1] * cx;
        nrm[(start + i) * 3] = nx1 * cy - n[2] * sy;
        nrm[(start + i) * 3 + 1] = ny1;
        nrm[(start + i) * 3 + 2] = nx1 * sy + n[2] * cy;
      }
      v += STRIDE;
    }

    const isVolume = p.cap ? 1 : 0;
    const top = p.y + p.h / 2;
    const site = p.site ?? 0;
    const kind = p.char ?? 1;
    for (let i = start; i < v; i += 1) {
      cap[i * 4] = isVolume;
      cap[i * 4 + 1] = top;
      cap[i * 4 + 2] = site;
      cap[i * 4 + 3] = kind;
    }
  }

  return { position: pos, normal: nrm, cap };
}

export { BLOCK_MAX_H };
