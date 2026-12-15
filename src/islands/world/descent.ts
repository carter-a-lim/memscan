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
