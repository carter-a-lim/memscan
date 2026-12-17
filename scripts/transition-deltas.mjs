/**
 * Is the transition choppy in the film, or in the capture?
 *
 *   node scripts/transition-deltas.mjs --from=400 --to=720
 *   node scripts/transition-deltas.mjs --from=400 --to=720 --window=8
 *
 * A preview is a real-time rAF recording: it drops frames under load, and a
 * dropped frame looks exactly like a camera stutter. This reads the film's own
 * `shotAt` one frame at a time — no browser, no clock, no dropped frames — and
 * reports the three things a stutter can actually be, because they look nothing
 * alike and only one of them is a camera fault:
 *
 *   - a **spike**: one frame with a step far above its neighbours' (a mux fault,
 *     or a key table with a kink in it);
 *   - a **crawl**: several frames where the camera or the body is much slower
 *     than the band around them (real, but not a stutter — it reads as one
 *     because the world keeps moving while the subject does not);
 *   - a **direction break**: the step vector reversing or turning hard between
 *     frames while its magnitude stays sane (the one that is a genuine fault).
 *
 * Everything is per frame at 60 fps. `--window` is how many frames either side
 * the local median is taken over.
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
const FROM = num("from", 400);
const TO = num("to", 720);
const WIN = num("window", 8);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const norm = (v) => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dirOf = (s) => norm(sub(s.look, s.pos));
const angleDeg = (a, b) => {
  const d = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  return (Math.acos(d) * 180) / Math.PI;
};
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * Declared cuts. A cut is a step the film means to make, so it is reported with its
 * size and excluded from the flag scans — the alternative is a metric that calls
 * the film's own hidden cut a direction break. The wipe's swap is one of these: the
 * camera goes from his eyes to the rig beside him inside the void, 5.2 m of
 * position and 71 degrees of aim in one frame, with the frame 100% covered.
 */
const CUT_FRAMES = [1393, 1669];
const DECLARED = new Set([...CUT_FRAMES, Math.round(M.WIPE.swap * M.FPS)]);

const rows = [];
for (let f = FROM; f <= TO; f += 1) {
  const a = M.shotAt((f - 1) / FPS);
  const b = M.shotAt(f / FPS);
  const dCam = sub(b.pos, a.pos);
  const dBody = sub(b.body, a.body);
  rows.push({
    f,
    t: f / FPS,
    band: b.band,
    pose: b.pose,
    camStep: len(dCam),
    camSpeed: len(dCam) * FPS,
    bodyStep: len(dBody),
    bodySpeed: len(dBody) * FPS,
    turn: angleDeg(dirOf(a), dirOf(b)),
    dirCam: dCam,
    dirBody: dBody
  });
}

console.log(`# frames ${FROM}–${TO} at ${FPS} fps, local median over +-${WIN}`);
console.log("  frame    t     band/pose      cam m/f   cam m/s  turn deg/f  turn deg/s  body m/s");
for (const r of rows) {
  if (r.f % 5 !== 0 && !(r.f >= 480 && r.f <= 660)) continue;
  console.log(
    `  ${String(r.f).padStart(5)}  ${r.t.toFixed(2)}  ${(r.band + "/" + r.pose).padEnd(13)}  ` +
      `${r.camStep.toFixed(4).padStart(7)}  ${r.camSpeed.toFixed(2).padStart(7)}  ` +
      `${r.turn.toFixed(3).padStart(9)}  ${(r.turn * FPS).toFixed(1).padStart(10)}  ${r.bodySpeed.toFixed(2).padStart(8)}`
  );
}

/* ---------------------------------------------------------------- the flags */

const near = (i) => rows.slice(Math.max(0, i - WIN), Math.min(rows.length, i + WIN + 1));
const spikes = [];
const crawls = [];
const breaks = [];
for (let i = 1; i < rows.length; i += 1) {
  const r = rows[i];
  // The frame of the cut, and the frame after it, whose direction is measured
  // against the cut's own step: neither is a fault.
  if (DECLARED.has(r.f) || DECLARED.has(r.f - 1)) continue;
  const around = near(i).filter((x) => x.f !== r.f);
  const camMed = median(around.map((x) => x.camStep));
  const bodyMed = median(around.map((x) => x.bodyStep));
  if (r.camStep > 2.5 * camMed && r.camStep > 0.01) spikes.push({ ...r, kind: "camera", med: camMed });
  if (r.bodyStep > 2.5 * bodyMed && r.bodyStep > 0.01) spikes.push({ ...r, kind: "body", med: bodyMed });
  if (r.camSpeed < 0.25 * (median(around.map((x) => x.camSpeed)) || 1) && median(around.map((x) => x.camSpeed)) > 0.3)
    crawls.push({ ...r, kind: "camera" });
  if (r.bodySpeed < 0.25 * (median(around.map((x) => x.bodySpeed)) || 1) && median(around.map((x) => x.bodySpeed)) > 0.3)
    crawls.push({ ...r, kind: "body" });
  const prev = rows[i - 1];
  for (const [key, label] of [["dirCam", "camera"], ["dirBody", "body"]]) {
    const u = prev[key];
    const v = r[key];
    const lu = len(u);
    const lv = len(v);
    if (lu < 1e-6 || lv < 1e-6) continue;
    const turn = angleDeg(norm(u), norm(v));
    // A hard turn between consecutive frames while the step stays substantial.
    if (turn > 60 && Math.min(lu, lv) > 0.005) breaks.push({ ...r, kind: label, turn });
  }
}

const report = (name, list, fmt) => {
  console.log(`\n## ${name}: ${list.length}`);
  for (const x of list.slice(0, 12)) console.log("  " + fmt(x));
};
report("spikes (>2.5x the local median step)", spikes, (x) => `frame ${x.f} (${x.t.toFixed(2)} s) ${x.kind} step ${(x.kind === "camera" ? x.camStep : x.bodyStep).toFixed(4)} m against a local median of ${x.med.toFixed(4)} m`);
report("crawls (<25% of the local speed for one frame)", crawls, (x) => `frame ${x.f} (${x.t.toFixed(2)} s) ${x.kind} at ${(x.kind === "camera" ? x.camSpeed : x.bodySpeed).toFixed(2)} m/s`);
report("direction breaks (>60 deg between frames with a real step)", breaks, (x) => `frame ${x.f} (${x.t.toFixed(2)} s) ${x.kind} turned ${x.turn.toFixed(0)} deg`);

const cuts = rows.filter((r) => DECLARED.has(r.f));
if (cuts.length) {
  console.log(`
## declared cuts: ${cuts.length}`);
  for (const r of cuts) console.log(`  frame ${r.f} (${r.t.toFixed(2)} s) camera step ${r.camStep.toFixed(2)} m, turned ${r.turn.toFixed(0)} deg, body step ${r.bodyStep.toFixed(2)} m`);
}

/* ------------------------------------------------------ the band summaries */

const window = (f0, f1) => rows.filter((r) => r.f >= f0 && r.f <= f1 && !DECLARED.has(r.f));
const summary = (name, f0, f1) => {
  const w = window(f0, f1);
  if (!w.length) return;
  const cs = w.map((r) => r.camSpeed);
  const bs = w.map((r) => r.bodySpeed);
  const ts = w.map((r) => r.turn * FPS);
  console.log(
    `  ${name.padEnd(26)} camera ${Math.min(...cs).toFixed(2)}–${Math.max(...cs).toFixed(2)} m/s, ` +
      `body ${Math.min(...bs).toFixed(2)}–${Math.max(...bs).toFixed(2)} m/s, turn ${Math.min(...ts).toFixed(0)}–${Math.max(...ts).toFixed(0)} deg/s`
  );
};
console.log("\n## the window, in bands");
summary("tip (480–492)", 480, 492);
summary("held at the lip (492–552)", 492, 552);
summary("the step (552–576)", 552, 576);
summary("the leap (576–582)", 576, 582);
summary("the exit (582–655)", 582, 655);
summary("inside the cover (656–712)", 656, 712);
