/**
 * The roof he stands on: deck, parapet, and the masstige around it.
 *
 * Authored in metres in `beats.ts`'s frame (x right, y up from the street,
 * z toward the plaza). The deck's edges are FRAME.deck; the parapet is the line
 * he measures his run against, so it is at a known height, not a decoration.
 */
import { FRAME } from "./beats";
import { mass } from "./kit";

export function Roof() {
  const { x0, x1, z0, z1 } = FRAME.deck;
  return (
    <group name="cutscene-roof">
      <mesh position={[(x0 + x1) / 2, FRAME.deckY - 0.6, (z0 + z1) / 2]} material={mass("L3")}>
        <boxGeometry args={[x1 - x0, 1.2, z1 - z0]} />
      </mesh>
    </group>
  );
}
