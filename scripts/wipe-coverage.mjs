#!/usr/bin/env node
/**
 * wipe-coverage.mjs — how much of the frame the chute covers, per film frame.
 *
 *   node --experimental-strip-types scripts/wipe-coverage.mjs
 *   node --experimental-strip-types scripts/wipe-coverage.mjs --hz=120 --grid=96x60
 *
 * The film changes camera from his eyes to beside him without a visible move: he
 * falls into a void in a projecting storey, the walls are the whole picture, the
 * cut happens inside that, and the walls clear onto him already settled. The
 * design only works if the cover is TOTAL at the swap — 100 %, not 96 % with a
 * sliver of wall or of him at the edge — so this counts it rather than hoping.
 *
 * It casts a frustum of rays at the chute's own boxes (`CHUTE`, `chutePieces()` in
 * `frame.ts`, so the harness and the scene cannot disagree) for every film frame
 * and prints the covered share, then answers the four questions the brief asks:
 *
 *   - the swap frame, and the run of frames that are genuinely 100 % covered;
 *   - the reveal frame: the first frame after the swap where he is on screen;
 *   - is the reveal settled — his screen position at the reveal and ten frames
 *     later, in px, on both axes, and his height in px;
 *   - are the belts level and is the ground out of shot on every frame after it.
 *
 * Provenance: reads the module and the geometry, not a capture. It cannot see
 * whether the wipe reads as a building; only a cold watch of the master can.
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
const grid = (argv.find((a) => a.startsWith("--grid=")) ?? "--grid=96x60").split("=")[1].split("x").map(Number);
const [NX, NY] = grid;
const W = 1440;
const H = 900;
const FPS = 60;

const M = await import(pathToFileURL(join(process.cwd(), "src/islands/world/cutscene/motion.ts")).href);
const F = await import(pathToFileURL(join(process.cwd(), "src/islands/world/cutscene/frame.ts")).href);

const BOXES = F.chutePieces();
/**
 * The tower's own mass, as one box — the block he fell off. It is not part of the
 * chute and never counts as cover, but it does stand between the lens and the
 * street, and a ground test that forgets it reports the face's own foot as
 * "street in shot".
 */
const TOWER = {
  x: (F.DECK.x0 + F.DECK.x1) / 2,
  y: -F.STREET / 2,
  z: (F.DECK.z0 + F.DECK.z1) / 2,
  w: F.DECK.x1 - F.DECK.x0,
  h: F.STREET,
  d: F.DECK.z1 - F.DECK.z0
};
const FACE_Z = F.DECK.z1;
const STREET_Y = -F.STREET;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Ray against an axis-aligned box, as a slab test. Returns t of entry or null. */
function hit(o, d, b) {
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    const lo = [b.x - b.w / 2, b.y - b.h / 2, b.z - b.d / 2][i];
    const hi = [b.x + b.w / 2, b.y + b.h / 2, b.z + b.d / 2][i];
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo || o[i] > hi) return null;
      continue;
    }
    const t0 = (lo - o[i]) / d[i];
    const t1 = (hi - o[i]) / d[i];
    tmin = Math.max(tmin, Math.min(t0, t1));
    tmax = Math.min(tmax, Math.max(t0, t1));
    if (tmin > tmax) return null;
  }
  return tmax < 0 ? null : Math.max(tmin, 0);
}

function basis(shot) {
  const f = norm(sub(shot.look, shot.pos));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const tv = Math.tan((shot.fov * Math.PI) / 360);
  return { f, r, u, tv, aspect: W / H };
}

/** Share of the frame whose nearest hit is one of the chute's boxes. */
function coverage(shot) {
  const { f, r, u, tv, aspect } = basis(shot);
  let hitCount = 0;
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const nx = ((i + 0.5) / NX) * 2 - 1;
      const ny = 1 - ((j + 0.5) / NY) * 2;
      const d = norm([f[0] + r[0] * nx * tv * aspect + u[0] * ny * tv, f[1] + r[1] * nx * tv * aspect + u[1] * ny * tv, f[2] + r[2] * nx * tv * aspect + u[2] * ny * tv]);
      let nearest = Infinity;
      for (const b of BOXES) {
        const t = hit(shot.pos, d, b);
        if (t !== null && t < nearest) nearest = t;
      }
      if (nearest < Infinity) hitCount += 1;
    }
  }
  return hitCount / (NX * NY);
}

/** Where a point lands in the frame, in px, and whether it is in front of the lens. */
function project(shot, p) {
  const { f, r, u, tv, aspect } = basis(shot);
  const d = sub(p, shot.pos);
  const z = dot(d, f);
  if (z <= 0.01) return null;
  return {
    x: (dot(d, r) / z / (tv * aspect)) * (W / 2) + W / 2,
    y: H / 2 - (dot(d, u) / z / tv) * (H / 2),
    z
  };
}

/**
 * How much of HIM is on screen, not how much of the frame is covered: a reveal
 * that leaves a sliver of a shoulder is not a reveal. Samples a grid inside his
 * projected box and counts the samples no chute box stands in front of.
 */
function visibleShare(shot, body) {
  const samples = [];
  for (let k = 0; k <= 12; k++) {
    const y = body[1] + (1.8 * k) / 12;
    for (const dx of [-0.35, 0, 0.35]) {
      const p = [body[0] + dx, y, body[2]];
      const d = sub(p, shot.pos);
      const dist = Math.hypot(...d);
      const dir = norm(d);
      let blocked = false;
      for (const b of BOXES) {
        const t = hit(shot.pos, dir, b);
        if (t !== null && t < dist) blocked = true;
      }
      const sp = project(shot, p);
      const onScreen = sp && sp.x >= 0 && sp.x <= W && sp.y >= 0 && sp.y <= H;
      samples.push(!blocked && Boolean(onScreen));
    }
  }
  const seen = samples.filter(Boolean).length;
  return { share: seen / samples.length, seen, total: samples.length };
}

/** The face's belts: the screen angle of a world-horizontal line on it. */
function beltAngle(shot, y) {
  const a = project(shot, [-20, y, FACE_Z]);
  const b = project(shot, [20, y, FACE_Z]);
  if (!a || !b) return null;
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

/** Does any ray in the lower half of the frame reach the street? */
function groundInShot(shot) {
  const { f, r, u, tv, aspect } = basis(shot);
  for (let j = 0; j < 15; j++) {
    for (let i = 0; i < 25; i++) {
      const nx = ((i + 0.5) / 25) * 2 - 1;
      const ny = 1 - ((j + 0.5) / 15) * 2;
      const d = norm([f[0] + r[0] * nx * tv * aspect + u[0] * ny * tv, f[1] + r[1] * nx * tv * aspect + u[1] * ny * tv, f[2] + r[2] * nx * tv * aspect + u[2] * ny * tv]);
      if (d[1] >= -1e-6) continue;
      const t = (STREET_Y - shot.pos[1]) / d[1];
      if (t <= 0) continue;
      const p = [shot.pos[0] + d[0] * t, STREET_Y, shot.pos[2] + d[2] * t];
      // Anything the chute hides does not count; anything the face is behind does
      // not count either — this is about the ground being visible in the frame.
      const towerHit = hit(shot.pos, d, TOWER);
      const chuteHit = BOXES.some((b) => hit(shot.pos, d, b) !== null);
      const towerT = towerHit ?? Infinity;
      const chuteT = chuteHit ? 0 : Infinity;
      if (towerT === Infinity && chuteT === Infinity && Math.abs(p[0]) < 200 && Math.abs(p[2] - F.ALLEY.z) < 200) {
        return { frame: p };
      }
    }
  }
  return null;
}

const FROM = num("frame0", Math.round(M.WIPE.t0 * FPS));
// Through the whole fall band, not just the wipe: the belts, the ground and his
// steadiness are promises about every frame after the reveal, not about five.
const TO = num("frame1", Math.round(M.BAND.fall * FPS));
const SWAP = Math.round(M.WIPE.swap * FPS);

console.log(`wipe-coverage  ${NX}x${NY} rays  ${W}x${H}  swap at ${M.WIPE.swap.toFixed(2)} s (film frame ${SWAP})`);
console.log(`chute          x ${F.CHUTE.x0}..${F.CHUTE.x1}  y ${F.CHUTE.y0}..${F.CHUTE.y1}  z ${F.CHUTE.z0.toFixed(2)}..${F.CHUTE.z1}  hole x ${F.CHUTE.hole.x0}..${F.CHUTE.hole.x1} z ${F.CHUTE.hole.z0}..${F.CHUTE.hole.z1}`);
console.log("");
console.log(" frame     t   covered   him      his x    his y   height   seen   belts   ground");

let full = 0;
let firstFull = null;
let lastFull = null;
let reveal = null;
let swapCovered = null;
const rows = [];
for (let f = FROM; f <= TO; f++) {
  const t = (f - 1) / FPS;
  const shot = M.shotAt(t);
  const cov = coverage(shot);
  const body = M.shotAt(t).body;
  const feet = project(shot, body);
  const head = project(shot, [body[0], body[1] + 1.8, body[2]]);
  const onScreen = Boolean(feet && head && feet.x > 0 && feet.x < W && feet.y > 0 && feet.y < H);
  const cx = feet && head ? (feet.x + head.x) / 2 : null;
  const heightPx = feet && head ? Math.abs(feet.y - head.y) : null;
  const belt = beltAngle(shot, body[1] - 4);
  const ground = groundInShot(shot);
  const vis = visibleShare(shot, body);
  rows.push({ f, t, cov, cx, cy: feet?.y ?? null, heightPx, onScreen, belt, ground: Boolean(ground), vis: vis.share });
  if (cov >= 0.999) {
    full += 1;
    if (firstFull === null) firstFull = f;
    lastFull = f;
  }
  if (f === SWAP) swapCovered = cov;
  // The reveal is the first frame after the swap where he is COMPLETELY visible:
  // the walls clear onto him, they do not uncover him a shoulder at a time.
  if (!reveal && f > SWAP && vis.share >= 1) reveal = rows[rows.length - 1];
  const flag = f === SWAP ? " <-SWAP" : "";
  if (f % 3 === 0 || f === SWAP) {
    console.log(
      ` ${String(f).padStart(5)} ${t.toFixed(3).padStart(6)} ${(cov * 100).toFixed(1).padStart(8)}%  ${onScreen ? " in" : "out"}   ${cx === null ? "   —" : cx.toFixed(0).padStart(6)} ${feet ? feet.y.toFixed(0).padStart(8) : "       —"} ${heightPx === null ? "    —" : heightPx.toFixed(0).padStart(6)}  ${`${(vis.share * 100).toFixed(0)}%`.padStart(5)}  ${belt === null ? "  —" : `${belt.toFixed(2)}°`.padStart(6)}  ${ground ? "STREET" : "clear"}${flag}`
    );
  }
}

console.log("");
console.log(`fully covered frames: ${full}${full ? `  (${firstFull}..${lastFull}, ${((lastFull - firstFull + 1) / FPS).toFixed(2)} s)` : ""}`);
console.log(`coverage at the swap (frame ${SWAP}): ${(swapCovered * 100).toFixed(2)}%`);
if (reveal) {
  const later = rows.find((r) => r.f === reveal.f + 10);
  console.log(`reveal: frame ${reveal.f} (t ${reveal.t.toFixed(3)}), his centre x ${reveal.cx.toFixed(0)} px, height ${reveal.heightPx.toFixed(0)} px, ${reveal.vis * 100}% of him visible`);
  const firstSliver = rows.find((r) => r.f > SWAP && r.vis > 0);
  if (firstSliver) console.log(`  first sliver of him at frame ${firstSliver.f} (${firstSliver.vis * 100}% visible), fully visible ${reveal.f - firstSliver.f} frames later`);
  if (later) {
    console.log(`  ten frames later (${later.f}): x ${later.cx.toFixed(0)} px, height ${later.heightPx.toFixed(0)} px  ->  drift ${(later.cx - reveal.cx).toFixed(1)} px, scale ${(later.heightPx - reveal.heightPx).toFixed(1)} px`);
  }
} else {
  console.log("reveal: he is never on screen in this window — the wipe does not open onto him");
}

const after = rows.filter((r) => reveal && r.f >= reveal.f);
const badBelt = after.filter((r) => r.belt !== null && Math.abs(r.belt) > 2);
const groundFrames = after.filter((r) => r.ground);
console.log(`after the reveal, ${after.length} frames: belts worst ${after.reduce((a, r) => Math.max(a, Math.abs(r.belt ?? 0)), 0).toFixed(2)}° (${badBelt.length} over 2°), ground in shot ${groundFrames.length}`);

const ok = full > 0 && swapCovered >= 0.999 && reveal !== null && badBelt.length === 0 && groundFrames.length === 0;
process.exit(ok ? 0 : 1);
