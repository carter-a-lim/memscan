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

export const STREET_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uLift;

varying vec3 vWorld;
varying float vDepth;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 cell = mod(p, 22.0);
  float cityR = length(p);
  float city = 1.0 - smoothstep(250.0, 320.0, cityR);
  float roadX = 1.0 - step(7.0, cell.x);
  float roadZ = 1.0 - step(7.0, cell.y);
  float road = max(roadX, roadZ) * city;
  float streetGrid = road;

  vec3 asphalt = vec3(0.006, 0.003, 0.010);
  vec3 slab = vec3(0.010, 0.006, 0.016);
  vec3 col = mix(slab, asphalt, road);

  float lod = 1.0 - smoothstep(90.0, 480.0, vDepth);

  // kerb line along the block edge
  float kerbZ = (1.0 - step(0.4, cell.x - 7.0)) * (1.0 - roadZ);
  float kerbX = (1.0 - step(0.4, cell.y - 7.0)) * (1.0 - roadX);
  col += vec3(0.13, 0.07, 0.1) * max(kerbX, kerbZ) * 0.34 * lod;

  // amber centre dashes, never across intersections
  float centreZ = 1.0 - smoothstep(0.05, 0.18, abs(cell.x - 3.5));
  float centreX = 1.0 - smoothstep(0.05, 0.18, abs(cell.y - 3.5));
  float dashZ = step(0.44, fract(p.y * 0.16)) * centreZ * (1.0 - roadZ);
  float dashX = step(0.44, fract(p.x * 0.16)) * centreX * (1.0 - roadX);
  float dash = clamp(dashZ + dashX, 0.0, 1.0);
  col += vec3(1.0, 0.62, 0.12) * dash * 0.3 * mix(0.6, 1.0, lod);

  // sodium pools under the street lamps
  float lampZ = pow(0.5 + 0.5 * cos(p.y * 0.5236), 36.0);
  float lampX = pow(0.5 + 0.5 * cos(p.x * 0.5236), 36.0);
  float poolZ = exp(-pow((abs(cell.x - 3.5) - 3.0) / 1.2, 2.0));
  float poolX = exp(-pow((abs(cell.y - 3.5) - 3.0) / 1.2, 2.0));
  col += vec3(1.0, 0.52, 0.16) * (lampZ * poolZ * (1.0 - roadZ) + lampX * poolX * (1.0 - roadX)) * 0.4;

  // the creek: one channelised cross street, water instead of asphalt
  float creek = (1.0 - smoothstep(3.3, 3.45, abs(p.y + 62.5))) * city;
  vec3 water = vec3(0.003, 0.009, 0.013);
  float ripple = 0.5 + 0.5 * sin(p.x * 0.9 + uTime * 0.7);
  water += vec3(0.0, 0.24, 0.3) * pow(ripple, 6.0) * 0.05;
  float bank = 1.0 - smoothstep(0.06, 0.14, abs(abs(p.y + 62.5) - 3.4));
  water += vec3(0.28, 0.3, 0.34) * bank * 0.35;
  col = mix(col, water, creek);

  // wet sheen and reflected neon, stretched down the view
  vec3 viewDir = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 4.0);

  float wetN = hash21(floor(p * 0.9) * 0.31) * 0.5 + hash21(floor(p * 5.3) * 0.71) * 0.5;
  float wet = smoothstep(0.42, 0.95, wetN) * road * lod;
  col += vec3(0.8, 0.28, 0.15) * wet * fres * 0.3;
  col += uFogColor * fres * road * 0.34;

  vec2 smear = vec2(p.x * 1.05, p.y * 0.07);
  float streak = hash21(floor(smear));
  vec3 neon = streak < 0.42 ? vec3(1.0, 0.55, 0.16) : (streak < 0.72 ? vec3(1.0, 0.12, 0.36) : (streak < 0.9 ? vec3(0.0, 0.8, 0.95) : vec3(0.95, 0.9, 0.1)));
  col += neon * pow(streak, 2.2) * (wet + creek * 0.7) * (0.3 + fres) * 0.5 * lod;

  // From orbit the streets are the light and the blocks are the dark: a narrow
  // emissive core down each road, plus the sodium bleed either side of it.
  float coreZ = 1.0 - smoothstep(0.12, 0.62, abs(cell.x - 3.5));
  float coreX = 1.0 - smoothstep(0.12, 0.62, abs(cell.y - 3.5));
  float core = max(coreZ * (1.0 - roadZ), coreX * (1.0 - roadX)) * city;
  float verge = road * (1.0 - core) * city;
  col += vec3(1.0, 0.66, 0.26) * uLift * core * 1.15;
  col += vec3(1.0, 0.34, 0.16) * uLift * verge * 0.22;
  col *= mix(1.0, 0.55, uLift * (1.0 - road) * city);

  vec3 terrain = vec3(0.004, 0.003, 0.007);
  terrain += vec3(0.004, 0.002, 0.006) * hash21(floor(p * 0.6));
  col = mix(terrain, col, city);

  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>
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

  float v = smoothstep(1.02, 0.3, length(dir * vec2(1.06, 1.0)));
  col *= mix(1.0, v, 0.86);

  outputColor = vec4(col, 1.0);
}
`;
