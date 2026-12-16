import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  BoxGeometry
} from "three";
import { NEON, RAMP, mixHex } from "./manifest";
import { world } from "./state";
import { hazeFade } from "./hazeFade";


/**
 * The city past the city, from orbit only.
 *
 * The plan is 1.6 km deep. From 626 units up, a camera pitched below 25 deg
 * sees the frame's top third as ground the plan does not reach, which is why the
 * establishing shot was a dark plate with the city as a rug on it. This is the
 * rest of it: a *sprawl*, not a scatter.
 *
 * A night city read from above is its street grid — thin sodium lines running
 * to the horizon — with dark blocks between them. So the far field is three
 * things and three draw calls: the grid (one merged geometry of dim sodium
 * lines), a dense field of low blocks whose roofs are dark by the register, and
 * a band of tall silhouettes at 4-9 km that closes the horizon under the smog.
 * The haze does the rest: an individual block at 3 km is gone, and what is left
 * is the lattice of streets glowing through it.
 */

const PITCH = 20;
const COLUMNS = 300;
const ROWS = 180;
const NEAR = 1500;
const FADE = 900;

const FAR_PITCH = 120;
const FAR_COLUMNS = 120;
const FAR_ROWS = 56;
const FAR_NEAR = 5000;

const seed = (n: number) => {
  let s = n % 2147483647 || 7;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

/**
 * Where the city ends to the east. The blocks stop here and the far field with
 * them, so the plan has a coast and the frame has an edge; what lies beyond is
 * the haze and nothing is drawn on it.
 */
const COAST = 262;

const TOTAL = COLUMNS * ROWS + FAR_COLUMNS * FAR_ROWS;

/**
 * The field, filled a slice at a time.
 *
 * Twenty-six thousand instance matrices is 400 KB of arithmetic: done in one
 * pass it is a long task on a throttled main thread, in four-millisecond slices
 * it is nothing at all. The cursor stays in the closure so a frame can pick up
 * exactly where the last one stopped.
 */
function fillSlices(mesh: InstancedMesh, colours: Float32Array, done: () => void) {
  const rnd = seed(4421);
  const matrices = mesh.instanceMatrix.array as Float32Array;
  // A roof at night is the darkest large thing there is, lifted only by the haze
  // over it. The lit ones are lamps too small to resolve, so they stay rare.
  const roof = new Color(RAMP.L3.base).lerp(new Color(RAMP.L4.base), 0.45);
  const roof2 = new Color(RAMP.L4.light).lerp(new Color(RAMP.L3.base), 0.45);
  const lit = new Color(mixHex(NEON.sodium, RAMP.L3.base, 0.35));
  const lit2 = new Color(mixHex(NEON.cyan, RAMP.L3.base, 0.55));

  let n = 0;
  const put = (x: number, z: number, w: number, d: number, h: number, col: Color, rot: number) => {
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const o = n * 16;
    matrices[o] = cr * w;
    matrices[o + 1] = 0;
    matrices[o + 2] = -sr * w;
    matrices[o + 3] = 0;
    matrices[o + 4] = 0;
    matrices[o + 5] = h;
    matrices[o + 6] = 0;
    matrices[o + 7] = 0;
    matrices[o + 8] = sr * d;
    matrices[o + 9] = 0;
    matrices[o + 10] = cr * d;
    matrices[o + 11] = 0;
    matrices[o + 12] = x;
    matrices[o + 13] = h / 2;
    matrices[o + 14] = z;
    matrices[o + 15] = 1;
    colours[n * 3] = col.r;
    colours[n * 3 + 1] = col.g;
    colours[n * 3 + 2] = col.b;
    n += 1;
  };

  const row = (r: number) => {
    for (let c = 0; c < COLUMNS; c += 1) {
      const t = r / ROWS;
      const z = -(NEAR + r * PITCH);
      // The near edge is a fade, not a start: from 1.5 km to 2.4 km the field
      // thins into the plan's own rows, so no boundary shows where one scale of
      // city stops and the other begins.
      const fade = Math.min(1, Math.max(0, (-z - NEAR) / FADE));
      // Districts: a low-frequency mask empties whole quarters, so the field
      // reads as blocks and avenues rather than as an even scatter.
      const district = Math.sin(c * 0.09 + 1.7) * Math.sin(r * 0.13 - 0.4);
      if (rnd() < 0.05 + Math.max(0, district) * 0.28 + (1 - fade) * 0.8) continue;
      const x = (c - (COLUMNS - 1) / 2) * PITCH * (1 + t * 0.25) + (rnd() - 0.5) * 5;
      // The coast: the field stops at the bay rather than running out onto it.
      if (x > COAST - 30) continue;
      // The skyline band: a ridge of taller blocks at 2.4-3.6 km, so the horizon
      // has a silhouette instead of a taper.
      const ridge = Math.exp(-Math.pow((r - ROWS * 0.45) / (ROWS * 0.18), 2));
      const h = (4 + rnd() * 12) * (0.7 + t * 0.6) * (1 + ridge * (0.8 + rnd() * 1.6));
      const w = 4 + rnd() * 5 + t * 3;
      const d = 4 + rnd() * 5 + t * 3;
      const pick = rnd();
      const col = pick < 0.5 ? roof2 : pick < 0.86 ? roof : pick < 0.96 ? lit2 : lit;
      put(x, z, w, d, h, col, rnd() * 0.3);
    }
    return r;
  };

  // The far field: silhouettes on a coarser pitch, no lights of their own — at
  // that range a lamp is a pixel of haze, and the dome supplies it.
  const farRow = (r: number) => {
    for (let c = 0; c < FAR_COLUMNS; c += 1) {
      const t = r / FAR_ROWS;
      const z = -(FAR_NEAR + r * FAR_PITCH);
      const district = Math.sin(c * 0.05 - 0.8) * Math.sin(r * 0.1 + 1.1);
      if (rnd() < 0.25 - Math.max(0, district) * 0.2) continue;
      const x = (c - (FAR_COLUMNS - 1) / 2) * FAR_PITCH * (1 + t * 0.45) + (rnd() - 0.5) * 40;
      const h = 50 + rnd() * 190 * (0.5 + t * 0.7);
      put(x, z, 50 + rnd() * 70, 50 + rnd() * 70, h, rnd() < 0.65 ? roof : roof2, rnd() * 0.4);
    }
  };

  let r = 0;
  let phase = 0;
  const step = () => {
    const t0 = performance.now();
    while (performance.now() - t0 < 4) {
      if (phase === 0) {
        if (r < ROWS) {
          row(r);
          r += 1;
          continue;
        }
        phase = 1;
        r = 0;
      }
      if (r < FAR_ROWS) {
        farRow(r);
        r += 1;
        continue;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor = new InstancedBufferAttribute(colours.subarray(0, n * 3), 3);
      done();
      return;
    }
    requestAnimationFrame(step);
  };
  step();
}

/**
 * The streets, as light: a lattice of dim sodium lines on the sprawl's own
 * pitch, one merged geometry. This is what reads as *city* from 626 units up —
 * blocks alone read as rubble, and it is the avenues that make the grid legible.
 */
function buildGrid(): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new Color(mixHex(NEON.sodium, RAMP.L3.base, 0.38));
  const y = 0.4;
  const half = (COLUMNS * PITCH) / 2;
  const depth = NEAR + ROWS * PITCH;
  const w = 9;
  const quad = (ax: number, az: number, bx: number, bz: number, tint: Color) => {
    pos.push(ax, y, az, bx, y, az, bx, y, bz, ax, y, az, bx, y, bz, ax, y, bz);
    for (let i = 0; i < 6; i += 1) col.push(tint.r, tint.g, tint.b);
  };
  // cross streets
  for (let r = 0; r <= ROWS; r += 1) {
    const z = -(NEAR + r * PITCH);
    if (z < -(depth + PITCH)) break;
    const fade = Math.min(1, Math.max(0, (-z - NEAR) / 2400));
    const tint = c.clone().lerp(new Color(RAMP.L3.base), 0.35 + 0.55 * fade);
    const east = Math.min(half * (1 + (r / ROWS) * 0.35), COAST - 6);
    quad(-half * (1 + (r / ROWS) * 0.35), z - w / 2, east, z + w / 2, tint);
  }
  // avenues
  for (let cidx = 0; cidx < COLUMNS; cidx += 4) {
    const x = (cidx - (COLUMNS - 1) / 2) * PITCH;
    if (x > COAST - 12) continue;
    const tint = c.clone().lerp(new Color(RAMP.L3.base), 0.55);
    quad(x - w / 2, -NEAR, x + w / 2, -depth, tint);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  g.computeBoundingSphere();
  return g;
}

export function FarCity() {
  const ref = useRef<InstancedMesh | null>(null);
  const grid = useRef<Mesh | null>(null);
  const [ready, setReady] = useState(false);
  const built = useMemo(() => {
    const mesh = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      hazeFade(new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: true }), 0.88, 320, 1500),
      TOTAL
    );
    mesh.frustumCulled = false;
    mesh.count = 0;
    return mesh;
  }, []);
  const colours = useMemo(() => new Float32Array(TOTAL * 3), []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => fillSlices(built, colours, () => setReady(true)));
    return () => cancelAnimationFrame(raf);
  }, [built, colours]);

  const lattice = useMemo(buildGrid, []);
  const gridMat = useMemo(
    () => hazeFade(new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true }), 0.88, 320, 1500),
    []
  );

  useFrame(() => {
    const on = ready && (world.alt || 0) > 820;
    if (ref.current) ref.current.visible = on;
    if (grid.current) grid.current.visible = on;
  });

  return (
    <>
      <primitive ref={ref} object={built} />
      <mesh ref={grid} geometry={lattice} material={gridMat} frustumCulled={false} />
    </>
  );
}
