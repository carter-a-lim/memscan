#!/usr/bin/env node
/**
 * metrics-audit.mjs — every place a real metric meets a site unit, in one table.
 *
 *   node --experimental-strip-types --experimental-loader ./scripts/ts-resolve.mjs \
 *     scripts/metrics-audit.mjs
 *
 * The site's metre scale was wrong by 2.7x until it was measured against the
 * Night Ring (1.18 m per unit). Nothing on screen has been rescaled, so what is
 * needed is not a rewrite but a conversion table: for every authored dimension,
 * what it is in units and what that reads as in metres, with anything implausible
 * flagged rather than quietly kept. A downtown block at 40 m is a defect; a park
 * 274 m across is not.
 */
import { blocks, PLAN, M_PER_UNIT } from "../src/islands/plan/plan.ts";
import { parcelBlocks, M_PER_UNIT_PLAN, PLAZA } from "../src/islands/plan/parcels.ts";

const rows = [];
const add = (what, units, flag) => rows.push({ what, units, m: units * M_PER_UNIT, flag });
const area = (what, u2, flag) => rows.push({ what, units: `${u2.toFixed(0)} u²`, m: `${(u2 * M_PER_UNIT ** 2).toFixed(0)} m²`, flag });

add("avenue width", PLAN.avenueWidth);
add("street width", PLAN.streetWidth);
add("block pitch", PLAN.pitch);
add("plan reach", PLAN.reach);
add("plaza core (deck radius)", PLAN.core, PLAN.core * M_PER_UNIT > 140 ? "park is 137 m radius (measured)" : "");
add("ring road outer", PLAN.rings[1], "Night Ring is 238 m (measured)");

const list = parcelBlocks();
const lots = blocks();
const ws = list.map((p) => p.w).sort((a, b) => a - b);
const hs = list.map((p) => p.height).sort((a, b) => a - b);
const med = (a) => a[Math.floor(a.length / 2)];
add("median lot width", med(ws), med(ws) * M_PER_UNIT > 160 ? "too wide for a city block" : "");
add("lot height, min", hs[0], hs[0] * M_PER_UNIT < 20 ? "below a low-rise" : "");
add("lot height, median", med(hs), med(hs) * M_PER_UNIT < 30 ? "ABSURD for a downtown median" : "");
add("lot height, max", hs[hs.length - 1]);
area("median lot footprint", med(ws) * med(ws));
add("district width (frame)", 1892);
add("district depth (frame)", 1119);

const f = (r) => `${r.units.toFixed ? r.units.toFixed(1) : r.units}`.padStart(12);
console.log(`metres per unit: ${M_PER_UNIT} (plan table says ${M_PER_UNIT_PLAN})`);
console.log(`blocks built: ${lots.length}, lots in table: ${list.length}`);
console.log("dimension                     units            metres   note");
for (const r of rows) console.log(`${r.what.padEnd(28)} ${f(r).padStart(14)} ${String(r.m.toFixed ? r.m.toFixed(1) : r.m).padStart(10)}   ${r.flag ?? ""}`);
console.log(`\nplaza: deck ${PLAZA.deck} u = ${(PLAZA.deck * M_PER_UNIT).toFixed(0)} m radius, ` +
  `ring outer ${PLAZA.outer} u = ${(PLAZA.outer * M_PER_UNIT).toFixed(0)} m ` +
  `(game data: park 137 m radius, Night Ring 238 m)`);

const absurd = rows.filter((r) => r.flag);
console.log(`\nflagged: ${absurd.length}`);
for (const r of absurd) console.log(`  ${r.what}: ${r.units} u = ${r.m} m — ${r.flag}`);

// The street scene's own constants are authored in metres, not in site units:
// `src/islands/world/massing.ts` puts a shop light at y 1.85 and a door at 1.8 m
// wide. So the first half was never scaled by this constant and carries no 2.7x
// error of its own — the two halves simply use different units, which is worth
// knowing before anyone tries to merge them.
console.log("\nstreet scene: authored in metres (massing.ts y=1.85 m shop light, 1.8 m door) — not in site units");
