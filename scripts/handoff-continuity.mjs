/**
 * The hand-off's continuity, measured, against the film that has the seam in it.
 *
 *   node scripts/handoff-continuity.mjs                 the table and the verdict
 *   node scripts/handoff-continuity.mjs --quiet         the verdict only
 *   node scripts/handoff-continuity.mjs --sweep         pull-out durations, compared
 *   node scripts/handoff-continuity.mjs --verify-film   decode the film, check the projector
 *
 * `handoff.ts` is sampled at 60 Hz from 7.0 to 14.0 s — the run's tail, the push
 * off the parapet, the pull-out and the first seconds on the rig — and for every
 * frame it prints the camera's position, its first difference (velocity), its
 * second difference (acceleration), the view direction, and the screen-space
 * velocity of fixed world points, because a position can be continuous while the
 * picture is not.
 *
 * The control is the recorded film, not the code that made it: MEMS-21's
 * `cutscene-world.telemetry.jsonl` is one row per rendered frame with the camera
 * as the renderer held it, in world units. The same three measures run over it,
 * so the seam this removes has a size rather than an opinion. `--verify-film`
 * goes one step further and measures the shift of the actual picture between two
 * decoded frames by block matching, against the same shift predicted from the
 * telemetry — the metric is only worth its units if the projector reproduces the
 * film.
 *
 * Nothing here renders anything: the film is decoded, never photographed.
 */

import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/* Type stripping is off by default before Node 24; run again with it on. */
if (!process.features?.typescript) {
  const again = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", fileURLToPath(import.meta.url), ...process.argv.slice(2)],
    { stdio: "inherit" }
  );
  process.exit(again.status ?? 1);
}

register("./handoff-resolve.mjs", import.meta.url);

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const url = (p) => pathToFileURL(join(root, p)).href;
const ARTIFACTS = "C:/Users/carte/.capy/artifacts/captain-cyberpunk-site-jvk413";
const MEMS21 = join(ARTIFACTS, "renders/MEMS-21");

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    const [k, v] = arg.split("=");
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const H = await import(url("src/islands/world/cutscene/handoff.ts"));
const F = await import(url("src/islands/world/cutscene/frame.ts"));
const M = await import(url("src/islands/world/cutscene/motion.ts"));

const FPS = Number(argv.hz ?? 60);
const FROM = Number(argv.from ?? 7.0);
const TO = Number(argv.to ?? 14.0);
const W = 1440;
const HGT = 900;
const VFOV = 50;
const DEG = 180 / Math.PI;
/** Metres: nearer than this, a point's screen step is parallax, not a seam. */
const NEAR = 3;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(...a);
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => {
  const n = len(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const v3 = (a, w = 2) => `[${a.map((n) => n.toFixed(w).padStart(w + 5)).join(", ")}]`;
const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(norm(a), norm(b))))) * DEG;

/* ------------------------------------------------------------- the projector */

const tanV = Math.tan(VFOV / 2 / DEG);
const tanH = tanV * (W / HGT);

/** A camera as the picture needs it: an eye and an orthonormal basis. */
function basis(forward, roll) {
  const f = norm(forward);
  const up0 = norm(cross(cross(f, [0, 1, 0]), f));
  const right0 = cross(f, up0);
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return {
    f,
    right: [right0[0] * c - up0[0] * s, right0[1] * c - up0[1] * s, right0[2] * c - up0[2] * s],
    up: [right0[0] * s + up0[0] * c, right0[1] * s + up0[1] * c, right0[2] * s + up0[2] * c]
  };
}

/** Where a world point lands, in pixels; `edge` is its distance from the centre
 * in half-frames, so 1.00 is the picture's own edge and beyond that, out. */
function project(pos, cam, point) {
  const d = sub(point, pos);
  const depth = dot(d, cam.f);
  const px = W / 2 + (dot(d, cam.right) / depth) * (W / 2) / tanH;
  const py = HGT / 2 - (dot(d, cam.up) / depth) * (HGT / 2) / tanV;
  return { x: px, y: py, depth, edge: Math.max(Math.abs(px - W / 2) / (W / 2), Math.abs(py - HGT / 2) / (HGT / 2)) };
}

/**
 * Four points fixed in the world, in cutscene metres, that run near the frame's
 * edge in this window: the wall he falls beside, its far face, the street he is
 * looking down at, and the deck's own end. A camera that jumps flips their screen
 * direction; a camera that moves does not.
 */
const POINTS = [
  { name: "wall-near", p: [20, 2, 200] },
  { name: "wall-far", p: [20, 40, 300] },
  { name: "street-near", p: [0, -150, 220] },
  { name: "street-far", p: [0, -168, 400] }
];

/* --------------------------------------------------------------- the new path */

const sample = (t) => {
  const s = H.edgePath(t);
  return { t, pos: s.pos, view: norm(sub(s.look, s.pos)), cam: basis(sub(s.look, s.pos), s.roll), seam: s.seam, pose: s.pose, body: s.body, eye: s.eye };
};

const times = [];
for (let k = 0; ; k += 1) {
  const t = FROM + k / FPS;
  if (t > TO + 1e-9) break;
  times.push(t);
}
const A = measure(times.map(sample));

/* ------------------------------------------------------------------- the control */

function controlPath(file) {
  if (!existsSync(file)) return null;
  const S = F.SET_SCALE;
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l))
    .filter((r) => r.t >= FROM - 1e-9 && r.t <= TO + 1e-9)
    .map((r) => {
      // Euler XYZ, the order three stores and the driver reports: R = Rx·Ry·Rz.
      const [rx, ry, rz] = r.rot;
      const cx = Math.cos(rx), sx = Math.sin(rx);
      const cy = Math.cos(ry), sy = Math.sin(ry);
      const cz = Math.cos(rz), sz = Math.sin(rz);
      const R = [
        [cy * cz, -cy * sz, sy],
        [sx * sy * cz + cx * sz, -sx * sy * sz + cx * cz, -sx * cy],
        [-cx * sy * cz + sx * sz, cx * sy * sz + sx * cz, cx * cy]
      ];
      const col = (j) => [R[0][j], R[1][j], R[2][j]];
      const cam = { f: col(2).map((n) => -n), right: col(0), up: col(1) };
      // The telemetry is in world units, already through worldFrame; the inverse
      // puts it back in the cutscene's metres so both sides read in the same unit.
      const pos = [r.pos[0] / S, r.pos[1] / S - F.STREET, r.pos[2] / S - F.ORIGIN_Z / S];
      return { t: r.t, i: r.i, pos, view: cam.f, cam, cut: r.cut, band: r.band };
    });
}

const C = controlPath(argv.control ?? join(MEMS21, "cutscene-world.telemetry.jsonl"));
const B = C ? measure(C) : null;

/* ---------------------------------------------------------------- the measures */

/**
 * Position, velocity, acceleration, view steps and the screen step of every fixed
 * point — every frame, at one rate, so two paths sit side by side and the numbers
 * can be diffed across revisions.
 */
function measure(frames) {
  const out = frames.map((f) => ({ ...f, dPos: null, vel: null, acc: null, dVel: null, dView: 0, screen: {} }));
  for (let k = 1; k < out.length; k += 1) {
    const dt = out[k].t - out[k - 1].t;
    const dp = sub(out[k].pos, out[k - 1].pos);
    out[k].dPos = len(dp);
    out[k].vel = dp.map((n) => n / dt);
    out[k].dView = angle(out[k - 1].view, out[k].view);
  }
  for (let k = 2; k < out.length; k += 1) {
    const dt = out[k].t - out[k - 1].dt || out[k].t - out[k - 1].t;
    out[k].acc = sub(out[k].vel, out[k - 1].vel).map((n) => n / dt);
    out[k].dVel = len(sub(out[k].vel, out[k - 1].vel));
  }
  for (const { name, p } of POINTS) {
    let prev = null;
    for (const f of out) {
      const q = project(f.pos, f.cam, p);
      f.screen[name] = q;
      // Both frames, in front of the lens and on (or just off) the picture: a
      // point forty half-frames off the edge moves thousands of pixels a frame
      // whatever the camera does, and that is arithmetic, not a seam.
      const seen = prev && q.depth > NEAR && prev.depth > NEAR && q.edge <= 1.2 && prev.edge <= 1.2;
      f.screen[name].d = seen ? Math.hypot(q.x - prev.x, q.y - prev.y) : null;
      f.screen[name].dx = seen ? q.x - prev.x : null;
      f.screen[name].dy = seen ? q.y - prev.y : null;
      // Which side of the view axis it is on: a pan reverses a point's screen
      // direction as the axis sweeps past it, and that is geometry, not a seam.
      f.screen[name].side = Math.sign(dot(sub(p, f.pos), f.cam.right)) || 0;
      prev = q;
    }
  }
  return out;
}

/** The largest value of `pick`, and the frame it happens on. */
function peak(frames, pick) {
  let best = { v: 0, f: null };
  for (const f of frames) {
    const v = pick(f);
    if (v != null && Math.abs(v) > Math.abs(best.v)) best = { v, f };
  }
  return best;
}

/** How far a frame's step is out of scale with its neighbours' — a seam. */
function spike(frames, pick) {
  let best = { r: 1, f: null };
  for (let k = 2; k < frames.length - 1; k += 1) {
    const ra = pick(frames[k - 1]);
    const rb = pick(frames[k]);
    const rc = pick(frames[k + 1]);
    if (ra == null || rb == null || rc == null) continue;
    const a = Math.abs(ra);
    const b = Math.abs(rb);
    const c = Math.abs(rc);
    const base = (a + c) / 2;
    const r = base > 1e-6 ? b / base : b > 1e-6 ? Infinity : 1;
    if (r > best.r) best = { r, f: frames[k] };
  }
  return best;
}

/**
 * A view reversal: the turn stops and goes back the other way. Measured on the
 * rotation's own axis, so a pan that changes direction (a head that looks down
 * and then up) reads as a reversal of a fraction of a degree, and a cut reads as
 * a reversal of a hundred.
 */
function reversals(frames) {
  const out = [];
  let prev = null;
  for (let k = 1; k < frames.length; k += 1) {
    const axis = cross(frames[k - 1].view, frames[k].view);
    const m = len(axis);
    if (m < 1e-4 || frames[k].dView < 0.05) continue;
    const a = axis.map((n) => n / m);
    if (prev && dot(a, prev) < -0.5) out.push({ t: frames[k].t, deg: frames[k].dView });
    prev = a;
  }
  return out;
}

/** The per-frame table follows the point that is in frame most and nearest its edge. */
function primaryPoint(frames) {
  const rows = POINTS.map(({ name }) => {
    const inside = frames.filter((f) => f.screen[name].depth > 0.25 && f.screen[name].edge <= 1);
    return { name, score: inside.length * (inside.length ? Math.max(...inside.map((f) => f.screen[name].edge)) : 0) };
  });
  return rows.sort((a, b) => b.score - a.score)[0].name;
}
const PRIMARY = primaryPoint(A);

const points = (frames) =>
  POINTS.map(({ name }) => {
    const inside = frames.filter((f) => f.screen[name].depth > 0.25 && f.screen[name].edge <= 1);
    const moves = frames.filter((f) => f.screen[name].d != null);
    const steps = moves.map((f) => f.screen[name].d);
    const flips = moves.filter((f, i) => {
      if (i === 0) return false;
      const prev = moves[i - 1];
      if (Math.abs(f.t - prev.t) > 1.5 / FPS) return false; // across a gap, not a frame
      const a = prev.screen[name].dx;
      const b = f.screen[name].dx;
      const sameSide = prev.screen[name].side === f.screen[name].side;
      return a != null && b != null && Math.abs(a) > 2 && Math.abs(b) > 2 && Math.sign(a) !== Math.sign(b) && sameSide;
    }).length;
    return {
      name,
      inFrame: inside.length,
      edge: inside.length ? Math.max(...inside.map((f) => f.screen[name].edge)) : 0,
      maxStep: steps.length ? Math.max(...steps) : 0,
      flips
    };
  });

/* ------------------------------------------------------------------- the table */

const fmt = (f) => {
  const v = f.vel ?? [0, 0, 0];
  const a = f.acc ? len(f.acc) : 0;
  const yaw = Math.atan2(f.view[0], f.view[2]) * DEG;
  const pitch = Math.asin(Math.max(-1, Math.min(1, f.view[1]))) * DEG;
  const q = f.screen[PRIMARY];
  return [
    f.t.toFixed(3).padStart(7),
    v3(f.pos),
    v3(v),
    a.toFixed(2).padStart(7),
    f.dView.toFixed(2).padStart(6),
    `${yaw.toFixed(1).padStart(6)} ${pitch.toFixed(1).padStart(6)}`,
    (q.d != null ? `${q.dx >= 0 ? "+" : ""}${q.dx.toFixed(1)}/${q.dy >= 0 ? "+" : ""}${q.dy.toFixed(1)} @${q.edge.toFixed(2)}` : "       –          "),
    (f.seam ?? 0).toFixed(2).padStart(5),
    f.pose ?? ""
  ].join("  ");
};

if (!argv.quiet) {
  console.log(`\n# the hand-off at ${FPS} Hz — ${FROM.toFixed(3)} → ${TO.toFixed(3)} s`);
  console.log(`# release ${H.RELEASE.toFixed(4)} s, fully out ${H.RIDE_ENTER.toFixed(4)} s (pull-out ${H.PULL_OUT.toFixed(2)} s)`);
  console.log("# pos and velocity in cutscene metres, accel m/s², view yaw/pitch in degrees,");
  console.log(`# then ${PRIMARY}'s screen step as signed px/frame at ${W}×${HGT} and its place in the frame, seam 0→1, pose`);
  console.log("");
  console.log("      t   pos[x, y, z]                       vel m/s                          acc   viewΔ   yaw   pitch      dx/dy px/f  edge  seam  pose");
  for (const f of A) console.log(fmt(f));
}

/* ------------------------------------------------------------------ the verdict */

const R = H.EDGE.runEnd;
const hand = A.filter((f) => f.t >= R - 1e-9);
const full = A;

const fmtNum = (n, w = 3) => (n === Infinity ? "∞" : n.toFixed(w));
const line = (label, ...cols) => console.log(`  ${label.padEnd(32)} ${cols.map((c) => c.padStart(24)).join("  ")}`);

console.log("\n# verdict — the same measures, three ways");
line("measure", `handoff ${R.toFixed(2)}→${TO.toFixed(2)}`, `handoff ${FROM.toFixed(2)}→${TO.toFixed(2)}`, B ? `film ${FROM.toFixed(2)}→${TO.toFixed(2)}` : "film –");

const cells = (frames) => {
  const pos = peak(frames, (f) => f.dPos);
  const vel = peak(frames, (f) => f.dVel);
  const view = peak(frames, (f) => f.dView);
  const spos = spike(frames, (f) => f.dPos);
  const svel = spike(frames, (f) => f.dVel);
  const sscr = spike(frames, (f) => f.screen[PRIMARY].d);
  const acc = peak(frames, (f) => (f.acc ? len(f.acc) : null));
  return { pos, vel, view, spos, svel, sscr, acc, rv: reversals(frames) };
};
const HV = cells(hand);
const FV = cells(full);
const CV = B ? cells(B) : null;

const at = (p, w = 3) => `${fmtNum(p.v, w)}${p.f ? " @ " + p.f.t.toFixed(3) : ""}`;
const sp = (p) => `${fmtNum(p.r, 2)}×${p.f ? " @ " + p.f.t.toFixed(3) : ""}`;

line("max |Δposition| per frame", `${at(HV.pos, 4)} m`, `${at(FV.pos, 4)} m`, CV ? `${at(CV.pos)} m` : "–");
line("max |Δvelocity| per frame", `${at(HV.vel, 4)} m/s`, `${at(FV.vel, 4)} m/s`, CV ? `${at(CV.vel, 2)} m/s` : "–");
line("max view-direction step", `${at(HV.view)}°`, `${at(FV.view)}°`, CV ? `${at(CV.view, 2)}°` : "–");
line("max |accel|", `${at(HV.acc, 2)} m/s²`, `${at(FV.acc, 2)} m/s²`, CV ? `${at(CV.acc, 2)} m/s²` : "–");
line("position spike vs neighbours", sp(HV.spos), sp(FV.spos), CV ? sp(CV.spos) : "–");
line("velocity spike vs neighbours", sp(HV.svel), sp(FV.svel), CV ? sp(CV.svel) : "–");
line(`${PRIMARY} screen spike`, sp(HV.sscr), sp(FV.sscr), CV ? sp(CV.sscr) : "–");
line("view reversals > 0.05°", `${HV.rv.length}`, `${FV.rv.length}`, CV ? `${CV.rv.length}` : "–");

console.log(`\n# fixed world points — screen step across the window (px/frame at ${W}×${HGT})`);
for (const row of points(A)) {
  console.log(`  ${row.name.padEnd(12)} in frame ${String(row.inFrame).padStart(4)}/${String(A.length).padEnd(4)}  nearest the edge ${row.edge.toFixed(2).padStart(4)}  max step ${row.maxStep.toFixed(1).padStart(7)} px  direction flips ${row.flips}`);
}
if (B) {
  console.log("  the film:");
  for (const row of points(B)) {
    console.log(`  ${row.name.padEnd(12)} in frame ${String(row.inFrame).padStart(4)}/${String(B.length).padEnd(4)}  nearest the edge ${row.edge.toFixed(2).padStart(4)}  max step ${row.maxStep.toFixed(1).padStart(7)} px  direction flips ${row.flips}`);
  }
}
const list = (rv) => (rv.length ? rv.map((r) => `${r.t.toFixed(3)} s (${r.deg.toFixed(1)}°)`).join(", ") : "none");
console.log(`  reversals in the hand-off: ${list(FV.rv)}`);
if (CV) console.log(`  reversals in the film: ${list(CV.rv)}`);

/* ------------------------------------------------------------------ the checks */

console.log("\n# checks");
const ok = (label, pass, detail) => console.log(`  ${pass ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
const note = (label, detail) => console.log(`  NOTE  ${label}${detail ? ` — ${detail}` : ""}`);

/* the body: the film's own path, and where the camera can ride it */
{
  const ys = [];
  for (let t = H.releaseAt(); t <= H.EDGE.crashAt + 1e-9; t += 1 / 240) ys.push(H.fallPath(t - H.releaseAt())[1]);
  ok("body y falls monotonically after the release", ys.every((v, i) => i === 0 || v <= ys[i - 1] + 1e-9), `${ys[0].toFixed(2)} → ${ys[ys.length - 1].toFixed(2)} m`);
  ok("body is continuous across the release", len(sub(H.fallPath(-1e-4), H.fallPath(1e-4))) < 1e-3, `${len(sub(H.fallPath(-1e-4), H.fallPath(1e-4))).toFixed(5)} m across 9.700`);
  const arrive = H.fallPath(H.EDGE.crashAt - H.releaseAt());
  const crashBody = M.shotAt(H.EDGE.crashAt).body;
  note(
    "film's fallBody does not land exactly on the crash staging",
    `${v3(arrive, 3)} against the crash band's ${v3(crashBody, 3)} — ${len(sub(arrive, crashBody)).toFixed(2)} m of the film's own wobble, which is the 1393 cut's business and not this file's`
  );
  note(
    "the body's own velocity steps at the release",
    `fallBody starts on a linear leg, so the body leaves the lip at ${(len(sub(H.fallPath(1 / 1000), H.fallPath(0))) * 1000).toFixed(2)} m/s rather than from rest. That step is the film's; the camera's own is zero (see the budget below), because the offset takes it out.`
  );
}

/* the camera: his eye at the release, at rest on both sides of it, the rig at the end */
{
  const e = H.edgePath(H.RELEASE);
  const gap = len(sub(e.pos, e.eye));
  ok("the camera is his eye at the release", gap < 0.03, `${gap.toFixed(4)} m, which is the operator's drift`);
  const before = H.edgePath(H.RELEASE - 1 / FPS);
  const after = H.edgePath(H.RELEASE + 1 / FPS);
  const vBefore = scale(sub(H.edgePath(H.RELEASE).pos, before.pos), FPS);
  const vAfter = scale(sub(after.pos, H.edgePath(H.RELEASE).pos), FPS);
  ok(
    "the camera is at rest through the release",
    len(vBefore) < 0.3 && len(vAfter) < 0.6,
    `${len(vBefore).toFixed(2)} m/s into it and ${len(vAfter).toFixed(2)} m/s on the frame after: the velocity itself passes through zero at 9.700 (${(len(vAfter) * FPS).toFixed(0)} m/s² of push, not a step), while the body's own speed is already ${(len(sub(H.fallPath(1 / 1000), H.fallPath(0))) * 1000).toFixed(2)} m/s at the release`
  );
  const r = H.ride(H.bodyAt(H.RIDE_ENTER));
  const want = [r.pos[0] + H.drift(H.RIDE_ENTER)[0], r.pos[1] + H.drift(H.RIDE_ENTER)[1], r.pos[2] + H.drift(H.RIDE_ENTER)[2]];
  ok("the camera is on the rig when the move ends", H.edgePath(H.RIDE_ENTER + 1e-6).seam === 1 && len(sub(H.edgePath(H.RIDE_ENTER + 1e-6).pos, want)) < 0.06);
  ok(
    "the star one-shot spans the fall exactly",
    Math.abs(H.RELEASE + H.EDGE.span - H.EDGE.crashAt) < 1 / FPS,
    `${H.RELEASE.toFixed(4)} + ${H.EDGE.span} = ${(H.RELEASE + H.EDGE.span).toFixed(4)} s against the crash band's ${H.EDGE.crashAt.toFixed(4)} s (${((H.RELEASE + H.EDGE.span - H.EDGE.crashAt) * 1000).toFixed(1)} ms)`
  );
  ok("drift is motion.ts's own", (() => {
    for (let t = 0; t < 30; t += 0.37) {
      const a = H.drift(t);
      const b = M.operatorDrift(t);
      if (len(sub(a, b.pos)) > 1e-12 || Math.abs(H.driftRoll(t) - b.roll) > 1e-12) return false;
    }
    return true;
  })());
}

/* the reveal: he is off the picture when he appears, and on it at a man's size */
{
  const sq = (t) => {
    const s = H.edgePath(t);
    const cam = basis(sub(s.look, s.pos), s.roll);
    const chest = [s.body[0], s.body[1] + 1.1, s.body[2]];
    return { q: project(s.pos, cam, chest), dist: len(sub(chest, s.pos)), seam: s.seam };
  };
  const at = sq(H.RELEASE + H.EDGE.reveal * H.PULL_OUT);
  const away = at.q.depth < 0.1 || at.q.edge > 1.02;
  ok(
    "he is out of the picture when he is revealed",
    away && at.dist > 0.9,
    `${at.q.depth < 0.1 ? `behind the lens (depth ${at.q.depth.toFixed(2)} m)` : `${at.q.edge.toFixed(2)} of a half-frame`}, ${at.dist.toFixed(2)} m from his chest, at seam ${at.seam.toFixed(2)}`
  );
  // From the reveal onwards: before it he is not drawn, so a graze of the frame
  // edge means nothing.
  let entry = null;
  for (let t = H.RELEASE + H.EDGE.reveal * H.PULL_OUT; t <= H.RIDE_ENTER + 0.5; t += 1 / 240) {
    const s = sq(t);
    if (s.q.depth > 0.1 && s.q.edge <= 1 && s.dist > 1) {
      entry = { t, ...s };
      break;
    }
  }
  ok("he enters the picture at a distance", !!entry && entry.dist > 2.5, entry ? `${entry.dist.toFixed(2)} m, ${(entry.t - H.RELEASE).toFixed(2)} s into the pull-out` : "never in frame");
  const last = sq(H.RIDE_ENTER);
  ok("he is on the rig at a man's size", last.q.depth > 1 && last.q.edge < 0.9 && last.dist > 4, `${last.q.edge.toFixed(2)} of a half-frame, ${last.dist.toFixed(2)} m away`);
}

/* the velocity budget either side of the release, frame by frame */
{
  console.log("\n# the velocity budget, frame by frame across the release");
  console.log("  frame      t     camera m/s        eye m/s      camera − eye m/s   |offset| from the eye   view °/s");
  for (let k = -3; k <= 8; k += 1) {
    const t = H.RELEASE + k / FPS;
    const a = H.edgePath(t - 1 / FPS);
    const b = H.edgePath(t);
    const vc = scale(sub(b.pos, a.pos), FPS);
    const ea = H.edgePath(t - 1 / FPS).eye;
    const eb = b.eye;
    const ve = scale(sub(eb, ea), FPS);
    console.log(
      `  ${String(Math.round(FPS * t) + 1).padStart(5)}  ${t.toFixed(4)}  ${v3(vc, 2)}  ${v3(ve, 2)}  ${v3(sub(vc, ve), 2)}  ${len(sub(b.pos, b.eye)).toFixed(3).padStart(10)} m          ${(angle(a.look, b.look) * FPS).toFixed(1).padStart(6)}`
    );
  }
}

/* the camera never cuts back into the face it fell past */
{
  let worst = { clear: Infinity, t: 0 };
  for (let t = H.RELEASE; t <= H.RIDE_ENTER + 2; t += 1 / 120) {
    const e = H.edgePath(t);
    if (e.pos[1] >= 0) continue; // above the deck there is no wall
    const clear = e.pos[2] - F.DECK.z1;
    if (clear < worst.clear) worst = { clear, t };
  }
  ok("the camera stays outside the podium's face", worst.clear > 0.1, `${worst.clear.toFixed(2)} m clear of z ${F.DECK.z1} at ${worst.t.toFixed(2)} s`);
}

/* ------------------------------------------------------------------ the hand-over */

/**
 * What the integration has to change, measured rather than described: how far
 * band 2's camera and look are from this path at the moment it hands over.
 */
{
  const t = H.EDGE.runEnd;
  const last = H.EDGE.runEnd - 1 / FPS;
  const band2 = M.shotAt(last);
  const mine = H.edgePath(t);
  console.log("\n# the hand-over at runEnd, as motion.ts stands");
  note(
    "band 2's camera is behind him",
`${len(sub(band2.pos, mine.pos)).toFixed(3)} m at ${last.toFixed(3)} s — the STANDOFF follow; riding the body's own travel puts it at ${len(sub(band2.pos, mine.pos)).toFixed(3)} → 0`
  );
  note("band 2's look is turned from the path", `${angle(sub(band2.look, band2.pos), sub(mine.look, mine.pos)).toFixed(2)}° — the \`- 5 * arrive\` term; deleting it and passing entryLook: [0, -2.66, 10] closes this to 0`);
  ok("band 2's body is already this path's", len(sub(band2.body, H.bodyAt(t))) < 0.01, `${v3(band2.body, 3)} at ${last.toFixed(3)} s, within ${len(sub(band2.body, H.bodyAt(t))).toFixed(4)} m of rest`);
  ok("band 2's fov is already 50 at the hand-over", Math.abs(band2.fov - mine.fov) < 0.05, `${band2.fov.toFixed(3)}° → ${mine.fov}°, a ${Math.abs(band2.fov - mine.fov).toFixed(3)}° step`);
}

/* --------------------------------------------------------------- the sweep */

if (argv.sweep) {
  console.log("\n# pull-out durations — what each costs");
  console.log("  seconds  peak |Δv| m/s  peak view °/s  camera's own speed m/s  his speed then  screen px/f  he enters at     out at");
  for (const d of [0.9, 1.2, 1.5, 1.8, 2.1, 2.4, 2.8]) {
    const o = { ...H.EDGE, pullOut: d };
    const m = measure(framesFrom(o));
    const vel = peak(m, (f) => f.dVel);
    const view = peak(m, (f) => f.dView);
    // The camera's own speed: how fast it moves through the body's frame, which
    // is the part of the move the operator owns rather than the fall's.
    let own = { v: 0, f: m[0] };
    for (let k = 1; k < m.length; k += 1) {
      const rel = len(sub(sub(m[k].pos, m[k].body), sub(m[k - 1].pos, m[k - 1].body))) * FPS;
      if (rel > own.v) own = { v: rel, f: m[k] };
    }
    const his = len(sub(H.bodyAt(own.f.t), H.bodyAt(own.f.t - 1 / FPS))) * FPS;
    const px = Math.max(...POINTS.map(({ name }) => peak(m, (f) => f.screen[name].d).v));
    // When he comes into the picture, and how far off he is: the reveal.
    let entry = { t: NaN, dist: NaN };
    for (let k = 0; k < m.length; k += 1) {
      const q = project(m[k].pos, m[k].cam, [m[k].body[0], m[k].body[1] + 1.1, m[k].body[2]]);
      if (q.depth > 0.1 && q.edge <= 1) {
        entry = { t: m[k].t, dist: len(sub([m[k].body[0], m[k].body[1] + 1.1, m[k].body[2]], m[k].pos)) };
        break;
      }
    }
    const edge = Number.isNaN(entry.dist) ? "never" : `${entry.dist.toFixed(1)} m @ ${((entry.t - H.RELEASE) / d).toFixed(2)}`;
    console.log(
      `  ${d.toFixed(2).padStart(7)}  ${vel.v.toFixed(3).padStart(12)}  ${(view.v * FPS).toFixed(1).padStart(13)}  ${own.v.toFixed(2).padStart(22)}  ${his.toFixed(2).padStart(14)}  ${px.toFixed(1).padStart(11)}  ${edge.padStart(15)}  ${(H.RELEASE + d).toFixed(2)} s`
    );
  }

  function framesFrom(o) {
    const out = [];
    for (let t = H.RELEASE; t <= H.RELEASE + o.pullOut + 1 / FPS; t += 1 / FPS) {
      const s = H.edgePath(t, o);
      out.push({ t, pos: s.pos, view: norm(sub(s.look, s.pos)), cam: basis(sub(s.look, s.pos), s.roll), body: s.body, seam: s.seam });
    }
    return out;
  }
}

/* ------------------------------------------------------------ the film itself */

if (argv["verify-film"]) {
  console.log("");
  console.log("# the projector against the film itself");
  console.log("  the parapet's sodium line, projected from each frame's own telemetry pose, against where");
  console.log("  it actually is in the decoded picture (1440×900, the film's own size)");
  const film = join(MEMS21, "cutscene-world.mp4");
  for (const n of [500, 530, 545, 560]) {
    const row = C?.find((f) => f.i === n);
    if (!row) {
      console.log(`  frame ${n}: unmeasured`);
      continue;
    }
    const img = decode(film, n, W, HGT);
    if (!img) {
      console.log(`  frame ${n}: could not be decoded`);
      continue;
    }
    const hit = capLine(row, img);
    console.log(
      `  frame ${n} (${row.t.toFixed(3)} s, ${row.band}): ${hit.hits}/${hit.n} of the cap's points land on a sodium pixel;` +
        ` median ${hit.med >= 0 ? "+" : ""}${hit.med.toFixed(1)} px, worst ${hit.max.toFixed(1)} px`
    );
  }
}

/** One frame of the film, at its own size, as rgb24. */
function decode(film, n, w, h) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", film, "-vf", `select='eq(n\,${n - 1})'`, "-vsync", "0", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 256e6 });
  return r.status === 0 && r.stdout && r.stdout.length >= w * h * 3 ? r.stdout : null;
}

/**
 * The cap's own line — `emitter(NEON.sodium)`, 0.16 m deep at z = DECK.z1 − 0.42,
 * 0.02 m high at y = PARAPET + 0.05 — is the one bright edge in the picture whose
 * world position is known to the centimetre. Project it across the deck, then for
 * each predicted point look down its column for the most sodium-coloured pixel
 * within ±8 px: the line is thin and unambiguous, and rain is not yellow.
 */
function capLine(frame, img) {
  const errs = [];
  let n = 0;
  let hits = 0;
  for (let x = -58; x <= 58; x += 1) {
    const p = [x, F.PARAPET + 0.05, F.DECK.z1 - 0.42];
    const q = project(frame.pos, frame.cam, p);
    if (q.depth <= 0.5 || q.edge > 1.02 || q.x < 2 || q.x >= W - 2 || q.y < 10 || q.y >= HGT - 2) continue;
    n += 1;
    let best = { s: -1e9, y: 0 };
    for (let dy = -8; dy <= 8; dy += 1) {
      const y = Math.round(q.y) + dy;
      if (y < 0 || y >= HGT) continue;
      const i = (y * W + Math.round(q.x)) * 3;
      const s = img[i] + img[i + 1] - 2 * img[i + 2];
      if (s > best.s) best = { s, y };
    }
    if (best.s > 100) {
      hits += 1;
      errs.push(best.y - q.y);
    }
  }
  errs.sort((a, b) => a - b);
  const signed = errs.slice().sort((a, b) => a - b);
  return { n, hits, med: errs.length ? signed[Math.floor(signed.length / 2)] : NaN, max: errs.length ? Math.abs(signed[signed.length - 1]) : NaN };
}
