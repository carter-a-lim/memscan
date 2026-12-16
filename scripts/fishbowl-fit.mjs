/**
 * Joint ring search.
 *
 * One tower at a time cannot compose a fishbowl: the five crowns have to spread
 * across the frame *and* stay clear of each other's plazas and of the cutscene's
 * own frontages. So: sample a polar grid per tower, then pick the quartet whose
 * crowns are furthest apart on screen while no two towers come inside their
 * clear radii.
 *
 *   node scripts/fishbowl-fit.mjs
 */
const ALT_SCALE = (1.7 * 70) / 380;
const M = 1 / ALT_SCALE;
const STREET = 170;
const ORIGIN_Z = -1309;
const worldFrame = (p) => [p[0] * ALT_SCALE, (STREET + p[1]) * ALT_SCALE, ORIGIN_Z + p[2] * ALT_SCALE];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
function lens(pos, look, fovDeg, aspect) {
  const f = norm(sub(look, pos));
  const r = norm(cross(f, [0, 1, 0]));
  return { pos, f, r, u: cross(r, f), tanV: Math.tan((fovDeg * Math.PI) / 360), aspect };
}
function project(L, p) {
  const d = sub(p, L.pos);
  const z = dot(d, L.f);
  if (z <= 0.001) return null;
  return { x: dot(d, L.r) / z / (L.tanV * L.aspect), y: dot(d, L.u) / z / L.tanV };
}
function blocked(cam, p, box) {
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i += 1) {
    const d = p[i] - cam[i];
    if (Math.abs(d) < 1e-9) {
      if (cam[i] < box[i][0] || cam[i] > box[i][1]) return false;
      continue;
    }
    let a = (box[i][0] - cam[i]) / d;
    let b = (box[i][1] - cam[i]) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return t0 > 0.001 && t0 < 1;
}

const cam = worldFrame([3.2, -STREET + 3.4, 583.2]);
const L = lens(cam, worldFrame([40, -74, 600]), 100, 1440 / 900);
const Y = (m) => m * ALT_SCALE;
const Z = (c) => ORIGIN_Z + c * ALT_SCALE;
const occluders = [
  [[6.26, 25.0], [0, Y(170)], [Z(137.5), Z(588)]],
  [[-25.0, -6.26], [0, Y(170)], [Z(137.5), Z(588)]]
];

const MEMS = { x: 0, z: -1330 };
const inSet = (x, z) => x > -34 && x < 34 && z > -1285 && z < -1105;
const inPlaza = (x, z) => Math.hypot(x, z + 900) < 86;
const inMems = (x, z) => Math.hypot(x - MEMS.x, z - MEMS.z) < 62;
const inLandmark = (x, z) =>
  [[120, -1200], [-130, -1300], [86, -260], [-92, -430], [104, -600], [-110, -180]].some(([lx, lz]) => Math.hypot(x - lx, z - lz) < 34);

const TOWERS = [
  { name: "VORA", h: 380, clear: 86, rot: 0, to: [0.72, 0.2] },
  { name: "VOCAVIEW", h: 300, clear: 74, rot: 18, to: [0.45, -0.3] },
  { name: "OFFMENU", h: 241.6, clear: 92, rot: -14, to: [0.1, -0.65] },
  { name: "CAMPUSCOMPASS", h: 220, clear: 54, rot: 26, to: [0.35, 0.35] }
];

const EDGE = 0.8;
const grid = TOWERS.map((t) => {
  const out = [];
  for (let r = 40; r <= 230; r += 2) {
    for (let b = -179; b < 180; b += 2) {
      const rad = (b * Math.PI) / 180;
      const x = cam[0] + Math.sin(rad) * r;
      const z = cam[2] + Math.cos(rad) * r;
      if (inSet(x, z) || inPlaza(x, z) || inMems(x, z) || inLandmark(x, z)) continue;
      const crown = [x, Y(t.h), z];
      const n = project(L, crown);
      if (!n || Math.abs(n.x) > EDGE || Math.abs(n.y) > EDGE) continue;
      if (occluders.some((box) => blocked(cam, crown, box))) continue;
      if (occluders.some((box) => blocked(cam, [x, Y(t.h * 0.45), z], box))) continue;
      out.push({ x: +x.toFixed(1), z: +z.toFixed(1), r, b, nx: n.x, ny: n.y, distM: Math.round(r * M) });
    }
  }
  return out;
});

TOWERS.forEach((t, i) => console.log(`${t.name.padEnd(14)} ${grid[i].length} candidates`));

const memsCrown = project(L, [MEMS.x, Y(620), MEMS.z]);
console.log(`MEMS fixed at (${MEMS.x}, ${MEMS.z}) → ndc ${memsCrown.x.toFixed(2)} / ${memsCrown.y.toFixed(2)}`);

/** Greedy: pick the candidate that is furthest from everything already chosen. */
function fit(order) {
  const chosen = [{ nx: memsCrown.x, ny: memsCrown.y, x: MEMS.x, z: MEMS.z, clear: 46 }];
  const picks = [];
  for (const i of order) {
    const t = TOWERS[i];
    let best = null;
    for (const c of grid[i]) {
      let ok = true;
      for (const p of chosen) {
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < Math.max(t.clear, p.clear) * 1.05) {
          ok = false;
          break;
        }
        if (Math.hypot(c.nx - p.nx, c.ny - p.ny) < 0.3) ok = false;
      }
      if (!ok) continue;
      const err = Math.hypot(c.nx - t.to[0], c.ny - t.to[1]);
      if (!best || err < best.err) best = { ...c, err };
    }
    if (!best) {
      console.log(`  no room for ${t.name} after ${picks.map((p) => p.name).join(", ")}`);
      return null;
    }
    picks.push({ ...best, name: t.name, gap: 1 - best.err });
    chosen.push({ ...best, clear: t.clear });
  }
  return picks;
}

const orders = [
  [0, 1, 2, 3],
  [1, 0, 3, 2],
  [3, 2, 1, 0],
  [2, 3, 0, 1],
  [1, 2, 0, 3],
  [3, 0, 2, 1]
];
let winner = null;
for (const order of orders) {
  const picks = fit(order);
  if (!picks) continue;
  const xs = picks.map((p) => p.nx).concat([memsCrown.x]);
  const ys = picks.map((p) => p.ny).concat([memsCrown.y]);
  const spread = Math.min(...picks.map((p) => p.gap));
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  const score = spanX + spanY + 2 * spread;
  console.log(`order ${order.join("")} → spanX ${spanX.toFixed(2)} spanY ${spanY.toFixed(2)} minGap ${spread.toFixed(2)} score ${score.toFixed(2)}`);
  if (!winner || score > winner.score) winner = { score, picks, order };
}
if (winner) {
  console.log(`\nWINNER order ${winner.order.join("")}`);
  for (const p of winner.picks) {
    console.log(`  ${p.name.padEnd(14)} (${String(p.x).padStart(6)}, ${String(p.z).padStart(7)})  ${String(p.distM).padStart(4)} m  ndc ${p.nx.toFixed(2).padStart(6)} / ${p.ny.toFixed(2).padStart(6)}`);
  }
}
