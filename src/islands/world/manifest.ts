/**
 * The layer manifest — the whole art kit, in one file.
 *
 * Seven planes, exactly the seven from the art-direction spec §2. A plate is a
 * card measured in screen heights (1536 x 960 paints one screen height at a
 * 1.6 aspect frame), so the real painted kit can replace any plate by dropping
 * a file into public/art/ and changing one line here. Nothing in the runtime
 * knows what a plate looks like.
 *
 * `p` is vertical parallax: the layer's offset as a fraction of the camera's
 * offset. `fade.in` and `fade.out` are altitude pairs — opacity is 0 at the
 * first number and 1 at the second — so the handovers are authored, not derived.
 */

export const PLATE_ASPECT = 1.6;

/** The eight values from the spec §1. Nothing else is allowed in the render. */
export const VALUES = {
  /** The three nearest planes share this and are separated by rims and overlap. */
  K0: "#05020A",
  /** The half-step a near mass sits on, so black has somewhere to sit. */
  K1: "#0B0714",
  L3: "#371B36",
  L4: "#2B3050",
  S0: "#2F3D93",
  S1: "#B63A78",
  S2: "#CA587C"
} as const;


/**
 * The cel ramp. The eight VALUES are bases, not the whole palette: each base
 * carries a light step and a shadow step, derived at a fixed ratio and written
 * out here so the gates can be checked against an explicit ladder. The
 * terminator is hard — a face is one step or another, never in between.
 *
 * Key: upper-left, 35 deg above the horizon, held across every station.
 */
export const RAMP = {
  K0: { light: "#0A0612", base: "#05020A", shade: "#020106", ao: "#000000" },
  K1: { light: "#120C1F", base: "#0B0714", shade: "#06040A", ao: "#030108" },
  L3: { light: "#542F52", base: "#371B36", shade: "#1E0E1D", ao: "#140810" },
  L4: { light: "#404A7E", base: "#2B3050", shade: "#18192A", ao: "#101020" },
  S0: { light: "#3B4CB8", base: "#2F3D93", shade: "#253073", ao: "#1C2456" },
  S1: { light: "#D2488B", base: "#B63A78", shade: "#8C2C5C", ao: "#6A2145" },
  S2: { light: "#DE6E8E", base: "#CA587C", shade: "#A84563", ao: "#82344C" }
} as const;

export const NEON = {
  cyan: "#00E5FF",
  magenta: "#FF2A6D",
  acid: "#FCEE0A",
  sodium: "#FF9A3D",
  paper: "#EFEBE4"
} as const;

export interface Part {
  /** Plate id in public/art, without the extension. */
  plate: string;
  /** Screens of frame this part occupies. */
  screens: number;
  /** Screens above the bottom of the layer's strip. */
  from: number;
  /** The plate's top and bottom edges match, so stacking it is seamless. */
  tile?: boolean;
}

export interface Layer {
  id: string;
  name: string;
  p: number;
  band: [number, number];
  fade: { in?: [number, number]; out?: [number, number] };
  order: number;
  /** Parallax damping, ms (spec §4.3). */
  lag: number;
  parts: Part[];
}

export const LAYERS: Layer[] = [
  {
    id: "sky",
    name: "Sky",
    p: 0,
    band: [2, 2000],
    fade: {},
    order: 0,
    lag: 160,
    parts: [
      { plate: "sky", screens: 1, from: 0 }
    ]
  },
  {
    id: "far",
    name: "Far skyline",
    p: 0.04,
    band: [900, 2000],
    fade: { out: [960, 956] },
    order: 1,
    lag: 160,
    parts: [
      { plate: "far", screens: 1, from: 0 }
    ]
  },
  {
    id: "mega",
    name: "Megastructure",
    p: 0.1,
    band: [400, 1200],
    fade: { in: [959, 955], out: [444, 440] },
    order: 2,
    lag: 160,
    parts: [{ plate: "mega", screens: 1, from: 0 }, { plate: "mega", screens: 1, from: 1 }]
  },
  {
    id: "mid",
    name: "Mid city",
    p: 0.22,
    band: [150, 800],
    fade: { in: [443, 439], out: [176, 172] },
    order: 3,
    lag: 160,
    parts: [
      { plate: "mid", screens: 1, from: 0 },
      { plate: "mid", screens: 1, from: 1 },
      { plate: "mid", screens: 1, from: 2 }
    ]
  },
  {
    id: "near",
    name: "Near buildings",
    p: 0.45,
    band: [30, 300],
    fade: { in: [175, 171], out: [60, 56] },
    order: 4,
    lag: 110,
    parts: [
      { plate: "near", screens: 1, from: 0 },
      { plate: "near", screens: 1, from: 1 },
      { plate: "near", screens: 1, from: 2 }
    ]
  },
  {
    id: "street",
    name: "Street plane",
    p: 0.85,
    band: [2, 90],
    fade: { in: [59, 55] },
    order: 5,
    lag: 70,
    // The floors above the street repeat; the landing set is the last screen
    // only, so the street the descent arrives at exists once.
    parts: [
      { plate: "street", screens: 1, from: 0 },
      { plate: "street-floor", screens: 1, from: 1, tile: true },
      { plate: "street-floor", screens: 1, from: 2, tile: true },
      { plate: "street-floor", screens: 1, from: 3, tile: true },
      { plate: "street-floor", screens: 1, from: 4, tile: true }
    ]
  },
  {
    id: "fg",
    name: "Foreground occluders",
    p: 1.3,
    band: [2, 30],
    fade: { in: [22, 18] },
    order: 6,
    lag: 40,
    parts: [
      { plate: "fg", screens: 1, from: 0, tile: true },
      { plate: "fg", screens: 1, from: 1, tile: true },
      { plate: "fg", screens: 1, from: 2, tile: true },
      { plate: "fg", screens: 1, from: 3, tile: true }
    ]
  }
];

/**
 * The landing set: the only geometry in the world. Placed in metres above the
 * kerb of the street strip, and in screens for the strip itself, so the set
 * rides with the street layer. Metres are the anchor — the window is 1.4 m wide
 * because a window is 1.4 m wide, and the frame at the landing is 9.4 m tall so
 * a 6 m sign face is legible as 6 m.
 */
export const LANDING = {
  /** Metres across the frame at the landing; every metre value is derived from it. */
  frameHeightM: 9.4,
  /** The kerb, in view units below the frame centre (2.3 m of camera height). */
  kerbY: -0.49,
  window: { x: 3.99, sillY: 1.52, w: 1.4, h: 1.1, recess: 0.24 },
  door: { x: 5.73, y: 0.99, w: 1.05, h: 2.2, recess: 0.14 },
  pipe: { y: 1.74 },
  ac: { x: 2.35, y: 2.5 },
  sign: { x: 4.6, y: 4.65, w: 2.11, h: 0.42 }
};

/** Timing, from the spec §4. */
export const TIMING = {
  rainFps: 12,
  signFps: 4,
  /** Snap-settle: 420 ms cap, one overshoot, 3% over. */
  omega: 13,
  zeta: 0.72
};

/** Rain lives between these altitudes: full below FULL, gone above NONE. */
export const RAIN_ALT = { full: 55, none: 620 };

/**
 * Pitch, one curve. The camera looks down at the city from altitude and levels
 * out as it lands, so 2000 m and 2 m are different places by construction
 * rather than by detail: 40 deg at orbit, 20 at 380 m, 5 at 47 m, level at the
 * street. Interpolated on log altitude, the same axis the layers use.
 */
const PITCH_KEYS: ReadonlyArray<readonly [number, number]> = [
  [2000, 40],
  [380, 20],
  [47, 5],
  [2, 0]
];

export function pitchAt(alt: number): number {
  const a = Math.max(2, Math.min(2000, alt));
  for (let i = 1; i < PITCH_KEYS.length; i += 1) {
    const [hiAlt, hiDeg] = PITCH_KEYS[i - 1];
    const [loAlt, loDeg] = PITCH_KEYS[i];
    if (a <= hiAlt && a >= loAlt) {
      const t = Math.log(a / loAlt) / Math.log(hiAlt / loAlt);
      return ((loDeg + (hiDeg - loDeg) * t) * Math.PI) / 180;
    }
  }
  return 0;
}
