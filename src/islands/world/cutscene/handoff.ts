/**
 * The hand-off: his eye, then the camera leaving it — one continuous move.
 *
 * The locked film cut at frame 493 (8.200 s): the picture jumped from his eye to
 * an observer parked on the deck, and again at 583 (9.700) into the fall rig.
 * Carter's note: "the camera to jump off the edge. THEN the camera from the first
 * person pans out from the first person, as a smooth motion." So the order is
 * reversed here. The camera is **his eye** until the instant he goes over the
 * lip, and it only then leaves his head — as a move, not a cut.
 *
 * What the film owns, and this does not
 * -------------------------------------
 * `motion.ts` owns the body: it sits at (−4, 0, 141.300) on the deck for the
 * whole of 8.200 → 9.700 and then `fallBody` carries it to the crash staging in
 * one continuous path. This file does not have a second opinion about that. It
 * reads the body — `fallPath` is `fallBody` on the release's own clock, and
 * `bodyAt` is the film's body plus nothing — so the camera cannot disagree with
 * the thing it is riding.
 *
 * What this file owns is the one discontinuity left: the camera. Leaving his head
 * at the lip and arriving 8.0 m of offset later on the rig, with the camera's own
 * velocity continuous across both ends.
 *
 * The velocity budget, which is the whole argument
 * ------------------------------------------------
 * At 9.700 the camera was at rest, because he was: the run band brakes to rest
 * exactly at tEnd and the deck phase does not move him. A camera cannot leave
 * that state without an impulse, and it must not have a *step*: C1 means the
 * velocity is continuous, so the only honest way to start is to accelerate — and
 * the only honest way to accelerate is the push he spent a second loading.
 *
 *   - `POP` is that: the offset's speed runs 0 → 3.8 m/s over the first 7 frames
 *     (a quarter-sine, so the acceleration is greatest on the first frame and
 *     falls to nothing by the last). The acceleration is 50 m/s²; the velocity
 *     step is zero.
 *   - `CANCEL` is the body's own velocity at the release, taken out of the offset
 *     so that the *camera* starts at rest on both sides of 9.700 rather than
 *     inheriting a 2.5 m/s step from a body that starts falling on a linear leg.
 *     It decays as u(1−u)², so it adds an arc and no net displacement, and if a
 *     later body path starts from rest it is simply zero.
 *   - The settle takes the offset to zero velocity again, so at RIDE_ENTER the
 *     camera is moving at exactly the body's speed and the rig continues without
 *     a seam.
 *
 * Values: metres, seconds and radians, in the cutscene's own frame, and every
 * function pure in `t`. `edgePath` returns the `Shot` `shotAt` returns plus his
 * eye and the pull-out's progress, so a band can `return edgePath(t)` where it
 * used to build a `Shot` itself.
 *
 * `motion` is imported for one value — `fallBody` — because the body is the
 * film's. That is a module cycle once band 3 calls back in here, and it is safe:
 * `fallBody` is a hoisted declaration, and nothing in this file calls it while
 * modules are still evaluating.
 */

import { DECK, EYE, STREET } from "./frame";
import { fallBody, shotAt } from "./motion";
import type { Pose, Shot, V3 } from "./motion";

/* ------------------------------------------------------------------- vectors */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const n = len(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** Smootherstep: S(0)=0, S(1)=1, S'=S''=0 at both ends. */
const SS = (x: number) => {
  const u = clamp(x);
  return u * u * u * (u * (u * 6 - 15) + 10);
};

/** Between two unit vectors on the sphere: the look turns, it does not shrink. */
function slerp(a: V3, b: V3, k: number): V3 {
  const c = clamp(dot(a, b), -1, 1);
  const th = Math.acos(c);
  if (th < 1e-6) return a;
  const q = Math.sin(th);
  const w0 = Math.sin((1 - k) * th) / q;
  const w1 = Math.sin(k * th) / q;
  return [a[0] * w0 + b[0] * w1, a[1] * w0 + b[1] * w1, a[2] * w0 + b[2] * w1];
}

/* -------------------------------------------------------------------- the rig */

/** A held-fall camera: a position and a look, both carried by the body. */
export interface Ride {
  pos: V3;
  look: V3;
}

export type RideFn = (body: V3) => Ride;

/**
 * The rig, as the fall band has it: out in the street air, below him, looking
 * back at his chest with the tower's own face behind him. It is an argument
 * everywhere below, so a different rig changes only where the pull-out lands —
 * the end of `O` — and not one term of the curve that gets there.
 */
export const ride: RideFn = (body) => ({
  pos: [body[0] - 4.6, body[1] - 1.8, body[2] + 5.6],
  look: [body[0] + 0.2, body[1] + 0.15, body[2] - 0.4]
});

/* ---------------------------------------------------------------- the options */

export interface EdgeOpts {
  /** Where the run band ends: the camera decelerates into the lip. */
  runEnd: number;
  /** The jump clip's trigger — `RUN.jump`. The release is this plus `stepOff`. */
  jump: number;
  stepOff: number;
  /** The `star` one-shot's length, and the first frame of the crash band. */
  span: number;
  crashAt: number;
  /** How long the camera takes to leave his head and settle on the rig. */
  pullOut: number;
  /**
   * How long the pop takes. Its speed is set by the distance the offset has to
   * cover and by `pullOut` — the profile is normalised to the distance — so this
   * is the only knob: shorter is a harder push, and 0.12 s is seven frames.
   */
  pop: number;
  /** The fraction of the pull-out along which the look turns from his to him. */
  turnAt: number;
  /** The fraction at which he becomes visible. */
  reveal: number;
  /** His line on the deck, and where the run leaves him — `RUN.x`, `z0 + dist`. */
  x: number;
  restZ: number;
  /** The settle of his own eye at the lip — band 2's `-0.02 * arrive`. */
  settle: number;
  /** The gaze handed over at `runEnd`, as an offset from the eye. */
  entryLook: V3;
  /** Down at the drop, and then level at the lip. */
  dipAt: number;
  dipPitch: number;
  lipPitch: number;
  /** The far point the look is carried at, in metres from the eye. */
  gazeRange: number;
  ride: RideFn;
  /** Another agent's body path, if the film's is replaced: `(t) => metres`. */
  body: ((t: number) => V3) | null;
}

export const EDGE: EdgeOpts = {
  runEnd: 8.2,
  jump: 9.58,
  stepOff: 0.12,
  span: 13.5,
  crashAt: 23.2,
  pullOut: 2.4,
  pop: 0.12,
  turnAt: 0.3,
  reveal: 0.3,
  x: -4,
  restZ: DECK.z1 - 0.2,
  settle: 0.02,
  entryLook: [0, -2.66, 10],
  dipAt: 0.55,
  dipPitch: -0.75,
  lipPitch: -0.04,
  gazeRange: 25,
  ride,
  body: null
};

const opts = (o?: Partial<EdgeOpts>): EdgeOpts => (o ? { ...EDGE, ...o } : EDGE);

/* -------------------------------------------------------------- the timeline */

/** The release: the instant he goes over the lip. The fall and the star start here. */
export const releaseAt = (o?: Partial<EdgeOpts>) => opts(o).jump + opts(o).stepOff;
/** Fully out: the camera has arrived on the rig and the move is over. */
export const rideEnterAt = (o?: Partial<EdgeOpts>) => releaseAt(o) + opts(o).pullOut;
/** Where the body is above the deck: the lip, at the run's end. */
export const restAt = (o?: Partial<EdgeOpts>) => opts(o).x;

/* -------------------------------------------------------------------- the body */

/**
 * The body from the release to the crash staging, in seconds from `releaseAt`:
 * `motion.fallBody` on the release's own clock, so the two cannot drift apart.
 * Negative `u` is the deck (he is standing on it) and past `span` is the
 * staging, held.
 */
export function fallPath(u: number, o?: Partial<EdgeOpts>): V3 {
  const e = opts(o);
  if (e.body) return e.body(releaseAt(e) + u);
  return fallBody(clamp(u / e.span));
}

/**
 * The body over the whole hand-off: the run's own staging while it is still
 * running, the deck at rest from `runEnd` to the release, and `fallPath` after.
 * One function, and from 8.200 onwards it never calls back into the film — the
 * run band's staging is only read for samples before the hand-over begins, so a
 * band that routes its camera through `edgePath` from `runEnd` is not recursive.
 */
export function bodyAt(t: number, o?: Partial<EdgeOpts>): V3 {
  const e = opts(o);
  if (t < e.runEnd) return shotAt(t).body;
  if (t < releaseAt(e)) return [e.x, 0, e.restZ];
  return fallPath(t - releaseAt(e), e);
}

/**
 * The body's own velocity as he leaves the lip: a one-sided difference, because
 * the film's fall starts on a linear leg and so does not start from rest. This is
 * what the offset has to take out of itself for the *camera* to begin at rest.
 */
function stepVelocity(o: EdgeOpts): V3 {
  const t = releaseAt(o);
  const h = 1 / 1000;
  return scale(sub(bodyAt(t + h, o), bodyAt(t, o)), 1 / h);
}

/* -------------------------------------------------------------- his eye, his gaze */

/** His eye on the deck: the root, `EYE` above it, less band 2's settle. */
export function eyeAt(t: number, o?: Partial<EdgeOpts>): V3 {
  const e = opts(o);
  const body = bodyAt(t, e);
  const settle = e.settle * (1 - SS((t - e.runEnd) / Math.max(1e-6, releaseAt(e) - e.runEnd)));
  return [body[0], body[1] + EYE - settle, body[2]];
}

/** A gaze at `pitch` below the horizon, straight down the avenue. */
const gazeAt = (pitch: number, range: number): V3 => [0, range * Math.sin(pitch), range * Math.cos(pitch)];

/**
 * The gaze, as a direction, in three beats: the one band 2 hands over; down at
 * the street, which is the whole of the vertigo; and then level, because nobody
 * looks at their feet once they have jumped.
 *
 * The lift is also what makes the reveal work. The camera leaves his head looking
 * where he is looking; if that were the street 170 m down, he would be hanging in
 * the middle of the picture at a metre and a half the whole way out. Level, he
 * falls out of the bottom of the frame, and the pull-out can turn back to him
 * once it is far enough away to show a man rather than a wall of shoulder.
 */
function gazeDir(t: number, o: EdgeOpts): V3 {
  const release = releaseAt(o);
  const down = o.runEnd + o.dipAt;
  const dip = unit(gazeAt(o.dipPitch, o.gazeRange));
  const lip = unit(gazeAt(o.lipPitch, o.gazeRange));
  const k1 = SS((t - o.runEnd) / Math.max(1e-6, down - o.runEnd));
  const k2 = SS((t - down) / Math.max(1e-6, release - down));
  return unit(slerp(slerp(unit(o.entryLook), dip, k1), lip, k2));
}

/* ------------------------------------------------------------------ the move */

/**
 * The offset's speed profile, normalised so its integral over 0..1 is 1: a pop,
 * a hold, and a settle. The pop is a quarter sine, which is the only one of these
 * three stages whose acceleration is non-zero on its first frame — and the first
 * frame is the point.
 */
function profile(u: number, o: EdgeOpts): number {
  const p = o.pop / o.pullOut;
  const h = 0.3;
  const area = (2 * p) / Math.PI + Math.max(0, 1 - h - p) + (2 * h) / Math.PI;
  const q =
    u <= 0
      ? 0
      : u < p
        ? Math.sin((Math.PI * u) / (2 * p))
        : u <= 1 - h
          ? 1
          : u >= 1
            ? 0
            : Math.cos((Math.PI * (u - (1 - h))) / (2 * h));
  return q / area;
}

/** The displacement fraction: ∫ profile, so it runs 0 → 1 with the budget above. */
function travel(u: number, o: EdgeOpts): number {
  const p = o.pop / o.pullOut;
  const h = 0.3;
  const area = (2 * p) / Math.PI + Math.max(0, 1 - h - p) + (2 * h) / Math.PI;
  const k = clamp(u);
  let s: number;
  if (k < p) s = ((2 * p) / Math.PI) * (1 - Math.cos((Math.PI * k) / (2 * p)));
  else if (k <= 1 - h) s = (2 * p) / Math.PI + (k - p);
  else s = (2 * p) / Math.PI + (1 - h - p) + ((2 * h) / Math.PI) * Math.sin((Math.PI * (k - (1 - h))) / (2 * h));
  return s / area;
}

/** u(1−u)²: starts at slope 1, ends at 0, integrates to nothing net. */
const cancel = (u: number) => (u <= 0 || u >= 1 ? 0 : u * (1 - u) * (1 - u));

/** A hump: zero at both ends with zero slope and zero curvature. */
function hump(s: number) {
  if (s <= 0 || s >= 1) return 0;
  return s < 0.5 ? SS(2 * s) : 1 - SS(2 * s - 1);
}

/* ------------------------------------------------------------------ the shot */

export interface EdgeShot extends Shot {
  /** His eye, at every instant — inside the camera until the release. */
  eye: V3;
  /** 0 in his head, 1 on the rig, monotone across the pull-out. */
  seam: number;
}

/**
 * The hand-off, as a `Shot`. Total over the run's tail and the whole fall:
 *
 *   t < release    the camera is his eye, and his gaze is the camera's look;
 *   release → out  the offset pops, holds and settles onto the rig, while the
 *                  look turns from his gaze to his chest, `turnAt` late so the
 *                  first half second is a straight fall in his own head;
 *   t ≥ out        the rig, exactly, for the rest of the fall.
 */
export function edgePath(t: number, o?: Partial<EdgeOpts>): EdgeShot {
  const e = opts(o);
  const release = releaseAt(e);
  const out = rideEnterAt(e);
  const body = bodyAt(t, e);
  const eye = eyeAt(t, e);
  const r = e.ride(body);
  const u = t <= release ? 0 : t >= out ? 1 : (t - release) / e.pullOut;

  // O: his eye → the rig's offset. Three terms — the displacement on the budget,
  // the pop's lift (up and out, away from the wall), and the body's own step out
  // of itself, so the camera begins at rest on both sides of the release.
  const oEye: V3 = [0, EYE, 0];
  const oRig: V3 = [r.pos[0] - body[0], r.pos[1] - body[1], r.pos[2] - body[2]];
  const span = sub(oRig, oEye);
  const lift = hump(u);
  const v0 = stepVelocity(e);
  const arc = scale(v0, -e.pullOut * cancel(u));
  const oPos: V3 = [
    oEye[0] + span[0] * travel(u, e) + arc[0],
    oEye[1] + span[1] * travel(u, e) + 1.3 * lift + arc[1],
    oEye[2] + span[2] * travel(u, e) + 0.8 * lift + arc[2]
  ];

  // L: his gaze → the rig's look, as a direction rather than a point. The rig sits
  // forward of him, so the line from the camera to his chest crosses the camera's
  // own path on the way out: a point that is interpolated would be flown through
  // and its direction would reverse there. A direction that turns cannot.
  const turn = SS((u - e.turnAt) / Math.max(1e-6, 1 - e.turnAt));
  const d = slerp(gazeDir(t, e), unit(sub(r.look, r.pos)), turn);

  const pos = add(add(body, u === 0 ? oEye : oPos), drift(t));
  const look: V3 = [pos[0] + d[0] * e.gazeRange, pos[1] + d[1] * e.gazeRange, pos[2] + d[2] * e.gazeRange];
  return {
    pos,
    look,
    fov: 50,
    roll: driftRoll(t),
    pose: (t >= release && u >= e.reveal ? "fall" : "hide") as Pose,
    body,
    cut: false,
    eye,
    seam: u
  };
}

/* --------------------------------------------------------------- the operator */

/**
 * `motion.operatorDrift`, restated: the hand-held wobble every band that is not a
 * cut carries. Copied rather than imported so this module does not depend on the
 * film's internals for a wobble, and asserted equal to `motion`'s in
 * `handoff-continuity.mjs`.
 */
export function drift(t: number): V3 {
  const w = 2 * Math.PI * 0.42;
  return [0.015 * Math.sin(w * t + 0.7), 0.013 * Math.sin(w * 0.83 * t + 2.1), 0.011 * Math.sin(w * 0.61 * t + 4.0)];
}

export function driftRoll(t: number): number {
  const w = 2 * Math.PI * 0.42;
  return ((0.08 * Math.PI) / 180) * Math.sin(w * 0.74 * t + 1.3);
}

/** The release and the arrival, for the doc and for `Host`'s star clip. */
export const RELEASE = releaseAt();
export const RIDE_ENTER = rideEnterAt();
export const PULL_OUT = EDGE.pullOut;
export { DECK, EYE, STREET };
