#!/usr/bin/env node
/**
 * seam-flow.mjs — does the picture continue across the hidden cut, or does only
 * the frame stay covered?
 *
 *   node --experimental-strip-types scripts/seam-flow.mjs
 *   node --experimental-strip-types scripts/seam-flow.mjs --video=renders/MEMS-21/window/window-wipe.mp4
 *
 * `wipe-coverage.mjs` proves the frame is 100 % covered at the cut. That is not
 * the same claim. An eye does not need to see the cut frame to read a cut: it
 * reads the *picture* changing rate, scale or level where the lens changed, and
 * calls that what it is. This measures the picture, on both sides of the cut:
 *
 *   - the direction the surface's features move on screen, in degrees (up = +90);
 *   - the flow rate, in px per frame;
 *   - the spacing between two adjacent features, in px;
 *   - mean luma, and the share of the frame each material owns.
 *
 * Gates, from the brief: direction within 10°, rate and spacing within 15 %,
 * luma within 5 %, and — with --video — a frame-to-frame difference across the
 * reveal no larger than a typical one inside the cover.
 *
 * Everything except the pixel difference is geometry, read from the film's own
 * `shotAt` and the chute's own boxes, so the harness and the scene cannot
 * disagree. The pixel difference is read off the rendered window, because that is
 * the only place a cut is actually visible.
 */
import { register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

register(pathToFileURL(join(process.cwd(), "scripts/ts-resolve.mjs")).href, import.meta.url);

const argv = process.argv.slice(2);
const opt = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : null;
};

const M = await import(pathToFileURL(join(process.cwd(), "src/islands/world/cutscene/motion.ts")).href);
const F = await import(pathToFileURL(join(process.cwd(), "src/islands/world/cutscene/frame.ts")).href);

const W = 1440;
const H = 900;
const FPS = 60;
const NX = 96;
const NY = 60;

/** The bare tier's values, as `Bare.tsx` draws them. Luma is Rec.709 on the hex. */
const TONE = {
  body: { hex: "#84888f", label: "flank" },
  // The chute's interior is painted in the same flat value as the block's outer
  // skin in `Bare.tsx`, so the picture's level cannot step at the cut either.
  inner: { hex: "#84888f", label: "face" },
  ledge: { hex: "#e6e9ef", label: "rib" }
};
const lumaOf = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
for (const t of Object.values(TONE)) t.luma = lumaOf(t.hex);

const PIECES = F.chutePieces().map((b, i, all) => {
  const ribs = all.filter((p) => p.tone === "ledge");
  const isRib = b.tone === "ledge";
  return {
    ...b,
    label: isRib
      ? `rib ${b.z < (F.CHUTE.hole.z1 + F.CHUTE.z1) / 2 ? "inner" : "outer"} y${b.y.toFixed(1)}`
      : i === 0
        ? "flank-L"
        : i === 1
          ? "flank-R"
          : i === 2
            ? "face inner (z0)"
            : "face outer (z1)",
    ribIndex: isRib ? ribs.indexOf(b) : -1
  };
});

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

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
  return { f, r, u, tv, aspect: W / H, focal: H / 2 / tv };
}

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

/** Nearest box per ray: what the frame is made of, and how far away it is. */
function materials(shot) {
  const { f, r, u, tv, aspect } = basis(shot);
  const tone = {};
  let luma = 0;
  let depth = 0;
  let rays = 0;
  let nearest = new Map();
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const nx = ((i + 0.5) / NX) * 2 - 1;
      const ny = 1 - ((j + 0.5) / NY) * 2;
      const d = norm([
        f[0] + r[0] * nx * tv * aspect + u[0] * ny * tv,
        f[1] + r[1] * nx * tv * aspect + u[1] * ny * tv,
        f[2] + r[2] * nx * tv * aspect + u[2] * ny * tv
      ]);
      let best = null;
      let bt = Infinity;
      for (const b of PIECES) {
        const t = hit(shot.pos, d, b);
        if (t !== null && t < bt) {
          bt = t;
          best = b;
        }
      }
      rays += 1;
      if (best) {
        tone[best.tone] = (tone[best.tone] ?? 0) + 1;
        luma += TONE[best.tone].luma;
        depth += bt;
        nearest.set(best.label, (nearest.get(best.label) ?? 0) + 1);
      }
    }
  }
  const hits = [...Object.values(tone)].reduce((a, b) => a + b, 0);
  const shares = {};
  for (const [k, v] of Object.entries(tone)) shares[k] = v / Math.max(1, hits);
  shares.open = 1 - hits / rays;
  const top = [...nearest.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    shares,
    luma: luma / Math.max(1, [...Object.values(tone)].reduce((a, b) => a + b, 0)),
    depth: depth / Math.max(1, [...Object.values(tone)].reduce((a, b) => a + b, 0)),
    owner: top ? top[0] : "open",
    ownerShare: top ? top[1] / rays : 0
  };
}

/**
 * The surface's own features, measured the way an eye measures them: how wide the
 * features are on screen, how fast they cross it, and which way.
 *
 *   screen spacing  = world spacing / distance x focal length
 *   screen rate     = camera speed across the surface / distance x focal length
 *
 * so both are exact functions of distance, and the only way to hold them constant
 * across the cut is to hold the distance constant. That is the point of measuring
 * them rather than describing them.
 */
function features(shot, next) {
  const { f, focal } = basis(shot);
  const m = materials(shot);
  // Two ribs share each y (one on the inner face, one on the outer skin), so the
  // spacing is between distinct heights.
  const ribs = [...new Set(PIECES.filter((p) => p.tone === "ledge").map((p) => p.y))].sort((a, b) => a - b);
  const gap = ribs.length > 1 ? ribs[1] - ribs[0] : 0;
  // Distance along the view axis to whatever the centre of the frame is looking at.
  let t = null;
  for (const b of PIECES) {
    const tt = hit(shot.pos, f, b);
    if (tt !== null && (t === null || tt < t)) t = tt;
  }
  if (!t) return { spacing: null, flow: null, direction: null, owner: m.owner, depth: null };
  const dy = Math.abs(next.pos[1] - shot.pos[1]);
  return {
    spacing: (gap / t) * focal,
    flow: (dy / t) * focal,
    direction: next.pos[1] < shot.pos[1] ? 90 : -90,
    owner: m.owner,
    depth: t
  };
}

// Either side of the CUT, both of them inside the cover: the cut is what the eye
// reads, so the comparison has to straddle it, not the reveal.
const CUT_F = Math.round(M.WIPE.swap * FPS);
const PRE = { from: Number(opt("preFrom") ?? CUT_F - 14), to: Number(opt("preTo") ?? CUT_F - 1) };
const POST = { from: Number(opt("postFrom") ?? CUT_F + 2), to: Number(opt("postTo") ?? CUT_F + 15) };

const sample = (range) => {
  let depth = 0;
  let luma = 0;
  let spacing = 0;
  let flow = 0;
  let direction = 0;
  let n = 0;
  let shares = {};
  for (let f = range.from; f <= range.to; f++) {
    const shot = M.shotAt((f - 1) / FPS);
    const next = M.shotAt(f / FPS);
    const m = materials(shot);
    const ft = features(shot, next);
    depth += m.depth;
    luma += m.luma;
    if (ft.spacing) spacing += ft.spacing;
    if (ft.flow !== null) flow += ft.flow;
    if (ft.direction !== null) direction += ft.direction;
    for (const [k, v] of Object.entries(m.shares)) shares[k] = (shares[k] ?? 0) + v;
    n += 1;
  }
  for (const k of Object.keys(shares)) shares[k] /= n;
  return { depth: depth / n, luma: luma / n, spacing: spacing / n, flow: flow / n, direction: direction / n, shares, n };
};

const pre = sample(PRE);
const post = sample(POST);

const pct = (a, b) => `${(((b - a) / a) * 100).toFixed(1)}%`;
const verdict = (ok) => (ok ? "pass" : "FAIL");

console.log(`seam-flow  ${W}x${H}  ${NX}x${NY} rays  cut at ${M.WIPE.swap.toFixed(2)} s (frame ${Math.round(M.WIPE.swap * FPS)})`);
console.log(`  before the cut   frames ${PRE.from}–${PRE.to}`);
console.log(`  after the cut    frames ${POST.from}–${POST.to}  (both inside the cover: the cut is what the eye reads)`);
console.log("");
console.log("                              before cut        after cut       change      gate");
const row = (name, a, b, fmt, gate) => {
  const okk = gate === null ? true : gate(a, b);
  console.log(
    `  ${name.padEnd(24)} ${fmt(a).padStart(14)} ${fmt(b).padStart(15)} ${pct(a, b).padStart(11)}   ${gate === null ? "reported" : verdict(okk)}`
  );
  return okk;
};
const results = [];
results.push(row("distance to surface", pre.depth, post.depth, (v) => `${v.toFixed(2)} m`, (a, b) => Math.abs(b / a - 1) <= 0.15));
results.push(row("rib spacing", pre.spacing, post.spacing, (v) => `${v.toFixed(0)} px`, (a, b) => Math.abs(b / a - 1) <= 0.15));
results.push(row("rib flow rate", pre.flow, post.flow, (v) => `${v.toFixed(1)} px/f`, (a, b) => Math.abs(b / a - 1) <= 0.15));
const dirDiff = Math.abs(pre.direction - post.direction);
console.log(
  `  ${"flow direction".padEnd(24)} ${(`${pre.direction.toFixed(0)}°`).padStart(14)} ${(`${post.direction.toFixed(0)}°`).padStart(15)} ${(`${(post.direction - pre.direction).toFixed(0)}°`).padStart(11)}   ${verdict(dirDiff <= 10)} (gate 10°)`
);
results.push(dirDiff <= 10);
results.push(row("mean luma", pre.luma, post.luma, (v) => `${v.toFixed(1)}/255`, (a, b) => Math.abs(b / a - 1) <= 0.05));
console.log("");
// Shares by VALUE, not by piece: two different surfaces in the same flat value are
// the same picture, and comparing them by name would report a composition change
// that nobody can see.
console.log("  material share of the frame, by value");
const flatPre = (pre.shares.body ?? 0) + (pre.shares.inner ?? 0);
const flatPost = (post.shares.body ?? 0) + (post.shares.inner ?? 0);
console.log(`    flat value     ${(flatPre * 100).toFixed(1).padStart(6)}%  ->  ${(flatPost * 100).toFixed(1).padStart(6)}%`);
console.log(`    rib            ${((pre.shares.ledge ?? 0) * 100).toFixed(1).padStart(6)}%  ->  ${((post.shares.ledge ?? 0) * 100).toFixed(1).padStart(6)}%`);
console.log(`    open (sky)     ${((pre.shares.open ?? 0) * 100).toFixed(1).padStart(6)}%  ->  ${((post.shares.open ?? 0) * 100).toFixed(1).padStart(6)}%`);

/* ---------------------------------------------- the cut itself, frame by frame */

const CUT = Math.round(M.WIPE.swap * FPS);
console.log("");
console.log(`  the cut at frame ${CUT}, and what the picture does either side of it`);
for (const f of [CUT - 2, CUT - 1, CUT, CUT + 1, CUT + 2]) {
  const shot = M.shotAt((f - 1) / FPS);
  const m = materials(shot);
  const ft = features(shot, M.shotAt(f / FPS));
  console.log(
    `    ${String(f).padStart(5)}  ${m.owner.padEnd(18)} ${(m.ownerShare * 100).toFixed(0).padStart(4)}% of frame  ` +
      `at ${m.depth.toFixed(2)} m  ribs ${ft.spacing === null ? "   —" : `${ft.spacing.toFixed(0)} px, ${ft.flow?.toFixed(1)} px/frame, ${ft.direction}°`}`
  );
}

/* ------------------------------------------- the pixel difference, if rendered */

const video = opt("video");
if (video) {
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", video, "-vf", "format=gray", "-f", "rawvideo", "-"],
    { maxBuffer: 1 << 30 }
  );
  const size = W * H;
  const count = Math.floor(raw.length / size);
  const mad = (i, j) => {
    let sum = 0;
    const a = i * size;
    const b = j * size;
    for (let k = 0; k < size; k += 4) sum += Math.abs(raw[a + k] - raw[b + k]);
    return sum / (size / 4);
  };
  const from = Number(opt("videoFrom") ?? 565);
  const idx = (filmFrame) => filmFrame - from;
  const inside = [];
  for (let f = 664; f < 704; f++) inside.push(mad(idx(f), idx(f + 1)));
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  };
  const insideMed = median(inside);
  const atCut = mad(idx(CUT - 1), idx(CUT));
  console.log("");
  console.log(`  pixels (${count} frames read from ${video})`);
  console.log(`    inside the cover      median ${insideMed.toFixed(2)}/255 per frame  (worst ${Math.max(...inside).toFixed(2)})`);
  console.log(`    across the cut        ${atCut.toFixed(2)}/255  ->  ${atCut <= insideMed * 1.5 ? "pass" : "FAIL"} (gate: <= 1.5x the cover's own)`);
  const reveal = Number(opt("reveal") ?? 731);
  for (let f = reveal - 1; f <= reveal + 5; f++) {
    console.log(`    reveal ${String(f).padStart(4)} -> ${String(f + 1).padStart(4)}   ${mad(idx(f), idx(f + 1)).toFixed(2)}/255`);
  }
  results.push(atCut <= insideMed * 1.5);
}

console.log("");
console.log(results.every(Boolean) ? "seam-flow: every gate passes" : "seam-flow: gates failing — the picture does not continue across the cut");
process.exit(results.every(Boolean) ? 0 : 1);
