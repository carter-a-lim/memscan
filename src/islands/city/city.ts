import {
  BLOCKS,
  CREEK_Z,
  END_BLOCK,
  GRID,
  HERO_CLEAR,
  HERO_STREET_LINE,
  ROAD,
  SEED,
  clamp,
  mulberry32,
  roadCenter
} from "./config";

export interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
}

const SLOTS: Array<[number, number]> = [
  [-3.6, -3.6],
  [3.6, -3.6],
  [-3.6, 3.6],
  [3.6, 3.6]
];

/** The block the mission stands in, kept clear of generated buildings. */
const MISSION = { x: 40, z: -78, pad: 15 };

function nearMission(x: number, z: number) {
  return Math.hypot(x - MISSION.x, z - MISSION.z) < MISSION.pad;
}

/** The hero street and its landing are composed by hand, not generated. */
function inHeroClear(x: number, z: number, w: number, d: number) {
  return (
    x + w / 2 > HERO_CLEAR.x0 &&
    x - w / 2 < HERO_CLEAR.x1 &&
    z + d / 2 > HERO_CLEAR.z0 &&
    z - d / 2 < HERO_CLEAR.z1
  );
}

/**
 * A downtown grid on a 22 unit pitch with 7 unit streets, denser and taller
 * toward the centre, with the mission's block left open. Seeded, so the city
 * is identical on every load.
 */
const cache = new Map<number, Block[]>();

export function buildCity(seed = SEED): Block[] {
  const hit = cache.get(seed);
  if (hit) return hit;
  const lower = mulberry32(seed);
  const blockCentre = (ROAD + GRID) / 2;
  const out: Block[] = [];

  for (let gx = -BLOCKS; gx <= BLOCKS; gx += 1) {
    for (let gz = -BLOCKS; gz <= BLOCKS; gz += 1) {
      const cx = gx * GRID + blockCentre;
      const cz = gz * GRID + blockCentre;
      const dist = Math.hypot(cx, cz);
      if (dist > 470) continue;

      const dt = clamp(1 - dist / 250);
      const far = clamp((dist - 210) / 240);
      const mega = dt > 0.55 && lower() < 0.5;

      if (mega) {
        const w = 10.6 + lower() * 3.4;
        const d = 10.6 + lower() * 3.4;
        const h = 26 + Math.pow(dt, 1.3) * (30 + lower() * 46);
        const bx = cx + (lower() - 0.5) * 1.2;
        const bz = cz + (lower() - 0.5) * 1.2;
        if (!nearMission(bx, bz) && !inHeroClear(bx, bz, w, d)) {
          out.push({ x: bx, z: bz, w, d, h });
        }
        continue;
      }

      let made = 0;
      for (const [sx, sz] of SLOTS) {
        if (lower() > 0.47 - far * 0.36) continue;
        const x = cx + sx + (lower() - 0.5) * 0.7;
        const z = cz + sz + (lower() - 0.5) * 0.7;
        const w = 4.6 + lower() * 2.4;
        const d = 4.6 + lower() * 2.4;
        const h = 6 + lower() * 8 + Math.pow(dt, 1.7) * (14 + lower() * 40);
        if (nearMission(x, z) || inHeroClear(x, z, w, d)) continue;
        out.push({ x, z, w, d, h });
        made += 1;
      }

      if (made === 0) {
        const h = 7 + lower() * 9 + Math.pow(dt, 1.7) * (12 + lower() * 32);
        const w = 7.4 + lower() * 2.2;
        const d = 7.4 + lower() * 2.2;
        if (!nearMission(cx, cz) && !inHeroClear(cx, cz, w, d)) {
          out.push({ x: cx, z: cz, w, d, h });
        }
      }
    }
  }

  // The landing is composed rather than generated: a left wall, a right row and
  // the back wall the lit window is cut into.
  out.push(
    { x: -11, z: -6, w: 13, d: 34, h: 28 },
    { x: -9, z: 20, w: 10, d: 12, h: 19 },
    { x: 18.5, z: 10, w: 11, d: 16, h: 16 },
    { x: 19, z: -12, w: 12, d: 18, h: 22 },
    { ...END_BLOCK }
  );

  const result = out.slice(0, 1500);
  cache.set(seed, result);
  return result;
}

/** The creek replaces one cross street. Traffic skips it. */
export function onCreek(line: number) {
  return Math.abs(line - CREEK_Z) < 4;
}

export interface TrafficLane {
  axis: 0 | 1;
  line: number;
  dir: 1 | -1;
  lane: number;
}

export function buildLanes(seed = SEED): TrafficLane[] {
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const lanes: TrafficLane[] = [];
  const lines: number[] = [];
  for (let i = -BLOCKS; i <= BLOCKS; i += 1) lines.push(roadCenter(i));

  for (const line of lines) {
    for (const axis of [0, 1] as const) {
      if (axis === 1 && onCreek(line)) continue;
      if (axis === 0 && Math.abs(line - HERO_STREET_LINE) < 0.5) continue;
      for (const dir of [1, -1] as const) {
        lanes.push({
          axis,
          line,
          dir,
          lane: dir * (axis === 0 ? 1.62 : -1.62) + (rnd() - 0.5) * 0.16
        });
      }
    }
  }
  return lanes;
}

