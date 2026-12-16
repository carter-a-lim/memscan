/**
 * The avenue the fall runs down: its two frontages, and the window field on the
 * east one.
 *
 * Authored in cutscene metres. The east block's west face is WALL.x — the wall
 * the camera aims 25–30° along, which is what gives the drop its speed. The
 * block is deck-high (170 m) and runs from the roof's own line down the avenue,
 * so he falls down the side of the building he jumped off, and the crash lands
 * in the street between the two frontages.
 *
 * The shader's own lattice is the city's (3.1 bay / 3.4 floor units, ten metres
 * a floor); a fall frame at 30 m needs the reference's cell scale to streak, so
 * the wall carries a second, finer field of window cells at 3.2 × 3.4 m in one
 * instanced call. Ledges every four cells, because a grid of flat cells reads as
 * wallpaper and a ledge passing diagonally is what a fall looks like.
 */

import { useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, InstancedMesh, Matrix4, Object3D } from "three";
import { RAMP, VALUES } from "../manifest";
import { Batched, type Box } from "../batch";
import { mass } from "./kit";
import { WALL, DECK, STREET } from "./frame";

const block = mass("L4", { facade: true });
const ledge = mass("L3");
const cellMat = mass("L3");

const z0 = DECK.z1 - 4;
const z1 = 588;
const y0 = -STREET + 4;
const y1 = -6;

/** Window cells on the west face: two greys, no two neighbours alike. */
const CELLS = (() => {
  const cols = Math.floor((z1 - z0) / WALL.cell.w);
  const rows = Math.floor((y1 - y0) / WALL.cell.h);
  const out: Array<[number, number, number]> = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      out.push([z0 + c * WALL.cell.w + WALL.cell.w / 2, y0 + r * WALL.cell.h + WALL.cell.h / 2, (c * 7 + r * 13) % 5]);
    }
  }
  return out;
})();

function Cells() {
  const ref = useRef<InstancedMesh | null>(null);
  const geometry = useMemo(() => new BoxGeometry(0.12, WALL.cell.h * 0.62, WALL.cell.w * 0.74), []);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    CELLS.forEach(([z, y], i) => {
      dummy.position.set(WALL.x - 0.06, y, z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    void new Matrix4();
  }, []);
  return (
    <instancedMesh ref={ref} args={[geometry, cellMat, CELLS.length]} frustumCulled={false} />
  );
}

/** Ledges every four cells: one batched call of flat values. */
const LEDGES = (() => {
  const out: Box[] = [];
  for (let y = y0 + WALL.cell.h * 4; y < y1; y += WALL.cell.h * 4) {
    out.push({
      x: WALL.x - 0.35,
      y,
      z: (z0 + z1) / 2,
      w: 0.7,
      h: 0.3,
      d: z1 - z0,
      color: RAMP.L4.light
    });
  }
  // The avenue's kerb lines, so the crash has a street under it and not just a
  // plane: the east kerb at WALL.x in metres, and the west one opposite.
  for (const x of [WALL.x - 0.9, -WALL.x + 0.9]) {
    out.push({ x, y: 0.09, z: 560, w: 0.5, h: 0.18, d: 120, color: VALUES.K1 });
  }
  return out;
})();

export function Fall() {
  const items = useMemo(() => LEDGES, []);
  return (
    <group name="cutscene-fall">
      {/* East frontage: the wall he falls beside. */}
      <mesh position={[WALL.x + 30, -STREET / 2, (z0 + z1) / 2]} material={block}>
        <boxGeometry args={[60, STREET, z1 - z0]} />
      </mesh>
      <Cells />
      <Batched items={items} />
      {/* West frontage: the other side of the avenue, so the fall is in a canyon
          and the street band has architecture on both flanks. */}
      <mesh position={[-50, -STREET / 2, (z0 + z1) / 2]} material={block}>
        <boxGeometry args={[60, STREET, z1 - z0]} />
      </mesh>

    </group>
  );
}
