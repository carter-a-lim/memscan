import { ALT_SCALE, BLOCK_MAX_H, NEON, PLAZA, VALUES, mixHex } from "./manifest";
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

/**
 * One storey in building units — the same 3.8 m lattice the facade shader
 * draws its floors on (`FLOOR_UNITS` in `toon.ts`), so a plant floor, a balcony
 * band or a parapet lands on a floor the windows already know about. The 3.8 m
 * also has to stay in `toon.ts`: the fall's own tower face is built on it.
 */
const FLOOR = 3.8 * ALT_SCALE;

/** A shopfront bay at street level: ten metres of frontage between pilasters. */
const SHOP_BAY = 5;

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

/**
 * Floor slabs proud of the glass every third storey.
 *
 * The window grammar of an office tower is a ribbon with a mullion per bay, so
 * the floor is the one line that runs the whole face. At 47 m this is what an
 * eye counts a ribbon tower by; at 405 m it is the difference between a shaft
 * and a striped prism.
 */
const ribbonFloors = (ctx: Ctx, x: number, y0: number, z: number, w: number, d: number, y1: number) => {
  if (!ctx.detail) return;
  const every = FLOOR * 3;
  for (let y = y0 + every; y < y1 - every * 0.6; y += every) {
    box(ctx, x, y, z, w + 0.42, 0.2, d + 0.42);
  }
};

/**
 * The mechanical floor: a taller, blanker band every eight to twelve storeys.
 *
 * It is the one thing that stops a ribbon tower being a striped prism, and it
 * is read in silhouette long before it is read as louvres — the band stands
 * proud of the shaft by half a unit on every side. The slats are solid, not
 * lit: a plant floor at night is the dark band between two lit ones.
 */
const plantFloors = (ctx: Ctx, rnd: () => number, bx: number, bz: number, w: number, d: number, top: number) => {
  if (!ctx.detail) return;
  const every = (8 + Math.floor(rnd() * 5)) * FLOOR;
  const band = FLOOR * 1.5;
  for (let y = every * mix(rnd, 1.0, 1.6); y < top - FLOOR * 3; y += every) {
    box(ctx, bx, y + band / 2, bz, w + 1.0, band, d + 1.0);
    for (let k = 0; k < 2; k += 1) {
      const sy = y + band * (0.26 + 0.42 * k);
      box(ctx, bx, sy, bz + d / 2 + 0.1, w * 0.86, band * 0.18, 0.5);
    }
  }
};

/**
 * The crown of a commercial tower: a plant room, a louvre cage, a mast cluster.
 *
 * A lit band round the top is a sticker — it says nothing about the building.
 * Machinery does: the eye reads a roof that is doing something, the sky shows
 * through the cage, and the top edge of a tall mass therefore does not close
 * into a slab.
 */
const machineCrown = (ctx: Ctx, rnd: () => number, bx: number, y: number, bz: number, w: number, d: number) => {
  if (!ctx.detail) return;
  const pw = Math.min(w * 0.6, 8);
  const pd = Math.min(d * 0.5, 6);
  const px = bx + mix(rnd, -w * 0.1, w * 0.1);
  const pz = bz + mix(rnd, -d * 0.1, d * 0.1);
  box(ctx, px, y + 1.3, pz, pw, 2.6, pd);
  box(ctx, px, y + 2.72, pz, pw + 0.5, 0.28, pd + 0.5);
  const cw = pw * 0.62;
  const cd = pd * 0.72;
  const ch = 3.2 + rnd() * 1.8;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) box(ctx, px + sx * cw * 0.5, y + ch * 0.5, pz + sz * cd * 0.5, 0.28, ch, 0.28);
  }
  box(ctx, px, y + ch + 0.12, pz, cw + 0.5, 0.24, cd + 0.5);
  const masts = 2 + Math.floor(rnd() * 2);
  for (let i = 0; i < masts; i += 1) {
    const mx = px + (i - (masts - 1) / 2) * 1.8;
    const mh = mix(rnd, 5, 11);
    box(ctx, mx, y + mh * 0.5, pz, 0.32, mh, 0.32);
    ctx.lights.push({ x: mx, y: y + mh + 0.3, z: pz, w: 0.6, h: 0.6, d: 0.6, color: NEON.magenta });
  }
};

/**
 * A commercial tower: a vertical shaft, ribbon floors, plant floors, a setback
 * near the top and a crown made of machinery.
 *
 * Taller than its own footprint is wide on both axes on purpose — the read at
 * 405 m is a silhouette against the sky before it is a wall of windows, and the
 * three tiers of this district only separate if the towers are clearly a
 * different animal from the housing beside them.
 */
const officeTower = (ctx: Ctx, rnd: () => number, bx: number, bz: number, total: number, foot: [number, number]) => {
  const w = foot[0] * mix(rnd, 0.6, 0.76);
  const d = foot[1] * mix(rnd, 0.64, 0.82);
  // The setback sits on a floor count, not on a fraction: a terrace at 0.83 of
  // a height is a terrace nobody drew.
  const storeys = Math.max(9, Math.round(total / FLOOR));
  const crownStoreys = Math.max(3, Math.round(storeys * mix(rnd, 0.12, 0.2)));
  let y = volume(ctx, bx, 0, bz, w, (storeys - crownStoreys) * FLOOR, d, false);
  ribbonFloors(ctx, bx, 0, bz, w, d, y);
  plantFloors(ctx, rnd, bx, bz, w, d, y);
  cornice(ctx, bx, y, bz, w, d, 0.55);
  // The upper shaft steps in on both axes, so the silhouette breaks once near
  // the top instead of ending in a flat cap.
  const wUp = w * mix(rnd, 0.76, 0.88);
  const dUp = d * mix(rnd, 0.76, 0.88);
  y = volume(ctx, bx, y, bz, wUp, total - y, dUp, true);
  machineCrown(ctx, rnd, bx, y, bz, wUp, dUp);
  return y;
};

/** Balcony bands every three storeys, with a rail proud of each face. */
const balconyBands = (ctx: Ctx, rnd: () => number, bx: number, bz: number, w: number, d: number, top: number) => {
  if (!ctx.detail) return;
  const every = FLOOR * 3;
  let n = 0;
  for (let y = every; y < top - FLOOR * 0.8; y += every, n += 1) {
    box(ctx, bx, y, bz, w + 0.3, 0.1, d + 0.3);
    // Every other band carries the rail: two storeys of wall, then a balcony
    // floor with something standing on it, which is the rhythm of housing.
    if (n % 2 === 0) continue;
    box(ctx, bx, y + 0.26, bz + d / 2 + 0.1, w * 0.9, 0.42, 0.18);
    box(ctx, bx, y + 0.26, bz - d / 2 - 0.1, w * 0.9, 0.42, 0.18);
  }
};

/** Four corner bays, full height and proud of both faces: the corner of a
 *  housing block is a balcony, and at 405 m it is the block's silhouette. */
const cornerBays = (ctx: Ctx, bx: number, bz: number, w: number, d: number, top: number) => {
  if (!ctx.detail || top < 8) return;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(ctx, bx + sx * (w / 2 - 0.35), top / 2, bz + sz * (d / 2 - 0.35), 1.5, top, 1.5);
    }
  }
};

/**
 * A residential block: eight to twenty storeys, a balcony rhythm, corner bays,
 * an eaves line and a small setback upper floor.
 *
 * The window grammar is a punched opening in a wall, so the geometry is the
 * opposite of the tower's: horizontal bands every three storeys, four corner
 * bays standing proud, an eaves that overhangs, and machinery on the roof —
 * tanks and stair bulkheads, which the roof pass adds.
 */
const housingBlock = (ctx: Ctx, rnd: () => number, bx: number, bz: number, total: number, foot: [number, number]) => {
  const w = foot[0] * mix(rnd, 0.86, 1.0);
  const d = foot[1] * mix(rnd, 0.9, 1.04);
  const storeys = Math.max(8, Math.round(total / FLOOR));
  const upperStoreys = Math.min(storeys - 4, Math.max(2, Math.round(storeys * mix(rnd, 0.1, 0.16))));
  let y = volume(ctx, bx, 0, bz, w, (storeys - upperStoreys) * FLOOR, d, false);
  balconyBands(ctx, rnd, bx, bz, w, d, y);
  cornerBays(ctx, bx, bz, w, d, y);
  // The eaves: the one place a residential wall steps out, and the line that
  // tells this tier from the offices next door.
  cornice(ctx, bx, y, bz, w, d, 0.9);
  y = volume(ctx, bx, y, bz, w * 0.9, total - y, d * 0.9, true);
  return y;
};

/** A few thick piers on all four faces: stone, not glazing mullions. */
const stonePiers = (ctx: Ctx, bx: number, y0: number, bz: number, w: number, d: number, y1: number, count: number) => {
  if (!ctx.detail) return;
  const h = y1 - y0;
  const yc = (y0 + y1) / 2;
  const stepZ = d / (count + 1);
  const stepX = w / (count + 1);
  for (let i = 1; i <= count; i += 1) {
    for (const side of [-1, 1]) {
      box(ctx, bx + side * (w / 2 - 0.1), yc, bz - d / 2 + stepZ * i, 1.5, h, 1.0);
      box(ctx, bx - w / 2 + stepX * i, yc, bz + side * (d / 2 - 0.1), 1.0, h, 1.5);
    }
  }
};

/** The colonnade the slab stands on: columns in front of a recessed base. */
const colonnade = (ctx: Ctx, rnd: () => number, bx: number, bz: number, w: number, d: number, h: number) => {
  if (!ctx.detail) return;
  const count = 3 + Math.floor(rnd() * 2);
  for (const [nx, nz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ]) {
    for (let i = 0; i < count; i += 1) {
      const t = (i + 0.5) / count - 0.5;
      const cx = bx + nx * (w / 2 - 0.7) + nz * t * (w - 2.4);
      const cz = bz + nz * (d / 2 - 0.7) + nx * t * (d - 2.4);
      box(ctx, cx, h / 2, cz, 0.9, h, 0.9);
    }
  }
  box(ctx, bx, h + 0.35, bz, w + 1.1, 0.7, d + 1.1);
};

/**
 * A civic slab: wide, lower, monolithic, and built out of stone.
 *
 * The grammar is a tall slot between piers, so the geometry is a few thick
 * piers standing proud of a recessed wall, a colonnade carrying the base, a
 * heavy cornice and a stepped crown. It is the tier the district had none of —
 * a court, a ministry — and its width against the housing's height is what
 * makes the three characters tell apart before a window is drawn.
 */
const civicSlab = (ctx: Ctx, rnd: () => number, bx: number, bz: number, total: number, foot: [number, number]) => {
  const w = foot[0] * mix(rnd, 1.0, 1.16);
  const d = foot[1] * mix(rnd, 0.94, 1.06);
  const storeys = Math.max(6, Math.round(total / FLOOR));
  const baseH = FLOOR * mix(rnd, 1.8, 2.4);
  // The base is set back and the columns stand in front of it: a colonnade is
  // a recess with columns in it, never a band of light on a flat wall.
  box(ctx, bx, baseH / 2, bz, w - 2.8, baseH, d - 2.8);
  colonnade(ctx, rnd, bx, bz, w, d, baseH);
  let y = volume(ctx, bx, baseH, bz, w, Math.max(FLOOR * 4, storeys * FLOOR - baseH), d, false);
  stonePiers(ctx, bx, baseH, bz, w, d, y, 3);
  // The cornice is the mass: the first step out of the wall is deep, and the
  // second one is thin, so the top of a civic slab is a heavy edge.
  cornice(ctx, bx, y, bz, w, d, 1.3);
  cornice(ctx, bx, y + 0.56, bz, w, d, 0.6);
  y = volume(ctx, bx, y + 0.84, bz, w * 0.72, Math.max(FLOOR * 1.4, total - y - 0.84), d * 0.72, true);
  // The stepped crown: two slabs, each smaller than the one under it.
  box(ctx, bx, y + 0.7, bz, w * 0.48, 1.4, d * 0.48);
  box(ctx, bx, y + 2.1, bz, w * 0.3, 1.4, d * 0.3);
  ctx.lights.push({ x: bx, y: y + 2.9, z: bz + d * 0.24, w: w * 0.4, h: 0.22, d: 0.24, color: NEON.sodium });
  return y;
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
  const t = 0.32;
  const h = 0.72;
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
  // The stair bulkhead: the one thing every roof in a city this dense carries,
  // and the corner it gives a flat slab. Its cap is placed from the same
  // offsets — a cap rolled separately lands beside its own box.
  const bx = x + inset(w);
  const bz = z + inset(d);
  box(ctx, bx, y + 1.7, bz, bw, 3.4, bd);
  box(ctx, bx, y + 3.5, bz, bw + 0.5, 0.26, bd + 0.5);
  // A louvre bank against it: three slats, so the plant has a face.
  if (rnd() < 0.5) {
    const lw = Math.min(w * 0.5, mix(rnd, 4, 7));
    const lx = x + inset(w);
    const lz = z + inset(d);
    box(ctx, lx, y + 1.2, lz, lw, 2.4, 2.2);
    for (let k = 0; k < 3; k += 1) box(ctx, lx, y + 0.6 + k * 0.8, lz + 1.16, lw * 0.92, 0.32, 0.2);
  }
  // A tank on legs.
  if (rnd() < 0.32) {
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
    box(ctx, tx, y + 4.5, tz, 3.8, 0.28, 3.8);
  }
  // A lattice mast: two posts, three cross arms and a light on top. At 405 m
  // this is most of what a small roof has to say for itself.
  if (rnd() < 0.32) {
    const mx = x + inset(w);
    const mz = z + inset(d);
    const mh = mix(rnd, 7, 14);
    for (const s2 of [-1, 1]) box(ctx, mx + s2 * 0.55, y + mh / 2, mz, 0.26, mh, 0.26);
    for (let k = 0; k < 3; k += 1) box(ctx, mx, y + mh * (0.42 + 0.26 * k), mz, 1.5, 0.18, 0.18);
    ctx.lights.push({ x: mx, y: y + mh + 0.3, z: mz, w: 0.5, h: 0.5, d: 0.5, color: NEON.magenta });
  }
  // A big roof carries a second cluster: on forty units of roof seen from 405 m
  // one bulkhead is a dot, and the eye reads the plane as empty.
  if (w * d > 620) {
    const cw2 = Math.min(6, w * 0.28);
    const cd2 = Math.min(5, d * 0.3);
    const x2 = x - inset(w) * 1.6;
    const z2 = z - inset(d) * 1.6;
    box(ctx, x2, y + 1.1, z2, cw2, 2.2, cd2);
    box(ctx, x2, y + 2.3, z2, cw2 * 0.5, 0.9, cd2 * 0.5);
  }
  // A gantry on the roofs big enough to have been built around: two legs and a
  // beam with a hoist, which is the silhouette a plant room cannot give.
  if (w * d > 520 && rnd() < 0.34) {
    const gx = x + inset(w);
    const gz = z + inset(d);
    const gh = mix(rnd, 3.2, 5);
    for (const s2 of [-1, 1]) box(ctx, gx + s2 * 2.4, y + gh / 2, gz, 0.34, gh, 0.34);
    box(ctx, gx, y + gh, gz, 5.4, 0.34, 0.4);
    box(ctx, gx + 1.4, y + gh - 1.1, gz, 0.14, 0.9, 0.14, { hang: true });
  }
};

/**
 * The lip on a terrace.
 *
 * A setback stack exposes every roof below its top one, and a bare terrace seen
 * from 405 m is a landing in the middle of a wall. One proud slab edge per
 * volume turns each of them into a roof.
 */
const deckLip = (ctx: Ctx, v: Volume) => {
  if (!ctx.detail) return;
  box(ctx, v.x, v.y + v.h / 2 + 0.16, v.z, v.w + 0.75, 0.32, v.d + 0.75);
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

/** A setback stack of plain volumes, inset at every step. */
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
    y = volume(ctx, x, y, z, w, h, d, p === parts - 1);
    if (p < parts - 1) {
      w = Math.max(5, w * mix(rnd, 0.54, 0.78));
      d = Math.max(5, d * mix(rnd, 0.58, 0.82));
      cornice(ctx, x, y, z, w, d, 0.45);
    }
  }
  return y;
};

/**
 * The street a wall has at its foot.
 *
 * At 2 m a wall needs a ground floor or the street has no layer of its own: the
 * last station found a slab meeting the pavement nowhere. This is that layer,
 * built once and used by the avenue's frontage, by the towers round the plaza
 * and by anything else the descent stands beside. Solid props are merged into
 * the building's own geometry, the lit bands go into the `shop` instanced array
 * and the kerb into `lights`, so the whole district's street level costs no
 * extra draw call.
 *
 * `face` is the wall plane in building-local x, `ry` the yaw that points that
 * face at the street, `run` the length of frontage along the wall, `ceiling`
 * how far up that wall is still there — a spire's plinth steps in above three
 * units, and a blade sign bolted to the air is a bug, not a detail.
 */
const streetFront = (
  ctx: Ctx,
  rnd: () => number,
  bx: number,
  bz: number,
  face: number,
  ry: number,
  run: number,
  ceiling = Infinity
) => {
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const solid = (lx: number, y: number, lz: number, w: number, h: number, d: number) => {
    ctx.pieces.push({ x: bx + lx * cy - lz * sy, y, z: bz + lx * sy + lz * cy, w, h, d, ry });
  };
  const lit = (lx: number, y: number, lz: number, w: number, h: number, d: number, color: string) => {
    ctx.shop.push({ x: bx + lx * cy - lz * sy, y, z: bz + lx * sy + lz * cy, w, h, d, ry, color });
  };
  const ink = [NEON.sodium, NEON.cyan, NEON.acid];
  const n = Math.max(3, Math.round(run / SHOP_BAY));
  const step = run / n;
  for (let i = 0; i < n; i += 1) {
    const lz = -run / 2 + step * (i + 0.5);
    const pane = step * 0.76;
    // The window, its head line and the fascia over it: three values abutting,
    // never one glowing rectangle.
    lit(face + 0.14, 1.12, lz, 0.1, 0.5, pane, i % 3 === 1 ? NEON.paper : NEON.sodium);
    lit(face + 0.14, 1.68, lz, 0.1, 0.09, pane + 0.24, NEON.sodium);
    solid(face + 0.26, 2.1, lz, 0.64, 0.36, step * 0.98);
    // A blade sign on its bracket every third bay. It hangs over the pavement,
    // which is the depth the street was missing at 47 m as much as at 2 m.
    if (i % 3 === 1 && ceiling > 4.7) {
      solid(face + 0.52, 3.74, lz, 1.1, 0.1, 0.16);
      lit(face + 0.95, 3.3, lz, 0.66, 1.7, 0.12, ink[i % ink.length]);
    }
    // An awning over the glass, with a valance and a lit under-edge.
    if (rnd() < 0.45) {
      solid(face + 0.58, 2.66, lz, 1.3, 0.12, step * 0.9);
      solid(face + 1.2, 2.78, lz, 0.22, 0.3, step * 0.9);
      lit(face + 0.96, 2.6, lz, 0.42, 0.05, step * 0.84, NEON.sodium);
    }
    // A shutter half down, and the light that leaks out under it. Some shops
    // are shut at midnight; that is the difference between a street and a wall
    // of lit bands.
    if (i % 6 === 2) {
      solid(face + 0.04, 1.62, lz, 0.24, 1.1, step * 0.8);
      lit(face + 0.24, 0.46, lz, 0.1, 0.82, step * 0.68, NEON.sodium);
    }
    // A doorway every fifth bay: a step, two jambs, a lintel and a lamp, so
    // there is something at a person's own height to walk up to.
    if (i % 5 === 3) {
      lit(face + 0.07, 0.98, lz, 0.1, 1.86, 0.92, NEON.sodium);
      solid(face + 0.12, 1.18, lz - 0.66, 0.22, 2.3, 0.18);
      solid(face + 0.12, 1.18, lz + 0.66, 0.22, 2.3, 0.18);
      solid(face + 0.44, 0.1, lz, 1.1, 0.2, 1.6);
      solid(face + 0.32, 2.44, lz, 0.72, 0.28, 1.86);
      lit(face + 0.28, 2.68, lz, 0.12, 0.26, 0.44, NEON.paper);
    }
  }
  // The wall's own kit: a standpipe, a duct run, two boxes over the pavement.
  const kit = -run / 2 + run * mix(rnd, 0.12, 0.88);
  if (ceiling > 4.5) solid(face + 0.2, 2.1, kit, 0.3, 4.2, 0.34);
  if (ceiling > 7.4) {
    solid(face + 0.28, 3.4, kit - 2.4, 0.46, 6.8, 0.46);
    solid(face + 0.22, 4.6, kit + 1.7, 0.52, 0.48, 0.64);
    solid(face + 0.2, 6.3, kit + 1.6, 0.42, 0.42, 0.58);
  }
  // The kerb, two metres off the wall, and its lit top. This is the line the
  // plan is read by at two kilometres: a net of sodium between dark blocks.
  solid(face + 2.0, 0.1, 0, 0.5, 0.2, run * 0.98);
  ctx.lights.push({
    x: bx + (face + 2.0) * cy,
    y: 0.22,
    z: bz + (face + 2.0) * sy,
    w: Math.abs(cy) > 0.5 ? 0.16 : run * 0.92,
    h: 0.06,
    d: Math.abs(cy) > 0.5 ? run * 0.92 : 0.16,
    ry,
    color: NEON.sodium
  });
};

/** A fire escape: landings, rails and a flight, the one thing on a residential
 *  wall that is pure silhouette. */
const fireEscape = (ctx: Ctx, bx: number, bz: number, face: number, ry: number, lz: number, from: number, to: number) => {
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const put = (y: number, lx: number, w: number, h: number, d: number, zz: number) =>
    ctx.pieces.push({ x: bx + lx * cy - zz * sy, y, z: bz + lx * sy + zz * cy, w, h, d, ry });
  const levels = Math.max(2, Math.min(4, Math.round((to - from) / (FLOOR * 3))));
  for (let k = 0; k < levels; k += 1) {
    const y = from + FLOOR * 2.4 + k * ((to - from - FLOOR * 2.4) / levels);
    put(y, face + 0.75, 1.5, 0.1, 3.2, lz);
    put(y + 0.42, face + 1.48, 0.1, 0.86, 3.2, lz);
    put(y + 0.14, face + 0.7, 1.0, 0.08, 2.2, lz + 1.5);
  }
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
  // The board itself is a dark panel, not a field of ink. A screen indoors at
  // night is mostly dark with content on it; one plate of full-strength cyan at
  // four hundred metres was the brightest object on the skyline and read as a
  // pasted rectangle.
  ctx.signs.push({ x: top.x, y: top.y, z: z + 0.2, w, h: hh, d: 0.3, color: mixHex(VALUES.K0, ink, 0.16) });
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
      const on = b.wash ? rnd() > 0.42 : rnd() < 0.46;
      // A cell dims the way a lit panel does behind glass: most of the field is
      // the ink cut with the void, and only a few cells carry it at full
      // strength. A board that is 84% full-strength cyan merges into one slab of
      // colour at four hundred metres, which is what made a row of them read as
      // pasted rectangles along the skyline.
      const cell = on ? (rnd() < 0.1 ? NEON.paper : rnd() < 0.55 ? b.ink : mixHex(b.ink, VALUES.K0, 0.42)) : VALUES.K0;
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
  const ink = rnd() < 0.55 ? mixHex(NEON.magenta, VALUES.K0, 0.3) : NEON.sodium;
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

/** Route a mass to its character's own builder. */
const buildCharacter = (
  ctx: Ctx,
  rnd: () => number,
  character: Character,
  bx: number,
  bz: number,
  total: number,
  foot: [number, number]
) => {
  if (character === "commercial") return officeTower(ctx, rnd, bx, bz, total, foot);
  if (character === "civic") return civicSlab(ctx, rnd, bx, bz, total, foot);
  return housingBlock(ctx, rnd, bx, bz, total, foot);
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
      let charChosen: Character;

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
        charChosen = tower.kind === "monolith" || tower.kind === "spire" ? "civic" : "commercial";
      } else if (cx === 4 || cx === 5) {
        // The avenue's wall. 34-42 wide holds the inner face 7-11 units off the
        // descent's line, so the 47 m station still looks down a canyon rather
        // than into a wall, and the tall commercial face keeps the corridor's
        // height where the station expects it.
        charChosen = rnd() < 0.72 ? "commercial" : "residential";
        const foot: [number, number] = [mix(rnd, 34, 42), mix(rnd, 34, 46)];
        h = buildCharacter(ctx, rnd, charChosen, bx, bz, charChosen === "commercial" ? mix(rnd, 34, 58) : mix(rnd, 20, 30), foot);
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
          const kind = kinds[Math.floor(rnd() * kinds.length) % kinds.length];
          buildArchetype(ctx, rnd, kind, bx, bz, total, w, d);
          h = total;
          tier = "tower";
          charChosen = kind === "spire" ? "civic" : "commercial";
        } else {
          // Three characters, chosen before the mass is cut, so the geometry
          // and the window grammar are the same decision: a shaft for the
          // offices, a block for the housing, a wide low slab for the civic.
          const pick = rnd();
          charChosen = pick < (behind ? 0.45 : 0.32) ? "commercial" : pick < 0.9 ? "residential" : "civic";
          const foot: [number, number] =
            charChosen === "civic" ? [mix(rnd, 44, 62), mix(rnd, 40, 56)] : [mix(rnd, 30, 48), mix(rnd, 30, 50)];
          const g = Math.min(charChosen === "commercial" ? 1.3 : 1.15, gain(bx, bz));
          const total =
            (charChosen === "commercial" ? mix(rnd, 30, 74) : charChosen === "residential" ? mix(rnd, 12, 26) : mix(rnd, 11, 22)) * g;
          h = buildCharacter(ctx, rnd, charChosen, bx, bz, total, foot);
          tier = charChosen === "commercial" && total > 46 ? "tower" : "mid";
          if (ctx.detail && charChosen === "commercial" && rnd() < 0.22) {
            // Service kit: a duct run and its gantry on a fifth of the shafts.
            box(ctx, bx + foot[0] * 0.24, h * 0.55, bz + foot[1] * 0.24, 1.4, h * 0.9, 1.4);
            box(ctx, bx + foot[0] * 0.24, h * 0.55, bz + foot[1] * 0.24, 2.4, 0.4, 2.4);
          }
          if (total > 12 && rnd() < 0.55) {
            const options = CROWNS.filter((c) => c !== lastCrown);
            const kind = options[Math.floor(rnd() * options.length) % options.length];
            crown(ctx, kind, bx, h, bz, foot[0] * 0.6, foot[1] * 0.6, rnd);
            lastCrown = kind;
          } else if (rnd() < 0.5) {
            lastCrown = "mast";
          }
        }
      }

      // The street layer: the avenue's frontage, and any tower whose foot the
      // last station looks at across the plaza. One face each — a back alley
      // nobody stands in is geometry nobody reads.
      if (ctx.detail && ctx.volumes.length) {
        const base = ctx.volumes[0];
        if (cx === 4 || cx === 5) {
          const ry = cx === 4 ? 0 : Math.PI;
          streetFront(ctx, rnd, base.x, base.z, base.w / 2, ry, base.d * 0.94, base.h);
          if (cz === 12 || cz === 13) fireEscape(ctx, base.x, base.z, base.w / 2, ry, -base.d * 0.28, 2.6, h * 0.72);
        } else if (Math.hypot(bx - PLAZA.x, bz - PLAZA.z) < PLAZA.ring + 70) {
          // The face toward the circle, along the avenue's own axis: the geometry
          // review reads footprints as axis-aligned bounds, and a street layer a
          // few degrees off its wall reads there as unsupported props.
          const ry = PLAZA.x - bx > 0 ? 0 : Math.PI;
          streetFront(ctx, rnd, base.x, base.z, base.w / 2, ry, base.d * 0.72, base.h);
        }
      }

      // Every terrace under the top volume gets its own lip, so a setback reads
      // as a roof and not as a landing in the middle of a wall.
      for (const v of ctx.volumes) if (!v.top && v.h > 6) deckLip(ctx, v);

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
              // A tower's ink is picked by its position, and a position is a
              // float: an unfloored index lands between two inks and reads
              // `undefined`, which is a NaN instance colour on the board.
              ink: tower ? TOWER_INKS[Math.floor(Math.abs(tower.x + tower.z)) % 3] : SIGN_INKS[0],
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
      const char = charChosen;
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
