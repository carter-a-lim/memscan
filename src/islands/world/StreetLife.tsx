import { useMemo } from "react";
import { BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, Object3D, PlaneGeometry } from "three";
import { ALT_SCALE, NEON, RAMP, VALUES } from "./manifest";

/**
 * Street-level life at the landing, in world units.
 *
 * At 2 m the frame is a slot about two units wide between the landing's two
 * blocks, with the city visible above them. Everything at eye level lives in
 * that slot: a lit shopfront either side, an awning over it, a doorway, a
 * vending glow, a kerb, cables, and steam crossing the gap. It is built beside
 * `Landing.tsx` and reads the same yardstick, so the shopfront sits on the wall
 * the window already sits on instead of floating near it.
 *
 * Flat values, hard edges: a lit band is a strip of an accent, never a glow.
 * Steam is the one soft thing in the frame, because weather is not a plane.
 */

const U = ALT_SCALE;
const m = (metres: number) => metres * U;

/** The landing's two blocks: fronts at z -3.16, right block from x 1, left to x -1. */
const FRONT = -3.2;

const flat = (hex: string) => new MeshBasicMaterial({ color: new Color(hex), toneMapped: false, fog: true });

/** A run of light-thinned plates on the road, the way a wet surface holds light. */
function pool(x: number, z: number, w: number, d: number, colour: string, count: number) {
  const tone = new Color(colour);
  const base = new Color(RAMP.K0.base);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / count;
    out.push({
      x: x + Math.sin(i * 2.3 + x) * w * 0.18,
      z: z + t * d,
      w: w * (1 - 0.5 * t),
      d: Math.max(0.22, (d / count) * 0.68),
      colour: new Color().lerpColors(tone, base, 0.46 + 0.5 * t)
    });
  }
  return out;
}

export function StreetLife() {
  const box = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const plate = useMemo(() => new PlaneGeometry(1, 1), []);
  const steel = useMemo(() => flat(RAMP.K1.light), []);
  const sodium = useMemo(() => flat(NEON.sodium), []);
  const cyan = useMemo(() => flat(NEON.cyan), []);
  const paper = useMemo(() => flat(NEON.paper), []);
  const recess = useMemo(() => flat(VALUES.K1), []);

  const reflections = useMemo(
    () => [
      ...pool(1.7, -3.0, 0.2, 2.7, NEON.sodium, 8),
      ...pool(2.1, -2.95, 0.13, 2.5, NEON.sodium, 7),
      ...pool(2.8, -2.9, 0.1, 2.3, NEON.cyan, 6),
      ...pool(-1.4, -2.95, 0.18, 2.5, NEON.cyan, 6),
    ],
    []
  );

  const placeWet = (node: InstancedMesh | null) => {
    if (!node) return;
    const dummy = new Object3D();
    reflections.forEach((r, i) => {
      dummy.position.set(r.x, 0.05, r.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(r.w, 0.02, r.d);
      dummy.updateMatrix();
      node.setMatrixAt(i, dummy.matrix);
      node.setColorAt(i, r.colour);
    });
    node.instanceMatrix.needsUpdate = true;
    if (node.instanceColor) node.instanceColor.needsUpdate = true;
  };

  return (
    <group>
      {/* Right block: a shopfront in three panes, a fascia line, an awning.
          The block's front face is at z -3.2 and the camera only sees x 1 to
          2.4 of it, so the band is authored inside that window instead of
          centred on a wall that runs off frame. */}
      <mesh geometry={plate} material={recess} position={[1.75, 0.47, FRONT + 0.01]} scale={[1.5, 0.36, 1]} />
      {[1.28, 1.75, 2.22].map((x, i) => (
        <mesh
          key={i}
          geometry={plate}
          material={i === 1 ? paper : sodium}
          position={[x, 0.46, FRONT + 0.03]}
          scale={[0.4, 0.24, 1]}
        />
      ))}
      <mesh geometry={plate} material={paper} position={[1.75, 0.66, FRONT + 0.03]} scale={[1.5, 0.035, 1]} />
      <mesh geometry={box} material={steel} position={[1.75, 0.74, FRONT + 0.16]} scale={[1.6, 0.035, 0.34]} />

      {/* Left block: the same band, cooler, so the slot is lit on both sides. */}
      <mesh geometry={plate} material={recess} position={[-1.6, 0.46, FRONT + 0.01]} scale={[0.8, 0.34, 1]} />
      <mesh geometry={plate} material={cyan} position={[-1.6, 0.46, FRONT + 0.03]} scale={[0.66, 0.2, 1]} />
      <mesh geometry={plate} material={sodium} position={[-1.6, 0.64, FRONT + 0.03]} scale={[0.8, 0.035, 1]} />

      {/* Cables across the slot, where the sky is. */}
      {[-1.9, -2.35, -2.8].map((y, i) => (
        <mesh
          key={i}
          geometry={box}
          material={steel}
          position={[i * 0.15 - 0.15, y, FRONT + 1.0 + i * 0.6]}
          scale={[m(9), 0.03, 0.03]}
        />
      ))}

      {/* The reflections the shopfronts throw down the slot. */}
      <instancedMesh
        ref={placeWet}
        args={[box, new MeshBasicMaterial({ toneMapped: false }), Math.max(1, reflections.length)]}
        frustumCulled={false}
      />

      {/* Vent steam, restoring into the sodium: the frame's one soft element. */}
      {[0, 1, 2, 3].map((i) => (
        <mesh
          key={i}
          geometry={plate}
          position={[2.05 + i * 0.04, m(0.25 + i * 0.34), FRONT + m(0.5) + i * 0.05]}
          rotation={[0, i * 0.45, 0]}
          scale={[m(0.32 + i * 0.16), m(0.4 + i * 0.28), 1]}
        >
          <meshBasicMaterial color={NEON.sodium} transparent opacity={0.06 - i * 0.012} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
