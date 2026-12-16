import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry } from "three";
import { RAMP } from "./manifest";
import { smoothstep } from "./descent";
import { world } from "./state";

/**
 * The sky, as an inside-out dome centred on the camera.
 *
 * Deliberately not a card: a quad cannot cover rays that point upward, which is
 * the bug class that retired the multiplane cards. The dome covers every ray,
 * and its equator is the true horizon, so the band boundaries stay put as the
 * lens pitches.
 *
 * The register's ladder is banded, not blended: S0 high, S1 mid, S2 at the
 * horizon. The S2 horizon band is weighted by altitude — it is the one thing
 * that belongs to the two lower stations, so at 380 m the sky above the city is
 * the same flat S1 magenta the fog is closing the ground into, and no horizon
 * line can be read. Boundary edges carry a small azimuthal wobble so neither
 * band ends on a ruled line.
 */
export function SkyDome() {
  const mesh = useRef<Mesh | null>(null);
  const camera = useThree((state) => state.camera);

  const { geometry, material } = useMemo(() => {
    const g = new SphereGeometry(6000, 40, 28);
    const c = (hex: string) => new Color(hex);
    const m = new ShaderMaterial({
      uniforms: {
        uS0: { value: c(RAMP.S0.base) },
        uS1: { value: c(RAMP.S1.base) },
        uS2: { value: c(RAMP.S2.base) },
        uGold: { value: 0 }
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uS0, uS1, uS2;
        uniform float uGold;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float e = asin(clamp(d.y, -1.0, 1.0));
          float az = atan(d.z, d.x);
          float wob = 0.55 * sin(az * 9.0) + 0.30 * sin(az * 23.0 + 1.3) + 0.15 * sin(az * 57.0 + 0.7);
          float goldEdge = uGold * radians(3.2 + 1.5 * wob);
          float highEdge = radians(26.0 + 1.8 * wob);
          vec3 col = uS1;
          if (e < 0.0) col = uS1;
          else if (e < goldEdge) col = uS2;
          else if (e < highEdge) col = uS1;
          else col = uS0;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
      side: BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false
    });
    return { geometry: g, material: m };
  }, []);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    m.position.copy(camera.position);
    material.uniforms.uGold.value = smoothstep(90, 25, world.alt);
  });

  return <mesh ref={mesh} geometry={geometry} material={material} renderOrder={-10} frustumCulled={false} />;
}
