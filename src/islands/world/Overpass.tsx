import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Group, MeshBasicMaterial, Color } from "three";
import { massMaterial } from "./toon";
import { NEON, RAMP } from "./manifest";
import { world } from "./state";

/**
 * The elevated road.
 *
 * A night city is read in layers, and the street is only the bottom one: the
 * deck over it puts a lit horizontal through the canyon at 47 m and a second
 * band of traffic above the street at 2 m, and it is the thing that tells the
 * eye the city has more than one level. Two decks, at different heights and
 * different directions, so they cross rather than stack.
 *
 * The structure is a mass, so it inks and fogs with the buildings; the light on
 * it is the sodium strip along the parapet, which is a line and nothing more.
 */

const DECKS = [
  { y: 7.2, z: -72, span: 520, w: 11, rot: 0 },
  { y: 15.5, z: -290, span: 620, w: 13, rot: 0 }
];

export function Overpass() {
  const group = useRef<Group | null>(null);
  const wall = useMemo(() => massMaterial("violet", { facade: false }), []);
  const pier = useMemo(() => massMaterial("violet", { facade: false }), []);
  const stripe = useMemo(
    () => new MeshBasicMaterial({ color: new Color(NEON.sodium), toneMapped: false }),
    []
  );
  const dark = useMemo(
    () => new MeshBasicMaterial({ color: new Color(RAMP.K0.base), toneMapped: false }),
    []
  );

  const piers = useMemo(() => {
    const out: { x: number; z: number; y: number; h: number }[] = [];
    for (const deck of DECKS) {
      for (let x = -deck.span / 2 + 40; x <= deck.span / 2 - 40; x += 72) {
        out.push({ x, z: deck.z, y: deck.y, h: deck.y });
      }
    }
    return out;
  }, []);

  useFrame(() => {
    if (group.current) group.current.position.y = -world.alt;
  });

  return (
    <group ref={group}>
      {DECKS.map((deck, i) => (
        <group key={i} position={[0, deck.y, deck.z]} rotation={[0, deck.rot, 0]}>
          {/* deck */}
          <mesh material={wall}>
            <boxGeometry args={[deck.span, 1.5, deck.w]} />
          </mesh>
          {/* underside shadow: the road is dark, the traffic sits on it */}
          <mesh material={dark} position={[0, 0.78, 0]}>
            <boxGeometry args={[deck.span - 0.6, 0.12, deck.w - 2]} />
          </mesh>
          {/* parapets */}
          <mesh material={wall} position={[0, 1.1, deck.w / 2 - 0.35]}>
            <boxGeometry args={[deck.span, 1.0, 0.7]} />
          </mesh>
          <mesh material={wall} position={[0, 1.1, -deck.w / 2 + 0.35]}>
            <boxGeometry args={[deck.span, 1.0, 0.7]} />
          </mesh>
          {/* the sodium line that makes the deck an emitter */}
          <mesh material={stripe} position={[0, 1.62, deck.w / 2 - 0.35]}>
            <boxGeometry args={[deck.span, 0.07, 0.76]} />
          </mesh>
          <mesh material={stripe} position={[0, 1.62, -deck.w / 2 + 0.35]}>
            <boxGeometry args={[deck.span, 0.07, 0.76]} />
          </mesh>
        </group>
      ))}
      {piers.map((p, i) => (
        <mesh key={`pier-${i}`} material={pier} position={[p.x, p.h / 2, p.z]}>
          <boxGeometry args={[3.2, p.h, 3.2]} />
        </mesh>
      ))}
    </group>
  );
}
