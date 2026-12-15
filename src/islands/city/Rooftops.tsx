import { useMemo } from "react";
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D
} from "three";
import { buildCity } from "./city";

const dummy = new Object3D();

/** A small deterministic stream, so the roofscape is the same every visit. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/**
 * Roofs are the second half of the descent, and a field of bare slabs is the
 * weakest image on the site. A lip on every roof edge, plant rooms, tanks and
 * aerials turn the dice into a skyline — four instanced draws in total.
 */
export function Rooftops() {
  const { caps, plant, tanks, aerials } = useMemo(() => {
    const blocks = buildCity();
    const random = seeded(0x524f4f46);

    const capMaterial = new MeshStandardMaterial({ color: 0x2a2434, roughness: 0.92, metalness: 0.05 });
    const plantMaterial = new MeshStandardMaterial({ color: 0x1e1a26, roughness: 0.86, metalness: 0.12 });
    const metalMaterial = new MeshStandardMaterial({ color: 0x14111c, roughness: 0.6, metalness: 0.55 });

    const caps = new InstancedMesh(new BoxGeometry(1, 1, 1), capMaterial, blocks.length);
    const capColors = new Float32Array(blocks.length * 3);

    const plantCount = Math.round(blocks.length * 1.6);
    const tankCount = Math.round(blocks.length * 0.45);
    const aerialCount = Math.round(blocks.length * 0.7);

    const plant = new InstancedMesh(new BoxGeometry(1, 1, 1), plantMaterial, plantCount);
    const tanks = new InstancedMesh(new CylinderGeometry(1, 1, 1, 10), metalMaterial, tankCount);
    const aerials = new InstancedMesh(new CylinderGeometry(0.06, 0.03, 1, 4), metalMaterial, aerialCount);

    let plantAt = 0;
    let tankAt = 0;
    let aerialAt = 0;

    blocks.forEach((block, index) => {
      // The lip: a slab a touch smaller than the roof, standing on it.
      const lip = 0.34 + random() * 0.3;
      dummy.position.set(block.x, block.h + lip / 2, block.z);
      dummy.scale.set(block.w - 0.5, lip, block.d - 0.5);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      caps.setMatrixAt(index, dummy.matrix);

      const shade = 0.55 + random() * 0.5;
      capColors[index * 3 + 0] = 0.16 * shade;
      capColors[index * 3 + 1] = 0.13 * shade;
      capColors[index * 3 + 2] = 0.2 * shade;

      const footprint = Math.min(block.w, block.d);

      if (plantAt < plantCount && footprint > 4) {
        const count = 1 + Math.floor(random() * 2);
        for (let i = 0; i < count && plantAt < plantCount; i += 1) {
          const w = 1.2 + random() * 2.4;
          const d = 1.2 + random() * 2.2;
          const h = 1.1 + random() * 2.6;
          dummy.position.set(
            block.x + (random() - 0.5) * (block.w - w - 1.2),
            block.h + lip + h / 2,
            block.z + (random() - 0.5) * (block.d - d - 1.2)
          );
          dummy.scale.set(w, h, d);
          dummy.rotation.set(0, random() * Math.PI, 0);
          dummy.updateMatrix();
          plant.setMatrixAt(plantAt, dummy.matrix);
          plantAt += 1;
        }
      }

      if (tankAt < tankCount && footprint > 6) {
        const r = 0.9 + random() * 0.9;
        const h = 1.8 + random() * 1.6;
        dummy.position.set(
          block.x + (random() - 0.5) * (block.w - r * 2 - 1),
          block.h + lip + h / 2,
          block.z + (random() - 0.5) * (block.d - r * 2 - 1)
        );
        dummy.scale.set(r, h, r);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        tanks.setMatrixAt(tankAt, dummy.matrix);
        tankAt += 1;
      }

      if (aerialAt < aerialCount && random() > 0.35) {
        const h = 3 + random() * 5;
        dummy.position.set(
          block.x + (random() - 0.5) * Math.max(1, block.w - 2),
          block.h + lip + h / 2,
          block.z + (random() - 0.5) * Math.max(1, block.d - 2)
        );
        dummy.scale.set(1, h, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        aerials.setMatrixAt(aerialAt, dummy.matrix);
        aerialAt += 1;
      }
    });

    caps.instanceColor = null;
    caps.count = blocks.length;
    plant.count = plantAt;
    tanks.count = tankAt;
    aerials.count = aerialAt;

    caps.instanceMatrix.needsUpdate = true;
    plant.instanceMatrix.needsUpdate = true;
    tanks.instanceMatrix.needsUpdate = true;
    aerials.instanceMatrix.needsUpdate = true;

    void Color;
    return { caps, plant, tanks, aerials };
  }, []);

  return (
    <>
      <primitive object={caps} />
      <primitive object={plant} />
      <primitive object={tanks} />
      <primitive object={aerials} />
    </>
  );
}
