/**
 * The skinning gate: a two-bone tapered chain, eight rings, one metre tall, in
 * a mass material. Bone 0 sits at the base and bone 1 at 60% up, so a rotation
 * of bone 1 has to bend the top four rings and nothing else.
 *
 * It exists to answer one question before any character is committed: does the
 * ink pass draw a skinned silhouette, or the bind pose? The prepass renders
 * masses through `MeshNormalMaterial`, which three skins from the object; the
 * mass shader has its own vertex program, which it does not. If the two
 * disagree the gate fails and the frame shows a bent outline around a straight
 * body.
 */

import {
  Bone,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute
} from "three";
import { mass } from "../kit";

const RINGS = 8;
const SEGMENTS = 8;
const HEIGHT = 1;

/** Ring centres, and the radius at each, from a fat base to a thin tip. */
const radiusAt = (t: number) => 0.1 - 0.08 * t;

/**
 * A tapered tube whose skinning is decided per ring: the four lower rings ride
 * bone 0 rigidly, the four upper rings bone 1, with a two-ring blend at 60% so
 * the joint turns as a fold rather than a step.
 */
export function chainGeometry(): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];

  const weightAt = (t: number) => Math.min(1, Math.max(0, (t - 0.5) / 0.12));

  for (let r = 0; r < RINGS; r += 1) {
    const t = r / (RINGS - 1);
    const y = t * HEIGHT;
    const radius = radiusAt(t);
    const w1 = weightAt(t);
    for (let s = 0; s < SEGMENTS; s += 1) {
      const a = (s / SEGMENTS) * Math.PI * 2;
      const nx = Math.cos(a);
      const nz = Math.sin(a);
      positions.push(nx * radius, y, nz * radius);
      normals.push(nx, 0, nz);
      skinIndex.push(0, 1, 0, 0);
      skinWeight.push(1 - w1, w1, 0, 0);
    }
  }
  for (let r = 0; r < RINGS - 1; r += 1) {
    for (let s = 0; s < SEGMENTS; s += 1) {
      const a = r * SEGMENTS + s;
      const b = r * SEGMENTS + ((s + 1) % SEGMENTS);
      const c = (r + 1) * SEGMENTS + s;
      const d = (r + 1) * SEGMENTS + ((s + 1) % SEGMENTS);
      indices.push(a, c, b, b, c, d);
    }
  }
  // A cap at each end, so the silhouette is closed and the ink finds its edge.
  const cap = (t: number, base: number) => {
    const radius = radiusAt(t);
    const w1 = weightAt(t);
    const centre = positions.length / 3;
    positions.push(0, t * HEIGHT, 0);
    normals.push(0, t === 0 ? -1 : 1, 0);
    skinIndex.push(0, 1, 0, 0);
    skinWeight.push(1 - w1, w1, 0, 0);
    for (let s = 0; s < SEGMENTS; s += 1) {
      const a = (s / SEGMENTS) * Math.PI * 2;
      positions.push(Math.cos(a) * radius, t * HEIGHT, Math.sin(a) * radius);
      normals.push(0, t === 0 ? -1 : 1, 0);
      skinIndex.push(0, 1, 0, 0);
      skinWeight.push(1 - w1, w1, 0, 0);
    }
    for (let s = 0; s < SEGMENTS; s += 1) {
      const i0 = centre + 1 + s;
      const i1 = centre + 1 + ((s + 1) % SEGMENTS);
      if (t === 0) indices.push(centre, i1, i0);
      else indices.push(centre, i0, i1);
    }
    void base;
  };
  cap(0, 0);
  cap(1, 0);

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(indices);
  void CylinderGeometry;
  return geometry;
}

/** The chain, its two bones, and the bend angle the capture asks for. */
export function buildChain(bendDegrees: number) {
  const bone0 = new Bone();
  bone0.name = "chain-0";
  const bone1 = new Bone();
  bone1.name = "chain-1";
  bone1.position.set(0, 0.6, 0);
  bone0.add(bone1);

  // A child at the tip, so bone 1's rotation has a visible end to carry.
  const mesh = new SkinnedMesh(chainGeometry(), mass("L4"));
  mesh.name = "gate-chain";
  mesh.add(bone0);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton([bone0, bone1]));

  bone1.rotation.x = (bendDegrees * Math.PI) / 180;
  bone1.updateMatrixWorld(true);
  const boneTip = new Bone();
  boneTip.position.set(0, 0.4, 0);
  bone1.add(boneTip);
  return { mesh, bone0, bone1 };
}
