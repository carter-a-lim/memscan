/**
 * The motion on simple shapes: the film's staging with nothing dressed on it.
 *
 * Carter's rule, in the Captain's words: while the motion is still being got
 * right, it runs on simple shapes and nothing else. A camera fault is best seen
 * when there is nothing in the frame that can hide it — a box always sits exactly
 * where the geometry says, and a wall of window cells does not.
 *
 * So `/cutscene?bare=1` renders this instead of the authored set: the deck, its
 * parapet, the face he falls past as two flat tones, the street, and the two
 * blocks that make the street a slot. The camera, the body, the beats and the
 * clock are the film's own — nothing here is a second opinion about motion.
 *
 * The two tones on the face are the one thing the stand-in has to keep. A dark
 * figure on a flat face gives the ink pass nothing to score, so the silhouette
 * would vanish for a reason that belongs to dressing, not to staging. Two values
 * hold it and nothing else does.
 */

import { useMemo } from "react";
import { NEON, RAMP } from "../manifest";
import { Batched, type Box } from "../batch";
import { mass, emitter } from "./kit";
import { ALLEY, DECK, PARAPET, STREET } from "./frame";

const slab = mass("L4");
const face = mass("L3");
const faceLow = mass("L4");
const led = emitter(NEON.sodium);

/** The face: a coarse storey band every 12 m, which is enough to read a fall. */
const BANDS = (() => {
  const out: Box[] = [];
  for (let y = -STREET + 3; y < 0; y += 6) {
    out.push({ x: 0, y, z: DECK.z1 + 0.3, w: DECK.x1 - DECK.x0, h: 0.5, d: 0.6, color: NEON.sodium });
  }
  return out;
})();

export function Bare() {
  const bands = useMemo(() => BANDS, []);
  const w = DECK.x1 - DECK.x0;
  const d = DECK.z1 - DECK.z0;
  const cx = (DECK.x0 + DECK.x1) / 2;
  const cz = (DECK.z0 + DECK.z1) / 2;
  return (
    <group name="cutscene-bare">
      {/* The tower he jumps off, and the deck on top of it. */}
      <mesh position={[cx, -STREET / 2, cz]} material={slab}>
        <boxGeometry args={[w, STREET, d]} />
      </mesh>
      <mesh position={[cx, PARAPET / 2, DECK.z1 - 0.25]} material={slab}>
        <boxGeometry args={[w, PARAPET, 0.5]} />
      </mesh>
      {/* The face he falls past: the lighter of the two tones, so the figure reads
          against it, and a band every storey so the fall has something to streak. */}
      {/* Two tones, split down the middle: a dark figure on one flat value has no
          silhouette, and that is a dressing question the stand-in still has to get
          right for the camera to be judged on its own. */}
      <mesh position={[cx, -STREET * 0.25, DECK.z1 + 0.06]} material={faceLow}>
        <boxGeometry args={[w, STREET / 2, 0.06]} />
      </mesh>
      <mesh position={[cx, -STREET * 0.75, DECK.z1 + 0.06]} material={face}>
        <boxGeometry args={[w, STREET / 2, 0.06]} />
      </mesh>
      <Batched items={bands} />
      {/* The street, the cross-block it empties into, and the 9 m slot through
          it — the same masses the dressed alley has, so the last shot has walls
          to converge and a light to walk at instead of a flat face. */}
      <mesh position={[0, -STREET - 0.5, ALLEY.z - 20]} rotation={[-Math.PI / 2, 0, 0]} material={slab}>
        <planeGeometry args={[400, 400]} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 46, -STREET / 2, ALLEY.z + 14.5]} material={slab}>
          <boxGeometry args={[83, STREET, 28]} />
        </mesh>
      ))}
      {/* The slot's own walls, and the shopfront closing it 16 m in: one lit face,
          which is the only warm thing in the frame and the beat's cue. */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (ALLEY.width / 2 + 1), -STREET + 7, ALLEY.z + 8]} material={slab}>
          <boxGeometry args={[2, 14, 16]} />
        </mesh>
      ))}
      <mesh position={[0, -STREET + 4.4, ALLEY.z + 15.6]} material={led}>
        <boxGeometry args={[ALLEY.width - 0.4, 8.6, 0.3]} />
      </mesh>
    </group>
  );
}
