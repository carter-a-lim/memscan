/**
 * The plan's shapes: one footprint polygon per block, and the extrusion that
 * turns it into the flat-shaded vertices the mass shader eats.
 *
 * The reference's blocks are rectilinear compounds — a podium with a shaft
 * standing beside it, sometimes a third in front — so the plan they are built on
 * is a rectangle. Two thirds of the footprints here are exactly that: a notch or
 * a cut corner is what a minority of a district add, never what most of it is.
 * At 2.4 px a unit an octagon whose chamfer runs most of an edge reads as a
 * ribbon standing on end, which is the one shape this view cannot afford.
 *
 * A rectangle can be baked by `mergePieces`; a polygon cannot, so this module
 * writes the two pieces that stand in for it: `footprint` (the plan shape, in the
 * block's own frame, inside its `w × d` box) and `extrude` (sides plus a top cap,
 * in world space, with the `aCap` attribute laid out exactly as `mergePieces`
 * writes it).
 *
 * ## Winding, once, so no face draws its ink inside out
 *
 * `pts` is wound so that the shoelace sum `Σ (x·z' − x'·z)` is positive in the
 * (x, z) plane — the sense in which `mergePieces` walks a box's +x face. On that
 * winding the outward horizontal normal of an edge `e = b − a`
 * is `(e.z, −e.x)`, and a side quad is emitted `a@y0, a@y1, b@y1, b@y0` so its
 * triangles face out. The top cap therefore has to be emitted *reversed*
 * against the triangulation to face +y.
 *
 * The top is ear-clipped rather than fanned: a fan from vertex 0 turns inside
 * out across the notch of an L or a U, and an inverted roof triangle reads as a
 * hole in the mass.
 *
 * ## The cap contract
 *
 * `mergePieces` writes `(isMassVolume, itsTopY, itsBuilding)` per vertex, and
 * the mass vertex shader turns that into `vTopGap = aCap.y − position.y`, which
 * the fragment shader draws as the lit parapet line within 2.2 px of the top
 * edge. `extrude` writes `(1, y0 + h, site)`, so the line lands on the top edge
 * of every prism. `aCap.y` is a gap against `position.y`, and a rotation about
 * y plus a translation in x/z leaves y alone, so the arrays can be composed in
 * the building's local frame *or* in world space and stay correct either way.
 *
 * ## Composing a building
 *
 * One building may be several prisms — a plinth, a shaft, a crown. Every call
 * returns non-indexed arrays in the same layout, so they concatenate element for
 * element, in one order:
 *
 *   const body  = extrude(footprint(i, block), 0, 24, block.x, block.z, block.ry, site);
 *   const crown = extrude(footprint(i, { ...block, w: block.w * 0.62, d: block.d * 0.62 }),
 *                         24, 40, block.x, block.z, block.ry, site);
 *   // one BufferGeometry from body+crown: position, normal and aCap each
 *   // concatenated in that same order. One draw call, and each prism carries
 *   // its own roof edge. The same index with a smaller box answers with the
 *   // same family, so a stepped tower keeps its plan as it rises.
 */

/** The families the plan draws its blocks from. */
export type ShapeFamily = "rect" | "L" | "T" | "U" | "stepped" | "chamfer";

export interface Footprint {
  /** Outline in the block's own frame, wound as described above. */
  pts: Array<[number, number]>;
  sides: number;
  /** Enclosed area, square site units. */
  area: number;
  /** Which family chose this outline, so a caller can treat a disc or a court. */
  family: ShapeFamily;
}

type Pt = [number, number];

/** The generator `plan.ts` uses, so the plan's shapes and its blocks share a stream. */
const seed = (n: number) => {
  let s = (n * 2654435761) % 2147483647 || 11;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

/** Doubled signed area: positive on the winding every face below assumes. */
const area2 = (pts: Pt[]): number => {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s;
};

/** Positive at a convex corner of this winding, negative at a notch. */
const turnAt = (prev: Pt, p: Pt, next: Pt): number =>
  (p[0] - prev[0]) * (next[1] - p[1]) - (p[1] - prev[1]) * (next[0] - p[0]);

const rect = (hw: number, hd: number): Pt[] => [
  [-hw, -hd],
  [hw, -hd],
  [hw, hd],
  [-hw, hd]
];

/**
 * Cut `count` of the most convex corners, each by `size` back along both of its
 * edges. The cut is clamped to `relax` of the shorter adjacent edge so two cuts
 * on one edge can never swallow each other, and reflex corners are never chosen.
 * `relax` is drawn per building: on a small block the clamp saturates, and a
 * fixed clamp would hand two neighbours the same corner.
 */
const chamferCorners = (pts: Pt[], count: number, size: number, relax: number): Pt[] => {
  const n = pts.length;
  const scored: Array<{ i: number; turn: number }> = [];
  for (let i = 0; i < n; i += 1) {
    const turn = turnAt(pts[(i + n - 1) % n], pts[i], pts[(i + 1) % n]);
    if (turn > 0) scored.push({ i, turn });
  }
  scored.sort((a, b) => b.turn - a.turn || a.i - b.i);
  const cut = new Set(scored.slice(0, Math.max(0, count)).map((s) => s.i));
  const out: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const p = pts[i];
    if (!cut.has(i)) {
      out.push([p[0], p[1]]);
      continue;
    }
    const a = pts[(i + n - 1) % n];
    const b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const s = Math.min(size, la * relax, lb * relax);
    out.push([p[0] + ((a[0] - p[0]) / la) * s, p[1] + ((a[1] - p[1]) / la) * s]);
    out.push([p[0] + ((b[0] - p[0]) / lb) * s, p[1] + ((b[1] - p[1]) / lb) * s]);
  }
  return out;
};

/** Mirror in x, which reverses the winding, so the order is reversed back. */
const mirrorX = (pts: Pt[]): Pt[] => pts.map((p) => [-p[0], p[1]] as Pt).reverse();

/** Mirror in z, same winding caveat as `mirrorX`. */
const mirrorZ = (pts: Pt[]): Pt[] => pts.map((p) => [p[0], -p[1]] as Pt).reverse();

/**
 * Drop points that repeat or sit on top of their neighbour. A zero-length edge
 * has no horizontal normal and no quad to extrude, and it stalls the cap's ear
 * clip into a fan that winds the wrong way.
 */
const dedupe = (pts: Pt[], eps: number): Pt[] => {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > eps) out.push(p);
  }
  const close = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
  while (out.length > 3 && close(out[0], out[out.length - 1]) <= eps) out.pop();
  return out;
};

/**
 * The guarantee the block box needs: whatever a family drew, no vertex of the
 * result lies outside `±hw, ±hd`, and the block's own yaw then cannot push it
 * into a road. Families are authored inside the box; this is the net under them.
 */
const fitToBox = (pts: Pt[], hw: number, hd: number): Pt[] => {
  let sx = 0;
  let sz = 0;
  for (const p of pts) {
    sx = Math.max(sx, Math.abs(p[0]) / hw);
    sz = Math.max(sz, Math.abs(p[1]) / hd);
  }
  const k = Math.max(1, sx, sz);
  return k <= 1 + 1e-9 ? pts : pts.map((p) => [p[0] / k, p[1] / k] as Pt);
};

/**
 * One footprint per block, in the block's own frame, inscribed in `w × d`.
 *
 * Two thirds are true rectangles. The reference's blocks are compounds — a
 * podium with a shaft beside it — and the podium's plan is a rectangle; left to
 * a field of notched octagons the district reads as ribbons standing on end,
 * which is exactly what it did. The rest are the rectilinear variations that
 * keep a rectangle grid from reading as a grid: L, T, U and stepped plates,
 * every edge square to the street. The last one in twenty-five cuts a single
 * corner, small: a chamfer belongs on a crown, not on a whole silhouette.
 *
 * Every draw comes off the one stream `footprint` seeds from the block's index,
 * so the same block gets the same plan on every run.
 */
const familyOf = (rnd: () => number, hw: number, hd: number): { pts: Pt[]; family: ShapeFamily } => {
  const w = hw * 2;
  const d = hd * 2;
  const small = Math.min(w, d);
  const pick = rnd();

  if (pick < 0.68) return { family: "rect", pts: rect(hw, hd) };

  if (pick < 0.79) {
    // L: one corner bitten out. Depth on both axes comes from the block, so the
    // legs of two neighbouring Ls never match.
    const nx = (0.34 + rnd() * 0.3) * hw;
    const nz = (0.34 + rnd() * 0.3) * hd;
    const at = Math.floor(rnd() * 4);
    const corner: Pt[] = [
      [-hw, -hd],
      [hw - nx, -hd],
      [hw - nx, -hd + nz],
      [hw, -hd + nz],
      [hw, hd],
      [-hw, hd]
    ];
    // The notch is built at (+, −) and mirrored into whichever corner the block
    // drew; a mirror reverses the winding, so each one is reversed back.
    const pts = at === 0 ? corner : at === 1 ? mirrorX(corner) : at === 2 ? mirrorZ(corner) : mirrorX(mirrorZ(corner));
    return { family: "L", pts };
  }

  if (pick < 0.88) {
    // A stepped slab: two or three setbacks along one side, square cut, which is
    // the plan a tower has when it steps back as it rises.
    const steps = rnd() < 0.62 ? 2 : 3;
    // One squash for every level, so the setback lines are strictly ordered and
    // a step never folds back onto the one above it.
    const squash = 0.82 + rnd() * 0.12;
    const levels: number[] = [];
    const insets: number[] = [];
    for (let i = 0; i < steps; i += 1) {
      levels.push(-hd + d * ((i + 1) / (steps + 0.4)) * squash);
      insets.push(hw * (0.18 + 0.24 * i + rnd() * 0.1));
    }
    const pts: Pt[] = [
      [-hw, -hd],
      [hw, -hd]
    ];
    for (let i = 0; i < steps; i += 1) {
      pts.push([hw - (i === 0 ? 0 : insets[i - 1]), levels[i]]);
      pts.push([hw - insets[i], levels[i]]);
    }
    pts.push([hw - insets[steps - 1], hd], [-hw, hd]);
    return { family: "stepped", pts: rnd() < 0.5 ? pts : mirrorX(pts) };
  }

  if (pick < 0.93) {
    // T: a bar across the block with a stem under it — two notches, one each
    // side of the stem.
    const nx = (0.52 + rnd() * 0.2) * hw;
    const nz = (0.3 + rnd() * 0.22) * hd;
    const pts: Pt[] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd - nz],
      [hw - nx, hd - nz],
      [hw - nx, hd],
      [-hw + nx, hd],
      [-hw + nx, hd - nz],
      [-hw, hd - nz]
    ];
    return { family: "T", pts };
  }

  if (pick < 0.96) {
    // U: one wide mouth cut into an edge, so the block opens onto its court —
    // a courtyard plan, which is how a plot with a service yard is built.
    const half = (0.2 + rnd() * 0.22) * hw;
    const nz = (0.4 + rnd() * 0.28) * hd;
    const pts: Pt[] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [half, hd],
      [half, hd - nz],
      [-half, hd - nz],
      [-half, hd],
      [-hw, hd]
    ];
    return { family: "U", pts };
  }

  // One corner cut, and a small one: at 2.4 px a unit a cut much past an eighth
  // of the short side turns the block back into an octagon.
  return {
    family: "chamfer",
    pts: chamferCorners(rect(hw, hd), 1, (0.07 + rnd() * 0.07) * small, 0.18 + rnd() * 0.1)
  };
};

/**
 * One building's plan shape, in its own local frame, from its index and block.
 *
 * The outline is inscribed in the block's `w × d` box, so the block's own yaw
 * carries it into the district without a vertex leaving the box it was given.
 */
export function footprint(
  index: number,
  block: { w: number; d: number; ry: number; x: number; z: number; poly?: Array<[number, number]> }
): Footprint {
  // A drawn lot answers with its own outline: that is what conforming means.
  // The seeded families are for the generator, and only for it.
  if (block.poly && block.poly.length >= 3) {
    const signed = area2(block.poly);
    const out = signed < 0 ? block.poly.slice().reverse() : block.poly.slice();
    return { pts: out, sides: out.length, area: Math.abs(signed) / 2, family: "chamfer" };
  }
  const rnd = seed(7919 * index + 101);
  const hw = Math.max(1e-3, Math.abs(block.w) / 2);
  const hd = Math.max(1e-3, Math.abs(block.d) / 2);
  const { pts, family } = familyOf(rnd, hw, hd);
  const fitted = dedupe(fitToBox(pts, hw, hd), 0.01 * Math.min(hw, hd));
  const signed = area2(fitted);
  // Safety on the winding, not a taste: a reversed outline extrudes inside out.
  const out = signed < 0 ? fitted.slice().reverse() : fitted;
  return { pts: out, sides: out.length, area: Math.abs(signed) / 2, family };
}

/**
 * Ear clip a simple polygon into triangles wound to positive area in (x, z).
 * A fan from vertex 0 would turn inside out across a notch; this walks the
 * outline instead, so an L's notch gets triangles that face the same way as
 * the rest of the roof.
 */
function triangulate(pts: Pt[]): number[] {
  const out: number[] = [];
  const live: number[] = [];
  for (let i = 0; i < pts.length; i += 1) live.push(i);

  const triTurn = (a: number, b: number, c: number): number =>
    (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const within = (p: Pt, a: Pt, b: Pt, c: Pt): boolean => {
    const d1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const d2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
    const d3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
    return d1 >= -1e-9 && d2 >= -1e-9 && d3 >= -1e-9;
  };

  let guard = 0;
  while (live.length > 3 && guard < 4096) {
    guard += 1;
    let clipped = false;
    for (let k = 0; k < live.length; k += 1) {
      const a = live[(k + live.length - 1) % live.length];
      const b = live[k];
      const c = live[(k + 1) % live.length];
      if (triTurn(a, b, c) <= 1e-9) continue;
      let blocked = false;
      for (const j of live) {
        if (j === a || j === b || j === c) continue;
        if (within(pts[j], pts[a], pts[b], pts[c])) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      out.push(a, b, c);
      live.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  // Only reachable on an outline that rounds a corner into a collinear pair,
  // which `footprint` never emits; each leftover triangle is still turned to
  // face up before it is written.
  for (let i = 1; i + 1 < live.length; i += 1) {
    const [a, b, c] = [live[0], live[i], live[i + 1]];
    if (triTurn(a, b, c) >= 0) out.push(a, b, c);
    else out.push(a, c, b);
  }
  return out;
}

/**
 * Extrude a footprint from `y0` to `y0 + h` into flat-shaded vertices the mass
 * shader takes. No bottom cap: a prism is seen from above, and the face nobody
 * looks at is a triangle nobody pays for.
 *
 * The arrays are non-indexed and in the same layout as `mergePieces`, so calls
 * for one building concatenate straight into one geometry and one draw call.
 *
 * `site` (0..1) is the building's lit-ness, the third component of `aCap`; it is
 * optional and last so the six-argument form is the declared interface.
 */
export function extrude(
  f: Footprint,
  y0: number,
  h: number,
  cx: number,
  cz: number,
  ry: number,
  site = 0
): { position: Float32Array; normal: Float32Array; cap: Float32Array } {
  // Any outline answered outwards: an outline handed in wound the other way
  // would draw every face inside out, which is the one failure a capture shows.
  const pts = area2(f.pts) < 0 ? f.pts.slice().reverse() : f.pts;
  const n = pts.length;
  const top = y0 + h;
  const capTris = triangulate(pts);

  const position = new Float32Array((6 * n + capTris.length) * 3);
  const normal = new Float32Array((6 * n + capTris.length) * 3);
  const cap = new Float32Array((6 * n + capTris.length) * 3);

  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  let v = 0;
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number): void => {
    position[v * 3] = cx + x * cy - z * sy;
    position[v * 3 + 1] = y;
    position[v * 3 + 2] = cz + x * sy + z * cy;
    normal[v * 3] = nx * cy - nz * sy;
    normal[v * 3 + 1] = ny;
    normal[v * 3 + 2] = nx * sy + nz * cy;
    v += 1;
  };

  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1;
    // The outward horizontal normal on this winding: the edge turned a quarter
    // to the right, which is out of the solid for a concave edge as well.
    const nx = ez / len;
    const nz = -ex / len;
    put(a[0], y0, a[1], nx, 0, nz);
    put(a[0], top, a[1], nx, 0, nz);
    put(b[0], top, b[1], nx, 0, nz);
    put(a[0], y0, a[1], nx, 0, nz);
    put(b[0], top, b[1], nx, 0, nz);
    put(b[0], y0, b[1], nx, 0, nz);
  }

  for (let t = 0; t < capTris.length; t += 3) {
    const i = capTris[t];
    const j = capTris[t + 1];
    const k = capTris[t + 2];
    // Positive area in (x, z) faces down, so the cap is emitted reversed: up.
    put(pts[i][0], top, pts[i][1], 0, 1, 0);
    put(pts[k][0], top, pts[k][1], 0, 1, 0);
    put(pts[j][0], top, pts[j][1], 0, 1, 0);
  }

  // `mergePieces`' layout, so the parapet line lands on this prism's top edge.
  for (let i = 0; i < v; i += 1) {
    cap[i * 3] = 1;
    cap[i * 3 + 1] = top;
    cap[i * 3 + 2] = site;
  }

  return { position, normal, cap };
}
