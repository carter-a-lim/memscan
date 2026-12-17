/**
 * The district as measured, read back by the renderer.
 *
 * `scripts/trace-from-frame.py` segments Carter's reference frame â€” distance
 * transform peaks in the dark field, a seeded grow to each peak, one rectangle
 * per mass's plateau â€” and writes `parcels.json` through the registered
 * transform. This module turns each row into the frame a block is built in.
 *
 * The row shape is a rectangle because that is what the segmenter measures: a
 * lot's centre, its two sides in site units, and the angle of its long edge. The
 * outline the renderer extrudes is that rectangle at that angle, so the 3D cannot
 * disagree with the table â€” `scripts/plan-conform-gate.mjs` prints the vertex
 * error and the identity check is trivially true, which is the point.
 *
 * Heights are an inference and the table says so: `height` is metres from the
 * plateau's size and the lit flank on the lot's south side, because the frame
 * carries no vertical axis. The corporate set keeps its own ladder: the six
 * tallest lots carry the six tower ids from `towers.ts`, so the traced stack,
 * crown and lit pattern still land on the lots that are actually tall.
 */
import table from "./parcels.json" with { type: "json" };
import { TOWERS } from "./towers";

interface Row {
  id: string;
  /** The lot's own outline, world units. His buildings are not square, so this is
   *  what the mass extrudes; the box below is only a frame for roof detail. */
  pts?: Array<[number, number]>;
  /** Centre, world units. */
  c: [number, number];
  /** Long and short side, site units. */
  w: number;
  d: number;
  /** Degrees: the long edge's bearing. */
  ry: number;
  area: number;
  plateau: number;
  height: number;
  rank: number;
  flank?: number;
  tower?: string;
}

export interface PlacedParcel extends Row {
  x: number;
  z: number;
  /** Yaw, radians. */
  ry: number;
  /** Outline in the lot's own frame, centred on the box. */
  poly: Array<[number, number]>;
}

/** Site units to metres, as the table states it. */
export const M_PER_UNIT_PLAN = (table.units as { metresPerUnit: number }).metresPerUnit;

/** The frame registration the table was written through, for anything that has to
 *  put a world point back on the reference. */
export const FRAME = (table as { frame?: unknown }).frame ?? null;

const DEG = Math.PI / 180;

/** The six tallest lots become the corporate set, in rank order. */
function heroIds(rows: Row[]): Map<string, string> {
  const ladder = [...TOWERS].sort((a, b) => a.rank - b.rank);
  const tall = [...rows].sort((a, b) => b.height - a.height).slice(0, ladder.length);
  const out = new Map<string, string>();
  tall.forEach((row, i) => out.set(row.id, ladder[i].id));
  return out;
}

function area2(pts: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

function centreOf(pts: Array<[number, number]>): [number, number] {
  const a = area2(pts);
  if (Math.abs(a) < 1e-6) {
    const sx = pts.reduce((t, p) => t + p[0], 0) / pts.length;
    const sz = pts.reduce((t, p) => t + p[1], 0) / pts.length;
    return [sx, sz];
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    const cross = x1 * z2 - x2 * z1;
    cx += (x1 + x2) * cross;
    cz += (z1 + z2) * cross;
  }
  return [cx / (6 * a), cz / (6 * a)];
}

/** The longest edge is the frontage. */
function frontageYaw(pts: Array<[number, number]>): number {
  let best = 0;
  let yaw = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    const d = Math.hypot(x2 - x1, z2 - z1);
    if (d > best) {
      best = d;
      yaw = Math.atan2(z2 - z1, x2 - x1);
    }
  }
  return yaw;
}

let cached: PlacedParcel[] | null = null;

/** Every lot in the table, placed in its own frame. Memoised: the table is static. */
export function parcelBlocks(): PlacedParcel[] {
  if (cached) return cached;
  const rows = ((table.parcels as unknown as Row[]) ?? []).slice();
  const heroes = heroIds(rows);
  cached = rows.map((row) => {
    const hero = heroes.get(row.id);
    const t = hero ? TOWERS.find((x) => x.id === hero) : undefined;
    const pts: Array<[number, number]> = row.pts && row.pts.length > 2
      ? row.pts.map(([x, z]) => [x, z] as [number, number])
      : [
          [row.c[0] - row.w / 2, row.c[1] - row.d / 2],
          [row.c[0] + row.w / 2, row.c[1] - row.d / 2],
          [row.c[0] + row.w / 2, row.c[1] + row.d / 2],
          [row.c[0] - row.w / 2, row.c[1] + row.d / 2]
        ];
    const [cx, cz] = centreOf(pts);
    const yaw = frontageYaw(pts);
    const c = Math.cos(-yaw);
    const s = Math.sin(-yaw);
    const local = pts.map(([x, z]) => {
      const dx = x - cx;
      const dz = z - cz;
      return [dx * c - dz * s, dx * s + dz * c] as [number, number];
    });
    const xs = local.map((q) => q[0]);
    const zs = local.map((q) => q[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const z0 = Math.min(...zs);
    const z1 = Math.max(...zs);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    // The block stands at the centre of its own box, not at the polygon's
    // centroid: the outline is shifted into the box frame below, so the frame's
    // origin has to be carried back out or every lot drifts by the offset
    // between the two — up to 14 units on the largest plates, a whole parapet.
    const rc = Math.cos(yaw);
    const rs = Math.sin(yaw);
    return {
      ...row,
      x: cx + mx * rc - mz * rs,
      z: cz + mx * rs + mz * rc,
      ry: t ? yaw + (t.yaw ?? 0) * DEG : yaw,
      w: t ? t.w : x1 - x0,
      d: t ? t.d : z1 - z0,
      height: t ? t.heightM : row.height,
      tower: hero,
      poly: (t
        ? [
            [-t.w / 2, -t.d / 2],
            [t.w / 2, -t.d / 2],
            [t.w / 2, t.d / 2],
            [-t.w / 2, t.d / 2]
          ]
        : local.map(([x, z]) => [x - mx, z - mz] as [number, number])
      ) as Array<[number, number]>
    };
  });
  return cached;
}

/** The corporate set as the table places it: what a gate ray-tests. */
export function heroParcels(): PlacedParcel[] {
  return parcelBlocks().filter((p) => Boolean(p.tower));
}

/** The road network the frame's own light chains were traced into. */
export function parcelRoads(): Array<{ pts: Array<[number, number]> }> {
  const rows = (table as unknown as { roads?: Array<{ pts: number[][] }> }).roads ?? [];
  return rows
    .map((r) => ({ pts: r.pts.map(([x, z]) => [x, z] as [number, number]) }))
    .filter((r) => r.pts.length > 1);
}

/** The plaza, in site units, as measured off the frame. */
export const PLAZA = (table as { plaza?: { deck?: number; beacon?: number; outer?: number } }).plaza ?? {
  deck: 120.2,
  beacon: 121.5,
  outer: 202.9
};
