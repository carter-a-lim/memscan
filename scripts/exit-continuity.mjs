/**
 * Is the exit smoother than a cut we already accept? Second derivatives, not vibes.
 *
 *   node scripts/exit-continuity.mjs
 *   node scripts/exit-continuity.mjs --hz=480
 *
 * A velocity match with an acceleration step still reads as a pop, so this
 * measures **second** derivatives of the camera's position and its view yaw, on
 * four stretches that can be compared against each other:
 *
 *   - the walk band, 2.60–8.20, where nothing has ever been called jumpy;
 *   - the exit, 10.80–12.00, which is the move in question;
 *   - the whole fall band after the exit, 12.00–23.20, where the camera should be
 *     doing nothing but riding his fall;
 *   - the fall cut at 23.20, which nobody complains about, as the yardstick for
 *     what a hard change of shot is allowed to cost.
 *
 * It also checks the three things the note asked for by name: yaw rate monotone
 * through the exit (no reversing), pitch rate exactly zero from the exit onward,
 * and the lens-to-chest offset constant to under a centimetre to the band's end.
 */
import { register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

register(pathToFileURL(join(process.cwd(), "scripts/ts-resolve.mjs")).href, import.meta.url);
const M = await import(pathToFileURL(join(process.cwd(), "src/islands/world/cutscene/motion.ts")).href);

const argv = process.argv.slice(2);
const num = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) : fallback;
};
const HZ = num("hz", 480);
const H = 1 / HZ;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const norm = (v) => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dir = (t) => norm(sub(M.shotAt(t).look, M.shotAt(t).pos));
const pos = (t) => M.shotAt(t).pos;
const pitch = (t) => Math.asin(Math.max(-1, Math.min(1, -dir(t)[1])));
const deg = (r) => (r * 180) / Math.PI;
/** Angle between two unit vectors, in degrees. No wrapping to get wrong. */
const angle = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))));
/** The view's own turn rate and its derivative: a wrapped yaw column cannot report this. */
const viewRate = (t) => angle(dir(t + H), dir(t - H)) / (2 * H);
const viewAccel = (t) => Math.abs(viewRate(t + H) - viewRate(t - H)) / (2 * H);

const d1 = (f, t) => (f(t + H) - f(t - H)) / (2 * H);
/** Second difference, vector or scalar, so it works on pos and on a single column. */
const d2 = (f, t) => {
  const a = f(t + H);
  const b = f(t);
  const c = f(t - H);
  if (Array.isArray(a)) return a.map((v, i) => (v - 2 * b[i] + c[i]) / (H * H));
  return (a - 2 * b + c) / (H * H);
};
/** Yaw has to be unwrapped or every wrap reads as a 360 deg jump. */
const unwrap = (t) => {
  let base = yawRaw(t);
  let prev = base;
  let out = base;
  // walk from a fixed anchor so the count is stable for any t
  for (let u = 0; u < t; u += 1 / 60) {
    const y = yawRaw(u);
    let d = y - prev;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    base += d;
    prev = y;
  }
  out = base;
  return out;
};

/** Max |d2| over a stretch, sampled at HZ, of a vector-valued function. */
function worst(f, t0, t1) {
  let best = { v: 0, t: t0 };
  for (let t = t0; t <= t1; t += H) {
    const v = len(d2(f, t));
    if (v > best.v) best = { v, t };
  }
  return best;
}
function worstScalar(f, t0, t1) {
  let best = { v: 0, t: t0 };
  for (let t = t0; t <= t1; t += H) {
    const v = Math.abs(d2(f, t));
    if (v > best.v) best = { v, t };
  }
  return best;
}
function rateRange(f, t0, t1) {
  let lo = Infinity;
  let hi = -Infinity;
  let signFlips = 0;
  let prev = null;
  for (let t = t0; t <= t1; t += H) {
    const v = d1(f, t);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
    const s = Math.sign(v);
    if (prev !== null && s !== 0 && prev !== 0 && s !== prev) signFlips += 1;
    if (s !== 0) prev = s;
  }
  return { lo, hi, signFlips };
}

const EXIT_A = 9.7 + 1.1;
const EXIT_B = EXIT_A + 1.2;
const BAND_END = 23.2;

console.log(`# exit continuity at ${HZ} Hz (h = ${(H * 1000).toFixed(2)} ms)`);
const rows = [
  ["walk band (interior), 2.8–8.0", 2.8, 8.0],
  ["the exit, 10.80–12.00", EXIT_A, EXIT_B],
  ["riding after it, 12.00–23.20", EXIT_B, BAND_END - 0.05],
  ["the fall cut, 23.20", BAND_END - 0.05, BAND_END + 0.4]
];
console.log("  stretch                          max |d2 pos| m/s2   max view accel deg/s2");
for (const [label, a, b] of rows) {
  const p = worst(pos, a, b);
  let acc = 0;
  for (let t = a + 0.03; t <= b - 0.03; t += 1 / 240) acc = Math.max(acc, viewAccel(t));
  console.log(`  ${label.padEnd(32)} ${p.v.toFixed(2).padStart(12)}   ${acc.toFixed(2).padStart(12)}`);
}

/* ------------------------------------------------------- the three checks */

let exitHoriz = 0;
let exitVert = 0;
for (let t = EXIT_A + 0.02; t <= EXIT_B - 0.02; t += H) {
  const a = d2(pos, t);
  exitHoriz = Math.max(exitHoriz, Math.hypot(a[0], a[2]));
  exitVert = Math.max(exitVert, Math.abs(a[1]));
}
console.log(`## the exit's own acceleration: horizontal ${exitHoriz.toFixed(2)} m/s2, vertical ${exitVert.toFixed(2)} m/s2 (his fall's own)`);
let exitRate = 0;
for (let t = EXIT_A + 0.02; t <= EXIT_B - 0.02; t += 1 / 240) exitRate = Math.max(exitRate, viewRate(t));
console.log(`
## the view's turn rate through the exit: max ${exitRate.toFixed(3)} deg/s`);

// The heading of the camera about his own line is the thing that actually turns.
const headingOf = (t) => {
  const s = M.shotAt(t);
  return Math.atan2(s.pos[0] - s.body[0], s.pos[2] - s.body[2]);
};
let headFrom = EXIT_A;
for (let t = EXIT_A; t <= EXIT_B; t += 1 / 240) {
  if (Math.hypot(M.shotAt(t).pos[0] - M.shotAt(t).body[0], M.shotAt(t).pos[2] - M.shotAt(t).body[2]) > 0.5) {
    headFrom = t;
    break;
  }
}
const head = rateRange(headingOf, headFrom, EXIT_B - 0.02);
console.log(
  `## position heading about him (from a 0.5 m radius): ${deg(head.lo).toFixed(1)} to ${deg(head.hi).toFixed(1)} deg/s, ${head.signFlips} sign flips`
);
let maxPitchRate = 0;
let maxPitchRateAt = 0;
for (let t = EXIT_A + 0.02; t <= BAND_END - 0.02; t += H) {
  const v = Math.abs(deg(d1(pitch, t)));
  if (v > maxPitchRate) {
    maxPitchRate = v;
    maxPitchRateAt = t;
  }
}
console.log(`## pitch rate from the exit to the band end: max ${maxPitchRate.toFixed(4)} deg/s at ${maxPitchRateAt.toFixed(2)} s`);

let dyLo = Infinity;
let dyHi = -Infinity;
for (let t = EXIT_A; t <= BAND_END; t += H) {
  const s = M.shotAt(t);
  const off = s.pos[1] - s.body[1];
  dyLo = Math.min(dyLo, off);
  dyHi = Math.max(dyHi, off);
}
console.log(
  `## lens-to-his-baseline offset, exit start to band end: ${dyLo.toFixed(4)} to ${dyHi.toFixed(4)} m, spread ${((dyHi - dyLo) * 100).toFixed(2)} cm`
);

/* ------------------------------------- the first-person stretch's own curve */

const fpA = 9.7;
const fpB = EXIT_A;
let swept = 0;
let prev = dir(fpA);
let maxRate = 0;
let maxRateAt = 0;
for (let t = fpA + H; t <= fpB; t += H) {
  const d = dir(t);
  const a = Math.acos(Math.max(-1, Math.min(1, prev[0] * d[0] + prev[1] * d[1] + prev[2] * d[2])));
  swept += deg(a);
  if (deg(a) / H > maxRate) {
    maxRate = deg(a) / H;
    maxRateAt = t;
  }
  prev = d;
}
const pA = deg(pitch(fpA));
const pB = deg(pitch(fpB));
console.log(
  `\n## the look during the fall: pitch ${pA.toFixed(1)} -> ${pB.toFixed(1)} deg over ${(fpB - fpA).toFixed(2)} s, ${swept.toFixed(1)} deg swept, peak ${maxRate.toFixed(0)} deg/s at ${maxRateAt.toFixed(2)} s`
);
let fpAccel = 0;
for (let t = fpA + 0.05; t <= fpB - 0.05; t += 1 / 240) fpAccel = Math.max(fpAccel, viewAccel(t));
console.log(`   its own worst view acceleration: ${fpAccel.toFixed(1)} deg/s2`);
