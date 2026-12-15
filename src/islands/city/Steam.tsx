import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry
} from "three";
import { END_Z } from "./config";
import { glowTexture } from "./textures";

/**
 * Steam off the vent beside the window. Three soft planes stacked upward, each
 * breathing on its own phase, so the air above the street is never still.
 */
export function Steam() {
  const group = useRef<Group>(null);

  const plumes = useMemo(() => {
    const texture = glowTexture();
    return [0, 1, 2].map((i) => {
      const material = new MeshBasicMaterial({
        map: texture,
        color: 0xb9c4d8,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false
      });
      const mesh = new Mesh(new PlaneGeometry(1.5 + i * 0.75, 1.5 + i * 0.75), material);
      mesh.position.set(2.4 + i * 0.12, 7.35 + i * 0.85, END_Z + 0.5);
      return { mesh, material, phase: i * 2.1 };
    });
  }, []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (const { mesh, material, phase } of plumes) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.45 + phase);
      material.opacity = 0.035 + pulse * 0.05;
      mesh.position.x += Math.sin(t * 0.3 + phase) * 0.0008;
      mesh.rotation.z = Math.sin(t * 0.22 + phase) * 0.08;
    }
  });

  return (
    <group ref={group}>
      {plumes.map(({ mesh }, i) => (
        <primitive key={i} object={mesh} />
      ))}
    </group>
  );
}
