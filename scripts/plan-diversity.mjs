#!/usr/bin/env node
/**
 * Is the plan a city, or one building repeated? Six answers, from the geometry
 * itself, with a control that must fail.
 *
 *   node --experimental-strip-types scripts/plan-diversity.mjs
 *   node --experimental-strip-types scripts/plan-diversity.mjs --json
 *   node --experimental-strip-types scripts/plan-diversity.mjs --limit=1
 *   node --experimental-strip-types scripts/plan-diversity.mjs --control
 *
 * Every number here is read off the three modules that author the plan -
 * `plan.ts` (the plates), `plan-shapes.ts` (the footprints) and `plan-forms.ts`
 * (the sections) - so a building cannot look varied in this report and uniform
 * on screen: the report reads the same functions the geometer calls.
 *
 *   height    p50 / p90 / max over every building's built height, and the
 *             histogram in ten equal bands. Bar: max/p50 >= 2.5 and at least
 *             6 of the 10 bands carried.
 *   sides     the footprint polygons' side counts. Bar: >= 4 distinct counts,
 *             and every count in 6..10 present (a chamfered rect is 6, an L 6,
 *             a T 8, a three-level step 10).
 *   cluster   buildings grouped by (footprint area +-2 %, bounding aspect +-5 %,
 *             height +-5 %): what a viewer reads as "the same building". Bar: no
 *             group larger than 3.
 *   silhouette  `plan-forms`' own key over (setback, crown, prism count, height
 *             band). Bar: >= 55 % distinct and no key over 12 % of buildings.
 *   crowns    distinct (setback, crown) pairs, and the histogram over them.
 *             Bar: >= 12 of the 20 possible.
 *   neighbour for each building, the nearest other block centre: the share
 *             whose nearest neighbour shares a silhouette key. Bar: <= 10 %, the
 *             order's own "no two neighbours share a silhouette".
 *
 * `--control` throws the whole diversity away - every building takes block 0's
 * plate, height and form, keeping only its position - so each row can be seen to
 * move. A gate that passes the control is measuring its own plumbing.
 *
 * Exits non-zero if any row fails.
 */
import { register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
register(pathToFileURL(join(root, "scripts/ts-resolve.mjs")).href, import.meta.url);

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}

const JSON_ONLY = argv.json === "1";
const CONTROL = argv.control === "1";
const LIMIT = argv.limit ? Number(argv.limit) : 0;

const { blocks } = await import(pathToFileURL(join(root, "src/islands/plan/plan.ts")).href);
const { footprint } = await import(pathToFileURL(join(root, "src/islands/plan/plan-shapes.ts")).href);
const { form } = await import(pathToFileURL(join(root, "src/islands/plan/plan-forms.ts")).href);

/** One plate every control building is handed, so their differences are position alone. */
const CONTROL_BLOCK = { x: 0, z: 0, w: 26, d: 26, h: 40, ry: 0, ring: 0.5 };

// ---------------------------------------------------------------- the sample

/**
 * The footprint's own aspect: the long side over the short side of its minimum
 * area rectangle, which is the box a viewer would draw round the plate. Taken
 * over the outline and not over the axis-aligned box, because a T and a U
 * inscribed in one plate box share every axis-aligned extent and differ in
 * exactly the thing this row is for. 1° steps, so the measure is stable to well
 * under the 5 % tolerance it feeds.
 */
const boxAspect = (pts) => {
  let best = { area: Infinity, asp: 1 };
  for (let k = 0; k < 90; k += 1) {
    const t = (k * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    let a0 = Infinity;
    let a1 = -Infinity;
    let b0 = Infinity;
    let b1 = -Infinity;
    for (const p of pts) {
      const u = p[0] * c + p[1] * s;
      const w = -p[0] * s + p[1] * c;
      a0 = Math.min(a0, u);
      a1 = Math.max(a1, u);
      b0 = Math.min(b0, w);
      b1 = Math.max(b1, w);
    }
    const sa = a1 - a0;
    const sb = b1 - b0;
    if (sa * sb < best.area) best = { area: sa * sb, asp: Math.max(sa, sb) / Math.max(1e-6, Math.min(sa, sb)) };
  }
  return best.asp;
};

/**
 * One row per building: what the geometer builds, read from the same three
 * functions the renderer calls. `pos` stays the real block either way - the
 * neighbour row asks about the district's layout, which the control must not
 * change.
 */
const buildings = blocks().map((block, i) => {
  const plate = CONTROL ? CONTROL_BLOCK : block;
  const f = footprint(CONTROL ? 0 : i, plate);
  const v = form(CONTROL ? 0 : i, plate);
  const xs = f.pts.map((p) => p[0]);
  const zs = f.pts.map((p) => p[1]);
  const top = Math.max(...v.prisms.map((p) => p.y0 + p.h));
  return {
    i,
    pos: [block.x, block.z],
    height: top,
    area: f.area,
    aspect: boxAspect(f.pts),
    /** The axis-aligned reading, kept only to report how much the choice matters. */
    plateAspect: (Math.max(...xs) - Math.min(...xs)) / Math.max(1e-6, Math.max(...zs) - Math.min(...zs)),
    sides: f.sides,
    family: f.family,
    hash: v.silhouette,
    crown: v.crown,
    setback: v.setback,
    prisms: v.prisms.length
  };
});

const N = buildings.length;
const heights = buildings.map((b) => b.height).sort((a, b) => a - b);

/** Linear-interpolated percentile over a sorted sample. */
const pct = (sorted, p) => {
  const k = (sorted.length - 1) * p;
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo);
};

const countBy = (list, key) => {
  const m = new Map();
  for (const x of list) {
    const k = typeof key === "function" ? key(x) : key(x);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
};

// ---------------------------------------------------------------- 1. height

const p50 = pct(heights, 0.5);
const p90 = pct(heights, 0.9);
const hMax = heights[heights.length - 1];
const spread = p50 > 0 ? hMax / p50 : Infinity;

const BANDS = 10;
const bandW = hMax / BANDS;
const heightBands = Array.from({ length: BANDS }, (_, i) => ({
  lo: i * bandW,
  hi: (i + 1) * bandW,
  n: 0
}));
for (const h of heights) heightBands[Math.min(BANDS - 1, Math.floor(h / bandW))].n += 1;
const bandsCarried = heightBands.filter((b) => b.n > 0).length;

const rowHeight = {
  row: 1,
  name: "height",
  value: `p50 ${p50.toFixed(1)}  p90 ${p90.toFixed(1)}  max ${hMax.toFixed(1)}  max/p50 ${spread.toFixed(2)}`,
  checks: [
    { label: "max/p50 >= 2.5", actual: +spread.toFixed(3), bar: ">= 2.5", pass: spread >= 2.5 },
    { label: `bands carried of ${BANDS} >= 6`, actual: bandsCarried, bar: ">= 6", pass: bandsCarried >= 6 }
  ]
};

// ---------------------------------------------------------------- 2. sides

const sideHist = countBy(buildings, (b) => b.sides).sort((a, b) => a[0] - b[0]);
const sideCounts = sideHist.map(([s]) => s);
const wanted = [6, 7, 8, 9, 10];
const missing = wanted.filter((s) => !sideCounts.includes(s));

const rowSides = {
  row: 2,
  name: "sides",
  value: `${sideCounts.length} distinct: ${sideHist.map(([s, n]) => `${s}x${n}`).join(" ")}`,
  checks: [
    { label: "distinct side counts >= 4", actual: sideCounts.length, bar: ">= 4", pass: sideCounts.length >= 4 },
    {
      label: "6..10 all present",
      actual: `${wanted.length - missing.length}/5${missing.length ? ` missing ${missing.join(",")}` : ""}`,
      bar: "5/5",
      pass: missing.length === 0
    }
  ]
};

// ---------------------------------------------------------------- 3. cluster

/*
 * Area first, so a cluster's representative is roughly its centre, then a
 * greedy pass: a building joins the first group whose representative it is
 * within tolerance of on all three axes, else it opens one. The tolerance is
 * relative to the representative and symmetric, which is what a person means by
 * "these two are the same building" - not an equivalence relation, so the order
 * is fixed by area to keep the answer reproducible.
 */
const cluster = (aspKey, extra = () => true) => {
  const byArea = [...buildings].sort((a, b) => a.area - b.area || a.i - b.i);
  const groups = [];
  for (const b of byArea) {
    let placed = false;
    for (const g of groups) {
      const r = g.rep;
      if (
        extra(b, r) &&
        Math.abs(b.area / r.area - 1) <= 0.02 &&
        Math.abs(b[aspKey] / r[aspKey] - 1) <= 0.05 &&
        Math.abs(b.height / r.height - 1) <= 0.05
      ) {
        g.members.push(b);
        placed = true;
        break;
      }
    }
    if (!placed) groups.push({ rep: b, members: [b] });
  }
  groups.sort((a, b) => b.members.length - a.members.length);
  return groups;
};

const groups = cluster("aspect");
const biggest = groups[0];
const overThree = groups.filter((g) => g.members.length > 3).length;
const plateGroups = cluster("plateAspect");
const shapeGroups = cluster("aspect", (b, r) => b.family === r.family && b.sides === r.sides);

const rowCluster = {
  row: 3,
  name: "cluster",
  value: `largest group ${biggest.members.length} of ${N}; groups >3: ${overThree}`,
  checks: [
    {
      label: "no group larger than 3",
      actual: biggest.members.length,
      bar: "<= 3",
      pass: biggest.members.length <= 3
    }
  ],
  notes: [
    `same grouping on the axis-aligned plate aspect: largest ${plateGroups[0].members.length}`,
    `aspect, family and side count all matching: largest ${shapeGroups[0].members.length}`
  ]
};

// ----------------------------------------------------------- 4. silhouettes

const hashHist = countBy(buildings, (b) => b.hash);
const distinct = hashHist.length;
const distinctShare = distinct / N;
const topHash = hashHist[0];
const topShare = topHash[1] / N;

/*
 * Where the variety actually lives: the key is a product of (setback, crown),
 * the prism count and the height band, so the number of distinct keys it could
 * ever reach is the product of the three. When the share is short, this says
 * which factor is short with it.
 */
const tripleSet = new Set(buildings.map((b) => `${b.setback}/${b.crown}/${b.prisms}`));
const bandSet = new Set(buildings.map((b) => Math.round(b.height / 6)));

const rowHash = {
  row: 4,
  name: "silhouette",
  value: `${distinct}/${N} distinct (${(distinctShare * 100).toFixed(1)} %); most common "${topHash[0]}" ${(topShare * 100).toFixed(1)} %`,
  checks: [
    { label: "distinct share >= 55 %", actual: `${(distinctShare * 100).toFixed(1)} %`, bar: ">= 55 %", pass: distinctShare >= 0.55 },
    { label: "no key over 12 %", actual: `${(topShare * 100).toFixed(1)} %`, bar: "<= 12 %", pass: topShare <= 0.12 }
  ],
  notes: [
    `key = setback/crown/prisms/height band: ${tripleSet.size} distinct (setback, crown, prisms) x ` +
      `${bandSet.size} height bands in use, so at most ${tripleSet.size * bandSet.size} keys`
  ]
};

// -------------------------------------------------------------- 5. crowns

const pairHist = countBy(buildings, (b) => `${b.setback}/${b.crown}`).sort(
  (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
);
const rowCrowns = {
  row: 5,
  name: "crown/setback",
  value: `${pairHist.length} distinct pairs of 20 possible`,
  checks: [{ label: "distinct pairs >= 12", actual: pairHist.length, bar: ">= 12", pass: pairHist.length >= 12 }]
};

// ------------------------------------------------------------ 6. neighbours

/*
 * The nearest other block centre, straight-line in the plan, ties broken by
 * index. This is the order's own sentence - "no two neighbours share a
 * silhouette" - and it is the one row a global histogram cannot see: a plan can
 * be rich overall and still place twins side by side.
 */
let shared = 0;
let noNeighbour = 0;
const gaps = [];
for (const b of buildings) {
  let best = Infinity;
  let bestJ = -1;
  for (const o of buildings) {
    if (o.i === b.i) continue;
    const dx = o.pos[0] - b.pos[0];
    const dz = o.pos[1] - b.pos[1];
    const d2 = dx * dx + dz * dz;
    if (d2 < best || (d2 === best && o.i < bestJ)) {
      best = d2;
      bestJ = o.i;
    }
  }
  if (bestJ < 0) {
    noNeighbour += 1;
    continue;
  }
  gaps.push(Math.sqrt(best));
  if (buildings[bestJ].hash === b.hash) shared += 1;
}
const withNeighbour = N - noNeighbour;
const neighbourShare = withNeighbour ? shared / withNeighbour : 1;
const medianGap = pct(gaps.sort((a, b) => a - b), 0.5);

const rowNeighbour = {
  row: 6,
  name: "neighbour",
  value: `${shared}/${withNeighbour} share a silhouette with their nearest neighbour (${(neighbourShare * 100).toFixed(1)} %); median nearest-centre gap ${medianGap.toFixed(1)} u`,
  checks: [
    { label: "share <= 10 %", actual: `${(neighbourShare * 100).toFixed(1)} %`, bar: "<= 10 %", pass: neighbourShare <= 0.1 }
  ]
};

// ------------------------------------------------------------------- output

const rows = [rowHeight, rowSides, rowCluster, rowHash, rowCrowns, rowNeighbour];
const failedRows = rows.filter((r) => r.checks.some((c) => !c.pass));
const ok = failedRows.length === 0;

const bandLine = `bands ${heightBands
  .map((b, i) => `${i}:${b.n}`)
  .join(" ")}   [${heightBands.map((b) => `${b.lo.toFixed(0)}-${b.hi.toFixed(0)}`).join(" ")}]`;

const summary = {
  variant: CONTROL ? "control" : "real",
  buildings: N,
  height: { p50: +p50.toFixed(2), p90: +p90.toFixed(2), max: +hMax.toFixed(2), spread: +spread.toFixed(3), bands: heightBands.map((b) => b.n), bandsCarried },
  sides: { histogram: Object.fromEntries(sideHist.map(([s, n]) => [s, n])), distinct: sideCounts.length, missing },
  cluster: { largest: biggest.members.length, overThree, groups: groups.length, plateAspectLargest: plateGroups[0].members.length, shapeKeyLargest: shapeGroups[0].members.length },
  silhouette: { distinct, total: N, distinctShare: +distinctShare.toFixed(4), top: topHash[0], topShare: +topShare.toFixed(4), triples: tripleSet.size, bandsInUse: bandSet.size },
  crowns: { distinct: pairHist.length, histogram: Object.fromEntries(pairHist) },
  neighbour: { shared, of: withNeighbour, share: +neighbourShare.toFixed(4), medianGap: +medianGap.toFixed(2) },
  rows: Object.fromEntries(rows.map((r) => [r.name, r.checks.every((c) => c.pass) ? "PASS" : "FAIL"])),
  ok
};

if (JSON_ONLY) {
  process.stdout.write(`${JSON.stringify(summary)}\n`);
  process.exit(ok ? 0 : 1);
}

const shown = LIMIT ? failedRows : rows;
const pad = (s, n) => String(s).padEnd(n);
const out = [];
out.push(
  `plan-diversity  ${CONTROL ? "CONTROL (every building is block 0)" : "REAL"}  ${N} buildings  ` +
    `${CONTROL ? "expect FAIL on every row" : "plan.ts plates + plan-shapes footprints + plan-forms sections"}`
);
if (!shown.length) out.push("no failing rows");
for (const r of shown) {
  const state = r.checks.every((c) => c.pass) ? "PASS" : "FAIL";
  out.push("");
  out.push(`${r.row}. ${pad(r.name, 13)} ${state}  ${r.value}`);
  for (const c of r.checks) {
    out.push(`   ${pad(c.label, 30)} ${pad(c.actual, 22)} bar ${pad(c.bar, 8)} ${c.pass ? "ok" : "FAIL"}`);
  }
  if (r.row === 1) out.push(`   ${bandLine}`);
  if (r.row === 2) out.push(`   families ${countBy(buildings, (b) => b.family).map(([f, n]) => `${f}:${n}`).join(" ")}`);
  if (r.row === 3 && biggest.members.length > 1) {
    const rep = biggest.rep;
    out.push(
      `   group of ${biggest.members.length}: area ${rep.area.toFixed(1)} aspect ${rep.aspect.toFixed(2)} height ${rep.height.toFixed(1)}` +
        `  e.g. ${biggest.members.slice(0, 4).map((m) => `#${m.i} ${m.family}/${m.sides}`).join(", ")}`
    );
  }
  if (r.row === 5) out.push(`   ${pairHist.map(([p, n]) => `${p}:${n}`).join("  ")}`);
  for (const note of r.notes ?? []) out.push(`   ${note}`);
}
out.push("");
out.push(
  ok
    ? "PASS  all six rows"
    : `FAIL  ${failedRows.map((r) => r.name).join(", ")}`
);
process.stdout.write(`${out.join("\n")}\n`);
process.exit(ok ? 0 : 1);
