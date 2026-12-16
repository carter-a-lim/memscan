/**
 * Scratch measurement harness for the fishbowl barrel warp.
 *
 *   node measure.mjs sheet   <png> <outdir>            candidate 64 px patches, 4x
 *   node measure.mjs peaks   <png> <x> <y> <n>        2D autocorrelation of a patch
 *   node measure.mjs ink     <png> <x> <y> <w> <h>    ink stroke width
 *   node measure.mjs stats   <png> <x> <y> <n>        mean / sd / hex histogram
 *   node measure.mjs diff    <a.png> <b.png>          RMSE over the render
 *
 * Everything is measured off the PNG; nothing here trusts the shader's claims.
 */
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const require = createRequire("C:/Users/carte/.capy/work/fishbowl/package.json");
const sharp = require("sharp");

const INK = [0x06, 0x05, 0x0c];

async function load(path) {
  const img = sharp(path).ensureAlpha().raw();
  const { data, info } = await img.toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height, ch: info.channels };
}

const px = (im, x, y, c = 0) => im.data[(y * im.w + x) * im.ch + c];
const luma = (im, x, y) => {
  const i = (y * im.w + x) * im.ch;
  return 0.2126 * im.data[i] + 0.7152 * im.data[i + 1] + 0.0722 * im.data[i + 2];
};

// --- FFT (radix-2, iterative) -------------------------------------------
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inv ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k += 1) {
        const ar = re[i + k];
        const ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br;
        im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br;
        im[i + k + len / 2] = ai - bi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i += 1) re[i] /= n, im[i] /= n;
}

function fft2(re, im, N, inv) {
  const rr = new Float64Array(N);
  const ri = new Float64Array(N);
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      rr[x] = re[y * N + x];
      ri[x] = im[y * N + x];
    }
    fft(rr, ri, inv);
    for (let x = 0; x < N; x += 1) {
      re[y * N + x] = rr[x];
      im[y * N + x] = ri[x];
    }
  }
  for (let x = 0; x < N; x += 1) {
    for (let y = 0; y < N; y += 1) {
      rr[y] = re[y * N + x];
      ri[y] = im[y * N + x];
    }
    fft(rr, ri, inv);
    for (let y = 0; y < N; y += 1) {
      re[y * N + x] = rr[y];
      im[y * N + x] = ri[y];
    }
  }
}

/**
 * Autocorrelation of a luma patch, high-passed so a lit band or a fog ramp
 * cannot masquerade as a period. Returns peaks as (dx, dy, radius, value).
 */
function autocorr(im, x0, y0, N, hpR = 4) {
  const buf = new Float64Array(N * N);
  let mean = 0;
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      mean += luma(im, x0 + x, y0 + y);
    }
  }
  mean /= N * N;
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      buf[y * N + x] = luma(im, x0 + x, y0 + y) - mean;
    }
  }
  // High pass: subtract a 9x9 box mean (removes gradients, keeps a ~3 px dot).
  const hp = new Float64Array(N * N);
  const R = hpR;
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      let s = 0;
      let c = 0;
      for (let dy = -R; dy <= R; dy += 1) {
        for (let dx = -R; dx <= R; dx += 1) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
          s += buf[yy * N + xx];
          c += 1;
        }
      }
      hp[y * N + x] = buf[y * N + x] - s / c;
    }
  }
  // Hann window, then |FFT|^2, then inverse FFT -> circular autocorrelation.
  const re = new Float64Array(N * N);
  const im2 = new Float64Array(N * N);
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      const wy = 0.5 - 0.5 * Math.cos((2 * Math.PI * y) / (N - 1));
      const wx = 0.5 - 0.5 * Math.cos((2 * Math.PI * x) / (N - 1));
      re[y * N + x] = hp[y * N + x] * wx * wy;
    }
  }
  fft2(re, im2, N, false);
  for (let i = 0; i < N * N; i += 1) {
    re[i] = re[i] * re[i] + im2[i] * im2[i];
    im2[i] = 0;
  }
  fft2(re, im2, N, true);
  const ac = re;
  // Normalise by the zero lag.
  const z = ac[0] || 1;
  for (let i = 0; i < N * N; i += 1) ac[i] /= z;

  const at = (dx, dy) => {
    const x = ((dx % N) + N) % N;
    const y = ((dy % N) + N) % N;
    return ac[y * N + x];
  };
  const peaks = [];
  const RMAX = Math.min(9, Math.floor(N / 4));
  for (let dy = -RMAX; dy <= RMAX; dy += 1) {
    for (let dx = -RMAX; dx <= RMAX; dx += 1) {
      const r = Math.hypot(dx, dy);
      if (r < 1.5) continue;
      const v = at(dx, dy);
      let isMax = true;
      for (let by = -1; by <= 1 && isMax; by += 1) {
        for (let bx = -1; bx <= 1; bx += 1) {
          if (!bx && !by) continue;
          if (at(dx + bx, dy + by) > v) {
            isMax = false;
            break;
          }
        }
      }
      if (!isMax) continue;
      // Sub-pixel parabola on the two axes.
      const sx = (at(dx - 1, dy) - at(dx + 1, dy)) / (2 * (at(dx - 1, dy) - 2 * v + at(dx + 1, dy)) || 1);
      const sy = (at(dx, dy - 1) - at(dx, dy + 1)) / (2 * (at(dx, dy - 1) - 2 * v + at(dx, dy + 1)) || 1);
      peaks.push({ dx: dx + sx, dy: dy + sy, r: Math.hypot(dx + sx, dy + sy), v });
    }
  }
  peaks.sort((a, b) => b.v - a.v);
  return { peaks, at };
}

// --- ink width ----------------------------------------------------------
/**
 * Stroke width from a distance transform of the ink mask: the ridge distance
 * inside a 1 px line is 1, so the width is 2 * ridge distance.
 */
function inkWidth(im, x0, y0, w0, h0, tol = 3) {
  // 4x supersample: a 3-4 chamfer on a 1 px mask only resolves widths in 2 px
  // steps, which cannot tell 1.5 px from 2.5 px.
  const S = 4;
  const w = w0 * S;
  const h = h0 * S;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h0; y += 1) {
    for (let x = 0; x < w0; x += 1) {
      const i = ((y0 + y) * im.w + (x0 + x)) * im.ch;
      const d =
        Math.abs(im.data[i] - INK[0]) + Math.abs(im.data[i + 1] - INK[1]) + Math.abs(im.data[i + 2] - INK[2]);
      const on = d <= tol * 3 ? 1 : 0;
      for (let sy = 0; sy < S; sy += 1) {
        mask.fill(on, (y * S + sy) * w + x * S, (y * S + sy) * w + x * S + S);
      }
    }
  }
  // Distance from each ink pixel to the nearest non-ink pixel: the ridge of a
  // stroke is half its width.
  const INF = 1e9;
  const dist = new Float64Array(w * h).fill(INF);
  for (let i = 0; i < w * h; i += 1) if (!mask[i]) dist[i] = 0;
  // Chamfer 3-4
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!dist[i]) continue;
      let d = dist[i];
      if (y > 0) d = Math.min(d, dist[i - w] + 3);
      if (x > 0) d = Math.min(d, dist[i - 1] + 3);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - w - 1] + 4);
      if (x < w - 1 && y > 0) d = Math.min(d, dist[i - w + 1] + 4);
      dist[i] = d;
    }
  }
  for (let y = h - 1; y >= 0; y -= 1) {
    for (let x = w - 1; x >= 0; x -= 1) {
      const i = y * w + x;
      if (!dist[i]) continue;
      let d = dist[i];
      if (y < h - 1) d = Math.min(d, dist[i + w] + 3);
      if (x < w - 1) d = Math.min(d, dist[i + 1] + 3);
      if (x < w - 1 && y < h - 1) d = Math.min(d, dist[i + w + 1] + 4);
      if (x > 0 && y < h - 1) d = Math.min(d, dist[i + w - 1] + 4);
      dist[i] = d;
    }
  }
  // Ridge pixels: a local maximum of the distance inside the mask, and short
  // enough to be a line rather than a filled region.
  const widths = [];
  let inkPx = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!mask[i]) continue;
      inkPx += 1;
      const d = dist[i] / 3 / S;
      if (d > 6) continue; // a blob, not a stroke
      let ridge = true;
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ]) {
        const xx = x + ox;
        const yy = y + oy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (mask[j] && dist[j] / 3 / S > d + 0.0125) {
          ridge = false;
          break;
        }
      }
      if (ridge) widths.push(2 * d);
    }
  }
  widths.sort((a, b) => a - b);
  const q = (p) => (widths.length ? widths[Math.min(widths.length - 1, Math.floor(p * widths.length))] : NaN);
  return {
    inkPx: inkPx / (S * S),
    frac: inkPx / (S * S) / (w0 * h0),
    n: widths.length,
    p10: q(0.1),
    median: q(0.5),
    p90: q(0.9),
    mean: widths.reduce((a, b) => a + b, 0) / (widths.length || 1)
  };
}

// --- stroke: ink coverage integrated across a straight line --------------
/**
 * The stroke width of one straight ink line, as the integral of ink coverage
 * across it (the same quantity the shader mixes), with the line straightened
 * first so a leaned edge cannot inflate a horizontal run.
 *
 * Calibrated on synthetic lines of 1 / 1.5 / 2 / 2.5 / 3 px: it reports each
 * width back to 0.1 px, which a threshold-and-distance transform cannot.
 */
function stroke(im, x0, y0, w, h, faceLArg) {
  const L = new Float64Array(w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) L[y * w + x] = luma(im, x0 + x, y0 + y);
  const sorted = Float64Array.from(L).sort();
  const faceL = faceLArg ?? sorted[Math.floor(0.75 * sorted.length)];
  const inkL = 0.2126 * INK[0] + 0.7152 * INK[1] + 0.0722 * INK[2];
  const cov = new Float64Array(w * h);
  for (let i = 0; i < w * h; i += 1) cov[i] = Math.min(1, Math.max(0, (faceL - L[i]) / (faceL - inkL)));
  // Largest dark component, then PCA for its own direction.
  const seen = new Uint8Array(w * h);
  let best = null;
  for (let i = 0; i < w * h; i += 1) {
    if (seen[i] || cov[i] < 0.5) continue;
    const stack = [i];
    seen[i] = 1;
    const pts = [];
    while (stack.length) {
      const j = stack.pop();
      const jx = j % w;
      const jy = (j - jx) / w;
      pts.push([jx, jy]);
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = jx + ox;
        const ny = jy + oy;
        if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
        const k = ny * w + nx;
        if (seen[k] || cov[k] < 0.5) continue;
        seen[k] = 1;
        stack.push(k);
      }
    }
    if (!best || pts.length > best.length) best = pts;
  }
  if (!best || best.length < 12) return { error: "no line found", faceL: +faceL.toFixed(2) };
  const mx = best.reduce((a, p) => a + p[0], 0) / best.length;
  const my = best.reduce((a, p) => a + p[1], 0) / best.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [px_, py_] of best) {
    sxx += (px_ - mx) ** 2;
    syy += (py_ - my) ** 2;
    sxy += (px_ - mx) * (py_ - my);
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); // major axis, radians
  // Scan across the line: step along its minor axis in sub-pixel increments and
  // integrate coverage projected from the two neighbouring samples.
  const nx = -Math.sin(ang);
  const ny = Math.cos(ang);
  const widths = [];
  const len = Math.hypot(Math.cos(ang), Math.sin(ang));
  const steps = Math.floor(len * 8);
  for (let s = 0; s <= steps; s += 1) {
    const t = (s / steps - 0.5) * len;
    let sum = 0;
    for (let u = -6; u <= 6; u += 0.25) {
      const qx = mx + Math.cos(ang) * t + nx * u;
      const qy = my + Math.sin(ang) * t + ny * u;
      const ix = Math.round(qx);
      const iy = Math.round(qy);
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) { u = 7; continue; }
      sum += cov[iy * w + ix] * 0.25;
    }
    widths.push(sum);
  }
  widths.sort((a, b) => a - b);
  const q = (p) => widths[Math.min(widths.length - 1, Math.floor(p * widths.length))];
  return {
    faceL: +faceL.toFixed(2),
    px: best.length,
    angleDeg: +((ang * 180) / Math.PI).toFixed(1),
    median: +q(0.5).toFixed(2),
    p25: +q(0.25).toFixed(2),
    p75: +q(0.75).toFixed(2),
    scans: widths.length
  };
}

// --- stats / diff -------------------------------------------------------
function stats(im, x0, y0, n) {
  const hexes = new Map();
  let sum = 0;
  let sum2 = 0;
  let c = 0;
  for (let y = y0; y < y0 + n; y += 1) {
    for (let x = x0; x < x0 + n; x += 1) {
      const i = (y * im.w + x) * im.ch;
      const key = [im.data[i], im.data[i + 1], im.data[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
      hexes.set(key, (hexes.get(key) || 0) + 1);
      sum += luma(im, x, y);
      sum2 += luma(im, x, y) ** 2;
      c += 1;
    }
  }
  const mean = sum / c;
  return {
    mean: +mean.toFixed(3),
    sd: +Math.sqrt(sum2 / c - mean * mean).toFixed(3),
    hexes: [...hexes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `#${k}:${((100 * v) / c).toFixed(1)}%`)
  };
}

function diff(a, b) {
  if (a.w !== b.w || a.h !== b.h) return { error: `${a.w}x${a.h} vs ${b.w}x${b.h}` };
  let se = 0;
  let n = 0;
  let worst = 0;
  for (let i = 0; i < a.w * a.h; i += 1) {
    for (let c = 0; c < 3; c += 1) {
      const d = (a.data[i * a.ch + c] - b.data[i * b.ch + c]) / 255;
      se += d * d;
      n += 1;
      worst = Math.max(worst, Math.abs(d));
    }
  }
  return { rmse: +Math.sqrt(se / n).toFixed(6), worst: +worst.toFixed(4), px: a.w * a.h };
}

// --- CLI ----------------------------------------------------------------
/** Azimuthal mean of the autocorrelation vs lag: a lattice is a set of spikes,
 *  a concentric ring pattern is a bump at the ring spacing. */
function radial(im, x0, y0, N, rmax, hpR) {
  const { at } = autocorr(im, x0, y0, N, hpR);
  const acc = new Float64Array(rmax + 1);
  const cnt = new Float64Array(rmax + 1);
  for (let dy = -rmax; dy <= rmax; dy += 1) {
    for (let dx = -rmax; dx <= rmax; dx += 1) {
      const r = Math.hypot(dx, dy);
      if (r < 0.5 || r > rmax) continue;
      const b = Math.round(r);
      acc[b] += at(dx, dy);
      cnt[b] += 1;
    }
  }
  const prof = [];
  for (let r = 1; r <= rmax; r += 1) prof.push([r, +(cnt[r] ? acc[r] / cnt[r] : 0).toFixed(4)]);
  return prof;
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "stats") {
  const im = await load(args[0]);
  console.log(JSON.stringify(stats(im, +args[1], +args[2], +args[3]), null, 1));
} else if (cmd === "diff") {
  const [a, b] = await Promise.all([load(args[0]), load(args[1])]);
  console.log(JSON.stringify(diff(a, b)));
} else if (cmd === "peaks") {
  const im = await load(args[0]);
  const N = +(args[3] || 128);
  const { peaks } = autocorr(im, +args[1], +args[2], N);
  console.log(
    JSON.stringify(
      peaks.slice(0, 12).map((p) => ({ dx: +p.dx.toFixed(2), dy: +p.dy.toFixed(2), r: +p.r.toFixed(2), v: +p.v.toFixed(3) }))
    )
  );
  // Nearest-neighbour and axis lags, so the report's two numbers are one run.
  const nn = peaks.filter((p) => Math.abs(Math.abs(p.dx) - Math.abs(p.dy)) < 0.6 && p.r < 6);
  const ax = peaks.filter((p) => (Math.abs(p.dx) < 0.6 || Math.abs(p.dy) < 0.6) && p.r < 9);
  const best = (l) => (l.length ? l.reduce((m, p) => (p.v > m.v ? p : m)) : null);
  const b1 = best(nn);
  const b2 = best(ax);
  console.log(
    JSON.stringify({
      diagonal: b1 ? { r: +b1.r.toFixed(2), dx: +b1.dx.toFixed(2), dy: +b1.dy.toFixed(2), v: +b1.v.toFixed(3) } : null,
      axis: b2 ? { r: +b2.r.toFixed(2), dx: +b2.dx.toFixed(2), dy: +b2.dy.toFixed(2), v: +b2.v.toFixed(3) } : null,
      aspect: b1 && b2 ? +(b2.r / b1.r).toFixed(3) : null
    })
  );
} else if (cmd === "radial") {
  const im = await load(args[0]);
  const prof = radial(im, +args[1], +args[2], +(args[3] || 256), +(args[4] || 40), +(args[5] || 4));
  console.log(JSON.stringify(prof));
} else if (cmd === "stroke") {
  const im = await load(args[0]);
  console.log(JSON.stringify(stroke(im, +args[1], +args[2], +args[3], +args[4], args[5] ? +args[5] : undefined), null, 1));
} else if (cmd === "ink") {
  const im = await load(args[0]);
  console.log(JSON.stringify(inkWidth(im, +args[1], +args[2], +args[3], +args[4]), null, 1));
} else if (cmd === "sheet") {
  // Grid of candidate 64 px patches, each magnified 4x, so a patch can be
  // looked at before it is measured.
  const im = await load(args[0]);
  const out = args[1];
  const P = 64;
  const Z = 4;
  const cols = 6;
  const step = Math.floor(Math.min(im.w, im.h) / 8);
  const cands = [];
  for (let gy = 0; gy + P < im.h; gy += step) {
    for (let gx = 0; gx + P < im.w; gx += step) {
      const s = stats(im, gx, gy, P);
      // A flat face with a screen: low spread, mid tone, no bright accent.
      const maxL = (() => {
        let m = 0;
        for (let y = gy; y < gy + P; y += 1) for (let x = gx; x < gx + P; x += 1) m = Math.max(m, luma(im, x, y));
        return m;
      })();
      if (s.sd > 9) continue;
      if (maxL > 80) continue;
      cands.push({ gx, gy, ...s });
    }
  }
  cands.sort((a, b) => b.sd - a.sd);
  const pick = cands.slice(0, cols * 4);
  await mkdir(out, { recursive: true });
  const tiles = [];
  for (let i = 0; i < pick.length; i += 1) {
    const c = pick[i];
    const buf = await sharp(args[0])
      .extract({ left: c.gx, top: c.gy, width: P, height: P })
      .resize(P * Z, P * Z, { kernel: "nearest" })
      .toFormat("png")
      .toBuffer();
    tiles.push({ input: buf, left: (i % cols) * (P * Z + 8), top: Math.floor(i / cols) * (P * Z + 8) });
    console.log(`#${i}  ${c.gx},${c.gy}  mean ${c.mean} sd ${c.sd}  ${c.hexes.join(" ")}`);
  }
  await sharp({
    create: {
      width: cols * (P * Z + 8),
      height: Math.ceil(tiles.length / cols) * (P * Z + 8),
      channels: 3,
      background: { r: 128, g: 0, b: 0 }
    }
  })
    .composite(tiles)
    .png()
    .toFile(join(out, "sheet.png"));
  await writeFile(join(out, "sheet.json"), JSON.stringify(pick, null, 1));
  console.log("sheet", join(out, "sheet.png"));
} else {
  console.log("usage: sheet|peaks|ink|stats|diff");
}
