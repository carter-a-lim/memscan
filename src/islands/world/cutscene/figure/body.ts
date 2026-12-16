/**
 * The figure's body, built as lofted rings and boxes in bind space and skinned
 * to the rig's bones. Every part is a mass: it takes the ink line and the
 * halftone screen like the city does, and nothing here is a texture.
 *
 * A limb is a stack of eight-sided rings; the joint weights are a function of
 * height in the bind pose, so the elbow and knee fold through a two-bone blend
 * instead of tearing. The head is a shape with a hair mass over it and no face.
 */

import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { boneIndex, type Joint } from "./rig";

interface Ring {
  y: number;
  /** Half-width along x, and half-depth along z. */
  w: number;
  d: number;
  cx?: number;
  cz?: number;
}

export type Weights = (p: Vector3) => Array<[Joint, number]>;

/** A closed tube through rings; flat facets, because the ink bands them. */
function loft(rings: Ring[], sides = 8, caps = true): BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const ring of rings) {
    const cx = ring.cx ?? 0;
    const cz = ring.cz ?? 0;
    for (let s = 0; s < sides; s += 1) {
      const a = ((s + 0.5) / sides) * Math.PI * 2;
      positions.push(cx + Math.cos(a) * ring.w, ring.y, cz + Math.sin(a) * ring.d);
    }
  }
  for (let r = 0; r < rings.length - 1; r += 1) {
    for (let s = 0; s < sides; s += 1) {
      const a = r * sides + s;
      const b = r * sides + ((s + 1) % sides);
      const c = (r + 1) * sides + s;
      const d = (r + 1) * sides + ((s + 1) % sides);
      indices.push(a, c, b, b, c, d);
    }
  }
  if (caps) {
    const first = rings[0];
    const last = rings[rings.length - 1];
    const bottom = positions.length / 3;
    positions.push(first.cx ?? 0, first.y, first.cz ?? 0);
    const top = positions.length / 3;
    positions.push(last.cx ?? 0, last.y, last.cz ?? 0);
    for (let s = 0; s < sides; s += 1) {
      indices.push(bottom, ((s + 1) % sides), s);
      const base = (rings.length - 1) * sides;
      indices.push(top, base + s, base + ((s + 1) % sides));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * A blend of two joints by height, so a sleeve can fold at the elbow without a
 * seam and the torso can turn from the hips to the chest.
 */
function blendY(stops: Array<[number, Joint]>): Weights {
  return (p) => {
    if (p.y >= stops[0][0]) return [[stops[0][1], 1]];
    for (let i = 1; i < stops.length; i += 1) {
      if (p.y >= stops[i][0]) {
        const [y0, j0] = stops[i - 1];
        const [y1, j1] = stops[i];
        const t = (p.y - y1) / (y0 - y1 || 1);
        return [
          [j0, t],
          [j1, 1 - t]
        ];
      }
    }
    return [[stops[stops.length - 1][1], 1]];
  };
}

const rigid = (joint: Joint): Weights => () => [[joint, 1]];

/** Pieces authored in bind space, weighted, then welded into one geometry. */
function build(): BufferGeometry[] {
  const out: BufferGeometry[] = [];

  const add = (geometry: BufferGeometry, weights: Weights) => {
    const flat = geometry.toNonIndexed();
    geometry.dispose();
    flat.computeVertexNormals();
    const position = flat.getAttribute("position");
    const skinIndex: number[] = [];
    const skinWeight: number[] = [];
    const p = new Vector3();
    for (let i = 0; i < position.count; i += 1) {
      p.fromBufferAttribute(position, i);
      const list = weights(p).filter(([, w]) => w > 0.0001).slice(0, 4);
      const total = list.reduce((sum, [, w]) => sum + w, 0) || 1;
      const idx = [0, 0, 0, 0];
      const wt = [0, 0, 0, 0];
      list.forEach(([joint, w], k) => {
        idx[k] = boneIndex(joint);
        wt[k] = w / total;
      });
      skinIndex.push(...idx);
      skinWeight.push(...wt);
    }
    flat.setAttribute("skinIndex", new Uint16BufferAttribute(skinIndex, 4));
    flat.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
    flat.deleteAttribute("uv");
    out.push(flat);
  };

  /* --- the jacket: hips to collar, with a flared hem -------------------- */
  add(
    loft(
      [
        { y: 0.7, w: 0.16, d: 0.115, cz: -0.01 },
        { y: 0.76, w: 0.172, d: 0.12, cz: -0.008 },
        { y: 0.86, w: 0.155, d: 0.105 },
        { y: 0.98, w: 0.142, d: 0.098 },
        { y: 1.1, w: 0.15, d: 0.102 },
        { y: 1.22, w: 0.172, d: 0.107 },
        { y: 1.33, w: 0.19, d: 0.105 },
        { y: 1.41, w: 0.185, d: 0.098, cz: 0.004 },
        { y: 1.44, w: 0.13, d: 0.082, cz: 0.004 }
      ],
      8
    ),
    blendY([
      [1.2, "chest"],
      [1.02, "spine"],
      [0.9, "hips"]
    ])
  );

  /* --- the back flap he came off the roof in ---------------------------- */
  add(
    loft(
      [
        { y: 0.72, w: 0.15, d: 0.02, cz: -0.1 },
        { y: 0.9, w: 0.15, d: 0.02, cz: -0.098 },
        { y: 1.1, w: 0.14, d: 0.018, cz: -0.09 }
      ],
      6
    ),
    blendY([
      [1.06, "spine"],
      [0.96, "coatTail"],
      [0.8, "coatTail"]
    ])
  );

  /* --- collar ----------------------------------------------------------- */
  add(
    loft(
      [
        { y: 1.43, w: 0.105, d: 0.075 },
        { y: 1.52, w: 0.115, d: 0.082, cz: 0.004 }
      ],
      8,
      false
    ),
    blendY([
      [1.46, "neck"],
      [1.42, "chest"]
    ])
  );

  /* --- neck and head ---------------------------------------------------- */
  add(
    loft(
      [
        { y: 1.4, w: 0.05, d: 0.05 },
        { y: 1.52, w: 0.044, d: 0.045 }
      ],
      6
    ),
    blendY([
      [1.48, "head"],
      [1.42, "neck"],
      [1.39, "chest"]
    ])
  );

  add(
    loft(
      [
        { y: 1.49, w: 0.045, d: 0.05, cz: 0.008 },
        { y: 1.53, w: 0.072, d: 0.083, cz: 0.006 },
        { y: 1.58, w: 0.088, d: 0.1, cz: 0.004 },
        { y: 1.65, w: 0.09, d: 0.101, cz: 0.002 },
        { y: 1.71, w: 0.078, d: 0.088 },
        { y: 1.75, w: 0.04, d: 0.045 }
      ],
      8
    ),
    rigid("head")
  );

  /* --- hair: a cap, a fringe of spikes, and a back mass that trails ----- */
  add(
    loft(
      [
        { y: 1.6, w: 0.095, d: 0.107, cz: -0.006 },
        { y: 1.67, w: 0.099, d: 0.11, cz: -0.012 },
        { y: 1.74, w: 0.078, d: 0.085, cz: -0.02 },
        { y: 1.79, w: 0.03, d: 0.035, cz: -0.02 }
      ],
      8
    ),
    rigid("head")
  );

  // Spikes: four-sided points laid back over the skull, the silhouette's edge.
  const spike = (x: number, y: number, z: number, height: number, tilt: number, yaw: number) => {
    const geometry = loft(
      [
        { y: 0, w: 0.026, d: 0.03 },
        { y: height * 0.55, w: 0.017, d: 0.02 },
        { y: height, w: 0.002, d: 0.002 }
      ],
      4
    );
    geometry.rotateX(tilt);
    geometry.rotateY(yaw);
    geometry.translate(x, y, z);
    return geometry;
  };
  add(spike(0.0, 1.74, -0.03, 0.09, -0.5, 0.3), rigid("head"));
  add(spike(-0.055, 1.72, -0.02, 0.085, -0.55, -0.4), rigid("head"));
  add(spike(0.06, 1.71, -0.01, 0.08, -0.5, 0.8), rigid("head"));
  add(spike(-0.02, 1.7, 0.06, 0.075, 0.5, 0.1), rigid("head"));
  add(spike(0.045, 1.69, 0.055, 0.07, 0.6, -0.3), rigid("head"));
  add(spike(-0.07, 1.68, 0.05, 0.065, 0.7, 0.2), rigid("head"));

  // The back mass, on its own two bones so it can stand away from the skull.
  add(
    loft(
      [
        { y: 1.7, w: 0.075, d: 0.05, cz: -0.05 },
        { y: 1.62, w: 0.082, d: 0.055, cz: -0.08 },
        { y: 1.54, w: 0.07, d: 0.045, cz: -0.11 },
        { y: 1.48, w: 0.05, d: 0.03, cz: -0.13 }
      ],
      6
    ),
    blendY([
      [1.68, "head"],
      [1.62, "hairA"],
      [1.52, "hairB"]
    ])
  );

  /* --- arms ------------------------------------------------------------- */
  const arm = (side: "L" | "R") => {
    const s = side === "L" ? 1 : -1;
    const up: Joint = side === "L" ? "armLU" : "armRU";
    const fore: Joint = side === "L" ? "armLF" : "armRF";
    const hand: Joint = side === "L" ? "handL" : "handR";
    add(
      loft(
        [
          { y: 1.46, w: 0.052, d: 0.055, cx: s * 0.175 },
          { y: 1.38, w: 0.056, d: 0.058, cx: s * 0.19 },
          { y: 1.24, w: 0.048, d: 0.05, cx: s * 0.196 },
          { y: 1.12, w: 0.042, d: 0.044, cx: s * 0.2 }
        ],
        6
      ),
      blendY([
        [1.42, up],
        [1.31, up],
        [1.22, fore]
      ])
    );
    add(
      loft(
        [
          { y: 1.13, w: 0.041, d: 0.043, cx: s * 0.201 },
          { y: 1.0, w: 0.036, d: 0.038, cx: s * 0.205 },
          { y: 0.9, w: 0.031, d: 0.033, cx: s * 0.208 }
        ],
        6
      ),
      blendY([
        [1.1, fore],
        [0.98, fore],
        [0.92, hand]
      ])
    );
    add(
      loft(
        [
          { y: 0.9, w: 0.031, d: 0.036, cx: s * 0.208 },
          { y: 0.82, w: 0.028, d: 0.042, cx: s * 0.209 },
          { y: 0.79, w: 0.02, d: 0.036, cx: s * 0.209 }
        ],
        6
      ),
      rigid(hand)
    );
  };
  arm("L");
  arm("R");

  /* --- legs and boots --------------------------------------------------- */
  const leg = (side: "L" | "R") => {
    const s = side === "L" ? 1 : -1;
    const thigh: Joint = side === "L" ? "legLU" : "legRU";
    const shin: Joint = side === "L" ? "legLF" : "legRF";
    const foot: Joint = side === "L" ? "footL" : "footR";
    add(
      loft(
        [
          { y: 0.94, w: 0.076, d: 0.085, cx: s * 0.088 },
          { y: 0.78, w: 0.072, d: 0.079, cx: s * 0.09 },
          { y: 0.6, w: 0.058, d: 0.062, cx: s * 0.093 },
          { y: 0.5, w: 0.052, d: 0.056, cx: s * 0.094 }
        ],
        6
      ),
      blendY([
        [0.88, thigh],
        [0.72, thigh],
        [0.56, shin]
      ])
    );
    add(
      loft(
        [
          { y: 0.51, w: 0.05, d: 0.054, cx: s * 0.094 },
          { y: 0.34, w: 0.043, d: 0.046, cx: s * 0.096 },
          { y: 0.16, w: 0.037, d: 0.04, cx: s * 0.098 }
        ],
        6
      ),
      blendY([
        [0.44, shin],
        [0.3, shin],
        [0.24, foot]
      ])
    );
    // Boot: shaft, sole, toe, heel — five flat planes and a wedge.
    add(
      loft(
        [
          { y: 0.2, w: 0.042, d: 0.048, cx: s * 0.098 },
          { y: 0.06, w: 0.045, d: 0.055, cx: s * 0.098, cz: 0.01 }
        ],
        6
      ),
      blendY([
        [0.18, foot],
        [0.12, foot]
      ])
    );
    add(
      loft(
        [
          { y: 0.06, w: 0.042, d: 0.12, cx: s * 0.098, cz: 0.055 },
          { y: 0.0, w: 0.04, d: 0.125, cx: s * 0.098, cz: 0.06 }
        ],
        6
      ),
      rigid(foot)
    );
  };
  leg("L");
  leg("R");

  return out;
}

/** One geometry, one SkinnedMesh, one draw call for the whole figure. */
export function bodyGeometry(): BufferGeometry {
  const parts = build();
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error("[figure] body parts failed to merge");
  merged.computeBoundingSphere();
  return merged;
}
