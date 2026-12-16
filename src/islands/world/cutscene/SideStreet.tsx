/**
 * The alley he lands in front of: the one warm light in the frame.
 *
 * Authored in cutscene metres. The avenue ends in a cross-block with a 9 m slot
 * through it, and the slot closes 16 m in on a shopfront — so the last shot has
 * converging walls and a floor to walk down, and the only warm thing in the
 * frame is the doorway he is walking at. No interior: a facade and a recess,
 * which is what keeps the street beat cheap.
 *
 * Its own heights are street-relative (the slot's floor is y = 0 here), so the
 * whole alley hangs off −STREET: the cutscene's frame puts the deck at y = 0 and
 * the street 170 m below it, and geometry authored as if y = 0 were the road
 * floats a block's height over the avenue — which reads as an empty street, not
 * as a missing building.
 *
 * At night everything bright emits and everything else stays dark, so the alley
 * is not lit by a lamp outside the picture: the shopfront's own light spills.
 * The floor gets a streak of it and the walls get a lit edge at the corners,
 * which is what gives a dark slot a shape to read.
 */

import { useMemo } from "react";
import { NEON, RAMP, VALUES } from "../manifest";
import { Batched, type Box } from "../batch";
import { mass, emitter } from "./kit";
import { ALLEY, STREET } from "./frame";

const flank = mass("L4", { facade: true });
const wall = mass("L3");
const soffit = mass("L3");
const warm = emitter(NEON.sodium);
const paper = emitter(NEON.paper);
const trim = emitter(NEON.cyan);

/** The slot's floor, the step up into the shopfront, and its light spilled out. */
const FLOOR = (() => {
  const out: Box[] = [];
  out.push({ x: 0, y: 0.03, z: ALLEY.z + 10, w: ALLEY.width, h: 0.06, d: 22, color: VALUES.K1 });
  out.push({ x: 0, y: 0.14, z: ALLEY.z + 15.6, w: ALLEY.width - 0.8, h: 0.22, d: 2.4, color: RAMP.L4.base });
  // The light off the shopfront on the wet floor: a streak toward the lens,
  // narrowing as it comes, because a wide tile reads as a card lying down.
  for (let i = 0; i < 9; i += 1) {
    const t = i / 8;
    out.push({
      x: 0,
      y: 0.05,
      z: ALLEY.z + 14.6 - t * 12,
      w: ALLEY.width * (0.42 + 0.5 * (1 - t)),
      h: 0.02,
      d: 0.9 + t * 1.4,
      color: mix(NEON.sodium, RAMP.K1.base, 0.55 + 0.4 * t)
    });
  }
  return out;
})();

function mix(a: string, b: string, t: number) {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t));
  return "#" + out.map((v) => v.toString(16).padStart(2, "0")).join("");
}

export function SideStreet() {
  const floor = useMemo(() => FLOOR, []);
  const z0 = ALLEY.z + 0.5;
  const zEnd = ALLEY.z + 16;
  return (
    <group name="cutscene-alley" position={[0, -STREET, 0]}>
      {/* The cross-block the avenue empties into, split by the slot. */}
      <mesh position={[-46, -STREET / 2, z0 + 14]} material={flank}>
        <boxGeometry args={[83, STREET, 28]} />
      </mesh>
      <mesh position={[46, -STREET / 2, z0 + 14]} material={flank}>
        <boxGeometry args={[83, STREET, 28]} />
      </mesh>
      {/* The slot's own walls, with a lit edge where each meets the frontage:
          a dark mass against a dark mass has no corner without one. */}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * (ALLEY.width / 2 + 1), 7, ALLEY.z + 8]} material={wall}>
            <boxGeometry args={[2, 14, 16]} />
          </mesh>
          <mesh position={[side * (ALLEY.width / 2 - 0.02), 7.4, ALLEY.z + 8]} material={trim}>
            <boxGeometry args={[0.06, 12.4, 0.12]} />
          </mesh>
        </group>
      ))}
      <Batched items={floor} />
      {/* The shopfront: a fascia across the slot, the lit face under it, and a
          recessed doorway so the light has something to be behind. */}
      <mesh position={[0, 7, zEnd + 0.6]} material={wall}>
        <boxGeometry args={[ALLEY.width + 4, 14, 1.2]} />
      </mesh>
      <mesh position={[0, 5.6, zEnd]} material={soffit}>
        <boxGeometry args={[ALLEY.width, 2.8, 0.5]} />
      </mesh>
      <mesh position={[0, 4.4, zEnd - 0.4]} material={warm}>
        <boxGeometry args={[ALLEY.width - 0.4, 8.6, 0.3]} />
      </mesh>
      <mesh position={[0, 3.1, zEnd - 0.55]} material={paper}>
        <boxGeometry args={[4.6, 4.2, 0.2]} />
      </mesh>
      <mesh position={[0, 9.1, zEnd - 0.7]} material={warm}>
        <boxGeometry args={[ALLEY.width, 0.7, 0.4]} />
      </mesh>
      <mesh position={[0, 8.62, zEnd - 0.9]} material={trim}>
        <boxGeometry args={[ALLEY.width - 2.2, 0.08, 0.16]} />
      </mesh>
      {/* No glow cards on the walls: a flat plane of light thrown on a face is
          the blooming glow the register forbids. The door's light lands on the
          floor as a streak and on the walls as nothing at all — darkness stays
          dark, and the corner lights are what give the slot its shape. */}
    </group>
  );
}
