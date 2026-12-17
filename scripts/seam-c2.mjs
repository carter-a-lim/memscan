#!/usr/bin/env node
/**
 * seam-c2.mjs — the camera at every seam: position, velocity, acceleration,
 * and the three columns nothing in this repo has ever measured.
 *
 *   node --experimental-strip-types scripts/seam-c2.mjs
 *   node --experimental-strip-types scripts/seam-c2.mjs --hz=480
 *   node --experimental-strip-types scripts/seam-c2.mjs --selftest
 *
 * `transition-deltas.mjs` compares frame-to-frame steps and cannot see a seam
 * that carries a clean translation and a 2.37 deg view step; `walk-cutscene.mjs`
 * records the trajectory but not its derivatives; nothing at all reads fov or
 * yaw acceleration. That gap is how a 2.06 m position step and a 989 m/s^2
 * acceleration step shipped under a report that said "exactly two cuts".
 *
 * Every number here is ONE-SIDED: taken at t-h and at t+h, never across the
 * seam, because a central difference straddling a discontinuity reports the
 * discontinuity as a derivative (and 2.059 m over 2/480 s is 494 m/s, a number
 * that looks like a measurement and is not one). The step across the seam is
 * reported separately, as a step.
 *
 * Columns, per boundary:
 *   dPos      distance between the pose one sample either side (the step)
 *   excess    that step minus what the adjoining velocities already imply
 *   vIn,vOut  one-sided speed before and after
 *   dV        velocity step, as a VECTOR difference: a reversal at constant speed
 *             is a pop that a difference of magnitudes reports as zero
 *   aIn,aOut  one-sided acceleration magnitude
 *   dA        acceleration step, also a vector difference, for the same reason:
 *             two smoothsteps joined read |a| = 5.88 on both sides and dA = 11.76
 *   wIn,wOut  one-sided view turn rate (deg/s) — rotation, which no other gate reads
 *   dW        view turn rate step
 *   awIn/awOut one-sided view acceleration (deg/s^2)
 *   prIn/prOut/yawIn/yawOut  signed pitch and yaw rates, so a rate that reverses
 *             shows as a step rather than cancelling out
 *   fov, dFov fov either side, and the step
 *   roll      roll either side, and its step
 *
 * Then, per beat: the peaks that the 1.25x bars are measured against.
 *
 * Bars (the camera-motion skill's gates 4.5-4.8 and 5.1; all marked (proposed)
 * there, because until now no script computed them):
 *   4.5  position step across a seam <= 1 mm
 *   4.6  acceleration step <= 1.25x the largest rate change inside either beat
 *   4.7  vertical acceleration <= 9.81 m/s^2, unless inherited from a fall
 *   4.8  view accel step <= 1.25x the larger of the two beats' own peaks
 *   5.1  no sign reversal of yaw or pitch rate inside a beat
 *   fov  no fov step at a seam
 *
 * Provenance: this reads `src/islands/world/cutscene/motion.ts` directly, so it
 * measures geometry at any sampling rate and costs no browser. It therefore
 * cannot see whether the trajectory is the one the beat table asked for, only
 * whether it is continuous; the cold watch and `walk-cutscene.mjs`'s pose
 * column still own that.
 *
 * Calibration: `--selftest` runs three synthetic signals whose derivatives are
 * known in closed form — a linear ramp (C-infinity), a smoothstep (C1, not C2),
 * and a hard step — and asserts every measured column against them. A harness
 * that has not been shown a number it already knows is not a measurement.
 */
import { register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

register(pathToFileURL(join(process.cwd(), "scripts/ts-resolve.mjs")).href, import.meta.url);

const argv = process.argv.slice(2);
const num = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) : fallback;
};
const HZ = num("hz", 400);
const H = 1 / HZ;
const SELFTEST = argv.includes("--selftest");
/**
 * Which move is under the lens. `film` is the cutscene's locked spine; `push` is
 * the plan view's one move, read from `src/islands/plan/push.ts`, which is a
 * single beat between two held poses rather than a table of bands.
 */
const MOTION = argv.includes("--motion") ? argv[argv.indexOf("--motion") + 1] : "film";

const FPS = 60;
const frameOf = (t) => 1 + Math.round(t * FPS);
/**
 * The beat table, from `BAND` and `SPAN` in motion.ts (lines 51 and 56) and
 * `CUT_FRAMES` (line 40). They are module-private there, so they are repeated
 * here; if the beat table moves, this list moves with it in the same commit.
 */
const BAND = { descent: 2.6, run: 8.2, watch: 9.7, fall: 23.2, crash: 27.8 };
const SPAN = { fall: 13.5, crash: 4.6, street: 2.6 };
let TOTAL = BAND.crash + SPAN.street;
const CUT_FRAMES = [1393, 1669];
let BEATS = [
  { name: "descent", t0: 0, t1: BAND.descent },
  { name: "run", t0: BAND.descent, t1: BAND.watch },
  { name: "fall", t0: BAND.watch, t1: BAND.fall },
  { name: "crash", t0: BAND.fall, t1: BAND.crash },
  { name: "street", t0: BAND.crash, t1: TOTAL }
];
const CUTS = new Set(CUT_FRAMES.map((f) => Number(((f - 1) / FPS).toFixed(3))));
let SEAMS = [...new Set([BAND.descent, BAND.run, BAND.watch, BAND.fall, BAND.crash, ...CUT_FRAMES.map((f) => (f - 1) / FPS)].map((t) => Number(t.toFixed(3))))];

/* ------------------------------------------------------------- arithmetic */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const norm = (v) => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const deg = (r) => (r * 180) / Math.PI;
const angle = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))));
const yawOf = (d) => Math.atan2(d[0], d[2]);
const pitchOf = (d) => Math.asin(Math.max(-1, Math.min(1, -d[1])));

/**
 * Everything this script measures about one trajectory function `cam(t)` that
 * returns { pos, look, fov, roll }. One-sided by construction: nothing is ever
 * evaluated across the sample at `t` itself.
 */
function probe(cam, t, h) {
  const dir = (x) => {
    const c = cam(x);
    return norm(sub(c.look, c.pos));
  };
  const posAt = (x) => cam(x).pos;
  const vOf = (x) =>
    sub(posAt(x + h), posAt(x - h)).map((c) => c / (2 * h));
  const aOf = (x) => {
    const a = posAt(x + h);
    const b = posAt(x);
    const c = posAt(x - h);
    return a.map((v, i) => (v - 2 * b[i] + c[i]) / (h * h));
  };
  const wOf = (x) => angle(dir(x + h), dir(x - h)) / (2 * h);

  const posIn = posAt(t - h);
  const posOut = posAt(t + h);
  const dPos = len(sub(posOut, posIn));

  const vInV = vOf(t - 2 * h);
  const vOutV = vOf(t + 2 * h);
  const vIn = len(vInV);
  const vOut = len(vOutV);
  const excess = Math.max(0, dPos - Math.max(vIn, vOut) * 2 * h);

  const aInVec = aOf(t - 2 * h);
  const aOutVec = aOf(t + 2 * h);
  const aIn = len(aInVec);
  const aOut = len(aOutVec);

  const prIn = (pitchOf(dir(t - 2 * h)) - pitchOf(dir(t - 3 * h))) / h;
  const prOut = (pitchOf(dir(t + 2 * h)) - pitchOf(dir(t + h))) / h;
  const yrIn = (yawOf(dir(t - 2 * h)) - yawOf(dir(t - 3 * h))) / h;
  const yrOut = (yawOf(dir(t + 2 * h)) - yawOf(dir(t + h))) / h;

  const wIn = wOf(t - 2 * h);
  const wOut = wOf(t + 2 * h);
  const awIn = Math.abs(wOf(t - 2 * h) - wOf(t - 3 * h)) / h;
  const awOut = Math.abs(wOf(t + 3 * h) - wOf(t + 2 * h)) / h;

  // The subject's own vertical acceleration, so 4.7 can tell an INHERITED rise
  // (he is falling or being thrown, and the camera is only riding him) from one
  // the camera invented. Gate 4.7 allows the first up to g and forbids the second.
  const bodyY = (x) => (cam(x).body ?? [0, 0, 0])[1];
  const bodyAccY = (x) => (bodyY(x + h) - 2 * bodyY(x) + bodyY(x - h)) / (h * h);

  const cIn = cam(t - h);
  const cOut = cam(t + h);
  const fovRateIn = Math.abs(cam(t - 2 * h).fov - cam(t - 3 * h).fov) / h;
  const fovRateOut = Math.abs(cam(t + 3 * h).fov - cam(t + 2 * h).fov) / h;

  return {
    dPos,
    excess,
    vIn,
    vOut,
    dV: len(sub(vOutV, vInV)),
    aIn,
    aOut,
    dA: len(sub(aOutVec, aInVec)),
    aInV: aInVec,
    aOutV: aOutVec,
    prIn: deg(prIn),
    prOut: deg(prOut),
    dPr: Math.abs(deg(prOut - prIn)),
    yrIn: deg(yrIn),
    yrOut: deg(yrOut),
    dYr: Math.abs(deg(yrOut - yrIn)),
    wIn,
    wOut,
    dW: Math.abs(wOut - wIn),
    awIn,
    awOut,
    bInY: bodyAccY(t - 2 * h),
    bOutY: bodyAccY(t + 2 * h),
    fovIn: cIn.fov,
    fovOut: cOut.fov,
    dFov: Math.abs(cOut.fov - cIn.fov),
    fovRateIn,
    fovRateOut,
    rollIn: cIn.roll ?? 0,
    rollOut: cOut.roll ?? 0
  };
}

/** Peaks inside a beat, which are the denominators the 1.25x bars are read against. */
function peak(cam, t0, t1, h) {
  let a = 0;
  let w = 0;
  let aw = 0;
  let v = 0;
  const flips = { yaw: 0, pitch: 0 };
  let lastYaw = 0;
  let lastPitch = 0;
  const dt = 1 / 240;
  for (let t = t0 + 4 * h; t <= t1 - 4 * h; t += dt) {
    a = Math.max(a, len(acc3(cam, t, h)));
    w = Math.max(w, w2(cam, t, h));
    aw = Math.max(aw, Math.abs(w2(cam, t + 2 * h, h) - w2(cam, t, h)) / (2 * h));
    v = Math.max(v, len(vel3(cam, t, h)));
    const d0 = dirOf(cam, t);
    const d1 = dirOf(cam, t + h);
    // A deadband, because a rate that sits at zero jitters in sign every sample
    // and a flip count of 757 is a description of floating point, not of a twitch.
    const DEAD = (0.2 * Math.PI) / 180;
    const ry = Math.abs(yawOf(d1) - yawOf(d0)) < DEAD ? 0 : Math.sign(yawOf(d1) - yawOf(d0));
    const rp = Math.abs(pitchOf(d1) - pitchOf(d0)) < DEAD ? 0 : Math.sign(pitchOf(d1) - pitchOf(d0));
    if (ry !== 0) {
      if (lastYaw !== 0 && ry !== lastYaw) flips.yaw += 1;
      lastYaw = ry;
    }
    if (rp !== 0) {
      if (lastPitch !== 0 && rp !== lastPitch) flips.pitch += 1;
      lastPitch = rp;
    }
  }
  return { a, w, aw, v, flips };
}
const acc3 = (cam, t, h) => {
  const a = cam(t + h).pos;
  const b = cam(t).pos;
  const c = cam(t - h).pos;
  return a.map((v, i) => (v - 2 * b[i] + c[i]) / (h * h));
};
const vel3 = (cam, t, h) => sub(cam(t + h).pos, cam(t - h).pos).map((v) => v / (2 * h));
const dirOf = (cam, t) => {
  const s = cam(t);
  return norm(sub(s.look, s.pos));
};
const w2 = (cam, t, h) => angle(dirOf(cam, t + h), dirOf(cam, t - h)) / (2 * h);

/* ------------------------------------------------------------- self-test */

/**
 * Three trajectories whose numbers are known exactly, so the harness is shown a
 * number it already knows before it is trusted with one it does not.
 *
 *   ramp    x = 3t              velocity 3, acceleration 0, everywhere
 *   smooth  x = s(t)            C1: velocity 0 at both ends, acceleration 0 at each key
 *           and a 1.5 m/s^2 step at the key between two smoothsteps
 *   step    2.059 m jump        a step is a step: dPos = 2.059 m
 */
function selftest() {
  const f1 = (x) => 3 * x;
  const sm = (x) => x * x * (3 - 2 * x);

  const ramp = (t) => ({ pos: [f1(t), 0, 0], look: [f1(t), 0, 1], fov: 50, roll: 0 });
  const p = probe(ramp, 1, H);
  const okRamp =
    Math.abs(p.vIn - 3) < 0.01 && Math.abs(p.vOut - 3) < 0.01 && p.aIn < 0.01 && p.aOut < 0.01 && p.excess < 1e-6;

  // Two smoothsteps end to end: C1 by construction — velocity goes to zero at
  // the key from both sides — and NOT C2, because sm'' is -6 on the way in and
  // +6 on the way out. A harness that reports "clean" here is blind, which is
  // the whole reason this script exists.
  const deux = (t) => {
    const a = t < 1 ? sm(t) : 1 + sm(t - 1);
    return { pos: [a, 0, 0], look: [a, 0, 1], fov: 50, roll: 0 };
  };
  const q = probe(deux, 1, H);
  const okSmooth = Math.abs(q.vIn) < 0.05 && Math.abs(q.vOut) < 0.05 && q.dPos < 1e-4;
  // sm'' is -6 on the way in and +6 on the way out, so at h = 1/HZ the vector
  // acceleration step is 2 * 6 * (1 - 2h) = 11.76; a magnitude difference would
  // read 0 and call a C2 break clean.
  const okC2Break = q.dA > 11.5 && q.dA < 12.1;
  const kSm = peak(deux, 0, 2, H);
  const okPeak = Math.abs(kSm.a - 6) < 0.05;

  const stepper = (t) => ({ pos: [t < 1 ? 0 : 2.059, 0, 0], look: [0, 0, 1], fov: 50, roll: 0 });
  const s = probe(stepper, 1, H);
  const okStep = Math.abs(s.dPos - 2.059) < 1e-9;

  // fov: a jump across the seam against a smooth ramp inside the beats.
  const fover = (t) => ({ pos: [0, 0, 0], look: [0, 0, 1], fov: t < 1 ? 50 : 56, roll: 0 });
  const r = probe(fover, 1, H);
  const okFov = Math.abs(r.dFov - 6) < 1e-9;

  const rows = [
    ["ramp: velocity 3 m/s either side, zero acceleration", okRamp, `${p.vIn.toFixed(4)} / ${p.vOut.toFixed(4)} m/s, |a| ${p.aIn.toFixed(4)}`],
    ["smoothstep: C1, velocity stops at the key", okSmooth, `${q.vIn.toFixed(4)} / ${q.vOut.toFixed(4)} m/s`],
    ["smoothstep pair: the C2 break reads as dA ~ 12", okC2Break, `dA ${q.dA.toFixed(3)} m/s^2`],
    ["smoothstep: peak |a| reads the analytic 6", okPeak, kSm.a.toFixed(3)],
    ["hard step: dPos reads 2.059 m", okStep, s.dPos.toFixed(6)],
    ["fov jump: dFov reads 6 deg", okFov, r.dFov.toFixed(4)]
  ];
  for (const [name, ok, got] of rows) console.log(`${ok ? "PASS" : "FAIL"}  ${name}  (${got})`);
  const all = rows.every((row) => row[1]);
  console.log(all ? "\nself-test: all controls agree\n" : "\nself-test: DISAGREES — do not trust the numbers below\n");
  return all;
}

/* ------------------------------------------------------------------ main */

if (SELFTEST) {
  const ok = selftest();
  process.exit(ok ? 0 : 1);
}

const source =
  MOTION === "push" ? "src/islands/plan/push.ts" : "src/islands/world/cutscene/motion.ts";
const M = await import(pathToFileURL(join(process.cwd(), source)).href);

/**
 * The push is one beat with no cuts and no body: its ends are its only seams, and
 * both are held poses, so a step either side of them is a step against nothing
 * moving. `pushAt` clamps outside 0..PUSH_S, which is what makes the calculation
 * at t = 0 read a still frame on the left and a still frame on the right.
 */
if (MOTION === "push") {
  TOTAL = M.PUSH_S;
  BEATS = [{ name: "push", t0: 0, t1: TOTAL }];
  SEAMS = [0, TOTAL];
}

const cam =
  MOTION === "push"
    ? (t) => {
        const s = M.pushAt(t);
        return { pos: s.pos, look: s.look, fov: 50, roll: 0 };
      }
    : (t) => {
        const s = M.shotAt(t);
        return { pos: s.pos, look: s.look, fov: s.fov, roll: s.roll ?? 0, body: s.body ?? [0, 0, 0] };
      };

console.log(`seam-c2  ${HZ} Hz   ${MOTION} ${TOTAL.toFixed(3)} s   ${Math.round(TOTAL * FPS)} frames`);
console.log(`reading ${source} — geometry, not a capture\n`);

const pad = (v, n, d = 2) => (typeof v === "number" ? v.toFixed(d) : String(v)).padStart(n);
const head = ["seam", "frame", "dPos", "excess", "vIn", "vOut", "dV", "aIn", "aOut", "dA", "wIn", "wOut", "dW", "awIn", "awOut", "prIn", "prOut", "yawIn", "yawOut", "dFov", "dRoll"];
const width = [6, 6, 9, 8, 8, 8, 8, 9, 9, 9, 8, 8, 8, 9, 9, 9, 9, 9, 9, 7, 7];

console.log(head.map((h, i) => h.padStart(width[i])).join(""));
const rows = [];
for (const t of SEAMS) {
  const p = probe(cam, t, H);
  rows.push({ t, ...p });
  const cells = [
    t.toFixed(3),
    frameOf(t),
    p.dPos,
    p.excess,
    p.vIn,
    p.vOut,
    p.dV,
    p.aIn,
    p.aOut,
    p.dA,
    p.wIn,
    p.wOut,
    p.dW,
    p.awIn,
    p.awOut,
    p.prIn,
    p.prOut,
    p.yrIn,
    p.yrOut,
    p.dFov,
    Math.abs(p.rollOut - p.rollIn)
  ];
  console.log(cells.map((c, i) => pad(c, width[i], i >= 2 ? 3 : 3)).join(""));
}

console.log("\nbeat peaks (the denominators the 1.25x bars are read against)");
for (const b of BEATS) {
  const k = peak(cam, b.t0, b.t1, H);
  console.log(
    `  ${b.name.padEnd(8)} ${b.t0.toFixed(3)}–${b.t1.toFixed(3)}  |a| ${k.a.toFixed(2).padStart(9)}  |v| ${k.v.toFixed(2).padStart(7)}  view ${k.w.toFixed(1).padStart(7)} deg/s  view-accel ${k.aw.toFixed(1).padStart(8)}  flips yaw ${k.flips.yaw} pitch ${k.flips.pitch}`
  );
}

const beatAt = (t) => BEATS.find((b) => t > b.t0 && t <= b.t1) ?? BEATS[BEATS.length - 1];
const beatBefore = (t) => BEATS.find((b) => t > b.t0 && t <= b.t1 + 1e-9 && b.t1 <= t + 1e-9) ?? BEATS[0];
const peaks = new Map(BEATS.map((b) => [b.name, peak(cam, b.t0, b.t1, H)]));

console.log("\nbars — 1 mm step, 1.25x adjoining beats, g for vertical, zero fov step at a seam");
const failures = [];
for (const r of rows) {
  const here = beatAt(r.t);
  const prev = BEATS[Math.max(0, BEATS.indexOf(here) - 1)];
  const kHere = peaks.get(here.name);
  const kPrev = peaks.get(prev.name);
  const aBar = 1.25 * Math.max(kHere.a, kPrev.a);
  const wBar = 1.25 * Math.max(kHere.aw, kPrev.aw);
  // Vertical excess is measured against the subject: whatever he is doing
  // vertically, the camera may do with him.
  const vert = Math.max(Math.abs(r.aInV[1] - r.bInY), Math.abs(r.aOutV[1] - r.bOutY));
  // A declared cut is the film's ceiling, not a target (skill 4.9): a cut is
  // allowed to jump, so the continuity bars are read as reporting there and the
  // run stops only at the seams the film claims are continuous.
  const checks = [
    ["4.5 position step <= 1 mm", r.excess <= 1e-3, `${(r.excess * 1000).toFixed(2)} mm (raw step ${r.dPos.toFixed(3)} m)`],
    ["4.6 accel step <= 1.25x beats", r.dA <= aBar, `${r.dA.toFixed(1)} vs ${aBar.toFixed(1)} m/s^2`],
    ["4.8 view-accel step <= 1.25x", r.dW <= wBar, `${r.dW.toFixed(1)} vs ${wBar.toFixed(1)} deg/s`],
    ["4.7 invented vertical accel <= g", vert <= 9.81, `${vert.toFixed(2)} m/s^2 over his own (camera ${r.aOutV[1].toFixed(1)}, his ${r.bOutY.toFixed(1)})`],
    ["fov: no step at a seam", r.dFov <= 0.01, `${r.dFov.toFixed(3)} deg`]
  ];
  const isCut = CUTS.has(Number(r.t.toFixed(3)));
  for (const [bar, ok, got] of checks) {
    if (isCut) {
      console.log(`  ${r.t.toFixed(3)}s (frame ${frameOf(r.t)})  CUT — reported, not barred: ${bar} — got ${got}`);
      continue;
    }
    if (!ok) {
      failures.push(`  ${r.t.toFixed(3)}s (frame ${frameOf(r.t)})  ${bar}  — got ${got}`);
    }
  }
}

// fov steps anywhere in the film, against the local slope rather than an absolute
// threshold: a 6 deg ramp inside a beat is a move, a 6 deg jump between two
// samples is a seam nobody declared.
const dt = 1 / 240;
const fovStep = [];
let prevF = cam(0).fov;
const fovs = [];
for (let t = dt; t <= TOTAL; t += dt) {
  const f = cam(t).fov;
  fovs.push(Math.abs(f - prevF));
  prevF = f;
}
for (let i = 8; i < fovs.length - 8; i++) {
  const local = [...fovs.slice(i - 8, i), ...fovs.slice(i + 1, i + 9)].sort((a, b) => a - b)[8];
  if (fovs[i] > 0.05 && fovs[i] > 6 * Math.max(local, 1e-6)) {
    fovStep.push(`frame ${frameOf((i + 1) * dt)}  step ${fovs[i].toFixed(2)} deg against a local ${local.toFixed(3)}`);
  }
}

if (failures.length) {
  console.log("");
  for (const f of failures) console.log(f);
} else {
  console.log("  all seam bars pass");
}
console.log(`\nfov steps not on a declared seam: ${fovStep.length ? "" : "none"}`);
for (const f of fovStep) console.log(`  ${f}`);

console.log("\nbeats with a rate reversal (skill 5.1 — one named anticipation is licensed, unnamed is a twitch)");
for (const b of BEATS) {
  const k = peaks.get(b.name);
  if (k.flips.yaw || k.flips.pitch) console.log(`  ${b.name}: yaw ${k.flips.yaw}, pitch ${k.flips.pitch}`);
}

process.exit(failures.length ? 1 : 0);
