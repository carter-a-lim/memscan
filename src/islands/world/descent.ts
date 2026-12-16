/**
 * The descent curve. Unchanged from the shipped build: the scroll-to-camera
 * mapping is the product, so the numbers here are the ones the HUD has always
 * printed. The only thing that moved is what the camera looks at.
 */

export const ORBIT_ALT = 2000;
export const STREET_ALT = 2.3;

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

/** Altitude in metres for a scroll value 0..1, log spaced between the keys. */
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

/** Phones get the cheaper pixel ratio; the composition is the same. */
export const isMobile = () =>
  typeof window !== "undefined" && window.matchMedia("(max-width: 720px)").matches;

/**
 * The camera's ground track.
 *
 * The descent does not fall straight down: it dives *forward* down the avenue
 * that enters the plaza, so the last stations stand at the circle's rim rather
 * than a kilometre short of it. Keyed on the same log-altitude axis as the
 * pitch, so the two curves never disagree about where the camera is.
 */
const Z_KEYS: Array<[number, number]> = [
  [2000, 0],
  [880, -160],
  [380, -600],
  [86, -710],
  [47, -730],
  [14, -770],
  [2.3, -782]
];

export function travelAt(alt: number): number {
  const a = Math.max(2.3, Math.min(2000, alt));
  for (let i = 1; i < Z_KEYS.length; i += 1) {
    const [hiAlt, hiZ] = Z_KEYS[i - 1];
    const [loAlt, loZ] = Z_KEYS[i];
    if (a <= hiAlt && a >= loAlt) {
      const t = Math.log(a / loAlt) / Math.log(hiAlt / loAlt);
      return loZ + (hiZ - loZ) * t;
    }
  }
  return Z_KEYS[Z_KEYS.length - 1][1];
}
