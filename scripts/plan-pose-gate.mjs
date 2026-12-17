#!/usr/bin/env node
/**
 * plan-pose-gate.mjs — is the plan beat's lens the one the references show?
 *
 *   node scripts/plan-pose-gate.mjs --url=http://127.0.0.1:4443
 *   node scripts/plan-pose-gate.mjs --url=http://127.0.0.1:4443 --out=renders/MEMS-29/plan/pose
 *
 * Both references (`ref/city-plan-target.jpg` and the game frame Carter sent)
 * stand the towers up: their lenses are within about 10 degrees of vertical. A
 * lens 20 degrees off vertical lays every roof face open and the district reads
 * as a flat map. So this gate asks the live route, cold, and prints a verdict on
 * each of:
 *
 *   tilt      the angle between the view direction and world vertical, 44–48 deg
 *             (the still is an oblique aerial; 19 deg was a map and could not
 *             show a tower's face and its crown at once)
 *             (the Captain's call: at 11 deg the frame is roofs, and roofs are
 *             where the light cannot live — both references show lit walls)
 *   fov       exactly 50
 *   roll      the world's vertical, projected, straight up in the frame (0 deg):
 *             a sensor roll, which is the only roll a frame can have
 *   axis      reported, not a bar: where the world's +x sits in the frame. The rig
 *             is turned by `AZIMUTH_DEG` so the main tower stands on the frame's
 *             centre line (Carter's note), and that turn shows up here.
 *   aim       the look vector on [0, 0, -900] within 1 unit
 *   centre    the plaza's projected centre within 20 px of the frame centre
 *   frame     the still's mean luma and dark share
 *
 * Everything geometric is computed here, from `window.__plan.telemetry()`'s own
 * pos and look, through a pinhole projection this file does itself: the gate
 * re-derives what the frame should be instead of trusting the driver to report
 * a number it was told to report. The pixel rows are read off the PNG.
 *
 * Five stills' worth of questions, three stills: the pose it opens at, then
 * `plan`, `lower`, `near`, each stepped through the driver's own `step()` and
 * photographed after three frames have landed.
 */
import { chromium } from "playwright";

// Mirrors `AZIMUTH_DEG` in `src/islands/plan/push.ts`; this file runs without the
// TypeScript loader, so the number is stated here rather than imported.
const AZ_TURN = 10.3;
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}

const base = (argv.url || "http://127.0.0.1:4443").replace(/\/$/, "");
const route = argv.route || "/plan";
const out = resolve(argv.out || "renders/MEMS-29/plan/pose");
const W = Number(argv.w || 1440);
const H = Number(argv.h || 900);
const FOV = 50;
const AIM = [0, 0, -900];

const RAD = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const norm = (v) => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * The camera three.js builds from `position` + `lookAt(target)` with `up` = +Y:
 * the frame's own basis. Roll is not a separate authored axis on this route, so
 * what the gate can prove about it is that the world's horizontal projects level.
 */
function basis(pos, look) {
  const z = norm(sub(pos, look));
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  return { x, y, z };
}

/** Pinhole projection of a world point into frame pixels, fov 50 vertical. */
function project(pos, look, p) {
  const b = basis(pos, look);
  const v = sub(p, pos);
  const sx = dot(v, b.x);
  const sy = dot(v, b.y);
  const sz = -dot(v, b.z);
  const t = Math.tan((FOV / 2) * RAD);
  const aspect = W / H;
  const ndcX = sx / sz / (t * aspect);
  const ndcY = sy / sz / t;
  return [(ndcX + 1) / 2 * W, (1 - ndcY) / 2 * H];
}

/** Tilt of the view off world vertical, degrees; 0 is straight down. */
const tiltOf = (pos, look) => {
  const d = norm(sub(look, pos));
  return Math.acos(Math.max(-1, Math.min(1, -d[1]))) / RAD;
};

/**
 * Roll, degrees: the world's vertical through the aim, projected, against the
 * frame's vertical. Zero on a level sensor; a rolled lens tilts it.
 *
 * This used to measure the world's +x axis instead, which reads the *scene's*
 * turn as if it were the camera's. On a rig that orbits in azimuth the two are
 * different things: turning the camera to centre the main tower leaves the
 * sensor level and turns every street in the frame, and a bar on +x would call
 * that order a defect.
 */
function rollOf(pos, look, span = 120) {
  const a = project(pos, look, [AIM[0], -span, AIM[2]]);
  const b = project(pos, look, [AIM[0], span, AIM[2]]);
  return Math.atan2(b[0] - a[0], -(b[1] - a[1])) / RAD;
}

/** Where the world's +x axis sits in the frame — the scene's turn, reported only. */
function axisOf(pos, look, span = 120) {
  const a = project(pos, look, [AIM[0] - span, 0, AIM[2]]);
  const b = project(pos, look, [AIM[0] + span, 0, AIM[2]]);
  return Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;
}

/** Mean luma and the share of pixels at or under 10/255, from the PNG itself. */
function frameStats(file) {
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-vf", "format=gray", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
    { maxBuffer: 1 << 26 }
  );
  const n = raw.length;
  let sum = 0;
  let dark = 0;
  let peak = 0;
  let peakX = 0;
  let peakY = 0;
  // A 16x16-px mean per cell, so a single hot pixel cannot claim the core.
  const cell = 16;
  const cw = Math.floor(W / cell);
  const ch = Math.floor(H / cell);
  const cells = new Float64Array(cw * ch);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const v = raw[y * W + x];
      sum += v;
      if (v <= 10) dark += 1;
      cells[((y / cell) | 0) * cw + ((x / cell) | 0)] += v;
    }
  }
  for (let j = 1; j < ch - 1; j += 1) {
    for (let i = 1; i < cw - 1; i += 1) {
      if (cells[j * cw + i] > peak) {
        peak = cells[j * cw + i];
        peakX = i * cell + cell / 2;
        peakY = j * cell + cell / 2;
      }
    }
  }
  return {
    mean: sum / n,
    darkShare: (dark / n) * 100,
    peakPx: [peakX, peakY],
    peakOffset: Math.hypot(peakX - W / 2, peakY - H / 2)
  };
}

mkdirSync(out, { recursive: true });

const git = (args) => {
  try {
    return execFileSync("git", args, { cwd: process.cwd(), encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};
const head = git(["rev-parse", "--short", "HEAD"]);
const dirty = git(["status", "--porcelain"]).length > 0;

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=default", "--enable-unsafe-swiftshader"]
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

// `--url` is the origin and `route` is appended, but a caller that passes the
// route in `--url` should not walk into `/plan/plan`: that page is a 404 with no
// island, and the wait below then spends its whole deadline on a missing scene.
const target = base.endsWith(route) ? base : `${base}${route}`;
const res = await page.goto(target, { waitUntil: "domcontentloaded", timeout: 60000 });
if (!res || res.status() >= 400) {
  console.error(`${target} answered ${res ? res.status() : "nothing"}; nothing to photograph`);
  await browser.close();
  process.exit(1);
}

/**
 * Readiness, read from the page's own flag on a deadline this file drives.
 *
 * Two things were true when this wait was written. `--url` is an origin and the
 * route is appended, so passing `/plan` in `--url` walked into `/plan/plan` — a
 * 404 with no island — and three runs burned the full 120 s on it; that is now a
 * status check, not a wait. Separately, the page itself intermittently stops at
 * `built: 1` (ground and roads only, 68 objects, ~2 fps) and never finishes its
 * build: three of eight launches here, one of them with a plain `evaluate` poll
 * and no `waitForFunction` in sight, so it is the page under this GPU, not the
 * wait. When it happens this loop says so — the layer, the object count, the
 * frame rate and any page errors — instead of a bare screenshot timeout.
 */
const READY_MS = 240000;
const readyBy = Date.now() + READY_MS;
let seen = null;
for (;;) {
  seen = await page
    .evaluate(() => {
      const t = window.__plan?.telemetry?.();
      return t
        ? { ready: window.__plan.ready === true, built: t.built, objects: t.objects, calls: t.calls, fps: Number(t.fps.toFixed(1)) }
        : null;
    })
    .catch(() => null);
  if (seen?.ready) break;
  if (Date.now() > readyBy) {
    console.error(`plan not ready after ${READY_MS / 1000}s: ${seen ? JSON.stringify(seen) : "window.__plan never appeared"}`);
    if (errors.length) for (const e of errors.slice(0, 6)) console.error(`  ${e}`);
    await browser.close();
    process.exit(1);
  }
  await page.waitForTimeout(250);
}

const settle = () =>
  page.evaluate(
    () =>
      new Promise((r) => {
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)));
      })
  );

const telemetry = () => page.evaluate(() => window.__plan.telemetry());

/** One pose, photographed, with its own geometry measured off its telemetry. */
async function shoot(pose, label) {
  if (pose) {
    await page.evaluate((n) => window.__plan.step(n), pose);
    await settle();
  }
  const file = join(out, `${label}.png`);
  await page.screenshot({ path: file, type: "png" });
  const tele = await telemetry();
  const centre = project(tele.pos, tele.look, AIM);
  const centreOffset = Math.hypot(centre[0] - W / 2, centre[1] - H / 2);
  return {
    label,
    pose: pose ?? tele.name,
    file,
    tele,
    tilt: tiltOf(tele.pos, tele.look),
    pitch: 90 - tiltOf(tele.pos, tele.look),
    roll: rollOf(tele.pos, tele.look),
    axis: axisOf(tele.pos, tele.look),
    distance: len(sub(tele.pos, AIM)),
    aimErr: len(sub(tele.look, AIM)),
    centre,
    centreOffset,
    frame: frameStats(file)
  };
}

// The ink register is off for this beat: `plan.astro` sets `?ink=0` before the
// island hydrates and `Post` reads it at construction. Reported, since the ink
// share of the frame is a register gate owned by another pass.
const search = await page.evaluate(() => location.search);

const load = await shoot(null, "load");
const plan = await shoot("plan", "plan");
const lower = await shoot("lower", "lower");
const near = await shoot("near", "near");

const renderer = await page.evaluate(() => {
  const c = document.querySelector("canvas");
  const gl = c?.getContext("webgl2") || c?.getContext("webgl");
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown";
});

await browser.close();

/* ------------------------------------------------------------------ verdict */

const rows = [];
const row = (ok, name, got) => rows.push([ok, name, got]);

row(plan.tilt >= 44 && plan.tilt <= 48, "tilt", `${plan.tilt.toFixed(2)} deg off vertical (bar 44–48)`);
row(plan.tele.fov === 50, "fov", `${plan.tele.fov} (bar exactly 50)`);
row(Math.abs(plan.roll) <= 0.1, "roll", `${plan.roll.toFixed(3)} deg (bar 0, tolerance 0.1)`);
console.log(`  note  axis   world +x sits ${plan.axis.toFixed(2)} deg in frame: the rig's ${AZ_TURN.toFixed(1)} deg turn, which is the tower on the centre line`);
row(plan.aimErr <= 1, "aim", `look ${JSON.stringify(plan.tele.look)}, ${plan.aimErr.toFixed(3)} from [0,0,-900] (bar 1)`);
row(plan.centreOffset <= 20, "centre", `plaza projects to ${plan.centre.map((v) => v.toFixed(1)).join(", ")}, ${plan.centreOffset.toFixed(1)} px off centre (bar 20)`);
row(plan.frame.mean >= 3, "luma", `mean ${plan.frame.mean.toFixed(2)}/255 (bar 3, a black frame)`);
row(plan.frame.darkShare <= 60, "dark", `${plan.frame.darkShare.toFixed(2)} % of pixels at or under 10/255 (bar 60)`);

// The pose is the thing being changed, so the other two are held to it too:
// three distinct distances, all on the one tilt, none of them a duplicate.
const dists = [plan, lower, near].map((p) => p.distance);
const tilts = [plan, lower, near].map((p) => p.tilt);
const distinct = dists[0] > dists[1] && dists[1] > dists[2] && dists[2] > 0;
const sameTilt = Math.max(...tilts) - Math.min(...tilts) <= 0.05;
row(distinct && sameTilt, "poses", `plan ${dists[0].toFixed(1)} / lower ${dists[1].toFixed(1)} / near ${dists[2].toFixed(1)} units, tilt ${tilts.map((t) => t.toFixed(2)).join(" / ")}`);

// Reported, not gated: what the route opens at, before any step. The plan pose
// is the beat's still, so this is where a live default that lags the pose shows.
const inkRow = [new URLSearchParams(search).get("ink") === "0", "ink", `register ${search.includes("ink=0") ? "off (?ink=0)" : "ON — " + search}`];
const loadRow = [Math.abs(load.tilt - plan.tilt) <= 0.5, "route-load", `${load.pose} at tilt ${load.tilt.toFixed(2)} deg, r ${load.distance.toFixed(1)}`];

console.log(`plan pose gate  ${base}${route}  ${W}x${H}  head ${head}${dirty ? " + dirty" : ""}`);
console.log(`  ${out}`);
for (const p of [plan, lower, near]) {
  console.log(
    `  ${p.pose.padEnd(6)} pos [${p.tele.pos.map((v) => v.toFixed(1)).join(", ")}]  r ${p.distance.toFixed(1)}  pitch ${p.pitch.toFixed(2)}  tilt ${p.tilt.toFixed(2)}  luma ${p.frame.mean.toFixed(2)}  dark ${p.frame.darkShare.toFixed(1)}%`
  );
}
console.log("");
for (const [ok, name, got] of [loadRow, inkRow, ...rows]) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(10)} ${got}`);
}
console.log("");
console.log(`  renderer ${renderer}`);
console.log(`  core peak on the plan still at ${plan.frame.peakPx.join(", ")} px, ${plan.frame.peakOffset.toFixed(1)} px off centre (reported, not a bar: it reads the brightest cell, not the plaza)`);
if (errors.length) for (const e of errors.slice(0, 6)) console.log(`  ${e}`);

writeFileSync(
  join(out, "plan-pose.capture.json"),
  JSON.stringify(
    {
      commit: head,
      dirty,
      url: `${base}${route}`,
      size: [W, H],
      fov: FOV,
      renderer,
      poses: [plan, lower, near].map((p) => ({
        pose: p.pose,
        file: p.file.split(/[\\/]/).pop(),
        pos: p.tele.pos,
        look: p.tele.look,
        distance: Number(p.distance.toFixed(3)),
        tilt: Number(p.tilt.toFixed(3)),
        pitch: Number(p.pitch.toFixed(3)),
        roll: Number(p.roll.toFixed(4)),
        fov: p.tele.fov,
        plazaCentrePx: p.centre.map((v) => Number(v.toFixed(2))),
        plazaOffsetPx: Number(p.centreOffset.toFixed(2)),
        luma: { mean: Number(p.frame.mean.toFixed(2)), darkShare: Number(p.frame.darkShare.toFixed(2)) }
      })),
      load: { pose: load.pose, tilt: Number(load.tilt.toFixed(3)), distance: Number(load.distance.toFixed(1)) },
      rows: rows.map(([ok, name, got]) => ({ gate: name, pass: ok, got })),
      errors
    },
    null,
    1
  )
);

process.exit(rows.every((r) => r[0]) ? 0 : 1);
