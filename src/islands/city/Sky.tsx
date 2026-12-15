import { useMemo } from "react";
import { BackSide, Color, SphereGeometry } from "three";
import { createShaderMaterial } from "./uniforms";
import { SKY_FRAGMENT, SKY_VERTEX } from "./shaders";

export function Sky() {
  const { geometry, material } = useMemo(() => {
    const geometry = new SphereGeometry(1500, 32, 20);
    const material = createShaderMaterial({
      name: "sky",
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: {
        uHaze: { value: new Color("#5a1810") },
        uSmog: { value: new Color("#22101f") },
        uZenith: { value: new Color("#04070b") }
      },
      side: BackSide,
      depthWrite: false
    });
    return { geometry, material };
  }, []);

  return (
    <mesh
      name="sky"
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={-1}
    />
  );
}
