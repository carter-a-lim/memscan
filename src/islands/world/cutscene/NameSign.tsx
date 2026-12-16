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

import { useMemo } from "react";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { useLoader } from "@react-three/fiber";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Mesh, Object3D } from "three";
import { withBase } from "../../../lib/url";
import { NEON } from "../manifest";
import { mass, emitter } from "./kit";
import { SIGN, STREET } from "./frame";

const tower = mass("L4", { facade: false });
const board = mass("K1");
const hairline = new emitter(NEON.cyan);
const face = mass("L3");
const litSlot = new emitter(NEON.sodium);

const URL = withBase("/models/sign-carter-lim.glb");

function dress(root: Object3D): Object3D {
  root.traverse((object) => {
    if (!(object as Mesh).isMesh) return;
    const mesh = object as Mesh;
    const slot = (mesh.material as { name?: string })?.name;
    if (slot === "LIT") mesh.material = litSlot;
    else mesh.material = face;
  });
  return root;
}

/**
 * The board, set where the lock says it reads: the lettering block is 43.1 m
 * wide inside a 56 m board, centred, on the board's face at z 184.4.
 */
const BOARD_FACE = SIGN.board.z;

function Letters() {
  const gltf = useLoader(GLTFLoader, URL, (loader) => {
    // The sign ships meshopt-compressed: without the decoder the loader
    // rejects it, and a silent reject looks exactly like a missing asset.
    loader.setMeshoptDecoder(MeshoptDecoder);
  }) as GLTF;
  const scene = useMemo(() => dress(gltf.scene), [gltf]);
  const cy = (SIGN.board.y0 + SIGN.board.y1) / 2;
  return <primitive object={scene} position={[0, cy, BOARD_FACE + 0.02]} />;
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
      <mesh position={[0, cy, BOARD_FACE - 0.3]} material={board}>
        <boxGeometry args={[b.x1 - b.x0, b.y1 - b.y0, 0.6]} />
      </mesh>
      <mesh position={[0, b.y1 + 0.25, BOARD_FACE - 0.2]} material={hairline}>
        <boxGeometry args={[b.x1 - b.x0 - 4, 0.1, 0.34]} />
      </mesh>
      <mesh position={[0, b.y0 - 0.25, BOARD_FACE - 0.2]} material={hairline}>
        <boxGeometry args={[b.x1 - b.x0 - 4, 0.1, 0.34]} />
      </mesh>
      <Letters />
    </group>
  );
}
