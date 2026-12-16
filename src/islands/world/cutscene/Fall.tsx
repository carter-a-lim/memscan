/**
 * The street at the foot of the tower: the windowed face he falls past, and the
 * two blocks that make the street a slot.
 *
 * The fall used to run down an avenue 451 m long, which is why it read as
 * sideways: 89.6 m of drop against 451 m of drift is 78.7 deg off vertical. It
 * now drops past MEMS's own south face -- the podium under the deck, 120 m wide
 * and the full 170 m tall, already authored with `facade: true` -- and lands in
 * the street 20 m south of it. So the wall in these frames is the tower's face at
 * `DECK.z1`, and what this file adds is the scale that face needs at 6 m.
 *
 * The shader's own lattice draws ten-metre floors, which at this distance reads
 * as three slabs, so the face carries a second, finer field of window cells at
 * 3.2 x 3.4 m in one instanced call, with sodium belts every four cells. Those
 * belts are the whole read: falling past a lit grid, the cells streak upward and
 * the belts come at him like rungs. They are horizontal for exactly that reason,
 * where the avenue's were ledges seen edge-on and read diagonal.
 *
 * Two cells in nine emit, not five: with most of the face lit it read as confetti
 * at 30 m and the figure stopped reading against it.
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

/** The face's own plane, and how much of the tower it covers. */
const FACE_Z = DECK.z1;
const x0 = DECK.x0;
const x1 = DECK.x1;
const y0 = -STREET + 4;
const y1 = -6;
/** The two blocks flanking the street he lands in, ending at the cross-block. */
const z0 = DECK.z1 - 4;
const z1 = 158;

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
  const cols = Math.floor((x1 - x0) / WALL.cell.w);
  const rows = Math.floor((y1 - y0) / WALL.cell.h);
  const out: Array<{ x: number; y: number; lit: number }> = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      out.push({
        x: x0 + c * WALL.cell.w + WALL.cell.w / 2,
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
  const geo = useMemo(() => new BoxGeometry(WALL.cell.w * 0.74, WALL.cell.h * 0.62, 0.12), []);
  const dark = useRef<InstancedMesh | null>(null);
  const litA_r = useRef<InstancedMesh | null>(null);
  const litC_r = useRef<InstancedMesh | null>(null);
  useLayoutEffect(() => {
    const dummy = new Object3D();
    const place = (mesh: InstancedMesh | null, items: typeof CELLS) => {
      if (!mesh) return;
      items.forEach((cell, i) => {
        dummy.position.set(cell.x, cell.y, FACE_Z + 0.06);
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
      x: (x0 + x1) / 2,
      y,
      z: FACE_Z + 0.55,
      w: x1 - x0,
      h: 0.34,
      d: 1.0,
      color: NEON.sodium
    });
  }
  // The street's kerb lines, so the crash has a street under it and not just a
  // plane.
  for (const x of [WALL.x - 0.9, -WALL.x + 0.9]) {
    out.push({ x, y: 0.09, z: 150, w: 0.5, h: 0.18, d: 40, color: VALUES.K1 });
  }
  return out;
})();

export function Fall() {
  const items = useMemo(() => LEDGES, []);
  return (
    <group name="cutscene-fall">
      {/* The street's two flanks, so the crash and the fishbowl have walls
          either side of a 20 m slot rather than open ground. */}
      <mesh position={[WALL.x + 30, -STREET / 2, (z0 + z1) / 2]} material={block}>
        <boxGeometry args={[60, STREET, z1 - z0]} />
      </mesh>
      <mesh position={[-50, -STREET / 2, (z0 + z1) / 2]} material={block}>
        <boxGeometry args={[60, STREET, z1 - z0]} />
      </mesh>
      {/* The face he falls past: MEMS's own south wall, at the scale a 6 m lens
          needs it, and its belts. */}
      <Cells />
      <Batched items={items} />

    </group>
  );
}
