import { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BoxGeometry, Color, InstancedMesh, Object3D, Vector3, type ShaderMaterial } from "three";
import { buildCity } from "./city";
import { FOG_COLOR, FOG_FAR } from "./config";
import { windowTexture } from "./textures";
import { createShaderMaterial, setUniform } from "./uniforms";
import { BUILDING_FRAGMENT, BUILDING_VERTEX } from "./buildingShaders";
import { nearestLamps } from "./lamps";
import { sceneState } from "./state";

/** One shader for every wall in the scene, generated city or composed. */
export function createBuildingMaterial(): ShaderMaterial {
  return createShaderMaterial({
    name: "buildings",
    vertexShader: BUILDING_VERTEX,
    fragmentShader: BUILDING_FRAGMENT,
    uniforms: {
      uWindows: { value: windowTexture() },
      uFogColor: { value: new Color(FOG_COLOR) },
      uFogDensity: { value: FOG_FAR },
      uLampA: { value: new Vector3() },
      uLampB: { value: new Vector3() },
      uLampC: { value: new Vector3() },
      uLampColorA: { value: new Color(0xff9a3d) },
      uLampColorB: { value: new Color(0xff9a3d) },
      uLampColorC: { value: new Color(0xff9a3d) }
    }
  });
}

export function Buildings() {
  const camera = useThree((state) => state.camera);

  const { mesh, material } = useMemo(() => {
    const blocks = buildCity();
    const material = createBuildingMaterial();

    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, blocks.length);
    mesh.name = "blocks";
    mesh.frustumCulled = false;

    const dummy = new Object3D();
    blocks.forEach((block, index) => {
      dummy.position.set(block.x, block.h / 2, block.z);
      dummy.scale.set(block.w, block.h, block.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;

    return { mesh, material };
  }, []);

  const frame = useMemo(() => ({ count: 0 }), []);

  useFrame(() => {
    setUniform(material, "uFogDensity", sceneState.fog);

    // Nearest three lamps to the camera drive the facade light. Re-sorted ten
    // times a second, which is faster than the camera can outrun a lamp.
    frame.count += 1;
    if (frame.count % 6 !== 0) return;

    const lamps = nearestLamps(camera.position.x, camera.position.z, 3);
    const keys = ["A", "B", "C"] as const;
    keys.forEach((key, index) => {
      const lamp = lamps[index];
      if (!lamp) return;
      setUniform(material, `uLamp${key}`, new Vector3(lamp.x, lamp.y, lamp.z));
      setUniform(material, `uLampColor${key}`, lamp.color);
    });
  });

  return <primitive object={mesh} />;
}
