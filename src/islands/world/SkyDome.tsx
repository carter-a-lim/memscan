import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry } from "three";
import { NEON, RAMP } from "./manifest";
import { world } from "./state";

/**
 * The night sky, as an inside-out dome centred on the camera.
 *
 * Deliberately not a card: a quad cannot cover rays that point upward, which is
 * the bug class that retired the multiplane cards. The dome covers every ray,
 * and its equator is the true horizon, so the band boundaries stay put as the
 * lens pitches.
 *
 * Night ladder, banded not blended: near-black indigo at the zenith, the mid
 * field the fog uses, a smog band sitting on the horizon, and a sodium line in
 * the lowest degree and a half — the city's own glow, not the sun's. Every
 * boundary carries an azimuthal wobble so no band ends on a ruled line.
 */
export function SkyDome() {
  const mesh = useRef<Mesh | null>(null);
  const camera = useThree((state) => state.camera);

  const { geometry, material } = useMemo(() => {
    const g = new SphereGeometry(6000, 48, 32);
    const c = (hex: string) => new Color(hex);
    const m = new ShaderMaterial({
      uniforms: {
        uS0: { value: c(RAMP.S0.base) },
        uS1: { value: c(RAMP.S1.base) },
        uS2: { value: c(RAMP.S2.base) },
        uSodium: { value: c(NEON.sodium) }
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uS0, uS1, uS2, uSodium;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float e = asin(clamp(d.y, -1.0, 1.0));
          float az = atan(d.z, d.x);
          float wob = 0.55 * sin(az * 9.0) + 0.30 * sin(az * 23.0 + 1.3) + 0.15 * sin(az * 57.0 + 0.7);
          float glowEdge = radians(1.5 + 0.55 * wob);
          float smogEdge = radians(9.0 + 1.6 * wob);
          float midEdge = radians(13.0 + 2.0 * wob);
          vec3 col = uS1;
          if (e < 0.0) col = uS1;
          else if (e < glowEdge) col = uSodium;
          else if (e < smogEdge) col = uS2;
          else if (e < midEdge) col = uS1;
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
  });

  return <mesh ref={mesh} geometry={geometry} material={material} renderOrder={-10} frustumCulled={false} />;
}
