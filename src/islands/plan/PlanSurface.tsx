/**
 * The plan view's ground: the road network and the core.
 *
 * The picture is one district from directly above, held together by two families
 * of light: four avenues leaving a warm disc as a star, two ring roads tying
 * them together, both cyan-white and moving; and the core itself, the one warm
 * thing in the frame and its brightest. Everything comes off `plan.ts`, the same
 * numbers the blocks stand on, and every ribbon is clipped against those blocks'
 * footprints — a road is drawn only where a block does not stand over it, so no
 * line of light ever runs beneath a mass.
 *
 * A street is not a lit band. Both references read a street as a broken chain:
 * traffic marks down the middle at a measured pitch, a row of kerb lamps inside
 * each edge, and a pool where two streets cross. That is what this layer draws,
 * on every street, and the primaries get a filled, ribbed floor as well so they
 * read as corridors rather than as brighter chains.
 *
 * The light is not paint. An avenue's floor is graded and hatched; a street is a
 * thin filament with its traffic marks over it and the lamp rows crowding the
 * kerbs; a ring road is a chain of short dashes with gaps, brighter where the
 * traffic bunches; and travelling dashes in both lanes carry the motion. That
 * motion is driven by a phase the lens only advances in live mode, so a stepped
 * capture is the same PNG every run.
 */

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, InstancedMesh, Object3D, PlaneGeometry } from "three";
import { Batched, type Box } from "../world/batch";
import { NEON, RAMP, mixHex } from "../world/manifest";
import { blocks, PLAN, streets, type Block, type Street } from "./plan";

/** The cut the roads run in, one rung above the plate and no brighter. */
const CUT = RAMP.K0.light;
/** The centre line, and the two steps it drops by on its way out. Held one step
 *  under the core's own ink: the core has to read as the brightest thing here. */
const LANE = mixHex(mixHex(NEON.cyan, NEON.paper, 0.4), RAMP.K0.base, 0.24);
const LANE_FAR = mixHex(RAMP.K0.base, NEON.cyan, 0.62);
const LANE_END = mixHex(RAMP.K0.base, NEON.cyan, 0.42);
/** Kerb lamps, a step under the line they run beside. */
const LAMP = mixHex(RAMP.K0.base, NEON.cyan, 0.4);
/** The core: warm white-gold, never cyan. */
const WARM = mixHex(NEON.paper, NEON.sodium, 0.34);
const WARM_DIM = mixHex(RAMP.K0.base, NEON.sodium, 0.62);
const HOT = NEON.paper;
const DECK = mixHex(RAMP.K0.base, NEON.sodium, 0.12);

/**
 * The chain's pitch, measured off the still rather than chosen.
 *
 * Its kerb dots run about 10 px apart in the 1920-wide reference — 8.4 px on one
 * chain of the pair, 10.9 px on the one beside it, measured between the centroid
 * of each dot — which is 7.5 px at 1440 and, at the plan pose's 2.416 px to the
 * unit, 3.1 units here. So a lamp every 3.2 units, and a dot 0.9 x 1.4 units:
 * 2.2 x 3.4 px on the frame, the mark the still's chains are made of.
 */
const PITCH = 3.2;
/** How far inside a street's edge its lamp row stands. */
const KERB = 1.2;
/** The filament down a street's middle, and its sodium twin at the plaza. */
const THREAD = mixHex(RAMP.K0.base, NEON.cyan, 0.42);
const THREAD_WARM = mixHex(RAMP.K0.base, NEON.sodium, 0.42);
/** A kerb lamp: one step over the filament, one under the traffic. */
const BEAD = mixHex(RAMP.K0.base, NEON.cyan, 0.62);
const BEAD_WARM = mixHex(RAMP.K0.base, NEON.sodium, 0.62);
/** Traffic: the brightest thing on a street that is not the plaza. */
const TRAFFIC = mixHex(RAMP.K0.base, NEON.paper, 0.7);
const TRAFFIC_WARM = mixHex(mixHex(NEON.paper, NEON.sodium, 0.5), RAMP.K0.base, 0.18);
/** A secondary street's floor, held under the frame's own 75th percentile: the
 *  chain is the light, the floor is only the road it stands on. */
// The road surface belongs in the darkest band, at or under 20/255 whatever it is
// tinted: a 26-unit-wide mid-tone plateau is what the value distance was reading.
// The street is drawn by its traffic and its kerbs, not by the asphalt.
const FLOOR_FAR = mixHex(RAMP.K0.base, NEON.cyan, 0.05);
const FLOOR_NEAR = mixHex(RAMP.K0.base, NEON.sodium, 0.05);
/** An avenue's own floor: a corridor, so it is lit the whole way it is open. */
const DECK_WARM = mixHex(RAMP.K0.light, NEON.sodium, 0.5);
const DECK_FAR = mixHex(RAMP.K0.light, NEON.cyan, 0.32);
/** The hatch across an avenue: one step over its floor, one under its marks. */
const RIB_WARM = mixHex(RAMP.K0.light, NEON.sodium, 0.64);
const RIB_FAR = mixHex(RAMP.K0.light, NEON.cyan, 0.46);

/** The arms run from the disc's rim to the last block that has a road. */
const R0 = PLAN.core - 4;
const R1 = PLAN.reach;
const SPAN = R1 - R0;
const MID = (R0 + R1) / 2;

/** Bearing 0 is north (-z); every arm and every wedge is a multiple of this. */
const ARM = (i: number) => PLAN.spin + (i / PLAN.avenues) * Math.PI * 2;
const WEDGE = (Math.PI * 2) / PLAN.avenues;

/** True when a point stands under a block's footprint, with a margin. */
const covered = (list: Block[], x: number, z: number, pad: number) => {
  for (const b of list) {
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(b.ry);
    const s = Math.sin(b.ry);
    const u = dx * c + dz * s;
    const v = -dx * s + dz * c;
    if (b.poly) {
      // A drawn lot is tested against its own outline: a road drawn under the
      // notch of an L is road the renderer then covers with nothing.
      if (Math.abs(u) > b.w / 2 + pad || Math.abs(v) > b.d / 2 + pad) continue;
      if (inOutline(b.poly, u, v, pad)) return true;
      continue;
    }
    if (Math.abs(u) <= b.w / 2 + pad && Math.abs(v) <= b.d / 2 + pad) return true;
  }
  return false;
};

/** Point-in-polygon on the lot outline, with a margin, in the block's own frame. */
const inOutline = (poly: Array<[number, number]>, x: number, z: number, pad: number): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  if (inside) return true;
  // The margin: a point within `pad` of an edge is covered too, so a road does
  // not creep up a kerb that the polygon cut at an angle.
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    const ex = x2 - x1;
    const ez = z2 - z1;
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - x1) * ex + (z - z1) * ez) / l2));
    if (Math.hypot(x - (x1 + ex * t), z - (z1 + ez * t)) <= pad) return true;
  }
  return false;
};

/** The lit stretches of a sampled line, as [start, end] in the sampled quantity. */
const runs = (lit: boolean[], t0: number, dt: number): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i < lit.length; i += 1) {
    if (lit[i] && start < 0) start = i;
    if (!lit[i] && start >= 0) {
      out.push([t0 + start * dt, t0 + i * dt]);
      start = -1;
    }
  }
  if (start >= 0) out.push([t0 + start * dt, t0 + lit.length * dt]);
  return out;
};

/** One flat mark of street light: a quad laid on the ground, read from above. */
interface Mark {
  x: number;
  z: number;
  /** Across the mark's own yaw, and along it. */
  w: number;
  d: number;
  ry: number;
  y: number;
  color: string;
}

/**
 * The open stretches of a street, as [from, to] along its own axis.
 *
 * A street stops where a mass stands on it: the ring's buildings are packed
 * shoulder to shoulder across the mesh, so a line that runs into one of them is
 * cut there, and its light with it. Outside the ring the grid is cut back from
 * every line, so this is the ring and the monoliths and nothing else.
 */
const openRuns = (list: Block[], ox: number, oz: number, ax: number, az: number, half: number) => {
  const step = 1;
  const open: boolean[] = [];
  for (let t = -half; t <= half; t += step) open.push(!covered(list, ox + ax * t, oz + az * t, 0.8));
  return runs(open, -half, step);
};

const seed = (n: number) => {
  let s = n % 2147483647 || 3;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

/**
 * The lit street floor of the whole mesh, and the chain standing on it.
 *
 * This is the layer that answers "the roads are flat lit bands": in both
 * references the street floor is the *dark* part — a cut between two masses —
 * and the light on it is a filament with traffic marks at a pitch and a lamp
 * row inside each kerb. The floor here is that cut, kept under the frame's own
 * 75th percentile so the chain is what reads; the primaries are the exception,
 * because a corridor has to be lit the whole way it is open.
 */
const mesh = (out: Box[], marks: Mark[], list: Block[]) => {
  for (const s of streets()) {
    const grade = Math.hypot(s.x - PLAN.cx, s.z - PLAN.cz) / PLAN.reach;
    // Warm at the plaza, cool out in the district — the same two-temperature
    // street light both references have.
    const warm = grade < 0.34;
    const along = s.d > s.w;
    const half = (along ? s.d : s.w) / 2;
    const halfW = (along ? s.w : s.d) / 2;
    const ax = along ? -Math.sin(s.ry) : Math.cos(s.ry);
    const az = along ? Math.cos(s.ry) : Math.sin(s.ry);
    const ry = Math.atan2(-ax, az);

    for (const [t0, t1] of openRuns(list, s.x, s.z, ax, az, half)) {
      if (t1 - t0 < 4) continue;
      const tm = (t0 + t1) / 2;
      const cx = s.x + ax * tm;
      const cz = s.z + az * tm;
      out.push({
        x: cx,
        y: 0.04,
        z: cz,
        w: s.w > s.d ? t1 - t0 : halfW * 2 * 0.94,
        h: 0.02,
        d: s.w > s.d ? halfW * 2 * 0.94 : t1 - t0,
        ry: s.ry,
        color: warm ? FLOOR_NEAR : FLOOR_FAR
      });
      dress(marks, list, {
        x: s.x,
        z: s.z,
        ax,
        az,
        qx: -az,
        qz: ax,
        ry,
        halfW,
        from: t0,
        to: t1,
        warm,
        major: s.major || halfW * 2 >= PLAN.avenueWidth * 0.9
      });
    }
  }
};

/**
 * One street dressed: the filament down its middle, the traffic marks on it, and
 * a lamp row inside each kerb.
 *
 * The kerb row is what makes a road read at 2.4 px to the unit in the stills —
 * each mark is a dot three pixels long, and the row of them is a line you can
 * follow to the frame's edge. A lamp in nine is left out, so the row reads as a
 * broken chain rather than as a dotted ruler.
 */
const dress = (
  marks: Mark[],
  list: Block[],
  o: {    x: number;
    z: number;
    ax: number;
    az: number;
    qx: number;
    qz: number;
    ry: number;
    halfW: number;
    from: number;
    to: number;
    warm: boolean;
    major: boolean;
  }
) => {
  const at = (t: number, off: number): [number, number] => [o.x + o.ax * t + o.qx * off, o.z + o.az * t + o.qz * off];
  const [fx, fz] = at((o.from + o.to) / 2, 0);

  marks.push({
    x: fx,
    z: fz,
    w: o.major ? 1.5 : 1.1,
    d: o.to - o.from,
    ry: o.ry,
    y: 0.075,
    color: o.warm ? THREAD_WARM : THREAD
  });

  const kerb = o.halfW - KERB;
  const pitch = o.major ? PITCH * 0.8 : PITCH;
  let n = 0;
  for (let t = o.from + pitch / 2; t < o.to - 1; t += pitch / (o.major ? 2 : 1)) {
    n += 1;
    // Traffic down the middle, at the same pitch the kerbs are set at.
    const [tx, tz] = at(t, 0);
    marks.push({
      x: tx,
      z: tz,
      w: o.major ? 1.3 : 1,
      d: o.major ? 2.6 : 2,
      ry: o.ry,
      y: 0.085,
      color: o.warm ? TRAFFIC_WARM : TRAFFIC
    });
    if (o.major && (n & 1)) continue;

    for (const side of [-1, 1]) {
      const [lx, lz] = at(t, side * kerb);
      if (covered(list, lx, lz, 0.6)) continue;
      // A lamp in nine missing, and never both sides at once.
      if ((n * 7 + (side > 0 ? 3 : 0)) % 9 === 0) continue;
      marks.push({
        x: lx,
        z: lz,
        w: 0.9,
        d: 1.4,
        ry: o.ry,
        y: 0.09,
        color: o.warm ? BEAD_WARM : BEAD
      });
    }
  }
};

/**
 * The four primaries: a filled corridor floor, hatched across, with traffic down
 * the middle and a lamp row inside each kerb.
 *
 * In the still a primary is not a brighter chain than a street — it is a
 * *different thing*: the road surface itself is lit, corrugated by a hatch you
 * can count, and the traffic runs down it in dashes. That is what makes it read
 * as a corridor at a glance and what a street between two blocks never does.
 */
const avenues = (out: Box[], marks: Mark[], list: Block[]) => {
  for (let i = 0; i < PLAN.avenues; i += 1) {
    const a = ARM(i);
    const sn = Math.sin(a);
    const cn = Math.cos(a);
    const at = (r: number, off: number): [number, number] => [
      PLAN.cx + sn * r + cn * off,
      PLAN.cz - cn * r + sn * off
    ];
    const ry = Math.atan2(-sn, -cn);

    const lit: boolean[] = [];
    for (let r = R0; r <= R1; r += 1) {
      const [x, z] = at(r, 0);
      lit.push(!covered(list, x, z, 0.8));
    }

    for (const [ra, rb] of runs(lit, R0, 1)) {
      if (rb - ra < 3) continue;
      const grade = (ra + rb) / 2 / R1;
      const warm = ((ra + rb) / 2 - R0) / SPAN < 0.34;
      const [ax, az] = at((ra + rb) / 2, 0);
      out.push({
        x: ax,
        y: 0.06,
        z: az,
        w: PLAN.avenueWidth,
        h: 0.02,
        d: rb - ra,
        ry: a,
        color: warm ? DECK_WARM : DECK_FAR
      });

      // The hatch: bars across the corridor, one step over the floor, thinning
      // with range so a road that reaches the frame's edge still ends there.
      for (let r = ra + 0.9; r < rb - 0.6; r += 1.8) {
        const clump = 0.5 + 0.5 * Math.sin(r * 0.21 + i * 1.7) * Math.sin(r * 0.53 + i * 0.6);
        const dim = grade > 0.8 ? mixHex(RIB_FAR, RAMP.K0.base, 0.3) : null;
        const [rx, rz] = at(r, 0);
        marks.push({
          x: rx,
          z: rz,
          w: PLAN.avenueWidth - 1.2,
          d: 0.5 + clump * 0.35,
          ry,
          y: 0.068,
          color: dim ?? (warm ? RIB_WARM : RIB_FAR)
        });
      }

      // The line is a chain, not a rail: pieces a road-width long with dark gaps
      // between them.
      let r = ra;
      while (r < rb - 2) {
        const clump = 0.5 + 0.5 * Math.sin(r * 0.21 + i * 1.7) * Math.sin(r * 0.53 + i * 0.6);
        const len = 9 + clump * 20;
        const gap = 2 + (1 - clump) * 7;
        const r1 = Math.min(rb, r + len);
        const ink = grade < 0.42 ? LANE : grade < 0.72 ? LANE_FAR : LANE_END;
        const dim = clump > 0.3 ? ink : mixHex(ink, RAMP.K0.base, 0.45);
        const [sx, sz] = at((r + r1) / 2, 0);
        out.push({ x: sx, y: 0.1, z: sz, w: 1.4, h: 0.02, d: r1 - r, ry: a, color: dim });
        r = r1 + gap;
      }

      // The kerb rows: the chain that makes a road read at 2.4 px to the unit.
      // A primary's lamps are set a fifth closer than a street's, so the two
      // families are told apart by rhythm as well as by width.
      const kerb = PLAN.avenueWidth / 2 - KERB;
      let n = 0;
      for (let r = ra + PITCH * 0.4; r < rb - 1.2; r += PITCH * 0.8) {
        n += 1;
        for (const s of [-1, 1]) {
          const [lx, lz] = at(r, s * kerb);
          if (covered(list, lx, lz, 0.6)) continue;
          if ((n * 11 + (s > 0 ? 5 : 0)) % 17 === 0) continue;
          marks.push({ x: lx, z: lz, w: 0.9, d: 1.4, ry, y: 0.09, color: warm ? BEAD_WARM : BEAD });
        }
        // Traffic marks in both lanes, between the kerbs.
        for (const s of [-1, 1]) {
          const [mx, mz] = at(r + (s > 0 ? 0.5 : 0), s * 2.6);
          marks.push({ x: mx, z: mz, w: 0.8, d: 1.5, ry, y: 0.085, color: warm ? TRAFFIC_WARM : TRAFFIC });
        }
      }
    }
  }
};

/**
 * A pool at every junction.
 *
 * Two chains of light crossing do not meet in a corner, they meet in a disc:
 * four lamp rows and two traffic chains all pour into the same few units of
 * road, and in both references that is the brightest place in the district
 * after the plaza itself. A pool is three marks — wide and dim, mid, hot — so
 * its edge is a step and never a gradient.
 */
const pools = (marks: Mark[], list: Block[]) => {
  const put = (x: number, z: number, grade: number) => {
    if (covered(list, x, z, 0.6)) return;
    const warm = grade < 0.34;
    const core = warm ? mixHex(NEON.sodium, NEON.paper, 0.4) : mixHex(NEON.cyan, NEON.paper, 0.32);
    const mid = mixHex(core, RAMP.K0.base, 0.52);
    const wide = mixHex(core, RAMP.K0.base, 0.78);
    marks.push({ x, z, w: 7.6, d: 7.6, ry: 0, y: 0.058, color: wide });
    marks.push({ x, z, w: 4.2, d: 4.2, ry: 0, y: 0.066, color: mid });
    marks.push({ x, z, w: 1.9, d: 1.9, ry: 0, y: 0.076, color: core });
  };
  const grade = (x: number, z: number) => Math.hypot(x - PLAN.cx, z - PLAN.cz) / PLAN.reach;

  // Where one grid line crosses another.
  const list2 = streets();
  const axisOf = (s: Street): [number, number] => {
    const along = s.d > s.w;
    return along ? [-Math.sin(s.ry), Math.cos(s.ry)] : [Math.cos(s.ry), Math.sin(s.ry)];
  };
  for (let i = 0; i < list2.length; i += 1) {
    const s = list2[i];
    const [sx, sz] = axisOf(s);
    const sh = (s.d > s.w ? s.d : s.w) / 2;
    for (let j = i + 1; j < list2.length; j += 1) {
      const t = list2[j];
      const [tx, tz] = axisOf(t);
      const den = sx * tz - sz * tx;
      if (Math.abs(den) < 0.2) continue;
      const dx = t.x - s.x;
      const dz = t.z - s.z;
      const u = (dx * tz - dz * tx) / den;
      const v = (dx * sz - dz * sx) / den;
      const th = (t.d > t.w ? t.d : t.w) / 2;
      if (Math.abs(u) > sh || Math.abs(v) > th) continue;
      const x = s.x + sx * u;
      const z = s.z + sz * u;
      put(x, z, grade(x, z));
    }
  }

  // Where a street crosses a ring road: two pools per ring worth crossing.
  for (const s of list2) {
    const [ax, az] = axisOf(s);
    const half = (s.d > s.w ? s.d : s.w) / 2;
    const bx = s.x - PLAN.cx;
    const bz = s.z - PLAN.cz;
    for (const ring of PLAN.rings) {
      const d = bx * ax + bz * az;
      const disc = d * d - (bx * bx + bz * bz - ring * ring);
      if (disc <= 0) continue;
      const root = Math.sqrt(disc);
      for (const t of [-d - root, -d + root]) {
        if (Math.abs(t) > half) continue;
        const x = s.x + ax * t;
        const z = s.z + az * t;
        put(x, z, grade(x, z));
      }
    }
  }
};

/** A chain of short chords along one stretch of a ring road, with its own pitch. */
const chain = (
  out: Box[],
  r: number,
  from: number,
  to: number,
  rnd: () => number,
  phase: number
) => {
  let a = from;
  while (a < to - 1) {
    // Uneven: a clump of light, then a stretch of dark road.
    const clump = 0.5 + 0.5 * Math.sin(a * 3.3 + phase) * Math.sin(a * 8.1 + phase * 1.7);
    const len = (1.6 + rnd() * 4.2) * (0.6 + clump);
    const gap = 0.8 + rnd() * 5.4 * (1.4 - clump);
    const b = Math.min(to, a + len / r);
    const mid = (a + b) / 2;
    if (b > a) {
      const chord = 2 * r * Math.sin((b - a) / 2) * 1.04;
      out.push({
        x: PLAN.cx + Math.cos(mid) * r,
        y: 0.1,
        z: PLAN.cz + Math.sin(mid) * r,
        w: chord,
        h: 0.02,
        d: 1 + clump * 0.6,
        ry: Math.PI / 2 + mid,
        color: clump > 0.6 ? LANE : LANE_FAR
      });
    }
    a = b + gap / r;
  }
};

/** The two ring roads: a cut, a chain of light cut at every block and every arm. */
const rings = (out: Box[], list: Block[]) => {
  PLAN.rings.forEach((r, ring) => {
    const rnd = seed(521 + ring * 97);
    const step = 0.35;
    const n = Math.ceil((Math.PI * 2) / step);
    const lit: boolean[] = [];
    for (let k = 0; k < n; k += 1) {
      const a = k * step;
      const x = PLAN.cx + Math.cos(a) * r;
      const z = PLAN.cz + Math.sin(a) * r;
      // An avenue's corridor takes the crossing; a block's footprint takes the rest.
      const nearest = Math.round(a / WEDGE) * WEDGE;
      const inArm = Math.abs(a - nearest) * r < PLAN.avenueWidth / 2 + 1.6;
      lit.push(!inArm && !covered(list, x, z, 0.8));
    }

    for (const [a0, a1] of runs(lit, 0, step)) {
      if (a1 - a0 < 0.02) continue;
      const rc = (a0 + a1) / 2;
      const chord = 2 * r * Math.sin((a1 - a0) / 2) * 1.02;
      out.push({
        x: PLAN.cx + Math.cos(rc) * r,
        y: 0.065,
        z: PLAN.cz + Math.sin(rc) * r,
        w: chord,
        h: 0.02,
        d: PLAN.ringWidth,
        ry: Math.PI / 2 + rc,
        color: CUT
      });
      chain(out, r, a0, a1, rnd, ring * 2.3);
      chain(out, r + 3.6, a0, a1, rnd, ring * 2.3 + 1.4);
    }

    // A junction: the ring stops at the arm, so the crossing needs a mark.
    for (let i = 0; i < PLAN.avenues; i += 1) {
      const a = ARM(i);
      const jx = PLAN.cx + Math.sin(a) * r;
      const jz = PLAN.cz - Math.cos(a) * r;
      if (covered(list, jx, jz, 0.6)) continue;
      out.push({ x: jx, y: 0.115, z: jz, w: 4.6, h: 0.02, d: 4.6, ry: a, color: WARM });
    }
  });
};

/** One fine ring of the web, broken where it would close into a target. */
const webRing = (out: Box[], r: number, width: number, color: string, phase: number) => {
  const n = Math.max(20, Math.round(r * 2.6));
  const chord = 2 * r * Math.sin(Math.PI / n) * 1.06;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    if (0.5 + 0.5 * Math.sin(a * 2 + phase) * Math.sin(a * 5 + phase * 1.9) < 0.16) continue;
    out.push({
      x: PLAN.cx + Math.cos(a) * r,
      y: 0.12,
      z: PLAN.cz + Math.sin(a) * r,
      w: chord,
      h: 0.02,
      d: width,
      ry: Math.PI / 2 + a,
      color
    });
  }
};

/** The core: a web of fine rings, spokes through all of them, a small hot centre. */
const core = (out: Box[]) => {
  const radii = [5.4, 7.4, 9.4, 11.6, 13.9, 16.3, 18.8, 21.5, 24.4, 27.4, 30.5, 33.4, 36.2];
  radii.forEach((r, i) => {
    webRing(out, r, i === radii.length - 1 ? 0.8 : 0.55, i % 3 === 1 ? WARM_DIM : WARM, i * 0.7);
  });

  // Spokes through every ring, and the eight gates on the avenues' own bearings
  // a step brighter and wider, so the star is legible inside the web.
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const gate = i % 3 === 0;
    const r0 = 4.4;
    const r1 = gate ? 37.2 : 35.6;
    const rc = (r0 + r1) / 2;
    out.push({
      x: PLAN.cx + Math.cos(a) * rc,
      y: 0.125,
      z: PLAN.cz + Math.sin(a) * rc,
      w: r1 - r0,
      h: 0.02,
      d: gate ? 0.85 : 0.45,
      ry: Math.PI / 2 + a,
      color: gate ? HOT : WARM_DIM
    });
  }

  // The gates: one short bar across the rim where each avenue leaves.
  for (let i = 0; i < PLAN.avenues; i += 1) {
    const a = ARM(i);
    out.push({
      x: PLAN.cx + Math.sin(a) * 37.6,
      y: 0.14,
      z: PLAN.cz - Math.cos(a) * 37.6,
      w: 2.4,
      h: 0.02,
      d: 3.6,
      ry: a,
      color: HOT
    });
  }
};

/** One dash on an arm: which arm, which lane, where it starts, which way it goes. */
interface ArmCarrier {
  a: number;
  off: number;
  base: number;
  dir: number;
  bright: number;
}
/** One dash on a ring road: radius, bearing it starts at, which way it runs. */
interface RingCarrier {
  r: number;
  base: number;
  dir: number;
  bright: number;
}

const ARM_SPEED = 27;
const RING_SPEED = 23;

/** The traffic: uneven chains along both lanes of every road, pinned on a step. */
function Traffic() {
  const armsRef = useRef<InstancedMesh>(null);
  const ringsRef = useRef<InstancedMesh>(null);
  const phase = useRef(0);
  const dummy = useMemo(() => new Object3D(), []);

  const plan = useMemo(() => {
    const rnd = seed(881);
    const arm: ArmCarrier[] = [];
    for (let i = 0; i < PLAN.avenues; i += 1) {
      const a = ARM(i);
      for (const side of [-1, 1]) {
        // Vehicles bunch: three or four close, then road.
        let r = rnd() * 30;
        while (r < SPAN - 4) {
          const run = 1 + Math.floor(rnd() * 4);
          for (let k = 0; k < run && r < SPAN - 4; k += 1) {
            arm.push({ a, off: side * 2.3, base: r, dir: side, bright: rnd() });
            r += 3.4 + rnd() * 2.2;
          }
          r += 9 + rnd() * 26;
        }
      }
    }
    const ring: RingCarrier[] = [];
    for (const radius of PLAN.rings) {
      for (const side of [-1, 1]) {
        let t = rnd() * 0.9;
        const end = Math.PI * 2;
        while (t < end - 0.04) {
          const run = 1 + Math.floor(rnd() * 4);
          for (let k = 0; k < run && t < end - 0.04; k += 1) {
            ring.push({ r: radius + side * 2.1, base: t, dir: side, bright: rnd() });
            t += (3.6 + rnd() * 2.4) / radius;
          }
          t += (10 + rnd() * 30) / radius;
        }
      }
    }
    return { arm, ring };
  }, []);

  const geometry = useMemo(() => new BoxGeometry(0.85, 0.03, 2.6), []);

  useEffect(() => {
    const cold = new Color(LANE);
    const mid = new Color(LANE_FAR);
    const warm = new Color(mixHex(NEON.paper, NEON.sodium, 0.4));
    const paint = (mesh: InstancedMesh | null, list: Array<{ bright: number }>) => {
      if (!mesh) return;
      list.forEach((c, i) => mesh.setColorAt(i, c.bright > 0.82 ? warm : c.bright > 0.42 ? cold : mid));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    paint(armsRef.current, plan.arm);
    paint(ringsRef.current, plan.ring);
  }, [plan]);

  useFrame((_state, dt) => {
    const mode = window.__plan?.telemetry().mode;
    phase.current = mode === "live" ? phase.current + Math.min(dt, 0.05) : 0;
    const t = phase.current;

    const arms = armsRef.current;
    if (arms) {
      plan.arm.forEach((c, i) => {
        const along = (((c.base + c.dir * t * ARM_SPEED) % SPAN) + SPAN) % SPAN;
        const r = R0 + along;
        const sn = Math.sin(c.a);
        const cn = Math.cos(c.a);
        dummy.position.set(PLAN.cx + sn * r + cn * c.off, 0.13, PLAN.cz - cn * r + sn * c.off);
        dummy.rotation.set(0, c.a, 0);
        dummy.updateMatrix();
        arms.setMatrixAt(i, dummy.matrix);
      });
      arms.instanceMatrix.needsUpdate = true;
    }

    const loop = ringsRef.current;
    if (loop) {
      plan.ring.forEach((c, i) => {
        const ang = c.base + (c.dir * t * RING_SPEED) / c.r;
        dummy.position.set(PLAN.cx + Math.cos(ang) * c.r, 0.13, PLAN.cz + Math.sin(ang) * c.r);
        dummy.rotation.set(0, Math.PI / 2 + ang, 0);
        dummy.updateMatrix();
        loop.setMatrixAt(i, dummy.matrix);
      });
      loop.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <instancedMesh
        ref={armsRef}
        args={[geometry, undefined, plan.arm.length]}
        count={plan.arm.length}
        frustumCulled={false}
      >
        <meshBasicMaterial toneMapped={false} fog />
      </instancedMesh>
      <instancedMesh
        ref={ringsRef}
        args={[geometry, undefined, plan.ring.length]}
        count={plan.ring.length}
        frustumCulled={false}
      >
        <meshBasicMaterial toneMapped={false} fog />
      </instancedMesh>
    </>
  );
}

/**
 * Every mark of street light in the district, as one instanced quad.
 *
 * A kerb lamp is two pixels across on the frame, so it does not need six faces:
 * one quad lying flat is the whole of it. At the pitch the still's chains are
 * set at, the district carries about twenty thousand marks; as boxes that would
 * be a third of a million vertices and 25 MB of buffer, as quads it is one draw
 * call, a quarter of the vertices, and no per-frame work at all — they never move.
 */
function Marks({ items }: { items: Mark[] }) {
  const ref = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = new PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const c = new Color();
    items.forEach((m, i) => {
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.ry, 0);
      dummy.scale.set(m.w, 1, m.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, c.set(m.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [items]);

  return (
    <instancedMesh
      ref={ref}
      args={[geometry, undefined, items.length]}
      count={items.length}
      frustumCulled={false}
    >
      <meshBasicMaterial toneMapped={false} fog />
    </instancedMesh>
  );
}


/**
 * The deck: parkland inside the Night Ring, lit like the reference draws it.
 *
 * Measured off the reference — the woven web inside `r < 1.0 R` is 92 % of pixels
 * at or above 100 luma with a mean around 132, and it is the brightest thing in
 * the frame after the billboard wall. So the floor is drawn as a floor: a warm
 * base, radial lanes, concentric rings, and the beacon row on the rim, all flat
 * and unlit by the scene, so its value is its own.
 */
function Deck() {
  const R = PLAN.core;
  const lanes = useMemo(() => {
    const out: Array<{ x: number; z: number; a: number }> = [];
    // A park, not a traffic plaza: six paths across the grass, no lane stripes.
    // The game's own map has Memorial Park inside the Night Ring, and its paths
    // are what the reference's lit web reads as at this height.
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + 0.26;
      out.push({ x: (Math.cos(a) * R) / 2, z: (Math.sin(a) * R) / 2, a });
    }
    return out;
  }, [R]);
  return (
    <group position={[PLAN.cx, 0, PLAN.cz]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
        <circleGeometry args={[R, 64]} />
        <meshBasicMaterial color={DECK_WARM} toneMapped={false} />
      </mesh>
      {lanes.map((l, i) => (
        <mesh key={`path-${i}`} rotation={[-Math.PI / 2, 0, -l.a]} position={[l.x, 0.09, l.z]}>
          <planeGeometry args={[R, 3.2]} />
          <meshBasicMaterial color={HOT} toneMapped={false} />
        </mesh>
      ))}
      {[0.34, 0.58, 0.8, 0.97].map((f, i) => (
        <mesh key={`ring-${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.085, 0]}>
          <ringGeometry args={[R * f - 0.9, R * f + 0.9, 96]} />
          <meshBasicMaterial color={HOT} toneMapped={false} />
        </mesh>
      ))}
      {Array.from({ length: 48 }).map((_, i) => {
        const a = (i / 48) * Math.PI * 2;
        return (
          <mesh
            key={`beacon-${i}`}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[Math.cos(a) * R, 0.1, Math.sin(a) * R]}
          >
            <planeGeometry args={[2.6, 2.6]} />
            <meshBasicMaterial color={HOT} toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

export function PlanSurface() {
  const { bed, marks } = useMemo(() => {
    const list = blocks();
    const out: Box[] = [];
    const dots: Mark[] = [];
    mesh(out, dots, list);
    avenues(out, dots, list);
    rings(out, list);
    pools(dots, list);
    core(out);
    return { bed: out, marks: dots };
  }, []);

  return (
    <>
      <Batched items={bed} />
      <Marks items={marks} />
      <Deck />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[PLAN.cx, 0.15, PLAN.cz]}>
        <circleGeometry args={[2.7, 20]} />
        <meshBasicMaterial color={HOT} toneMapped={false} />
      </mesh>
      <Traffic />
    </>
  );
}
