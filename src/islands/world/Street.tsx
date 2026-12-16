import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, DoubleSide, Group, InstancedMesh, MeshBasicMaterial, Object3D, PlaneGeometry } from "three";
import { BOARDS } from "./Signs";
import { ALT_SCALE, NEON, RAMP, VALUES } from "./manifest";
import { world } from "./state";

/**
 * The street the descent lands on, in world units.
 *
 * The wet road was a handful of quads placed by hand, which is why a sign with
 * nothing under it broke the illusion at 2 m. Here every reflection is keyed to
 * the board that casts it: the blade list is the same array the signs are built
 * from, so a board cannot move without its reflection moving with it. The
 * reflection is a run of dashes down the road toward the camera, dimming as the
 * road recedes — flat shapes, no gradient, exactly the register's rule that a
 * reflection is a line and wet asphalt is a dark plate.
 *
 * It also carries the street-level life the 2 m frame was missing: the kerb
 * line on both walls, cables across the canyon, shopfront light spilling onto
 * the road, and two vents of steam that catch the sodium.
 */

const U = ALT_SCALE;

/** Corridor width and the road's own run, in units. */
const HALF = 7.2;
const FAR = -400;
const NEAR = 18;
const ROAD_LEN = NEAR - FAR;

interface Dash {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  colour: Color;
}

/** The reflection a board throws: dashes down the road, thinning as they go. */
function reflect(out: Dash[], x: number, z: number, height: number, ink: string, gain = 1) {
  const tone = new Color(ink);
  const base = new Color(VALUES.K0);
  const length = Math.min(150, Math.max(16, height * 3.2));
  const n = Math.max(4, Math.round(length / 3.4));
  for (let i = 0; i < n; i += 1) {
    const t = i / n;
    // the streak breaks and drifts as the road runs out from under the sign
    const drift = Math.sin(i * 1.7 + x * 0.3) * 0.22;
    const dim = new Color().lerpColors(tone, base, 0.24 + 0.72 * t * t);
    out.push({
      x: x + drift,
      y: 0.045,
      z: z + 1.6 + t * length,
      w: (0.5 - 0.34 * t) * gain,
      d: 1.5 + 1.1 * (1 - t) * gain,
      colour: dim
    });
  }
}

/** Shopfront spill: light pooling against the wall it comes out of. */
function spill(out: Dash[], side: 1 | -1, z: number, length: number, ink: string) {
  const tone = new Color(ink);
  const base = new Color(VALUES.K0);
  for (let i = 0; i < Math.round(length / 5); i += 1) {
    const t = i / Math.round(length / 5);
    const x = side * (HALF - 0.9 - 1.5 * (1 - t));
    out.push({
      x,
      y: 0.045,
      z: z - t * 6,
      w: 0.9 + 1.4 * (1 - t),
      d: 3.4,
      colour: new Color().lerpColors(tone, base, 0.35 + 0.4 * t)
    });
  }
}

function dashes(): Dash[] {
  const out: Dash[] = [];
  // One reflection per board, from the same list the signs read.
  for (const b of BOARDS) {
    if (b.x > 12 || b.z < -300) continue;
    reflect(out, b.x, b.z, b.y, b.ink, b.w / 2.4);
  }
  // The landing's own window and the sodium line under the sill, which sit at
  // the end of the block on the right of the 2 m frame.
  reflect(out, 1.25 * 1, -1.4, 3.2, NEON.paper, 0.9);
  reflect(out, 1.75, -1.1, 2.2, NEON.sodium, 0.7);
  spill(out, -1, -10, 60, NEON.sodium);
  spill(out, 1, -16, 70, NEON.sodium);
  spill(out, -1, -120, 50, NEON.cyan);
  return out;
}

function cables(): Array<{ x: number; y: number; z: number; w: number; d: number; h: number; ry: number }> {
  const out = [];
  const rows = [
    [4.2, -18, 0.11],
    [6.4, -56, 0.1],
    [3.1, -92, 0.1],
    [7.6, -132, 0.11],
    [5.2, -176, 0.1],
    [9.0, -228, 0.1]
  ];
  for (const [y, z, t] of rows) {
    // two or three strands per crossing, sagging a little apart
    for (let i = 0; i < 3; i += 1) {
      out.push({ x: (i - 1) * 0.9, y: y - i * 0.35 - 0.4, z: z + i * 0.5, w: HALF * 2.1, h: t, d: t, ry: (i - 1) * 0.02 });
    }
  }
  return out;
}

/** Steam: a stack of plates that rises and thins, catching the sodium. */
function Steam({ x, z }: { x: number; z: number }) {
  const group = useRef<Group | null>(null);
  const plates = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => ({
        y: 0.6 + i * 0.75,
        w: 1.1 + i * 0.55,
        h: 0.5,
        opacity: 0.14 - i * 0.016
      })),
    []
  );
  useFrame(() => {
    if (!group.current) return;
    const t = performance.now() / 1000;
    group.current.position.y = (world.rain || 0) * 0.2 + Math.sin(t * 0.9 + x) * 0.12;
    group.current.position.x = x + Math.sin(t * 0.5 + z) * 0.35;
  });
  return (
    <group ref={group} position={[x, 0, z]}>
      {plates.map((p, i) => (
        <mesh key={i} position={[0, p.y, 0]} rotation={[0, i * 0.5, 0]}>
          <planeGeometry args={[p.w, p.h]} />
          <meshBasicMaterial
            color={NEON.sodium}
            transparent
            opacity={p.opacity}
            depthWrite={false}
            toneMapped={false}
            side={DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

export function Street() {
  const road = useMemo(() => new PlaneGeometry(HALF * 2 + 2, ROAD_LEN), []);
  const roadMat = useMemo(
    () => new MeshBasicMaterial({ color: new Color(RAMP.K0.base), toneMapped: false, fog: true }),
    []
  );
  const list = useMemo(dashes, []);
  const kerb = useMemo(
    () => ({
      left: new MeshBasicMaterial({ color: new Color(NEON.sodium), toneMapped: false, fog: true }),
      right: new MeshBasicMaterial({ color: new Color(NEON.sodium), toneMapped: false, fog: true })
    }),
    []
  );
  const wire = useMemo(
    () => new MeshBasicMaterial({ color: new Color(VALUES.K0), toneMapped: false, fog: true }),
    []
  );
  const crosses = useMemo(cables, []);
  const mesh = useRef<InstancedMesh | null>(null);
  const geometry = useMemo(() => new BoxGeometry(1, 1, 1), []);

  const place = (node: InstancedMesh | null) => {
    mesh.current = node;
    if (!node) return;
    const dummy = new Object3D();
    list.forEach((d, i) => {
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(d.w, 0.02, d.d);
      dummy.updateMatrix();
      node.setMatrixAt(i, dummy.matrix);
      node.setColorAt(i, d.colour);
    });
    node.instanceMatrix.needsUpdate = true;
    if (node.instanceColor) node.instanceColor.needsUpdate = true;
  };

  return (
    <group>
      {/* the road: one dark plate from the landing back into the canyon */}
      <mesh geometry={road} material={roadMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, (NEAR + FAR) / 2]} />
      {/* the kerb line, both walls, unbroken: the street's own edge */}
      {[-1, 1].map((side) => (
        <mesh key={side} material={kerb.right} position={[side * (HALF - 0.06), 0.07, (NEAR + FAR) / 2]}>
          <boxGeometry args={[0.11, 0.05, ROAD_LEN]} />
        </mesh>
      ))}
      {/* one instanced pass for every reflection on the road */}
      <instancedMesh ref={place} args={[geometry, new MeshBasicMaterial({ toneMapped: false }), Math.max(1, list.length)]} frustumCulled={false} />
      {/* cables across the canyon */}
      {crosses.map((c, i) => (
        <mesh key={i} material={wire} position={[c.x, c.y, c.z]} rotation={[0, c.ry, 0]}>
          <boxGeometry args={[c.w, c.h, c.d]} />
        </mesh>
      ))}
      <Steam x={-5.4} z={-34} />
      <Steam x={5.0} z={-96} />
    </group>
  );
}
