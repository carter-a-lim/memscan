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
uniform float uLift;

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

void main() {
  vec3 n = normalize(vNormalW);
  bool roof = n.y > 0.5;

  // Mass: dark at the street, hazier toward the top, with a sodium bounce low.
  float hFac = clamp(vWorld.y / 95.0, 0.0, 1.0);
  vec3 base = mix(vec3(0.004, 0.002, 0.007), vec3(0.022, 0.012, 0.03), pow(hFac, 0.72));
  base += vec3(0.024, 0.011, 0.005) * exp(-vWorld.y / 17.0);

  vec3 viewDir = normalize(cameraPosition - vWorld);
  float face = 0.62 + 0.38 * max(dot(n, viewDir), 0.0);
  vec3 col = base * face;

  if (!roof) {
    bool xFace = abs(n.x) > 0.5;
    vec2 metres = xFace
      ? vec2(vLocal.z * vScale.z, vLocal.y * vScale.y)
      : vec2(vLocal.x * vScale.x, vLocal.y * vScale.y);

    // One tile covers 24 x 30 m of facade: windows land at 1.5 x 0.95 m.
    vec2 uv = metres / vec2(24.0, 30.0) + vec2(vSeed * 9.0, vSeed * 5.0);
    float mask = texture2D(uWindows, uv).a;
    float lit = smoothstep(0.4, 0.85, mask);
    col += toneColor(vSeed) * lit * (0.55 + 0.3 * vSeed) * (1.0 - uLift * 0.35);

    // Silhouette trim: a 7 cm line at the top and on the vertical corners.
    float span = xFace ? vScale.z : vScale.x;
    float sideCoord = xFace ? abs(vLocal.z) : abs(vLocal.x);
    float topTrim = smoothstep(0.5 - 0.07 / max(vScale.y, 1.0), 0.5, vLocal.y);
    float sideTrim = smoothstep(0.5 - 0.07 / max(span, 1.0), 0.5, sideCoord);
    col += toneColor(vSeed + 0.37) * (topTrim * 0.34 + sideTrim * 0.1);
  } else {
    col = vec3(0.008, 0.006, 0.013) + vec3(0.012, 0.008, 0.02) * vSeed;
  }

  // From orbit the town reads as a warm mass rather than window noise.
  col += vec3(1.0, 0.5, 0.2) * uLift * (0.16 + 0.3 * fract(vSeed * 7.31));
  col += vec3(1.0, 0.2, 0.38) * uLift * 0.05;

  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>
}
`;
