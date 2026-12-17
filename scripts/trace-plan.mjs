#!/usr/bin/env node
/**
 * The layout, traced off the still rather than generated.
 *
 *   node scripts/trace-plan.mjs                 # writes src/islands/plan/traced.ts
 *   node scripts/trace-plan.mjs --cell=32       # finer grid
 *
 * The reference's streets are not a star: they are an irregular mesh of unequal
 * blocks with a lit node in it, and the avenues kink on their way in. A generator
 * makes a dial; a trace makes a city. So this reads the still's own bright network,
 * calls a cell a street where the light is, and writes out
 *
 *   - `roads`: the street cells, which are the network (the blocks are the rest)
 *   - `blocks`: runs of non-street cells, split into 2-3 masses each, so a block
 *     reads as a compound of touching buildings rather than one box
 *   - `core`: the lit node's centre and radius, found as the brightest ring
 *
 * Voxel space is the still's own: 1440 x 900 px = the plan's 596 x 373 site units
 * at the plan pose, so 1 unit = 2.416 px. The output is deterministic data, no
 * image and no crop: geometry measured off a picture, never the picture again.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}

const SRC = argv.from || "ref/city-plan.jpg";
const W = 1440;
const H = 900;
/** Cell size in still pixels: ~16.5 site units at the plan pose. */
const CELL = Number(argv.cell || 40);
/** A cell whose bright share passes this is street (or a lit roof under it). */
const LIT = Number(argv.lit || 0.2);
const BRIGHT = Number(argv.bright || 62);

/** The plan pose: 596 units across a 1440 frame. */
const UNITS_W = 596;
const PX_PER_UNIT = W / UNITS_W;

const raw = execFileSync("ffmpeg", ["-v", "error", "-i", SRC, "-vf", `scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
  maxBuffer: 1 << 28
});
const luma = new Float32Array(W * H);
for (let i = 0; i < W * H; i += 1) {
  luma[i] = 0.2126 * raw[i * 3] + 0.7152 * raw[i * 3 + 1] + 0.0722 * raw[i * 3 + 2];
}

const COLS = Math.floor(W / CELL);
const ROWS = Math.floor(H / CELL);
const cellLuma = new Float32Array(COLS * ROWS);
const cellLit = new Float32Array(COLS * ROWS);
for (let cy = 0; cy < ROWS; cy += 1) {
  for (let cx = 0; cx < COLS; cx += 1) {
    let sum = 0;
    let lit = 0;
    let n = 0;
    for (let y = cy * CELL; y < (cy + 1) * CELL; y += 1) {
      for (let x = cx * CELL; x < (cx + 1) * CELL; x += 1) {
        const v = luma[y * W + x];
        sum += v;
        if (v >= BRIGHT) lit += 1;
        n += 1;
      }
    }
    cellLuma[cy * COLS + cx] = sum / n;
    cellLit[cy * COLS + cx] = lit / n;
  }
}

const isRoad = new Uint8Array(COLS * ROWS);
for (let i = 0; i < COLS * ROWS; i += 1) isRoad[i] = cellLit[i] >= LIT ? 1 : 0;

/**
 * A road cell that is bright but sits in a large bright blob is a lit roof, not a
 * street. Thinness is what separates them: a street cell has more than half of its
 * 8 neighbours non-road.
 */
const road = new Uint8Array(COLS * ROWS);
for (let cy = 0; cy < ROWS; cy += 1) {
  for (let cx = 0; cx < COLS; cx += 1) {
    const i = cy * COLS + cx;
    if (!isRoad[i]) continue;
    let n = 0;
    let dark = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        n += 1;
        if (!isRoad[y * COLS + x]) dark += 1;
      }
    }
    road[i] = dark / n >= 0.45 ? 1 : 0;
  }
}

const seed = (n) => {
  let s = (n * 2654435761) % 2147483647 || 13;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

/** Cell centre in site units, relative to the frame's centre (the plaza). */
const cx0 = 0;
const cz0 = -900;
const unitX = (cx) => cx0 + ((cx + 0.5) * CELL - W / 2) / PX_PER_UNIT;
const unitZ = (cz) => cz0 + ((cz + 0.5) * CELL - H / 2) / PX_PER_UNIT;

const roads = [];
for (let cy = 0; cy < ROWS; cy += 1) {
  for (let cx = 0; cx < COLS; cx += 1) {
    if (!road[cy * COLS + cx]) continue;
    roads.push({ x: Number(unitX(cx).toFixed(1)), z: Number(unitZ(cy).toFixed(1)), w: Number((CELL / PX_PER_UNIT).toFixed(1)), luma: Number(cellLuma[cy * COLS + cx].toFixed(0)) });
  }
}

/** Runs of block cells, then split, so a block is a compound of masses. */
const blocks = [];
let id = 0;
for (let cy = 0; cy < ROWS; cy += 1) {
  let run = 0;
  for (let cx = 0; cx <= COLS; cx += 1) {
    const solid = cx < COLS && !road[cy * COLS + cx];
    if (solid) {
      run += 1;
      continue;
    }
    if (run === 0) continue;
    // Split the run into masses of one to three cells; longer runs make compounds.
    let start = cx - run;
    while (run > 0) {
      const take = Math.min(run, 1 + Math.floor(seed(id + 17).call(null) * 3));
      const g = seed(id * 31 + 7);
      const wUnits = (take * CELL) / PX_PER_UNIT;
      const dUnits = CELL / PX_PER_UNIT;
      const midx = unitX(start + take / 2 - 0.5);
      const midz = unitZ(cy);
      id += 1;
      const fill = 0.86 + g() * 0.12;
      blocks.push({
        x: Number(midx.toFixed(1)),
        z: Number(midz.toFixed(1)),
        w: Number((wUnits * fill).toFixed(1)),
        d: Number((dUnits * fill).toFixed(1)),
        h: Number((14 + g() * 34 + (Math.abs(midx - cx0) < 90 && Math.abs(midz - cz0) < 90 ? 40 + g() * 60 : 0)).toFixed(1)),
        tone: g() < 0.44 ? "L3" : "L4",
        ry: 0
      });
      start += take;
      run -= take;
    }
  }
}

/** The lit node: the brightest ring about the frame's centre, at any radius. */
let best = { r: 0, score: 0 };
for (let r = 60; r <= 130; r += 2) {
  let on = 0;
  let n = 0;
  for (let a = 0; a < 360; a += 3) {
    const x = W / 2 + Math.cos((a * Math.PI) / 180) * r;
    const y = H / 2 + Math.sin((a * Math.PI) / 180) * r;
    on += luma[Math.round(y) * W + Math.round(x)];
    n += 1;
  }
  const score = on / n;
  if (score > best.score) best = { r, score };
}

const data = {
  source: { file: SRC, cell: CELL, cols: COLS, rows: ROWS, lit: LIT, bright: BRIGHT },
  units: { width: UNITS_W, pxPerUnit: Number(PX_PER_UNIT.toFixed(3)), cx: cx0, cz: cz0 },
  core: { x: cx0, z: cz0, r: Number((best.r / PX_PER_UNIT).toFixed(1)), ringLuma: Number(best.score.toFixed(1)) },
  roads,
  blocks
};

const body = `/**
 * GENERATED by scripts/trace-plan.mjs from the reference still. Do not hand-edit.
 *
 * \`roads\` are the still's own bright cells (${roads.length} of ${COLS * ROWS}); \`blocks\` are
 * the runs between them, split into ${blocks.length} masses. This is geometry measured off a
 * picture - no pixel of the picture is stored, only where its streets and blocks are.
 */
export const TRACE = ${JSON.stringify(data)} as const;
`;
writeFileSync(resolve("src/islands/plan/traced.ts"), body);

const runLens = blocks.reduce((a, b) => a + b.w, 0) / blocks.length;
console.log(`traced ${SRC}  ${COLS}x${ROWS} cells of ${CELL} px`);
console.log(`  roads ${roads.length} cells (${((roads.length / (COLS * ROWS)) * 100).toFixed(1)}% of the still)`);
console.log(`  blocks ${blocks.length} masses, mean run ${runLens.toFixed(1)} units, built coverage ${(100 - (roads.length / (COLS * ROWS)) * 100).toFixed(1)}%`);
console.log(`  core r ${data.core.r} units at ${data.core.x}, ${data.core.z}; ring luma ${data.core.ringLuma}`);
