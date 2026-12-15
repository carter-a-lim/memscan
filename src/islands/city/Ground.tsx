import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, PlaneGeometry, type Mesh, type ShaderMaterial } from "three";
import { FOG_COLOR, FOG_FAR, PLANE } from "./config";
import { createShaderMaterial, setUniform } from "./uniforms";
import { STREET_FRAGMENT, STREET_VERTEX } from "./shaders";
import { sceneState } from "./state";

export function Ground() {
  const { geometry, material } = useMemo(() => {
    const material = createShaderMaterial({
      name: "street",
      vertexShader: STREET_VERTEX,
      fragmentShader: STREET_FRAGMENT,
      depthWrite: true,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: new Color(FOG_COLOR) },
        uFogDensity: { value: FOG_FAR },
        uLift: { value: 1 }
      }
    });
    const geometry = new PlaneGeometry(PLANE, PLANE, 1, 1);
    return { geometry, material };
  }, []);

  useFrame((state) => {
    setUniform(material, "uTime", state.clock.elapsedTime);
    setUniform(material, "uFogDensity", sceneState.fog);
    setUniform(material, "uLift", sceneState.lift);
  });

  return (
    <mesh
      name="street"
      geometry={geometry}
      material={material}
      rotation-x={-Math.PI / 2}
      position-y={0}
      renderOrder={1}
      frustumCulled={false}
    />
  );
}

export type GroundMaterial = ShaderMaterial & { uniforms: Record<string, { value: unknown }> };
export type GroundMesh = Mesh;
