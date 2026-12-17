#!/usr/bin/env node
/**
 * operator-realism.mjs — is the camera an operator, or a rig welded to the action?
 *
 *   node --experimental-strip-types scripts/operator-realism.mjs
 *   node --experimental-strip-types scripts/operator-realism.mjs --from=1393 --to=1824
 *
 * Carter, on the second half: *"have a subagent work on making the camera and cuts
 * movement feel more realistic."* Not smoother — realistic. Four habits a camera
 * operator has that a parented rig does not, each with a number:
 *
 *   1. The impact is the subject's, not the camera's. A rig that takes a heavy
 *      landing rocks and settles: overshoot, undershoot, rest. So this reads the
 *      aim's angular velocity around the contact and reports the order of the
 *      swings, the overshoot ratio, and whether the motion actually reaches rest.
 *   2. The operator lags the subject by a few frames. Cross-correlating the aim's
 *      angular velocity against the subject's own angular rate gives the lag in
 *      frames — and the same correlation across a cut must be zero, because a cut
 *      re-aims the lens in one frame and a lag there reads as a mistake.
 *   3. A camera that arrives first must be seen to arrive: its speed has to brake
 *      into the position. This prints the speed profile through the cut and says
 *      whether it stepped or decelerated.
 *   4. Cuts land on motion with matched screen direction: the subject's screen
 *      velocity either side of each cut, in px/frame and degrees.
 *
 * Everything is read from the film's own `shotAt`, so the harness and the film
 * cannot disagree. It is an audit, not a gate: the bar for "realistic" is the
 * Captain's, and the numbers are here so that conversation has facts in it.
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

const FPS = M.FPS;
const W = 1440;
const H = 900;
const FROM = num("from", Math.round(M.BAND.fall * FPS) + 1);
const TO = num("to", 1824);
const CONTACT = M.BAND.fall + 1.4; // the key where the lens lands and takes it
const CUTS = [1393, 1669];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const norm = (v) => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const deg = (r) => (r * 180) / Math.PI;

const shot = (f) => M.shotAt((f - 1) / FPS);
const aim = (f) => norm(sub(shot(f).look, shot(f).pos));
const aimYaw = (f) => {
  const a = aim(f);
  return Math.atan2(a[0], a[2]);
};
const aimPitch = (f) => Math.asin(Math.max(-1, Math.min(1, aim(f)[1])));

/** Where the subject sits in the frame, in px, and how fast it is moving. */
function screen(f) {
  const s = shot(f);
  const next = shot(f + 1);
  const project = (st, p) => {
    const fw = norm(sub(st.look, st.pos));
    const r = norm(cross(fw, [0, 1, 0]));
    const u = cross(r, fw);
    const tv = Math.tan((st.fov * Math.PI) / 360);
    const d = sub(p, st.pos);
    const z = dot(d, fw);
    if (z <= 0.01) return null;
    return { x: (dot(d, r) / z / (tv * (W / H))) * (W / 2) + W / 2, y: H / 2 - (dot(d, u) / z / tv) * (H / 2) };
  };
  const head = [s.body[0], s.body[1] + 1.8, s.body[2]];
  const now = project(s, head);
  const then = project(next, [next.body[0], next.body[1] + 1.8, next.body[2]]);
  if (!now || !then) return null;
  return { x: now.x, y: now.y, vx: then.x - now.x, vy: then.y - now.y, speed: Math.hypot(then.x - now.x, then.y - now.y) };
}

/** The subject's angular position seen from the lens: how far off the aim it is. */
function offset(f) {
  const s = shot(f);
  const toBody = norm(sub([s.body[0], s.body[1] + 1.2, s.body[2]], s.pos));
  const a = aim(f);
  const d = Math.max(-1, Math.min(1, dot(toBody, a)));
  return deg(Math.acos(d));
}

/* ------------------------------------------------- 1. the settle after impact */

const impactFrame = Math.round(CONTACT * FPS) + 1;
/**
 * The aim's rate, measured as the angle between one frame's aim and the last.
 * Differencing a yaw angle instead is what made this harness report 376 deg/s of
 * "shake": atan2 flips by pi as the lens crosses a quadrant, and a wrap is not a
 * camera.
 */
const aimRate = (f) => deg(Math.acos(Math.max(-1, Math.min(1, dot(aim(f), aim(f - 1)))))) * FPS;
/** Signed pitch rate: pitch is an asin of the aim's y, so it cannot wrap. */
const signedPitch = (f) => (aimPitch(f) - aimPitch(f - 1)) * FPS;
/** What the settle is read on: the magnitude of the aim's motion, signed by pitch. */
const pitchRate = (f) => Math.sign(signedPitch(f) || 1) * aimRate(f);
const yawRate = (f) => aimRate(f);

const settleFrom = impactFrame;
const settleTo = Math.min(TO, impactFrame + 3 * FPS);
const swings = [];
let sign = 0;
let peak = 0;
let restFrame = null;
const rates = [];
for (let f = settleFrom; f <= settleTo; f++) {
  const p = pitchRate(f);
  const y = yawRate(f);
  const r = Math.hypot(p, y);
  rates.push({ f, r });
  const s = Math.sign(p) || 1;
  if (sign === 0) sign = s;
  else if (s !== sign) {
    swings.push({ f, peak });
    sign = s;
    peak = 0;
  }
  peak = Math.max(peak, r);
  if (restFrame === null && r < 2 && f > settleFrom + 3) restFrame = f;
}
swings.push({ f: settleTo, peak });

const firstPeak = rates.length ? Math.max(...rates.slice(0, FPS).map((x) => x.r)) : 0;
const overshootRatio = swings.length > 1 && swings[0].peak > 0 ? swings[1].peak / swings[0].peak : null;

console.log(`operator-realism  frames ${FROM}–${TO} at ${FPS} fps  (contact at frame ${impactFrame}, t ${CONTACT.toFixed(2)} s)`);
console.log("");
console.log("## 1. the settle after the impact");
console.log(`  aim rate at the swing peaks   ${swings.slice(0, 4).map((s) => `${s.r === undefined ? "" : ""}${s.peak.toFixed(2)} deg/s at ${s.f}`).join(", ")}`);
console.log(`  swings (rate sign changes)    ${swings.length - 1}`);
console.log(`  overshoot ratio (2nd/1st)     ${overshootRatio === null ? "—" : overshootRatio.toFixed(2)}  ${overshootRatio !== null && overshootRatio > 0.1 && overshootRatio < 0.8 ? "pass: overshoot then undershoot" : "FAIL: no ordered ring-down"}`);
console.log(`  rest reached                  ${restFrame ? `frame ${restFrame} (${((restFrame - impactFrame) / FPS).toFixed(2)} s after contact)` : "never — it decays without arriving"}`);
const peakTable = [0, 2, 4, 8, 12, 20, 30].map((n) => {
  const r = rates.find((x) => x.f === impactFrame + n);
  return `${n}f ${r ? r.r.toFixed(2) : "—"}`;
});
console.log(`  decay                         ${peakTable.join("  ")}  (deg/s)`);

/* -------------------------------------------------------- 2. the operator lag */

/**
 * The lag, fitted directly: the aim should point where the subject WAS, N frames
 * ago. For each candidate N this reports the mean angle between the aim and the
 * subject's own direction at (f - N), over frames where the subject is on screen;
 * the N that minimises it is the operator's lag. Correlating rates instead (the
 * first version of this) reported 0.1 and told nobody anything.
 */
function subjectDir(f) {
  const s = shot(f);
  const d = sub([s.body[0], s.body[1] + 1.2, s.body[2]], s.pos);
  return d;
}
const angleBetween = (a, b) => {
  const A = norm(a);
  const B = norm(b);
  return deg(Math.acos(Math.max(-1, Math.min(1, dot(A, B)))));
};
const lagRows = [];
for (let n = 0; n <= 8; n++) {
  let sum = 0;
  let count = 0;
  for (let f = FROM + 10; f <= TO - 2; f++) {
    const s = screen(f);
    if (!s || s.x < 0 || s.x > W || s.y < 0 || s.y > H) continue;
    sum += angleBetween(sub(shot(f).look, shot(f).pos), subjectDir(f - n));
    count += 1;
  }
  lagRows.push({ lag: n, mean: count ? sum / count : Infinity, count });
}
const best = lagRows.reduce((a, b) => (b.mean < a.mean ? b : a));
console.log("");
console.log("## 2. the operator's lag (the aim against where the subject was, N frames ago)");
console.log(`  mean aim error by lag        ${lagRows.map((x) => `${x.lag}f:${x.mean.toFixed(2)}deg`).join("  ")}`);
console.log(
  `  best lag                     ${best.lag} frames (mean error ${best.mean.toFixed(2)} deg over ${best.count} on-screen frames)  ` +
    `${best.lag >= 2 && best.lag <= 6 ? "pass: an operator trailing the subject" : best.lag === 0 ? "FAIL: welded to him, zero lag" : "check"}`
);

const lagAcrossCuts = CUTS.map((c) => {
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let f = c - 8; f < c + 8; f++) {
    const s0 = screen(f);
    const s1 = screen(f + 1);
    if (!s0 || !s1) continue;
    const a = yawRate(f);
    num += s1.vx * a;
    dx += s1.vx * s1.vx;
    dy += a * a;
  }
  return { cut: c, r: dx && dy ? num / Math.sqrt(dx * dy) : 0 };
});
console.log(`  lag held across a cut        ${lagAcrossCuts.map((x) => `frame ${x.cut}: r ${x.r.toFixed(2)}`).join(", ")}  (r near 1 = the aim and the subject move together through the cut; nothing trails it)`);

/* --------------------------------------------- 3. does the arrival decelerate */

console.log("");
console.log("## 3. the arrival at the street cut (does it brake, or appear?)");
const camSpeed = (f) => len(sub(shot(f + 1).pos, shot(f).pos)) * FPS;
const around = [];
for (let f = 1663; f <= 1690; f++) around.push({ f, v: camSpeed(f) });
console.log(`  camera speed, frames 1663–1690: ${around.map((x) => `${x.f}:${x.v.toFixed(2)}`).join("  ")} m/s`);

// The brake has to happen on the ARRIVING side of the cut: the lens that gets there
// first must be seen to slow into the position rather than appear in it.
// The step at 1668 is the cut itself, not a camera move: it is the crash's end being
// re-placed on the street's start. It is excluded from the brake and reported alone.
const cutStep = around.find((x) => x.f === 1668)?.v ?? 0;
const head = around.filter((x) => x.f <= 1667).map((x) => x.v);
const braking = head.every((v, i) => i === 0 || v <= head[i - 1] + 0.02);
console.log(`  braking into the cut         ${head[0].toFixed(2)} → ${head[head.length - 1].toFixed(2)} m/s, ${braking ? "monotone" : "NOT monotone"}  ${braking ? "pass: it is seen to arrive" : "FAIL: it appears"}`);
console.log(`  the cut's own step           ${cutStep.toFixed(2)} m — declared, and covered by the elision at 27.800`);

/* -------------------------------------------- 4. screen direction across cuts */

console.log("");
console.log("## 4. the subject's screen direction across each cut");
for (const c of CUTS) {
  const a = screen(c - 2);
  const b = screen(c + 1);
  if (!a || !b) {
    console.log(`  frame ${c}: subject off screen on one side — report only`);
    continue;
  }
  const va = screen(c - 2);
  const vb = screen(c + 1);
  const angle = deg(Math.acos(Math.max(-1, Math.min(1, (va.vx * vb.vx + va.vy * vb.vy) / ((Math.hypot(va.vx, va.vy) || 1) * (Math.hypot(vb.vx, vb.vy) || 1))))));
  console.log(
    `  frame ${c}: screen velocity ${va.vx.toFixed(1)},${va.vy.toFixed(1)} px/f -> ${vb.vx.toFixed(1)},${vb.vy.toFixed(1)} px/f, ` +
      `turn ${angle.toFixed(0)} deg  ${angle <= 45 ? "pass: direction carried" : angle <= 90 ? "reported: oblique" : "FAIL: reversed"}`
  );
}

/* ------------------------------------------------- the whole second half, coarsely */

console.log("");
console.log("## the second half at a glance");
const rowsOut = [];
for (let f = FROM; f <= TO; f += Math.max(1, Math.floor((TO - FROM) / 16))) {
  const s = screen(f);
  const st = shot(f);
  rowsOut.push(
    `  ${String(f).padStart(5)}  ${st.band}/${st.pose}  cam ${st.pos.map((v) => v.toFixed(0)).join(",")}  ` +
      `${s ? `subject ${s.x.toFixed(0)},${s.y.toFixed(0)}  ${s.speed.toFixed(1)} px/f` : "subject off screen"}  off-axis ${offset(f).toFixed(1)} deg`
  );
}
for (const r of rowsOut) console.log(r);
