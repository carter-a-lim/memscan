/**
 * The alley he lands in front of: the one warm light in the frame.
 *
 * Authored in cutscene metres. The avenue ends in a cross-block with a 9 m slot
 * through it, and the slot closes 16 m in on a shopfront — so the last shot has
 * converging walls and a floor to walk down, and the only warm thing in the
 * frame is the doorway he is walking at. No interior: a facade and a recess,
 * which is what keeps the street beat cheap.
 */

import { useMemo } from "react";
import { NEON, RAMP, VALUES } from "../manifest";
import { Batched, type Box } from "../batch";
import { mass, emitter } from "./kit";
import { ALLEY, STREET } from "./frame";

const flank = mass("L4", { facade: true });
const wall = mass("L3");
const recess = mass("K1");
const warm = new emitter(NEON.sodium);
const paper = new emitter(NEON.paper);
const trim = new emitter(NEON.cyan);

/** The slot's floor, and the step up into the shopfront. */
const FLOOR = (() => {
  const out: Box[] = [];
  out.push({ x: 0, y: 0.03, z: ALLEY.z + 12, w: ALLEY.width, h: 0.06, d: 26, color: VALUES.K1 });
  out.push({ x: 0, y: 0.14, z: ALLEY.z + 16.4, w: ALLEY.width - 0.8, h: 0.22, d: 2.4, color: RAMP.L4.base });
  return out;
})();

export function SideStreet() {
  const floor = useMemo(() => FLOOR, []);
  const flare = ALLEY.width / 2 + 6;
  const z0 = ALLEY.z + 0.5;
  const zEnd = ALLEY.z + 20;
  return (
    <group name="cutscene-alley">
      {/* The cross-block the avenue empties into, split by the slot. */}
      <mesh position={[-46, -STREET / 2, z0 + 14]} material={flank}>
        <boxGeometry args={[83, STREET, 28]} />
      </mesh>
      <mesh position={[46, -STREET / 2, z0 + 14]} material={flank}>
        <boxGeometry args={[83, STREET, 28]} />
      </mesh>
      {/* The slot's own walls, thin enough that the gap closes on the shop. */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (ALLEY.width / 2 + 1), 7, ALLEY.z + 9]} material={wall}>
          <boxGeometry args={[2, 14, 20]} />
        </mesh>
      ))}
      <Batched items={floor} />
      {/* The shopfront: a recessed doorway, the lamp over it, and a lit face
          behind so the recess has depth rather than a black hole. */}
      <mesh position={[0, 7, zEnd + 0.6]} material={wall}>
        <boxGeometry args={[ALLEY.width + 4, 14, 1.2]} />
      </mesh>
      <mesh position={[0, 4.2, zEnd + 2.4]} material={warm}>
        <boxGeometry args={[ALLEY.width, 8.4, 0.4]} />
      </mesh>
      <mesh position={[0, 3.2, zEnd + 2.9]} material={paper}>
        <boxGeometry args={[5.4, 4.6, 0.2]} />
      </mesh>
      <mesh position={[0, 8.9, zEnd + 2.1]} material={recess}>
        <boxGeometry args={[ALLEY.width, 0.9, 0.6]} />
      </mesh>
      <mesh position={[0, 8.42, zEnd + 1.75]} material={trim}>
        <boxGeometry args={[ALLEY.width - 2.4, 0.08, 0.2]} />
      </mesh>
      void flare;
    </group>
  );
}
