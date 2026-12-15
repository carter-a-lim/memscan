import { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { nearestLamps } from "./lamps";
import { Color, PlaneGeometry, Vector3, type Mesh, type ShaderMaterial } from "three";
import { FOG_COLOR, FOG_FAR, PLANE } from "./config";
import { createShaderMaterial, setUniform } from "./uniforms";
import { STREET_FRAGMENT, STREET_VERTEX } from "./shaders";
import { sceneState } from "./state";

export function Ground() {
  const camera = useThree((state) => state.camera);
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
        uLift: { value: 1 },
        uLampA: { value: new Vector3() },
        uLampB: { value: new Vector3() },
        uLampC: { value: new Vector3() },
        uLampColorA: { value: new Color(0xff9a3d) },
        uLampColorB: { value: new Color(0xff9a3d) },
        uLampColorC: { value: new Color(0xff9a3d) }
      }
    });
    const geometry = new PlaneGeometry(PLANE, PLANE, 1, 1);
    return { geometry, material };
  }, []);

  const frame = useMemo(() => ({ count: 0 }), []);

  useFrame((state) => {
    setUniform(material, "uTime", state.clock.elapsedTime);
    setUniform(material, "uFogDensity", sceneState.fog);
    setUniform(material, "uLift", sceneState.lift);

    frame.count += 1;
    if (frame.count % 6 !== 0) return;
    nearestLamps(camera.position.x, camera.position.z, 3).forEach((lamp, index) => {
      const key = ["A", "B", "C"][index];
      setUniform(material, `uLamp${key}`, new Vector3(lamp.x, lamp.y, lamp.z));
      setUniform(material, `uLampColor${key}`, lamp.color);
    });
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
