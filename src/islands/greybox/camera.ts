/**
 * The camera is one path, not a stack of moves.
 *
 * A beat table that eases each move in and out is positionally continuous and
 * nothing else: at every boundary the velocity drops to zero and starts again,
 * and the eye reads that as a series of shots. Everything here exists to make
 * position, velocity and acceleration continuous across the whole timeline,
 * except at the two boundaries that are deliberate cuts.
 *
 * Meters, seconds, radians.
 */

export interface CamKey {
  t: number;
  pos: [number, number, number];
  look: [number, number, number];
}

type V3 = [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/**
 * Tangents from the neighbouring keys, scaled by the local time step: the
 * Catmull-Rom construction, parameterised so that a key followed closely by
 * the next one does not get a wild tangent.
 */
function tangents(keys: CamKey[]): { pos: V3[]; look: V3[] } {
  const n = keys.length;
  const pos: V3[] = [];
  const look: V3[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = keys[Math.max(0, i - 1)];
    const b = keys[Math.min(n - 1, i + 1)];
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

export class CamTrack {
  keys: CamKey[];
  tan: { pos: V3[]; look: V3[] };

  constructor(keys: CamKey[]) {
    this.keys = keys;
    this.tan = tangents(keys);
  }

  /** Position and aim at time t, with velocity in m/s and angular rate in deg/s. */
  at(t: number): { pos: V3; look: V3; vel: number; ang: number } {
    const k = this.keys;
    let i = 1;
    while (i < k.length && k[i].t <= t) i += 1;
    const a = k[Math.max(0, i - 1)];
    const b = k[Math.min(k.length - 1, i)];
    const dt = b.t - a.t || 1;
    const u = Math.min(1, Math.max(0, (t - a.t) / dt));
    const ia = k.indexOf(a);
    const ib = k.indexOf(b);
    const pos = hermite(a.pos, b.pos, this.tan.pos[ia], this.tan.pos[ib], dt, u);
    const look = hermite(a.look, b.look, this.tan.look[ia], this.tan.look[ib], dt, u);
    const h = 1 / 120;
    const p1 = hermite(a.pos, b.pos, this.tan.pos[ia], this.tan.pos[ib], dt, Math.min(1, u + h));
    const p0 = hermite(a.pos, b.pos, this.tan.pos[ia], this.tan.pos[ib], dt, Math.max(0, u - h));
    const l1 = hermite(a.look, b.look, this.tan.look[ia], this.tan.look[ib], dt, Math.min(1, u + h));
    const l0 = hermite(a.look, b.look, this.tan.look[ia], this.tan.look[ib], dt, Math.max(0, u - h));
    const vel = len(sub(p1, p0)) / (2 * h);
    const d1 = sub(l1, pos);
    const d0 = sub(l0, pos);
    const ang = (Math.acos(Math.min(1, Math.max(-1, dotv(d1, d0) / (len(d1) * len(d0) || 1)))) * (180 / Math.PI)) / (2 * h);
    return { pos, look, vel, ang };
  }

  /** Velocity just before and just after a boundary, for the mismatch table. */
  seam(t: number): { vin: number; vout: number; ain: number; aout: number; agree: number } {
    const h = 1 / 240;
    const a = this.at(t - h);
    const b = this.at(t);
    const c = this.at(t + h);
    const dirIn = norm(sub(b.pos, a.pos));
    const dirOut = norm(sub(c.pos, b.pos));
    return {
      vin: len(sub(b.pos, a.pos)) / h,
      vout: len(sub(c.pos, b.pos)) / h,
      ain: a.ang,
      aout: c.ang,
      agree: dotv(dirIn, dirOut)
    };
  }
}

const dotv = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * The operator: nobody holds a camera perfectly still. Two slow sines, out of
 * phase, about 0.4 Hz — a centimetre and a half of position and a tenth of a
 * degree of roll. Summed onto whatever the beats are doing, at every frame, so
 * it cannot introduce a seam of its own.
 */
export function operatorDrift(t: number): { pos: V3; roll: number } {
  const w = 2 * Math.PI * 0.42;
  return {
    pos: [0.015 * Math.sin(w * t + 0.7), 0.013 * Math.sin(w * 0.83 * t + 2.1), 0.011 * Math.sin(w * 0.61 * t + 4.0)],
    roll: (0.08 * Math.PI) / 180 * Math.sin(w * 0.74 * t + 1.3)
  };
}

export const addDrift = (p: V3, t: number): V3 => add(p, operatorDrift(t).pos);
