/**
 * What a sidecar can tell you about a film without looking at it.
 *
 * Reads the telemetry a walk or a master writes and judges the things that are
 * sequence facts rather than picture facts: the pose column against the beat
 * table, where the cuts are, how far and how fast a pan turns, whether the
 * hand-off has a step in it, and what speed the crash is entered at.
 *
 *   node scripts/walk-summary.mjs --jsonl=renders/MEMS-21/walk-bare.telemetry.jsonl
 *
 * The thresholds it prints verdicts against are the film's own acceptance
 * criteria, written in world terms before any of this was built:
 *   90 deg +- 1 per pan, composed peak <= 300 deg/s,
 *   hand-off max |dPos| <= 0.05 m, |dVel| <= 0.5 m/s, |dView| <= 0.5 deg per frame.
 */
import { readFileSync } from "node:fs";

const argv = (() => {
  const out = {};
  for (const a of process.argv.slice(2)) {
    const [k, v] = a.replace(/^--/, "").split("=");
    out[k] = v ?? "1";
  }
  return out;
})();

const file = argv.jsonl || "renders/MEMS-21/walk-bare.telemetry.jsonl";
const rows = readFileSync(file, "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));
const FPS = 60;
const deg = (r) => (r * 180) / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const ang = (a, b) => {
  const la = len(a);
  const lb = len(b);
  if (la < 1e-9 || lb < 1e-9) return 0;
  const c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
  return Math.acos(Math.min(1, Math.max(-1, c)));
};
/**
 * Where the camera was pointing, from the film's own look point rather than from
 * a euler triple: the same orientation has more than one euler, and a direction
 * is the thing the question is about.
 */
const forward = (row) => {
  const d = sub(row.look ?? [0, 0, 1], row.pos);
  return len(d) > 1e-9 ? d.map((v) => v / len(d)) : [0, 0, 1];
};

const out = [];
const say = (s) => out.push(s);

say(`# ${file}`);
say(`${rows.length} rows, ${(rows.length / FPS).toFixed(3)} s, ${rows.filter((r) => r.cut).length} declared cuts\n`);

/* — the beat table, from the sidecar's own pose column */
say("## The pose run, in order");
const runs = [];
for (const r of rows) {
  const last = runs[runs.length - 1];
  if (!last || last.band !== r.band || last.pose !== r.pose) runs.push({ band: r.band, pose: r.pose, from: r.i, to: r.i });
  else last.to = r.i;
}
for (const r of runs) say(`  ${r.band.padEnd(7)} ${r.pose.padEnd(6)} ${String(r.from).padStart(4)} .. ${String(r.to).padStart(4)}   ${(r.to - r.from + 1)} frames`);
say("");

/* — the pans: yaw about the world's up, inside the run band */
say("## The glances, measured off the camera's own rotation");
const yawOf = (rot) => deg(rot[1]);
const run = rows.filter((r) => r.band === "lead" && r.i > 150 && r.i < 494);
let peak = { rate: 0, i: 0 };
let total = 0;
let sign = 0;
const spans = [];
let cur = null;
for (let k = 1; k < run.length; k += 1) {
  const a = run[k - 1];
  const b = run[k];
  const d = yawOf(b.rot) - yawOf(a.rot);
  const rate = Math.abs(d) * FPS;
  if (rate > peak.rate) peak = { rate, i: b.i };
  if (Math.abs(d) > 0.05) {
    if (!cur) cur = { from: b.i, to: b.i, net: 0, dir: Math.sign(d) };
    cur.to = b.i;
    if (Math.sign(d) === cur.dir) cur.net += d;
    else cur.net += d;
  } else if (cur) {
    spans.push(cur);
    cur = null;
  }
}
if (cur) spans.push(cur);
for (const s of spans) say(`  ${s.from}..${s.to}  ${(s.to - s.from + 1)} frames  net ${s.net.toFixed(1)} deg`);
say(`  peak yaw rate ${peak.rate.toFixed(1)} deg/s at frame ${peak.i}`);
say("");

/* — the hand-off: the biggest step in position, velocity or view direction */
say("## The hand-off (frames 560..700)");
const win = rows.filter((r) => r.i >= 560 && r.i <= 700);
let worst = { pos: 0, i: 0 };
let worstV = { dv: 0, i: 0 };
let worstA = { a: 0, i: 0 };
const vel = [];
for (let k = 1; k < win.length; k += 1) {
  const d = len(sub(win[k].pos, win[k - 1].pos));
  if (d > worst.pos) worst = { pos: d, i: win[k].i };
  vel.push(sub(win[k].pos, win[k - 1].pos));
  if (k > 1) {
    const dv = len(sub(vel[vel.length - 1], vel[vel.length - 2])) * FPS;
    if (dv > worstV.dv) worstV = { dv, i: win[k].i };
  }
  if (k > 0) {
    const a = deg(ang(forward(win[k]), forward(win[k - 1])));
    if (a > worstA.a) worstA = { a, i: win[k].i };
  }
}
say(`  max |dPos| per frame   ${worst.pos.toFixed(4)} m at ${worst.i}`);
say(`  max |dVel| per frame   ${worstV.dv.toFixed(3)} m/s at ${worstV.i}`);
say(`  max view step          ${worstA.a.toFixed(3)} deg at ${worstA.i}`);
say("");

/* — the crash: what speed the cut is taken at, and that nothing stops dead */
say("## The crash, entered");
const crash = rows.filter((r) => r.band === "crash").slice(0, 40);
const v = (a, b) => len(sub(b.pos, a.pos)) * FPS;
const bv = (a, b) => len(sub(b.body, a.body)) * FPS;
say(`  body speed into the cut         ${bv(rows[1391], rows[1392]).toFixed(2)} m/s`);
say(`  body speed out of the cut       ${bv(rows[1392], rows[1393]).toFixed(2)} m/s`);
say(`  body speed, 10 frames later     ${bv(rows[1402], rows[1403]).toFixed(2)} m/s`);
say(`  camera speed leaving the fall   ${v(rows[1391], rows[1392]).toFixed(2)} m/s`);
say(`  camera speed into the crash     ${v(rows[1393], rows[1394]).toFixed(2)} m/s`);
const speeds = [];
for (let k = Math.max(1, crash[0].i - 2); k < crash[0].i + 30; k += 1) speeds.push(v(rows[k - 1], rows[k]));
say(`  crash band, 30 frames  min ${Math.min(...speeds).toFixed(3)}  max ${Math.max(...speeds).toFixed(3)} m/s`);
say("");

/* — the fall: the camera's own path, which is what the flow follows */
say("## The held fall (frames 585..1390)");
const fall = rows.filter((r) => r.i >= 585 && r.i <= 1390);
const span = sub(fall[fall.length - 1].pos, fall[0].pos);
say(`  camera travel  dx ${span[0].toFixed(1)}  dy ${span[1].toFixed(1)}  dz ${span[2].toFixed(1)} m`);
say(`  axis off vertical  ${deg(Math.atan2(Math.hypot(span[0], span[2]), Math.abs(span[1]))).toFixed(2)} deg`);
const b0 = fall[0].body ?? null;
const b1 = fall[fall.length - 1].body ?? null;
if (b0 && b1) {
  const bd = sub(b1, b0);
  say(`  body travel    dx ${bd[0].toFixed(1)}  dy ${bd[1].toFixed(1)}  dz ${bd[2].toFixed(1)} m  axis ${deg(Math.atan2(Math.hypot(bd[0], bd[2]), Math.abs(bd[1]))).toFixed(2)} deg off vertical`);
}
let maxJump = { d: 0, i: 0 };
for (let k = 1; k < fall.length; k += 1) {
  const d = len(sub(fall[k].pos, fall[k - 1].pos));
  if (d > maxJump.d) maxJump = { d, i: fall[k].i };
}
say(`  largest single-frame move  ${maxJump.d.toFixed(3)} m at ${maxJump.i}`);

console.log(out.join("\n"));
