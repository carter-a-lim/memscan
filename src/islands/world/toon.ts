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
import type { WebGLProgramParametersWithUniforms } from "three";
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

/**
 * The fishbowl, in the vertex stage.
 *
 * A wide lens bends the world, not the screen: the mass geometry curves at the
 * edges of the frame while every screen-space quantity — the Ben-Day halftone,
 * the ink stroke, the chroma split — is computed off `gl_FragCoord` and stays
 * exactly where it was. A post-pass resample bends the lattice with the image
 * (measured: 4.05/4.05 px → 4.78/4.22 px, axis 45° → 19°), which reads as a
 * stretched screen rather than a lens.
 *
 * Clip-space radial gain, zero on the axis and `1 + uBarrel` at a corner
 * (r^2 = 2 in ndc), so `uBarrel` is the fractional outward scale at the corner.
 * Vertices behind the lens are left alone: there is no ndc to scale.
 */
export const BARREL_GLSL = /* glsl */ `
  uniform float uBarrel;
  vec4 barrelProject(vec4 clip) {
    if (uBarrel <= 0.0001 || clip.w <= 0.0) return clip;
    vec2 ndc = clip.xy / clip.w;
    ndc *= 1.0 + uBarrel * 0.5 * dot(ndc, ndc);
    return vec4(ndc * clip.w, clip.z, clip.w);
  }
`;

/**
 * One strength for every program that draws in the world, so two passes cannot
 * disagree about where a silhouette is. `Post` writes it from the live camera
 * before each frame; nobody else has to remember.
 */
export const BARREL = { value: 0 };

/**
 * The barrel, ramped off the camera's own fov: 0 at the descent's 50°, at the
 * ceiling by the fishbowl's 74°, flat above. One number for the lens, and it
 * lives here — `BARREL` is the uniform, this is the only thing that sets it.
 *
 * The ceiling is 0.12. Measured at frame 1739, 0.16 moves a corner 115.2 px and
 * shears the top-left signage plate out of the frame; 0.12 moves it 86.4 px with
 * two thirds of the plate still reading, and 0.08 leaves the plate whole but has
 * stopped being a lens. The price is ink: the pass is screen-space, so on a
 * bright plate face the ink population goes x2.53 as the derivative scale
 * stretches, and it does not come back down at a lower strength.
 */
export const barrelForFov = (fov: number) => Math.max(0, Math.min(0.12, ((fov - 50) / 24) * 0.12));

/**
 * The same warp for a stock three program — `MeshBasicMaterial` on a hero's
 * emissive slot, `MeshNormalMaterial` on the ink prepass. Those are not ours to
 * write, so the snippet is spliced into three's own vertex stage after
 * `<project_vertex>` and the uniform is bound by reference: one number, one
 * object, and no bright element or outline left on the other side of the lens.
 */
export function warpStockMaterial<T extends Material>(material: T): T {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uBarrel = BARREL;
    shader.vertexShader = `${BARREL_GLSL}\n${shader.vertexShader}`.replace(
      "#include <project_vertex>",
      "#include <project_vertex>\n  gl_Position = barrelProject(gl_Position);"
    );
  };
  return material;
}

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
  ${BARREL_GLSL}
  uniform vec3 uLightWorld;
  // (is a massing volume, its top in local units, its building's lit figure).
  // A geometry without the attribute reads zero, so nothing that is not a
  // volume grows a cap line.
  attribute vec3 aCap;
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
    vL = normalize((viewMatrix * vec4(uLightWorld, 0.0)).xyz);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldY = wp.y;
    vWorldPos = wp.xyz;
    vWorldN = normalize(mat3(modelMatrix) * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mv.z;
    gl_Position = barrelProject(projectionMatrix * mv);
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
    float occ = 0.2 + 0.72 * vSite;

    if (uFacadeOn > 0.5 && abs(vWorldN.y) < 0.5) {
      float bayPxX = 1.0 / max(facFw.x * uPxScale, 1e-6);
      float bayPxY = 1.0 / max(facFw.y * uPxScale, 1e-6);
      if (bayPxY >= 3.0) {
        vec2 f = fract(facCell);
        vec2 id = floor(facCell);
        // A wall seen down its own length compresses horizontally until a bay
        // is under three pixels; the columns then merge into one opening per
        // floor, and the lamp is dropped, because a lit band across a facade is
        // a wash. The bands and slabs alone still read as a receding wall.
        bool columns = bayPxX >= 3.0;
        float bayPx = min(bayPxX, bayPxY);

        // Glazing is not a chessboard. A bay decides how many panes it holds
        // and where the mullions sit, a floor decides whether it has openings
        // at all, and each pane is lit on its own fraction — so a wall of the
        // same lattice never resolves as one grid of one-size squares. The
        // 3-and-a-bit pixel floor is where this whole subdivision switches off:
        // below it the panes are noise, and the slab lines carry the wall.
        float hb = hash21(id + vec2(0.37, 0.91));
        float hf = hash21(vec2(id.y * 1.71, 12.3));
        // One floor in eight is solid spandrel: a bonded wall between glazed
        // ones. One in twelve is a continuous ribbon with no vertical mullion.
        float spandrel = step(hf, 0.125);
        float ribbon = step(0.915, hf);
        float nc = 1.0;
        if (bayPx > 9.0 && ribbon < 0.5) nc = hb < 0.14 ? 1.0 : (hb < 0.64 ? 2.0 : 3.0);
        // The split is never centred, so two panes of a bay differ in width.
        float s1 = 0.34 + 0.30 * hash21(id + vec2(5.3, 2.1));
        float s2 = min(0.94, s1 + 0.30 + 0.14 * hash21(id + vec2(2.9, 8.7)));
        float gx0 = uPane.x;
        float gx1 = 1.0 - uPane.x;
        // Sill heights vary by floor: a full-height plate on one, a punched
        // opening on the next. Vertical variety is half of what stops the
        // lattice reading as a chessboard.
        float hf2 = hash21(vec2(id.y * 3.3, 4.7));
        float gy0 = mix(uPane.y, 0.03, step(0.74, hf2));
        float gy1 = 1.0 - uPane.z;
        float e1 = gx0 + s1 * (gx1 - gx0);
        float e2 = gx0 + s2 * (gx1 - gx0);
        // A transom only where a bay is big enough to hold two rows of panes.
        float tr = step(16.0, bayPx) * step(0.55, hash21(id + vec2(9.1, 4.4)));
        float ty = gy0 + (0.40 + 0.18 * hash21(id + vec2(3.3, 6.6))) * (gy1 - gy0);
        // Mullion width in bay fractions: 1.6 reference pixels, always.
        float mw = 1.6 * facFw.x;
        float mh = 1.6 * facFw.y;

        float inX = step(gx0, f.x) * step(f.x, gx1);
        float inY = step(gy0, f.y) * step(f.y, gy1);
        float win = inX * inY * (1.0 - spandrel);

        float kcol = nc > 1.5 ? step(e1, f.x) : 0.0;
        if (nc > 2.5) kcol += step(e2, f.x);
        float krow = tr > 0.5 ? step(ty, f.y) : 0.0;
        float pane = kcol * 2.0 + krow;

        // Per-pane light: its own duty cycle, its own family, and some are
        // blinds, some paper-white, some cyan rather than sodium. A busy block
        // still lights a larger share of them than a dark one.
        float ph = hash21(vec2(id.x * 17.0 + pane * 3.7, id.y * 11.0 + pane * 1.3));
        float pf = 0.10 + 0.66 * hash21(vec2(pane + 2.0, id.x * 1.9 + id.y * 7.0));
        float lit = step(1.0 - min(0.62, pf * (0.26 + 0.52 * occ)), ph);
        float fam = hash21(vec2(id.x * 5.1 + pane * 2.3, id.y * 2.9 + pane));
        vec3 lamp = fam < 0.66 ? uLitWarm : (fam < 0.76 ? uLitPaper : uLitCool);

        // A dark pane is not one value: some hold a reflection of the mass
        // opposite, some are void, some a dim room behind the glass.
        float hg = hash21(vec2(id.x * 3.1 + pane * 1.9, id.y * 2.7));
        vec3 glass = uOff;
        if (hg < 0.24) glass = uAO;
        else if (hg > 0.86) glass = uShade;
        glass = mix(glass, lamp, lit);
        // Blinds: a lit pane with slats across it, four to a bay.
        float blind = lit * step(0.80, fam);
        if (blind > 0.5) glass = mix(glass, uShade, step(0.5, fract(f.y * 5.0)));

        col = mix(col, glass, win);

        // The frame: mullions and the transom, in the mass's own shade, so the
        // opening reads as glazing set into a wall and not as a hole punched
        // through it.
        float frame = 0.0;
        if (nc > 1.5) frame = step(abs(f.x - e1), mw);
        if (nc > 2.5) frame = max(frame, step(abs(f.x - e2), mw));
        if (tr > 0.5) frame = max(frame, step(abs(f.y - ty), mh));
        col = mix(col, band == 2.0 ? uShade : uAO, frame * inX * inY);

        // The floor slab: 1.5 reference pixels of shade, with the slab's lit
        // edge under it. Two hard steps, no blend.
        float lw = 1.2 * max(facFw.y, 1e-5);
        if (f.y < lw) col = band == 2.0 ? uShade : uAO;
        else if (f.y < 1.7 * lw) col = band == 2.0 ? uLight : uShade;

        // A recessed bay sits a step back in the wall, so a sixty-metre plane
        // breaks into cells instead of reading as one sheet of glass. Three
        // values only: set back, flush, proud.
        float bayStep = hash21(id + vec2(4.7, 0.3));
        if (bayStep < 0.30) col = mix(col, uAO, 0.55);
        else if (bayStep > 0.86) col = mix(col, uLight, 0.38);

        // Grime runs down from every sill: a hard-edged tongue of it under the
        // opening, half a floor deep, on two bays in three. A wall where every
        // sill is dirty is a wall with a texture; a wall where one in three is
        // dirty is a wall that has rained on.
        float sill = hash21(id + vec2(7.3, 2.9));
        float tongue = 1.0 - smoothstep(0.0, 0.30 + 0.45 * sill, f.y);
        if (step(0.34, sill) > 0.5) col = mix(col, uAO, tongue * 0.6);
        float streak = hash21(vec2(floor(facCell.x * 3.0), id.y * 0.31));
        if (streak > 0.94) col = mix(col, uAO, (1.0 - f.y) * 0.4);

        // Decals, tags and numbers at small scale, in ink and shade only.
        float decal = hash21(floor(facCell / vec2(2.7, 2.1)) + vec2(11.3, 5.1));
        if (decal > 0.983) col = mix(col, uShade, 0.8);
        else if (decal > 0.972) col = mix(col, uLight, 0.5);

        // Emissive at the strong end: a lit bezel band across a few bays every
        // sixth floor. It is a lamp, so it is a flat value, never a glow.
        float bezel = step(5.5, mod(id.y, 6.0)) * step(0.74, hash21(vec2(id.y, 9.2)));
        col = mix(col, uLitCool, bezel * inX * inY * 0.6);

        // Soot at the top of the mass, where the roof has washed down.
        float soot = smoothstep(uObjHeight * 0.78, uObjHeight, vWorldPos.y - uObjMinY);
        col = mix(col, uAO, soot * 0.45);
      } else if (uFacadeOn > 0.5 && abs(vWorldN.y) < 0.5 && bayPxY > 0.4) {
        // Long range. A window bay is under a pixel here, so the lattice is
        // gone — but a far tower is not unlit, it is lit cells too small to
        // resolve. Aggregate four bays and three floors into one cell and light
        // it on the same fraction: the skyline still reads as thousands of
        // lamps instead of as a silhouette.
        // Aggregate only as far as the pixel needs: a cell of three pixels
        // reads as a window, a cell of twenty reads as camouflage. A bay is
        // 4.2 m wide and a floor 3.8 m tall, so the divisor is how many bays
        // fit in three pixels.
        vec2 agg = clamp(vec2(3.0) / max(vec2(bayPxX, bayPxY), vec2(0.08)), vec2(1.0), vec2(4.0, 3.0));
        vec2 coarseId = floor(facCell / agg);
        float cell = hash21(coarseId);
        // A thousand lit cells averaged over a wall is a dim sodium mass, not
        // black with dots on it. The face carries that average; the cells only
        // decide which few of them are the bright ones. That is what makes a
        // tower read as a lit mass at 380 m and from orbit.
        vec3 body = mix(uAO, uLitWarm, 0.07 + 0.3 * occ);
        col = mix(col, body, 0.48 + 0.36 * occ);
        if (cell < occ * 0.40) col = uLitWarm;
        else if (cell < occ * 0.40 + 0.015) col = uLitPaper;
        else if (cell < occ * 0.40 + 0.09) col = uAO;
      } else {
        // Past the lattice entirely: the building is a lit mass and nothing
        // more. Its own site hash decides how lit, so the far skyline keeps
        // bright and dark blocks rather than one uniform field.
        vec3 body = mix(uAO, uLitWarm, 0.06 + 0.26 * occ);
        col = mix(col, body, 0.6 + 0.3 * occ);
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
      uBarrel: BARREL,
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
  ${BARREL_GLSL}
  uniform vec3 uLightWorld;
  varying vec3 vN;
  varying vec3 vL;
  varying float vFogDepth;
  void main() {
    vN = normalize(normalMatrix * normal);
    vL = normalize((viewMatrix * vec4(uLightWorld, 0.0)).xyz);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mv.z;
    gl_Position = barrelProject(projectionMatrix * mv);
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
      uBarrel: BARREL,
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
