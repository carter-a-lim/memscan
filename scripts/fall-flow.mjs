/**
 * Does the fall read down, or sideways? Measured, not argued.
 *
 *   node scripts/fall-flow.mjs measure            # the recorded film
 *   node scripts/fall-flow.mjs selftest           # the matcher's own error bar
 *   node scripts/fall-flow.mjs predict --rig current|fix
 *
 * `measure` decodes the recorded film's fall band with ffmpeg and block-matches
 * frame pairs to get the background's flow. It reports, per strip and per
 * frame, the flow direction in degrees off screen-vertical (0 = straight up the
 * frame), the magnitude in px/frame at 1440x900, the figure's silhouette axis,
 * and the camera's roll reconstructed from the telemetry `rot` column.
 *
 * `predict` does the same job geometrically: it projects the wall's face from a
 * camera path, so a rig can be judged before it is recorded. It reads its
 * constants out of `frame.ts` and `ride.ts` and fails if they are not there, so
 * a prediction cannot silently drift from the film it predicts.
 *
 * Method. Frames are decoded to gray at 288x180 and high-passed (the wall is
 * large flat fields of a single value between its cells; on the raw picture a
 * flat patch "matches" anywhere and the flow collapses to zero). Each 12x12
 * patch is matched by SAD over a +-10 px full search, the peak refined by a
 * parabola in x and y, and patches below a texture floor or with a soft peak
 * are dropped. `selftest` shifts a real frame by a known integer displacement
 * and reports what the matcher recovers, which is the script's own error bar.
 *
 * Conventions. Image coordinates are x right, y down. A flow of (dx, dy) is
 * reported as atan2(dx, -dy) in degrees: 0 is toward the top of the frame,
 * +90 toward the right edge, -90 toward the left, +-180 toward the bottom.
 * Roll rotates the flow vector and the screen's up axis together, so this angle
 * is roll-invariant — which is why roll can never be the cause of a sideways
 * read on its own, and why it is measured rather than assumed.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const HERE = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const ROOT = resolve(HERE, "..");
const ARTIFACTS = "C:/Users/carte/.capy/artifacts/captain-cyberpunk-site-jvk413";

const argv = process.argv.slice(2);
const mode = argv[0] ?? "measure";
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const num = (name, fallback) => Number(arg(name, fallback));

/* ------------------------------------------------------------------ the strip */

const DEG = 180 / Math.PI;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** The film: 1440x900 at 60 fps, frame i = 1 + floor(60 t). */
const FRAME = { w: 1440, h: 900, fps: 60 };
/** Block matching runs here; magnitudes are reported at 1440 (x5). */
const PY = { w: 288, h: 180 };
/** The silhouette is cut at full half-width. */
const MASK = { w: 720, h: 450 };
const PX = FRAME.w / PY.w;

const FALL = { from: 584, to: 1392, gap: 1, stride: 2 };
const MATCH = { patch: 12, step: 8, search: 10, minVar: 14, minPeak: 0.55 };
/**
 * The body's cut, and how often its axis is taken. The wall's face measures a
 * sum of 113 over three channels and he measures under 45, so 60 separates them
 * with room to spare; the sampled pass is a colour pass because the cut is in
 * luminance, not in gray.
 */
const SILHOUETTE = { sum: Number(arg("sum", 60)), minPixels: 350 };
const SIL_STRIDE = 8;

const STRIPS = {
  left: [0.0, 0.0, 1 / 3, 1.0],
  right: [2 / 3, 0.0, 1.0, 1.0],
  upper: [0.0, 0.0, 1.0, 1 / 3],
  lower: [0.0, 2 / 3, 1.0, 1.0],
  centre: [1 / 3, 1 / 3, 2 / 3, 2 / 3]
};

/* ------------------------------------------------------------------- helpers */

const median = (a) => {
  if (!a.length) return NaN;
  const s = Float64Array.from(a).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
};
const quantile = (a, q) => {
  if (!a.length) return NaN;
  const s = Float64Array.from(a).sort();
  const p = clamp(q) * (s.length - 1);
  const i = Math.floor(p);
  return s[i] + (s[Math.min(s.length - 1, i + 1)] - s[i]) * (p - i);
};
const spread = (a) => (a.length ? quantile(a, 0.75) - quantile(a, 0.25) : NaN);
const fmt = (v, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : "—");
const norm = (v) => { const n = Math.hypot(...v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/* ---------------------------------------------------------------- telemetry */

function loadTelemetry(path) {
  const rows = new Map();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    rows.set(r.i, r);
  }
  return rows;
}

/**
 * three's Euler XYZ matrix (Matrix4.makeRotationFromEuler, order 'XYZ'), so the
 * camera's own axes can be read back out of the telemetry's euler column.
 */
function axesFromEuler(x, y, z) {
  const c1 = Math.cos(x), s1 = Math.sin(x);
  const c2 = Math.cos(y), s2 = Math.sin(y);
  const c3 = Math.cos(z), s3 = Math.sin(z);
  return {
    X: [c2 * c3, c1 * s3 + s1 * s2 * c3, s1 * s3 - c1 * s2 * c3],
    Y: [-c2 * s3, c1 * c3 - s1 * s2 * s3, s1 * c3 + c1 * s2 * s3],
    Z: [s2, -s1 * c2, c1 * c2]
  };
}

/**
 * Roll: the angle between the camera's up and the world up projected square to
 * the view axis. Zero for any pitch or yaw; only a roll makes it non-zero.
 */
function rollOf(axes) {
  const f = [-axes.Z[0], -axes.Z[1], -axes.Z[2]];
  const d = f[1];
  const h = norm([-d * f[0], 1 - d * f[1], -d * f[2]]);
  const up = axes.Y;
  const c = dot(up, h);
  const s = dot(cross(up, h), f);
  return Math.atan2(s, c) * DEG;
}

/** The camera's forward, from the euler triple: -Z of the matrix. */
const forwardOf = (axes) => [-axes.Z[0], -axes.Z[1], -axes.Z[2]];

/* ------------------------------------------------------------------- decoder */

/** Decode a range to gray, frame by frame, before any measurement. */
function decode(film, from, to, w, h) {
  return new Promise((res, rej) => {
    const ff = spawn(
      "ffmpeg",
      ["-v", "error", "-i", film, "-vf", `select='between(n\\,${from - 1}\\,${to - 1})',scale=${w}:${h}:flags=area,format=gray`, "-vsync", "0", "-f", "rawvideo", "pipe:1"],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    const size = w * h;
    const out = [];
    let carry = Buffer.alloc(0);
    let n = from;
    let err = "";
    ff.stdout.on("data", (chunk) => {
      carry = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      while (carry.length >= size) {
        out.push({ i: n++, data: carry.subarray(0, size) });
        carry = carry.subarray(size);
      }
    });
    ff.stderr.on("data", (d) => { err += d; });
    ff.on("close", (code) => (code === 0 ? res(out) : rej(new Error(`ffmpeg ${code}: ${err}`))));
  });
}

/**
 * High-pass a gray frame: I minus a 5x5 box mean. The wall between its cells is
 * a single value, and on the raw picture such a patch matches anywhere at
 * SAD 0. After this a flat field has no energy at all and is rejected outright.
 */
function highpass(src, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y += 1) {
    for (let x = 2; x < w - 2; x += 1) {
      let s = 0;
      for (let j = -2; j <= 2; j += 1) for (let i = -2; i <= 2; i += 1) s += src[(y + j) * w + x + i];
      out[y * w + x] = src[y * w + x] - s / 25;
    }
  }
  return out;
}

/** A sampled colour pass: every `every` frames of the range, rgb24 at w x h. */
function decodeRGB(film, from, to, w, h, every) {
  return new Promise((res, rej) => {
    const ff = spawn(
      "ffmpeg",
      ["-v", "error", "-i", film, "-vf", `select='not(mod(n\,${every}))*between(n\,${from - 1}\,${to - 1})',scale=${w}:${h}:flags=area,format=rgb24`, "-vsync", "0", "-f", "rawvideo", "pipe:1"],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    const size = w * h * 3;
    const wanted = [];
    for (let n = from - 1; n <= to - 1; n += 1) if (n % every === 0) wanted.push(n + 1);
    const out = [];
    let carry = Buffer.alloc(0);
    let k = 0;
    let err = "";
    ff.stdout.on("data", (chunk) => {
      carry = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      while (carry.length >= size) {
        out.push({ i: wanted[k++] ?? -1, data: carry.subarray(0, size) });
        carry = carry.subarray(size);
      }
    });
    ff.stderr.on("data", (d) => { err += d; });
    ff.on("close", (code) => (code === 0 ? res(out) : rej(new Error(`ffmpeg ${code}: ${err}`))));
  });
}

/* -------------------------------------------------------------- block match */

/**
 * SAD block match on one patch, full search, parabolic sub-pixel refinement.
 * Returns null for a flat patch or a soft peak.
 */
function match(a, b, w, cx, cy, patch, search) {
  const r = patch >> 1;
  let mean = 0;
  for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) mean += a[(cy + y) * w + cx + x];
  mean /= patch * patch;
  let variance = 0;
  for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) {
    const d = a[(cy + y) * w + cx + x] - mean;
    variance += d * d;
  }
  variance /= patch * patch;
  if (variance < MATCH.minVar) return null;

  const side = search * 2 + 1;
  const sad = new Float64Array(side * side);
  let best = Infinity, bx = 0, by = 0, total = 0;
  for (let dy = -search; dy <= search; dy += 1) {
    for (let dx = -search; dx <= search; dx += 1) {
      let s = 0;
      for (let y = -r; y <= r; y += 1) {
        const oa = (cy + y) * w + cx - r;
        const ob = (cy + y + dy) * w + cx + dx - r;
        for (let x = 0; x < patch; x += 1) s += Math.abs(a[oa + x] - b[ob + x]);
      }
      const k = (dy + search) * side + (dx + search);
      sad[k] = s;
      total += s;
      if (s < best) { best = s; bx = dx; by = dy; }
    }
  }
  const avg = total / (side * side);
  if (best > MATCH.minPeak * avg) return null;
  if (Math.abs(bx) === search || Math.abs(by) === search) return null;

  const at = (dx, dy) => sad[(dy + search) * side + (dx + search)];
  const par = (m, c, p) => {
    const d = m - 2 * c + p;
    return Math.abs(d) < 1e-6 ? 0 : (0.5 * (m - p)) / d;
  };
  const sx = par(at(bx - 1, by), at(bx, by), at(bx + 1, by));
  const sy = par(at(bx, by - 1), at(bx, by), at(bx, by + 1));
  return {
    dx: bx + clamp(sx, -0.5, 0.5),
    dy: by + clamp(sy, -0.5, 0.5),
    quality: 1 - best / avg,
    variance
  };
}

/** The whole field for one pair: every patch on the step grid. */
function field(a, b, w, h) {
  const r = MATCH.patch >> 1;
  const vecs = [];
  for (let cy = r; cy < h - r; cy += MATCH.step) {
    for (let cx = r; cx < w - r; cx += MATCH.step) {
      const m = match(a, b, w, cx, cy, MATCH.patch, MATCH.search);
      if (!m) continue;
      vecs.push({
        x: cx / w,
        y: cy / h,
        dx: m.dx,
        dy: m.dy,
        mag: Math.hypot(m.dx, m.dy),
        q: m.quality,
        angle: Math.atan2(m.dx, -m.dy) * DEG
      });
    }
  }
  return vecs;
}

/* -------------------------------------------------------------- the figure */

/**
 * The body is the darkest thing in the fall frame: the wall's own face measures
 * (24, 30, 59) — a sum of 113 — and he measures under 45 in every sample of the
 * band, so a luminance threshold cuts him out of the picture where no motion cue
 * will. Thin ink lines go with him, so the component has to avoid the border
 * (which is where a dark sky would be) and sit near the middle of the frame.
 * PCA over its pixels is his long axis: 0 would be a body hanging feet-down,
 * +-90 a body lying across the frame.
 */
function silhouette(rgb, w, h) {
  const live = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const j = i * 3;
    live[i] = rgb[j] + rgb[j + 1] + rgb[j + 2] < SILHOUETTE.sum ? 1 : 0;
  }
  const label = new Int32Array(w * h).fill(-1);
  const comps = [];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start += 1) {
    if (!live[start] || label[start] >= 0) continue;
    const id = comps.length;
    let n = 0, sp = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, sumx = 0, sumy = 0, edge = false;
    stack[sp++] = start;
    label[start] = id;
    while (sp) {
      const p = stack[--sp];
      const px = p % w, py = (p / w) | 0;
      n += 1; sumx += px; sumy += py;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
      if (px === 0 || py === 0 || px === w - 1 || py === h - 1) edge = true;
      if (px > 0 && live[p - 1] && label[p - 1] < 0) { label[p - 1] = id; stack[sp++] = p - 1; }
      if (px < w - 1 && live[p + 1] && label[p + 1] < 0) { label[p + 1] = id; stack[sp++] = p + 1; }
      if (py > 0 && live[p - w] && label[p - w] < 0) { label[p - w] = id; stack[sp++] = p - w; }
      if (py < h - 1 && live[p + w] && label[p + w] < 0) { label[p + w] = id; stack[sp++] = p + w; }
    }
    comps.push({ id, n, x0, x1, y0, y1, cx: sumx / n, cy: sumy / n, edge });
  }
  const central = comps.filter(
    (c) => !c.edge && c.n > SILHOUETTE.minPixels && c.cx > w * 0.2 && c.cx < w * 0.8 && c.cy > h * 0.08 && c.cy < h * 0.7 &&
      c.x1 - c.x0 < w * 0.55 && c.y1 - c.y0 < h * 0.55
  );
  if (!central.length) return null;
  const best = central.sort((p, q) => q.n - p.n)[0];
  let sxx = 0, syy = 0, sxy = 0, n = 0;
  for (let i = 0; i < w * h; i += 1) {
    if (label[i] !== best.id) continue;
    const x = (i % w) - best.cx;
    const y = ((i / w) | 0) - best.cy;
    sxx += x * x; syy += y * y; sxy += x * y; n += 1;
  }
  sxx /= n; syy /= n; sxy /= n;
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ax = Math.cos(theta), ay = Math.sin(theta);
  const l1 = sxx * ax * ax + 2 * sxy * ax * ay + syy * ay * ay;
  const l2 = sxx * ay * ay - 2 * sxy * ax * ay + syy * ax * ax;
  return {
    id: best.id,
    pixels: n,
    cx: best.cx / w,
    cy: best.cy / h,
    w: (best.x1 - best.x0 + 1) / w,
    h: (best.y1 - best.y0 + 1) / h,
    elongation: Math.sqrt(Math.max(l1, l2) / Math.max(1e-6, Math.min(l1, l2))),
    /** Long axis in the flow convention: 0 = along the screen's vertical. */
    axis: Math.atan2(ax, -ay) * DEG,
    label
  };
}

/* ----------------------------------------------------------------- selftest */

/** Shift a real frame by a known displacement and ask the matcher for it back. */
async function selftest() {
  const film = arg("film", `${ARTIFACTS}/renders/MEMS-21/cutscene-world.mp4`);
  const at = num("at", 700);
  const [f0] = await decode(film, at, at, PY.w, PY.h);
  const a = highpass(f0.data, PY.w, PY.h);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5);
  const rows = [];
  for (const [sx, sy] of [[0, 8], [6, 6], [-8, 2], [2.5, -3.3], [0.4, -0.6], [-1.7, 4.2]]) {
    // b(x,y) = a(x + sx, y + sy): the picture has moved by (-sx, -sy), and the
    // recovered field should be exactly that. Uniform, so any deviation is the
    // matcher's own error and not the shot's perspective. Then once more with
    // ±2 levels of noise, which is what a real pair carries.
    for (const noise of [0, 2]) {
      const b = new Float32Array(PY.w * PY.h);
      for (let y = 0; y < PY.h; y += 1) {
        for (let x = 0; x < PY.w; x += 1) {
          const ux = clamp(x + sx, 0, PY.w - 1.001);
          const uy = clamp(y + sy, 0, PY.h - 1.001);
          const x0 = Math.floor(ux), y0 = Math.floor(uy);
          const fx = ux - x0, fy = uy - y0;
          const p = (xx, yy) => a[yy * PY.w + xx];
          b[y * PY.w + x] =
            p(x0, y0) * (1 - fx) * (1 - fy) + p(x0 + 1, y0) * fx * (1 - fy) +
            p(x0, y0 + 1) * (1 - fx) * fy + p(x0 + 1, y0 + 1) * fx * fy + noise * rnd();
        }
      }
      const vecs = field(a, b, PY.w, PY.h);
      const dx = median(vecs.map((v) => v.dx));
      const dy = median(vecs.map((v) => v.dy));
      rows.push({ truth: [-sx, -sy], got: [dx, dy], err: Math.hypot(dx + sx, dy + sy), n: vecs.length, angleErr: Math.abs(vecs.reduce((s, v) => s + 0, 0) + Math.atan2(dx, -dy) * DEG - Math.atan2(-sx, sy) * DEG), noise, sx, sy });
    }
  }
  process.stdout.write(`# selftest at frame ${at}: a real frame shifted by a known displacement\n\n`);
  process.stdout.write("| applied (px, at 288, + = picture moved left/down) | noise ± | recovered | error px | error at 1440 (x5) | direction error ° | patches |\n|---|---|---|---|---|---|---|\n");
  for (const r of rows) {
    process.stdout.write(`| (${-r.sx}, ${-r.sy}) | ${r.noise} | (${fmt(r.got[0], 2)}, ${fmt(r.got[1], 2)}) | ${fmt(r.err, 2)} | ${fmt(r.err * PX, 2)} | ${fmt(r.angleErr, 1)} | ${r.n} |\n`);
  }
  const errs = rows.map((r) => r.err);
  process.stdout.write(`\nmedian position error ${fmt(median(errs), 2)} px at 288 = ${fmt(median(errs) * PX, 2)} px at 1440; max direction error ${fmt(Math.max(...rows.map((r) => r.angleErr)), 1)}°\n`);
}

/* ------------------------------------------------------------------ measure */

async function measure() {
  const film = arg("film", `${ARTIFACTS}/renders/MEMS-21/cutscene-world.mp4`);
  const tel = arg("telemetry", `${ARTIFACTS}/renders/MEMS-21/cutscene-world.telemetry.jsonl`);
  const from = num("from", FALL.from);
  const to = num("to", FALL.to);
  const gap = num("gap", FALL.gap);
  const stride = num("stride", FALL.stride);
  const out = arg("out", "");
  const dump = arg("dump", "");
  if (!existsSync(film)) throw new Error(`no film at ${film}`);
  const rows = loadTelemetry(tel);

  process.stderr.write(`decoding ${film} ${from}..${to} …\n`);
  const low = await decode(film, from, to, PY.w, PY.h);
  const colour = await decodeRGB(film, from, to, MASK.w, MASK.h, SIL_STRIDE);
  process.stderr.write(`  ${low.length} frames at ${PY.w}x${PY.h}, ${colour.length} sampled at ${MASK.w}x${MASK.h}\n`);
  if (!low.length) throw new Error("no frames decoded");
  if (dump) mkdirSync(dump, { recursive: true });

  const silByFrame = new Map();
  for (const f of colour) {
    const sil = silhouette(f.data, MASK.w, MASK.h);
    if (!sil || sil.pixels < SILHOUETTE.minPixels) continue;
    silByFrame.set(f.i, sil);
    if (dump) {
      const body = Buffer.alloc(MASK.w * MASK.h);
      for (let p = 0; p < body.length; p += 1) {
        body[p] = sil.label[p] === sil.id ? 255 : (f.data[p * 3] + f.data[p * 3 + 1] + f.data[p * 3 + 2]) >> 1;
      }
      writeFileSync(`${dump}/mask-${f.i}.pgm`, Buffer.concat([Buffer.from(`P5\n${MASK.w} ${MASK.h}\n255\n`), body]));
    }
  }
  process.stderr.write(`  ${silByFrame.size}/${colour.length} sampled frames carry a body\n`);

  const hp = low.map((f) => highpass(f.data, PY.w, PY.h));
  const perFrame = [];
  const stripPool = Object.fromEntries(Object.keys(STRIPS).map((k) => [k, []]));
  const stripMag = Object.fromEntries(Object.keys(STRIPS).map((k) => [k, []]));
  const allPool = [], allMag = [], mask = [];

  for (let k = 0; k + gap < low.length; k += stride) {
    const i = low[k].i;
    const vecs = field(hp[k], hp[k + gap], PY.w, PY.h);
    if (!vecs.length) continue;
    const frameMedian = median(vecs.map((v) => v.mag));
    for (const v of vecs) v.figure = v.mag < 0.35 * frameMedian;

    const row = { i, t: rows.get(i)?.t ?? NaN, strips: {} };
    for (const [name, [x0, y0, x1, y1]] of Object.entries(STRIPS)) {
      const inside = vecs.filter((v) => !v.figure && v.x >= x0 && v.x < x1 && v.y >= y0 && v.y < y1);
      if (inside.length < 6) { row.strips[name] = null; continue; }
      const ang = inside.map((v) => v.angle);
      const mag = inside.map((v) => v.mag * PX);
      row.strips[name] = {
        n: inside.length,
        angle: median(ang),
        p25: quantile(ang, 0.25),
        p75: quantile(ang, 0.75),
        mag: median(mag),
        within10: inside.filter((v) => Math.abs(v.angle) <= 10).length / inside.length
      };
      stripPool[name].push(row.strips[name].angle);
      stripMag[name].push(row.strips[name].mag);
    }
    const bg = vecs.filter((v) => !v.figure);
    if (bg.length) {
      const ang = bg.map((v) => v.angle);
      row.bg = {
        n: bg.length,
        angle: median(ang),
        p25: quantile(ang, 0.25),
        p75: quantile(ang, 0.75),
        mag: median(bg.map((v) => v.mag * PX)),
        within10: bg.filter((v) => Math.abs(v.angle) <= 10).length / bg.length
      };
      allPool.push(row.bg.angle);
      allMag.push(row.bg.mag);
    }

    let sil = null;
    for (let d = 0; d <= SIL_STRIDE && !sil; d += 1) sil = silByFrame.get(i - d) ?? null;
    if (sil) {
      const inside = vecs.filter((v) => v.figure);
      row.figure = {
        pixels: sil.pixels,
        axis: sil.axis,
        elongation: sil.elongation,
        cx: sil.cx,
        cy: sil.cy,
        w: sil.w,
        h: sil.h,
        screenMag: inside.length ? median(inside.map((v) => v.mag * PX)) : NaN
      };
      mask.push(row.figure);
    }

    const t = rows.get(i);
    if (t) {
      const ax = axesFromEuler(t.rot[0], t.rot[1], t.rot[2]);
      row.roll = rollOf(ax);
      const fwd = forwardOf(ax);
      const prev = rows.get(i - gap);
      const next = rows.get(i + gap);
      if (prev && next) {
        const v = norm([next.pos[0] - prev.pos[0], next.pos[1] - prev.pos[1], next.pos[2] - prev.pos[2]]);
        row.camVelOffVertical = Math.atan2(v[0] === 0 && v[2] === 0 ? 0 : Math.hypot(v[0], v[2]), -v[1]) * DEG;
        row.camVel = v;
      }
      row.fov = t.fov;
      void fwd;
    }
    perFrame.push(row);
  }

  const summary = { film, from, to, gap, stride, pairs: perFrame.length, py: PY, px: PX, strips: {}, bg: {}, figure: {}, roll: {}, camVel: {} };
  for (const name of Object.keys(STRIPS)) {
    const a = stripPool[name].filter(Number.isFinite);
    if (!a.length) { summary.strips[name] = null; continue; }
    const fr = perFrame.filter((r) => r.strips[name]);
    summary.strips[name] = {
      frames: a.length,
      angle: median(a),
      spread: spread(a),
      p05: quantile(a, 0.05),
      p95: quantile(a, 0.95),
      mag: median(stripMag[name].filter(Number.isFinite)),
      verticalShare: fr.filter((r) => Math.abs(r.strips[name].angle) <= 10).length / Math.max(1, fr.length)
    };
  }
  if (allPool.length) {
    summary.bg = {
      frames: allPool.length,
      angle: median(allPool),
      spread: spread(allPool),
      p05: quantile(allPool, 0.05),
      p95: quantile(allPool, 0.95),
      mag: median(allMag.filter(Number.isFinite)),
      verticalShare: allPool.filter((v) => Math.abs(v) <= 10).length / allPool.length
    };
  }
  if (mask.length) {
    const axes = mask.map((m) => Math.abs(m.axis));
    summary.figure = {
      frames: mask.length,
      axis: median(axes),
      p05: quantile(axes, 0.05),
      p95: quantile(axes, 0.95),
      pixels: median(mask.map((m) => m.pixels)),
      screenMag: median(mask.map((m) => m.screenMag).filter(Number.isFinite)),
      cx: median(mask.map((m) => m.cx)),
      cy: median(mask.map((m) => m.cy)),
      box: [median(mask.map((m) => m.w)), median(mask.map((m) => m.h))]
    };
  }
  const rolls = perFrame.map((r) => r.roll).filter(Number.isFinite);
  if (rolls.length) {
    summary.roll = {
      frames: rolls.length,
      maxAbs: Math.max(...rolls.map(Math.abs)),
      median: median(rolls),
      p05: quantile(rolls, 0.05),
      p95: quantile(rolls, 0.95)
    };
  }
  const cvs = perFrame.map((r) => r.camVelOffVertical).filter(Number.isFinite);
  if (cvs.length) {
    summary.camVel = {
      frames: cvs.length,
      median: median(cvs),
      p05: quantile(cvs, 0.05),
      p95: quantile(cvs, 0.95),
      min: Math.min(...cvs),
      max: Math.max(...cvs)
    };
  }

  print(summary, perFrame);
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ summary, frames: perFrame }, null, 1));
    process.stderr.write(`wrote ${out}\n`);
  }
  return summary;
}

function print(summary, perFrame) {
  const L = [];
  L.push(`# fall flow — ${summary.pairs} frame pairs, ${summary.py.w}x${summary.py.h} match, gap ${summary.gap}`);
  L.push("");
  L.push("| strip | frames | median ° from screen-vertical | IQR | p05 | p95 | mag px/frame @1440 | frames within ±10° |");
  L.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  const show = (name, s) => {
    if (!s) { L.push(`| ${name} | 0 | — | — | — | — | — | — |`); return; }
    L.push(`| ${name} | ${s.frames} | **${fmt(s.angle)}** | ${fmt(s.spread)} | ${fmt(s.p05)} | ${fmt(s.p95)} | ${fmt(s.mag, 1)} | ${fmt(100 * s.verticalShare, 0)}% |`);
  };
  for (const name of Object.keys(STRIPS)) show(name, summary.strips[name]);
  show("background (all)", summary.bg);
  L.push("");
  if (summary.figure) {
    const f = summary.figure;
    L.push(`figure: ${f.frames} frames, silhouette long axis ${fmt(f.axis)}° from screen-vertical (p05 ${fmt(f.p05)}, p95 ${fmt(f.p95)}), ${fmt(f.pixels, 0)} px, box ${fmt(f.box[0], 2)}x${fmt(f.box[1], 2)} of frame, its own screen motion ${fmt(f.screenMag, 2)} px/frame vs background ${fmt(summary.bg?.mag ?? NaN, 1)}`);
  }
  if (summary.roll) L.push(`roll: max |${fmt(summary.roll.maxAbs, 2)}°|, median ${fmt(summary.roll.median, 2)}°, p05 ${fmt(summary.roll.p05, 2)}, p95 ${fmt(summary.roll.p95, 2)} (${summary.roll.frames} frames)`);
  if (summary.camVel) L.push(`camera velocity off world-vertical: median ${fmt(summary.camVel.median)}°, range ${fmt(summary.camVel.min)}–${fmt(summary.camVel.max)}° (${summary.camVel.frames} frames)`);
  L.push("");
  L.push("| frame | t | left | centre | right | upper | lower | background | mag | figure axis |");
  L.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  const cell = (s) => (s ? `${fmt(s.angle)}° (${fmt(s.n, 0)})` : "—");
  const pick = [600, 700, 800, 900, 1000, 1100, 1200, 1300, 1380];
  const shown = new Set();
  for (const r of perFrame) {
    const p = pick.find((q) => Math.abs(q - r.i) <= 1 && !shown.has(q));
    if (!p) continue;
    shown.add(p);
    L.push(`| ${r.i} | ${fmt(r.t, 2)} | ${cell(r.strips.left)} | ${cell(r.strips.centre)} | ${cell(r.strips.right)} | ${cell(r.strips.upper)} | ${cell(r.strips.lower)} | ${r.bg ? fmt(r.bg.angle) : "—"} | ${r.bg ? fmt(r.bg.mag, 1) : "—"} | ${r.figure ? fmt(r.figure.axis) : "—"} |`);
  }
  process.stdout.write(L.join("\n") + "\n");
}

/* ------------------------------------------------------------------ predict */

/** The frame, read out of the source so a prediction cannot drift from it. */
export function readFrameSource() {
  const src = readFileSync(resolve(ROOT, "src/islands/world/cutscene/frame.ts"), "utf8");
  const grab = (re, name) => {
    const m = src.match(re);
    if (!m) throw new Error(`frame.ts: cannot read ${name}`);
    return Number(m[1]);
  };
  return {
    STREET: grab(/export const STREET = ([\d.]+);/, "STREET"),
    wallX: grab(/WALL = \{ x: ([\d.]+)/, "WALL.x"),
    cellW: grab(/cell: \{ w: ([\d.]+)/, "WALL.cell.w"),
    cellH: grab(/w: [\d.]+, h: ([\d.]+)/, "WALL.cell.h"),
    wallZ0: grab(/WALL = \{ x: [\d.]+, z0: (-?[\d.]+)/, "WALL.z0"),
    wallZ1: grab(/WALL = \{ x: [\d.]+, z0: -?[\d.]+, z1: ([\d.]+)/, "WALL.z1"),
    deckX0: grab(/DECK = \{ x0: (-?[\d.]+)/, "DECK.x0"),
    deckX1: grab(/DECK = \{ x0: -?[\d.]+, x1: (-?[\d.]+)/, "DECK.x1"),
    deckZ1: grab(/DECK = \{ x0: -?[\d.]+, x1: -?[\d.]+, z0: -?[\d.]+, z1: ([\d.]+)/, "DECK.z1"),
    alleyZ: grab(/ALLEY = \{ x: -?[\d.]+, z: ([\d.]+)/, "ALLEY.z"),
    ...(() => {
      const m = readFileSync(resolve(ROOT, "src/islands/world/cutscene/motion.ts"), "utf8");
      const one = (re, name) => {
        const hit = m.match(re);
        if (!hit) throw new Error(`motion.ts: cannot read ${name}`);
        return Number(hit[1]);
      };
      return {
        runX: one(/export const RUN = \{[^}]*?\n  x: (-?[\d.]+),/, "RUN.x"),
        runZ0: one(/export const RUN = \{[^}]*?\n  z0: (-?[\d.]+),/, "RUN.z0"),
        runDist: one(/export const RUN = \{[^}]*?\n  dist: ([\d.]+),/, "RUN.dist")
      };
    })()
  };
}
/** The rig the recorded film carries, so the predictor can be checked against it. */
function filmRig(F) {
  return {
    label: "the recording (old motion.ts: 451 m down the avenue)",
    span: 13.5,
    face: { axis: "x", at: F.wallX, lo: F.wallZ0, hi: F.wallZ1, y0: -F.STREET, y1: 0 },
    body(u) {
      const k = clamp(u);
      const down = -16.4 - (F.STREET - 64 - 16.4) * Math.pow(k, 0.92);
      const drift = k < 0.86 ? 451 * Math.pow(k / 0.86, 0.9) : 451 + (k - 0.86) * 30;
      return [-4.6 - drift * 0.012 + 1.05 * Math.sin(k * 19.4), down + 0.34 * Math.sin(k * 21.7 + 1.1), 141.3 + Math.min(drift, 451)];
    },
    ride: (b) => ({ pos: [b[0] - 5.2, b[1] - 1.7, b[2] - 2.4], look: [b[0] + 0.3, b[1] + 0.15, b[2] + 1.1] }),
    fov: 50,
    roll: () => 0
  };
}

/**
 * The rig as it is now in `motion.ts` — mirrored, with a guard that reads the
 * same numbers back out of the source and refuses to predict if they differ.
 */
function implRig(F) {
  const src = readFileSync(resolve(ROOT, "src/islands/world/cutscene/motion.ts"), "utf8");
  const need = (re, what) => {
    if (!re.test(src)) throw new Error(`motion.ts: cannot find ${what}`);
  };
  // The algebra the mirror below encodes. If any of it moves, this script stops
  // rather than printing a prediction for a shot that no longer exists.
  need(/FALL = \{ y0: 0, y1: -STREET \+ 40, x0: RUN\.x, x1: 0, z0: RUN\.z0 \+ RUN\.dist, z1: CRASH_Z \}/, "FALL");
  need(/const CRASH_Z = ALLEY\.z - 8;/, "CRASH_Z");
  need(/0\.25 \* k \+ 0\.75 \* Math\.pow\(k, 1\.6\)/, "the vertical ease");
  need(/FALL\.z0 \+ \(FALL\.z1 - FALL\.z0\) \* Math\.pow\(k, 1\.5\)/, "the forward ease");
  need(/0\.16 \* \(Math\.sin\(k \* 17\.2\) - 0\)/, "the x wobble");
  need(/0\.22 \* wob\(k, 1\.1\)/, "the y wobble");
  need(/Math\.sin\(v \* 21\.7 \+ phase\) - Math\.sin\(phase\)/, "the wobble shape");
  need(/pos: \[body\[0\] - 4\.6, body\[1\] - 1\.8, body\[2\] \+ 5\.6\]/, "the rig's offset");
  need(/look: \[body\[0\] \+ 0\.2, body\[1\] \+ 0\.15, body\[2\] - 0\.4\]/, "the rig's aim");

  const aimY = Number.isFinite(Number(arg("aim-y", NaN))) ? Number(arg("aim-y")) : 0.15;
  const z1 = F.alleyZ - 8;
  const z0 = F.runZ0 + F.runDist;
  const y1 = -F.STREET + 40;
  const wob = (v, phase) => Math.sin(v * 21.7 + phase) - Math.sin(phase);
  return {
    label: "implemented (motion.ts fallBody + ride)",
    span: 13.5,
    face: { axis: "z", at: F.deckZ1, lo: F.deckX0, hi: F.deckX1, y0: -F.STREET, y1: 0 },
    fall: { y0: 0, y1, x0: F.runX, x1: 0, z0, z1 },
    body(u) {
      const k = clamp(u);
      const down = 0 + (y1 - 0) * (0.25 * k + 0.75 * Math.pow(k, 1.6));
      const along = z0 + (z1 - z0) * Math.pow(k, 1.5);
      return [
        F.runX + (0 - F.runX) * k + 0.16 * (Math.sin(k * 17.2) - 0),
        down + 0.22 * wob(k, 1.1),
        along
      ];
    },
    //  prices the pitch: the aim's height over the body sets how far the
    // vanishing point of the drop sits below the frame.
    ride: (b) => ({ pos: [b[0] - 4.6, b[1] - 1.8, b[2] + 5.6], look: [b[0] + 0.2, b[1] + aimY, b[2] - 0.4] }),
    fov: 50,
    roll: () => 0
  };
}

/** A pinhole camera in the cutscene's metres. */
function cameraOf(rig, u, F) {
  const body = rig.body(u);
  const { pos, look } = rig.ride(body, u);
  const f = norm([look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]]);
  let right = norm(cross(f, [0, 1, 0]));
  let up = cross(right, f);
  const r = rig.roll(u);
  if (r) {
    const c = Math.cos(r), s = Math.sin(r);
    right = [right[0] * c + up[0] * s, right[1] * c + up[1] * s, right[2] * c + up[2] * s];
    up = [up[0] * c - right[0] * s, up[1] * c - right[1] * s, up[2] * c - right[2] * s];
  }
  void F;
  return { pos, f, right, up, fov: rig.fov, body };
}

/** World point to normalised device coords, or null behind the camera. */
function project(cam, P, aspect = 16 / 9) {
  const d = [P[0] - cam.pos[0], P[1] - cam.pos[1], P[2] - cam.pos[2]];
  const z = dot(d, cam.f);
  if (z <= 0.05) return null;
  const th = Math.tan((cam.fov * Math.PI) / 360);
  return [dot(d, cam.right) / z / (th * aspect), dot(d, cam.up) / z / th];
}

/** The unit ray through an NDC point. */
function rayOf(cam, nx, ny, aspect = 16 / 9) {
  const th = Math.tan((cam.fov * Math.PI) / 360);
  return norm([
    cam.f[0] + cam.right[0] * nx * th * aspect + cam.up[0] * ny * th,
    cam.f[1] + cam.right[1] * nx * th * aspect + cam.up[1] * ny * th,
    cam.f[2] + cam.right[2] * nx * th * aspect + cam.up[2] * ny * th
  ]);
}

/** Where a ray meets the face, or null unless it lands inside the face. */
function toFace(cam, nx, ny, face, aspect = 16 / 9) {
  const d = rayOf(cam, nx, ny, aspect);
  const i = face.axis === "x" ? 0 : 2;
  if (Math.abs(d[i]) < 1e-6) return null;
  const t = (face.at - cam.pos[i]) / d[i];
  if (!(t > 0)) return null;
  const P = [cam.pos[0] + d[0] * t, cam.pos[1] + d[1] * t, cam.pos[2] + d[2] * t];
  if (!P.every(Number.isFinite)) return null;
  const along = face.axis === "x" ? P[2] : P[0];
  if (along < face.lo || along > face.hi) return null;
  if (P[1] < face.y0 || P[1] > face.y1) return null;
  return P;
}

/* ------------------------------------------------------------------ the set */

/**
 * Everything solid a fall frame can look at, as boxes, so the ground test is a
 * real occlusion test and not a guess about which wall is in front. Read from
 * `Fall.tsx` and `SideStreet.tsx` so the boxes are the set's own numbers.
 */
function occluders(F) {
  const fall = readFileSync(resolve(ROOT, "src/islands/world/cutscene/Fall.tsx"), "utf8");
  const side = readFileSync(resolve(ROOT, "src/islands/world/cutscene/SideStreet.tsx"), "utf8");
  // The two flanks: 60 wide, STREET tall, spanning [DECK.z1 - 4, 158].
  const z0 = F.deckZ1 - 4;
  const z1 = Number(fall.match(/const z1 = ([\d.]+);/)?.[1]);
  if (!Number.isFinite(z1)) throw new Error("Fall.tsx: cannot read the flanks' z1");
  const boxes = [
    // The tower he jumped off, whose south face is the wall.
    { x0: F.deckX0, x1: F.deckX1, y0: -F.STREET, y1: 0, z0: 0, z1: F.deckZ1 },
    // East flank: x WALL.x .. WALL.x + 60.
    { x0: F.wallX, x1: F.wallX + 60, y0: -F.STREET, y1: 0, z0, z1 },
    // West flank: x -80 .. -20.
    { x0: -80, x1: -20, y0: -F.STREET, y1: 0, z0, z1 }
  ];
  // The cross-block the avenue empties into: 83 wide either side of the mouth,
  // 28 deep from ALLEY.z + 0.5.
  if (!/boxGeometry args=\{\[83, STREET, 28\]\}/.test(side)) throw new Error("SideStreet.tsx: cross-block is not 83 x STREET x 28");
  for (const side_ of [-1, 1]) {
    boxes.push({
      x0: side_ * 46 - 41.5, x1: side_ * 46 + 41.5,
      y0: -F.STREET, y1: 0,
      z0: F.alleyZ + 0.5, z1: F.alleyZ + 0.5 + 28
    });
  }
  return boxes;
}

/** Ray vs box, and the ray vs the street plane. Returns the first hit's y. */
function occlusion(cam, d, boxes, streetY) {
  let best = Infinity; // the distance to the nearest solid
  for (const b of boxes) {
    let tmin = -Infinity;
    let tmax = Infinity;
    const lo = [b.x0, b.y0, b.z0];
    const hi = [b.x1, b.y1, b.z1];
    let hit = true;
    for (let i = 0; i < 3; i += 1) {
      if (Math.abs(d[i]) < 1e-9) {
        if (cam.pos[i] < lo[i] || cam.pos[i] > hi[i]) { hit = false; break; }
        continue;
      }
      const t1 = (lo[i] - cam.pos[i]) / d[i];
      const t2 = (hi[i] - cam.pos[i]) / d[i];
      tmin = Math.max(tmin, Math.min(t1, t2));
      tmax = Math.min(tmax, Math.max(t1, t2));
    }
    if (!hit || tmax < Math.max(tmin, 0)) continue;
    const t = tmin > 0 ? tmin : tmax;
    if (t > 0 && t < best) best = t;
  }
  const groundT = d[1] < -1e-9 ? (streetY - cam.pos[1]) / d[1] : Infinity;
  return { solid: best, ground: groundT, y: cam.pos[1] + d[1] * Math.min(best, groundT) };
}

/**
 * Is the street in frame? Every ray along the frame's lower edge is followed to
 * whichever comes first, solid set or street plane. A ray that reaches the
 * street before anything solid is a frame with the ground in it.
 */
function groundCheck(rig, u, F, boxes) {
  const cam = cameraOf(rig, u, F);
  let margin = Infinity;
  let seen = null;
  for (let nx = -1; nx <= 1.0001; nx += 0.05) {
    for (const ny of [-1, -0.97, -0.94]) {
      const d = rayOf(cam, nx, ny);
      const o = occlusion(cam, d, boxes, -F.STREET);
      if (o.ground < o.solid) {
        const dist = o.ground * Math.hypot(d[0], d[2]);
        if (!seen || dist < seen.dist) seen = { nx, ny, dist };
      } else if (Number.isFinite(o.solid) && Number.isFinite(o.y)) {
        margin = Math.min(margin, o.y + F.STREET);
      }
    }
  }
  return { margin, seen };
}

/** Where he sits in frame, how much of it he takes, and whether the set hides him. */
function framing(rig, u, F, boxes, radius = 1.0) {
  const cam = cameraOf(rig, u, F);
  const c = project(cam, cam.body);
  if (!c) return null;
  // Is he in front of the set, or inside it? A ray to his centre that meets a box
  // before it reaches him is a frame with half a figure in the wall.
  const toBody = [cam.body[0] - cam.pos[0], cam.body[1] - cam.pos[1], cam.body[2] - cam.pos[2]];
  const dist = Math.hypot(...toBody);
  const o = occlusion(cam, norm(toBody), boxes, -F.STREET);
  const hidden = o.solid < dist - 0.05;
  const up = project(cam, [cam.body[0], cam.body[1] + radius, cam.body[2]]);
  const down = project(cam, [cam.body[0], cam.body[1] - radius, cam.body[2]]);
  const left = project(cam, [cam.body[0] - radius, cam.body[1], cam.body[2]]);
  const right = project(cam, [cam.body[0] + radius, cam.body[1], cam.body[2]]);
  const spanY = up && down ? Math.abs(up[1] - down[1]) / 2 : NaN;
  const spanX = left && right ? Math.abs(left[0] - right[0]) / 2 : NaN;
  return {
    x: c[0],
    y: c[1],
    heightFrac: spanY,
    widthFrac: spanX,
    /** 0 at the frame's edge; negative means he is cut by it. */
    edge: Math.min(1 - Math.abs(c[0]) - spanX, 1 - Math.abs(c[1]) - spanY),
    dist,
    hidden
  };
}

/**
 * Predicted flow over the frame, off the face alone: a grid of rays, each ray's
 * hit point projected at u and at u + du, differenced in pixels.
 */
function predict(rig, F, frac = 0.02) {
  const boxes = occluders(F);
  const grid = [];
  for (let gy = -0.92; gy <= 0.93; gy += 0.46) for (let gx = -0.94; gx <= 0.95; gx += 0.235) grid.push([gx, gy]);
  const frames = arg("frames", "");
  const list = (() => {
    if (!frames) return [0.03, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.97].map((q) => 583 + Math.round(q * rig.span * FRAME.fps));
    const range = frames.match(/^([0-9]+)-([0-9]+)$/);
    if (range) {
      const out = [];
      for (let f = Number(range[1]); f <= Number(range[2]); f += 1) out.push(f);
      return out;
    }
    return frames.split(",").map(Number);
  })();
  const rows = [];
  for (const frame of list) {
    const q = clamp((frame - 583) / (rig.span * FRAME.fps));
    const camA = cameraOf(rig, q, F);
    // A centred difference, so the last frames are not measured over a span the
    // clamp has eaten.
    const step = q + frac > 1 ? -frac : frac;
    const camB = cameraOf(rig, clamp(q + step), F);
    const dirs = [], mags = [];
    let hit = 0;
    for (const [gx, gy] of grid) {
      const P = toFace(camA, gx, gy, rig.face);
      if (!P) continue;
      hit += 1;
      const a = project(camA, P);
      const b = project(camB, P);
      if (!a || !b) continue;
      const sign = step < 0 ? -1 : 1;
      const px = sign * (b[0] - a[0]) * (FRAME.w / 2);
      const py = -sign * (b[1] - a[1]) * (FRAME.h / 2);
      if (Math.hypot(px, py) < 1e-6) continue;
      dirs.push(Math.atan2(px, -py) * DEG);
      mags.push(Math.hypot(px, py) / Math.abs(step) / rig.span);
    }
    // A belt is a constant height on the face: two points 20 m apart along it
    // give the belt's angle in the frame.
    const centre = toFace(camA, 0, 0, rig.face);
    let ledge = NaN;
    if (centre) {
      const p1 = project(camA, [centre[0] - 10, centre[1], rig.face.at]);
      const p2 = project(camA, [centre[0] + 10, centre[1], rig.face.at]);
      if (p1 && p2) ledge = Math.atan2(-(p2[1] - p1[1]) * FRAME.h, (p2[0] - p1[0]) * FRAME.w) * DEG;
    }
    // His own travel at A, in the screen's axes, and his speed over the ground.
    const b0 = rig.body(Math.max(0, q - 0.002));
    const b1 = rig.body(Math.min(1, q + 0.002));
    const vel = norm([b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]]);
    const bodyAxis = Math.atan2(dot(vel, camA.right), -dot(vel, camA.up)) * DEG;
    const speed = Math.hypot(b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]) / (0.004 * rig.span);
    const world = Math.atan2(Math.hypot(vel[0], vel[2]), -vel[1]) * DEG;
    const g = groundCheck(rig, q, F, boxes);
    const f = framing(rig, q, F, boxes);
    rows.push({
      u: q,
      t: 9.7 + q * rig.span,
      frame,
      coverage: hit / grid.length,
      angle: median(dirs),
      p05: quantile(dirs, 0.05),
      p95: quantile(dirs, 0.95),
      iqr: quantile(dirs, 0.75) - quantile(dirs, 0.25),
      mag: median(mags) / FRAME.fps,
      bodyAxis,
      ledge,
      speed,
      world,
      margin: g.margin,
      groundSeen: g.seen,
      figure: f
    });
  }
  return rows;
}

function runPredict() {
  const F = readFrameSource();
  const rig = arg("rig", "impl") === "film" ? filmRig(F) : implRig(F);
  const rows = predict(rig, F);
  process.stdout.write(`# predicted flow, ${rig.label}\n\n`);
  process.stdout.write(`face z = ${rig.face.at}, x ${rig.face.lo}..${rig.face.hi} m, y ${rig.face.y0}..${rig.face.y1} m; cells ${F.cellW}x${F.cellH} m; lens fov 50 vertical; 1440x900\n\n`);
  process.stdout.write("| frame | t | face cover | flow ° from vertical | p05 | p95 | IQR | mag px/frame | body axis ° | world path ° | belt ° | speed m/s | lower edge → street m | figure x, y (NDC) | height of frame | width of frame | edge margin | figure vs set |\n");
  process.stdout.write("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n");
  for (const r of rows) {
    const clear = r.groundSeen ? `STREET at ${fmt(r.groundSeen.dist, 0)}` : fmt(r.margin, 1);
    const f = r.figure;
    process.stdout.write(
      `| ${r.frame} | ${fmt(r.t, 2)} | ${fmt(100 * r.coverage, 0)}% | **${fmt(r.angle)}** | ${fmt(r.p05)} | ${fmt(r.p95)} | ${fmt(r.iqr)} | ${fmt(r.mag, 1)} | ${fmt(r.bodyAxis)} | ${fmt(r.world)} | ${fmt(r.ledge)} | ${fmt(r.speed, 1)} | ${clear} | ${f ? fmt(f.x, 2) + ", " + fmt(f.y, 2) : "—"} | ${f ? fmt(100 * f.heightFrac, 0) + "%" : "—"} | ${f ? fmt(100 * f.widthFrac, 0) + "%" : "—"} | ${f ? fmt(f.edge, 2) : "—"} | ${f ? (f.hidden ? "**HIDDEN**" : "clear") : "—"} |\n`
    );
  }
  const ang = rows.map((r) => Math.abs(r.angle)).filter(Number.isFinite);
  process.stdout.write(`\nmedian |flow| ${fmt(median(ang))}° off screen-vertical; worst ${fmt(Math.max(...ang))}°; median magnitude ${fmt(median(rows.map((r) => r.mag).filter(Number.isFinite)), 1)} px/frame\n`);
  const seen = rows.filter((r) => r.groundSeen);
  const margins = rows.map((r) => r.margin).filter(Number.isFinite);
  const tight = rows.reduce((a, b) => (b.margin < a.margin ? b : a), { margin: Infinity });
  process.stdout.write(
    seen.length
      ? `STREET VISIBLE in ${seen.length}/${rows.length} frames; first at frame ${seen[0].frame}\n`
      : `street absent in all ${rows.length} frames; closest the lower edge comes to it is ${fmt(Math.min(...margins), 1)} m, at frame ${tight.frame}\n`
  );
  const figs = rows.filter((r) => r.figure);
  if (figs.length) {
    const edges = figs.map((r) => r.figure.edge);
    process.stdout.write(`figure: x ${fmt(median(figs.map((r) => r.figure.x)), 2)} … ${fmt(Math.min(...figs.map((r) => r.figure.x)), 2)}..${fmt(Math.max(...figs.map((r) => r.figure.x)), 2)} NDC, height ${fmt(100 * median(figs.map((r) => r.figure.heightFrac)), 0)}% of frame, tightest edge margin ${fmt(Math.min(...edges), 2)}\n`);
  }
}

if (mode === "measure") await measure();
else if (mode === "selftest") await selftest();
else if (mode === "predict") runPredict();
else throw new Error(`unknown mode ${mode}`);
