import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, InstancedMesh, Object3D, type ShaderMaterial } from "three";
import { buildCity } from "./city";
import { FOG_COLOR, FOG_FAR } from "./config";
import { windowTexture } from "./textures";
import { createShaderMaterial, setUniform } from "./uniforms";
import { BUILDING_FRAGMENT, BUILDING_VERTEX } from "./buildingShaders";
import { sceneState } from "./state";

/**
 * All buildings in one instanced draw. The shader gives each building a facade
 * gradient, a silhouette trim, one window temperature, and window cells sized in
 * metres rather than in texture repeats.
 */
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
      uLift: { value: 1 }
    }
  });
}

export function Buildings() {
  const { mesh, material } = useMemo(() => {
    const blocks = buildCity();
    const material = createBuildingMaterial();

    const geometry = new BoxGeometry(1, 1, 1);
    const mesh = new InstancedMesh(geometry, material, blocks.length);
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

  useFrame(() => {
    setUniform(material, "uFogDensity", sceneState.fog);
    setUniform(material, "uLift", sceneState.lift);
  });

  return <primitive object={mesh} />;
}
