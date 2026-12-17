#!/usr/bin/env node
/**
 * The plan beat's massing gate: how dark the district reads, how much of it
 * glows, and what shape its blocks are.
 *
 *   node scripts/plan-mass-gate.mjs
 *   node scripts/plan-mass-gate.mjs --url=http://127.0.0.1:4471 --out=renders/MEMS-29/plan
 *   node scripts/plan-mass-gate.mjs --json=../work/mass.json
 *
 * Photographs `/plan` at 1440 x 900 with the lens stepped to the plan pose, then
 * measures the still and `ref/city-plan-target.jpg` through the same function:
 *
 *   dark share    pixels below luma 12, as a share of the frame
 *   lit share     pixels at luma 96 or above
 *   mean luma     of the whole frame
 *
 * The histogram is taken at the frame's own resolution, not on a downscale: an
 * area filter mixes a lit window into the dark roof around it, and a dark-share
 * bar read off a 160x100 thumbnail is a bar on a different number.
 *
 * The shape census is read out of the plan's own modules from inside the page —
 * `/src/islands/plan/plan.ts` and `plan-shapes.ts` as the dev server serves them
 * — so the census counts the footprints the renderer bakes, not a copy of them.
 * A footprint is a rectangle when it has four vertices; chamfered when it has a
 * diagonal edge; other when it is rectilinear with notches (L, T, U, stepped).
 *
 * Bars (Carter's still is the destination, these are the floors):
 *
 *   dark share      <= 30 %   (his still measures ~20 %)
 *   lit share       >=  6 %   (his 9.4 %)
 *   rectangles      >= 60 % of footprints
 *
 * Lot fill is printed and not gated: it is the diagnostic that says whether a
 * dark wedge in the frame is a street or a hole.
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}

const base = (argv.url || "http://127.0.0.1:4471").replace(/\/$/, "");
const route = argv.route || "/plan";
const out = resolve(argv.out || "renders/MEMS-29/plan");
const refPath = resolve(argv.ref || "ref/city-plan-target.jpg");
const width = Number(argv.w || 1440);
const height = Number(argv.h || 900);
const still = join(out, "plan-mass.png");

/** Dark below, lit at or above — the two bars' thresholds, in one place. */
const DARK = 12;
const LIT = 96;
const BAR = { dark: 30, lit: 6, rect: 60 };

/**
 * Histogram of one frame at its own resolution. `gray` is ffmpeg's 8-bit luma
 * (BT.601), so a still and the reference are counted the same way whatever their
 * codec, and the shares are scale-free.
 */
function histogram(file) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "gray", "-"], {
    maxBuffer: 1 << 27
  });
  const n = raw.length;
  const hist = new Float64Array(256);
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    hist[raw[i]] += 1;
    sum += raw[i];
  }
  let dark = 0;
  for (let v = 0; v < DARK; v += 1) dark += hist[v];
  let lit = 0;
  for (let v = LIT; v < 256; v += 1) lit += hist[v];
  const at = (p) => {
    let acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v];
      if (acc / n >= p) return v;
    }
    return 255;
  };
  return {
    px: n,
    mean: Number((sum / n).toFixed(2)),
    dark: Number(((dark / n) * 100).toFixed(2)),
    lit: Number(((lit / n) * 100).toFixed(2)),
    p50: at(0.5),
    p90: at(0.9)
  };
}

/**
 * The census, run in the page against the plan's own modules. Everything it
 * needs comes from the modules themselves: the sampling covers `PLAN.reach`, the
 * street test is `onStreet`, and the ring corridors are the rings' own width.
 */
const censusIn = async () => {
  const plan = await import("/src/islands/plan/plan.ts");
  const shapes = await import("/src/islands/plan/plan-shapes.ts");
  const forms = await import("/src/islands/plan/plan-forms.ts");
  const P = plan.PLAN;
  const list = plan.blocks();

  const axis = (dx, dz) => Math.abs(dx) < 1e-6 || Math.abs(dz) < 1e-6;
  const census = { rect: 0, chamfered: 0, other: 0 };
  const area = { rect: 0, chamfered: 0, other: 0 };
  const families = {};
  let digest = 2166136261;
  const hash = (v) => {
    digest ^= Math.round(v * 64) | 0;
    digest = Math.imul(digest, 16777619) >>> 0;
  };
  const foots = [];
  let prisms = 0;

  for (let i = 0; i < list.length; i += 1) {
    const b = list[i];
    const f = shapes.footprint(i, b);
    families[f.family] = (families[f.family] ?? 0) + 1;
    const pts = f.pts;
    let diag = 0;
    for (let k = 0; k < pts.length; k += 1) {
      const a = pts[k];
      const c = pts[(k + 1) % pts.length];
      if (!axis(c[0] - a[0], c[1] - a[1])) diag += 1;
    }
    const kind = pts.length === 4 ? "rect" : diag ? "chamfered" : "other";
    census[kind] += 1;
    area[kind] += f.area;
    hash(b.x);
    hash(b.z);
    hash(f.area);
    hash(pts.length);
    prisms += forms.form(i, b).prisms.length;
    const cos = Math.cos(b.ry);
    const sin = Math.sin(b.ry);
    const poly = pts.map(([lx, lz]) => [b.x + lx * cos - lz * sin, b.z + lx * sin + lz * cos]);
    foots.push({ x: b.x, z: b.z, cos, sin, pts, poly });
  }

  // Lot fill: what share of the land that is neither street, corridor nor plaza
  // stands under a footprint. Land under neither is a hole, and holes are what
  // the frame reads as black wedges.
  const cell = 20;
  const buckets = new Map();
  foots.forEach((f, fi) => {
    let x0 = 1e9;
    let x1 = -1e9;
    let z0 = 1e9;
    let z1 = -1e9;
    for (const [x, z] of f.poly) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx += 1) {
      for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz += 1) {
        const k = `${gx}:${gz}`;
        const run = buckets.get(k);
        if (run) run.push(fi);
        else buckets.set(k, [fi]);
      }
    }
  });

  const covers = (f, x, z) => {
    const dx = x - f.x;
    const dz = z - f.z;
    const px = dx * f.cos + dz * f.sin;
    const pz = -dx * f.sin + dz * f.cos;
    const pts = f.pts;
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
      const xi = pts[i][0];
      const zi = pts[i][1];
      const xj = pts[j][0];
      const zj = pts[j][1];
      if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
  };

  let land = 0;
  let covered = 0;
  const STEP = 2;
  // Fill by 50-unit annulus, so a dark wedge in the frame can be pointed at a
  // radius: the ring bands, the grid, or the field beyond the district.
  const BINS = Math.ceil(P.reach / 50);
  const bandLand = new Array(BINS).fill(0);
  const bandCovered = new Array(BINS).fill(0);
  for (let x = P.cx - P.reach; x <= P.cx + P.reach; x += STEP) {
    for (let z = P.cz - P.reach; z <= P.cz + P.reach; z += STEP) {
      const r = Math.hypot(x - P.cx, z - P.cz);
      if (r > P.reach) continue;
      if (r < P.core + 6) continue;
      if (plan.onStreet(x, z, 0)) continue;
      let corridor = false;
      for (const ring of P.rings) if (Math.abs(r - ring) < P.ringWidth / 2) corridor = true;
      if (corridor) continue;
      land += 1;
      bandLand[Math.min(BINS - 1, Math.floor(r / 50))] += 1;
      const run = buckets.get(`${Math.floor(x / cell)}:${Math.floor(z / cell)}`) ?? [];
      for (const fi of run) {
        if (covers(foots[fi], x, z)) {
          covered += 1;
          bandCovered[Math.min(BINS - 1, Math.floor(r / 50))] += 1;
          break;
        }
      }
    }
  }

  const annulus = bandLand.map((n, i) => (n ? Number(((bandCovered[i] / n) * 100).toFixed(1)) : null));

  const totalArea = area.rect + area.chamfered + area.other;
  const pctOf = (v, all) => Number(((v / all) * 100).toFixed(1));

  // Are the lit street strips where the gaps are? A block whose centre sits on a
  // street line means the strips run underneath the blocks and the gutters
  // between them are unpainted ground. 0 is "centred on the line", 0.5 is
  // "midway between two", which is what a block between four streets needs.
  const c = Math.cos(P.spin);
  const s = Math.sin(P.spin);
  let gap = 0;
  let onStreetCentres = 0;
  for (const b of list) {
    if (plan.onStreet(b.x, b.z, 0)) onStreetCentres += 1;
    const du = b.x - P.cx;
    const dz = b.z - P.cz;
    const u = du * c + dz * s;
    const v = -du * s + dz * c;
    const fu = Math.abs(u - Math.round(u / P.pitch) * P.pitch) / P.pitch;
    const fv = Math.abs(v - Math.round(v / P.pitch) * P.pitch) / P.pitch;
    gap += Math.min(fu, fv);
  }

  return {
    blocks: list.length,
    centreGap: Number((gap / list.length).toFixed(3)),
    onStreetCentres,
    census,
    families,
    share: {
      rect: pctOf(census.rect, list.length),
      chamfered: pctOf(census.chamfered, list.length),
      other: pctOf(census.other, list.length)
    },
    areaShare: {
      rect: pctOf(area.rect, totalArea),
      chamfered: pctOf(area.chamfered, totalArea),
      other: pctOf(area.other, totalArea)
    },
    lotFill: pctOf(covered, land),
    annulus,
    land,
    prisms,
    digest: `0x${digest.toString(16).padStart(8, "0")}`
  };
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=default", "--enable-unsafe-swiftshader"]
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const logs = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") logs.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 120000 });
await page.evaluate(() => {
  document.documentElement.dataset.capture = "1";
  window.__plan.step("plan");
});
await page.evaluate(
  () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))
);
await page.screenshot({ path: still, type: "png" });
const tele = await page.evaluate(() => {
  const t = window.__plan.telemetry();
  return t ? { pos: t.pos, calls: t.calls, fps: Number(t.fps.toFixed(1)), objects: t.objects } : null;
});
const census = await page.evaluate(censusIn);
await browser.close();

const stillHist = histogram(still);
const refHist = histogram(refPath);

const rows = [
  [`dark share  (luma <  ${DARK})`, stillHist.dark, refHist.dark, `<= ${BAR.dark}%`, stillHist.dark <= BAR.dark],
  [`lit share   (luma >= ${LIT})`, stillHist.lit, refHist.lit, `>= ${BAR.lit}%`, stillHist.lit >= BAR.lit],
  ["mean luma", stillHist.mean, refHist.mean, "-", null],
  ["footprints: rectangles", census.share.rect, null, `>= ${BAR.rect}%`, census.share.rect >= BAR.rect]
];

const col = (v, w) => String(v).padEnd(w);
console.log(`plan mass gate   ${width}x${height}   ${base}${route}`);
console.log(`still  ${still}`);
if (tele) console.log(`pose   ${JSON.stringify(tele.pos)}   ${tele.calls} calls   ${tele.fps} fps   ${tele.objects} objects`);
console.log(`ref    ${refPath}   ${refHist.px} px   p50 ${refHist.p50}  p90 ${refHist.p90}`);
console.log("");
console.log("  metric                        still     ref       bar      verdict");
for (const [name, a, b, bar, ok] of rows) {
  console.log(
    `  ${col(name, 29)} ${col(a, 9)} ${col(b === null ? "-" : b, 9)} ${col(bar, 8)} ${ok === null ? "(reported)" : ok ? "PASS" : "FAIL"}`
  );
}

console.log("");
console.log("  footprint census             count    share    area");
for (const name of ["rect", "chamfered", "other"]) {
  const n = census.census[name];
  const label = name === "other" ? "other (L, T, U, stepped)" : name;
  console.log(`  ${col(label, 29)} ${col(n, 8)} ${col(`${census.share[name]}%`, 8)} ${census.areaShare[name]}%`);
}
console.log(`  families ${JSON.stringify(census.families)}`);
console.log("");
console.log(`  lot fill (reported, not gated)  ${census.lotFill}% of non-street land covered, ${census.land} sampled points`);
console.log(
  `  fill by annulus   ${census.annulus
    .map((v, i) => `${i * 50}-${i * 50 + 50}: ${v === null ? "-" : `${v}%`}`)
    .join("  ")}`
);
console.log(`  prism budget                    ${census.blocks} buildings, ${census.prisms} prisms (${(census.prisms / census.blocks).toFixed(1)} each)`);
console.log(
  `  grid alignment                   centre sits ${census.centreGap} of a pitch from a street line (0.5 = midway), ${census.onStreetCentres} of ${census.blocks} centres on a strip`
);
console.log(`  determinism digest              ${census.digest}`);
if (logs.length) {
  console.log("  console:");
  for (const l of logs.slice(-8)) console.log(`    ${l}`);
}

if (argv.json) writeFileSync(resolve(argv.json), JSON.stringify({ still, stillHist, refHist, census, tele }, null, 1));

const failed = rows.filter((r) => r[4] === false).map((r) => r[0]);
console.log("");
console.log(failed.length ? `FAIL  ${failed.join(", ")}` : "PASS  all three bars");
process.exit(failed.length ? 1 : 0);
