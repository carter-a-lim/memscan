import { useMemo } from "react";
import { BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { Batched, type Box } from "./batch";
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
 *
 * The reflections are streaks, not tiles: long down the slot, thin across it,
 * and thinner than the pane that throws them. The whole set is two batches and
 * one instanced pass.
 */

const U = ALT_SCALE;
const m = (metres: number) => metres * U;

/** The landing's two blocks: fronts at z -3.16, right block from x 1, left to x -1. */
const FRONT = -3.2;

/**
 * A run of light-thinned streaks on the road, the way a wet surface holds light:
 * a line broken into dashes, never a tile. The width is a fraction of the pane
 * that throws it and it narrows with distance, so a reflection is always thinner
 * than the light above it, and the run stops short of the camera's feet where a
 * single streak would be a wedge across the bottom of the frame.
 */
function pool(x: number, z: number, w: number, d: number, colour: string, count: number) {
  const tone = new Color(colour);
  const base = new Color(RAMP.K0.base);
  const out = [];
  const run = Math.min(d, 2.1);
  for (let i = 0; i < count; i += 1) {
    const t = i / count;
    out.push({
      x: x + Math.sin(i * 2.3 + x) * w * 0.18,
      z: z + 0.35 + t * run,
      w: w * (0.55 - 0.28 * t),
      d: Math.max(0.12, (run / count) * 0.62),
      colour: new Color().lerpColors(tone, base, 0.4 + 0.56 * t)
    });
  }
  return out;
}

export function StreetLife() {
  const shop = useMemo<Box[]>(() => {
    const out: Box[] = [];
    // Right block: a shopfront in three panes, a fascia line, an awning. The
    // block's front face is at z -3.2 and the camera only sees x 1 to 2.4 of
    // it, so the band is authored inside that window.
    out.push({ x: 1.75, y: 0.47, z: FRONT + 0.01, w: 1.5, h: 0.36, d: 0.02, color: VALUES.K1 });
    out.push({ x: 1.28, y: 0.46, z: FRONT + 0.03, w: 0.4, h: 0.24, d: 0.02, color: NEON.sodium });
    out.push({ x: 1.75, y: 0.46, z: FRONT + 0.03, w: 0.4, h: 0.24, d: 0.02, color: NEON.paper });
    out.push({ x: 2.22, y: 0.46, z: FRONT + 0.03, w: 0.4, h: 0.24, d: 0.02, color: NEON.sodium });
    out.push({ x: 1.75, y: 0.66, z: FRONT + 0.03, w: 1.5, h: 0.035, d: 0.02, color: NEON.paper });
    out.push({ x: 1.75, y: 0.74, z: FRONT + 0.16, w: 1.6, h: 0.035, d: 0.34, color: RAMP.K1.light });

    // Left block: the same band, cooler, so the slot is lit on both sides.
    out.push({ x: -1.6, y: 0.46, z: FRONT + 0.01, w: 0.8, h: 0.34, d: 0.02, color: VALUES.K1 });
    out.push({ x: -1.6, y: 0.46, z: FRONT + 0.03, w: 0.66, h: 0.2, d: 0.02, color: NEON.cyan });
    out.push({ x: -1.6, y: 0.64, z: FRONT + 0.03, w: 0.8, h: 0.035, d: 0.02, color: NEON.sodium });

    // Cables across the slot, where the sky is.
    [-1.9, -2.35, -2.8].forEach((y, i) => {
      out.push({ x: i * 0.15 - 0.15, y, z: FRONT + 1.0 + i * 0.6, w: m(9), h: 0.03, d: 0.03, color: RAMP.K1.light });
    });
    return out;
  }, []);

  const vent = useMemo<Box[]>(
    () =>
      [0, 1, 2, 3].map((i) => ({
        x: 2.05 + i * 0.04,
        y: m(0.25 + i * 0.34),
        z: FRONT + m(0.5) + i * 0.05,
        w: m(0.32 + i * 0.16),
        h: m(0.4 + i * 0.28),
        d: 0.02,
        ry: i * 0.45,
        color: NEON.sodium,
        alpha: 0.06 - i * 0.012
      })),
    []
  );

  const reflections = useMemo(
    () => [
      ...pool(1.7, -3.0, 0.2, 2.7, NEON.sodium, 8),
      ...pool(2.1, -2.95, 0.13, 2.5, NEON.sodium, 7),
      ...pool(2.8, -2.9, 0.1, 2.3, NEON.cyan, 6),
      ...pool(-1.4, -2.95, 0.18, 2.5, NEON.cyan, 6)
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
      <Batched items={shop} />
      <instancedMesh
        ref={placeWet}
        args={[new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ toneMapped: false }), Math.max(1, reflections.length)]}
        frustumCulled={false}
      />
      <Batched items={vent} transparent />
    </group>
  );
}
