/**
 * The whole film, as one pure function of time.
 *
 * Ported from the greybox spine (`greybox/scene.ts` and `greybox/camera.ts` at
 * e75da98), which stays untouched as the reference: nothing here imports from
 * `greybox/`. Metres, seconds, radians. x right, y up from the roof deck (the
 * deck's top is y = 0), z toward the plaza, the street STREET metres below.
 *
 * `shotAt` is total and stateless — every second of the 30.400 s film, every
 * band, no wall clock — so a stepped capture and a live run resolve identically.
 */

export type V3 = [number, number, number];

export type Pose = "hide" | "stand" | "run" | "leap" | "fall" | "splat" | "keel" | "sit" | "up";

export type Band = "lead" | "fall" | "crash" | "street";

/** One frame of the camera and the staging under it, in the locked frame. */
export interface Shot {
  pos: V3;
  look: V3;
  fov: number;
  roll: number;
  pose: Pose;
  body: V3;
  cut: boolean;
}

export const FPS = 60;
export const TOTAL_S = 30.4;
export const TOTAL_FRAMES = 1824;
/**
 * The first frame of each cut the picture still makes: fall → crash (23.200) and
 * the band boundary at 27.800, which the sidecar also flags (the camera steps
 * 2.05 m there; the picture does not cut). The two that used to sit at 8.200 and
 * 9.700 are gone: the lens stays in his head over the lip and pulls out
 * continuously, which is the whole point of the recut.
 */
export const CUT_FRAMES: number[] = [1393, 1669];

/* ----------------------------------------------------------------- the frame */

/** One frame, one map: `frame.ts` owns the geometry and the transform. */
import { ALLEY, DECK, EYE, ORIGIN_Z, PARAPET, SET_SCALE, SIGN, STREET, worldFrame } from "./frame";
import { guard } from "./pan";
export { ALLEY, DECK, EYE, ORIGIN_Z, PARAPET, SET_SCALE, SIGN, STREET, worldFrame };

/* ------------------------------------------------------------- the timeline */

export const BAND = { descent: 2.6, run: 8.2, watch: 9.7, fall: 23.2, crash: 27.8 };
/** Seconds of continuous move from his eyes to the rig, and when he is drawn. */
const PULL_OUT = 0.95;
const PULL_OUT_SHOW = 0.3;
/** Seconds each fixed-length band runs when the film drives itself. */
const SPAN = { fall: 13.5, crash: 4.6, street: 2.6 };

/* --------------------------------------------------------- the lip and the run */

/** His last full stride, 0.2 m inside the face; the coping is at `DECK.z1`. */
export const LIP = 141.3;
/** Full sprint, which is also the speed he leaves the deck at. */
const SPRINT = 5.5;
/** Over the face, to where the fall's own path starts: `FALL.z0` is `LIP + LEAP`. */
const LEAP = 2.1;
/** The leap's own seconds at full sprint: 0.382 s. */
const LEAP_S = LEAP / SPRINT;
/** He leaves the deck here, 0.382 s before the fall band takes him. */
const LEAP_T0 = BAND.watch - LEAP_S;
/**
 * Where the deck run starts. **Derived**, not typed. He runs at `SPRINT` from the
 * band's start to the lip and never brakes, so the start line is whatever makes
 * `LIP - z0` fit the 6.72 s between 2.60 and the leap. The brake was Carter's
 * note — "the camera still seems to slow down before the jump off" — and no brake
 * short enough to fit the last few metres avoids reading as a walk.
 */
const DECK_S = 9.7 - LEAP_S - BAND.descent;
export const RUN_Z0 = LIP - SPRINT * DECK_S;

export function bandAt(t: number): Band {
  if (t < BAND.watch) return "lead";
  if (t < BAND.fall) return "fall";
  if (t < BAND.crash) return "crash";
  return "street";
}

/* ---------------------------------------------------------------- the maths */

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v: V3): number => Math.hypot(v[0], v[1], v[2]);
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const mix3 = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const rad = (d: number) => (d * Math.PI) / 180;
/** Smoothstep, flattened at both ends: a move that starts and stops where it is. */
const eased = (x: number): number => {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
};

/* -------------------------------------------------------------- the descent */

interface CamKey {
  t: number;
  pos: V3;
  look: V3;
}

/** The spline keys, and their fov column: 56 → 52 on the first leg, held after. */
const DESCENT: CamKey[] = [
  { t: 0.0, pos: [-4, 88, 130], look: [-4, 30, 190] },
  { t: 1.6, pos: [-4, 26, 118], look: [-4, 22, 190] },
  { t: 2.35, pos: [-4, 2.05, RUN_Z0 - 1.4], look: [-4, 8, 190] },
  { t: 2.6, pos: [-4, EYE, RUN_Z0], look: [-4, 4, 192] }
];

/**
 * Tangents, monotone (Fritsch–Carlson), not Catmull-Rom.
 *
 * Catmull-Rom took each key's tangent from its two neighbours over the whole
 * span between them, which is fine while the segments are the same length and a
 * disaster when they are not: the descent's last leg is 0.25 s between keys 0.75 s
 * apart, so it inherited a 24 m/s slope it had a quarter of a second to spend.
 * The lens dived 0.58 m *below* the deck and climbed back, and the band handed
 * over while it was still rising — 467 m/s^2 at the key and a 0.9 m/s reversal at
 * the seam. Fritsch–Carlson sets each tangent from the two adjoining SECANTS and
 * zeroes it at a local extremum, so no segment can overshoot its own keys.
 *
 * The last key takes an explicit velocity when one is given: the descent's job is
 * to arrive where the next band is already going, not to stop and be handed over.
 */
function tangents(keys: CamKey[], endVel?: V3): { pos: V3[]; look: V3[] } {
  const column = (col: "pos" | "look"): V3[] => {
    const out: V3[] = [];
    for (let i = 0; i < keys.length; i += 1) {
      const v: V3 = [0, 0, 0];
      for (let c = 0; c < 3; c += 1) {
        const sec = (j: number) =>
          (keys[j + 1][col][c] - keys[j][col][c]) / (keys[j + 1].t - keys[j].t || 1);
        if (i === 0) v[c] = sec(0);
        else if (i === keys.length - 1) v[c] = sec(keys.length - 2);
        else {
          const h0 = keys[i].t - keys[i - 1].t;
          const h1 = keys[i + 1].t - keys[i].t;
          const d0 = sec(i - 1);
          const d1 = sec(i);
          // Weighted harmonic mean of the two secants, weighted by the two
          // spacing terms — Fritsch-Carlson's tangent for non-uniform keys. The
          // first version of this line was a plain mean, which put a +0.3 m/s
          // tangent on a -32 m/s column: the lens stopped dead at 2.35 and then
          // crouched into the deck.
          const w1 = 2 * h1 + h0;
          const w2 = h1 + 2 * h0;
          v[c] = d0 * d1 <= 0 ? 0 : (w1 + w2) / (w1 / d0 + w2 / d1);
        }
      }
      out.push(v);
    }
    return out;
  };
  const pos = column("pos");
  const look = column("look");
  if (endVel) pos[keys.length - 1] = endVel;
  return { pos, look };
}

const hermite = (p0: V3, p1: V3, m0: V3, m1: V3, dt: number, u: number): V3 => {
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return [
    h00 * p0[0] + h10 * dt * m0[0] + h01 * p1[0] + h11 * dt * m1[0],
    h00 * p0[1] + h10 * dt * m0[1] + h01 * p1[1] + h11 * dt * m1[1],
    h00 * p0[2] + h10 * dt * m0[2] + h01 * p1[2] + h11 * dt * m1[2]
  ];
};

// Set after `RUN` exists, because the descent arrives at the run's own velocity.
let TAN: { pos: V3[]; look: V3[] };

function descentAt(t: number): { pos: V3; look: V3 } {
  const k = DESCENT;
  let i = 1;
  while (i < k.length && k[i].t <= t) i += 1;
  const a = k[Math.max(0, i - 1)];
  const b = k[Math.min(k.length - 1, i)];
  const ia = Math.max(0, i - 1);
  const ib = Math.min(k.length - 1, i);
  const dt = b.t - a.t || 1;
  const u = clamp((t - a.t) / dt);
  return {
    pos: hermite(a.pos, b.pos, TAN.pos[ia], TAN.pos[ib], dt, u),
    look: hermite(a.look, b.look, TAN.look[ia], TAN.look[ib], dt, u)
  };
}

/**
 * The operator: nobody holds a camera perfectly still. Two slow sines, out of
 * phase, about 0.42 Hz — a centimetre and a half of position and a tenth of a
 * degree of roll, summed into every band that is not a cut.
 */
export function operatorDrift(t: number): { pos: V3; roll: number } {
  const w = 2 * Math.PI * 0.42;
  return {
    pos: [0.015 * Math.sin(w * t + 0.7), 0.013 * Math.sin(w * 0.83 * t + 2.1), 0.011 * Math.sin(w * 0.61 * t + 4.0)],
    roll: ((0.08 * Math.PI) / 180) * Math.sin(w * 0.74 * t + 1.3)
  };
}

const addDrift = (p: V3, t: number): V3 => add(p, operatorDrift(t).pos);

/* -------------------------------------------------------------------- beziers */

// The two cubic-bezier easings that used to live here (`ARRIVE`, 0.23/1/0.32/1
// and `ACROSS`, 0.77/0/0.175/1) are gone with the street band's two splices.
// ARRIVE's initial slope was 4.35x its own mean — the lurch — and ACROSS put the
// whole turn at a standstill. `smoother` above has zero first and second
// derivative at both ends and needs no solver.

/* ------------------------------------------------------------------ the run */

/**
 * Zero: the camera is his eye for the whole run, not a camera that stops and
 * watches him go. The 5 m stand-off only existed because the run used to end with
 * him running past a stationary lens; the hand-off now happens over the lip and
 * in first person, so there is nothing to stand off from.
 */
/** The run, in metres and seconds, from `scene.ts`'s RUN. */
export const RUN = {
  t0: BAND.descent,
  tEnd: BAND.run,
  /** He goes over the lip exactly where the fall band starts, which is also
   * where the star clip starts: one instant, not three. */
  jump: 9.58,
  x: -4,
  z0: RUN_Z0,
  dist: SPRINT * DECK_S,
  vmax: SPRINT,
  stride: 2.9,
  bob: 0.028,
  sway: 0.02,
  roll: 0.8,
  widen: 6,
  turnedBob: 0.65,
  push: { crouch: 0.2, extend: 0.12, hang: 0.08, catch: 0.13, down: 0.07, up: 0.1, land: 0.04 }
};

/**
 * The velocity the run band opens with, which is what the descent has to arrive
 * with: straight down the deck at sprint, with the first bob's rise and the first
 * sway already under way. Read off the same constants the run reads, so the two
 * cannot drift apart.
 */
const RUN_START_V: V3 = [
  RUN.sway * Math.PI * RUN.stride,
  RUN.bob * 2 * Math.PI * RUN.stride,
  RUN.vmax
];
TAN = tangents(DESCENT, RUN_START_V);

/**
 * The deck run, as a pure function of time: one constant 5.5 m/s from the band's
 * start to the lip, and he leaves the deck at that speed. Nothing decelerates.
 */
export function deckAt(t: number): { s: number; v: number } {
  const T = (LIP - RUN.z0) / RUN.vmax;
  const tr = clamp(t - RUN.t0, 0, T);
  return { s: RUN.vmax * tr, v: tr < T ? RUN.vmax : RUN.vmax };
}

/* ----------------------------------------------------------------- the crash */

export interface CrashKey {
  t: number;
  pos: V3;
  look: V3;
}

/**
 * Where the contact is, in the arena's own terms: the fall is vertical now, so
 * this is the street at the tower's foot rather than 430 m down an avenue. Every
 * key below is an offset from it, so if the alley moves again the beat moves with
 * it instead of being retyped.
 */
/**
 * Where he hits: 4.5 m out from the tower's face, at its foot. The alley is a
 * different place 22 m further out, which is what lets the drop stay vertical
 * without squeezing the crash into a 4 m slot.
 */
const CRASH_Z = DECK.z1 + 4.5;

/**
 * The last 40 m of the same fall: he keeps the speed the fall handed him and
 * lands 2.4 s later, so the cut is a change of angle and nothing else.
 */
const CRASH_FALL = { y0: -STREET + 40, v0: 13.4, a: 1.36 };

/**
 * The lens takes the landing, and takes it from the landing rather than from a
 * noise function: a damped ring-down on the aim whose size is his arrival speed
 * over the distance the impact is from the lens.
 *
 * It is the difference between an effect and a photograph. A perlin fBm added to a
 * camera is decoration; a rig standing 8 m from a 78 kg body arriving at 16.3 m/s
 * takes a kick whose amplitude falls off with that arrival, and rings down in the
 * order a real support does: overshoot, undershoot, rest. The ring is on pitch and
 * yaw only — never roll — so the wall's horizontals stay level, which is the one
 * thing the crash band is not allowed to lose.
 */
const SETTLE = {
  /** The contact, in band time, matching the catch key below. */
  t: 1.4,
  /** Radians of aim per metre of lens-to-impact distance, per m/s of arrival. */
  gain: 0.0095,
  /** Ring frequency, rad/s, and the decay that ends it. */
  omega: 26,
  damp: 4.6,
  /** Metres from the lens to where he lands. */
  range: 8.2
};

/** His speed at the moment the lens lands, straight off the fall's own numbers. */
const ARRIVAL = CRASH_FALL.v0 + 2 * CRASH_FALL.a * SETTLE.t;

/**
 * The kick, in radians, one value per band second: zero before contact, a decaying
 * sinusoid after it. Written once and used by both axes so they cannot disagree.
 */
function settleKick(ct: number): number {
  const since = ct - SETTLE.t;
  if (since <= 0) return 0;
  const amp = (ARRIVAL * SETTLE.gain) / SETTLE.range;
  return amp * Math.exp(-since * SETTLE.damp) * Math.sin(since * SETTLE.omega);
}

/** The crash camera: it lands first, catches itself, and only then looks up. */
const CRASH: CrashKey[] = [
  // Every key aims on its own x, which is the whole of the level-crash fix: a
  // world-horizontal line - the foot of the face, the belts on it - projects
  // horizontally only when the aim carries nothing across the wall. Yawed 23 deg
  // off it, as these keys were, the ground line under him sat 3-5 deg off level
  // for the whole band, and nothing in the design wants a dutch angle there.
  { t: 0.0, pos: [-7.5, -58.2, CRASH_Z + 9], look: [-7.5, -131.4, CRASH_Z + 0.5] },
  { t: 0.7, pos: [-3.4, -118.2, CRASH_Z + 9], look: [-3.4, -167.4, CRASH_Z + 0.5] },
  { t: 1.4, pos: [3.4, -166.75, CRASH_Z + 8], look: [3.4, -168.55, CRASH_Z] },
  // The catch: the lens lands and takes it. It used to be a sine added on top of
  // these keys, `sin((ct - 1.4) * 180) * 0.06`, which is a second term on an axis
  // and about 1 944 m/s^2 of vertical acceleration the camera invented for
  // itself — gate 4.7 in the camera-motion skill. The same 6 cm, keyed.
  { t: 1.46, pos: [3.44, -166.69, CRASH_Z + 8.38], look: [3.44, -168.6, CRASH_Z + 0.05] },
  { t: 1.52, pos: [3.46, -166.72, CRASH_Z + 8.45], look: [3.46, -168.62, CRASH_Z + 0.12] },
  { t: 2.4, pos: [3.5, -166.7, CRASH_Z + 8.4], look: [3.5, -168.1, CRASH_Z + 0.6] },
  { t: 3.4, pos: [3.6, -166.7, CRASH_Z + 8.6], look: [3.6, -168.6, CRASH_Z + 1] },
  { t: 3.9, pos: [3.4, -166.65, CRASH_Z + 8.8], look: [3.4, -168.7, CRASH_Z + 1.4] },
  { t: 4.6, pos: [3.2, -166.6, CRASH_Z + 9.2], look: [3.2, -168.6, CRASH_Z + 2] }
];

/* ----------------------------------------------------------------- the street */

/** The fishbowl and the alley, in street-relative heights: the deck is 170 up. */
/**
 * The reveal: the point on the tower's face the lens lifts its gaze to on the way
 * out, which is what the turn in this last beat is for. An anchor for the aim,
 * not a pose — the lens never sits here, and it used to be more than that (a
 * `pos` that happened to equal the crash band's last key, so the first 1.17 s of
 * the beat interpolated between two identical positions: a dead hold under a
 * 187 degree whip at 293 deg/s).
 */
const REVEAL: V3 = [14, -74, DECK.z1 + 2];

/**
 * How far behind the subject the aim runs in the street band, in seconds. Three and
 * a half frames at 60 fps: enough to read as an operator following a walking man,
 * short enough that it never reads as a wobble, and it is spent by the time the beat
 * lands because the lagged progress reaches 1 with the beat.
 */
const LAG_STREET = 3.5 / 60;
/**
 * The fishbowl's width. Looking up 170 m of face from its foot needs the wide
 * lens; it used to be held for the whole first 45% of the beat, which is a fov
 * that arrives at 100 in one frame and leaves in one frame. It is a hump on the
 * beat's own progress now, so the widen is spent while the lens is travelling.
 */
const FISHBOWL_FOV = 100;
const STREET_FOV0 = 50;
/** The alley he walks into, 22 m out from the contact. */
const ALLEY_SHOT = {
  // The `creepIn` that used to be added on top of this after u = 0.7 is folded
  // into the constant: 2.2 * (1 - 0.7) = 0.66 m, so the last frame is the picture
  // it always was and the beat has one term instead of two.
  pos: [ALLEY.x, -STREET + 1.8, ALLEY.z - 6.34] as V3,
  look: [ALLEY.x, -STREET + 6, ALLEY.z + 22] as V3,
  fov: 62
};

/* --------------------------------------------------------------- the fall rig */

/**
 * The edge: half a second of actually looking over the coping before he goes.
 *
 * The lip used to hold for 1.15 s with the lens looking *along* the deck 12 m
 * ahead, and the picture said nothing about what was under him — a parapet 0.8 m
 * below the eye and 0.2 m in front of his stance hides a 170 m drop completely.
 * The eye has to clear the coping and tip far enough to clear it: from inside the
 * parapet's own footprint, every ray steep enough to see down is stopped by the
 * coping, and every ray that clears the coping is level enough to miss the drop.
 *
 * So the lens leans out over the edge — 0.85 m forward, 0.45 m down, which is a
 * body leaning on a parapet — and tips to 62 deg. The coping then sits across the
 * bottom of the frame and the drop is a wall descending out of the bottom edge.
 *
 * The tip is **part of the run, not a stop before it**, and it happens at full
 * sprint. It used to start at 8.34, after he had already stopped, so the camera
 * arrived first and leaned second and the beat read as two shots; the version
 * after that opened it while he braked, which read as slowing down before the
 * jump. The run no longer brakes at all (see `RUN_Z0`), so the ramp now spans
 * 7.45 to 9.20 — 1.75 s at a flat 5.5 m/s — the drop arrives under him while he
 * is running at sprint, is fully down 0.12 s before he leaves the deck, and the
 * leap takes off out of that stride at the same 5.5 m/s.
 *
 * The azimuth stays on his own line: a coping and a street are world-horizontal,
 * and anything level in this frame has to be level on screen.
 */
const EDGE = { t0: 7.45, t1: 9.20, lean: 0.06, drop: 0.12, pitch: 62 };

/** 0..1 across the tip, smoothstepped: the run band and the gaze share this curve. */
function edgeEase(t: number): number {
  const s = clamp((t - EDGE.t0) / (EDGE.t1 - EDGE.t0));
  return s * s * (3 - 2 * s);
}

/**
 * His own eyes: at his stance along the deck, then over the coping, and with him
 * once he is past it. The hand-off starts here, so this is a function rather than
 * a block — the camera's first frame outside his head has to be the last frame
 * inside it.
 */
function gazeAt(body: V3, t: number): { pos: V3; look: V3 } {
  const e = edgeEase(t);
  const eye: V3 = [body[0], body[1] + EYE - EDGE.drop * e, body[2] + EDGE.lean * e];
  const pitch = (EDGE.pitch * Math.PI) / 180;
  // Level until he reaches the parapet, then the drop: 1.7 deg along the deck,
  // 62 deg over the edge, one curve with no point where the view snaps.
  const down = 0.35 * (1 - e) + 10 * Math.sin(pitch) * e;
  const ahead = 12 * (1 - e) + 10 * Math.cos(pitch) * e;
  return { pos: eye, look: [eye[0], eye[1] - down, eye[2] + ahead] };
}

/**
 * The fall rides him: out in the street air, below his line, looking back at him
 * with the face behind.
 *
 * The rig used to sit under and behind him in the avenue, which is why the drop
 * read sideways: the only motion cue it had was a wall 25 m off the lens streaked
 * diagonally by 33 m/s of drift. Now the wall is 11 m behind him and the camera
 * looks at it, so as he drops the cells and belts streak upward past him — the
 * fall's own direction, not a diagonal. The camera descends with him, so the
 * figure holds his place in frame and the wall carries the motion.
 *
 * Height matters here as much as direction: looking slightly up from below him
 * keeps the street out of the bottom of the frame for the whole band, and that is
 * the shot — there is nothing to land on until he lands.
 *
 * The rig sits on **his own x line**, and that is not a detail. A world-horizontal
 * line on the face projects horizontally only when the aim carries no component
 * across the face: the belts converge on the vanishing point of the wall's own
 * horizontal, and with any yaw that point leaves the frame's centre line, so every
 * belt arrives at an angle — steepest at the top of the frame, and the figure's
 * own vertical arrives at the opposite angle. Measured on the bare tier, a rig
 * 2.4 m off his line put 15.5–19.2 deg of yaw in, which laid the belts 2–6 deg
 * off level and swung them through 40 deg during the pull-out. With the aim in
 * the wall's normal plane the belts are horizontal at any pitch, exactly, and the
 * pull-out cannot tilt them because both ends of that blend are in the plane too.
 */
function ride(body: V3): { pos: V3; look: V3 } {
  return {
    /**
     * Beside him, not in front of him. The lens sits `SIDE` metres off his own
     * line and level with his chest, so he falls *next to* the camera — a profile
     * in the frame, with the face behind him — instead of being circled by it.
     *
     * The aim has to carry no across-the-wall component, or every belt on the
     * face arrives at an angle: a yawed camera sends the wall's horizontals to a
     * vanishing point off the frame's centre line. So the aim runs straight along
     * the wall's normal, at his own height and the camera's own x, which leaves
     * him off centre by `SIDE` — and that off-centre profile is the shot.
     */
    pos: [body[0] + SIDE, body[1] + RIDE_DY, body[2] + RIG_Z_REL],
    look: add([body[0] + SIDE, body[1] + RIDE_DY, body[2] + RIG_Z_REL], mul(DIR_RIG, 10))
  };
}

/**
 * Where the drop starts and ends, in the arena's own terms.
 *
 * It ends exactly where the crash band picks him up — 40 m above the street, on
 * the contact's own line — so the cut to the crash is a cut of angle only and
 * never a body that jumps. The whole drop is 118 m of the wall's 170, because the
 * crash beat owns the last 40 and always did.
 */
export const FALL = { y0: 0.3, y1: -STREET + 40, x0: RUN.x, x1: 0, z0: LIP + LEAP, z1: CRASH_Z };

/**
 * The fall's staging: a drop past the tower's own face.
 *
 * The old path went 451 m down the avenue while descending 89.6 m, which is
 * 78.7 deg off vertical — the whole reason it read as flying sideways. This one
 * descends 140 m and travels 11 m, so its own axis is 4.5 deg off vertical, and
 * the little that is left is the forward carry he had when he left the lip
 * rather than an arbitrary drift. It accelerates (a drop that does not is a
 * hover), and the wobble is a decimetre, not a metre, because a metre of lateral
 * wobble at this speed is what a fall looks like when it is not falling.
 */
export function fallBody(u: number): V3 {
  const k = clamp(u);
  // A step off a parapet is not a drop from rest: he leaves with the push he
  // spent the last second loading, so the first third of the path is linear and
  // the rest accelerates — 3.4 m/s at the lip, 11.2 at the contact. From rest the
  // whole first second would read as floating.
  const down = FALL.y0 + (FALL.y1 - FALL.y0) * (0.35 * k + 0.65 * Math.pow(k, 1.9));
  // The drift across to the landing line is back-loaded, so he falls beside the
  // face rather than away from it: 1.9 m off the wall at the lip, 5.7 m at the
  // halfway mark, 12.5 m at the contact. A fall that leaves the wall immediately
  // has nothing to streak past it.
  // Out under its own momentum, then vertical. The old curve was `k^1.5`, which
  // starts at zero horizontal speed — so the frame after the release killed the
  // 5.5 m/s he left the deck with, and that dead instant is what read as a
  // stutter. This one starts at exactly the leap's 5.5 m/s (tau = 0.035 of the
  // band's 13.5 s, 0.47 s of film) and lands on the same 2.6 m of drift.
  const TAU = 0.035;
  const along = FALL.z0 + ((FALL.z1 - FALL.z0) * (1 - Math.exp(-k / TAU))) / (1 - Math.exp(-1 / TAU));
  const wob = (v: number, phase: number) => Math.sin(v * 21.7 + phase) - Math.sin(phase);
  return [
    FALL.x0 + (FALL.x1 - FALL.x0) * k + 0.16 * (Math.sin(k * 17.2) - 0),
    down + 0.22 * wob(k, 1.1),
    along
  ];
}

/**
 * The body from the end of the run to the crash staging: on the deck, over the
 * lip, then falling. One function, because the camera rides it and a body that is
 * assembled in two places is two bodies the moment a cut is removed.
 *
 * The leap matters: the wall's outside face is at `DECK.z1` and his stance is
 * 0.2 m inside it, so a body that fell from where he stands would spend its first
 * second inside the tower. He goes over because he jumps over.
 */
export function filmBody(t: number): V3 {
  if (t < LEAP_T0) {
    // One constant 5.5 m/s from the band's start to the lip. The brake is gone:
    // it was the "camera slows down before the jump" note, and no brake short
    // enough to fit the last few metres can avoid reading as a walk.
    const { s } = deckAt(t);
    return [RUN.x, 0, RUN.z0 + s];
  }
  if (t < BAND.watch) {
    // Off the lip at the speed he arrived with, over the face. The vertical is a
    // parabola whose end velocity is the fall's own entry velocity (-3.36 m/s),
    // so the release has no kink in either axis: he rises 0.26 m over the lip and
    // is already coming down when the fall band takes him.
    const u = clamp((t - LEAP_T0) / LEAP_S);
    return [RUN.x, 1.883 * u - 1.583 * u * u, LIP + LEAP * u];
  }
  return fallBody(fallU(t));
}

/**
 * The hand-off, as one continuous move: his eye, then the rig, 2.4 s of it.
 *
 * Two things make it a move rather than a cut. The blend starts and ends at rest,
 * so position and velocity are continuous at both ends — at 9.700 the camera is
 * exactly his eye in a head that has just stopped, and at 12.10 it is exactly the
 * rig, moving at exactly the rig's own speed. And the view is interpolated as a
 * *direction* (a slerp), never as a look-at point: the two points are 140 degrees
 * apart and a point blend passes through his body on the way, which flips the
 * view in a single frame. That was worth measuring — it read as a 26 deg jump at
 * frame 680 in the first version of this move.
 */
const RELEASE = BAND.watch;
/** Seconds the first-person look takes to come up off the shaft to level. */
const FALL_FP = 1.10;
/** Metres to his side, in the riding shot. */
/**
 * The riding shot, as a rigid offset from his own body: `SIDE` metres to his
 * side, `RIG_Z_REL` metres out toward the street from him, `RIDE_DY` above his
 * chest. Rigid because the pair has to fall together — a camera defined from the
 * wall instead of from him drifts relative to him as he drifts, and that drift is
 * one more axis starting and stopping.
 */
const SIDE = 2.2;
const RIG_Z_REL = 4.4;
const RIDE_DY = 0.15;
/**
 * Quintic smootherstep: zero first *and* second derivative at both ends. Every
 * move that has to hand over without a step uses this one curve, which is the
 * whole of the "not jumpy" fix — a velocity match with an acceleration step still
 * reads as a pop.
 */
const smoother = (x: number): number => {
  const u = clamp(x);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
/** The aim at the lip: 62 deg down the shaft, straight along his own x line. */
const DIR_DOWN: V3 = [0, -Math.sin(rad(EDGE.pitch)), Math.cos(rad(EDGE.pitch))];
/** The aim on the rig: level, along the wall's normal, no across-the-wall term. */
const DIR_RIG: V3 = [0, -0.05 / Math.hypot(0.05, 10), -10 / Math.hypot(0.05, 10)];
/**
 * Where the first-person look ends up: level, straight out over the street he is
 * dropping past — the direction he was already looking when he went over.
 */
const DIR_LEVEL: V3 = [0, 0, 1];
/**
 * The wipe, and the one cut that lives inside it.
 *
 * `swap` is the frame the camera changes from his eyes to the rig beside him, and
 * it is only legitimate while the chute covers the frame completely: the outgoing
 * view is a shaft, the incoming view is a wall 2.3 m away, and neither is on
 * screen because `CHUTE` is. `t0`/`t1` are the covered window that geometry
 * produces, reported rather than used, and `scripts/wipe-coverage.mjs` prints the
 * covered share per film frame so `swap` can be placed inside a measured run of
 * frames instead of a hoped-for one.
 */
export const WIPE = { swap: 11.4, t0: 10.55, t1: 12.2 };

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Directions, interpolated on the sphere. Stable where a point blend is not. */
function slerp3(a: V3, b: V3, s: number): V3 {
  const d = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const th = Math.acos(d);
  if (th < 1e-4) return a;
  const sa = Math.sin((1 - s) * th) / Math.sin(th);
  const sb = Math.sin(s * th) / Math.sin(th);
  return [a[0] * sa + b[0] * sb, a[1] * sa + b[1] * sb, a[2] * sa + b[2] * sb];
}

/**
 * His eyes after the lip: falling, looking down the shaft.
 *
 * The tip's 62 deg is held into the air and steepens to 70 as the drop takes over,
 * which is what puts the shaft's walls past the lens — the flanks, the belts on
 * them, the ladder marks — running up the frame while he goes down. The aim never
 * leaves his own x line, so nothing level is tipped.
 */
function eyeFall(body: V3, u: number): { pos: V3; look: V3 } {
  const q = smoother(u);
  // His eyes, at his own height, for the whole first-person stretch: the lens is
  // in his head until the hidden cut, so it settles nowhere. It starts from where
  // the tip left it, `EYE - EDGE.drop` — the lean over the coping is 12 cm of body
  // drop, and dropping it on the first frame of the fall was the 10.7 cm step this
  // seam used to carry.
  const y0 = EYE - EDGE.drop;
  const eye: V3 = [body[0], body[1] + y0, body[2] + EDGE.lean * (1 - q)];
  // The look comes up across the fall — from the tip's 62 deg down the shaft to
  // level, out over the street he is dropping past — on one great circle and
  // monotone, so by the wipe there is no pitch left in it. A falling man watches
  // the drop; that is the sweep this is.
  const dir = slerp3(DIR_DOWN, DIR_LEVEL, q);
  return { pos: eye, look: add(eye, mul(dir, 10)) };
}

/**
 * The release, in three moves and no cut.
 *
 * **One: he falls first.** From 9.70 the lens stays in his head for 1.10 s while
 * the drop takes him, the shaft's walls streaking up past it. The old version
 * began leaving immediately, so nobody ever got to be him in the air.
 *
 * **Two: it leaves to his side.** 1.20 s of translation out of his head, across
 * to `SIDE` metres off his line and level with him, with the wall distance opening
 * behind it and the aim turning from down-the-shaft to along the wall's normal.
 * The rotation follows where he is; the camera itself never circles him.
 *
 * **Three: they fall together.** The rest of the band is the rig, which descends
 * with him because it is defined from his own body every frame.
 *
 * Every target is the rig as it is *this* frame, not as it was at the release, so
 * the move ends on a camera already descending with him: velocity continuous
 * through the join as well as position.
 */
function handShot(time: number, cut: boolean, drift: { roll: number }): Shot {
  const body = filmBody(time);
  const eye = gazeAt(body, time);
  if (time < RELEASE) {
    // The drift moves the whole rig, look point included. Adding it to the eye
    // alone re-aims the camera by a hundredth of a degree, which is nothing until
    // the aim's across-the-face component has to be exactly zero for the belts to
    // sit level — so it is spent on both ends and never on the direction.
    return {
      pos: addDrift(eye.pos, time),
      look: add(eye.look, operatorDrift(time).pos),
      fov: 50,
      roll: drift.roll * 0.6,
      pose: "hide",
      body,
      cut
    };
  }

  const since = time - RELEASE;

  // His eyes until the wipe has covered the frame. No exit, no pull-out, no rig
  // travelling out of his head: the camera is his, and then it is not.
  if (time < WIPE.swap) {
    const fell = eyeFall(body, clamp(since / FALL_FP));
    const hand = operatorDrift(time).pos;
    return {
      pos: add(fell.pos, hand),
      look: add(fell.look, hand),
      fov: 50,
      roll: drift.roll * 0.6,
      pose: "hide",
      body,
      cut
    };
  }

  // The other side of the chute: already beside him and already settled, because
  // there is no move to make — the cut happened while the frame was a wall. The
  // rig is a rigid offset from his body, so it descends with him and he holds his
  // place in the frame from this frame to the crash.
  const rig = ride(body);
  const hand = operatorDrift(time).pos;
  return {
    pos: [rig.pos[0] + hand[0], rig.pos[1], rig.pos[2] + hand[2]],
    look: add(rig.look, [hand[0], 0, hand[2]]),
    fov: 50,
    roll: drift.roll * 0.6,
    pose: "fall",
    body,
    cut
  };
}

/** 0..1 through the held fall, from the film clock. */
export const fallU = (t: number) => clamp((t - BAND.watch) / SPAN.fall);

/* ------------------------------------------------------------------ the shot */

export function shotAt(t: number): Shot {
  const time = Math.min(TOTAL_S, Math.max(0, t));
  const frame = Math.floor(time * FPS + 1e-6) + 1;
  const cut = CUT_FRAMES.indexOf(frame) >= 0;
  const drift = operatorDrift(time);

  // 1 — the descent, settling on the name; he is hidden.
  if (time < BAND.descent) {
    const c = descentAt(time);
    return {
      pos: addDrift(c.pos, time),
      look: c.look,
      // fov is a channel along the scroll, not a constant. The plan pose at the top
      // of the descent is a 25-degree lens, which is the lens their board reads at;
      // the descent settles on the authored 50 by the time the camera reaches the deck
      // at 2.6 s. One smoothstep over the descent's own window, so the slope is zero at
      // both ends: no pop where tilt and radius change, and no slope to inherit after.
      fov: 25 + 25 * smoother(Math.min(1, time / 2.6)),
      roll: drift.roll,
      pose: "hide",
      body: [RUN.x, 0, RUN.z0],
      cut
    };
  }

  // 2 — the run: 26.8 m of deck under him, 21.8 m for the camera, both at rest
  // at 8.20. He runs on into frame and the camera watches him go over.
  if (time < RUN.tEnd) {
    const tr = time - RUN.t0;
    const { s, v } = deckAt(time);
    // A full 90° each side, as one pure curve: anticipation, eased sweep, hold,
    // and a return that is quicker than the sweep. `pan.ts` owns the shape; the
    // names below are the ones the rest of the run band was written against.
    const head = guard(time);
    const turned = head.turned;
    const yawOff = head.yawDeg;
    const pitchOff = head.pitchDeg;
    const headRoll = head.rollRad;
    const ph = Math.PI * 2 * RUN.stride * tr;
    // The bob and the sway are the run's texture, and they have to be in his hands
    // before the band ends or the hand-off starts with a 3 cm step in the eye. They
    // settle over the last 0.4 s of the band, on the same quintic as everything
    // else that has to land without a kink.
    const settle = 1 - smoother((time - (RUN.tEnd - 0.4)) / 0.4);
    // The widen is the sprint's own widening, and it opens and closes on a curve
    // INSIDE this band. Read straight off `v / vmax` it is already at full width
    // on the band's first frame and still full on its last, which is a 6 degree
    // fov step at both seams — the two pops `seam-c2.mjs` reads as 5.996 and
    // 6.000 degrees in one sample at frames 157 and 493. Speed has no such step
    // (the run is at 5.5 m/s across both ends), so the window is what keeps the
    // framing continuous.
    const widen = smoother((time - RUN.t0) / 0.6) * (1 - smoother((time - (RUN.tEnd - 0.6)) / 0.6));
    const amp = (v / RUN.vmax) * (1 - (1 - RUN.turnedBob) * turned) * settle;
    const sway = RUN.sway * Math.sin(ph / 2) * amp;
    const arrive = clamp((s - RUN.dist * 0.55) / (RUN.dist * 0.45));
    const ahead = 14 - 4 * arrive;
    const yaw = rad(yawOff);
    // The tip belongs to this band, not to the beat after it: the same curve
    // `gazeAt` runs, so the view is already 62 deg down on the frame the band
    // ends and the boundary has nothing left to hand over. The glance's own pitch
    // hands back as the drop opens — two things cannot own the vertical at once,
    // and the drop is the one that has to be believed.
    const e = edgeEase(time);
    const down = (Math.atan2(0.26, ahead) - rad(pitchOff)) * (1 - e) + rad(EDGE.pitch) * e;
    const eye: V3 = [
      RUN.x + sway,
      EYE + RUN.bob * Math.sin(ph) * amp - EDGE.drop * e,
      RUN.z0 + s + EDGE.lean * e
    ];
    // He is not in the picture at all: the lens is his eyes until it leaves his
    // head, which is the note. `hide` is a state, not a scale of zero.
    const seen = 0;
    const bodyZ = RUN.z0 + s;
    const chest: V3 = [RUN.x, 1.1, bodyZ];
    // The lens is his eyes, so the look is where he is going: straight down the
    // deck, with the glance on it. The old convergence on his chest is gone — he
    // is not in the picture, and those two terms were what turned the camera 25
    // degrees at the band boundary, which is a cut without a cut.
    // Built as a direction rather than as a point at a fixed height: at 62 deg
    // the point a 14 m ray would reach is 26 m down, and a point-defined aim
    // cannot hold that without the distance drifting.
    const aim: V3 = [Math.sin(yaw) * Math.cos(down), -Math.sin(down), Math.cos(yaw) * Math.cos(down)];
    const aheadLook: V3 = [eye[0] + aim[0] * ahead, eye[1] + aim[1] * ahead, eye[2] + aim[2] * ahead];
    return {
      pos: addDrift(eye, time),
      look: mix3(aheadLook, chest, seen),
      fov: 50 + RUN.widen * widen * (v / RUN.vmax),
      roll: drift.roll + rad(RUN.roll) * Math.sin(ph / 2 + 0.6) * amp * (1 - 2 * turned) + headRoll,
      pose: "hide",
      body: [RUN.x, 0, bodyZ],
      cut
    };
  }

  // 3 and 4 — the lip and the fall. The lens is his eyes until he goes over, and
  // then it leaves his head as one continuous move (`handoff.ts`). The body is
  // this file's and is handed in, so the camera cannot disagree with what it is
  // riding.
  if (time < BAND.fall) return handShot(time, cut, drift);
  // 5 — the crash: its own key table, on cosine interpolation, with the creep of
  // a held shot and the lens taking the floor.
  if (time < BAND.crash) {
    const ct = time - BAND.fall;
    let i = 1;
    while (i < CRASH.length && ct > CRASH[i].t) i += 1;
    const a = CRASH[i - 1];
    const b = CRASH[Math.min(i, CRASH.length - 1)];
    const f = b.t === a.t ? 0 : clamp((ct - a.t) / (b.t - a.t));
    const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
    // No creep and no jolt added on top of the keys. Both were second terms —
    // gate 1.6 — and the creep is what made the next band's start 2.06 m away
    // from this one's end: a linear `ct * 0.45` that the street band, which
    // starts from the key table, never saw.
    const pos = addDrift(mix3(a.pos, b.pos, e), ct);
    // The aim takes the landing: a damped kick from the keyed aim, on pitch and on
    // yaw, so the frame rocks in the order a support does and comes to rest. Rotated
    // about the lens's own right and up axes, never rolled — the wall's horizontals
    // are the one thing this band cannot lose.
    const kick = settleKick(ct);
    const keyed = mix3(a.look, b.look, e);
    const dir = norm(sub(keyed, pos));
    const right = norm([-dir[2], 0, dir[0]]);
    const up = [right[1] * dir[2] - right[2] * dir[1], right[2] * dir[0] - right[0] * dir[2], right[0] * dir[1] - right[1] * dir[0]];
    const kicked = norm([dir[0] + right[0] * kick * 0.6 + up[0] * kick, dir[1] + right[1] * kick * 0.6 + up[1] * kick, dir[2] + right[2] * kick * 0.6 + up[2] * kick]);
    const look: V3 = [pos[0] + kicked[0] * len(sub(keyed, pos)), pos[1] + kicked[1] * len(sub(keyed, pos)), pos[2] + kicked[2] * len(sub(keyed, pos))];
    return {
      pos,
      look,
      fov: 50,
      roll: operatorDrift(ct).roll,
      pose: ct < 2.4 ? "fall" : ct < 3.3 ? "splat" : ct < 3.9 ? "keel" : ct < 4.3 ? "sit" : "up",
      // He arrives at 13.4 m/s and keeps going: a body that stopped dead at the
      // cut and then re-accelerated was the one motion error the crash band had.
      body:
        ct < 2.4
          ? [0, CRASH_FALL.y0 - CRASH_FALL.v0 * ct - CRASH_FALL.a * ct * ct, CRASH_Z]
          : [0, -STREET, CRASH_Z],
      cut
    };
  }

  // 6 — the fishbowl, then the alley: ONE move on ONE progress. It starts on the
  // asphalt the crash ended on, lifts its gaze up the face he came down, and comes
  // down the alley to the lit shopfront, still walking in.
  //
  // It used to be two splices and a third term: ACROSS over the first 45% (whose
  // two ends were the same point, so the lens held dead still for 1.17 s while the
  // aim whipped 187 degrees at a 293 deg/s peak), then ARRIVE, whose initial slope
  // is 4.35x its own mean — 0 to 16.48 m/s in one frame, about 989 m/s^2 — with a
  // linear 2.2 m creep added on top after u = 0.7, which is the lurch.
  const u = clamp((time - BAND.crash) / SPAN.street);
  const p = smoother(u);
  const last = CRASH[CRASH.length - 1];
  const pos = mix3(last.pos, ALLEY_SHOT.pos, p);
  // The aim is a quadratic through the reveal anchor, read off the SAME progress:
  // it starts on the crash's last look, climbs the face, and lands on the
  // shopfront. The turn is spent across the whole travel rather than at a
  // standstill, which is why its peak rate is now under half what it was.
  // The operator's lag: a real aim trails what it is following by a few frames and
  // catches up, which is what makes a camera feel held rather than parented. It is
  // 3.5 frames on the LOOK only (the position is on the same progress as before), it
  // is bounded because it is a fixed offset on a progress that ends at 1, and it is
  // zero at the cut because the lagged progress clamps at 0 where the beat starts.
  const pl = smoother(u - LAG_STREET / SPAN.street);
  const k0 = (1 - pl) * (1 - pl);
  const k1 = 2 * (1 - pl) * pl;
  const k2 = pl * pl;
  const look: V3 = [
    k0 * last.look[0] + k1 * REVEAL[0] + k2 * ALLEY_SHOT.look[0],
    k0 * last.look[1] + k1 * REVEAL[1] + k2 * ALLEY_SHOT.look[1],
    k0 * last.look[2] + k1 * REVEAL[2] + k2 * ALLEY_SHOT.look[2]
  ];
  // fov on the same progress, never its own window: the fishbowl hump peaks as
  // the gaze is up the face, and the alley's own width is squared onto the tail
  // so it arrives at 62 exactly as the beat lands.
  const fov = STREET_FOV0 + (FISHBOWL_FOV - STREET_FOV0) * Math.sin(Math.PI * p) + (ALLEY_SHOT.fov - STREET_FOV0) * p * p;
  // The boundary at 27.8 is still a cut, and it earns that: he gets up during the
  // ellipsis and is already inside the slot when the lens turns into it. Measured,
  // he is IN FRAME at the boundary — feet (457, 528), head (448, 381) at 1440x900 —
  // so a continuous camera would expose a 28 m restage instead of covering it, and
  // no walk closes 28 m in 2.6 s. See the report for the numbers either way.
  return {
    pos,
    look,
    fov,
    roll: 0,
    pose: "up",
    body: [0, -STREET, ALLEY.z + 6 + 2 * u],
    cut
  };
}
