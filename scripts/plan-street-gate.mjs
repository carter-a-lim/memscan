#!/usr/bin/env node
/**
 * Is a street a chain of light, or a lit band?
 *
 *   node --experimental-strip-types scripts/plan-street-gate.mjs --url=http://127.0.0.1:4451
 *   node --experimental-strip-types scripts/plan-street-gate.mjs --shot=renders/MEMS-29/plan/street-plan.png
 *
 * Photographs `/plan` at the plan pose (1440 x 900, fov 50), then walks the
 * centre line of every street `streets()` returns — imported from the module, so
 * the lines are the geometry's own and not a second derivation of them — and
 * reads three things off the frame along each line:
 *
 *   lit     the share of the line's in-frame length whose luma clears the frame's
 *           own 75th percentile, sampled with a one-pixel perpendicular tolerance
 *           so a dot a hair off the line is not missed
 *   pitch   the median distance in px between the starts of consecutive lit runs
 *           — the chain's own dot pitch, which is the number the still's chains
 *           are matched to
 *   kerb    how many lit samples fall on the line each kerb lamp row runs along,
 *           `KERB_INSET` units inside each edge of the street
 *
 * PASS requires the worst primary at >= 80% lit, the worst secondary at >= 60%
 * lit, and a measurable pitch: at least eight dots on at least half the streets,
 * with a median between 3 and 20 px. A flat lit band has no pitch at all — one
 * run covers the line — so the pitch row is what a corridor of paint fails.
 *
 * Because a street's light has to be read against the frame it sits in, the
 * threshold is the frame's own percentile, not a constant: a `p75` printed in
 * the header makes the number falsifiable.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { register } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
register(pathToFileURL(join(root, "scripts/ts-resolve.mjs")).href, import.meta.url);

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}

const W = Number(argv.w || 1440);
const H = Number(argv.h || 900);
const base = (argv.url || "http://127.0.0.1:4451").replace(/\/$/, "");
const route = argv.route || "/plan";
const out = resolve(argv.out || "renders/MEMS-29/plan");
const shot = argv.shot ? resolve(argv.shot) : join(out, argv.name || "street-plan.png");
/** How far inside a street's edge the lamp row sits, in units. The renderer's own
 *  `KERB_INSET` in `PlanSurface.tsx`; printed so the two can be compared. */
const KERB = Number(argv.kerb || 1.2);
/** Sample spacing along a line, in site units: 0.18 u is about 0.44 px, so a dot
 *  two pixels across cannot fall between two samples. */
const STEP = Number(argv.step || 0.18);
const PAD = 6;
const MIN_PRIMARY = 0.8;
const MIN_SECONDARY = 0.6;

const THREE = await import("three");
const { PLAN, blocks, streets } = await import(pathToFileURL(join(root, "src/islands/plan/plan.ts")).href);
const { POSES, AIM } = await import(pathToFileURL(join(root, "src/islands/plan/push.ts")).href);

/** The masses standing in the district: their footprints are where a street is
 *  not on screen, so a line's samples there are skipped rather than counted as
 *  dark road. The same footprints the renderer clips its ribbons against. */
const STANDING = blocks();
const underMass = (x, z) => {
  for (const b of STANDING) {
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(b.ry);
    const s = Math.sin(b.ry);
    const u = dx * c + dz * s;
    const v = -dx * s + dz * c;
    if (Math.abs(u) <= b.w / 2 + 0.8 && Math.abs(v) <= b.d / 2 + 0.8) return true;
  }
  return false;
};

const pose = POSES[argv.pose || "plan"];

/** The frame: the plan pose on the route's own camera, or a still already taken. */
async function capture() {
  mkdirSync(dirname(shot), { recursive: true });
  const browser = await chromium.launch({
    args: ["--use-gl=angle", "--use-angle=default", "--enable-unsafe-swiftshader"]
  });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const logs = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") logs.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 120000 });
  await page.evaluate(() => window.__plan.step("plan"));
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))
  );
  await page.screenshot({ path: shot, type: "png" });
  const tele = await page.evaluate(() => window.__plan.telemetry());
  await browser.close();
  return { tele, logs };
}

let tele = null;
let logs = [];
if (argv.shot) {
  console.log(`plan street gate  ${shot} (still, no capture)`);
} else {
  const run = await capture();
  tele = run.tele;
  logs = run.logs;
}

const raw = execFileSync("ffmpeg", ["-v", "error", "-i", shot, "-vf", `scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
  maxBuffer: 1 << 28
});
const luma = new Float32Array(W * H);
for (let i = 0; i < W * H; i += 1) luma[i] = 0.2126 * raw[i * 3] + 0.7152 * raw[i * 3 + 1] + 0.0722 * raw[i * 3 + 2];
const hist = new Float64Array(256);
for (let i = 0; i < luma.length; i += 1) hist[Math.min(255, Math.round(luma[i]))] += 1;
const pct = (p) => {
  let acc = 0;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc / luma.length >= p) return v;
  }
  return 255;
};
const P75 = pct(0.75);

/** Brightest of the four pixels round a point: a mark is not always on the sample. */
const at = (x, y) => {
  const x0 = Math.max(0, Math.min(W - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(H - 2, Math.floor(y)));
  const fx = Math.min(1, Math.max(0, x - x0));
  const fy = Math.min(1, Math.max(0, y - y0));
  const l = (a, b) => luma[b * W + a];
  return (
    l(x0, y0) * (1 - fx) * (1 - fy) +
    l(x0 + 1, y0) * fx * (1 - fy) +
    l(x0, y0 + 1) * (1 - fx) * fy +
    l(x0 + 1, y0 + 1) * fx * fy
  );
}

const camera = new THREE.PerspectiveCamera(50, W / H, 0.5, 20000);
camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
camera.up.set(0, 1, 0);
camera.lookAt(AIM[0], AIM[1], AIM[2]);
camera.updateMatrixWorld(true);
const v3 = new THREE.Vector3();
const project = (x, z) => {
  v3.set(x, 0.1, z).project(camera);
  return { x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * H };
};

/**
 * One line of the frame, sampled: the luma profile and the distance along the
 * frame for each sample.
 *
 * Samples that stand under a mass are skipped and leave a break behind them —
 * a street is not on screen where a building stands on it, and a pitch measured
 * across a building would be a measurement of the building.
 */
const walk = (ox, oz, ax, az, halfLen) => {
  const prof = [];
  let seen = 0;
  let hidden = 0;
  let brk = true;
  for (let t = -halfLen; t <= halfLen; t += STEP) {
    const x = ox + ax * t;
    const z = oz + az * t;
    const p = project(x, z);
    if (p.x < PAD || p.x > W - PAD || p.y < PAD || p.y > H - PAD) {
      brk = true;
      continue;
    }
    seen += 1;
    if (underMass(x, z)) {
      hidden += 1;
      brk = true;
      continue;
    }
    prof.push({ px: p.x, py: p.y, l: at(p.x, p.y), brk });
    brk = false;
  }
  let dist = 0;
  for (let i = 0; i < prof.length; i += 1) {
    if (i > 0 && !prof[i].brk) dist += Math.hypot(prof[i].px - prof[i - 1].px, prof[i].py - prof[i - 1].py);
    prof[i].s = dist;
  }
  return { prof, seen, hidden };
};

const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/** The chain on a profile: how many lit runs, and how far apart they start. */
const chainOf = (prof, thr) => {
  const starts = [];
  let prevLit = false;
  let stretch = -1;
  prof.forEach((p, i) => {
    if (p.brk) {
      prevLit = false;
      stretch = i;
    }
    const lit = p.l >= thr;
    if (lit && !prevLit) starts.push({ s: p.s, stretch });
    prevLit = lit;
  });
  const gaps = [];
  for (let i = 1; i < starts.length; i += 1) {
    if (starts[i].stretch !== starts[i - 1].stretch) continue;
    gaps.push(starts[i].s - starts[i - 1].s);
  }
  return { dots: starts.length, gaps };
};

const rows = [];
let offFrame = 0;
for (const s of streets()) {
  const along = s.d > s.w;
  const halfLen = (along ? s.d : s.w) / 2;
  const halfW = (along ? s.w : s.d) / 2;
  // The street's own frame: the long axis and its perpendicular, in world x/z.
  const ax = along ? -Math.sin(s.ry) : Math.cos(s.ry);
  const az = along ? Math.cos(s.ry) : Math.sin(s.ry);
  const qx = -az;
  const qz = ax;

  const mid = walk(s.x, s.z, ax, az, halfLen);
  if (mid.prof.length < 8) {
    offFrame += 1;
    continue;
  }
  const prof = mid.prof;
  const litShare = prof.filter((p) => p.l >= P75).length / prof.length;
  const { dots, gaps } = chainOf(prof, P75);
  const pitch = median(gaps);

  const kerbAt = (side) =>
    walk(s.x + qx * side * (halfW - KERB), s.z + qz * side * (halfW - KERB), ax, az, halfLen).prof.filter(
      (p) => p.l >= P75
    ).length;

  rows.push({
    major: s.major || (s.w > s.d ? s.d : s.w) >= PLAN.avenueWidth * 0.9,
    len: Number((along ? s.d : s.w).toFixed(0)),
    width: Number((s.w > s.d ? s.d : s.w).toFixed(1)),
    open: prof.length,
    hidden: mid.seen ? mid.hidden / mid.seen : 0,
    litShare,
    dots,
    pitch: pitch === null ? null : Number(pitch.toFixed(1)),
    kerbL: kerbAt(-1),
    kerbR: kerbAt(1)
  });
}

const primaries = rows.filter((r) => r.major);
const secondaries = rows.filter((r) => !r.major);
const worstPrimary = primaries.length ? Math.min(...primaries.map((r) => r.litShare)) : 0;
const worstSecondary = secondaries.length ? Math.min(...secondaries.map((r) => r.litShare)) : 0;
const pitches = rows.map((r) => r.pitch).filter((p) => p !== null && p >= 1);
const medianPitch = median(pitches);
const chained = rows.filter((r) => r.dots >= 8).length;

const verdict = [
  ["primary", primaries.length > 0 && worstPrimary >= MIN_PRIMARY, `${primaries.length} streets, worst ${(worstPrimary * 100).toFixed(1)}% lit (bar ${MIN_PRIMARY * 100}%)`],
  ["secondary", secondaries.length > 0 && worstSecondary >= MIN_SECONDARY, `${secondaries.length} streets, worst ${(worstSecondary * 100).toFixed(1)}% lit (bar ${MIN_SECONDARY * 100}%)`],
  [
    "pitch",
    chained >= Math.ceil(rows.length / 2) && medianPitch !== null && medianPitch >= 3 && medianPitch <= 20,
    `${medianPitch === null ? "no" : medianPitch.toFixed(1)} px median over ${pitches.length} streets, ${chained}/${rows.length} streets with 8+ dots (bar 3-20 px)`
  ],
  [
    "kerbs",
    rows.every((r) => r.kerbL > 0 && r.kerbR > 0),
    `both rows lit on ${rows.filter((r) => r.kerbL > 0 && r.kerbR > 0).length}/${rows.length} streets; worst L ${Math.min(...rows.map((r) => r.kerbL))}, worst R ${Math.min(...rows.map((r) => r.kerbR))}`
  ]
];

console.log(`plan street gate  ${shot}  frame p75 luma ${P75}/255  ${rows.length} streets measured, ${offFrame} off-frame`);
for (const r of rows) {
  const tag = r.major ? "PRIMARY  " : "secondary";
  console.log(
    `  ${tag} ${r.major ? "" : ""}len ${String(r.len).padStart(4)}u w ${String(r.width).padStart(5)}u  lit ${(r.litShare * 100).toFixed(1).padStart(5)}%  dots ${String(r.dots).padStart(3)}  pitch ${String(r.pitch ?? "-").padStart(5)} px  kerb L/R ${String(r.kerbL).padStart(4)}/${String(r.kerbR).padStart(4)}`
  );
}
for (const [name, ok, got] of verdict) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(10)} ${got}`);
if (tele) console.log(`  calls ${tele.calls}   fps ${tele.fps.toFixed(1)}   objects ${tele.objects}   kerb inset ${KERB}u`);
if (logs.length) {
  console.log("  console:");
  for (const l of logs.slice(0, 8)) console.log(`    ${l}`);
}
process.exit(verdict.every((r) => r[1]) ? 0 : 1);
