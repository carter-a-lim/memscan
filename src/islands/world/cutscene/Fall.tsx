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
import { NEON, RAMP, VALUES } from "../manifest";
import { Batched, type Box } from "../batch";
import { mass, emitter } from "./kit";
import { WALL, DECK, STREET } from "./frame";

const block = mass("L4", { facade: false });
const ledge = mass("L3");
const cellMat = mass("L3", { screen: false });
const litA = emitter(NEON.sodium);
const litC = emitter(NEON.cyan);

const z0 = DECK.z1 - 4;
const z1 = 588;
const y0 = -STREET + 4;
const y1 = -6;

/**
 * Window cells on the west face, at the reference's 3.2 × 3.4 m, in two calls:
 * the dark field is a mass, so the ink pass scores it, and one cell in nine is
 * an emitter, because everything bright on this site emits. The shader's own
 * lattice draws ten-metre floors, which at this distance reads as three slabs.
 *
 * Two in nine, not five: with most of the cells lit the face read as confetti at
 * 30 m and the figure stopped reading against it. The wall's light is carried by
 * the belts below instead, which is the rhythm the lock had, and only ladder
 * accents emit — the plum field was drawn as light and read as neither.
 */
const CELLS = (() => {
  const cols = Math.floor((z1 - z0) / WALL.cell.w);
  const rows = Math.floor((y1 - y0) / WALL.cell.h);
  const out: Array<{ z: number; y: number; lit: number }> = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      out.push({
        z: z0 + c * WALL.cell.w + WALL.cell.w / 2,
        y: y0 + r * WALL.cell.h + WALL.cell.h / 2,
        lit: (c * 7 + r * 13) % 9
      });
    }
  }
  return out;
})();

const darkCells = CELLS.filter((c) => !c.lit);
const litA_cells = CELLS.filter((c) => c.lit === 1);
const litC_cells = CELLS.filter((c) => c.lit === 4);

function Cells() {
  const geo = useMemo(() => new BoxGeometry(0.12, WALL.cell.h * 0.62, WALL.cell.w * 0.74), []);
  const dark = useRef<InstancedMesh | null>(null);
  const litA_r = useRef<InstancedMesh | null>(null);
  const litC_r = useRef<InstancedMesh | null>(null);
  useLayoutEffect(() => {
    const dummy = new Object3D();
    const place = (mesh: InstancedMesh | null, items: typeof CELLS) => {
      if (!mesh) return;
      items.forEach((cell, i) => {
        dummy.position.set(WALL.x - 0.06, cell.y, cell.z);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    place(dark.current, darkCells);
    place(litA_r.current, litA_cells);
    place(litC_r.current, litC_cells);
    void new Matrix4();
  }, [geo]);
  return (
    <>
      <instancedMesh ref={dark} args={[geo, cellMat, darkCells.length]} frustumCulled={false} />
      <instancedMesh ref={litA_r} args={[geo, litA, litA_cells.length]} frustumCulled={false} />
      <instancedMesh ref={litC_r} args={[geo, litC, litC_cells.length]} frustumCulled={false} />
    </>
  );
}

/**
 * Ledges every four cells, and they are the wall's light: in the lock a lit belt
 * passed diagonally every storey-belt, and that streak is what reads as speed.
 * A flat dark belt left the face as an unlit slab with confetti windows on it.
 */
const LEDGES = (() => {
  const out: Box[] = [];
  for (let y = y0 + WALL.cell.h * 4; y < y1; y += WALL.cell.h * 4) {
    out.push({
      x: WALL.x - 0.5,
      y,
      z: (z0 + z1) / 2,
      w: 1.0,
      h: 0.34,
      d: z1 - z0,
      color: NEON.sodium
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
