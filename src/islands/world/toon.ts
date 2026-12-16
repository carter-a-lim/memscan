import {
  BackSide,
  Box3,
  BufferGeometry,
  Camera,
  Color,
  DataTexture,
  FloatType,
  Material,
  MeshToonMaterial,
  NearestFilter,
  Object3D,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer
} from "three";
import { ALT_SCALE, NEON, RAMP, SKY, VALUES } from "./manifest";

/** Metres to world units, the one yardstick the whole city is measured in. */
const BAY_UNITS = 4.2 * ALT_SCALE;
const FLOOR_UNITS = 3.8 * ALT_SCALE;

export type TriBand = [string, string, string];
export type MassFamily = "rust" | "violet";

/**
 * The one light for the whole descent, fixed in world space: upper-left,
 * 35 degrees above the horizon, 20 degrees left of centre. The shader
 * transforms it into view space each vertex, so every mass agrees whichever
 * way the camera is pitched.
 */
const LIGHT = new Vector3(
  -Math.sin((20 * Math.PI) / 180) * Math.cos((35 * Math.PI) / 180),
  Math.sin((35 * Math.PI) / 180),
  Math.cos((20 * Math.PI) / 180) * Math.cos((35 * Math.PI) / 180)
).normalize();
export const LIGHT_WORLD = LIGHT.clone();

const C = (hex: string) => new Color(hex);

/** Raw sRGB components, so a ShaderMaterial writes the exact ladder hex. */
export const toRaw = (hex: string) => {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return new Vector3(r, g, b);
};

/** One haze for the masses, shared by reference and driven with the scene's own
 *  fog: the city cannot fade to a different tone than the ground it stands on,
 *  or the far edge of the plan draws a line across the frame. */
export const FOG_COLOR = { value: toRaw(SKY.fog) };

const raw = (hex: string) => {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return new Vector3(r, g, b);
};

const SRGB_GLSL = /* glsl */ `
  float srgbToLinear1(float c) {
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
  }
  vec3 srgbToLinear(vec3 c) {
    return vec3(srgbToLinear1(c.r), srgbToLinear1(c.g), srgbToLinear1(c.b));
  }
`;

const MASS_VERTEX = /* glsl */ `
  uniform vec3 uLightWorld;
  // (is a massing volume, its top in local units, its building's lit figure,
  // its facade character). A geometry without the attribute reads zero, so
  // nothing that is not a volume grows a cap line.
  attribute vec4 aCap;
  varying float vChar;
  varying vec3 vN;
  varying vec3 vL;
  varying float vWorldY;
  varying float vTopGap;
  varying float vSite;
  varying vec3 vWorldPos;
  varying vec3 vWorldN;
  varying float vFogDepth;
  void main() {
    vN = normalize(normalMatrix * normal);
    vTopGap = aCap.x > 0.5 ? aCap.y - position.y : -1e6;
    vSite = aCap.z;
    vChar = aCap.w;
    vL = normalize((viewMatrix * vec4(uLightWorld, 0.0)).xyz);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldY = wp.y;
    vWorldPos = wp.xyz;
    vWorldN = normalize(mat3(modelMatrix) * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const MASS_FRAGMENT = /* glsl */ `
  uniform vec3 uShade;
  uniform vec3 uBase;
  uniform vec3 uLight;
  uniform vec3 uAO;
  uniform vec3 uInk;
  uniform vec3 uScreen;
  uniform vec3 uOff;
  uniform vec3 uRim;
  uniform float uRimOn;
  uniform float uScreenOn;
  uniform float uToneBase;
  uniform float uToneShadow;
  uniform float uCellRef;
  uniform float uPxScale;
  uniform float uToLinear;
  uniform float uAoOn;
  uniform float uAoPx;
  uniform float uObjMinY;
  uniform float uObjHeight;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uFogOn;
  uniform float uFacadeOn;
  uniform vec2 uBay;
  uniform vec3 uPane;
  uniform float uPlinth;
  uniform float uParapet;
  uniform vec3 uLitWarm;
  uniform vec3 uLitPaper;
  uniform vec3 uLitCool;
  uniform float uWinTone;
  varying vec3 vN;
  varying vec3 vL;
  varying float vWorldY;
  varying float vTopGap;
  varying float vSite;
  varying float vChar;
  varying vec3 vWorldPos;
  varying vec3 vWorldN;
  varying float vFogDepth;
  ${SRGB_GLSL}

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  void main() {
    vec3 n = normalize(vN);
    vec3 L = normalize(vL);
    float d = dot(n, L);

    // Facade lattice coordinates, computed for every pixel before any branch:
    // a derivative taken inside one is undefined, and the whole grid depends
    // on knowing how big a bay is in pixels.
    float uAx = abs(vWorldN.x) > abs(vWorldN.z) ? vWorldPos.z : vWorldPos.x;
    vec2 facCell = vec2(uAx, vWorldPos.y) / uBay;
    vec2 facFw = max(fwidth(facCell), vec2(1e-5));

    // Hard terminator: three flat steps of the RAMP triple, never smoothed.
    // Art direction beats physics here. The roof is the light step, the
    // camera-facing facade is the base step, and the flanks split on the fixed
    // upper-left key: the left face catches the key, the right face falls into
    // shade. A corner mass seen from its left therefore reads light roof /
    // base facade / shade flank, three RAMP faces with no gradient between
    // them, while a level street still gets a lit canyon wall.
    // At night the roof is the darkest large thing in the city: it faces a sky
    // with nothing left in it. So the roof and the camera-facing wall share the
    // base step, and the light step belongs to the flank the city's own glow
    // rakes across. That is what stops the massing reading as pale daylight
    // slabs from above.
    // Roofs are the frame from orbit: seen from 626 units up at 22 degrees, most
    // of the city is its own roof plane. A night roof is still the darkest large
    // thing in the city, but it is not black — it holds the bounce of the lit
    // street below it, in proportion to how lit its building is.
    float roofBounce = n.y > 0.45 ? 0.5 + 0.5 * vSite : 0.0;

    float band;
    if (n.y > 0.45) band = 0.0;
    else if (abs(n.z) > 0.55) band = 1.0;
    else band = d >= 0.04 ? 2.0 : 0.0;
    vec3 col = band == 2.0 ? uLight : (band == 1.0 ? uBase : uShade);
    if (roofBounce > 0.0) col = mix(col, uBase, 0.35 * roofBounce);

    // A district from above is a plan of roofs at three tones, not a field of
    // identical slabs: each roof takes one of three rungs off its building's own
    // hash, and the plant on it is a hard-edged cell at deck scale. Both are
    // gated by how many pixels a cell covers, so neither survives as noise.
    if (n.y > 0.45) {
      float rung = hash21(vec2(vSite * 41.0, 7.3));
      col = mix(col, uBase, 0.22 * step(0.34, rung));
      col = mix(col, uAO, 0.30 * step(0.72, rung));
      float deckPx = 9.0 / max(fwidth(vWorldPos.x + vWorldPos.z), 1e-6);
      if (deckPx > 2.5) {
        vec2 deck = floor(vec2(vWorldPos.x, vWorldPos.z) / 9.0);
        float kit = hash21(deck + vSite * 3.7);
        if (kit > 0.80) col = mix(col, uAO, 0.55);
        else if (kit < 0.10) col = mix(col, uLight, 0.35);
      }
    }

    // Screen-space Ben-Day: cell fixed in 1440-reference pixels so distance
    // cannot change the period. At night a face is nearly black, so a screen
    // mixed toward ink would be invisible: the dots are the mound's own light
    // step instead, the bounce of the city glow, and the lit face stays clean.
    float dotMask = 0.0;
    if (uScreenOn > 0.5 && band < 1.5) {
      float tone = band == 1.0 ? uToneBase : uToneShadow;
      float cell = uCellRef * uPxScale;
      vec2 p = gl_FragCoord.xy / cell;
      vec2 q = vec2(p.x + p.y, p.y - p.x) * 0.70710678118;
      vec2 f = fract(q) - 0.5;
      float dist = length(f);
      float r = 0.68 * sqrt(max(0.0, 1.0 - tone));
      float aa = 0.3 / cell;
      dotMask = 1.0 - smoothstep(r - aa, r + aa, dist);
    }
    col = mix(col, uScreen, dotMask);

    // Facade lattice — the buildings are inhabited.
    //
    // Windows sit on a 3.1 m bay / 3.4 m floor lattice in world space, so every
    // mass in the city agrees on where a floor is and the grid foreshortens
    // with the wall instead of swimming with the camera. A bay has to be three
    // reference pixels before the lattice draws at all: below that it is noise,
    // not detail, and a wall of noise at 1440 is worse than a bare wall.
    // The lit fraction belongs to the building, not to the cell: a tower is
    // more or less lit as a whole. Two hashes of the same site read every wall,
    // so a lit block and a dark block stand next to each other instead of every
    // face speckling at one density.
    // ── Facade: floors and columns ────────────────────────────────────────
    //
    // What this replaces: every opening chose its own lit state, its own lamp
    // and its own width, so a wall resolved as bright cells of random size on a
    // dark plane. Confetti. A wall of a city reads as FLOORS first and COLUMNS
    // second — continuous slab lines across the face, piers between the bays,
    // and the light inside that grid grouped by storey and by room. So the
    // lattice is drawn whether or not anything in it is lit, a lit room shares
    // one lamp, and the openings are one shape per building character instead
    // of a random subdivision of the bay.
    float occ = 0.34 + 0.56 * vSite;
    float ribbon = step(1.5, vChar);
    float civic = 1.0 - step(0.5, vChar);

    if (uFacadeOn > 0.5 && abs(vWorldN.y) < 0.5) {
      float bayPxX = 1.0 / max(facFw.x * uPxScale, 1e-6);
      float bayPxY = 1.0 / max(facFw.y * uPxScale, 1e-6);
      vec2 f = fract(facCell);
      vec2 id = floor(facCell);
      bool columns = bayPxX >= 3.0;

      // How much of this building is inhabited. A civic slab is mostly empty at
      // midnight; a ribbon-glazed office is mostly not.
      float duty = mix(0.30, 0.60, vSite);
      duty = mix(duty, duty * 0.55, civic);
      duty = mix(duty, min(0.88, duty * 1.5), ribbon);

      if (bayPxY >= 3.0) {
        // The opening, one shape for the whole building: a civic slot between
        // stone piers, a punched window in a residential wall, a ribbon of
        // glass with a mullion at every bay on a commercial floor.
        float ox0 = 0.22;
        float ox1 = 0.80;
        float oy0 = 0.30;
        float oy1 = 0.86;
        if (civic > 0.5) {
          ox0 = 0.30; ox1 = 0.70; oy0 = 0.05; oy1 = 0.95;
        } else if (ribbon > 0.5) {
          ox0 = 0.045; ox1 = 0.955; oy0 = 0.18; oy1 = 0.84;
        }
        // Two bays make a room. Its light is one lamp, its windows arrive as a
        // run, and its storey decides how much of the floor is awake.
        float room = floor(id.x / 2.0);
        float floorPick = hash21(vec2(id.y * 1.31, vSite * 61.0));
        float roomPick = hash21(vec2(room * 2.7 + vSite * 17.0, id.y * 1.93));
        float storeyLit = duty * (0.40 + 0.60 * floorPick);
        float lit = step(roomPick, storeyLit);
        // A lit room is not wall-to-wall light: one pane in six is dark, which
        // is what stops a run of windows reading as a painted stripe.
        lit *= step(0.16, hash21(id + vec2(vSite * 7.0, 3.3)));

        // One lamp per room, and the room decides: sodium is what a city at
        // night is mostly made of, paper is a tenth of it, and cyan is rare
        // because a wall with cyan scattered through it at every third window
        // is the confetti this pass exists to remove.
        float fam = hash21(vec2(room * 3.3 + vSite * 23.0, id.y * 2.1));
        vec3 lamp = fam > 0.86 ? uLitPaper : (fam > 0.94 ? uLitCool : uLitWarm);
        if (ribbon > 0.5) lamp = fam > 0.70 ? (fam > 0.88 ? uLitWarm : uLitCool) : uLitWarm;

        // A dark pane is not one value: some hold the mass opposite in them,
        // some are void, some a dim room behind the glass.
        float gl = hash21(vec2(room * 1.7 + vSite * 5.0, id.y * 3.1));
        vec3 glass = gl < 0.22 ? uAO : (gl > 0.88 ? uShade : uOff);
        glass = mix(glass, lamp, lit);
        // Blinds: a lit pane with slats across it, four to a storey.
        if (lit > 0.5 && fam > 0.86) glass = mix(glass, uShade, step(0.5, fract(f.y * 5.0)));

        float inX = step(ox0, f.x) * step(f.x, ox1);
        float inY = step(oy0, f.y) * step(f.y, oy1);
        float win = inX * inY;
        col = mix(col, glass, win);

        // Depth of surface: a head shadow under the lintel, a lit sill under
        // the opening, and a jamb line down each side of it. Three hard steps,
        // no gradient, and at 47 m they are what makes an opening a hole in a
        // wall rather than a sticker on it.
        float head = max(1.8 * facFw.y, 1e-6);
        float sill = max(1.2 * facFw.y, 1e-6);
        float jamb = max(1.4 * facFw.x, 1e-6);
        if (win > 0.5 && f.y < oy0 + head) col = uAO;
        if (inX > 0.5 && f.y <= oy0 && f.y > oy0 - sill) col = mix(col, uLight, 0.55);
        if (inY > 0.5 && (f.x < ox0 + jamb || f.x > ox1 - jamb)) col = mix(col, uAO, 0.7);

        // The mullion: 1.5 reference pixels of frame between two bays of a
        // ribbon floor, and the pier that a punched wall already has is left
        // in the wall's own tone, so the columns read as columns.
        if (columns && ribbon > 0.5) {
          float mw = max(1.7 * facFw.x, 1e-6);
          float edge = min(f.x, 1.0 - f.x);
          if (edge < mw) col = band == 2.0 ? uShade : uAO;
        }

        // The floor slab, drawn over the openings so it runs the whole face:
        // 2.2 reference pixels of shade and a 1 px edge that catches the city's
        // glow. This is the line the eye counts storeys by.
        float slab = max(2.2 * facFw.y, 1e-6);
        if (f.y < slab) col = band == 2.0 ? uShade : uAO;
        else if (f.y < slab + max(1.1 * facFw.y, 1e-6)) col = mix(col, uLight, 0.4);

        // A bay is not one plane: a third of them sit back in the wall and a
        // few stand proud, so a sixty-metre face breaks into cells.
        float bayStep = hash21(vec2(room * 4.7, id.y * 0.7) + vSite);
        if (bayStep < 0.26) col = mix(col, uAO, 0.45);
        else if (bayStep > 0.90) col = mix(col, uLight, 0.30);

        // Grime runs down from a sill now and then, and soot collects at the
        // top of the mass where the roof has washed down.
        float grime = hash21(vec2(room * 7.3, id.y * 0.31) + vSite);
        if (grime > 0.72) col = mix(col, uAO, (1.0 - f.y) * 0.35);
        float soot = smoothstep(uObjHeight * 0.80, uObjHeight, vWorldPos.y - uObjMinY);
        col = mix(col, uAO, soot * 0.4);
      } else if (bayPxY > 0.4) {
        // Long range: a storey is still a pixel or two, a bay is not. So
        // aggregate across the bays and keep the rows, which is what a district
        // reads as at 380 m — horizontal bands of light, not a spray of dots.
        float agg = clamp(3.0 / max(bayPxX, 0.08), 1.0, 8.0);
        float room = floor(facCell.x / (2.0 * agg));
        float roomPick = hash21(vec2(room * 1.9 + vSite * 7.0, id.y * 2.3));
        float floorPick = hash21(vec2(id.y * 1.31, vSite * 61.0));
        vec3 body = mix(uOff, uLitWarm, 0.08 + 0.26 * occ);
        col = mix(col, body, 0.55 + 0.30 * occ);
        if (step(roomPick, duty * (0.40 + 0.60 * floorPick)) > 0.5) {
          col = mix(uLitWarm, uLitPaper, step(0.84, roomPick));
        }
        if (bayPxY > 1.8) {
          float slab = max(1.4 * facFw.y, 1e-6);
          if (f.y < slab) col = uAO;
        }
      } else {
        // Past the lattice entirely: the mass is lit glass seen from too far to
        // resolve, and its own hash decides how lit, so the far skyline keeps
        // bright and dark blocks instead of one uniform field.
        vec3 body = mix(uAO, uLitWarm, 0.07 + 0.30 * occ);
        col = mix(col, body, 0.62 + 0.28 * occ);
      }

      // Every wall, panes or no panes. A face with no openings is not a blank
      // plane, it is a service wall, and it needs structure at three scales or
      // the eye has nothing to measure it against. Each term is gated by how
      // many pixels it covers, so nothing here survives into orbit as noise.
      if (abs(vWorldN.y) < 0.5) {
        float pxX = 1.0 / max(max(facFw.x, 1e-6) * uPxScale, 1e-6);
        float pxY = 1.0 / max(max(facFw.y, 1e-6) * uPxScale, 1e-6);
        float faceId = abs(vWorldN.x) > abs(vWorldN.z) ? 1.0 : 2.0;

        // Mass scale: a recessed spine every sixth bay, lit on its west edge, so
        // a hundred-metre plane is three planes and a joint.
        if (pxX * 6.0 > 2.5) {
          float spine = fract(facCell.x / 6.0);
          if (spine < 0.05) col = mix(col, uAO, 0.72);
          else if (spine < 0.095) col = mix(col, uLight, 0.45);
        }

        // Block scale: a service reveal every twenty-six metres of height. That
        // is the seam where one volume meets the next, carried on the wall.
        if (pxY > 0.09) {
          float reveal = fract(vWorldPos.y / 26.0);
          if (reveal < 0.018) col = mix(col, uAO, 0.75);
          else if (reveal < 0.034) col = mix(col, uLight, 0.4);
        }

        // Block scale: downpipes and cable runs on some of the bay lines, and
        // not on their neighbours, because a pipe is a thing someone ran.
        if (pxX > 1.2) {
          float pipe = fract(facCell.x / 3.0);
          if (pipe < 0.06 && hash21(vec2(floor(facCell.x / 3.0), faceId * 7.0)) > 0.5)
            col = mix(col, uShade, 0.9);
        }

        // Mass scale: one face of a tall mass carries a board. Not every face,
        // not every building — a sign is an event on a wall.
        if (uObjHeight * pxY > 90.0 && hash21(vec2(vSite * 53.0, faceId * 17.0)) > 0.56) {
          float sy = (vWorldPos.y - uObjMinY) / max(uObjHeight, 1.0);
          if (sy > 0.55 && sy < 0.70) {
            float sx = fract(facCell.x / 11.0);
            if (sx > 0.12 && sx < 0.88) col = vSite > 0.45 ? uLitCool : uLitWarm;
          }
        }

        // Street scale: AC banks and standpipes under the plinth line, where a
        // person walking past actually reads scale.
        if (pxX > 1.5 && vWorldPos.y < uPlinth + 7.0) {
          vec2 ac = vec2(fract(facCell.x), fract((vWorldPos.y - uPlinth) / 2.4));
          float pick = hash21(vec2(floor(facCell.x), floor((vWorldPos.y - uPlinth) / 2.4)) + faceId);
          if (ac.x < 0.55 && ac.y < 0.62 && pick > 0.45) col = mix(col, uShade, 0.8);
        }
      }

      // Plinth and parapet belong to the mass, not to the lattice, so they
      // stand outside the bay gate: a wall without them is a slab.
      if (vWorldPos.y < uPlinth) col = band == 2.0 ? uShade : uAO;
      if (band > 0.5 && vWorldPos.y > uObjMinY + uObjHeight - uParapet) col = uLight;
    }

    // The roof edge of every massing volume, as a line: the light step, held to
    // two pixels under the top edge at any altitude or distance. At night a
    // small block has no ink of its own — ink is dark on dark, and everything
    // below it is dark — so the line that carries the shape is the one the
    // city's glow rakes along the roof edge. Only massing volumes carry the
    // attribute; ledges, plant and crowns are left alone.
    if (abs(vWorldN.y) < 0.5) {
      float capPx = vTopGap / max(fwidth(vWorldY), 1e-6) / max(uPxScale, 1e-3);
      if (capPx > -0.8 && capPx < 2.2) col = band == 2.0 ? uLight : mix(uShade, uLight, 0.85);
    }

    // Flat AO at the object's contact plane: a hard screen-space band at the
    // bottom of the mass, independent of world units or distance.
    if (uAoOn > 0.5) {
      float aoBand = max(
        min(fwidth(vWorldY) * uAoPx * uPxScale, uObjHeight * 0.16),
        1e-5
      );
      float aoMask = step(vWorldY - uObjMinY, aoBand);
      if (aoMask > 0.5) col = uAO;
    }

    // Optional single accent rim on the light side (off by default on masses).
    if (uRimOn > 0.5) {
      float edge = 1.0 - abs(n.z);
      float side = smoothstep(-0.02, 0.28, n.x);
      col = mix(col, uRim, smoothstep(0.60, 0.86, edge) * side * uRimOn);
    }

    if (uFogOn > 0.5) {
      float fogF = smoothstep(uFogNear, uFogFar, vFogDepth);
      col = mix(col, uFogColor, fogF);
    }

    if (uToLinear > 0.5) col = srgbToLinear(col);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const _box = new Box3();

export interface MassOptions {
  /** Ben-Day screen on mass faces; off only for deliberately flat props. */
  screen?: boolean;
  toneBase?: number;
  toneShadow?: number;
  /** Flat contact AO band, in 1440-reference pixels at the object's bottom. */
  ao?: boolean;
  aoPx?: number;
  rim?: string | null;
  cell?: number;
  /** Windows, floor slabs, plinth and parapet. Off for deliberate slabs. */
  facade?: boolean;
}

/** Resolve a family name or RAMP triple to its authoritative ladder steps. */
function resolveFamily(family: string | TriBand): { key: MassFamily | "custom"; steps: { light: string; base: string; shade: string; ao: string } } | null {
  if (Array.isArray(family)) {
    const match = matchRampTriple(family);
    if (match) return { key: match, steps: RAMP[match === "rust" ? "L3" : "L4"] };
    return { key: "custom", steps: { light: family[2], base: family[1], shade: family[0], ao: family[0] } };
  }
  const key = String(family).toLowerCase();
  if (key === "rust" || key === "l3") return { key: "rust", steps: RAMP.L3 };
  if (key === "violet" || key === "l4") return { key: "violet", steps: RAMP.L4 };
  if (key === "k0" || key === "k1") return { key: key === "k0" ? "rust" : "violet", steps: RAMP[key === "k0" ? "K0" : "K1"] };
  return null;
}

function matchRampTriple(bands: TriBand): MassFamily | null {
  if (!Array.isArray(bands) || bands.length !== 3) return null;
  const norm = (s: string) => String(s).toUpperCase();
  const b = bands.map(norm);
  for (const fam of ["rust", "violet"] as const) {
    const t = RAMP[fam === "rust" ? "L3" : "L4"];
    const shade = norm(t.shade);
    const base = norm(t.base);
    const light = norm(t.light);
    if (
      (b[0] === shade && b[1] === base && b[2] === light) ||
      (b[0] === light && b[1] === base && b[2] === shade)
    ) {
      return fam;
    }
  }
  return null;
}

function bindMassUniforms(
  material: ShaderMaterial,
  opts: MassOptions & { ao?: boolean }
) {
  material.userData.registerMass = true;
  material.onBeforeRender = (
    renderer: WebGLRenderer,
    _scene: Scene,
    _camera: Camera,
    geometry: BufferGeometry,
    object: Object3D
  ) => {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox) return;
    _box.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
    material.uniforms.uObjMinY.value = _box.min.y;
    material.uniforms.uObjHeight.value = Math.max(_box.max.y - _box.min.y, 1e-6);
    material.uniforms.uToLinear.value = renderer.getRenderTarget() ? 1 : 0;
    const fog = _scene.fog as { near?: number; far?: number } | null;
    if (fog && typeof fog.near === "number" && typeof fog.far === "number") {
      material.uniforms.uFogOn.value = 1;
      material.uniforms.uFogNear.value = fog.near;
      material.uniforms.uFogFar.value = fog.far;
    } else {
      material.uniforms.uFogOn.value = 0;
    }
    const h = renderer.domElement.height || 900;
    material.uniforms.uPxScale.value = h / 900;
    void opts;
  };
}

/**
 * The city mass material: RAMP toon triple with a hard terminator, flat
 * contact AO, and a screen-space Ben-Day screen on shadow and base faces
 * only. No lights, no textures: every pixel is a ladder hex or ink.
 */
export function massMaterial(family: MassFamily | "L3" | "L4" | TriBand, opts: MassOptions = {}): ShaderMaterial {
  const resolved = resolveFamily(family) ?? { key: "rust" as const, steps: RAMP.L3 };
  const steps = resolved.steps;
  const material = new ShaderMaterial({
    uniforms: {
      uLightWorld: { value: LIGHT.clone() },
      uShade: { value: raw(steps.shade) },
      uBase: { value: raw(steps.base) },
      uLight: { value: raw(steps.light) },
      uAO: { value: raw(steps.ao) },
      uInk: { value: raw(RAMP.INK.base) },
      uScreen: { value: raw(steps.light) },
      uOff: { value: raw(VALUES.K0) },
      uRim: { value: opts.rim ? raw(opts.rim) : new Vector3() },
      uRimOn: { value: opts.rim ? 1 : 0 },
      uScreenOn: { value: opts.screen === false ? 0 : 1 },
      uToneBase: { value: opts.toneBase ?? 0.96 },
      uToneShadow: { value: opts.toneShadow ?? 0.9 },
      uCellRef: { value: opts.cell ?? 2.9 },
      uPxScale: { value: 1 },
      uToLinear: { value: 0 },
      uAoOn: { value: opts.ao === false ? 0 : 1 },
      uAoPx: { value: opts.aoPx ?? 5 },
      uObjMinY: { value: -1e9 },
      uObjHeight: { value: 1 },
      uFogColor: FOG_COLOR,
      uFogNear: { value: 400 },
      uFogFar: { value: 1700 },
      uFogOn: { value: 0 },
      uFacadeOn: { value: opts.facade === false ? 0 : 1 },
      uBay: { value: new Vector2(BAY_UNITS, FLOOR_UNITS) },
      uPane: { value: new Vector3(0.14, 0.10, 0.10) },
      uPlinth: { value: 3.9 * ALT_SCALE },
      // Retired: every massing volume now carries its own roof-edge line
      // (`aCap`), so a chunk-wide parapet band is a stale artefact of the
      // merge. Kept at zero so the uniform and the shader line stay in step.
      uParapet: { value: 0 },
      uLitWarm: { value: raw(NEON.sodium) },
      uLitPaper: { value: raw(NEON.paper) },
      uLitCool: { value: raw(NEON.cyan) }
    },
    vertexShader: MASS_VERTEX,
    fragmentShader: MASS_FRAGMENT,
    toneMapped: false,
    transparent: false,
    depthWrite: true,
    fog: false
  });
  bindMassUniforms(material, opts);
  return material;
}

/** True for a material that should receive mass ink and be counted as mass. */
export function isMassMaterial(material: Material | Material[] | null | undefined): boolean {
  if (!material) return false;
  const list = Array.isArray(material) ? material : [material];
  return list.some((m) => Boolean(m && (m as Material & { userData?: { registerMass?: boolean } }).userData?.registerMass));
}

const LEGACY_VERTEX = /* glsl */ `
  uniform vec3 uLightWorld;
  varying vec3 vN;
  varying vec3 vL;
  varying float vFogDepth;
  void main() {
    vN = normalize(normalMatrix * normal);
    vL = normalize((viewMatrix * vec4(uLightWorld, 0.0)).xyz);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const LEGACY_FRAGMENT = /* glsl */ `
  uniform vec3 uDark;
  uniform vec3 uMid;
  uniform vec3 uLight;
  uniform vec3 uRim;
  uniform float uRimOn;
  uniform float uToLinear;
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying vec3 vN;
  varying vec3 vL;
  varying float vFogDepth;
  ${SRGB_GLSL}
  void main() {
    vec3 n = normalize(vN);
    vec3 L = normalize(vL);
    float d = dot(n, L);
    vec3 col = d > 0.46 ? uLight : (d > 0.04 ? uMid : uDark);
    float edge = 1.0 - abs(n.z);
    float side = smoothstep(-0.02, 0.28, n.x);
    col = mix(col, uRim, smoothstep(0.60, 0.86, edge) * side * uRimOn);
    if (fogFar > 0.0) {
      float fogF = smoothstep(fogNear, fogFar, vFogDepth);
      col = mix(col, fogColor, fogF);
    }

    if (uToLinear > 0.5) col = srgbToLinear(col);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * The banded material. Given a RAMP mass triple it returns the full register
 * mass material; the hero prop palette keeps the flat three-step band shader
 * with an optional single rim (never screened: it is windows, frames, signs).
 */
export function bandedMaterial(bands: TriBand, rim: string | null): ShaderMaterial {
  const family = matchRampTriple(bands);
  if (family) return massMaterial(family, { rim });
  const [dark, mid, light] = bands.map(raw);
  const material = new ShaderMaterial({
    uniforms: {
      uLightWorld: { value: LIGHT.clone() },
      uDark: { value: dark },
      uMid: { value: mid },
      uLight: { value: light },
      uRim: { value: rim ? raw(rim) : new Vector3() },
      uRimOn: { value: rim ? 1 : 0 },
      uToLinear: { value: 0 },
      fogColor: { value: raw(RAMP.S1.base) },
      fogNear: { value: 0 },
      fogFar: { value: 0 }
    },
    vertexShader: LEGACY_VERTEX,
    fragmentShader: LEGACY_FRAGMENT,
    toneMapped: false,
    transparent: true,
    depthWrite: true,
    fog: false
  });
  material.onBeforeRender = (renderer: WebGLRenderer, scene: Scene) => {
    material.uniforms.uToLinear.value = renderer.getRenderTarget() ? 1 : 0;
    const fog = scene.fog as { near?: number; far?: number } | null;
    if (fog && typeof fog.near === "number" && typeof fog.far === "number") {
      material.uniforms.fogNear.value = fog.near;
      material.uniforms.fogFar.value = fog.far;
    } else {
      material.uniforms.fogFar.value = 0;
    }
  };
  return material;
}

/**
 * The alternative: MeshToonMaterial with a three-texel gradient map holding the
 * same palette values in linear space. RAMP mass triples resolve to the
 * register shader instead; hero bands keep the gradient-map path.
 */
export function toonMaterial(bands: TriBand): Material {
  const family = matchRampTriple(bands);
  if (family) return massMaterial(family);
  const texels = new Float32Array(3 * 4);
  bands.forEach((hex, i) => {
    const col = C(hex);
    texels[i * 4 + 0] = col.r;
    texels[i * 4 + 1] = col.g;
    texels[i * 4 + 2] = col.b;
    texels[i * 4 + 3] = 1;
  });
  const gradient = new DataTexture(texels, 3, 1, RGBAFormat, FloatType);
  gradient.minFilter = NearestFilter;
  gradient.magFilter = NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return new MeshToonMaterial({
    color: 0xffffff,
    gradientMap: gradient,
    toneMapped: false,
    transparent: true,
    depthWrite: true
  });
}

/**
 * The inverted hull. Expanded along the screen radial from the object's own
 * centre rather than along the vertex normal: a box's hard normals split the
 * hull at every corner, and a 2 px outline that breaks at corners is worse than
 * no outline at all. Radially dilated back faces give one clean silhouette.
 */
export function hullMaterial(thickness: { value: number }): ShaderMaterial {
  const material = new ShaderMaterial({
    uniforms: { uThickness: thickness, uToLinear: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uThickness;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec2 origin = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xy;
        vec2 d = mv.xy - origin;
        float l = length(d);
        mv.xy += (l > 1e-4 ? d / l : vec2(1.0, 0.0)) * uThickness;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uToLinear;
      ${SRGB_GLSL}
      void main() {
        vec3 c = vec3(0.0196, 0.0078, 0.0392);
        if (uToLinear > 0.5) c = srgbToLinear(c);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    side: BackSide,
    toneMapped: false,
    depthWrite: true
  });
  material.onBeforeRender = (renderer: WebGLRenderer) => {
    material.uniforms.uToLinear.value = renderer.getRenderTarget() ? 1 : 0;
  };
  return material;
}

/** Palette shorthand for the hero set: dark face, lit face, fill. */
export const HERO_BANDS = {
  window: [VALUES.K0, VALUES.K1, VALUES.L3] as TriBand,
  frame: [VALUES.K0, VALUES.K0, VALUES.K1] as TriBand,
  sill: [VALUES.K0, VALUES.K1, VALUES.L3] as TriBand,
  door: [VALUES.K0, VALUES.K0, VALUES.K1] as TriBand,
  sign: [VALUES.K0, VALUES.K0, VALUES.K0] as TriBand
};

export const RIM = {
  window: NEON.sodium,
  frame: NEON.cyan,
  sill: NEON.sodium,
  door: NEON.cyan,
  sign: null as string | null
};

/** The mass ladder, exported so callers can build RAMP-ruled materials by name. */
export const MASS_RAMP = {
  rust: RAMP.L3,
  violet: RAMP.L4
} as const;
