/**
 * Two questions the sidecar can answer without a camera: is the ground in the
 * shot, and is he in it.
 *
 * The first is a ray cast. Carter's rule is that the fall never shows anything to
 * land on; that was proved once by eye and once on older geometry, and the bare
 * tier has changed twice since — so every frame of the film is cast, not sampled:
 * a 25x15 grid through the frame, each ray intersected with the street plane, and
 * a ray counts only if it crosses that plane in front of the camera and inside the
 * set. A single frame with one such ray is a frame with ground in it.
 *
 * The second is a projection. "There is no figure at the street" is a question
 * about which side of the lens he is on, and the sidecar knows his cutscene
 * position and the camera's world one, so the transform in `frame.ts` puts them in
 * the same space: the answer is in-frame or behind, in numbers, before anyone
 * argues about whether he is too small to see.
 *
 *   node scripts/film-check.mjs --jsonl=renders/MEMS-21/walk-bare.telemetry.jsonl
 *
 *   --jsonl   the walk sidecar          renders/MEMS-21/walk-bare.telemetry.jsonl
 *   --size    the frame                1440x900
 *   --from    first frame               1
 *   --to      last frame                1824
 *   --show    frames to report in full  (default: the band boundaries and the last)
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = (() => {
  const out = {};
  for (const arg of process.argv.slice(2)) {
    const [k, v] = arg.replace(/^--/, "").split("=");
    out[k] = v === undefined ? "1" : v;
  }
  return out;
})();

const jsonl = resolve(root, argv.jsonl || "renders/MEMS-21/walk-bare.telemetry.jsonl");
const [W, H] = (argv.size || "1440x900").split("x").map(Number);
const rows = readFileSync(jsonl, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const from = Number(argv.from || 1);
const to = Number(argv.to || rows.length);

/* The transform `frame.ts` applies to the set, and the camera's own euler. Both
 * literals are read from the source by hand: STREET 170, ORIGIN_Z −1309,
 * SET_SCALE = 1.7 * BLOCK_MAX_H / 380 with BLOCK_MAX_H 70. */
const STREET = 170;
const ORIGIN_Z = -1309;
const S = (1.7 * 70) / 380;
const toWorld = (p) => [p[0] * S, (STREET + p[1]) * S, ORIGIN_Z + p[2] * S];

const basis = (rot) => {
  const [rx, ry, rz] = rot;
  const ca = Math.cos(rx), sa = Math.sin(rx);
  const cb = Math.cos(ry), sb = Math.sin(ry);
  const cc = Math.cos(rz), sc = Math.sin(rz);
  return {
    right: [cb * cc, ca * sc + sa * sb * cc, sa * sc - ca * sb * cc],
    up: [-cb * sc, ca * cc - sa * sb * sc, sa * cc + ca * sb * sc],
    fwd: [-sb, -sa * cb, -ca * cb]
  };
};

const GROUND = 0; // world y of the street, by the transform's own construction
const REACH = 600; // the ground plane's half-width in world units, generously

const groundShare = (row) => {
  const { right, up, fwd } = basis(row.rot);
  const [fx, fy] = [Math.tan(((row.fov ?? 50) / 2) * Math.PI / 180), 0];
  const tanV = fy || fx;
  const tanH = tanV * (W / H);
  let hits = 0, n = 0;
  for (let gy = -10; gy <= 10; gy += 1) {
    for (let gx = -12; gx <= 12; gx += 1) {
      const xt = (gx / 12) * 0.94 * tanH;
      const yt = (gy / 10) * 0.94 * tanV;
      const d = [
        fwd[0] + right[0] * xt + up[0] * yt,
        fwd[1] + right[1] * xt + up[1] * yt,
        fwd[2] + right[2] * xt + up[2] * yt
      ];
      n += 1;
      if (d[1] >= -1e-6) continue;
      const t = (GROUND - row.pos[1]) / d[1];
      if (t <= 0) continue;
      const px = row.pos[0] + d[0] * t - ORIGIN_Z;
      const pz = row.pos[2] + d[2] * t - ORIGIN_Z;
      if (Math.hypot(px, pz) < REACH) hits += 1;
    }
  }
  return hits / n;
};

const project = (row, world) => {
  const { right, up, fwd } = basis(row.rot);
  const d = [world[0] - row.pos[0], world[1] - row.pos[1], world[2] - row.pos[2]];
  const z = d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2];
  const tanV = Math.tan(((row.fov ?? 50) / 2) * Math.PI / 180);
  if (z <= 0.01) return { behind: true, z };
  return {
    behind: false,
    z,
    ndcX: (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / z / (tanV * (W / H)),
    ndcY: (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z / tanV
  };
};

const bands = new Map();
const peak = new Map();
const shown = new Set(
  (argv.show ? argv.show.split(",").map(Number) : [1, 493, 583, 615, 726, 1393, 1537, 1591, 1651, 1669, 1750, rows.length])
);

const report = [];
for (const row of rows) {
  if (row.i < from || row.i > to) continue;
  const share = groundShare(row);
  const band = `${row.band}/${row.pose}`;
  bands.set(band, (bands.get(band) ?? 0) + (share > 0 ? 1 : 0));
  const prev = peak.get(row.band) ?? { share: 0, frame: 0 };
  if (share > prev.share) peak.set(row.band, { share, frame: row.i });

  const body = row.body ? toWorld(row.body) : null;
  const feet = body ? project(row, body) : null;
  const head = body ? project(row, [body[0], body[1] + 1.8 * S, body[2]]) : null;
  if (shown.has(row.i) || row.i === rows[rows.length - 1].i) {
    report.push({
      i: row.i,
      band,
      t: Number(row.t?.toFixed?.(2) ?? row.t),
      groundPct: +(share * 100).toFixed(1),
      body: feet
        ? feet.behind
          ? `behind the lens (${feet.z.toFixed(1)} m)`
          : `x ${(feet.ndcX * 100).toFixed(0)}% y ${(feet.ndcY * 100).toFixed(0)}% ` +
            `${feet.ndcX > 1 || feet.ndcX < -1 || feet.ndcY > 1 || feet.ndcY < -1 ? "OUT" : "in"} ` +
            `at ${feet.z.toFixed(1)} m, ${Math.abs((head.ndcY - feet.ndcY) * (H / 2)).toFixed(0)} px tall`
        : "no body"
    });
  }
}

console.log(`# ${jsonl.replace(root + "\\", "").replace(root + "/", "")}`);
console.log(`${rows.length} frames, ${W}x${H}\n`);
console.log("## Ground in frame, by band (frames with any)");
for (const [band, n] of bands) {
  const p = peak.get(band.split("/")[0]) ?? { share: 0, frame: 0 };
  console.log(`  ${band.padEnd(14)} ${String(n).padStart(4)} frames   peak ${(p.share * 100).toFixed(1)}% at ${p.frame}`);
}
console.log("\n## The figure, where the sidecar says he is");
for (const r of report) console.log(`  ${String(r.i).padStart(4)}  ${r.band.padEnd(13)} ground ${String(r.groundPct).padStart(5)}%  ${r.body}`);
