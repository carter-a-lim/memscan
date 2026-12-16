/**
 * MEMS's face and the board that carries the name.
 *
 * Authored in metres in `beats.ts`'s frame. The board is FRAME.board; the
 * tower's face is at z = FRAME.memsFace, its tip at FRAME.memsTip.
 */
import { FRAME } from "./beats";
import { emitter, mass } from "./kit";
import { NEON } from "../manifest";

export function NameSign() {
  const b = FRAME.board;
  return (
    <group name="cutscene-sign">
      <mesh position={[0, FRAME.memsTip / 2, FRAME.memsFace - 6]} material={mass("L4")}>
        <boxGeometry args={[FRAME.memsHalfWidth * 2, FRAME.memsTip, 12]} />
      </mesh>
      <mesh position={[0, (b.y0 + b.y1) / 2, b.z]} material={mass("L3")}>
        <boxGeometry args={[b.x1 - b.x0, b.y1 - b.y0, 0.6]} />
      </mesh>
      <mesh position={[0, (b.y0 + b.y1) / 2, b.z + 0.4]} material={emitter(NEON.sodium)}>
        <boxGeometry args={[b.x1 - b.x0 - 4, 14, 0.2]} />
      </mesh>
    </group>
  );
}
