import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { makeCity, type Volume } from "./Blocks";
import { ALT_SCALE, RAMP } from "./manifest";
import { world } from "./state";

/**
 * Rooftop clutter: bulkheads, water tanks, masts, sheds and cranes, on the roof
 * of every block.
 *
 * The silhouette is the point. At 380 m and orbit a city of bare slabs reads as
 * a tiled field whatever the palette does, because every neighbour has the same
 * outline; one mast on one roof and a tank on the next break the skyline into
 * buildings. Everything here is instanced, so the whole pass is three draw
 * calls, and nothing is bigger than its own roof.
 *
 * It stands beside `Blocks.tsx` and reads the same volumes, so a roof cannot
 * drift away from the mass it sits on.
 */

const M = ALT_SCALE;
const m = (metres: number) => metres * M;

const seed = (n: number) => {
  let s = n;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

interface Item {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry: number;
  colour: string;
  kind: "box" | "tank";
}

function plan(volumes: Volume[]): Item[] {
  const rnd = seed(7717);
  const out: Item[] = [];
  const steps = { L3: RAMP.L3, L4: RAMP.L4 };
  for (const v of volumes) {
    if (!v.top) continue;
    // A roof far enough back is under a metre wide on screen; clutter there is
    // noise, not silhouette.
    if (v.z < -1500) continue;
    const roofY = v.y + v.h / 2;
    const s = steps[v.tone];
    const hw = v.w / 2;
    const hd = v.d / 2;
    const count = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < count; i += 1) {
      const r = rnd();
      const px = v.x + (rnd() - 0.5) * v.w * 0.6;
      const pz = v.z + (rnd() - 0.5) * v.d * 0.6;
      if (Math.abs(px - v.x) > hw - 1 || Math.abs(pz - v.z) > hd - 1) continue;
      const ry = rnd() * Math.PI;
      if (r < 0.3) {
        // Stair bulkhead: the commonest thing on a roof and the one that gives
        // a flat slab a corner.
        const w = m(4 + rnd() * 5);
        const d = m(3 + rnd() * 4);
        out.push({
          x: px,
          y: roofY + m(1.5),
          z: pz,
          sx: w,
          sy: m(3),
          sz: d,
          ry,
          colour: s.shade,
          kind: "box"
        });
      } else if (r < 0.52) {
        // Water tank on legs.
        const rad = m(2.2 + rnd() * 1.6);
        const h = m(3.4 + rnd() * 2.2);
        out.push({
          x: px,
          y: roofY + m(2.2) + h / 2,
          z: pz,
          sx: rad * 2,
          sy: h,
          sz: rad * 2,
          ry,
          colour: s.light,
          kind: "tank"
        });
        out.push({
          x: px,
          y: roofY + m(1.1),
          z: pz,
          sx: rad * 0.7,
          sy: m(2.2),
          sz: rad * 0.7,
          ry,
          colour: s.shade,
          kind: "box"
        });
      } else if (r < 0.74) {
        // Mast with a cross-tread, the antenna every megablock has.
        const h = m(9 + rnd() * 14);
        out.push({
          x: px,
          y: roofY + h / 2,
          z: pz,
          sx: m(0.5),
          sy: h,
          sz: m(0.5),
          ry,
          colour: RAMP.K1.light,
          kind: "box"
        });
        out.push({
          x: px,
          y: roofY + h * 0.86,
          z: pz,
          sx: m(3.4),
          sy: m(0.36),
          sz: m(0.36),
          ry: ry + 0.6,
          colour: RAMP.K1.light,
          kind: "box"
        });
      } else if (r < 0.9) {
        // Long shed: a low horizontal against the verticals.
        const w = m(9 + rnd() * 10);
        out.push({
          x: px,
          y: roofY + m(1.4),
          z: pz,
          sx: w,
          sy: m(2.8),
          sz: m(3.2),
          ry,
          colour: s.shade,
          kind: "box"
        });
      } else {
        // Crane: a tall mast and a jib, the one silhouette that reads at orbit.
        const h = m(26 + rnd() * 18);
        out.push({
          x: px,
          y: roofY + h / 2,
          z: pz,
          sx: m(1.1),
          sy: h,
          sz: m(1.1),
          ry,
          colour: s.shade,
          kind: "box"
        });
        out.push({
          x: px + Math.cos(ry) * m(11),
          y: roofY + h - m(1),
          z: pz - Math.sin(ry) * m(11),
          sx: m(1.0),
          sy: m(1.0),
          sz: m(24),
          ry,
          colour: s.shade,
          kind: "box"
        });
      }
    }
  }
  return out;
}

export function Rooftops({ volumes: given }: { volumes?: Volume[] } = {}) {
  const group = useRef<Group | null>(null);
  const volumes = useMemo(() => given ?? makeCity(), [given]);
  const items = useMemo(() => plan(volumes), [volumes]);

  const built = useMemo(() => {
    const boxes = items.filter((i) => i.kind === "box");
    const tanks = items.filter((i) => i.kind === "tank");
    const fill = () => new MeshBasicMaterial({ toneMapped: false, fog: true });
    const box = new InstancedMesh(new BoxGeometry(1, 1, 1), fill(), Math.max(1, boxes.length));
    const tank = new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 10), fill(), Math.max(1, tanks.length));
    // Instances carry their own ladder step, so one flat fill serves the lot.
    const dummy = new Object3D();
    const colour = new Color();
    const seat = (mesh: InstancedMesh, list: Item[]) => {
      list.forEach((item, i) => {
        dummy.position.set(item.x, item.y, item.z);
        dummy.rotation.set(0, item.ry, 0);
        dummy.scale.set(item.sx, item.sy, item.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, colour.set(item.colour));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
    };
    seat(box, boxes);
    seat(tank, tanks);
    return { box, tank };
  }, [items]);

  useFrame(() => {
    if (group.current) group.current.position.y = -world.alt;
  });

  return (
    <group ref={group}>
      <primitive object={built.box} />
      <primitive object={built.tank} />
    </group>
  );
}
