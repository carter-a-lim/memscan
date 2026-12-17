/**
 * The two glances, as one pure curve of time.
 *
 * This replaces `GLANCES` and the loop over it in `motion.ts`'s run band. It is
 * the same kind of object: no clock, no state, total over every t, so a stepped
 * capture and a live run resolve identically. What changes is the shape of the
 * turn — a full 90° each side, with a counter-rotation to start it, an eased
 * sweep, a hold long enough to read, and a return that is quicker than the
 * sweep because a head comes back faster than it goes.
 *
 * The easing family is `motion.ts`'s own cubic `bezier(x1, y1, x2, y2)` (it is
 * private there, so the four lines are mirrored here rather than exported out
 * of the film's file): `SETTLE` is ARRIVE, and `SWEEP_A`/`SWEEP_B`/`COME_BACK`
 * are built the same way — the ends hold, the middle carries.
 *
 * Units: degrees for yaw and pitch, radians for roll, seconds for time.
 * `yawDeg` is added to the run's look direction the way `yawOff` was; `rollRad`
 * is added to the camera's roll the way `headRoll` was; `turned` is the 0..1
 * occupancy the bob damping reads. `pitchDeg` is an offset on the film's own
 * look, not an absolute angle: with the run's framing the composed pitch is
 * about 1.2° below it (measured through `shotAt`, see `scripts/pan-curve.mjs`
 * and the handoff's composition table).
 */

export interface GuardPose {
  /** Degrees of head yaw, signed as `yawOff` was: negative is his left. */
  yawDeg: number;
  /** Degrees of head pitch, as `pitchOff` was. */
  pitchDeg: number;
  /** Radians of head roll, as `headRoll` was. */
  rollRad: number;
  /** 0..1 — how occupied he is. Damps the run's bob and flips its roll. */
  turned: number;
}

type Curve = (u: number) => number;

/* ---------------------------------------------------------------- the easing */

/** `motion.ts`'s cubic bezier, verbatim: solve x for u, return y. */
const bezier = (x1: number, y1: number, x2: number, y2: number): Curve => {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number) => ((ay * u + by) * u + cy) * u;
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  return (x: number) => {
    let u = clamp01(x);
    for (let n = 0; n < 6; n += 1) {
      const d = dx(u);
      if (Math.abs(d) < 1e-4) break;
      u -= (sx(u) - x) / d;
    }
    return sy(clamp01(u));
  };
};

/** Fast out of rest, long settle — the `turned` ramp only. */
const SETTLE = bezier(0.23, 1, 0.32, 1);
/**
 * The sweep onto the target. Peak slope 1.92x the mean, against ARRIVE's 4.35
 * and `motion.ts`'s ACROSS at 4.95 — which is the whole point: the turn has to
 * travel twice as far and still peak at a fraction of the old rate. It bites
 * early (y = 0.63 by half way) and spends the back half settling, so the eye
 * reads arrival rather than a stop.
 */
const SWEEP_A = bezier(0.35, 0, 0.45, 1);
/** The second sweep, a hair rounder at the start: the two turns differ. */
const SWEEP_B = bezier(0.3, 0, 0.4, 1);
/** The return: leaves the hold promptly, lands forward without overshoot. */
const COME_BACK = bezier(0.42, 0, 0.58, 1);
/** The counter-rotation: a weight shift, not a flick. Peak 1.9x the mean. */
const SHIFT = bezier(0.38, 0, 0.35, 1);

/* ------------------------------------------------------------------ the legs */

interface Leg {
  t0: number;
  dur: number;
  from: number;
  to: number;
  curve: Curve;
}

export interface Glance {
  /** When the counter-rotation starts, in film seconds. */
  start: number;
  /** The anticipation: a degree or three the other way, before anything moves. */
  lead: { dur: number; deg: number };
  /** Seconds from the end of the lead to the target. */
  travel: number;
  /** Seconds held on the target. */
  hold: number;
  /** Seconds back to forward. */
  ret: number;
  /** The target, signed: negative is his left. */
  yaw: number;
  /** Pitch at the target, as an offset on the film's look (see above). */
  pitch: number;
  /** Degrees of roll toward the turn, held at the target. */
  roll: number;
  ease: Curve;
  back: Curve;
}

/**
 * The pair, timed to the run band as it stands (2.60 → 8.20). Glance one is the
 * longer, because it is the one that has to be believed; glance two is 0.14 s
 * quicker in every part, so the pair does not tick like a metronome. The pair
 * settles at 6.92, leaving 1.28 s to the band's end and 0.63 s of plain running
 * before he is seen at 7.55.
 */
export const FITS_THE_RUN: Glance[] = [
  {
    start: 3.02,
    lead: { dur: 0.16, deg: 4.4 },
    travel: 0.86,
    hold: 0.36,
    ret: 0.66,
    yaw: -90,
    pitch: 1.5,
    roll: 2.0,
    ease: SWEEP_A,
    back: COME_BACK
  },
  {
    start: 5.12,
    lead: { dur: 0.12, deg: 3.4 },
    travel: 0.78,
    hold: 0.3,
    ret: 0.6,
    yaw: 90,
    pitch: -3,
    roll: 1.7,
    ease: SWEEP_B,
    back: COME_BACK
  }
];

/**
 * The same pair with room to breathe: +0.80 s in the run band (2.60 → 9.00),
 * which buys 0.10 s of sweep, 0.06 s of hold and 0.08 s of return on each
 * glance, an entry of 0.50 s and a tail of 1.42 s — the tail the band has
 * today.
 */
export const WITH_ROOM: Glance[] = [
  {
    start: 3.1,
    lead: { dur: 0.18, deg: 4.4 },
    travel: 0.96,
    hold: 0.42,
    ret: 0.7,
    yaw: -90,
    pitch: 1.5,
    roll: 2.2,
    ease: SWEEP_A,
    back: COME_BACK
  },
  {
    start: 5.62,
    lead: { dur: 0.12, deg: 3.4 },
    travel: 0.88,
    hold: 0.34,
    ret: 0.62,
    yaw: 90,
    pitch: -3,
    roll: 1.8,
    ease: SWEEP_B,
    back: COME_BACK
  }
];

/** One glance flattened to the four legs it is made of, in film seconds. */
function legsOf(g: Glance): { legs: Leg[]; from: number; to: number } {
  const counter = -Math.sign(g.yaw) * g.lead.deg;
  const sweep = g.start + g.lead.dur;
  const held = sweep + g.travel;
  const back = held + g.hold;
  return {
    from: g.start,
    to: back + g.ret,
    legs: [
      { t0: g.start, dur: g.lead.dur, from: 0, to: counter, curve: SHIFT },
      { t0: sweep, dur: g.travel, from: counter, to: g.yaw, curve: g.ease },
      { t0: held, dur: g.hold, from: g.yaw, to: g.yaw, curve: SETTLE },
      { t0: back, dur: g.ret, from: g.yaw, to: 0, curve: g.back }
    ]
  };
};

const at = (l: Leg, t: number) => {
  if (t <= l.t0) return l.from;
  if (t >= l.t0 + l.dur) return l.to;
  return l.from + (l.to - l.from) * l.curve((t - l.t0) / l.dur);
};

/** One glance's yaw at t, exactly zero outside its own window. */
function glanceAt(g: Glance, t: number): number {
  const { legs, from, to } = legsOf(g);
  if (t <= from || t >= to) return 0;
  let v = 0;
  for (const l of legs) {
    if (t < l.t0) break;
    v = at(l, t);
  }
  return v;
}

/** The span the two glances occupy: first counter-rotation to last settle. */
export function guardSpan(glances: Glance[] = FITS_THE_RUN): { from: number; to: number } {
  const first = glances[0];
  const last = glances[glances.length - 1];
  return { from: first.start, to: last.start + last.lead.dur + last.travel + last.hold + last.ret };
}

/**
 * The head, at time t. Total everywhere: outside the glances it is exactly
 * zero, which is what lets `shotAt` mix it in without a gate.
 */
export function guard(t: number, opts: { glances?: Glance[] } = {}): GuardPose {
  const glances = opts.glances ?? FITS_THE_RUN;
  let yawDeg = 0;
  let pitchDeg = 0;
  let rollDeg = 0;

  for (const g of glances) {
    const yaw = glanceAt(g, t);
    if (yaw === 0) continue;
    yawDeg += yaw;
    // Pitch and roll follow the commitment, not the counter-rotation: he turns
    // his head, he does not tip it away and back.
    const commit = Math.min(1, Math.abs(yaw) / Math.abs(g.yaw));
    pitchDeg += g.pitch * commit;
    // Same sign as the film's own `headRoll` (-1.8·dir): a left glance rolls
    // the camera positive. The amount grows with the turn; the sign does not
    // change, so the roll budget the rest of the run was built against holds.
    rollDeg += -g.roll * Math.sign(g.yaw) * commit;
  }

  return {
    yawDeg,
    pitchDeg,
    rollRad: (rollDeg * Math.PI) / 180,
    turned: turnedAt(t, glances)
  };
}

/**
 * The bob's occupancy, for the whole exchange rather than per glance: damping
 * it twice with a gap between would pump the run's roll in 0.14 s, which is
 * worse than the sway it is there to quiet. It also stays up 0.8 s past the last
 * settle, so whatever the film gates on `turned` — the run's pre-emptive drift
 * towards him, in the recommended integration — does not come back on top of a
 * return that is already moving.
 */
function turnedAt(t: number, glances: Glance[]): number {
  const first = glances[0];
  const last = glances[glances.length - 1];
  const riseEnd = first.start + first.lead.dur + first.travel;
  const fallStart = last.start + last.lead.dur + last.travel + last.hold + last.ret;
  const fallEnd = fallStart + 0.8;
  if (t <= first.start || t >= fallEnd) return 0;
  if (t < riseEnd) return SETTLE((t - first.start) / (riseEnd - first.start));
  if (t <= fallStart) return 1;
  return 1 - SETTLE((t - fallStart) / (fallEnd - fallStart));
}
