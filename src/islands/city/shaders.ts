import { Vector3 } from "three";

export const STREET_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uLift;

uniform vec3 uLampA;
uniform vec3 uLampB;
uniform vec3 uLampC;
uniform vec3 uLampColorA;
uniform vec3 uLampColorB;
uniform vec3 uLampColorC;

varying vec3 vWorld;
varying float vDepth;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Smooth value noise: asphalt has grain, not tiles.
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float pool(vec3 lamp, vec3 col, vec3 p, float fres) {
  float d = distance(p, lamp);
  return exp(-d * d / 26.0) * fres;
}

void main() {
  vec2 p = vWorld.xz;
  float cityR = length(p);
  float city = 1.0 - smoothstep(230.0, 470.0, cityR);

  // Distance from the centre line of the nearest street in each direction.
  float dx = abs(mod(p.x, 22.0) - 3.5);
  float dz = abs(mod(p.y, 22.0) - 3.5);
  float roadX = 1.0 - smoothstep(3.15, 3.75, dx);
  float roadZ = 1.0 - smoothstep(3.15, 3.75, dz);
  float road = max(roadX, roadZ) * city;

  // One asphalt surface, near black, with fine grain and a depth gradient.
  float grain = vnoise(p * 1.7) * 0.5 + vnoise(p * 6.3) * 0.5;
  vec3 asphalt = vec3(0.0042, 0.0032, 0.0052) + vec3(0.0065, 0.0042, 0.0075) * grain;
  vec3 slab = vec3(0.0075, 0.0050, 0.0092) + vec3(0.005, 0.0035, 0.006) * grain;
  vec3 col = mix(slab, asphalt, road);

  // Kerbs: a soft edge, not a tile boundary.
  float kerb = (1.0 - smoothstep(0.0, 0.55, abs(dx - 3.45))) * (1.0 - roadZ)
             + (1.0 - smoothstep(0.0, 0.55, abs(dz - 3.45))) * (1.0 - roadX);
  col += vec3(0.026, 0.019, 0.022) * kerb * city * 0.6;

  // Amber centre dashes, softened.
  float centreX = 1.0 - smoothstep(0.02, 0.11, dx);
  float centreZ = 1.0 - smoothstep(0.02, 0.11, dz);
  float dashZ = smoothstep(0.42, 0.52, fract(p.y * 0.16)) * centreZ;
  float dashX = smoothstep(0.42, 0.52, fract(p.x * 0.16)) * centreX;
  col += vec3(1.0, 0.62, 0.14) * clamp(dashX + dashZ, 0.0, 1.0) * road * 0.32;

  // The creek: one channelised cross street, water instead of asphalt.
  float creek = (1.0 - smoothstep(3.2, 3.6, abs(p.y + 62.5))) * city;
  vec3 water = vec3(0.0025, 0.0075, 0.011);
  water += vec3(0.0, 0.22, 0.28) * pow(0.5 + 0.5 * sin(p.x * 0.7 + uTime * 0.6), 8.0) * 0.04;
  water += vec3(0.16, 0.18, 0.21) * (1.0 - smoothstep(0.02, 0.1, abs(abs(p.y + 62.5) - 3.4))) * 0.3;
  col = mix(col, water, creek);

  vec3 viewDir = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 5.0);

  // Wetness: broad smooth patches, never cell shaped.
  float wet = smoothstep(0.3, 0.9, vnoise(p * 0.31 + 11.0)) * road;
  col += uFogColor * fres * road * 0.28;

  // Three lamp pools, radial and soft, with the specular streak that belongs
  // under each one: a smear on the road that follows the view.
  vec3 pools = vec3(0.0);
  float streak = 0.0;
  if (road > 0.01) {
    vec3 lamps[3] = vec3[3](uLampA, uLampB, uLampC);
    vec3 lampColors[3] = vec3[3](uLampColorA, uLampColorB, uLampColorC);
    for (int i = 0; i < 3; i++) {
      vec3 lamp = lamps[i];
      vec2 delta = p - lamp.xz;
      float d2 = dot(delta, delta);
      if (d2 > 900.0) continue;
      pools += lampColors[i] * exp(-d2 / 12.0) * 0.1;

      float lateral = exp(-pow(delta.x / 0.85, 2.0));
      float along = exp(-pow(delta.y / 5.0, 2.0));
      streak += lateral * along * lampColors[i].g;
    }
    pools *= (0.35 + 0.65 * fres);
    col += pools;
    col += vec3(1.0, 0.62, 0.26) * streak * wet * (0.2 + fres) * 0.16;
  }

  // Neon reflections: vertical smears keyed by column, smoothed along z.
  float column = vnoise(vec2(p.x * 0.22, 0.0));
  vec3 neon = column < 0.42
    ? vec3(1.0, 0.55, 0.16)
    : (column < 0.72 ? vec3(1.0, 0.12, 0.36) : (column < 0.9 ? vec3(0.0, 0.8, 0.95) : vec3(0.95, 0.9, 0.1)));
  float smear = smoothstep(0.55, 0.95, vnoise(vec2(p.x * 0.5, p.y * 0.04)));
  col += neon * smear * wet * (0.2 + fres * 0.8) * 0.22;

  // From orbit the streets are the light and the blocks are the dark, with
  // arterials carrying two to three times a side street.
  float ix = floor((p.x - 3.5) / 22.0 + 0.5);
  float iz = floor((p.y - 3.5) / 22.0 + 0.5);
  float artX = step(0.5, fract(ix / 3.0));
  float artZ = step(0.5, fract(iz / 3.0));
  float arterial = max(artX * (1.0 - roadZ), artZ * (1.0 - roadX));
  float artScale = mix(1.0, 2.6, arterial);

  float coreW = mix(1.6, 3.4, arterial);
  float core = 1.0 - smoothstep(0.15, coreW, min(dx, dz));
  col += vec3(1.0, 0.66, 0.26) * uLift * core * city * 0.62 * artScale;
  col += vec3(1.0, 0.34, 0.16) * uLift * road * (1.0 - core) * 0.2 * artScale;
  col *= mix(1.0, 0.5, uLift * (1.0 - road) * city);

  vec3 terrain = vec3(0.0035, 0.0028, 0.006) + vec3(0.004, 0.002, 0.006) * vnoise(p * 0.6);
  col = mix(terrain, col, city);

  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>
}
`;

export const STREET_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying float vDepth;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mv = viewMatrix * world;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const SKY_VERTEX = /* glsl */ `
varying vec3 vWorld;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uHaze;
uniform vec3 uSmog;
uniform vec3 uZenith;

varying vec3 vWorld;

void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  float h = clamp(dir.y, -1.0, 1.0);

  vec3 col = mix(uHaze, uSmog, smoothstep(-0.02, 0.2, h));
  col = mix(col, uZenith, smoothstep(0.16, 0.66, h));
  col = mix(vec3(0.012, 0.005, 0.009), col, smoothstep(-0.16, 0.005, h));

  float band = exp(-pow((h - 0.008) / 0.045, 2.0));
  col += vec3(1.0, 0.5, 0.16) * band * 0.3;

  float drift = 0.5 + 0.5 * sin(dir.x * 8.0 + dir.z * 6.0 + h * 5.0);
  col *= 0.955 + drift * 0.06;

  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>
}
`;

export const RAIN_VERTEX = /* glsl */ `
uniform float uTime;
uniform vec3 uCam;
uniform float uRadius;
uniform float uHeight;

attribute vec3 aSeed;
attribute float aSpeed;

varying float vFade;

void main() {
  float fall = mod(aSeed.y - uTime * aSpeed, uHeight);
  vec3 p = vec3(uCam.x + aSeed.x, uCam.y + uHeight * 0.5 - fall, uCam.z + aSeed.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.6, -mv.z);
  gl_PointSize = clamp((1.4 + aSpeed * 0.1) * (240.0 / depth), 1.0, 7.0);
  vFade = (1.0 - smoothstep(uRadius * 0.45, uRadius * 1.2, depth)) * smoothstep(0.0, 5.0, depth);
  gl_Position = projectionMatrix * mv;
}
`;

export const RAIN_FRAGMENT = /* glsl */ `
varying float vFade;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = 1.0 - smoothstep(0.06, 0.5, length(c));
  gl_FragColor = vec4(0.62, 0.82, 1.0, vFade * d * 0.5);
}
`;

export const BEACON_VERTEX = /* glsl */ `
uniform float uTime;

attribute float aPhase;

varying float vOn;

void main() {
  vOn = step(0.55, fract(uTime * 0.2 + aPhase));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp((2.2 + vOn * 3.8) * (260.0 / max(1.0, -mv.z)), 1.0, 12.0);
  gl_Position = projectionMatrix * mv;
}
`;

export const BEACON_FRAGMENT = /* glsl */ `
varying float vOn;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = 1.0 - smoothstep(0.1, 0.5, length(c));
  gl_FragColor = vec4(1.0, 0.18, 0.44, (0.26 + vOn * 0.74) * d);
}
`;

export const TRAFFIC_VERTEX = /* glsl */ `
uniform float uDpr;

attribute vec3 aColor;

varying vec3 vColor;
varying float vFade;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = max(0.4, -mv.z);
  gl_PointSize = clamp((150.0 / depth) * uDpr, 2.2 * uDpr, 9.0 * uDpr);
  vColor = aColor;
  vFade = 1.0 - smoothstep(1400.0, 2400.0, depth);
  gl_Position = projectionMatrix * mv;
}
`;

export const TRAFFIC_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vFade;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.1, 0.5, d);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a * vFade);
}
`;

export const FX_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uGlitch;
uniform float uAberration;
uniform vec2 uResolution;
uniform float uGrain;
uniform float uScan;
uniform vec2 uLight;
uniform float uRay;
uniform float uGrade;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 p = uv;

  float row = hash21(vec2(floor(uv.y * 96.0), floor(uTime * 22.0)));
  float band = step(0.975, row);
  p.x += band * uGlitch * (hash21(vec2(floor(uv.y * 48.0), 7.0)) - 0.5) * 0.07;

  vec2 dir = uv - 0.5;
  float edge = dot(dir, dir);
  float ab = uAberration * (0.35 + edge * 3.2) + uGlitch * 0.003;

  float r = texture2D(inputBuffer, p + dir * ab).r;
  float g = inputColor.g;
  float b = texture2D(inputBuffer, p - dir * ab).b;
  vec3 col = vec3(r, g, b);

  float scan = 0.5 + 0.5 * sin(uv.y * uResolution.y * 2.4 + uTime * 2.0);
  col *= 1.0 - uScan * 0.05 * scan;

  float n = hash21(uv * uResolution + fract(uTime) * 137.0);
  col += (n - 0.5) * uGrain;

  // God rays: march the frame toward the warm source and keep what is brighter
  // than the fog. Eight taps, gated to the street where the light is.
  if (uRay > 0.001) {
    vec2 step = (uLight - uv) / 8.0;
    vec2 p2 = uv;
    float acc = 0.0;
    for (int i = 0; i < 8; i++) {
      p2 += step;
      vec3 s = texture2D(inputBuffer, clamp(p2, 0.001, 0.999)).rgb;
      acc += max(0.0, dot(s, vec3(0.2126, 0.7152, 0.0722)) - 0.55);
    }
    acc /= 8.0;
    float fall = smoothstep(1.25, 0.1, distance(uv, uLight));
    col += vec3(1.0, 0.70, 0.38) * acc * uRay * fall * 1.6;
  }

  float v = smoothstep(1.02, 0.3, length(dir * vec2(1.06, 1.0)));
  col *= mix(1.0, v, 0.62);

  if (uGrade > 0.001) {
    // Filmic curve first: open the mids, keep the toe at black so the street
    // still has shadows, and roll the highlights off so lights can be hot
    // without clipping to white.
    col = max(col, vec3(0.0));
    col = col / (col + vec3(0.72)) * 1.72;
    col = pow(col, vec3(0.94));

    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float sh = 1.0 - smoothstep(0.02, 0.42, l);
    float hi = smoothstep(0.38, 1.05, l);

    // Split tone by multiplication, so the shadow end cools without a milk
    // floor and the warm end only takes the colours that are already bright.
    col *= mix(vec3(0.86, 0.97, 1.24), vec3(1.0), smoothstep(0.0, 0.35, l));
    col *= mix(vec3(1.0), vec3(1.10, 0.97, 0.80), hi * 0.9);

    col = mix(col, smoothstep(-0.05, 1.05, col), 0.34);
    col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.12);
    // A hair of lift so the darks are black-violet rather than dead, and a
    // touch more in the blue channel where the fog already is.
    col += vec3(0.007, 0.008, 0.012);
  }

  outputColor = vec4(col, 1.0);
}
`;

export const NOOP = Vector3;

export const MOTES_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uSpan;

attribute vec3 aSeed;
attribute vec3 aDrift;

varying float vLife;
varying float vWarm;

void main() {
  float life = fract(aSeed.y + uTime * aDrift.y * 0.06);
  float rise = life * uSpan;
  float wobble = sin(uTime * 0.7 + aSeed.x * 1.7) * 0.34 + sin(uTime * 1.9 + aSeed.z * 2.3) * 0.12;
  vec3 p = vec3(
    aSeed.x + aDrift.x * rise * 0.4 + wobble,
    0.12 + rise,
    aSeed.z + aDrift.z * rise * 0.4 + wobble * 0.6
  );

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(0.5, -mv.z);
  gl_PointSize = clamp(26.0 / depth, 1.0, 9.0);
  vLife = life;
  vWarm = step(0.5, 0.9 - fract(aSeed.x * 3.7));
  gl_Position = projectionMatrix * mv;
}
`;

export const MOTES_FRAGMENT = /* glsl */ `
varying float vLife;
varying float vWarm;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  if (r > 0.5) discard;
  float core = pow(1.0 - r * 2.0, 2.2);
  // Fade in off the ground and out near the top of the drift.
  float envelope = smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
  vec3 tint = mix(vec3(1.0, 0.55, 0.26), vec3(0.72, 0.86, 1.0), vWarm);
  gl_FragColor = vec4(tint * core * envelope * 0.11, core * envelope * 0.5);
}
`;
