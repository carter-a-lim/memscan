/**
 * The tip and the exit, measured — the two beats Carter asked for by shape.
 *
 *   node scripts/tip-and-exit.mjs
 *   node scripts/tip-and-exit.mjs --from=6.4 --to=12.4 --step=0.1
 *
 * Note one: the look-down belongs to the run. What that has to mean in numbers is
 * that the pitch is on its way down **while he still has forward speed**, and is
 * fully down before the release — not that the camera arrives and then leans. So
 * this prints, every tenth of a second, the pitch below horizontal, his forward
 * speed, and how far his last step has closed, and then reports the speed at the
 * moment the pitch crosses 30, 45 and 60 degrees.
 *
 * Note two: the exit is a horizontal move and a rotation, and he is already
 * falling before the rotation finishes. So this prints the translation split by
 * axis, the view's angular speed, and where his projected body sits in the frame,
 * and reports how much of the exit's travel is lateral, when the rotation is 90%
 * home, and how far he has fallen by the time he is first drawn.
 *
 * It also measures the joint: the per-frame step in view direction and in
 * position across the release, because "no pop" is a number or it is an opinion.
 */
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

register("./ts-resolve.mjs", import.meta.url);

const here = dirname(fileURLToPath(import.meta.url));
const url = (rel) => pathToFileURL(join(here, "..", rel)).href;

const M = await import(url("src/islands/world/cutscene/motion.ts"));

const argv = process.argv.slice(2);
const num = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) : fallback;
};
const FROM = num("from", 6.4);
const TO = num("to", 12.4);
const STEP = num("step", 0.1);
const FPS = M.FPS;

const deg = (r) => (r * 180) / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const norm = (v) => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dirOf = (shot) => norm(sub(shot.look, shot.pos));
/** Pitch below horizontal, positive down. */
const pitchOf = (shot) => deg(Math.asin(Math.max(-1, Math.min(1, -dirOf(shot)[1]))));

/* ----------------------------------------------------------------- the table */

console.log(`# tip and exit — frames ${(FROM * FPS).toFixed(0)}–${(TO * FPS).toFixed(0)}`);
console.log("   t     pitch   fwdSpeed  bodyZ    step   pose    camX    camY    camZ");
const rows = [];
for (let t = FROM; t <= TO + 1e-9; t += STEP) {
  const s = M.shotAt(t);
  const a = M.shotAt(t);
  const b = M.shotAt(Math.min(M.TOTAL_S, t + 1 / FPS));
  const fwd = (b.body[2] - a.body[2]) * FPS;
  const step = a.body[2] - (M.RUN.z0 + M.RUN.dist);
  rows.push({ t, pitch: pitchOf(s), fwd, step, pose: s.pose, pos: s.pos, look: s.look, body: s.body });
  console.log(
    `${t.toFixed(2).padStart(6)}  ${pitchOf(s).toFixed(1).padStart(6)}  ${fwd.toFixed(2).padStart(8)}  ` +
      `${s.body[2].toFixed(3).padStart(7)}  ${step.toFixed(3).padStart(6)}  ${s.pose.padEnd(6)}  ` +
      `${s.pos[0].toFixed(2).padStart(6)}  ${s.pos[1].toFixed(2).padStart(6)}  ${s.pos[2].toFixed(2).padStart(7)}`
  );
}

/* ------------------------------------------------------------- the crossing */

console.log("\n## the tip: pitch against his forward speed");
for (const target of [10, 30, 45, 60, 62]) {
  let hit = null;
  for (let t = FROM; t <= TO; t += 1 / 240) {
    if (pitchOf(M.shotAt(t)) >= target) {
      const a = M.shotAt(t);
      const b = M.shotAt(t + 1 / FPS);
      hit = { t, fwd: (b.body[2] - a.body[2]) * FPS };
      break;
    }
  }
  if (hit) console.log(`  pitch reaches ${String(target).padStart(2)} deg at ${hit.t.toFixed(3)} s, moving at ${hit.fwd.toFixed(2)} m/s`);
}
const release = 9.7;
let moving = 0;
let total = 0;
for (let t = 6.8; t <= 8.2; t += 1 / FPS) {
  const a = M.shotAt(t);
  const b = M.shotAt(t + 1 / FPS);
  const fwd = Math.abs((b.body[2] - a.body[2]) * FPS);
  total += 1;
  if (pitchOf(a) > 20 && fwd > 0.5) moving += 1;
}
console.log(`  looking more than 20 deg down while still moving faster than 0.5 m/s: ${((100 * moving) / total).toFixed(0)}% of the 6.80–8.20 ramp`);
console.log(`  pitch held to the release: ${pitchOf(M.shotAt(8.2)).toFixed(1)} deg at 8.20, ${pitchOf(M.shotAt(9.6)).toFixed(1)} deg at 9.60`);

/* ------------------------------------------------------------------ the exit */

console.log("\n## the exit: translation by axis, and the turn");
const PULL_S = 2.0;
const t0 = release;
const t1 = release + PULL_S + 0.4;
const path = [];
for (let t = t0; t <= t1; t += 1 / FPS) path.push({ t, ...M.shotAt(t) });
const start = path[0];
const end = path[path.length - 1];
const travel = sub(end.pos, start.pos);
const lateral = Math.abs(travel[0]);
const totalTravel = len(travel);
// How much of the move is done, per axis, at half way.
const half = path.find((p) => p.t >= t0 + (t1 - t0) / 2) ?? end;
const halfFrac = (i) => {
  const d = end.pos[i] - start.pos[i];
  return d === 0 ? 1 : (half.pos[i] - start.pos[i]) / d;
};
console.log(`  total translation ${totalTravel.toFixed(2)} m: x ${travel[0].toFixed(2)}, y ${travel[1].toFixed(2)}, z ${travel[2].toFixed(2)}`);
console.log(`  lateral share of the travel: ${((100 * lateral) / totalTravel).toFixed(0)}%`);
console.log(`  fraction of each axis done at half way: x ${(100 * halfFrac(0)).toFixed(0)}%, y ${(100 * halfFrac(1)).toFixed(0)}%, z ${(100 * halfFrac(2)).toFixed(0)}%`);
const angBetween = (p, q) => {
  const a = dirOf(p);
  const b = dirOf(q);
  return deg(Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))));
};
const sweptTotal = angBetween(start, end);
let turn90 = null;
for (const p of path) {
  if (turn90 === null && angBetween(start, p) >= 0.9 * sweptTotal) turn90 = p.t;
}
const swingPeak = Math.max(...path.map((p) => Math.abs(p.pos[0] - end.pos[0])));
console.log(`  the view sweeps ${sweptTotal.toFixed(1)} deg in total; lateral swing peaks ${swingPeak.toFixed(2)} m off the rig's line`);
console.log(`  rotation 90% home at ${turn90 === null ? "after the move" : `${turn90.toFixed(2)} s, ${(turn90 - t0).toFixed(2)} s into a ${(PULL_S).toFixed(2)} s move`}`);

/* where he is when he is first drawn, and the peak rates */

const basis = (shot) => {
  // Build the camera basis from the view direction, with no roll: enough for
  // "is he in the frame and how far off centre".
  const f = dirOf(shot);
  const up0 = [0, 1, 0];
  const right = norm([f[1] * up0[2] - f[2] * up0[1], f[2] * up0[0] - f[0] * up0[2], f[0] * up0[1] - f[1] * up0[0]]);
  const up = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
  return { right, up, f };
};
const W = 1440;
const H = 900;
const tanV = Math.tan((25 * Math.PI) / 180);
const tanH = tanV * (W / H);
const project = (shot, p) => {
  const { right, up, f } = basis(shot);
  const d = sub(p, shot.pos);
  const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
  if (z <= 0.05) return null;
  return [((d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / z / tanH) * 720, ((d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z / tanV) * 450];
};

let first = null;
let maxRate = 0;
let maxStep = 0;
let maxShift = 0;
for (let i = 0; i < path.length; i += 1) {
  const p = path[i];
  if (first === null && p.pose !== "hide") first = p;
  if (i > 0) {
    const q = path[i - 1];
    const a = dirOf(q);
    const b = dirOf(p);
    const ang = deg(Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))));
    maxRate = Math.max(maxRate, ang * FPS);
    maxStep = Math.max(maxStep, ang);
    // Screen shift of a fixed world point on the wall, 20 m ahead of the release.
    const fixed = [start.pos[0], start.pos[1] - 4, start.pos[2] + 20];
    const s0 = project(q, fixed);
    const s1 = project(p, fixed);
    if (s0 && s1 && Math.abs(s0[0]) < 700 && Math.abs(s0[1]) < 440) maxShift = Math.max(maxShift, Math.hypot(s1[0] - s0[0], s1[1] - s0[1]));
  }
}
const mid = path.find((p) => p.t >= t0 + PULL_S / 2) ?? end;
const midOff = project(mid, mid.body);
const firstBody = first ? first.body : null;
console.log(`  he is drawn from ${first ? first.t.toFixed(3) : "never"} s, ${firstBody ? (firstBody[1]).toFixed(2) : ""} m above the deck at that instant`);
console.log(`  half way (${mid.t.toFixed(2)} s): he has fallen ${(mid.body[1] - 0.3).toFixed(1)} m, camera ${(mid.pos[1] - mid.body[1]).toFixed(1)} m above him, on screen at ${midOff ? `(${midOff[0].toFixed(0)}, ${midOff[1].toFixed(0)}) px from centre of a 720x450 half-frame` : "off frame"}`);
for (const p of path.filter((_, i) => i % 6 === 0)) {
  const o = project(p, p.body);
  console.log(`    ${p.t.toFixed(2)}  camera ${(p.pos[1] - p.body[1]).toFixed(1)} m above him, ${Math.abs(p.pos[0] - p.body[0]).toFixed(1)} m to his side, ${(p.pos[2] - p.body[2]).toFixed(1)} m off his depth -> screen ${o ? `(${o[0].toFixed(0)}, ${o[1].toFixed(0)})` : "off frame"}`);
}
console.log(`  peak turn ${maxRate.toFixed(0)} deg/s, worst frame step ${maxStep.toFixed(2)} deg, worst screen shift of a fixed point ${maxShift.toFixed(1)} px/frame`);

/* --------------------------------------------------------------- the joint */

let worstPos = 0;
let worstPosAt = 0;
for (let t = release - 0.5; t < release + 2.2; t += 1 / FPS) {
  const a = M.shotAt(t);
  const b = M.shotAt(t + 1 / FPS);
  const d = len(sub(b.pos, a.pos));
  if (d > worstPos) {
    worstPos = d;
    worstPosAt = t;
  }
}
console.log(`\n## the joint: worst position step ${worstPos.toFixed(3)} m/frame (${(worstPos * FPS).toFixed(2)} m/s) at ${worstPosAt.toFixed(3)} s`);
const ring = [9.66, 9.7, 9.74, 10.7, 11.66, 11.7, 11.74].filter((t) => t <= M.TOTAL_S);
const ringBody = ring.map((t) => M.shotAt(t).body[1]);
console.log(`  his height across the release: ${ring.map((t, i) => `${t.toFixed(2)}:${ringBody[i].toFixed(2)}`).join("  ")}`);
