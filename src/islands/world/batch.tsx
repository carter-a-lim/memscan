import { useMemo } from "react";
import { BufferAttribute, BufferGeometry, Color, MeshBasicMaterial } from "three";

/**
 * Static set-pieces, batched.
 *
 * A sign's two arms, a landing's nine window frames, eighteen cables across the
 * canyon: every one of those was a mesh, and a mesh is a draw call. Nothing here
 * moves independently of its neighbours, so it all goes into one geometry with
 * its colour in the vertex stream, and the whole armature is one call.
 *
 * The register does not change: a batch is flat values on hard edges, the same
 * as the meshes it replaces, and every colour still comes from the ladder.
 */

export interface Box {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** Yaw, radians. */
  ry?: number;
  /** Pitch, radians. */
  rx?: number;
  /** A ladder hex; the vertex colour is its working-space triple. */
  color: string;
  /** 0..1, for a batch rendered transparent. Defaults to opaque. */
  alpha?: number;
}

/** A plate: a box thin enough to read as a plane, with no z-fighting to manage. */
export const plate = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  color: string,
  ry = 0
): Box => ({ x, y, z, w, h, d: 0.02, ry, color });

const _c = new Color();

export function batchBoxes(items: Box[]): BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];

  for (const p of items) {
    const ry = p.ry ?? 0;
    const rx = p.rx ?? 0;
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const rot = (vx: number, vy: number, vz: number): number[] => {
      const x1 = vx * cx - vy * sx;
      const y1 = vx * sx + vy * cx;
      return [p.x + x1 * cy - vz * sy, p.y + y1, p.z + x1 * sy + vz * cy];
    };
    const rotn = (vx: number, vy: number, vz: number): number[] => {
      const x1 = vx * cx - vy * sx;
      const y1 = vx * sx + vy * cx;
      return [x1 * cy - vz * sy, y1, x1 * sy + vz * cy];
    };

    const hw = p.w / 2;
    const hh = p.h / 2;
    const hd = p.d / 2;
    _c.set(p.color);

    const faces: Array<[number[][], number[]]> = [
      [[[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]], [1, 0, 0]],
      [[[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]], [-1, 0, 0]],
      [[[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]], [0, 1, 0]],
      [[[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]], [0, -1, 0]],
      [[[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]], [0, 0, 1]],
      [[[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]], [0, 0, -1]]
    ];

    for (const [quad, n] of faces) {
      const v = quad.map((q) => rot(q[0], q[1], q[2]));
      pos.push(...v[0], ...v[1], ...v[2], ...v[0], ...v[2], ...v[3]);
      const nn = rotn(n[0], n[1], n[2]);
      const a = p.alpha ?? 1;
      for (let i = 0; i < 6; i += 1) {
        nrm.push(...nn);
        col.push(_c.r, _c.g, _c.b, a);
      }
    }
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(col), 4));
  g.computeBoundingSphere();
  return g;
}

/**
 * One mesh for a list of boxes. `fog` off is for a light that has to be read
 * through the haze rather than dissolved in it.
 */
export function Batched({
  items,
  fog = true,
  transparent = false
}: {
  items: Box[];
  fog?: boolean;
  /** A batch of steam: per-vertex alpha, no depth write, no sorting pretence. */
  transparent?: boolean;
}) {
  const geometry = useMemo(() => batchBoxes(items), [items]);
  const material = useMemo(
    () =>
      new MeshBasicMaterial({
        vertexColors: true,
        toneMapped: false,
        fog,
        transparent,
        depthWrite: !transparent
      }),
    [fog, transparent]
  );
  return <mesh geometry={geometry} material={material} frustumCulled={false} />;
}
