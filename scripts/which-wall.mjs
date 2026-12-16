#!/usr/bin/env node
/**
 * which-wall.mjs — which of the chute's boxes actually fills the frame, per frame.
 *
 *   node --experimental-strip-types scripts/which-wall.mjs 668 684 700
 *
 * wipe-coverage says the frame is 100 % covered. It cannot say *by what*, and the
 * first attempt at giving the covered stretch a motion cue put four lit ledges on
 * the void's side walls — which sit at 90 degrees to a falling lens and never
 * enter the picture, so the wipe stayed a still and the geometry change did
 * nothing. This prints, for the frames asked for, the share of the frame each box
 * owns and how far away it is, so detail goes on the surface the lens is looking
 * at rather than the one nearest the man.
 */
import { register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

register(pathToFileURL(join(process.cwd(), "scripts/ts-resolve.mjs")).href, import.meta.url);

const M = await import(pathToFileURL(join(process.cwd(), "src/islands/world/cutscene/motion.ts")).href);
const F = await import(pathToFileURL(join(process.cwd(), "src/islands/world/cutscene/frame.ts")).href);

const BOXES = F.chutePieces().map((b, i) => ({
  ...b,
  label:
    i === 0 ? "flank-L" : i === 1 ? "flank-R" : i === 2 ? "near(z0)" : i === 3 ? "far(z1)" : i % 2 === 0 ? "ledge-L" : "ledge-R"
}));

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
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

const W = 1440, H = 900, NX = 48, NY = 30;
const FRAMES = process.argv.slice(2).map(Number).filter((n) => n > 0);
// --range=662-708 prints one line a frame: how much of it is a soffit rib, and how
// far away. A covered stretch with a 0 % row is a stretch where nothing moves.
const rangeArg = process.argv.find((a) => a.startsWith("--range="));
if (rangeArg) {
  const [a, b] = rangeArg.split("=")[1].split("-").map(Number);
  for (let f = a; f <= b; f++) {
    const shot = M.shotAt((f - 1) / 60);
    const fw = norm(sub(shot.look, shot.pos));
    const r = norm(cross(fw, [0, 1, 0]));
    const u = cross(r, fw);
    const tv = Math.tan((shot.fov * Math.PI) / 360);
    const aspect = W / H;
    let rib = 0;
    let ribT = 0;
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const nx = ((i + 0.5) / NX) * 2 - 1;
        const ny = 1 - ((j + 0.5) / NY) * 2;
        const d = norm([
          fw[0] + r[0] * nx * tv * aspect + u[0] * ny * tv,
          fw[1] + r[1] * nx * tv * aspect + u[1] * ny * tv,
          fw[2] + r[2] * nx * tv * aspect + u[2] * ny * tv
        ]);
        let best = null, bt = Infinity;
        for (const b of BOXES) {
          const tt = hit(shot.pos, d, b);
          if (tt !== null && tt < bt) { bt = tt; best = b; }
        }
        if (best && best.label.startsWith("ledge")) { rib += 1; ribT += bt; }
      }
    const share = rib / (NX * NY);
    console.log(` ${f}  rib ${(share * 100).toFixed(0).padStart(4)}%  at ${share ? (ribT / rib).toFixed(1) : "  —"} m`);
  }
  process.exit(0);
}
for (const f of FRAMES.length ? FRAMES : [656, 668, 684, 700, 708]) {
  const t = (f - 1) / 60;
  const shot = M.shotAt(t);
  const fw = norm(sub(shot.look, shot.pos));
  const r = norm(cross(fw, [0, 1, 0]));
  const u = cross(r, fw);
  const tv = Math.tan((shot.fov * Math.PI) / 360);
  const aspect = W / H;
  const tally = new Map();
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const nx = ((i + 0.5) / NX) * 2 - 1;
      const ny = 1 - ((j + 0.5) / NY) * 2;
      const d = norm([
        fw[0] + r[0] * nx * tv * aspect + u[0] * ny * tv,
        fw[1] + r[1] * nx * tv * aspect + u[1] * ny * tv,
        fw[2] + r[2] * nx * tv * aspect + u[2] * ny * tv
      ]);
      let best = null, bt = Infinity;
      for (const b of BOXES) {
        const tt = hit(shot.pos, d, b);
        if (tt !== null && tt < bt) { bt = tt; best = b; }
      }
      const key = best ? `${best.label} @${bt.toFixed(1)}m` : "open";
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
  const sorted = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 9);
  console.log(`frame ${f} pos ${shot.pos.map((v) => v.toFixed(2)).join(",")} look ${shot.look.map((v) => v.toFixed(2)).join(",")}`);
  for (const [k, v] of sorted) console.log(`   ${((v / (NX * NY)) * 100).toFixed(1).padStart(5)}%  ${k}`);
  console.log(`   camera inside hole? ${shot.pos[0] > F.CHUTE.hole.x0 && shot.pos[0] < F.CHUTE.hole.x1 && shot.pos[2] > F.CHUTE.hole.z0 && shot.pos[2] < F.CHUTE.hole.z1}`);
}
