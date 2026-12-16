import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry
} from "three";
import { Batched, type Box } from "./batch";
import { BOARDS } from "./Signs";
import { ALT_SCALE, NEON, RAMP, VALUES } from "./manifest";
import { world } from "./state";

/**
 * The street the descent lands on, in world units.
 *
 * Every reflection is keyed to the board that casts it: the blade list is the
 * same array the signs are built from, so a board cannot move without its
 * reflection moving with it. A reflection is a *streak* down the road toward the
 * camera — long in the direction of travel, thin across it, and always thinner
 * than the light above it, dimming as the road recedes. A wide short tile reads
 * as a coloured card lying on the asphalt, which is what the old quads did.
 *
 * It also carries the street-level life the 2 m frame was missing: the kerb line
 * on both walls, cables across the canyon, traffic going down it, and two vents
 * of steam that catch the sodium.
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

/** The reflection a board throws: thin streaks down the road, thinning as they go. */
function reflect(out: Dash[], x: number, z: number, height: number, ink: string, gain = 1) {
  const tone = new Color(ink);
  const base = new Color(VALUES.K0);
  const length = Math.min(150, Math.max(16, height * 3.2));
  const n = Math.max(5, Math.round(length / 3.2));
  for (let i = 0; i < n; i += 1) {
    const t = i / n;
    // the streak breaks and drifts as the road runs out from under the sign
    const drift = Math.sin(i * 1.7 + x * 0.3) * 0.22;
    const dim = new Color().lerpColors(tone, base, 0.22 + 0.74 * t * t);
    out.push({
      x: x + drift,
      y: 0.045,
      z: z + 1.6 + t * length,
      w: (0.13 - 0.07 * t) * gain,
      d: 1.5 + 1.5 * (1 - t),
      colour: dim
    });
  }
}

/** Shopfront spill: light pooling against the wall it comes out of. */
function spill(out: Dash[], side: 1 | -1, z: number, length: number, ink: string) {
  const tone = new Color(ink);
  const base = new Color(VALUES.K0);
  const steps = Math.round(length / 5);
  for (let i = 0; i < steps; i += 1) {
    const t = i / steps;
    const x = side * (HALF - 0.9 - 1.5 * (1 - t));
    out.push({
      x,
      y: 0.045,
      z: z - t * 6,
      w: 0.24 + 0.5 * (1 - t),
      d: 3.2,
      colour: new Color().lerpColors(tone, base, 0.32 + 0.42 * t)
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
  reflect(out, 1.25, -1.4, 3.2, NEON.paper, 0.9);
  reflect(out, 1.75, -1.1, 2.2, NEON.sodium, 0.7);
  spill(out, -1, -10, 60, NEON.sodium);
  spill(out, 1, -16, 70, NEON.sodium);
  spill(out, -1, -120, 50, NEON.cyan);
  return out;
}

/** Cables across the canyon, and the kerb line on both walls: one batch. */
function hardware(): Box[] {
  const out: Box[] = [];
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
      out.push({
        x: (i - 1) * 0.9,
        y: y - i * 0.35 - 0.4,
        z: z + i * 0.5,
        w: HALF * 2.1,
        h: t,
        d: t,
        ry: (i - 1) * 0.02,
        color: VALUES.K0
      });
    }
  }
  for (const side of [-1, 1]) {
    out.push({
      x: side * (HALF - 0.06),
      y: 0.07,
      z: (NEAR + FAR) / 2,
      w: 0.11,
      h: 0.05,
      d: ROAD_LEN,
      color: NEON.sodium
    });
  }
  return out;
}

/** Steam: a stack of plates that rises and thins, catching the sodium. */
function steam(x: number, z: number): Box[] {
  const out: Box[] = [];
  for (let i = 0; i < 7; i += 1) {
    out.push({
      x,
      y: 0.6 + i * 0.75,
      z,
      w: 1.1 + i * 0.55,
      h: 0.5,
      d: 0.02,
      ry: i * 0.5,
      color: NEON.sodium,
      alpha: 0.14 - i * 0.016
    });
  }
  return out;
}

/** Traffic on the street itself: sodium one way, hot red the other. */
function StreetTraffic() {
  const mesh = useRef<InstancedMesh | null>(null);
  const built = useMemo(() => {
    const material = new MeshBasicMaterial({ toneMapped: false, fog: true });
    const m = new InstancedMesh(new BoxGeometry(1, 1, 1), material, 12);
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(35048);
    return m;
  }, []);
  const lanes = useMemo(
    () => [
      { x: 2.4, dir: -1, speed: 9, len: 1.6, ink: NEON.sodium },
      { x: 3.3, dir: -1, speed: 12, len: 2.2, ink: NEON.magenta },
      { x: -2.6, dir: 1, speed: 10, len: 1.8, ink: NEON.magenta },
      { x: -3.6, dir: 1, speed: 8, len: 1.4, ink: NEON.sodium }
    ],
    []
  );
  const dummy = useMemo(() => new Object3D(), []);
  const colour = useMemo(() => new Color(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    let n = 0;
    for (const lane of lanes) {
      for (let k = 0; k < 3; k += 1) {
        const run = 120;
        const phase = ((k / 3) * run + t * lane.speed * lane.dir) % run;
        const along = (phase < 0 ? phase + run : phase) - run + 8;
        dummy.position.set(lane.x, 0.06, along);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.34, 0.02, lane.len);
        dummy.updateMatrix();
        built.setMatrixAt(n, dummy.matrix);
        built.setColorAt(n, colour.set(lane.ink));
        n += 1;
      }
    }
    built.instanceMatrix.needsUpdate = true;
    if (built.instanceColor) built.instanceColor.needsUpdate = true;
  });

  return <primitive ref={mesh} object={built} />;
}

export function Street() {
  const road = useMemo(() => new PlaneGeometry(HALF * 2 + 2, ROAD_LEN), []);
  const roadMat = useMemo(
    () => new MeshBasicMaterial({ color: new Color(RAMP.K0.base), toneMapped: false, fog: true }),
    []
  );
  const list = useMemo(dashes, []);
  const wire = useMemo(hardware, []);
  const vents = useMemo(() => [...steam(-5.4, -34), ...steam(5.0, -96)], []);
  const mesh = useRef<InstancedMesh | null>(null);
  const ventsRef = useRef<Group | null>(null);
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

  useFrame(() => {
    if (!ventsRef.current) return;
    const t = performance.now() / 1000;
    ventsRef.current.position.y = (world.rain || 0) * 0.2 + Math.sin(t * 0.9) * 0.12;
    ventsRef.current.position.x = Math.sin(t * 0.5) * 0.35;
  });

  return (
    <group>
      {/* the road: one dark plate from the landing back into the canyon */}
      <mesh geometry={road} material={roadMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, (NEAR + FAR) / 2]} />
      {/* kerb line, cables, wet streaks off the boards */}
      <Batched items={wire} />
      <instancedMesh ref={place} args={[geometry, new MeshBasicMaterial({ toneMapped: false }), Math.max(1, list.length)]} frustumCulled={false} />
      <StreetTraffic />
      <group ref={ventsRef}>
        <Batched items={vents} transparent />
      </group>
    </group>
  );
}
