import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, Vector3 } from "three";
import { isMobile } from "./config";
import { createShaderMaterial, setUniform } from "./uniforms";
import { MOTES_FRAGMENT, MOTES_VERTEX } from "./shaders";
import { nearestLamps, sharedLamps } from "./lamps";
import { WINDOW_X, WINDOW_Y, WINDOW_Z } from "./config";

const COUNT = 320;
const SPAN = 34;

/**
 * Motes and embers in the street air. Each one is born near a lamp pool or the
 * lit window, drifts up on a slow sine, and dies inside its own lifetime, so
 * the density sits where the light is instead of hanging evenly in the void.
 */
export function Atmosphere() {
  const { points, material } = useMemo(() => {
    const count = isMobile() ? 170 : COUNT;
    const seed = new Float32Array(count * 3);
    const drift = new Float32Array(count * 3);
    const lamps = sharedLamps().filter((lamp) => Math.abs(lamp.z) < 40 && Math.abs(lamp.x) < 26);
    const anchors = lamps.map((lamp) => new Vector3(lamp.x, lamp.y, lamp.z));
    anchors.push(new Vector3(WINDOW_X, WINDOW_Y, WINDOW_Z));

    for (let i = 0; i < count; i += 1) {
      const warm = i % 5 !== 0;
      const anchor = anchors[Math.floor(Math.random() * anchors.length)];
      const spread = warm ? 2.6 : 7.5;
      seed[i * 3 + 0] = anchor.x + (Math.random() - 0.5) * spread * 2;
      seed[i * 3 + 1] = Math.random();
      seed[i * 3 + 2] = anchor.z + (Math.random() - 0.5) * spread * 2;
      drift[i * 3 + 0] = (Math.random() - 0.5) * 0.5;
      drift[i * 3 + 1] = 0.28 + Math.random() * 0.5;
      drift[i * 3 + 2] = (Math.random() - 0.5) * 0.5;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(seed.slice(), 3));
    geometry.setAttribute("aSeed", new BufferAttribute(seed, 3));
    geometry.setAttribute("aDrift", new BufferAttribute(drift, 3));

    const material = createShaderMaterial({
      name: "motes",
      vertexShader: MOTES_VERTEX,
      fragmentShader: MOTES_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uSpan: { value: SPAN }
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending
    });

    const points = new Points(geometry, material);
    points.name = "motes";
    points.frustumCulled = false;
    return { points, material };
  }, []);

  useFrame((state) => {
    setUniform(material, "uTime", state.clock.elapsedTime);
  });

  return <primitive object={points} />;
}

void nearestLamps;
