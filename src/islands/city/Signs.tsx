import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import {
  FrontSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry
} from "three";
import { bladeTexture, signTexture } from "./textures";
import { buildSigns } from "./signage";
import { sceneState } from "./state";

export function Signs() {
  const { group, billboards } = useMemo(() => {
    const group = new Group();
    group.name = "signs";
    const billboards: Mesh[] = [];

    for (const spec of buildSigns()) {
      if (spec.kind === "blade") {
        const { texture } = bladeTexture(spec.text, spec.color);
        const geometry = new PlaneGeometry(spec.width, spec.height);
        const material = new MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          side: FrontSide
        });
        for (const yaw of [0, Math.PI]) {
          const mesh = new Mesh(geometry, material);
          mesh.position.set(spec.x, spec.y, spec.z);
          mesh.rotation.y = spec.yaw + yaw;
          mesh.frustumCulled = false;
          group.add(mesh);
        }
        continue;
      }

      const wide = spec.kind === "billboard";
      const { texture } = signTexture(spec.text, spec.color, wide);
      const material = new MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: FrontSide
      });
      const mesh = new Mesh(new PlaneGeometry(spec.width, spec.height), material);
      mesh.position.set(spec.x, spec.y, spec.z);
      mesh.rotation.y = spec.yaw;
      mesh.frustumCulled = false;
      group.add(mesh);
      if (wide) {
        mesh.name = "vocaview-billboard";
        sceneState.billboard = mesh;
      } else {
        billboards.push(mesh);
      }
    }

    return { group, billboards };
  }, []);

  useEffect(() => {
    return () => {
      sceneState.billboard = null;
    };
  }, []);

  useFrame(({ camera }) => {
    for (const mesh of billboards) {
      const dx = camera.position.x - mesh.position.x;
      const dz = camera.position.z - mesh.position.z;
      mesh.rotation.y = Math.atan2(dx, dz);
    }
  });

  return <primitive object={group} />;
}
