import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { END_Z } from "./config";
import { steamTexture } from "./textures";

const PUFFS = 5;

/**
 * Steam off the vent by the window. Each puff is a soft caustic-free blob that
 * grows and thins as it rises, and each starts on its own phase, so there is no
 * shared edge to give the sprite away.
 */
export function Steam() {
  const puffs = useMemo(() => {
    const texture = steamTexture();
    return Array.from({ length: PUFFS }, (_, i) => {
      const material = new MeshBasicMaterial({
        map: texture,
        color: 0xcdd6e6,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false
      });
      const mesh = new Mesh(new PlaneGeometry(1, 1), material);
      mesh.position.set(2.4, 6.7, END_Z + 0.5);
      return { mesh, material, phase: i / PUFFS };
    });
  }, []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (const { mesh, material, phase } of puffs) {
      const life = (t * 0.11 + phase) % 1;
      const scale = 1.1 + life * 3.4;
      mesh.scale.set(scale, scale, 1);
      mesh.position.set(
        2.4 + Math.sin(t * 0.32 + phase * 6.3) * 0.22 + life * 0.5,
        6.7 + life * 5.6,
        END_Z + 0.5
      );
      mesh.rotation.z = Math.sin(t * 0.18 + phase * 4.1) * 0.12;
      // Fade in, then out: nothing appears or disappears on a hard edge.
      material.opacity = Math.sin(Math.PI * life) * 0.075;
    }
  });

  return (
    <group>
      {puffs.map(({ mesh }, i) => (
        <primitive key={i} object={mesh} />
      ))}
    </group>
  );
}
