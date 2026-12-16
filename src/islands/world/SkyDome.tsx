import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BackSide, Color, Mesh, SRGBColorSpace, ShaderMaterial, SphereGeometry } from "three";
import { SKY } from "./manifest";
import { FOG_COLOR } from "./toon";

/**
 * The night sky, as an inside-out dome centred on the camera.
 *
 * Deliberately not a card: a quad cannot cover rays that point upward, which is
 * the bug class that retired the multiplane cards. The dome covers every ray,
 * and its equator is the true horizon, so the band boundaries stay put as the
 * lens pitches.
 *
 * The dome is a light-pollution glow, not a horizon line. A city this size
 * throws its own light into the smog above it, so brightness falls with
 * elevation from the horizon to the void — as flat rungs, never a blend, with
 * an azimuthal lobe so no rung ends on a ruled line and no seam crosses the
 * frame. The lowest rung is the sodium the smog holds; the fog is the rung at
 * the horizon exactly, so the far ground dissolves into the dome instead of
 * meeting it in a line.
 */
export function SkyDome() {
  const mesh = useRef<Mesh | null>(null);
  const camera = useThree((state) => state.camera);

  const { geometry, material } = useMemo(() => {
    const g = new SphereGeometry(6000, 48, 32);
    const c = (hex: string) => new Color(hex);
    const m = new ShaderMaterial({
      uniforms: {
        uGlow: { value: c(SKY.glow) },
        // The dome's floor is the live haze: the ground fogs into the same value
        // the dome sits on, so the horizon is a glow and not a line across the
        // frame. Copied per frame in sRGB, because the mass uniform is raw
        // ladder components and a Color uniform is working-space.
        uFogRung: { value: c(SKY.fog) },
        uSmog: { value: c(SKY.smog) },
        uMid: { value: c(SKY.mid) },
        uZenith: { value: c(SKY.zenith) }
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uGlow, uFogRung, uSmog, uMid, uZenith;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float e = degrees(asin(clamp(d.y, -1.0, 1.0)));
          float az = atan(d.z, d.x);

          // The city's own light: a broad lobe over the downtown, a second over
          // the far cluster, so the glow belongs to this city and not to a
          // compass. Everything below is a function of it.
          float lobe =
            1.0 +
            0.30 * sin(az * 1.0 + 0.35) +
            0.16 * sin(az * 3.0 - 1.15) +
            0.08 * sin(az * 7.0 + 2.1);

          // The glow is quantised into twenty rungs of the ladder between the
          // sodium floor and the void: a rung boundary a few levels from its
          // neighbour reads as air, not as a seam, and the whole dome still
          // abuts values instead of blending them.
          float h = clamp(e / (22.0 * lobe), 0.0, 1.0);
          float wob = 0.012 * sin(az * 11.0 + 0.4) + 0.008 * sin(az * 29.0 - 0.9);
          float q = floor(clamp(h + wob, 0.0, 1.0) * 20.0) / 20.0;

          // Below the horizon the dome is the live haze: the same tone the far
          // ground fades to, so their meeting cannot draw a line.
          vec3 col = uFogRung;
          if (e >= 0.0) {
            if (q < 0.12) col = mix(uGlow, uFogRung, q / 0.12);
            else if (q < 0.32) col = mix(uFogRung, uSmog, (q - 0.12) / 0.2);
            else if (q < 0.62) col = mix(uSmog, uMid, (q - 0.32) / 0.3);
            else col = mix(uMid, uZenith, (q - 0.62) / 0.38);
          }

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
    const haze = material.uniforms.uFogRung.value as Color;
    const v = FOG_COLOR.value;
    haze.setRGB(v.x, v.y, v.z, SRGBColorSpace);
  });

  return <mesh ref={mesh} geometry={geometry} material={material} renderOrder={-10} frustumCulled={false} />;
}
