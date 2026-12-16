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
/** The first frame of each real cut: run → watch, watch → fall, fall → crash. */
export const CUT_FRAMES: number[] = [493, 583, 1393];

/* ----------------------------------------------------------------- the frame */

/**
 * The one map into the site, mirrored from `frame.ts` (owned by the set pass).
 * Swap these three lines for `import { worldFrame, SET_SCALE, ORIGIN_Z, STREET }
 * from "./frame"` the moment that file lands; the numbers are the contract's.
 */
export const DECK = { x0: -60, x1: 60, z0: 0, z1: 141.5 };
export const STREET = 170;
export const EYE = 1.65;
export const PARAPET = 0.85;
export const SIGN = {
  x: 0,
  z: 205,
  width: 64,
  depth: 40,
  height: 130,
  board: { x0: -28, x1: 28, y0: 14, y1: 40, z: 184.4 }
};
export const ALLEY = { x: 0, z: 596, width: 9, depth: 60 };
export const SET_SCALE = 0.3132;
export const ORIGIN_Z = -1309;

/** Cutscene metres → world units: the deck at 53.242, the street at 0. */
export function worldFrame(p: V3): V3 {
  return [p[0] * SET_SCALE, (STREET + p[1]) * SET_SCALE, ORIGIN_Z + p[2] * SET_SCALE];
}

/* ------------------------------------------------------------- the timeline */

const BAND = { descent: 2.6, run: 8.2, watch: 9.7, fall: 23.2, crash: 27.8 };
/** Seconds each fixed-length band runs when the film drives itself. */
const SPAN = { fall: 13.5, crash: 4.6, street: 2.6 };

export function bandAt(t: number): Band {
  if (t < BAND.watch) return "lead";
  if (t < BAND.fall) return "fall";
  if (t < BAND.crash) return "crash";
  return "street";
}

/* ---------------------------------------------------------------- the maths */

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const mix3 = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const rad = (d: number) => (d * Math.PI) / 180;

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
  { t: 2.35, pos: [-4, 2.05, 113.1], look: [-4, 8, 190] },
  { t: 2.6, pos: [-4, EYE, 114.5], look: [-4, 4, 192] }
];

/** Tangents from the neighbouring keys, scaled by the local time step. */
function tangents(keys: CamKey[]): { pos: V3[]; look: V3[] } {
  const pos: V3[] = [];
  const look: V3[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const a = keys[Math.max(0, i - 1)];
    const b = keys[Math.min(keys.length - 1, i + 1)];
    const dt = b.t - a.t || 1;
    pos.push(mul(sub(b.pos, a.pos), 1 / dt));
    look.push(mul(sub(b.look, a.look), 1 / dt));
  }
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

const TAN = tangents(DESCENT);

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

const bezier = (x1: number, y1: number, x2: number, y2: number) => {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number) => ((ay * u + by) * u + cy) * u;
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return (x: number) => {
    let u = clamp(x);
    for (let n = 0; n < 6; n += 1) {
      const d = dx(u);
      if (Math.abs(d) < 1e-4) break;
      u -= (sx(u) - x) / d;
    }
    return sy(clamp(u));
  };
};
const ARRIVE = bezier(0.23, 1, 0.32, 1);
const ACROSS = bezier(0.77, 0, 0.175, 1);

/* ------------------------------------------------------------------ the run */

const STANDOFF = 5.0;

/** The run, in metres and seconds, from `scene.ts`'s RUN. */
export const RUN = {
  t0: BAND.descent,
  tEnd: BAND.run,
  jump: 8.95,
  x: -4,
  z0: 114.5,
  dist: 26.8,
  vmax: 5.5,
  brakeDist: 4,
  stride: 2.9,
  bob: 0.028,
  sway: 0.02,
  roll: 0.8,
  widen: 6,
  turnedBob: 0.65,
  push: { crouch: 0.2, extend: 0.12, hang: 0.08, catch: 0.13, down: 0.07, up: 0.1, land: 0.04 }
};

/** The two glances, inside the run because that is what a person does. */
const GLANCES = [
  { t: 3.15, travel: 0.4, hold: 0.45, ret: 0.3, yaw: -42, pitch: -6, dir: -1 },
  { t: 4.85, travel: 0.4, hold: 0.45, ret: 0.3, yaw: 42, pitch: -6, dir: 1 }
];

/**
 * The run as a distance: constant 5.5 m/s, then one linear brake that comes to
 * rest exactly at tEnd — geometry, not a clamp, so nothing stops in a frame.
 */
function travel(D: number, tr: number): { s: number; v: number } {
  const T = RUN.tEnd - RUN.t0;
  const brakeT = Math.min(T * 0.6, 2 * (T - D / RUN.vmax));
  const cruiseEnd = T - brakeT;
  const sCruise = D - (RUN.vmax * brakeT) / 2;
  if (tr <= 0) return { s: 0, v: RUN.vmax };
  if (tr < cruiseEnd) return { s: RUN.vmax * tr, v: RUN.vmax };
  const u = Math.min(1, (tr - cruiseEnd) / brakeT);
  return { s: sCruise + RUN.vmax * brakeT * (u - (u * u) / 2), v: RUN.vmax * (1 - u) };
}

/* ----------------------------------------------------------------- the crash */

export interface CrashKey {
  t: number;
  pos: V3;
  look: V3;
}

/** The crash camera: it lands first, catches itself, and only then looks up. */
const CRASH: CrashKey[] = [
  { t: 0.0, pos: [-26, -58.2, 540], look: [0, -131.4, 600] },
  { t: 0.7, pos: [-12, -118.2, 590], look: [0, -167.4, 614] },
  { t: 1.4, pos: [3.4, -166.75, 582], look: [-0.4, -168.55, 592] },
  { t: 2.4, pos: [3.5, -166.7, 582.4], look: [-0.2, -168.1, 592.6] },
  { t: 3.4, pos: [3.6, -166.7, 582.6], look: [0, -168.6, 593] },
  { t: 3.9, pos: [3.4, -166.65, 582.8], look: [0.4, -168.7, 593.4] },
  { t: 4.6, pos: [3.2, -166.6, 583.2], look: [0, -168.6, 594] }
];

/* ----------------------------------------------------------------- the street */

/** The fishbowl and the alley, in street-relative heights: the deck is 170 up. */
const FISHBOWL = { pos: [3.2, -STREET + 3.4, 583.2] as V3, look: [40, -74, 600] as V3, fov: 100 };
const ALLEY_SHOT = { pos: [ALLEY.x, -STREET + 1.8, 588] as V3, look: [ALLEY.x, -STREET + 6, ALLEY.z + 22] as V3, fov: 62 };

/* --------------------------------------------------------------- the fall rig */

/** The fall rides him: under him and to his side, looking up at his chest. */
function ride(body: V3): { pos: V3; look: V3 } {
  return { pos: [body[0] - 5.2, body[1] - 1.7, body[2] - 2.4], look: [body[0] + 0.3, body[1] + 0.15, body[2] + 1.1] };
}

/** The fall's staging: from y −16.4 with drift and wobble, so it never hangs. */
export function fallBody(u: number): V3 {
  const k = clamp(u);
  const down = -16.4 - (STREET - 64 - 16.4) * Math.pow(k, 0.92);
  const drift = k < 0.86 ? 451 * Math.pow(k / 0.86, 0.9) : 451 + (k - 0.86) * 30;
  return [
    -4.6 - drift * 0.012 + 1.05 * Math.sin(k * 19.4),
    down + 0.34 * Math.sin(k * 21.7 + 1.1),
    141.3 + Math.min(drift, 451)
  ];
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
      // 54 → 50, which is what the audited capture actually renders: the table's
      // 56 → 52 is documentation the greybox driver never read.
      fov: 50 + 4 * (1 - Math.min(1, time / 2.6)),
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
    const cam = travel(RUN.dist - STANDOFF, tr);
    const bod = travel(RUN.dist, tr);
    const s = cam.s;
    const v = cam.v;
    let turned = 0;
    let yawOff = 0;
    let pitchOff = 0;
    let headRoll = 0;
    for (const g of GLANCES) {
      const tIn = time - g.t;
      if (tIn < 0) continue;
      let k = 0;
      if (tIn < g.travel) k = ACROSS(tIn / g.travel) * 1.018;
      else if (tIn < g.travel + g.hold) k = 1;
      else if (tIn < g.travel + g.hold + g.ret) k = 1 - ARRIVE((tIn - g.travel - g.hold) / g.ret);
      else continue;
      turned = Math.max(turned, Math.min(1, k));
      yawOff += g.yaw * k;
      pitchOff += g.pitch * k;
      headRoll += rad(-1.8 * g.dir) * k;
    }
    const ph = Math.PI * 2 * RUN.stride * tr;
    const amp = (v / RUN.vmax) * (1 - (1 - RUN.turnedBob) * turned);
    const sway = RUN.sway * Math.sin(ph / 2) * amp;
    const arrive = clamp((s - (RUN.dist - STANDOFF) * 0.55) / ((RUN.dist - STANDOFF) * 0.45));
    const ahead = 14 - 4 * arrive;
    const yaw = rad(yawOff);
    const eye: V3 = [RUN.x + sway, EYE + RUN.bob * Math.sin(ph) * amp - 0.02 * arrive, RUN.z0 + s];
    // He is in shot from the moment the camera starts braking on him, and the
    // look leaves the deck ahead and goes to his chest.
    const seen = clamp((time - 7.55) / 0.3);
    const bodyZ = RUN.z0 + bod.s;
    const chest: V3 = [RUN.x, 1.1, bodyZ];
    const aheadLook: V3 = [
      eye[0] + Math.sin(yaw) * ahead - 5 * arrive,
      EYE - 0.26 + ahead * Math.tan(rad(pitchOff)) - 2.4 * arrive,
      RUN.z0 + s + Math.cos(yaw) * ahead
    ];
    return {
      pos: addDrift(eye, time),
      look: mix3(aheadLook, chest, seen),
      fov: 50 + RUN.widen * (v / RUN.vmax),
      roll: drift.roll + rad(RUN.roll) * Math.sin(ph / 2 + 0.6) * amp * (1 - 2 * turned) + headRoll,
      pose: time < 7.55 ? "hide" : "run",
      body: [RUN.x, 0, bodyZ],
      cut
    };
  }

  // 3 — the parapet: stride, push, over. The camera stays on the roof, outside
  // the cap and leaning out over the gap with him; the cut to the fall lands
  // after he has left the picture.
  if (time < BAND.watch) {
    const p = time - RUN.tEnd;
    const push = RUN.push;
    const c1 = push.crouch;
    const c2 = c1 + push.extend;
    const c3 = c2 + push.hang;
    const c4 = c3 + push.catch;
    let lift = 0;
    if (p < c1) lift = -push.down * ARRIVE(p / c1);
    else if (p < c2) lift = -push.down + (push.down + push.up) * ACROSS((p - c1) / push.extend);
    else if (p < c3) lift = push.up;
    else if (p < c4) lift = push.up - push.land * ARRIVE((p - c3) / push.catch);
    else lift = push.up - push.land;
    const stepOff = Math.max(0, time - (RUN.jump + 0.12));
    const clear = Math.min(1, stepOff / 0.18);
    const bodyX = RUN.x - 0.62 * stepOff;
    const bodyY = 0.55 * Math.sin(Math.PI * clear) - 26 * Math.max(0, stepOff - 0.18);
    const bodyZ = RUN.z0 + RUN.dist + 3.4 * stepOff;
    const lean = stepOff;
    const watch: V3 = [RUN.x + 3.6, 2.3 - lean * 0.35, DECK.z1 + 2.6 - lean * 1.1];
    const chest: V3 = [bodyX, Math.max(-3.5, bodyY + 1.0 + lift), Math.min(bodyZ, RUN.z0 + RUN.dist + 2.6)];
    return {
      pos: addDrift(watch, time),
      look: chest,
      fov: 50 + RUN.widen * (1 - clamp(stepOff / 0.5)),
      roll: drift.roll * 0.6 + stepOff * 0.05,
      pose: stepOff > 0.26 ? "fall" : p > c1 ? "leap" : p > 0.02 ? "run" : "stand",
      body: [bodyX, bodyY, bodyZ],
      cut
    };
  }

  // 4 — the fall, held: the rig rides him, and he never reaches the street on
  // his own.
  if (time < BAND.fall) {
    const body = fallBody(fallU(time));
    const r = ride(body);
    return { pos: addDrift(r.pos, time), look: r.look, fov: 50, roll: drift.roll, pose: "fall", body, cut };
  }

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
    const pos = addDrift(mix3(a.pos, b.pos, e), ct);
    pos[2] += ct * 0.45;
    if (ct > 1.4 && ct < 1.52) pos[1] += Math.sin((ct - 1.4) * 180) * 0.06 * (1 - (ct - 1.4) / 0.12);
    return {
      pos,
      look: mix3(a.look, b.look, e),
      fov: 50,
      roll: operatorDrift(ct).roll,
      pose: ct < 2.4 ? "fall" : ct < 3.3 ? "splat" : ct < 3.9 ? "keel" : ct < 4.3 ? "sit" : "up",
      body: ct < 2.4 ? [0, -STREET + 40 * (1 - (ct / 2.4) ** 2), 592] : [0, -STREET, 592],
      cut
    };
  }

  // 6 — the fishbowl, then the alley: one move, no cut. It starts on the
  // asphalt the crash ended on, tilts up through the crowns, and comes down the
  // alley to the lit shopfront, still walking in.
  const u = clamp((time - BAND.crash) / SPAN.street);
  const TURN = 0.45;
  const last = CRASH[CRASH.length - 1];
  let pos: V3;
  let look: V3;
  let fov: number;
  if (u < TURN) {
    const k = ACROSS(u / TURN);
    pos = mix3(last.pos, FISHBOWL.pos, k);
    look = mix3(last.look, FISHBOWL.look, k);
    fov = 50 + (FISHBOWL.fov - 50) * k;
  } else {
    const k = ARRIVE((u - TURN) / (1 - TURN));
    pos = mix3(FISHBOWL.pos, ALLEY_SHOT.pos, k);
    look = mix3(FISHBOWL.look, ALLEY_SHOT.look, k);
    fov = FISHBOWL.fov + (ALLEY_SHOT.fov - FISHBOWL.fov) * k;
  }
  const creepIn = 2.2 * Math.max(0, u - 0.7);
  return { pos: [pos[0], pos[1], pos[2] + creepIn], look, fov, roll: 0, pose: "up", body: [0, -STREET, 592], cut };
}
