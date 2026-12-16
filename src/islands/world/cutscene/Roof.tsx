/**
 * The roof he stands on: a terrace on MEMS's south face, 170 m over the avenue.
 *
 * Authored in cutscene metres (deck top y = 0, street at −STREET). The deck's
 * edges are DECK; the parapet is the line he measures his run against, so it is
 * a real wall at PARAPET with its cap lit, not a decoration. Under it is the
 * podium that makes a roof out of the terrace — without it the deck is a plate
 * hanging in the air over the district.
 *
 * The floor needs something to stream past or the run reads as sliding: paving
 * seams across the deck, two lane dashes down his line, and the cracks the
 * greybox used, all in one batched call of flat ladder values.
 */

import { useMemo } from "react";
import { RAMP, VALUES, NEON } from "../manifest";
import { Batched, type Box } from "../batch";
import { mass, emitter } from "./kit";
import { DECK, PARAPET, STREET } from "./frame";

const podium = mass("L4", { facade: true });
const deckTop = mass("L3");
const cap = mass("L4");
const line = new emitter(NEON.sodium);

/** Paving seams, his lane's two dashes, five cracks: one call, flat values. */
const GROUND = (() => {
  const out: Box[] = [];
  const w = DECK.x1 - DECK.x0;
  for (let z = DECK.z0 + 2.4; z < DECK.z1 - 1; z += 2.4) {
    out.push({ x: (DECK.x0 + DECK.x1) / 2, y: 0.014, z, w: w - 0.6, h: 0.02, d: 0.06, color: RAMP.L4.light });
  }
  for (const z of [122, 132]) {
    out.push({ x: -4, y: 0.02, z, w: 0.22, h: 0.02, d: 2.6, color: NEON.sodium });
  }
  const rnd = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;
  for (let i = 0; i < 5; i += 1) {
    out.push({
      x: -46 + rnd(i + 1) * 92,
      y: 0.014,
      z: 24 + rnd(i + 7) * 110,
      w: 0.09,
      h: 0.02,
      d: 3 + rnd(i + 3) * 5,
      ry: rnd(i + 11) * 1.2,
      color: VALUES.K1
    });
  }
  return out;
})();

export function Roof() {
  const w = DECK.x1 - DECK.x0;
  const d = DECK.z1 - DECK.z0;
  const cx = (DECK.x0 + DECK.x1) / 2;
  const cz = (DECK.z0 + DECK.z1) / 2;
  const items = useMemo(() => GROUND, []);
  return (
    <group name="cutscene-roof">
      {/* The podium: street to deck, walls windowed down the face he falls past. */}
      <mesh position={[cx, -STREET / 2, cz]} material={podium}>
        <boxGeometry args={[w, STREET, d]} />
      </mesh>
      {/* The deck plate and its top face. */}
      <mesh position={[cx, -0.6, cz]} material={podium}>
        <boxGeometry args={[w, 1.2, d]} />
      </mesh>
      <mesh position={[cx, -0.02, cz]} material={deckTop}>
        <boxGeometry args={[w, 0.04, d]} />
      </mesh>
      <Batched items={items} />
      {/* The parapet, a real wall at the edge, its cap lit. */}
      <mesh position={[cx, PARAPET / 2, DECK.z1 - 0.25]} material={podium}>
        <boxGeometry args={[w, PARAPET, 0.5]} />
      </mesh>
      <mesh position={[cx, PARAPET + 0.02, DECK.z1 - 0.25]} material={cap}>
        <boxGeometry args={[w, 0.06, 0.62]} />
      </mesh>
      <mesh position={[cx, PARAPET + 0.05, DECK.z1 - 0.42]} material={line}>
        <boxGeometry args={[w - 2, 0.02, 0.16]} />
      </mesh>
      {/* What he cannot see from the deck and the frame over the edge can: a
          plant box, a mast base and a stair head, so the roof behind him is a
          roof and not the end of the world. */}
      <mesh position={[-42, 3.4, 22]} material={podium}>
        <boxGeometry args={[8, 6.8, 9]} />
      </mesh>
      <mesh position={[38, 1.6, 34]} material={podium}>
        <boxGeometry args={[11, 3.2, 7]} />
      </mesh>
      <mesh position={[38, 3.3, 34]} material={cap}>
        <boxGeometry args={[10, 0.3, 6]} />
      </mesh>
    </group>
  );
}
