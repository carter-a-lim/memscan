import { useEffect, useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Box3, BoxGeometry, BufferGeometry, Color, Euler, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { withBase } from "../../lib/url";
import { NEON } from "./manifest";
import { massMaterial } from "./toon";
import slots from "./heroes.json";
import { CROWNS } from "./skyline";
import { towerNameBoxes } from "./skyline/letters";
import { registerTower } from "./skyline/pick";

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

/**
 * Fashion and bake the five towers into four meshes.
 *
 * The contract's first rule is one mass material per mesh, because the shader
 * reads each mesh's own bbox. The contract's second rule is that the models
 * never move, so the five of them can be merged inside their four material
 * families after the per-slot transform is baked in: four draw calls instead of
 * twenty, and each merged mesh still owns its material. L3 and L4 are masses and
 * take ink; LIT and RED are the crown lights and stay flat.
 */
const FAMILIES = ["L3", "L4", "LIT", "RED"] as const;
type Family = (typeof FAMILIES)[number];

/**
 * Meshopt-compressed GLBs store quantised attributes: positions are a normalised
 * Int16 buffer and normals a normalised Int8 buffer, with the dequantisation
 * folded into the node transform. `applyMatrix4` writes floats back into those
 * integer buffers and keeps the normalised flag, and `mergeGeometries` refuses to
 * mix Int16 with Float32 attributes, so each attribute is copied out at full
 * precision before anything touches it.
 */
function dequantize(geometry: BufferGeometry) {
  for (const name of ["position", "normal"]) {
    const attribute = geometry.attributes[name];
    if (!attribute?.normalized) continue;
    const array = new Float32Array(attribute.count * 3);
    for (let i = 0; i < attribute.count; i += 1) {
      array[i * 3] = attribute.getX(i);
      array[i * 3 + 1] = attribute.getY(i);
      array[i * 3 + 2] = attribute.getZ(i);
    }
    geometry.setAttribute(name, new Float32BufferAttribute(array, 3));
  }
  return geometry;
}

/**
 * A crown box, in the family it belongs to.
 *
 * It carries position and normal and nothing else, because that is all a hero
 * geometry carries: one attribute more and `mergeGeometries` refuses the whole
 * family rather than the box.
 */
function crownGeometry(
  box: { x: number; y: number; z: number; w: number; h: number; d: number; rotY?: number },
  into: Matrix4,
  radians = false
) {
  const geometry = new BoxGeometry(box.w, box.h, box.d);
  geometry.deleteAttribute("uv");
  const local = new Matrix4().makeTranslation(box.x, box.y, box.z);
  if (box.rotY) local.multiply(new Matrix4().makeRotationY(radians ? box.rotY : (box.rotY * Math.PI) / 180));
  geometry.applyMatrix4(new Matrix4().multiplyMatrices(into, local));
  return geometry;
}

/**
 * The names are measured in site space and already turned to face the street
 * shot, so they go in through the identity — the slot matrix would turn them
 * twice. They are the last thing added to a family, which is why the family's
 * merged bounding box grows upward onto the crowns.
 */
function addNames(buckets: Map<Family, BufferGeometry[]>) {
  const identity = new Matrix4();
  for (const box of towerNameBoxes()) {
    const listFor = buckets.get(box.slot) ?? [];
    listFor.push(crownGeometry(box, identity, true));
    buckets.set(box.slot, listFor);
  }
}

function bake(list: HeroSlot[], loaded: GLTF[], names: boolean) {
  const buckets = new Map<Family, BufferGeometry[]>();
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3();

  loaded.forEach((gltf, index) => {
    const slot = list[index];
    const euler = new Euler(0, (slot.rotationY * Math.PI) / 180, 0);
    quaternion.setFromEuler(euler);
    position.set(...slot.position);
    scale.setScalar(slot.scale);
    matrix.compose(position, quaternion, scale);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const name = (material?.name ?? "") as string;
      const family = FAMILIES.find((f) => name.startsWith(f));
      if (!family) return;
      const geometry = dequantize(mesh.geometry.clone());
      geometry.applyMatrix4(new Matrix4().multiplyMatrices(matrix, mesh.matrixWorld));
      const listFor = buckets.get(family) ?? [];
      listFor.push(geometry);
      buckets.set(family, listFor);
    });
  });

  for (const slot of list) {
    const crown = CROWNS[slot.slug];
    if (!crown?.length) continue;
    quaternion.setFromEuler(new Euler(0, (slot.rotationY * Math.PI) / 180, 0));
    position.set(...slot.position);
    scale.setScalar(slot.scale);
    matrix.compose(position, quaternion, scale);
    const place = matrix.clone();
    for (const box of crown) {
      const listFor = buckets.get(box.slot) ?? [];
      listFor.push(crownGeometry(box, place));
      buckets.set(box.slot, listFor);
    }
  }

  if (names) addNames(buckets);

  return FAMILIES.filter((f) => (buckets.get(f)?.length ?? 0) > 0).map((family) => {
    const merged = mergeGeometries(buckets.get(family)!, false);
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const material =
      family === "L3"
        ? massMaterial("rust", { facade: false })
        : family === "L4"
          ? massMaterial("violet", { facade: false })
          : family === "LIT"
            ? new MeshBasicMaterial({ color: new Color(NEON.sodium), toneMapped: false })
            : new MeshBasicMaterial({ color: new Color(NEON.magenta), toneMapped: false });
    return { family, geometry: merged, material };
  });
}

/**
 * `?hero=<slug>` renders one tower and `?hero=none` renders none. It exists so a
 * capture can name which tower changed which pixels: a frame with five towers in
 * it cannot prove any one of them draws.
 */
function only(list: HeroSlot[]): HeroSlot[] {
  if (typeof window === "undefined") return list;
  const pick = new URLSearchParams(window.location.search).get("hero");
  if (pick === null) return list;
  return pick === "none" ? [] : list.filter((slot) => slot.slug === pick || slot.slug === `hero-${pick}`);
}

export function HeroModels({ slots: list = HERO_SLOTS }: { slots?: HeroSlot[] }) {
  const shown = useMemo(() => only(list), [list]);
  const urls = useMemo(() => (shown.length ? shown.map((slot) => withBase(slot.file)) : [withBase(list[0].file)]), [shown, list]);
  // The compressed heroes carry EXT_meshopt_compression; the loader needs the
  // decoder before it parses the first buffer. This is the only Meshopt wiring
  // in the site.
  const loaded = useLoader(GLTFLoader, urls, (loader) => {
    loader.setMeshoptDecoder(MeshoptDecoder);
  });
  const baked = useMemo(
    () => (shown.length ? bake(shown, loaded, shown.length === list.length) : []),
    [shown, list, loaded]
  );

  useEffect(() => {
    const live = shown.map((slot) => {
      const scene = loaded[shown.indexOf(slot)]?.scene;
      if (!scene) return null;
      const place = new Matrix4().compose(
        new Vector3(...slot.position),
        new Quaternion().setFromEuler(new Euler(0, (slot.rotationY * Math.PI) / 180, 0)),
        new Vector3(slot.scale, slot.scale, slot.scale)
      );
      const box = new Box3().setFromObject(scene).applyMatrix4(place);
      return registerTower(slot.slug, scene, box);
    });
    return () => live.forEach((off) => off?.());
  }, [shown, list, loaded]);

  useEffect(() => {
    const host = window as unknown as { __heroes?: { ready: boolean; slots: number; parts: number } };
    host.__heroes = { ready: true, slots: shown.length, parts: baked.length };
  }, [shown, baked]);

  return (
    <group name="hero-models">
      {baked.map((part) => (
        <mesh key={part.family} geometry={part.geometry} material={part.material} frustumCulled={false} />
      ))}
    </group>
  );
}

export default HeroModels;
