/**
 * The asphalt the crash lands on.
 *
 * Street-relative heights, hung off −STREET like the alley: the marks are on the
 * road, and the road is 170 m below the deck in this frame.
 *
 * The ground plane is already in the world (`Ground`), so what this beat needs
 * is the street's own marks at the impact point: the avenue's crossing at the
 * alley mouth, a manhole, a drain and the two kerb lines. Nothing at the impact
 * point itself — the shot composes empty asphalt seven metres ahead and he
 * falls into it.
 */

import { useMemo } from "react";
import { NEON, RAMP, VALUES, mixHex } from "../manifest";
import { Batched, type Box } from "../batch";
import { ALLEY, STREET } from "./frame";

const MARKS = (() => {
  const out: Box[] = [];
  const z = ALLEY.z - 6;
  // The crossing: five bars across the mouth of the slot.
  for (let i = 0; i < 5; i += 1) {
    out.push({ x: -3.4 + i * 1.7, y: 0.012, z: z + 2.4, w: 0.9, h: 0.02, d: 4.4, color: RAMP.L4.base });
  }
  // The avenue's centre line, running past the crash on both sides of it.
  for (const x of [-0.9, 0.9]) {
    out.push({ x, y: 0.012, z: z - 22, w: 0.16, h: 0.02, d: 34, color: mixHex(NEON.sodium, VALUES.K1, 0.55) });
  }
  // A manhole and a drain, offset from the landing point so the frame around
  // him has scale in it.
  out.push({ x: 3.1, y: 0.014, z: ALLEY.z - 3.4, w: 0.9, h: 0.02, d: 0.9, color: VALUES.K1 });
  out.push({ x: -3.6, y: 0.014, z: ALLEY.z - 10.5, w: 1.6, h: 0.02, d: 0.5, color: VALUES.K1 });
  return out;
})();

export function Crash() {
  const items = useMemo(() => MARKS, []);
  return (
    <group name="cutscene-crash" position={[0, -STREET, 0]}>
      <Batched items={items} />
    </group>
  );
}
