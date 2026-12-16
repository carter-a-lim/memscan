import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, Group } from "three";
import { Batched, type Box } from "./batch";
import { mergePieces } from "./massing";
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
 *
 * Both decks and every pier are one merged mass and one flat batch — twenty-four
 * meshes became two, and the deck that carries traffic is still the same deck.
 */

const DECKS = [
  { y: 7.2, z: -72, span: 520, w: 11, rot: 0 },
  { y: 15.5, z: -290, span: 620, w: 13, rot: 0 }
];

export function Overpass() {
  const group = useRef<Group | null>(null);
  const wall = useMemo(() => massMaterial("violet", { facade: false }), []);

  const piers = useMemo(() => {
    const out: { x: number; z: number; y: number; h: number }[] = [];
    for (const deck of DECKS) {
      for (let x = -deck.span / 2 + 40; x <= deck.span / 2 - 40; x += 72) {
        out.push({ x, z: deck.z, y: deck.y, h: deck.y });
      }
    }
    return out;
  }, []);

  const structure = useMemo(() => {
    const pieces = [
      ...DECKS.flatMap((deck) => [
        { x: 0, y: deck.y, z: deck.z, w: deck.span, h: 1.5, d: deck.w },
        { x: 0, y: deck.y + 1.1, z: deck.z + deck.w / 2 - 0.35, w: deck.span, h: 1.0, d: 0.7 },
        { x: 0, y: deck.y + 1.1, z: deck.z - deck.w / 2 + 0.35, w: deck.span, h: 1.0, d: 0.7 }
      ]),
      ...piers.map((p) => ({ x: p.x, y: p.h / 2, z: p.z, w: 3.2, h: p.h, d: 3.2 }))
    ];
    const { position, normal } = mergePieces(pieces);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("normal", new BufferAttribute(normal, 3));
    g.computeBoundingSphere();
    return g;
  }, [piers]);

  const light = useMemo<Box[]>(
    () =>
      DECKS.flatMap((deck) => [
        // underside shadow: the road is dark, the traffic sits on it
        { x: 0, y: deck.y + 0.78, z: deck.z, w: deck.span - 0.6, h: 0.12, d: deck.w - 2, color: RAMP.K0.base },
        { x: 0, y: deck.y + 1.62, z: deck.z + deck.w / 2 - 0.35, w: deck.span, h: 0.07, d: 0.76, color: NEON.sodium },
        { x: 0, y: deck.y + 1.62, z: deck.z - deck.w / 2 + 0.35, w: deck.span, h: 0.07, d: 0.76, color: NEON.sodium }
      ]),
    []
  );

  useFrame(() => {
    if (group.current) group.current.position.y = -world.alt;
  });

  return (
    <group ref={group}>
      <mesh geometry={structure} material={wall} />
      <Batched items={light} />
    </group>
  );
}
