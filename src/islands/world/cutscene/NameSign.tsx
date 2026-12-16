/**
 * MEMS's face and the board that carries the name.
 *
 * The lettering is memscan#19's extruded alphabet — `sign-carter-lim.glb`, 43.1
 * by 11.6 m, authored at 1 m : 1, two slots (L3 mass, LIT sodium). It mounts on
 * the board's face rather than being drawn, because the register says the name
 * on the sign is geometry and not canvas text in a texture.
 *
 * The tower stands across the gap past the parapet (SIGN), tall enough that the
 * board sits low on it and stays in frame from eye height on the deck.
 */

import { Suspense, useMemo } from "react";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { useLoader } from "@react-three/fiber";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Mesh, Object3D } from "three";
import { withBase } from "../../../lib/url";
import { NEON } from "../manifest";
import { mass, emitter } from "./kit";
import { SIGN, STREET } from "./frame";

const tower = mass("L3", { facade: false });
const board = mass("L4");
const hairline = emitter(NEON.cyan);
const face = mass("L3");
const litSlot = emitter(NEON.sodium);

const URL = withBase("/models/sign-carter-lim.glb");

/**
 * The line under the name, which Carter has not written yet.
 *
 * TODO(carter): the subtitle. While it is empty the holder is not drawn at all —
 * the glb's second primitive is the holder in slot `L3`, and a mass on a mass
 * board still draws its own outline through the ink pass, which reads as a broken
 * placeholder rather than a sign waiting for its second line.
 */
const SUB_LINE = "";

/**
 * A glb's slots arrive as materials by name, and a mesh may carry them as an
 * array rather than one — read one and the whole name is dressed as mass, which
 * looks exactly like a sign with its lights off.
 *
 * The slot is recorded on the mesh, not read back off the material: the dressed
 * materials are shared singletons with no name, so a second pass over the scene
 * (a memo re-run, a reloaded cache) would otherwise see nothing and dress every
 * letter as mass.
 */
function dress(root: Object3D, holder: boolean): Object3D {
  const slotOf = (material: object | null | undefined): string => {
    const m = material as { name?: string; userData?: { slot?: string } } | null | undefined;
    if (!m) return "";
    if (m.userData?.slot === undefined) m.userData = { ...(m.userData ?? {}), slot: m.name ?? "" };
    return m.userData.slot ?? "";
  };
  const pick = (slot: string) => (/LIT/i.test(slot) ? litSlot : face);
  root.traverse((object) => {
    if (!(object as Mesh).isMesh) return;
    const mesh = object as Mesh;
    const slots: string[] = (mesh.userData.slots ??= Array.isArray(mesh.material)
      ? mesh.material.map(slotOf)
      : [slotOf(mesh.material)]);
    mesh.material = Array.isArray(mesh.material) ? slots.map(pick) : pick(slots[0]);
    // The holder is the mass primitive; the lettering is the lit one.
    if (!holder && !slots.some((slot) => /LIT/i.test(slot))) mesh.visible = false;
  });
  return root;
}

/**
 * The board, set where the lock says it reads: the lettering block is 43.1 m
 * wide inside a 56 m board, centred. The camera looks down +z, so the letters
 * stand at the *smallest* z — in front of the board, which is itself flush with
 * the tower's face. Put the board in front of the letters and the name is
 * occluded by its own backing, which is what a blank panel looks like.
 */
const LETTERS_Z = SIGN.board.z - 0.4;
const BOARD_MID = SIGN.board.z + 0.3;

function Letters() {
  const gltf = useLoader(GLTFLoader, URL, (loader) => {
    // The sign ships meshopt-compressed: without the decoder the loader
    // rejects it, and a silent reject looks exactly like a missing asset.
    loader.setMeshoptDecoder(MeshoptDecoder);
  }) as GLTF;
  const scene = useMemo(() => dress(gltf.scene, SUB_LINE.trim().length > 0), [gltf]);
  const cy = (SIGN.board.y0 + SIGN.board.y1) / 2;
  // The letters are authored facing +z and the camera looks down +z, so the
  // face has to be turned to the lens or the name reads mirrored from behind.
  return <primitive object={scene} position={[0, cy, LETTERS_Z]} rotation-y={Math.PI} />;
}

export function NameSign() {
  const b = SIGN.board;
  const cy = (b.y0 + b.y1) / 2;
  return (
    <group name="cutscene-sign">
      {/* The tower: street to 130 m above the deck, so it stands on the avenue
          rather than floating beside the roof. */}
      <mesh position={[SIGN.x, (SIGN.height - STREET) / 2, SIGN.z]} material={tower}>
        <boxGeometry args={[SIGN.width, SIGN.height + STREET, SIGN.depth]} />
      </mesh>
      {/* The board and its frame: the letters' backing, 0.6 m deep, with a
          hairline above and below so the block has an edge at any distance. */}
      <mesh position={[0, cy, BOARD_MID]} material={board}>
        <boxGeometry args={[b.x1 - b.x0, b.y1 - b.y0, 0.6]} />
      </mesh>
      <mesh position={[0, b.y1 + 0.25, BOARD_MID - 0.35]} material={hairline}>
        <boxGeometry args={[b.x1 - b.x0 - 4, 0.1, 0.34]} />
      </mesh>
      <mesh position={[0, b.y0 - 0.25, BOARD_MID - 0.35]} material={hairline}>
        <boxGeometry args={[b.x1 - b.x0 - 4, 0.1, 0.34]} />
      </mesh>
      <Suspense fallback={null}>
        <Letters />
      </Suspense>
    </group>
  );
}
