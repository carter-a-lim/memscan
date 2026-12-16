import { useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Color, Mesh, MeshBasicMaterial, type Object3D } from "three";
import { withBase } from "../../lib/url";
import { NEON } from "./manifest";
import { massMaterial } from "./toon";
import slots from "./heroes.json";

/**
 * The hero towers, as five mounted slots.
 *
 * Integration contract, in one place:
 *
 *  - one mass material **per mesh**, never one shared between them.
 *    `massMaterial` reads the contact AO band and the parapet cap height off the
 *    object's own bounding box in `onBeforeRender`, so a shared instance gives
 *    every object the last draw's height — that is the pale, windowless cap on
 *    every mass in the 380 m frames, and it is why these are built one at a time.
 *  - `facade: false` on every hero slot. A 26–30 px procedural window grid over
 *    15 m skybridges and 1–2 m service kit is a grid pasted over a drawing. The
 *    hero carries its own banded wall in geometry; the lattice stays on the
 *    procedural city, which is where it belongs.
 *  - slots map by material NAME, not by tower: L3 → rust ramp, L4 → violet ramp,
 *    LIT → sodium, RED → marker red. A tower uses both mass families.
 *  - positions are the site's own units (metres × ALT_SCALE), so a slot is
 *    placed, rotated and scaled exactly as it stands. `clear` is the footprint
 *    radius the procedural city should keep away from.
 *
 * Mounting is one line in `Stage.tsx` — `<HeroModels />` inside the rig — and
 * that line belongs to whoever owns the scene, not to the model thread.
 */

export interface HeroSlot {
  slug: string;
  name: string;
  heightM: number;
  file: string;
  position: [number, number, number];
  rotationY: number;
  scale: number;
  family: "L3" | "L4";
  facade: boolean;
  clear: number;
  note: string;
}

export const HERO_SLOTS: HeroSlot[] = slots as HeroSlot[];

/** Fashion one loaded tower: a material per mesh, by slot name. */
function dress(root: Object3D, slot: HeroSlot) {
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const name = material?.name ?? "";
    if (name.startsWith("L3")) {
      mesh.material = massMaterial("rust", { facade: slot.facade });
    } else if (name.startsWith("L4")) {
      mesh.material = massMaterial("violet", { facade: slot.facade });
    } else if (name.startsWith("LIT")) {
      mesh.material = new MeshBasicMaterial({ color: new Color(NEON.sodium), toneMapped: false });
    } else if (name.startsWith("RED")) {
      mesh.material = new MeshBasicMaterial({ color: new Color(NEON.magenta), toneMapped: false });
    }
  });
}

export function HeroModels({ slots: list = HERO_SLOTS }: { slots?: HeroSlot[] }) {
  const urls = useMemo(() => list.map((slot) => withBase(slot.file)), [list]);
  const loaded = useLoader(GLTFLoader, urls);
  const towers = useMemo(
    () =>
      loaded.map((gltf, index) => {
        const root = gltf.scene.clone(true);
        dress(root, list[index]);
        return root;
      }),
    [loaded, list]
  );

  return (
    <group name="hero-models">
      {towers.map((tower, index) => {
        const slot = list[index];
        return (
          <primitive
            key={slot.slug}
            object={tower}
            position={slot.position}
            rotation={[0, (slot.rotationY * Math.PI) / 180, 0]}
            scale={slot.scale}
          />
        );
      })}
    </group>
  );
}

export default HeroModels;
