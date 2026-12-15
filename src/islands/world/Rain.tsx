import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { PlaneGeometry, ShaderMaterial } from "three";
import { TIMING } from "./manifest";
import { world } from "./state";

/**
 * 2D anime rain: thin white streaks drawn in screen space, not volumetric
 * particles. Three bands of columns at different lengths, widths and speeds so
 * it reads as depth without a single extra draw call, and the whole thing is
 * stepped to 12 fps by quantising the time uniform — the strobe is the point.
 * Ground splashes are 4 px horizontal dashes on an 8 fps step, and they only
 * exist where there is a ground in frame.
 */
const vertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform float uT;
  uniform float uRain;
  uniform float uSplash;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n * 78.233 + 12.9898) * 43758.5453); }

  void main() {
    float a = 0.0;
    for (int i = 0; i < 3; i++) {
      float bi = float(i);
      float cols = 44.0 + bi * 38.0;
      float cell = vUv.x * cols;
      float id = floor(cell);
      float f = fract(cell);
      float r1 = hash(id + bi * 17.0);
      float r2 = hash(id * 3.7 + bi * 41.0);
      float x = 0.4 + r1 * 0.2;
      float speed = (0.55 + r2 * 0.9) * (1.0 + bi * 0.55);
      float head = fract(uT * speed * 1.6 + r1 * 7.0);
      float len = 0.017 + r2 * 0.013;
      float dx = (vUv.y - head) * 0.14;
      float w = 0.0010 + bi * 0.0006;
      float inX = 1.0 - smoothstep(0.0, w, abs(f - x - dx));
      float inY = step(head - len, vUv.y) * step(vUv.y, head);
      a = max(a, inX * inY * (0.46 - bi * 0.1));
    }

    float splash = 0.0;
    if (uSplash > 0.5) {
      float step8 = floor(uT * 0.666);
      float c2 = floor(vUv.x * 26.0);
      float r3 = hash(c2 * 5.1 + step8 * 3.0);
      float sy = 0.02 + r3 * 0.11;
      float blink = step(0.35, fract(r3 * 3.0 + step8 * 0.13));
      float inX2 = 1.0 - step(0.034, abs(fract(vUv.x * 26.0) - 0.5));
      float inY2 = 1.0 - smoothstep(0.0, 0.0011, abs(vUv.y - sy));
      splash = inX2 * inY2 * blink * 0.4;
    }

    float v = max(a * uRain, splash * uRain);
    gl_FragColor = vec4(0.937, 0.922, 0.894, v);
  }
`;

export function Rain({ aspect }: { aspect: number }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uT: { value: 0 }, uRain: { value: 0 }, uSplash: { value: 0 } },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false
      }),
    []
  );
  const geometry = useMemo(() => new PlaneGeometry(1, 1), []);

  useFrame((state) => {
    const t = Math.floor(state.clock.elapsedTime * TIMING.rainFps) / TIMING.rainFps;
    material.uniforms.uT.value = t;
    material.uniforms.uRain.value = world.rain;
    material.uniforms.uSplash.value = world.alt < 40 ? 1 : 0;
  });

  return (
    <mesh
      geometry={geometry}
      material={material}
      position={[0, 0, -0.9]}
      scale={[2 * aspect * 1.02, 2.04, 1]}
      renderOrder={9}
      frustumCulled={false}
    />
  );
}
