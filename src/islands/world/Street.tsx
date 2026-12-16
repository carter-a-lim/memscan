import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { Batched, type Box } from "./batch";
import { BOARDS } from "./Signs";
import { PLAZA, NEON, RAMP, VALUES } from "./manifest";

/**
 * The district's streets, in world units.
 *
 * The descent's ground track runs down an avenue from the near blocks into the
 * plaza, so this is the road under the camera rather than a road at the origin:
 * asphalt with seams, a kerb with a lit top, lane dashes, the wet streaks the
 * canyon's boards throw across it, and traffic going down it.
 *
 * Its second job is the plan. At two kilometres a district is read as a net of
 * light between dark blocks, and today the gaps between blocks are black — so
 * the street boundaries are drawn as broken sodium runs, a line per kerb, with
 * gaps where a crossing takes them. Two batches and one instanced pass; the
 * whole street plane is four draw calls.
 */

/** The avenue's half width, and its run: out of the plaza to the near blocks. */
const HALF = 7.4;
const FAR = PLAZA.z + 46;
const NEAR = 44;
const ROAD_LEN = NEAR - FAR;
const MID = (NEAR + FAR) / 2;

/** The plan's own pitch: rows at 56, blocks 34-46 deep, so the gaps sit here. */
const ROW = 56;
const COLS = 11;
const ROWS = 30;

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

function dashes(): Dash[] {
  const out: Dash[] = [];
  // One reflection per board, from the same list the signs read.
  for (const b of BOARDS) {
    if (b.x > 12 || b.z < -300) continue;
    reflect(out, b.x, b.z, b.y, b.ink, b.w / 2.4);
  }
  return out;
}

/** A plate lying on the road, one step off the surface. */
const flat = (x: number, z: number, w: number, d: number, y: number, color: string): Box => ({
  x,
  y,
  z,
  w,
  h: 0.03,
  d,
  color
});

/**
 * The road itself: the avenue, the cross streets it meets, the kerbs between
 * them. One value for every surface, because asphalt is asphalt and the street
 * reads by its seams and its lit kerb, not by its tone.
 */
function paving(): Box[] {
  const out: Box[] = [];
  const sunken = RAMP.K0.base;
  out.push(flat(0, MID, HALF * 2 + 0.6, ROAD_LEN, 0.014, sunken));
  // Transverse seams: the surface is laid in panels and the joints run across.
  for (let z = NEAR; z > FAR; z -= 8) out.push(flat(0, z, HALF * 2 + 0.4, 0.11, 0.02, RAMP.K0.light));
  // The cross streets: one bed per row gap, out to the district's own width.
  for (let cz = 0; cz < ROWS; cz += 1) {
    const z = 58 - cz * ROW;
    if (z > NEAR + 20 || z < FAR - 200) continue;
    out.push(flat(0, z, 660, 11, 0.013, sunken));
  }
  // Kerbs, with a lit top: the one continuous line the eye follows down the
  // avenue at 47 m, and the street's own frame.
  for (const side of [-1, 1]) {
    out.push({ x: side * (HALF + 0.26), y: 0.09, z: MID, w: 0.52, h: 0.18, d: ROAD_LEN, color: RAMP.L4.base });
    // One lit line per kerb, not two: at 47 m a pair of sodium rails down the
    // whole frame is a tramway, and the street already has the lane dashes.
    out.push(flat(side * (HALF + 0.3), MID, 0.3, ROAD_LEN, 0.19, NEON.sodium));
    out.push(flat(side * (HALF - 0.5), MID, 0.62, ROAD_LEN, 0.022, RAMP.K0.shade));
  }
  // Cables across the canyon, high enough to hang against the sky at 2 m and
  // thin enough that they are a line at 405 m.
  for (const [y, z, t] of [
    [4.2, -18, 0.11],
    [6.4, -56, 0.1],
    [3.1, -92, 0.1],
    [7.6, -132, 0.11],
    [5.2, -176, 0.1],
    [9.0, -228, 0.1]
  ]) {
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
  // Lane dashes: sparse, one in nine, so the road is marked and not striped.
  for (let i = 0, z = NEAR; z > FAR; z -= 4.4, i += 1) {
    if (i % 9 !== 4) continue;
    out.push(flat(0, z, 0.22, 1.4, 0.024, NEON.paper));
  }
  return out;
}

/**
 * The plan's street grid: a kerb line along every gap between blocks.
 *
 * A district read from orbit is a net of sodium with dark blocks in it. Each run
 * is broken into segments with real gaps at the crossings, and a fifth of them
 * are left out, so the net reads as streets that were built and not as a lattice
 * drawn over the city.
 */
function grid(): Box[] {
  const out: Box[] = [];
  const ink = NEON.sodium;
  const dim = new Color(ink).lerp(new Color(RAMP.L3.base), 0.45).getStyle();
  const run = (alongX: boolean, at: number, from: number, to: number, span: number, salt: number) => {
    let i = 0;
    for (let t = from; t < to; t += span + 5, i += 1) {
      const hash = Math.abs(Math.sin((at + i * 7.3 + salt) * 12.9898)) % 1;
      if (hash < 0.18) continue;
      const len = Math.min(span, to - t);
      if (len < 4) break;
      const c = hash > 0.62 ? ink : dim;
      if (alongX) out.push(flat(at, t + len / 2, 0.55, len, 0.052, c));
      else out.push(flat(t + len / 2, at, len, 0.55, 0.052, c));
    }
  };
  const kerb = new Color(ink).lerp(new Color(RAMP.K0.base), 0.5).getStyle();
  for (let cz = 0; cz < ROWS; cz += 1) {
    const z = 58 - cz * ROW;
    if (z > NEAR + 10) continue;
    // The gutter runs the whole gap: it is the street's own edge, so it does
    // not break. The bright runs sit on it, one per kerb, with gaps at the
    // crossings.
    out.push(flat(0, z, 680, 1.0, 0.046, kerb));
    run(false, z + 1.3, -340, 340, 26, cz * 3.1);
    run(false, z - 1.3, -340, 340, 26, cz * 5.7 + 2);
  }
  for (let cx = 0; cx < COLS; cx += 1) {
    const x = (cx - 4) * ROW;
    if (Math.abs(x) < HALF + 2) continue;
    const z0 = 58 - (ROWS - 1) * ROW;
    out.push(flat(x, (NEAR + z0) / 2, 1.0, NEAR - z0, 0.046, kerb));
    run(true, x - 1.3, z0, NEAR, 26, cx * 4.3);
    run(true, x + 1.3, z0, NEAR, 26, cx * 6.9 + 5);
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
        // The run is the avenue's, so a car is never seen to appear out of the
        // road's end inside the frame.
        const run = ROAD_LEN * 0.62;
        const phase = ((k / 3) * run + t * lane.speed * lane.dir) % run;
        const along = (phase < 0 ? phase + run : phase) + NEAR - run;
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
  const list = useMemo(dashes, []);
  const road = useMemo(paving, []);
  const net = useMemo(grid, []);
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
      {false && <Batched items={road} />}
      <Batched items={net} fog={false} />
      <instancedMesh
        ref={place}
        args={[geometry, new MeshBasicMaterial({ toneMapped: false }), Math.max(1, list.length)]}
        frustumCulled={false}
      />
      <StreetTraffic />
    </group>
  );
}
