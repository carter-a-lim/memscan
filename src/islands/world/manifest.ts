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

/**
 * The night ladder. Eight bases, nothing else in the render: a sun-down city
 * where the darkest thing is the sky and the brightest thing is a lamp.
 */
export const VALUES = {
  /** Night void: the sky's zenith, the street, the gap behind a mass. */
  K0: "#05060F",
  /** One step up, so near black has somewhere to sit. */
  K1: "#0B0A16",
  /** Plum mass family. */
  L3: "#241733",
  /** Indigo mass family. */
  L4: "#1A1F3C",
  /** Sky, zenith. */
  S0: "#05060F",
  /** Sky, the mid field the fog uses and the far city dissolves into. */
  S1: "#1A1233",
  /** Sky, the smog band sitting on the horizon. */
  S2: "#3B1B3F"
} as const;

/**
 * The cel ramp. Eight bases, each carrying a light step for faces that catch
 * the city's own glow and a shade step for those that do not. The terminator
 * is hard — a face is one step or another, never in between. Nothing on this
 * ladder is brighter than a lit window: the lightest mass face is L* 21,
 * against a sodium window at L* 82.
 */
import { env } from "./env";

export const RAMP = {
  K0: { light: "#0C0E1C", base: "#05060F", shade: "#020308", ao: "#000000" },
  K1: { light: "#141327", base: "#0B0A16", shade: "#060510", ao: "#030208" },
  L3: { light: "#2A1E3B", base: "#241733", shade: "#140C1E", ao: "#0A0610" },
  L4: { light: "#202842", base: "#1A1F3C", shade: "#0E1124", ao: "#070916" },
  S0: { light: "#0A0C1C", base: "#05060F", shade: "#020309", ao: "#000000" },
  S1: { light: "#2A1D4C", base: "#1A1233", shade: "#100B20", ao: "#080514" },
  S2: { light: "#54275A", base: "#3B1B3F", shade: "#2A1230", ao: "#1A0B1E" },
  INK: { light: "#06050C", base: "#06050C", shade: "#06050C", ao: "#06050C" }
} as const;

export const NEON = {
  cyan: "#35E0E0",
  magenta: "#FF2A5A",
  acid: "#F5E23A",
  sodium: "#FFC24A",
  paper: "#FFF4DC"
} as const;

/** Mix two ladder hexes in sRGB. The result stays on the ladder's hue path,
 *  which is the rule for a derived step — it is not a new colour. */
export function mixHex(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t));
  return "#" + out.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/**
 * The sky, as a light-pollution dome.
 *
 * A city this size throws its own light up: the smog over it is brightest where
 * it is thickest, on the horizon, and the sky above it is nearly void. The
 * rungs are the ladder's three sky steps plus sodium pulled into the lowest
 * ones; `fog` is the horizon rung, because the far ground has to dissolve into
 * the tone the dome sits on or their meeting draws a line across the frame.
 */
export const SKY = {
  /** Sodium held in the smog, lowest degree and a half of the dome. */
  glow: mixHex(RAMP.S2.base, NEON.sodium, 0.17),
  /** The smog sitting on the horizon, and the colour every distance fogs to. */
  fog: mixHex(RAMP.S2.base, NEON.sodium, 0.05),
  smog: RAMP.S2.base,
  mid: RAMP.S1.base,
  zenith: RAMP.S0.base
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
 * rather than by detail: 22 deg at orbit, 26 at 380 m, 5 at 47 m, level at the
 * street. Interpolated on log altitude, the same axis the layers use.
 *
 * Orbit dropped from 40 deg: at fov 50 the frame's top edge is pitch - 25, so
 * 40 left nothing but ground in the frame and the city read as a plan of a
 * circuit. Below 25 the horizon is inside the frame — at 22 the top edge is
 * 3 deg of sky and the ground recedes to it — which is what makes the grid read
 * in perspective. 380 m keeps its 26: it is close enough that the horizon is
 * the frame's top edge and the canyon needs the steeper look-down.
 */
const PITCH_KEYS: ReadonlyArray<readonly [number, number]> = [
  [2000, 18],
  [380, 26],
  [47, 6],
  [14, 4],
  // The last station looks *up*: it is the only place in the descent where the
  // camera tilts above the horizon. From the ring road the 600 m tower is 45
  // units away, and no downward angle short of an aerial puts a monument in a
  // frame from a person's feet.
  [2, -22]
];

/**
 * `?pitch=26` retunes the orbit pitch for a capture without a rebuild.
 *
 * Read lazily and keyed by the query string, because the offscreen renderer
 * learns its query string from the page a moment after this module is
 * evaluated: a capture URL has to mean the same thing on both renderers.
 */
let pitchQuery = "";
let pitchOverride: number | null = null;
const orbitPitch = () => {
  if (pitchQuery !== env.search) {
    pitchQuery = env.search;
    const n = Number(new URLSearchParams(env.search).get("pitch"));
    pitchOverride = Number.isFinite(n) && n > 0 ? n : null;
  }
  return pitchOverride;
};

export function pitchAt(alt: number): number {
  const ORBIT_PITCH = orbitPitch();
  if (ORBIT_PITCH !== null && alt >= 1200) return (ORBIT_PITCH * Math.PI) / 180;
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

/**
 * The plaza at the foot of the descent — the finale's place.
 *
 * A circle 236 units across (753 m) with the 600 m hero rising out of its
 * centre, ringed by corporate towers at 152 units, and one avenue entering it
 * from the south. The descent's last leg is that avenue; the 2 m station stands
 * on the rim, looking across the circle at the tower. The ring is also the
 * landmark the establishing shot is *about*: at 2000 m a lit circle in the grid
 * is the one thing in the frame that is unmistakably a place.
 */
export const PLAZA = {
  x: 0,
  z: -900,
  /** Radius, world units. */
  r: 118,
  /**
   * The deck's height against the surrounding street: a sunken court, five
   * units (16 m) down, so a camera standing on the rim at 2 m looks *into* the
   * circle instead of across a plane that is level with its own feet. From eye
   * level a flat disc is a line at the horizon; a 16 m drop is what puts the
   * inlays and the light strips in the lower half of the frame.
   */
  deck: 0.34,
  /** The two boulevards cross the plaza at these bearings, degrees. */
  gates: [0, 90, 180, 270],
  /** Radius of the ring towers. */
  ring: 70
} as const;

/**
 * World scale, derived rather than picked. The tallest block is the yardstick:
 * at 380 m the camera sits about 1.7x that above the base, so the factor falls
 * out of the massing and follows it when the massing changes.
 */
export const BLOCK_MAX_H = 70;
export const ALT_SCALE = (1.7 * BLOCK_MAX_H) / 380;
