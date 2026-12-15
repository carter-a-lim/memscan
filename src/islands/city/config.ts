// City dimensions, the descent curve, and the palette. Everything that the
// HUD prints is computed from these numbers or from the renderer.

export const GRID = 22;
export const ROAD = 7;
export const BLOCKS = 20;

export const CITY_HALF = (BLOCKS + 1) * GRID;
export const PLANE = 1500;

export const ORBIT_ALT = 2000;
export const STREET_ALT = 2.3;

// The descent lands in the street, left of centre, facing the end of the block:
// a lit window at eye height. The window is right of the vanishing point so the
// panel never sits on it.
export const STREET_X = 1.2;
export const STREET_Z = 4.0;
export const END_Z = -22;
export const END_BLOCK = { x: 6, z: -29, w: 34, d: 14, h: 13 };
export const WINDOW_X = 9.2;
export const WINDOW_Y = 3.5;
export const WINDOW_Z = END_Z + 0.06;
export const LOOK_END = { x: WINDOW_X - 4.4, y: WINDOW_Y + 0.1, z: END_Z };
export const APPROACH_Z = -4.6;
export const HERO_STREET_LINE = ROAD / 2;
export const HERO_CLEAR = { x0: -4, x1: 12, z0: -30, z1: 14 };

export const SEED = 0x4d454d53;

export const FOG_COLOR = 0x1d0a16;
export const FOG_ORBIT = 0x3d1a14;
export const FOG_FAR = 0.00062;
export const FOG_STREET = 0.0024;

export const CARS_DESKTOP = 440;
export const CARS_MOBILE = 350;
export const RAIN_COUNT = 1600;

export const CREEK_Z = -62.5;
export const TRESTLE_Z = -44;

export const PALETTE = {
  void: "#05020a",
  paper: "#efebe4",
  acid: "#fcee0a",
  magenta: "#ff2a6d",
  cyan: "#00e5ff",
  sodium: "#ff9a3d"
} as const;

export const PROJECTS = [
  { name: "VOCAVIEW", color: PALETTE.acid },
  { name: "MUSTANG MARKET", color: PALETTE.cyan },
  { name: "CAMPUSCOMPASS", color: PALETTE.magenta },
  { name: "MINI-PEKKA", color: PALETTE.sodium },
  { name: "SIDEQUEST", color: PALETTE.acid }
] as const;

export function clamp(v: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, v));
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function roadCenter(i: number) {
  return i * GRID + ROAD / 2;
}

export function roadIndexes() {
  const out: number[] = [];
  for (let i = -BLOCKS; i <= BLOCKS; i += 1) out.push(i);
  return out;
}

/** Altitude in metres for a scroll value 0..1. Four phases, log spaced. */
// The rooftop band (about 150 m down to 40 m) is the weakest image in the
// descent — a field of flat slabs — so it gets less scroll than it had, and the
// last forty metres, where the street reads, get more.
const ALT_KEYS: Array<[number, number]> = [
  [0, 2000],
  [0.15, 1760],
  [0.28, 880],
  [0.4, 210],
  [0.52, 86],
  [0.62, 40],
  [0.74, 14],
  [1, 2.3]
];

export function altitudeAt(k: number) {
  const t = clamp(k);
  for (let i = 1; i < ALT_KEYS.length; i += 1) {
    const [k1, y1] = ALT_KEYS[i];
    if (t <= k1) {
      const [k0, y0] = ALT_KEYS[i - 1];
      const f = (t - k0) / (k1 - k0 || 1);
      return Math.exp(lerp(Math.log(y0), Math.log(y1), f));
    }
  }
  return ALT_KEYS[ALT_KEYS.length - 1][1];
}

/** FOV opens from a long lens at orbit to a wide lens on the street. */
export function fovAt(k: number) {
  return 20 + 42 * smoothstep(0.12, 0.62, k);
}

export function fogAt(y: number) {
  return FOG_FAR + (FOG_STREET - FOG_FAR) * Math.pow(1 - clamp(y / ORBIT_ALT), 1.6);
}

export const isMobile = () =>
  typeof window !== "undefined" && window.matchMedia("(max-width: 720px)").matches;
