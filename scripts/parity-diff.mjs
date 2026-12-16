/**
 * Cross-build station delta, measured over the render region.
 *
 *   node scripts/parity-diff.mjs <baseDir> <candidateDir> [--out diff.json] [--diff-dir <dir>]
 *
 * Both directories must come from `scripts/parity-stations.mjs`, so each holds
 * a `summary.json` naming its frames, altitudes and draw calls. The report is
 * three things per station:
 *
 *   floor  — base rep0 vs base rep1 (and candidate rep0 vs rep1, when the
 *            candidate was captured twice). This is run-to-run noise on the
 *            same build, and any cross-build delta smaller than it is not
 *            evidence of anything.
 *   delta  — every base run against every candidate run, so a single lucky
 *            pair cannot hide a difference.
 *
 * "Changed" is any pixel where a channel differs at all. "All channels" is a
 * pixel where red, green and blue all moved: a chroma shift or a real surface
 * change, as opposed to the ±1 code a dither or a rounding can produce.
 */
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { assertRegionMatchesGates, diffPair, openRuler, regionFor } from "./parity/measure.mjs";

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  const rest = [];
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].startsWith("--")) {
      const [k, v] = list[i].replace(/^--/, "").split("=");
      out[k] = v ?? list[++i];
    } else {
      rest.push(list[i]);
    }
  }
  return { ...out, dirs: rest };
})();

const [baseDir, candDir] = argv.dirs;
if (!baseDir || !candDir) {
  console.log("usage: node scripts/parity-diff.mjs <baseDir> <candidateDir> [--out diff.json] [--diff-dir <dir>]");
  process.exit(1);
}

await assertRegionMatchesGates();
const read = async (dir) => JSON.parse(await readFile(join(dir, "summary.json"), "utf8"));
const base = await read(baseDir);
const cand = await read(candDir);
// The region is the gates' predicate applied to the frame being compared, so the
// three sizes the crew gate names are all measured on their own box.
if (base.viewport.width !== cand.viewport.width || base.viewport.height !== cand.viewport.height) {
  console.log(`size mismatch: base ${base.viewport.width}x${base.viewport.height}, candidate ${cand.viewport.width}x${cand.viewport.height}`);
  process.exit(1);
}
const region = regionFor(base.viewport.width, base.viewport.height);

const runs = (summary) => {
  const byRep = new Map();
  for (const r of summary.runs) {
    for (const f of summary.stations) {
      const file = f.file.replace(/-r\d+\.png$/, `-r${r.rep}.png`);
      if (!byRep.has(r.rep)) byRep.set(r.rep, []);
      byRep.get(r.rep).push({ station: f.station, file });
    }
  }
  return [...byRep.entries()].sort((a, b) => a[0] - b[0]);
};

const baseRuns = runs(base);
const candRuns = runs(cand);
const stations = base.stations.map((s) => s.station);

const browser = await chromium.launch({ channel: "chrome", headless: argv.headless === "1", args: ["--hide-scrollbars"] });
const ruler = await openRuler(browser);

const b64 = async (dir, file) => (await readFile(join(dir, file))).toString("base64");
const cache = new Map();
const get = async (dir, file) => {
  const key = `${dir}/${file}`;
  if (!cache.has(key)) cache.set(key, await b64(dir, file));
  return cache.get(key);
};

const runDiff = async (dirA, fileA, dirB, fileB) =>
  diffPair(ruler, await get(dirA, fileA), await get(dirB, fileB), region);

const out = { base: base.label, candidate: cand.label, baseCommit: base.commit, candidateCommit: cand.commit, region, floor: [], delta: [], stations: [] };
const diffDir = argv["diff-dir"];
if (diffDir) await mkdir(diffDir, { recursive: true });

const pairFloor = async (dir, runList, side) => {
  for (let a = 0; a < runList.length; a += 1) {
    for (let b = a + 1; b < runList.length; b += 1) {
      const [, filesA] = runList[a];
      const [, filesB] = runList[b];
      for (const st of stations) {
        const fa = filesA.find((f) => f.station === st).file;
        const fb = filesB.find((f) => f.station === st).file;
        const d = await runDiff(dir, fa, dir, fb);
        out.floor.push({ side, station: st, pair: `r${runList[a][0]}/r${runList[b][0]}`, changed: d.changed, changedPct: d.changedPct, maxAbs: d.maxAbs, rmse: d.rmse });
      }
    }
  }
};

await pairFloor(baseDir, baseRuns, "base");
if (candRuns.length > 1) await pairFloor(candDir, candRuns, "candidate");
const floorWorst = out.floor.reduce((m, f) => Math.max(m, f.changed), 0);

for (const st of stations) {
  const rows = [];
  let diffPng = null;
  for (const [, bFiles] of baseRuns) {
    const fa = bFiles.find((f) => f.station === st).file;
    for (const [, cFiles] of candRuns) {
      const fc = cFiles.find((f) => f.station === st).file;
      const d = await runDiff(baseDir, fa, candDir, fc);
      rows.push({ pair: `${fa} vs ${fc}`, ...stripPng(d) });
      if (!diffPng) diffPng = d.diffPng;
    }
  }
  const worst = rows.reduce((a, b) => (b.changed > a.changed ? b : a));
  const b = base.stations.find((s) => s.station === st);
  const c = cand.stations.find((s) => s.station === st);
  out.stations.push({
    station: st,
    k: b.kRequested,
    baseAlt: { m: b.altM, hud: b.altHud, calls: b.drawCalls, sha256: b.sha256 },
    candidateAlt: { m: c.altM, hud: c.altHud, calls: c.drawCalls, sha256: c.sha256 },
    pairs: rows,
    worst
  });

  if (diffDir) await writeFile(join(diffDir, `${st}.png`), Buffer.from(diffPng.split(",")[1], "base64"));

  console.log(
    `\n${st}  k=${b.kRequested}  base ${b.altHud} m / cand ${c.altHud} m  calls ${b.drawCalls} -> ${c.drawCalls}`
  );
  console.log(`  base ${b.sha256.slice(0, 16)}  cand ${c.sha256.slice(0, 16)}  ${b.sha256 === c.sha256 ? "IDENTICAL" : "differs"}`);
  console.log(
    `  worst of ${rows.length} run pairs: ${worst.changed} px (${worst.changedPct.toFixed(3)}%) ` +
      `above the ${floorWorst} px floor, mean |d| ${worst.meanAbs.toFixed(4)}, max |d| ${worst.maxAbs}, ` +
      `rmse ${worst.rmse.toFixed(3)}, all-channel ${worst.allChanged}, saturated ${worst.saturating}`
  );
}

out.floorWorst = floorWorst;
if (argv.out) {
  await writeFile(argv.out, JSON.stringify(out, null, 2));
  console.log(`\nwrote ${argv.out}`);
}
await ruler.close();
await browser.close();

function stripPng(d) {
  const { diffPng: _, ...rest } = d;
  return rest;
}
