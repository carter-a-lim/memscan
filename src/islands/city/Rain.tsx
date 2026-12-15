import { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  Vector3
} from "three";
import { RAIN_COUNT, isMobile } from "./config";
import { createShaderMaterial, setUniform } from "./uniforms";
import { RAIN_FRAGMENT, RAIN_VERTEX } from "./shaders";

const RADIUS = 58;
const HEIGHT = 88;

export function Rain() {
  const { points, material, seeds } = useMemo(() => {
    const count = isMobile() ? Math.round(RAIN_COUNT * 0.6) : RAIN_COUNT;
    const seeds = new Float32Array(count * 3);
    const speeds = new Float32Array(count);

    for (let i = 0; i < count; i += 1) {
      seeds[i * 3 + 0] = (Math.random() - 0.5) * RADIUS * 2;
      seeds[i * 3 + 1] = Math.random() * HEIGHT;
      seeds[i * 3 + 2] = (Math.random() - 0.5) * RADIUS * 2;
      speeds[i] = 13 + Math.random() * 15;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(seeds.slice(), 3));
    geometry.setAttribute("aSeed", new BufferAttribute(seeds, 3));
    geometry.setAttribute("aSpeed", new BufferAttribute(speeds, 1));

    const material = createShaderMaterial({
      name: "rain",
      vertexShader: RAIN_VERTEX,
      fragmentShader: RAIN_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uCam: { value: new Vector3() },
        uRadius: { value: RADIUS },
        uHeight: { value: HEIGHT }
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending
    });

    const points = new Points(geometry, material);
    points.name = "rain";
    points.frustumCulled = false;
    return { points, material, seeds };
  }, []);

  const camera = useThree((state) => state.camera);

  useFrame((state) => {
    setUniform(material, "uTime", state.clock.elapsedTime);
    setUniform(material, "uCam", camera.position);
    void seeds;
  });

  return <primitive object={points} />;
}
