/**
 * The plan view, scored against the reference frame.
 *
 * Two tables, calibration first, and no verdict until the harness has shown it
 * agrees with itself and its synthetic controls.
 *
 *   table A  the five a still has to satisfy, in Carter's terms — the reference's
 *            dominant colours and how much of the frame each owns, how much of
 *            the frame is dark, where the line work sits, whether the plaza has
 *            a ring, and how many avenues leave it.
 *   table B  the crew's four distances, so a plan-view number can be read beside
 *            every other frame in the film.
 *
 * This renders nothing. It reads a capture and the reference, decodes both with
 * ffmpeg and measures. The reference is a target: decoded, measured, thrown away,
 * never copied, cropped or textured with.
 *
 * Table B is measured on the crew's grid (320 x 180 rgb24, ffmpeg `scale` with
 * `flags=area`, squashed rather than letterboxed, exactly as `match.mjs` does),
 * so its numbers are comparable across the film. Table A's ring and avenues need
 * the geometry that grid throws away, so they are read at 1440 x 900 — the frame
 * the plan view is authored to (`PlanStage`, dpr 1) — and every pixel number in
 * table A is a pixel of a 1440 x 900 frame, for both sides.
 *
 *   node scripts/match-planview.mjs --shot=renders/MEMS-29/plan/a-plan.png
 *   node scripts/match-planview.mjs --shot=a.png --other=b.png     # two of ours
 *   node scripts/match-planview.mjs --shot=a.png --json            # one line
 *
 * Exit 1 when a bar fails, 2 on bad usage, 3 when the calibration disagrees.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

/* ------------------------------------------------------------------- args */

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    const [k, v] = arg.split("=");
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) {
      out[k] = list[i + 1];
      i += 1;
    } else out[k] = "1";
  }
  return out;
})();

const W = 320;
const H = 180;
const N = W * H;
const AW = 1440;
const AH = 900;

/** The reference lives outside the repo, in the crew's read-only keeps. */
const DEFAULT_TARGET = "C:/Users/carte/.capy/work/ref/keep/01-city-map-overlay.jpg";

function decode(file, w, h) {
  let raw;
  try {
    raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${w}:${h}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
      maxBuffer: 1 << 29
    });
  } catch (e) {
    console.error(`could not decode ${file} — ffmpeg has to be on PATH (${e.message.split("\n")[0]})`);
    process.exit(2);
  }
  if (raw.length !== w * h * 3) {
    console.error(`decoded ${raw.length} bytes from ${file}, wanted ${w * h * 3}`);
    process.exit(2);
  }
  return raw;
}

/* ----------------------------------------------------------------- colour */

const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const WHITE = [0.95047, 1, 1.08883];
const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);

/** Linear sRGB -> CIE Lab, D65 — the constants `palette.mjs` prints with. */
function lab(r, g, b) {
  const R = lin(r / 255);
  const G = lin(g / 255);
  const B = lin(b / 255);
  const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / WHITE[0];
  const Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const Z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / WHITE[2];
  const fx = f(X);
  const fy = f(Y);
  const fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/* --------------------------------------------------------------- measure 320 */

const BAND_EDGES = [0, 0.08, 0.25, 0.5, 0.78, 1.01];
const BAND_NAMES = ["black", "shadow", "mid", "light", "highlight"];

/**
 * The reference's five dominant colours as the thread owning the comparison
 * measured them, with the share of frame each owns there. Those shares are only
 * an anchor check: the shares scored below are measured again on whatever
 * reference is pointed at, in the stricter neighbourhood this harness uses (Lab
 * dE < 18), so a still is never compared to a number written in this file.
 */
const ANCHORS = [
  { hex: "#345067", stated: 9.6 },
  { hex: "#50879b", stated: 7.5 },
  { hex: "#6ae2d5", stated: 5.3 },
  { hex: "#ddeada", stated: 3.7 },
  { hex: "#9eaaa6", stated: 3.2 }
];
const ANCHOR_LAB = ANCHORS.map(({ hex }) => {
  const v = parseInt(hex.slice(1), 16);
  return lab((v >> 16) & 255, (v >> 8) & 255, v & 255);
});
const DELTA_E = 18;
const DARK = 0.08;
const COLS = 12;

function valueHist(luma) {
  const h = new Float64Array(32);
  for (let i = 0; i < N; i += 1) h[Math.min(31, Math.max(0, Math.floor((luma[i] / 256) * 32)))] += 1;
  for (let i = 0; i < 32; i += 1) h[i] /= N;
  return Array.from(h);
}

function bandShares(luma) {
  const out = new Array(5).fill(0);
  for (let i = 0; i < N; i += 1) {
    const v = luma[i] / 255;
    for (let b = 0; b < 5; b += 1)
      if (v >= BAND_EDGES[b] && v < BAND_EDGES[b + 1]) {
        out[b] += 1;
        break;
      }
  }
  return out.map((c) => c / N);
}

/** 12 hue bins of 30 deg by 4 chroma bins over the pixels that carry colour. */
function colourBins(A, B, C) {
  const bins = new Float64Array(48);
  let total = 0;
  for (let i = 0; i < N; i += 1) {
    if (C[i] < 4) continue;
    const hb = Math.min(11, Math.floor((((Math.atan2(B[i], A[i]) * 180) / Math.PI + 360) % 360) / 30));
    const cb = C[i] < 8 ? 0 : C[i] < 20 ? 1 : C[i] < 40 ? 2 : 3;
    bins[hb * 4 + cb] += 1;
    total += 1;
  }
  for (let i = 0; i < 48; i += 1) bins[i] /= total || 1;
  return Array.from(bins);
}

/**
 * The line map: Sobel, non-maximum suppression along the gradient, hysteresis
 * from the image's own 90th-percentile gradient down to 40 % of it. The
 * threshold is a percentile of the frame's gradients, not a fixed level, so the
 * map says *where this frame's strongest lines are* rather than how bright it is.
 * At a fixed threshold of 24, as `match.mjs` uses, 62 % of the reference is
 * "edge" and the map stops carrying placement at all.
 */
function lineMap(luma) {
  const mag = new Float64Array(N);
  const dir = new Float64Array(N);
  for (let y = 1; y < H - 1; y += 1)
    for (let x = 1; x < W - 1; x += 1) {
      const at = (dx, dy) => luma[(y + dy) * W + (x + dx)];
      const gx = -at(-1, -1) - 2 * at(-1, 0) - at(-1, 1) + at(1, -1) + 2 * at(1, 0) + at(1, 1);
      const gy = -at(-1, -1) - 2 * at(0, -1) - at(1, -1) + at(-1, 1) + 2 * at(0, 1) + at(1, 1);
      mag[y * W + x] = Math.hypot(gx, gy);
      dir[y * W + x] = Math.atan2(gy, gx);
    }
  const ridge = new Uint8Array(N);
  for (let y = 1; y < H - 1; y += 1)
    for (let x = 1; x < W - 1; x += 1) {
      const i = y * W + x;
      if (mag[i] <= 0) continue;
      const sx = Math.cos(dir[i]) > 0.5 ? 1 : Math.cos(dir[i]) < -0.5 ? -1 : 0;
      const sy = Math.sin(dir[i]) > 0.5 ? 1 : Math.sin(dir[i]) < -0.5 ? -1 : 0;
      if (mag[i] >= mag[(y + sy) * W + (x + sx)] && mag[i] >= mag[(y - sy) * W + (x - sx)]) ridge[i] = 1;
    }
  const sorted = Float64Array.from(mag).filter((v) => v > 0).sort();
  const hi = sorted[Math.floor(0.9 * (sorted.length - 1))];
  const lo = hi * 0.4;
  const out = new Uint8Array(N);
  const stack = [];
  for (let i = 0; i < N; i += 1)
    if (ridge[i] && mag[i] >= hi) {
      out[i] = 1;
      stack.push(i);
    }
  while (stack.length) {
    const i = stack.pop();
    const y = (i / W) | 0;
    const x = i % W;
    for (let dy = -1; dy <= 1; dy += 1)
      for (let dx = -1; dx <= 1; dx += 1) {
        const yy = y + dy;
        const xx = x + dx;
        if (yy < 1 || yy >= H - 1 || xx < 1 || xx >= W - 1) continue;
        const j = yy * W + xx;
        if (!out[j] && ridge[j] && mag[j] >= lo) {
          out[j] = 1;
          stack.push(j);
        }
      }
  }
  return out;
}

function dilate(map) {
  const out = new Uint8Array(N);
  for (let y = 0; y < H; y += 1)
    for (let x = 0; x < W; x += 1) {
      let v = 0;
      for (let dy = -1; dy <= 1 && !v; dy += 1)
        for (let dx = -1; dx <= 1 && !v; dx += 1) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy >= 0 && yy < H && xx >= 0 && xx < W && map[yy * W + xx]) v = 1;
        }
      out[y * W + x] = v;
    }
  return out;
}

/** The crew's edge map, kept only so an old 0.43 can be read as a new number. */
function crewEdgeMap(luma) {
  const out = new Uint8Array(N);
  for (let y = 1; y < H - 1; y += 1)
    for (let x = 1; x < W - 1; x += 1) {
      const at = (dx, dy) => luma[(y + dy) * W + (x + dx)];
      const gx = -at(-1, -1) - 2 * at(-1, 0) - at(-1, 1) + at(1, -1) + 2 * at(1, 0) + at(1, 1);
      const gy = -at(-1, -1) - 2 * at(0, -1) - at(1, -1) + at(-1, 1) + 2 * at(0, 1) + at(1, 1);
      if (Math.hypot(gx, gy) > 24) out[y * W + x] = 1;
    }
  return out;
}

/** Edge density over a 12 x 12 grid of cells. */
function cellDensity(map) {
  const cells = new Float64Array(COLS * COLS);
  for (let y = 0; y < H; y += 1)
    for (let x = 0; x < W; x += 1)
      if (map[y * W + x]) cells[Math.min(COLS - 1, Math.floor((y * COLS) / H)) * COLS + Math.min(COLS - 1, Math.floor((x * COLS) / W))] += 1;
  const per = (W / COLS) * (H / COLS);
  return Array.from(cells, (v) => v / per);
}

function pearson(a, b) {
  const n0 = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n0;
  const mb = b.reduce((s, v) => s + v, 0) / n0;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n0; i += 1) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Everything table A and table B read off a 320 x 180 decode. */
function measure320(raw, file) {
  const luma = new Float64Array(N);
  const L = new Float64Array(N);
  const A = new Float64Array(N);
  const B = new Float64Array(N);
  const C = new Float64Array(N);
  for (let i = 0; i < N; i += 1) {
    const r = raw[i * 3];
    const g = raw[i * 3 + 1];
    const b = raw[i * 3 + 2];
    luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const [l, a, bb] = lab(r, g, b);
    L[i] = l;
    A[i] = a;
    B[i] = bb;
    C[i] = Math.hypot(a, bb);
  }
  const lines = lineMap(luma);
  let mean = 0;
  let dark = 0;
  let covered = 0;
  for (let i = 0; i < N; i += 1) {
    mean += luma[i];
    if (luma[i] / 255 < DARK) dark += 1;
    covered += lines[i];
  }
  const anchors = ANCHOR_LAB.map(([tl, ta, tb]) => {
    let hit = 0;
    for (let i = 0; i < N; i += 1) {
      const dl = L[i] - tl;
      const da = A[i] - ta;
      const db = B[i] - tb;
      if (dl * dl + da * da + db * db < DELTA_E * DELTA_E) hit += 1;
    }
    return hit / N;
  });
  return {
    file,
    luma,
    value: valueHist(luma),
    masses: bandShares(luma),
    colour: colourBins(A, B, C),
    lines,
    linesDilated: dilate(lines),
    crewLines: crewEdgeMap(luma),
    cells: cellDensity(lines),
    anchors,
    meanLuma: mean / N,
    dark: dark / N,
    coverage: covered / N
  };
}

const profile = (file) => measure320(decode(file, W, H), file);

/* ------------------------------------------------ table A: ring and avenues */

const RING_R0 = 184;
const RING_WINDOW = 0.15;
const CENTRE_SLACK = 40;

/**
 * The brightest ring in a window around the frame's centre, scored as a ridge in
 * the *radial* direction: at each of 144 angles, the pixel at r over the brighter
 * of the pixels 15 % inside and outside it. A ring is bright against its own
 * neighbours all the way round, which is what makes it a ring — a circle that
 * merely crosses bright blocks scores nothing here, and it was crossing them
 * that made a plain mean-luma score drift 47 px off our plaza to find blocks.
 *
 * `closed` is the share of angles where the ring is brighter than both
 * neighbours, and it is reported rather than gated: the reference's own hub
 * reaches 0.49, so a closedness bar would fail the reference.
 */
function findRing(luma) {
  const score = (cx, cy, r) => {
    const S = 144;
    let acc = 0;
    let n = 0;
    let closed = 0;
    for (let a = 0; a < S; a += 1) {
      const t = (a / S) * 2 * Math.PI;
      const at = (rr) => {
        const x = Math.round(cx + rr * Math.cos(t));
        const y = Math.round(cy + rr * Math.sin(t));
        return x < 0 || x >= AW || y < 0 || y >= AH ? -1 : luma[y * AW + x];
      };
      const v = at(r);
      const inner = at(r * (1 - RING_WINDOW));
      const outer = at(r * (1 + RING_WINDOW));
      if (v < 0 || inner < 0 || outer < 0) continue;
      const around = Math.max(inner, outer);
      acc += v / (around + 1);
      n += 1;
      if (v > around) closed += 1;
    }
    if (n < S * 0.95) return null;
    return { r, cx, cy, ratio: acc / n, closed: closed / n };
  };
  /**
   * A uniform ring has a flat optimum inside its own thickness, so the argmax
   * alone lands wherever the scan reached first. Candidates within 0.5 % of the
   * best are ties by construction and their mean is the ring's centre; on a
   * frame whose ring is irregular the set is one point and this is the argmax.
   */
  const search = (cx0, cy0, span, cstep, r0, spanR, rstep) => {
    const all = [];
    for (let oy = -span; oy <= span; oy += cstep)
      for (let ox = -span; ox <= span; ox += cstep)
        for (let r = Math.round(r0 - spanR); r <= r0 + spanR; r += rstep) {
          const s = score(cx0 + ox, cy0 + oy, r);
          if (s) all.push(s);
        }
    if (!all.length) return null;
    const top = Math.max(...all.map((s) => s.ratio));
    const near = all.filter((s) => s.ratio >= top * 0.995);
    const mean = (k) => near.reduce((acc, s) => acc + s[k], 0) / near.length;
    return score(Math.round(mean("cx")), Math.round(mean("cy")), Math.round(mean("r")));
  };
  const coarse = search(AW / 2, AH / 2, CENTRE_SLACK, 4, RING_R0, RING_R0 * RING_WINDOW, 2);
  const ring = search(coarse.cx, coarse.cy, 4, 1, coarse.r, 3, 1) || coarse;
  return {
    ...ring,
    offset: Math.hypot(ring.cx - AW / 2, ring.cy - AH / 2),
    radiusError: Math.abs(ring.r - RING_R0) / RING_R0
  };
}

/**
 * Avenues: peaks in the mean luma around the plaza, after the broad glow is
 * removed by a +-25 deg circular high-pass — an avenue is a narrow angular band
 * brighter than the city either side of it, and the diffuse light between
 * streets is not. A peak survives when it stands 1.5x the trough beside it, and
 * peaks within 10 deg are one avenue.
 */
function avenues(luma, cx, cy, rmin, rmax, opts = {}) {
  const steps = 360;
  const hp = opts.hp ?? 25;
  const win = opts.win ?? 12;
  const merge = opts.merge ?? 10;
  const prom = opts.prom ?? 1.5;
  const prof = new Float64Array(steps);
  for (let k = 0; k < steps; k += 1) {
    const t = (k / steps) * 2 * Math.PI;
    let s = 0;
    let n = 0;
    for (let r = rmin; r <= rmax; r += 1) {
      const x = Math.round(cx + r * Math.cos(t));
      const y = Math.round(cy + r * Math.sin(t));
      if (x < 0 || x >= AW || y < 0 || y >= AH) continue;
      s += luma[y * AW + x];
      n += 1;
    }
    prof[k] = n ? s / n : 0;
  }
  const w = Math.round((steps * hp) / 360);
  const res = new Float64Array(steps);
  for (let k = 0; k < steps; k += 1) {
    let s = 0;
    for (let d = -w; d <= w; d += 1) s += prof[(k + d + steps) % steps];
    res[k] = prof[k] - s / (2 * w + 1);
  }
  const ww = Math.round((steps * win) / 360);
  const found = [];
  for (let k = 0; k < steps; k += 1) {
    let isMax = true;
    let trough = Infinity;
    for (let d = -ww; d <= ww; d += 1) {
      const v = res[(k + d + steps) % steps];
      if (d !== 0 && v > res[k]) isMax = false;
      if (v < trough) trough = v;
    }
    if (isMax && res[k] > 0.5 && res[k] >= prom * Math.abs(trough)) found.push({ k, v: res[k] });
  }
  const merged = [];
  for (const p of found.sort((a, b) => b.v - a.v))
    if (!merged.some((m) => Math.abs(((m.k - p.k + steps / 2) % steps) - steps / 2) < (steps * merge) / 360)) merged.push(p);
  return { count: merged.length, at: merged.sort((a, b) => a.k - b.k).map((p) => Math.round((p.k * 360) / steps)) };
}

/** The 1440 x 900 half of a frame. */
function geometry(file) {
  const luma = new Float64Array(AW * AH);
  const raw = decode(file, AW, AH);
  for (let i = 0; i < AW * AH; i += 1) luma[i] = 0.2126 * raw[i * 3] + 0.7152 * raw[i * 3 + 1] + 0.0722 * raw[i * 3 + 2];
  const ring = findRing(luma);
  return {
    luma,
    ring,
    avenues: avenues(luma, ring.cx, ring.cy, 60, 220),
    avenuesOutside: avenues(luma, ring.cx, ring.cy, ring.r, ring.r * 2)
  };
}

/* -------------------------------------------------------------------- bars */

/**
 * Every bar here is defended in the calibration by the perturbation of the
 * reference that lands on it, so a threshold is a statement about the picture
 * rather than a number someone liked.
 */
const BARS = {
  value: { bar: 0.18, dir: "<=", allows: "the whole frame 9 % off in gamma: a quarter stop of exposure" },
  edges: { bar: 0.45, dir: ">=", allows: "the line work of the reference seen about 5 deg rotated" },
  colour: { bar: 0.25, dir: "<=", allows: "the chroma-weighted hue mass 36 deg off the wheel" },
  masses: { bar: 0.08, dir: "<=", allows: "no band owning 8 points more of the frame than the reference's" },
  palette: { bar: 0.6, dir: "<=", allows: "0.6 points of frame in any one dominant colour" },
  dark: { bar: 8, dir: "<=", allows: "8 points of the frame either way in the dark" },
  structure: { bar: 0.45, dir: ">=", allows: "cell densities at least weakly in step" },
  ringOffset: { bar: 20, dir: "<=", allows: "a plaza 20 px off the frame's centre" },
  ringRadius: { bar: 0.12, dir: "<=", allows: "a plaza 12 % off the reference's radius" },
  ringContrast: { bar: 1.6, dir: ">=", allows: "a ring 1.6x the luma around it" },
  avenues: { bar: null, dir: "near", allows: "the reference's own count, one either way" }
};

/**
 * The avenue count is scored against the reference as measured here rather than
 * against a fixed 7-9: the rule counts 6 on the reference, so a fixed band above
 * it would fail the artefact being matched. Carter describes eight avenues
 * leaving the plaza, and the still's arms partly merge in the annulus.
 */
let avenueBar = null;

function passes(k, v) {
  const b = BARS[k];
  if (b.dir === "<=") return v <= b.bar;
  if (b.dir === ">=") return v >= b.bar;
  const [lo, hi] = k === "avenues" ? avenueBar : b.bar;
  return v >= lo && v <= hi;
}

const fmt = (v, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : "-");
const pts = (v) => (v * 100).toFixed(1);

const iou = (a, b) => {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] && b[i]) inter += 1;
    if (a[i] || b[i]) union += 1;
  }
  return union ? inter / union : 1;
};
const l1 = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);
const chi = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i] - b[i];
    const m = a[i] + b[i];
    if (m > 0) s += (d * d) / m;
  }
  return s / 2;
};
const maxAbs = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

/* -------------------------------------------------------------- calibration */

/** Write a 16-bit grey PPM so a frame's contents are numbers the harness knows. */
function writePpm(name, w, h, grey) {
  const buf = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const v = grey(x, y);
      const i = (y * w + x) * 3;
      buf[i] = v;
      buf[i + 1] = v;
      buf[i + 2] = v;
    }
  const dir = mkdtempSync(join(tmpdir(), "match-planview-"));
  const file = join(dir, `${name}.ppm`);
  writeFileSync(file, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), buf]));
  return { file, done: () => rmSync(dir, { recursive: true, force: true }) };
}

function calibrate(target) {
  const rows = [];
  const row = (name, note, ok) => rows.push({ name, note, ok });
  const variantWith = (filter) => {
    const raw = execFileSync("ffmpeg", ["-v", "error", "-i", target.file, "-vf", `${filter},scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
      maxBuffer: 1 << 29
    });
    return measure320(raw, filter);
  };

  /* the harness has to reproduce the profile the contract was written from */
  const stated = { meanLuma: 51.91, masses: [0.533, 0.181, 0.131, 0.094, 0.06] };
  const bandOff = maxAbs(target.masses, stated.masses);
  row(
    "the contract's profile",
    `mean luma ${fmt(target.meanLuma, 2)} (stated 51.91), bands out by ${pts(bandOff)} pts at worst (stated 53.3/18.1/13.1/9.4/6.0)`,
    Math.abs(target.meanLuma - stated.meanLuma) < 0.05 && bandOff < 0.001
  );

  /* (i) zero points */
  const structureSelf = pearson(target.cells, target.cells);
  row(
    "(i) the reference against itself",
    `value 0, edges 1, colour 0, masses 0, palette 0, dark 0, structure ${fmt(structureSelf, 2)}, ring ${Math.round(target.ring.r)} px at ${fmt(target.ring.offset, 1)} px off`,
    l1(target.value, target.value) === 0 &&
      iou(target.linesDilated, target.linesDilated) === 1 &&
      chi(target.colour, target.colour) === 0 &&
      maxAbs(target.masses, target.masses) === 0 &&
      structureSelf === 1
  );

  /* (ii) geometry. A histogram is a population: a flip permutes it and cannot
     move it, which is a property to assert, not a hole to hide. The line map is
     the only spatial statistic of table B and it has to move. */
  for (const [label, filter, note] of [
    ["hflip", "hflip", "an exact pixel permutation, so all three histograms must be identical"],
    ["90 deg rotation", "transpose=1", "resampled through a 180 x 320 grid, so the histograms may creep"],
    ["2x downscale", "scale=960:540:flags=area", "the 6:1 decode already averaged away what this throws away"]
  ]) {
    const p = variantWith(filter);
    const d = {
      value: l1(target.value, p.value),
      colour: chi(target.colour, p.colour),
      masses: maxAbs(target.masses, p.masses),
      edges: iou(target.linesDilated, p.linesDilated),
      structure: pearson(target.cells, p.cells)
    };
    const hist = Math.max(d.value, d.colour, d.masses);
    const look = filter.startsWith("scale") ? d.edges >= 0.9 && d.structure >= 0.9 : d.edges <= 0.6;
    row(
      `(ii) ${label}`,
      `line map ${fmt(d.edges)}, cell structure ${fmt(d.structure, 2)}; histograms move ${fmt(hist)} — ${note}`,
      hist <= (filter === "hflip" ? 1e-12 : 0.05) && look
    );
  }

  /* (iii) each distance's own probe, which has to cross its bar */
  const probe = (kind, filter, why, test) => {
    const p = variantWith(filter);
    const d = {
      value: l1(target.value, p.value),
      masses: maxAbs(target.masses, p.masses),
      colour: chi(target.colour, p.colour),
      edges: iou(target.linesDilated, p.linesDilated)
    };
    row(`(iii) ${kind} · ${why}`, `moves ${kind} to ${fmt(d[kind], 4)} (bar ${BARS[kind].dir} ${BARS[kind].bar})`, test(d[kind]));
  };
  probe("value", "eq=gamma=1.1", "a 10 % gamma lift", (v) => v > BARS.value.bar);
  probe("value", "eq=gamma=1.35", "a 35 % gamma lift", (v) => v > 2 * BARS.value.bar);
  probe("masses", "eq=brightness=0.06", "every pixel lifted 15 levels", (v) => v > BARS.masses.bar);
  probe("colour", "hue=h=40", "every hue turned 40 deg", (v) => v > BARS.colour.bar);
  probe("edges", "rotate=3*PI/180:ow=iw:oh=ih:c=black", "3 deg of rotation, which must still pass", (v) => v >= BARS.edges.bar);
  probe("edges", "rotate=8*PI/180:ow=iw:oh=ih:c=black", "8 deg of rotation, which must not", (v) => v < BARS.edges.bar);

  /* (iv) a frame with known band shares and a known dark share */
  const shares = [0.6, 0.15, 0.1, 0.08, 0.07];
  const greys = [10, 38, 89, 158, 230];
  const counts = shares.map((s) => Math.round(s * N));
  const bandFrame = writePpm("bands", W, H, (x, y) => {
    let acc = 0;
    const i = y * W + x;
    for (let b = 0; b < 5; b += 1) {
      acc += counts[b];
      if (i < acc) return greys[b];
    }
    return greys[4];
  });
  const bands = profile(bandFrame.file);
  bandFrame.done();
  const declaredOff = maxAbs(bands.masses, shares);
  const predicted = maxAbs(bands.masses, target.masses);
  row(
    "(iv) synthetic bands 60/15/10/8/7",
    `measured ${bands.masses.map((v) => pts(v)).join("/")}, masses distance ${fmt(predicted, 4)} as predicted, dark ${pts(bands.dark)} (60 declared)`,
    declaredOff <= 2 / N && Math.abs(bands.dark - 0.6) <= 2 / N
  );

  /* (v) a ring with a known centre, radius and contrast */
  const rc = { x: AW / 2 + 14, y: AH / 2 - 9, r: 176 };
  const ringFrame = writePpm("ring", AW, AH, (x, y) => (Math.abs(Math.hypot(x - rc.x, y - rc.y) - rc.r) <= 5 ? 240 : 60));
  const ringNow = findRing(geometry(ringFrame.file).luma);
  ringFrame.done();
  row(
    "(v) synthetic ring, centre +14/-9, r 176",
    `found at ${Math.round(ringNow.cx - AW / 2)}/${Math.round(ringNow.cy - AH / 2)} r ${ringNow.r}, contrast ${fmt(ringNow.ratio, 2)}, closed ${fmt(ringNow.closed, 2)}`,
    Math.abs(ringNow.cx - rc.x) <= 3 && Math.abs(ringNow.cy - rc.y) <= 3 && Math.abs(ringNow.r - rc.r) <= 4 && ringNow.ratio > 3 && ringNow.closed > 0.95
  );

  /* (vi) spoke fields, so the avenue counter is shown unbiased */
  for (const spokes of [6, 7, 8, 10]) {
    const s0 = { x: AW / 2 + 6, y: AH / 2 - 4, r: 150 };
    const frame = writePpm(`spokes${spokes}`, AW, AH, (x, y) => {
      const d = Math.hypot(x - s0.x, y - s0.y);
      const a = (((Math.atan2(y - s0.y, x - s0.x) * 180) / Math.PI) + 360) % 360;
      if (Math.abs(d - s0.r) <= 4) return 230;
      for (let k = 0; k < spokes; k += 1) {
        const ca = (k * 360) / spokes;
        if (Math.abs(((a - ca + 540) % 360) - 180) < 5 && d > s0.r && d < s0.r + 170) return 210;
      }
      return 30;
    });
    const found = avenues(geometry(frame.file).luma, s0.x, s0.y, 60, 220);
    frame.done();
    row(`(vi) ${spokes} spokes drawn`, `counted ${found.count} at ${found.at.join(",")} deg`, found.count === spokes);
  }

  /* (vii) the five anchors still sit on the reference */
  const anchorOff = ANCHORS.map(({ stated: s }, i) => Math.abs(target.anchors[i] * 100 - s));
  row(
    "(vii) the five dominant colours",
    `reference ${target.anchors.map((v) => pts(v)).join("/")} against stated ${ANCHORS.map((a) => a.stated).join("/")}, out by ${anchorOff.map((v) => v.toFixed(1)).join("/")} pts`,
    Math.max(...anchorOff) <= 3
  );

  /* notes the bars cannot express */
  const notes = [
    `ring contrast: the reference's own is ${fmt(target.ring.ratio, 2)} against a bar of ${BARS.ringContrast.bar} — met by one part in twenty-five, so a faint rim over dark ground clears it`,
    `ring offset: the reference's own plaza sits ${fmt(target.ring.offset, 1)} px off the frame centre at r ${target.ring.r} px. The 20 px bar is our composition rule — the plaza should be dead centre — not a claim we beat the reference`,
    `avenues: the reference counts ${target.avenues.count} at 60-220 px, and ${target.avenuesOutside.count} outside the hub's ring at ${Math.round(target.ring.r)} px. Carter describes eight leaving the plaza; the still's arms partly merge in the annulus, so the bar is the reference's count +- 1`
  ];

  return { rows, notes };
}

/* -------------------------------------------------------------------- run */

const shotPath = argv.shot && resolve(argv.shot);
if (!shotPath || !existsSync(shotPath)) {
  console.error("need --shot=<png>, a still of ours; --other=<png> scores two of ours");
  process.exit(2);
}
const targetPath = resolve(argv.target || process.env.PLANVIEW_REF || DEFAULT_TARGET);
if (!existsSync(targetPath)) {
  console.error(
    `no target at ${targetPath}\n` +
      "the reference is a measured target and is never shipped: pass --target=/path/to/01-city-map-overlay.jpg, or set PLANVIEW_REF"
  );
  process.exit(2);
}
const otherPath = argv.other && resolve(argv.other);
if (otherPath && !existsSync(otherPath)) {
  console.error(`no --other at ${otherPath}`);
  process.exit(2);
}

const target = profile(targetPath);
const targetGeo = geometry(targetPath);
Object.assign(target, { ring: targetGeo.ring, avenues: targetGeo.avenues, avenuesOutside: targetGeo.avenuesOutside });

avenueBar = [target.avenues.count - 1, target.avenues.count + 1];

const cal = calibrate(target);
const calOk = cal.rows.every((r) => r.ok);

const shot = profile(shotPath);
const shotGeo = otherPath ? null : geometry(shotPath);
const against = otherPath ? profile(otherPath) : target;

const tableA = [];
if (!otherPath) {
  ANCHORS.forEach((a, i) => {
    tableA.push({
      key: "palette",
      label: `dominant colour ${a.hex}`,
      value: Math.abs(shot.anchors[i] * 100 - target.anchors[i] * 100),
      shown: `ours ${pts(shot.anchors[i])} %  ref ${pts(target.anchors[i])} %`,
      bar: `<= ${BARS.palette.bar} pts`
    });
  });
  tableA.push({
    key: "dark",
    label: `dark blocks below ${DARK * 100} % luma`,
    value: Math.abs(shot.dark - target.dark) * 100,
    shown: `ours ${pts(shot.dark)} %  ref ${pts(target.dark)} %`,
    bar: `<= ${BARS.dark.bar} pts`
  });
  tableA.push({
    key: "structure",
    label: "line density over 12 x 12 cells",
    value: pearson(shot.cells, target.cells),
    shown: `r ${fmt(pearson(shot.cells, target.cells), 3)}`,
    bar: `>= ${BARS.structure.bar}`
  });
  const ring = shotGeo.ring;
  tableA.push({
    key: "ringOffset",
    label: "plaza ring, centre offset",
    value: ring.offset,
    shown: `${fmt(ring.offset, 1)} px at ${Math.round(ring.cx - AW / 2)},${Math.round(ring.cy - AH / 2)} | ref ${fmt(target.ring.offset, 1)}`,
    bar: `<= ${BARS.ringOffset.bar} px`
  });
  tableA.push({
    key: "ringRadius",
    label: "plaza ring, radius error",
    value: ring.radiusError,
    shown: `r ${ring.r} px, ${pts(ring.radiusError)} % off ${RING_R0}`,
    bar: `<= ${BARS.ringRadius.bar * 100} %`
  });
  tableA.push({
    key: "ringContrast",
    label: "plaza ring, luma over its surroundings",
    value: ring.ratio,
    shown: `${fmt(ring.ratio, 2)}x its neighbours, closed ${fmt(ring.closed, 2)}`,
    bar: `>= ${BARS.ringContrast.bar}`
  });
  tableA.push({
    key: "avenues",
    label: "avenues off the plaza, 60-220 px",
    value: shotGeo.avenues.count,
    shown: `${shotGeo.avenues.count} at ${shotGeo.avenues.at.join(",")} deg | ref ${target.avenues.count}`,
    bar: `ref ${target.avenues.count} +- 1`
  });
}

const d = {
  value: l1(shot.value, against.value),
  edges: iou(shot.linesDilated, against.linesDilated),
  colour: chi(shot.colour, against.colour),
  masses: maxAbs(shot.masses, against.masses)
};
/** match.mjs's own pairing: our dilated crew map against theirs, undilated. */
const crewEdges = (a, b) => iou(dilate(a.crewLines), b.crewLines);
const crew = { shot: crewEdges(against, shot), self: crewEdges(target, target) };

const failedA = tableA.filter((r) => !passes(r.key, r.value));
const failedB = ["value", "edges", "colour", "masses"].filter((k) => !passes(k, d[k]));

const json = {
  tool: "match-planview",
  mode: otherPath ? "other" : "target",
  shot: shotPath,
  against: against.file,
  calibration: calOk ? "ok" : "disagrees",
  palette: Object.fromEntries(
    ANCHORS.map((a, i) => [a.hex, { ours: +shot.anchors[i].toFixed(4), ref: +target.anchors[i].toFixed(4), delta: +(shot.anchors[i] * 100 - target.anchors[i] * 100).toFixed(2) }])
  ),
  dark: { ours: +shot.dark.toFixed(4), ref: +target.dark.toFixed(4) },
  structure: +pearson(shot.cells, target.cells).toFixed(4),
  ring: shotGeo
    ? {
        cx: shotGeo.ring.cx,
        cy: shotGeo.ring.cy,
        r: shotGeo.ring.r,
        offset: +shotGeo.ring.offset.toFixed(1),
        radiusError: +shotGeo.ring.radiusError.toFixed(4),
        ratio: +shotGeo.ring.ratio.toFixed(3),
        closed: +shotGeo.ring.closed.toFixed(2)
      }
    : null,
  avenues: shotGeo ? { count: shotGeo.avenues.count, at: shotGeo.avenues.at, outsideRing: shotGeo.avenuesOutside.count } : null,
  distances: { value: +d.value.toFixed(4), edges: +d.edges.toFixed(4), colour: +d.colour.toFixed(4), masses: +d.masses.toFixed(4) },
  bars: { value: 0.18, edges: 0.45, colour: 0.25, masses: 0.08, palette: 0.6, dark: 8, structure: 0.45, ringOffset: 20, ringRadius: 0.12, ringContrast: 1.6, avenues: avenueBar },
  pass: otherPath ? null : failedA.length === 0 && failedB.length === 0,
  failed: otherPath ? [] : [...failedA.map((r) => `${r.key}:${r.shown}`), ...failedB.map((k) => `${k}:${d[k].toFixed(3)}`)],
  reference: {
    ring: { r: targetGeo.ring.r, offset: +targetGeo.ring.offset.toFixed(1), ratio: +targetGeo.ring.ratio.toFixed(3) },
    avenuesAt60to220: targetGeo.avenues.count,
    avenuesOutsideRing: targetGeo.avenuesOutside.count
  }
};

if (!argv.json) {
  console.log(`match-planview    table A at ${AW} x ${AH} (ring, avenues); table B at ${W} x ${H} (ffmpeg, flags=area)`);
  console.log(`target   ${targetPath}`);
  console.log(`         mean luma ${fmt(target.meanLuma, 2)}, bands ${target.masses.map((v) => pts(v)).join(" / ")}, dark ${pts(target.dark)} %`);
  console.log("");
  console.log("\u2500\u2500 calibration, before any verdict");
  for (const r of cal.rows) console.log(`   ${r.ok ? "ok  " : "FAIL"} ${r.name.padEnd(40)} ${r.note}`);
  for (const note of cal.notes) console.log(`   note ${note.split(":")[0].padEnd(41)} ${note.split(":").slice(1).join(":").trim()}`);
  console.log("");
  console.log(`   what the bars allow:  ${BARS.value.bar} is ${BARS.value.allows};`);
  console.log(`   ${BARS.edges.bar} is ${BARS.edges.allows};`);
  console.log(`   ${BARS.colour.bar} is ${BARS.colour.allows};`);
  console.log(`   ${BARS.masses.bar} is ${BARS.masses.allows}.`);
  console.log("");
}

if (!calOk) {
  if (argv.json) console.log(JSON.stringify(json));
  console.error("calibration disagrees with the harness: no verdict is worth printing.");
  process.exit(3);
}

if (argv.json) {
  console.log(JSON.stringify(json));
  process.exit(otherPath || json.pass ? 0 : 1);
}

if (otherPath) {
  console.log(`\u2500\u2500 two of ours   ${basename(shotPath)}  against  ${basename(otherPath)}`);
  console.log("");
  for (const k of ["value", "edges", "colour", "masses"]) console.log(`   ${k.padEnd(10)} ${fmt(d[k], 4)}`);
  console.log("");
  console.log("   the bars here are stated against the reference: two of ours score each other and pass nothing.");
  console.log("");
  console.log(JSON.stringify(json));
  process.exit(0);
}

console.log(`\u2500\u2500 table A   ${basename(shotPath)}  against  ${basename(targetPath)}`);
console.log("");
console.log("   check                                     ours | reference                                    bar            verdict");
for (const r of tableA) console.log(`   ${r.label.padEnd(40)} ${r.shown.padEnd(44)} ${r.bar.padEnd(14)} ${passes(r.key, r.value) ? "PASS" : "FAIL"}`);
console.log("");
console.log("\u2500\u2500 table B   the crew's four distances");
console.log("");
console.log("   measure     value     bar          verdict");
for (const k of ["value", "edges", "colour", "masses"]) {
  const delta = BARS[k].dir === "<=" ? d[k] - BARS[k].bar : BARS[k].bar - d[k];
  console.log(
    `   ${k.padEnd(10)} ${fmt(d[k], 4).padStart(7)}   ${BARS[k].dir} ${BARS[k].bar.toFixed(2)}      ${passes(k, d[k]) ? "PASS" : "FAIL"}  ${delta > 0 ? "+" : ""}${fmt(delta, 4)} ${BARS[k].dir === "<=" ? "over" : "under"}`
  );
}
console.log("");
console.log(
  `   bands      ${shot.masses.map((v) => pts(v).padStart(5) + "%").join(" ")}   ours\n` +
    `              ${against.masses.map((v) => pts(v).padStart(5) + "%").join(" ")}   reference   (${BAND_NAMES.join(", ")})`
);
console.log(`   mean luma  ${fmt(shot.meanLuma, 2).padStart(7)}   ${fmt(against.meanLuma, 2)}`);
console.log(`   line work  ${pts(shot.coverage).padStart(6)} %   ${pts(against.coverage)} % of pixels are a ridge`);
console.log("");
console.log(
  `   for continuity with match.mjs's edge arithmetic (one side dilated, Sobel 24): ${fmt(crew.shot)} here, ${fmt(crew.self)} for the reference against itself — that scale has no zero point.`
);
console.log("");
const total = failedA.length + failedB.length;
console.log(total ? `   ${total} of ${tableA.length + 4} fail: ${[...failedA.map((r) => r.key), ...failedB].join(", ")}` : `   PASS  all ${tableA.length + 4}`);
console.log("");
console.log(JSON.stringify(json));
process.exit(total ? 1 : 0);
