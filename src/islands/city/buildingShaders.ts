export const BUILDING_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
varying vec3 vScale;
varying float vSeed;
varying float vDepth;

void main() {
  #ifdef USE_INSTANCING
    mat4 im = instanceMatrix;
  #else
    mat4 im = mat4(1.0);
  #endif

  vScale = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
  vLocal = position;
  vNormalW = normalize(normal);

  vec4 world = modelMatrix * im * vec4(position, 1.0);
  vWorld = world.xyz;
  vSeed = fract(sin(dot(im[3].xz, vec2(12.9898, 78.233))) * 43758.5453);

  vec4 mv = viewMatrix * world;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const BUILDING_FRAGMENT = /* glsl */ `
uniform sampler2D uWindows;
uniform vec3 uFogColor;
uniform float uFogDensity;

// The three nearest lamps, fed from the same list that draws the lamp heads.
uniform vec3 uLampA;
uniform vec3 uLampB;
uniform vec3 uLampC;
uniform vec3 uLampColorA;
uniform vec3 uLampColorB;
uniform vec3 uLampColorC;

varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
varying vec3 vScale;
varying float vSeed;
varying float vDepth;

vec3 toneColor(float s) {
  if (s < 0.62) return vec3(1.0, 0.55, 0.22);
  if (s < 0.87) return vec3(1.0, 0.17, 0.40);
  if (s < 0.96) return vec3(0.0, 0.80, 0.95);
  return vec3(1.0, 0.92, 0.10);
}

// A lamp is a point: without this, a wall one metre away and a wall twenty
// metres away get the same value and the street reads flat.
vec3 lampLight(vec3 p, vec3 n) {
  vec3 total = vec3(0.0);
  float d;
  float nDot;

  d = distance(p, uLampA);
  nDot = max(dot(n, normalize(uLampA - p)), 0.0);
  total += uLampColorA * exp(-d * d / 380.0) * (0.18 + 0.82 * nDot) * 0.38;

  d = distance(p, uLampB);
  nDot = max(dot(n, normalize(uLampB - p)), 0.0);
  total += uLampColorB * exp(-d * d / 380.0) * (0.18 + 0.82 * nDot) * 0.38;

  d = distance(p, uLampC);
  nDot = max(dot(n, normalize(uLampC - p)), 0.0);
  total += uLampColorC * exp(-d * d / 380.0) * (0.18 + 0.82 * nDot) * 0.38;

  return total;
}

void main() {
  vec3 n = normalize(vNormalW);
  bool roof = n.y > 0.5;

  float hFac = clamp(vWorld.y / 95.0, 0.0, 1.0);
  vec3 base = mix(vec3(0.004, 0.002, 0.007), vec3(0.022, 0.012, 0.03), pow(hFac, 0.72));
  base += vec3(0.006, 0.003, 0.001) * exp(-vWorld.y / 17.0);

  vec3 viewDir = normalize(cameraPosition - vWorld);
  float face = 0.62 + 0.38 * max(dot(n, viewDir), 0.0);
  vec3 col = base * face;

  if (!roof) {
    bool xFace = abs(n.x) > 0.5;
    // Metres measured up from the pavement, not from the middle of the box:
    // vLocal runs -0.5..0.5, so the height needs its half added back.
    float metersUp = (vLocal.y + 0.5) * vScale.y;
    vec2 metres = xFace
      ? vec2(vLocal.z * vScale.z, metersUp)
      : vec2(vLocal.x * vScale.x, metersUp);

    // Floors every 3.5 m and mullions every 6 m, so the mass has structure
    // even where no window is lit.
    float floorBand = smoothstep(0.06, 0.0, fract(metres.y / 3.5));
    float mullion = smoothstep(0.05, 0.0, fract(metres.x / 6.0));
    col *= 1.0 - floorBand * 0.28 - mullion * 0.16;

    // Ground floor: the residential module stops at 4.5 m. Below that every
    // building is a different object — plinth, shop glass, awning line.
    float base = 1.0 - smoothstep(4.2, 4.6, metres.y);
    if (base > 0.001) {
      // Shopfront: a 2.4 m glass band between mullions, one bay in three lit.
      // A plinth is darker than the wall above it. Darken first, then light
      // the bays on top; never the other way round.
      col = mix(col, vec3(0.0022, 0.0016, 0.003), base * 0.9);

      float bays = (metres.x + vSeed * 7.0) / 3.2;
      float mullionMask = smoothstep(0.05, 0.0, abs(fract(bays) - 0.5) - 0.45);
      float litBay = step(0.78, fract(vSeed * 13.7 + floor(bays) * 0.617));
      float band = smoothstep(0.5, 1.0, metres.y) * (1.0 - smoothstep(2.9, 3.2, metres.y));
      // Fade the bays with distance, or forty of them average into one flat
      // grey band across the plinth — which is what they were doing.
      float nearFade = 1.0 - smoothstep(38.0, 110.0, vDepth);
      float shopGlass = band * litBay * (1.0 - mullionMask) * nearFade;

      vec3 shop = mix(vec3(1.0, 0.62, 0.26), vec3(1.0, 0.3, 0.45), step(0.8, fract(vSeed * 5.1)));
      col += shop * shopGlass * base * 0.5;
      // Awning: a 2 cm line, not a band.
      col += vec3(1.0, 0.6, 0.24) * smoothstep(0.02, 0.0, abs(metres.y - 3.36)) * base * 0.3;
      col += vec3(0.02, 0.017, 0.02) * smoothstep(0.02, 0.0, metres.y) * base;
    }

    // One tile covers 24 x 30 m of facade: windows land at 1.5 x 0.95 m.
    vec2 uv = metres / vec2(24.0, 30.0) + vec2(vSeed * 9.0, vSeed * 5.0);
    float mask = texture2D(uWindows, uv).a;
    float lit = smoothstep(0.4, 0.85, mask);

    // Each cell is 1 px of a 2 px pitch on a 32 x 64 tile: recess it with a
    // dark frame and let the sill catch the lamp.
    vec2 cellUv = fract(uv * vec2(32.0, 64.0));
    vec2 edge = min(cellUv, 1.0 - cellUv);
    float frame = 1.0 - smoothstep(0.06, 0.16, min(edge.x, edge.y));
    float sill = (1.0 - smoothstep(0.02, 0.09, cellUv.y)) * lit;

    col *= 1.0 - frame * 0.5 * lit;
    col += toneColor(vSeed) * lit * (0.62 + 0.24 * vSeed);
    col += toneColor(vSeed) * sill * 0.55;

    float span = xFace ? vScale.z : vScale.x;
    float sideCoord = xFace ? abs(vLocal.z) : abs(vLocal.x);
    float topTrim = smoothstep(0.5 - 0.07 / max(vScale.y, 1.0), 0.5, vLocal.y);
    float sideTrim = smoothstep(0.5 - 0.07 / max(span, 1.0), 0.5, sideCoord);
    col += toneColor(vSeed + 0.37) * (topTrim * 0.34 + sideTrim * 0.1);

    col += lampLight(vWorld, n) * (0.32 + 0.68 * lit);
  } else {
    col = vec3(0.008, 0.006, 0.013) + vec3(0.012, 0.008, 0.02) * vSeed;
    col += toneColor(vSeed * 3.7) * (0.01 + 0.03 * fract(vSeed * 11.3));
  }

  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>
}
`;
