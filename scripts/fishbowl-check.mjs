/**
 * Project a named set of placements into the street shot, the alley shot and
 * the four settled stations.
 *
 *   node scripts/fishbowl-check.mjs            # reads src/islands/world/heroes.json
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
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
  const u = cross(r, f);
  return { pos, f, r, u, tanV: Math.tan((fovDeg * Math.PI) / 360), aspect, fov: fovDeg };
}
function project(L, p) {
  const d = sub(p, L.pos);
  const z = dot(d, L.f);
  const elev = (Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180) / Math.PI;
  const bearing = (Math.atan2(d[0], d[2]) * 180) / Math.PI;
  if (z <= 0.001) return { in: false, x: NaN, y: NaN, elev, bearing };
  const x = dot(d, L.r) / z / (L.tanV * L.aspect);
  const y = dot(d, L.u) / z / L.tanV;
  return { in: Math.abs(x) <= 1 && Math.abs(y) <= 1, x, y, elev, bearing };
}

const slots = JSON.parse(readFileSync(join(root, "src/islands/world/heroes.json"), "utf8"));
const aspect = 1440 / 900;

const LENSES = {
  fishbowl: lens(worldFrame([3.2, -STREET + 3.4, 583.2]), worldFrame([40, -74, 600]), 100, aspect),
  alley: lens(worldFrame([0, -STREET + 1.8, 588]), worldFrame([0, -STREET + 6, 618]), 62, aspect),
  crash: lens(worldFrame([3.2, -STREET + 3.4, 583.2]), worldFrame([0, -168.6, 594]), 50, aspect)
};

for (const [name, L] of Object.entries(LENSES)) {
  console.log(`\n== ${name}: fov ${L.fov}, camera bearing ${((Math.atan2(L.f[0], L.f[2]) * 180) / Math.PI).toFixed(1)}°, pitch ${((Math.asin(L.f[1]) * 180) / Math.PI).toFixed(1)}°`);
  let n = 0;
  for (const s of slots) {
    const base = [s.position[0], 0, s.position[2]];
    const crown = [s.position[0], s.heightM / M, s.position[2]];
    const top = project(L, crown);
    const foot = project(L, base);
    const distM = Math.hypot(base[0] - L.pos[0], base[2] - L.pos[2]) * M;
    if (top.in) n += 1;
    console.log(
      `   ${s.name.padEnd(14)} ${Math.round(distM).toString().padStart(5)} m  crown ${top.in ? "IN " : "out"} x ${top.x.toFixed(2).padStart(6)} y ${top.y.toFixed(2).padStart(6)}  elev ${top.elev.toFixed(1).padStart(5)}°  bearing ${top.bearing.toFixed(0).padStart(4)}°  foot ${foot.in ? "in" : "out"}`
    );
  }
  console.log(`   ${n}/5 crowns in frame`);
}
