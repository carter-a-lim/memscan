import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
 type IUniform } from "three";
import { buildCity } from "./city";
import { createShaderMaterial, setUniform } from "./uniforms";
import { BEACON_FRAGMENT, BEACON_VERTEX } from "./shaders";

export function Beacons() {
  const { points, material } = useMemo(() => {
    const tops = buildCity().filter((block) => block.h > 30);
    const positions = new Float32Array(tops.length * 3);
    const phases = new Float32Array(tops.length);

    tops.forEach((block, i) => {
      positions[i * 3 + 0] = block.x;
      positions[i * 3 + 1] = block.h + 1.4;
      positions[i * 3 + 2] = block.z;
      phases[i] = Math.random();
    });

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("aPhase", new BufferAttribute(phases, 1));

    const material = createShaderMaterial({
      name: "beacons",
      vertexShader: BEACON_VERTEX,
      fragmentShader: BEACON_FRAGMENT,
      uniforms: { uTime: { value: 0 } } satisfies Record<string, IUniform>,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending
    });

    const points = new Points(geometry, material);
    points.name = "beacons";
    points.frustumCulled = false;
    return { points, material };
  }, []);

  useFrame((state) => {
    setUniform(material, "uTime", state.clock.elapsedTime);
  });

  return <primitive object={points} />;
}
