/**
 * The motion on simple shapes: the film's staging with nothing dressed on it.
 *
 * Carter's rule, in the Captain's words: while the motion is still being got
 * right, it runs on simple shapes and nothing else, and `?bare=1` is not bare if
 * the city is still behind it. So this file replaces the authored set *and* the
 * world: no procedural city, no far city, no rain, no signs, no sky dome, no ink
 * pass, no halftone, no bloom, no accents. Every object left is one the camera can
 * collide with, be occluded by or travel past — the deck, its parapet, the face he
 * falls past, the street he lands on, the slot he walks into and the figure.
 *
 * The scene answers one question per frame: is the camera right? So the values are
 * chosen for that question alone. The face is one mid tone where the figure is and
 * one dark tone above the split, so a dark figure has a silhouette and the split is
 * a world-horizontal line the eye can check the frame against. The ground is the
 * dark tone, so the face's foot reads as a step; the doorway is the one bright
 * rectangle, because the last beat needs something to walk at.
 */

import { useMemo } from "react";
import { MeshBasicMaterial } from "three";
import { NEON, RAMP } from "../manifest";
import { Batched, type Box } from "../batch";
import { ALLEY, DECK, PARAPET, STREET, chutePieces } from "./frame";

/**
 * Flat unlit values, on purpose. The ladder's mass materials are built for the ink
 * pass and render as nothing without it; a test scene wants plain hexes and no
 * lighting term at all, because a light is a value the camera did not produce.
 */
const flat = (hex: string) => new MeshBasicMaterial({ color: hex, fog: false });
/**
 * Grey-box greys, chosen for visibility and nothing else: this scene exists so a
 * person can see where the camera is pointing. Mid values, flat, no falloff, no
 * haze, and one rule — the figure is always clearly darker than what is behind
 * him, and the bands are always clearly lighter than the wall.
 */
const dark = flat("#7c8087"); // the parapet's body
const mid = flat("#a2a6ae"); // the face he falls past: one step above the figure
const floor = flat("#c3c7cf"); // the street: the lightest large surface
const flank = flat("#84888f"); // the blocks that make the slot
const lit = flat("#f8fafc"); // the coping, the ladder marks, the doorway
const storey = flat("#e6e9ef"); // the face's own storey bands, and the chute's

/** A flat band every storey: the fall's only motion cue, and no pattern in it. */
const STOREY = 12;
const BANDS: Box[] = (() => {
  const out: Box[] = [];
  for (let y = -STOREY; y > -STREET; y -= STOREY) {
    out.push({ x: 0, y, z: DECK.z1 + 0.3, w: DECK.x1 - DECK.x0, h: 0.5, d: 0.6, color: "#e6e9ef" });
  }
  return out;
})();

export function Bare() {
  const bands = useMemo(() => BANDS, []);
  // The chute the fall goes through, and the frame the hidden cut happens in.
  // Two tones, because a wipe in one flat value is a grey flash: the masses that
  // make the hole read as a structure, the two strips inside it as its walls.
  const chute = useMemo(() => chutePieces(), []);
  const w = DECK.x1 - DECK.x0;
  const d = DECK.z1 - DECK.z0;
  const cx = (DECK.x0 + DECK.x1) / 2;
  const cz = (DECK.z0 + DECK.z1) / 2;
  return (
    <group name="cutscene-bare">
      {/* The tower he jumps off, the deck on top of it, and the parapet at the lip. */}
      <mesh position={[cx, -STREET / 2, cz]} material={dark}>
        <boxGeometry args={[w, STREET, d]} />
      </mesh>
      {/* The roof he runs on reads lighter than the tower's mass, so the pace of the
          run has a surface, and the coping is the dark bar at the end of it — the one
          foreground object that says "edge" when the lens goes over. */}
      <mesh position={[cx, -0.06, cz]} rotation={[-Math.PI / 2, 0, 0]} material={mid}>
        <planeGeometry args={[w, d]} />
      </mesh>
      <mesh position={[cx, PARAPET / 2, DECK.z1 - 0.25]} material={dark}>
        <boxGeometry args={[w, PARAPET, 0.5]} />
      </mesh>
      {/* The coping itself, catching the city's light: the bar across the bottom of
          the edge shot, and the one thing in that frame that says "he is leaning
          over something". Everything else at the lip is a flat value. */}
      <mesh position={[cx, PARAPET + 0.02, DECK.z1 - 0.25]} material={lit}>
        <boxGeometry args={[w, 0.04, 0.5]} />
      </mesh>
      {/* The face he falls past: one mid tone, with one flat band every storey.
          Not a pattern — a fall past a featureless wall cannot be judged at all,
          because the figure then sits still in a void and the only thing that
          could show the camera moving is gone. The bands are the storey rhythm
          and nothing else: no cells, no hatch, no lattice. */}
      <mesh position={[cx, -STREET / 2, DECK.z1 + 0.06]} material={mid}>
        <boxGeometry args={[w, STREET, 0.06]} />
      </mesh>
      <Batched items={bands} />
      {/* The projecting storey with the service void in it: he falls in through the
          top, the walls are the whole picture for a moment, and the third-person
          camera is already beside him when he comes out under it. */}
      {chute.map((p, i) => (
        <mesh
          key={`chute-${i}`}
          position={[p.x, p.y, p.z]}
          material={p.tone === "body" ? flank : p.tone === "ledge" ? storey : mid}
        >
          <boxGeometry args={[p.w, p.h, p.d]} />
        </mesh>
      ))}
      {/* The street he lands on, and the cross-block it empties into — with the
          9 m slot through it and the doorway he walks at. */}
      <mesh position={[0, -STREET - 0.5, ALLEY.z - 20]} rotation={[-Math.PI / 2, 0, 0]} material={floor}>
        <planeGeometry args={[400, 400]} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 46, -STREET / 2, ALLEY.z + 14.5]} material={flank}>
          <boxGeometry args={[83, STREET, 28]} />
        </mesh>
      ))}
      {/* Three flat marks down the face across the avenue, at 30, 70 and 110 m below
          the lip. The eye needs a ladder to read a drop as a distance: one light at
          the bottom is a light in the dark. */}
      {[-30, -70, -110].map((y) =>
        [-1, 1].map((side) => (
          <mesh key={`${y}:${side}`} position={[side * 46, y, ALLEY.z + 0.48]} material={lit}>
            <boxGeometry args={[83, 0.5, 0.04]} />
          </mesh>
        ))
      )}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (ALLEY.width / 2 + 1), -STREET + 7, ALLEY.z + 8]} material={flank}>
          <boxGeometry args={[2, 14, 16]} />
        </mesh>
      ))}
      <mesh position={[0, -STREET + 4.4, ALLEY.z + 15.6]} material={lit}>
        <boxGeometry args={[ALLEY.width - 0.4, 8.6, 0.3]} />
      </mesh>
    </group>
  );
}
