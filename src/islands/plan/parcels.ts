/**

 * The district as measured, read back by the renderer.

 *

 * `scripts/trace-from-frame.py` segments Carter's reference frame — distance

 * transform peaks in the dark field, a seeded grow to each peak, one rectangle

 * per mass's plateau — and writes `parcels.json` through the registered

 * transform. This module turns each row into the frame a block is built in.

 *

 * The row shape is a rectangle because that is what the segmenter measures: a

 * lot's centre, its two sides in site units, and the angle of its long edge. The

 * outline the renderer extrudes is that rectangle at that angle, so the 3D cannot

 * disagree with the table — `scripts/plan-conform-gate.mjs` prints the vertex

 * error and the identity check is trivially true, which is the point.

 *

 * Heights are an inference and the table says so: `height` is metres from the

 * plateau's size and the lit flank on the lot's south side, because the frame

 * carries no vertical axis. The corporate set keeps its own ladder: the six

 * tallest lots carry the six tower ids from `towers.ts`, so the traced stack,

 * crown and lit pattern still land on the lots that are actually tall.

 */

import table from "./parcels.json" with { type: "json" };

import { withBase } from "../../lib/url";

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



/** The packed file carries each row as `[id, height, outline]`; older tables carried objects. */
const asRow = (raw: unknown): Row => {
  if (Array.isArray(raw)) return { id: String(raw[0]), height: Number(raw[1]), pts: raw[2] } as unknown as Row;
  return raw as Row;
};

let cached: PlacedParcel[] | null = null;



/** Every lot in the table, placed in its own frame. Memoised: the table is static. */

export function parcelBlocks(): PlacedParcel[] {

  if (cached) return cached;

  const rows = ((table.parcels as unknown[]) ?? []).map(asRow);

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



/** One line of the network the street layer draws. */

export interface RoadLine {

  pts: Array<[number, number]>;

  /** Full width across the street, site units. Missing means the plan's own. */

  width?: number;

}



/** The road network the frame's own light chains were traced into. */

export function parcelRoads(): RoadLine[] {

  const rows = (table as unknown as { roads?: Array<{ pts: number[][] }> }).roads ?? [];

  return rows

    .map((r) => ({ pts: r.pts.map(([x, z]) => [x, z] as [number, number]) }))

    .filter((r) => r.pts.length > 1);

}



/**

 * The gap network: the streets that fall out of the blocks' own distance

 * transform, rather than the chains traced off the frame's light.

 *

 * Three CDPR-derived payloads are git-ignored, so they are fetched rather than

 * imported — a build must not depend on a file that can be absent: the

 * centreline network, the class and name carried onto each polyline, and the

 * reference's own class table, which is where the width comes from.

 *

 * The width is not the gap. Measured kerb to kerb, the derived network reads

 * 30.8 m against a reference carriageway of 16-22 m: a drawn road takes its

 * width from its street class, and the rest of the gap is pavement. Centrelines

 * are used exactly as derived, never moved.

 */

export const GAPS_FILE = withBase("/trace/streets-derived.json");

export const GAPS_NAMES_FILE = withBase("/trace/streets-named.json");

export const NCN_MAP_FILE = withBase("/trace/ncn-map.json");



interface GapLine {

  /** Polyline points, map units: the same frame and scale as the plan. */

  p?: number[][];

  /** Measured half-width of the gap, map units. The fallback, not the width. */

  hw?: number;

}



interface GapName {

  /** 1-based index into the payload's own `polylines`. */

  id?: number;

  /** Street class, as `ncn-map.json` spells it. Absent on most polylines. */

  k?: string | null;

}



interface MapClass {

  /** Every stroke width the SVG draws this class at, metres. */

  widths_m?: number[];

}



interface RefMap {

  classTable?: Record<string, MapClass>;

  roads?: Array<{ k?: string }>;

}



export interface GapLoad {

  ok: boolean;

  /** Streets the network kept. */

  streets: number;

  /** Segments those streets are drawn as: one strip each. */

  segments: number;

  /** Streets whose width came from their class, and streets on the default. */

  classed: number;

  defaulted: number;

  /** The default carriageway, metres: the reference's own median. */

  defaultM: number;

  /** Rendered widths over the segments, metres. */

  median: number;

  p10: number;

  p90: number;

  /** Where the widths came from: the class table, or the gaps as a fallback. */

  widthSource: "class" | "gap";

  /** What went wrong, when `ok` is false. */

  why: string;

}



let gaps: RoadLine[] | null = null;



/** The gap network, or nothing until `loadGapRoads` has run. */

export function gapRoads(): RoadLine[] {

  return gaps ?? [];

}



const median = (xs: number[]): number => {

  if (!xs.length) return NaN;

  const s = [...xs].sort((a, b) => a - b);

  const m = s.length >> 1;

  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;

};



const percentile = (xs: number[], p: number): number => {

  if (!xs.length) return NaN;

  const s = [...xs].sort((a, b) => a - b);

  const at = (s.length - 1) * p;

  const i = Math.floor(at);

  return i + 1 < s.length ? s[i] + (s[i + 1] - s[i]) * (at - i) : s[i];

};



/**

 * Each class's median carriageway, metres, and the reference's median across all

 * of its ways — the table the drawn width is read from.

 */

function referenceWidths(map: RefMap): { byClass: Map<string, number>; medianM: number } {

  const byClass = new Map<string, number>();

  for (const [k, v] of Object.entries(map.classTable ?? {})) {

    const w = median((v.widths_m ?? []).filter((x) => Number.isFinite(x) && x > 0));

    if (Number.isFinite(w)) byClass.set(k, w);

  }

  const all = (map.roads ?? [])

    .map((r) => byClass.get(r.k ?? "") ?? NaN)

    .filter((w) => Number.isFinite(w));

  return { byClass, medianM: median(all) };

}



async function fetchJson<T>(file: string): Promise<T | null> {

  try {

    const res = await fetch(file, { cache: "no-store" });

    if (!res.ok) return null;

    return (await res.json()) as T;

  } catch {

    return null;

  }

}



export async function loadGapRoads(): Promise<GapLoad> {

  const none = (why: string): GapLoad => ({

    ok: false,

    streets: 0,

    segments: 0,

    classed: 0,

    defaulted: 0,

    defaultM: NaN,

    median: NaN,

    p10: NaN,

    p90: NaN,

    widthSource: "class",

    why

  });



  const derived = await fetchJson<{ polylines?: GapLine[] }>(GAPS_FILE);

  if (!derived?.polylines?.length) return none(`${GAPS_FILE} is not there or carries no polyline`);



  const names = await fetchJson<{ streets?: GapName[] }>(GAPS_NAMES_FILE);

  const klass = new Map<number, string>();

  for (const row of names?.streets ?? []) {

    if (typeof row.id === "number" && row.k) klass.set(row.id, row.k);

  }



  const ref = await fetchJson<RefMap>(NCN_MAP_FILE);

  const table = ref ? referenceWidths(ref) : null;

  const fallback = table ? table.medianM / M_PER_UNIT_PLAN : NaN;



  const out: RoadLine[] = [];

  const widths: number[] = [];

  let classed = 0;

  let defaulted = 0;

  derived.polylines.forEach((row, i) => {

    const pts = (row.p ?? []).filter(

      (q) => Array.isArray(q) && q.length >= 2 && Number.isFinite(q[0]) && Number.isFinite(q[1])

    );

    if (pts.length < 2) return;

    const k = klass.get(i + 1);

    const byClass = k && table ? table.byClass.get(k) : undefined;

    let width: number;

    if (byClass) {

      width = byClass / M_PER_UNIT_PLAN;

      classed += 1;

    } else {

      const gap = Number(row.hw);

      width = Number.isFinite(fallback) ? fallback : gap > 0 ? gap * 2 : NaN;

      defaulted += 1;

    }

    if (!Number.isFinite(width) || width <= 0) return;

    out.push({ pts: pts.map(([x, z]) => [x, z] as [number, number]), width });

    for (let s = 1; s < pts.length; s += 1) widths.push(width * M_PER_UNIT_PLAN);

  });

  if (!out.length) return none(`${GAPS_FILE} carries no street with two points`);

  gaps = out;

  return {

    ok: true,

    streets: out.length,

    segments: out.reduce((n, r) => n + r.pts.length - 1, 0),

    classed,

    defaulted,

    defaultM: Number.isFinite(fallback) ? fallback * M_PER_UNIT_PLAN : NaN,

    median: median(widths),

    p10: percentile(widths, 0.1),

    p90: percentile(widths, 0.9),

    widthSource: table ? "class" : "gap",

    why: ""

  };

}

/** The plaza, in site units, as measured off the frame. */

export const PLAZA = (table as { plaza?: { deck?: number; beacon?: number; outer?: number } }).plaza ?? {

  deck: 120.2,

  beacon: 121.5,

  outer: 202.9

};

