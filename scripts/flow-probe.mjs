#!/usr/bin/env node
/**
 * flow-probe.mjs — how much does a recorded film actually move in the frame?
 *
 * Measures apparent image motion between consecutive frames of an mp4, per
 * region, in px/s, and (separately) how many trackable features leave the
 * picture per second. Built to answer "this shot reads slow — is the camera
 * slow or is there nothing near it?", so it reports flow *by region* and by
 * row band: a flat floor under a forward-moving lens has huge flow in its
 * bottom rows and almost none at the horizon, and averaging the two is how a
 * shot gets called slow for the wrong reason.
 *
 * Two methods, deliberately different in what they can see:
 *
 *   lk   Shi–Tomasi corners + pyramidal Lucas–Kanade. Needs 2-D structure, so
 *        it tracks ledges, edges, dashes, letters — anything with a corner.
 *        Blind to a lone horizontal line (aperture problem) and to anything the
 *        ink/halftone pass has flattened.
 *   row  1-D vertical shift of the region's mean-column grayscale profile
 *        (SSD over integer shifts, parabola subpixel). Needs only horizontal
 *        structure, so it reads paving seams, kerbs, a parapet cap — which is
 *        the one thing a floor under a forward camera has. Vertical only, by
 *        construction: it cannot see sideways or rotational motion.
 *
 * Neither method sees motion that has no contrast to see it with. Where the two
 * disagree the picture is telling you which kind of texture is there, not that
 * one of them is wrong.
 *
 *   node scripts/flow-probe.mjs --mp4 film.mp4 [options]
 *
 * Input selection
 *   --mp4 <path>              required; anything ffmpeg decodes.
 *   --from <i> --to <i>       film frames, 1-based, inclusive (default 1..end).
 *                             Film frame i is the frame at i/fps on the clock,
 *                             so i = 1 + floor(fps * t) for a t-driven capture.
 *   --fps <n>                 frames per second of the file (default 60).
 *   --crop <x,y,w,h>          analyse only this window, in recorded pixels.
 *
 * Regions (repeatable; a region is one number in the summary)
 *   --strip <name:x,y,w,h>    corners + LK inside this rect.
 *   --row   <name:x,y,w,h>    row-profile shift inside this rect.
 *   Options given after a region apply to that region:
 *     --profile <px>          split it into horizontal bands this tall and
 *                             report each band (the parallax profile: near
 *                             field at the bottom, vanishing point at the top).
 *     --max-features <n>      corners kept per region per frame (default 160).
 *   With no region given, one `all` row region covers the crop.
 *
 * Phases (repeatable, optional)
 *   --phase <name:from:to>    aggregate this frame range on its own. A pair
 *                             counts for a phase when its *later* frame is in
 *                             the range. Pairs in no phase go to `other`.
 *
 * Method options
 *   --method <lk|row|both>    default both; `row` regions always use row.
 *   --window <n>              LK window edge, odd (default 11).
 *   --levels <n>              LK pyramid levels (default 3).
 *   --iters <n>               LK iterations per level (default 8).
 *   --max-shift <px>          row search half-range (default 64).
 *   --min-eigen <x>           corner threshold, as a fraction of the region's
 *                             strongest response (default 0.01).
 *   --debug                   print a per-pair line to stderr (frame checksum,
 *                             how many features converged): use it to tell a
 *                             decode problem from a texture problem.
 *
 * Prediction (optional, a cross-check of the measurement against geometry)
 *   --telemetry <jsonl>       camera rows {i,pos,rot,fov}: pos in the film's
 *                             world units, rot an XYZ euler in radians
 *                             (three.js camera.rotation).
 *   --plane <y,x0,z0,x1,z1>   a horizontal world plane to project through both
 *                             poses; prints the flow that plane's geometry
 *                             predicts for each region, beside the measurement.
 *   --aspect <n>              fallback frame aspect (default 16/10; the file's
 *                             own width/height is used when it is read).
 *
 * Output
 *   stdout: one summary row per phase and region — feature count, median and
 *           p90 px/s, circular-median direction in degrees, features leaving
 *           the frame per second, and the row profile's decisiveness — then the
 *           row-band profile.
 *   --json <path>             every per-pair record, for a paper trail.
 *
 * Conventions
 *   px/s is per axis: +u is right, +v is down. A camera moving forward down a
 *   corridor shows the floor at the bottom of frame moving *down* fast and the
 *   vanishing point not moving at all.
 *   `exits` counts features whose tracked position leaves the frame in the next
 *   frame; `1s` counts the ones whose current velocity would take them out
 *   within a second. Both are per second.
 *
 * Method error
 *   LK is subpixel — ±0.05 px per pair on a well-textured corner at this window
 *   size, so ±3 px/s at 60 fps. A track that does not converge is dropped, not
 *   averaged in, so broad flat or repetitive texture shows up as a small `n`,
 *   which is the honest signal that there was nothing there to see.
 *   Row profile is ±0.1 px subpixel, ±6 px/s; it also reports `margin`
 *   (second-best SSD / best SSD, both as local minima at least 4 px apart) and
 *   the competing shift in px. A margin of 1 means a periodic pattern, so the
 *   shift is right only to within a period; 1.5 and up is decisive.
 */

import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

/* ------------------------------------------------------------------- args */

function rect4(s, what) {
  const p = s.split(",").map((v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`${what}: not a number: ${v}`);
    return n;
  });
  if (p.length !== 4) throw new Error(`${what}: want x,y,w,h — got ${s}`);
  return p;
}

function parseArgs(argv) {
  const o = {
    mp4: null,
    from: 1,
    to: null,
    fps: 60,
    crop: null,
    regions: [],
    phases: [],
    method: "both",
    window: 11,
    levels: 3,
    iters: 8,
    maxShift: 64,
    minEigen: 0.01,
    telemetry: null,
    plane: null,
    aspect: null,
    json: null,
    debug: false
  };
  let last = null;
  const num = (s, what) => {
    const n = Number(s);
    if (!Number.isFinite(n)) throw new Error(`${what}: not a number: ${s}`);
    return n;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    switch (a) {
      case "--mp4": o.mp4 = argv[++i]; break;
      case "--from": o.from = num(argv[++i], a); break;
      case "--to": o.to = num(argv[++i], a); break;
      case "--fps": o.fps = num(argv[++i], a); break;
      case "--crop": o.crop = rect4(argv[++i], a); break;
      case "--strip":
      case "--row": {
        const s = argv[++i];
        const c = s.indexOf(":");
        if (c < 0) throw new Error(`${a}: want name:x,y,w,h — got ${s}`);
        last = { name: s.slice(0, c), kind: a === "--row" ? "row" : "lk", rect: rect4(s.slice(c + 1), a), profile: 0, maxFeatures: 160 };
        o.regions.push(last);
        break;
      }
      case "--profile": last.profile = num(argv[++i], a); break;
      case "--max-features": last.maxFeatures = num(argv[++i], a); break;
      case "--phase": {
        const [name, f0, f1] = argv[++i].split(":");
        o.phases.push({ name, from: num(f0, a), to: num(f1, a) });
        break;
      }
      case "--method": o.method = argv[++i]; break;
      case "--window": o.window = num(argv[++i], a); break;
      case "--levels": o.levels = num(argv[++i], a); break;
      case "--iters": o.iters = num(argv[++i], a); break;
      case "--max-shift": o.maxShift = num(argv[++i], a); break;
      case "--min-eigen": o.minEigen = num(argv[++i], a); break;
      case "--telemetry": o.telemetry = argv[++i]; break;
      case "--plane": {
        const p = argv[++i].split(",").map(Number);
        if (p.length !== 5 || p.some((v) => !Number.isFinite(v))) throw new Error(`${a}: want y,x0,z0,x1,z1`);
        o.plane = p;
        break;
      }
      case "--aspect": o.aspect = num(argv[++i], a); break;
      case "--json": o.json = argv[++i]; break;
      case "--debug": o.debug = true; break;
      case "-h":
      case "--help": process.stdout.write("see the header of scripts/flow-probe.mjs\n"); process.exit(0); break;
      default: throw new Error(`unknown argument: ${a}`);
    }
  }
  if (!o.mp4) throw new Error("--mp4 is required");
  if (!["lk", "row", "both"].includes(o.method)) throw new Error(`--method: ${o.method}`);
  if (o.window % 2 === 0) o.window += 1;
  return o;
}

/* ----------------------------------------------------------------- ffmpeg */

function ffprobe(args) {
  return new Promise((resolve, reject) => {
    const p = spawn("ffprobe", args);
    let s = "";
    p.stdout.on("data", (d) => { s += d; });
    p.on("close", (c) => (c === 0 ? resolve(s.trim()) : reject(new Error("ffprobe failed"))));
  });
}

async function sizeOf(mp4) {
  const s = await ffprobe(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", mp4]);
  const [w, h] = s.split("x").map(Number);
  return { w, h };
}

async function countOf(mp4) {
  const s = await ffprobe(["-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", mp4]);
  return Number(s.split("\n")[0]);
}

/** Frames [from,to], 1-based inclusive, as grayscale Float32 in 0..1. */
async function* frames(mp4, w, h, from, to) {
  const size = w * h;
  const sel = `select='between(n\\,${from - 1}\\,${to - 1})',format=gray`;
  const p = spawn("ffmpeg", ["-v", "error", "-i", mp4, "-vf", sel, "-vsync", "0", "-f", "rawvideo", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  p.stderr.on("data", (d) => { err += d; });
  const pending = [];
  let avail = 0;
  for await (const chunk of p.stdout) {
    pending.push(chunk);
    avail += chunk.length;
    while (avail >= size) {
      const out = Buffer.allocUnsafe(size);
      let off = 0;
      while (off < size) {
        const head = pending[0];
        const take = Math.min(head.length, size - off);
        off += head.copy(out, off, 0, take);
        if (take === head.length) pending.shift();
        else pending[0] = head.subarray(take);
      }
      avail -= size;
      const g = new Float32Array(size);
      for (let i = 0; i < size; i += 1) g[i] = out[i] / 255;
      yield g;
    }
  }
  const code = await new Promise((r) => p.on("close", r));
  if (code !== 0) throw new Error(`ffmpeg exited ${code}: ${err.trim()}`);
}

/* --------------------------------------------------------------- pyramids */

function half(g, W, H) {
  const w = W >> 1;
  const h = H >> 1;
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const r0 = 2 * y * W;
    const r1 = r0 + W;
    const d = y * w;
    for (let x = 0; x < w; x += 1) {
      const c = 2 * x;
      o[d + x] = (g[r0 + c] + g[r0 + c + 1] + g[r1 + c] + g[r1 + c + 1]) * 0.25;
    }
  }
  return { g: o, W: w, H: h };
}

function pyramid(g, W, H, levels) {
  const out = [{ g, W, H }];
  for (let l = 1; l < levels; l += 1) out.push(half(out[l - 1].g, out[l - 1].W, out[l - 1].H));
  return out;
}

const samp = (L, x, y) => {
  const { g, W, H } = L;
  if (x < 0) x = 0; else if (x > W - 1) x = W - 1;
  if (y < 0) y = 0; else if (y > H - 1) y = H - 1;
  const x0 = x | 0;
  const y0 = y | 0;
  const x1 = x0 < W - 1 ? x0 + 1 : x0;
  const y1 = y0 < H - 1 ? y0 + 1 : y0;
  const fx = x - x0;
  const fy = y - y0;
  const a = g[y0 * W + x0];
  const b = g[y0 * W + x1];
  const c = g[y1 * W + x0];
  const d = g[y1 * W + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
};

/* ---------------------------------------------------------------- corners */

/**
 * Shi–Tomasi corners inside `rect`: structure tensor in a 5×5 box on central
 * differences, response = smaller eigenvalue, 7 px non-max suppression, then a
 * greedy pick that keeps the strongest corners at least 6 px apart so they
 * spread over the region instead of piling on one bright edge. The threshold is
 * relative to the strongest response the region actually has, which is what
 * makes it honest on a dark flat deck: if nothing there has structure, nothing
 * survives.
 */
function corners(L, rect, minRel, maxN) {
  const [rx, ry, rw, rh] = rect;
  const { g, W, H } = L;
  const w = rw;
  const h = rh;
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  const gxy = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const Y = ry + y;
    const ya = Math.max(0, Y - 1) * W;
    const yb = Math.min(H - 1, Y + 1) * W;
    for (let x = 0; x < w; x += 1) {
      const X = rx + x;
      const xa = Math.max(0, X - 1);
      const xb = Math.min(W - 1, X + 1);
      const ex = 0.5 * (g[Y * W + xb] - g[Y * W + xa]);
      const ey = 0.5 * (g[yb + X] - g[ya + X]);
      gx[y * w + x] = ex;
      gy[y * w + x] = ey;
      gxy[y * w + x] = ex * ey;
    }
  }
  const box = (src) => {
    const row = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let s = 0;
        for (let k = -2; k <= 2; k += 1) {
          const xx = x + k;
          if (xx >= 0 && xx < w) s += src[y * w + xx];
        }
        row[y * w + x] = s;
      }
    }
    const o2 = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let s = 0;
        for (let k = -2; k <= 2; k += 1) {
          const yy = y + k;
          if (yy >= 0 && yy < h) s += row[yy * w + x];
        }
        o2[y * w + x] = s;
      }
    }
    return o2;
  };
  const sxx = box(Float32Array.from(gx, (v) => v * v));
  const syy = box(Float32Array.from(gy, (v) => v * v));
  const sxy = box(gxy);
  const eig = new Float32Array(w * h);
  let best = 0;
  for (let i = 0; i < w * h; i += 1) {
    const a = sxx[i];
    const c = syy[i];
    const b = sxy[i];
    const e = 0.5 * (a + c) - Math.sqrt(0.25 * (a - c) * (a - c) + b * b);
    eig[i] = e;
    if (e > best) best = e;
  }
  if (best <= 0) return [];
  const thr = best * minRel;
  const cand = [];
  for (let y = 3; y < h - 3; y += 1) {
    for (let x = 3; x < w - 3; x += 1) {
      const e = eig[y * w + x];
      if (e <= thr) continue;
      let peak = true;
      for (let dy = -3; dy <= 3 && peak; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          if (eig[(y + dy) * w + (x + dx)] > e) { peak = false; break; }
        }
      }
      if (peak) cand.push([e, rx + x, ry + y]);
    }
  }
  cand.sort((p, q) => q[0] - p[0]);
  const kept = [];
  for (const [, x, y] of cand) {
    if (kept.length >= maxN) break;
    let ok = true;
    for (const k of kept) {
      if ((k[0] - x) * (k[0] - x) + (k[1] - y) * (k[1] - y) < 36) { ok = false; break; }
    }
    if (ok) kept.push([x, y]);
  }
  return kept;
}

/* --------------------------------------------------------------------- LK */

function track(pa, pb, x, y, o) {
  const r = (o.window - 1) >> 1;
  let d0 = 0;
  let d1 = 0;
  for (let l = o.levels - 1; l >= 0; l -= 1) {
    const A = pa[l];
    const B = pb[l];
    const s = 1 << l;
    const px = x / s;
    const py = y / s;
    for (let it = 0; it < o.iters; it += 1) {
      let axx = 0;
      let axy = 0;
      let ayy = 0;
      let ex = 0;
      let ey = 0;
      for (let wy = -r; wy <= r; wy += 1) {
        for (let wx = -r; wx <= r; wx += 1) {
          const sx = px + wx;
          const sy = py + wy;
          const ix = 0.5 * (samp(A, sx + 1, sy) - samp(A, sx - 1, sy));
          const iy = 0.5 * (samp(A, sx, sy + 1) - samp(A, sx, sy - 1));
          const dt = samp(B, sx + d0, sy + d1) - samp(A, sx, sy);
          axx += ix * ix;
          axy += ix * iy;
          ayy += iy * iy;
          ex += ix * dt;
          ey += iy * dt;
        }
      }
      const det = axx * ayy - axy * axy;
      if (Math.abs(det) < 1e-12) return null;
      const ux = (-ayy * ex + axy * ey) / det;
      const uy = (axy * ex - axx * ey) / det;
      d0 += ux;
      d1 += uy;
      if (ux * ux + uy * uy < 1e-4) break;
    }
    if (l > 0) { d0 *= 2; d1 *= 2; }
  }
  // Photometric check: the warp has to explain most of the window's variance.
  // Without this a track on flat grain slides to the edge of the search and
  // reports motion the picture does not contain.
  const A = pa[0];
  let mean = 0;
  let count = 0;
  for (let wy = -r; wy <= r; wy += 1) {
    for (let wx = -r; wx <= r; wx += 1) {
      mean += samp(A, x + wx, y + wy);
      count += 1;
    }
  }
  mean /= count;
  let varr = 0;
  let err = 0;
  for (let wy = -r; wy <= r; wy += 1) {
    for (let wx = -r; wx <= r; wx += 1) {
      const a = samp(A, x + wx, y + wy);
      varr += (a - mean) ** 2;
      err += (samp(pb[0], x + wx + d0, y + wy + d1) - a) ** 2;
    }
  }
  if (varr < 1e-6) return null;
  if (err / varr > 0.5) return null;
  return [d0, d1];
}

/* ------------------------------------------------------------- row profile */

function profile(rect, g, W) {
  const [rx, ry, rw, rh] = rect;
  const p = new Float64Array(rh);
  for (let y = 0; y < rh; y += 1) {
    let s = 0;
    for (let x = 0; x < rw; x += 1) s += g[(ry + y) * W + rx + x];
    p[y] = s / rw;
  }
  return p;
}

/**
 * Vertical shift of b relative to a: SSD over integer shifts, parabola through
 * the minimum. Positive shift = the pattern moved down the frame. `margin` is
 * the second-best SSD over best, minima at least 4 px apart: 1 means a periodic
 * profile, so the shift is right only to within one period.
 */
function shift1d(a, b, maxShift) {
  const n = a.length;
  let mean = 0;
  for (let i = 0; i < n; i += 1) mean += a[i];
  mean /= n;
  let varr = 0;
  for (let i = 0; i < n; i += 1) varr += (a[i] - mean) ** 2;
  varr /= n;
  if (varr < 1e-9) return null;
  const cost = new Float64Array(2 * maxShift + 1);
  for (let s = -maxShift; s <= maxShift; s += 1) {
    let c = 0;
    let k = 0;
    for (let y = 0; y < n; y += 1) {
      const yy = y + s;
      if (yy < 0 || yy >= n) continue;
      c += (a[y] - b[yy]) ** 2;
      k += 1;
    }
    cost[s + maxShift] = k > n * 0.5 ? c / k : Infinity;
  }
  let bi = 0;
  for (let i = 1; i < cost.length; i += 1) if (cost[i] < cost[bi]) bi = i;
  let sub = 0;
  if (bi > 0 && bi < cost.length - 1) {
    const c0 = cost[bi - 1];
    const c1 = cost[bi];
    const c2 = cost[bi + 1];
    const den = c0 - 2 * c1 + c2;
    if (Number.isFinite(den) && Math.abs(den) > 1e-12) sub = 0.5 * (c0 - c2) / den;
  }
  let second = Infinity;
  let alt = NaN;
  for (let i = 0; i < cost.length; i += 1) {
    if (Math.abs(i - bi) <= 4) continue;
    if (cost[i] < second) { second = cost[i]; alt = i - maxShift; }
  }
  return {
    shift: bi - maxShift + sub,
    residual: cost[bi] / varr,
    strength: varr,
    alt,
    margin: Number.isFinite(second) ? second / Math.max(cost[bi], 1e-12) : Infinity
  };
}

/* ------------------------------------------------------------- prediction */

/** Pinhole projection for one pose. Rotation is an XYZ euler, three.js order. */
function projector(pos, rot, fovDeg, W, H) {
  const [x, y, z] = rot;
  const a = Math.cos(x);
  const b = Math.sin(x);
  const c = Math.cos(y);
  const d = Math.sin(y);
  const e = Math.cos(z);
  const f = Math.sin(z);
  const ae = a * e;
  const af = a * f;
  const be = b * e;
  const bf = b * f;
  // Matrix4.makeRotationFromEuler, order XYZ, flattened column-major.
  const m = [c * e, af + be * d, bf - ae * d, -c * f, ae - bf * d, be + af * d, d, -b * c, a * c];
  const foc = H / 2 / Math.tan((fovDeg * Math.PI) / 360);
  return (p) => {
    const vx = p[0] - pos[0];
    const vy = p[1] - pos[1];
    const vz = p[2] - pos[2];
    const cx = m[0] * vx + m[1] * vy + m[2] * vz;
    const cy = m[3] * vx + m[4] * vy + m[5] * vz;
    const cz = m[6] * vx + m[7] * vy + m[8] * vz;
    if (cz > -1e-6) return null;
    return [W / 2 + (foc * cx) / -cz, H / 2 - (foc * cy) / -cz];
  };
}

/** Flow the plane's geometry predicts inside each region, per phase. */
function predict(rows, o, W, H, phaseOf) {
  const [py, x0, z0, x1, z1] = o.plane;
  const nx = 48;
  const nz = 72;
  const out = new Map();
  for (let i = 1; i < rows.length; i += 1) {
    const A = rows[i - 1];
    const B = rows[i];
    if (!A || !B || !A.pos || !B.pos) continue;
    const pa = projector(A.pos, A.rot, A.fov, W, H);
    const pb = projector(B.pos, B.rot, B.fov, W, H);
    const ph = phaseOf(B.i);
    for (let gz = 0; gz <= nz; gz += 1) {
      for (let gx = 0; gx <= nx; gx += 1) {
        const p = [x0 + ((x1 - x0) * gx) / nx, py, z0 + ((z1 - z0) * gz) / nz];
        const a = pa(p);
        const b = pb(p);
        if (!a || !b) continue;
        if (a[0] < 0 || a[0] >= W || a[1] < 0 || a[1] >= H) continue;
        const mag = Math.hypot(b[0] - a[0], b[1] - a[1]) * o.fps;
        for (const r of o.regions) {
          const [rx, ry, rw, rh] = r.rect;
          if (a[0] < rx || a[0] >= rx + rw || a[1] < ry || a[1] >= ry + rh) continue;
          const key = `${ph}|${r.name}`;
          const bucket = out.get(key) || [];
          bucket.push(mag);
          out.set(key, bucket);
        }
      }
    }
  }
  const res = new Map();
  for (const [k, v] of out) {
    v.sort((p, q) => p - q);
    res.set(k, { n: v.length, med: qtl(v, 0.5), p90: qtl(v, 0.9) });
  }
  return res;
}

/* -------------------------------------------------------------- statistics */

const qtl = (sorted, f) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(f * (sorted.length - 1)))] : NaN);

function circularMedian(deg) {
  if (!deg.length) return NaN;
  let sx = 0;
  let sy = 0;
  for (const d of deg) {
    sx += Math.cos((d * Math.PI) / 180);
    sy += Math.sin((d * Math.PI) / 180);
  }
  const c = (Math.atan2(sy, sx) * 180) / Math.PI;
  const rel = deg
    .map((d) => {
      let r = d - c;
      while (r > 180) r -= 360;
      while (r < -180) r += 360;
      return r;
    })
    .sort((a, b) => a - b);
  return c + rel[Math.floor(rel.length / 2)];
}

const fmt = (n, d = 0) => (Number.isFinite(n) ? n.toFixed(d) : "—");
const pad = (s, n) => String(s).padStart(n);

/* --------------------------------------------------------------------- main */

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const { w: W, h: H } = await sizeOf(o.mp4);
  const total = await countOf(o.mp4);
  const to = Math.min(o.to ?? total, total);
  if (!o.crop) o.crop = [0, 0, W, H];
  if (!o.regions.length) o.regions.push({ name: "all", kind: "row", rect: [0, 0, W, H], profile: 0, maxFeatures: 160 });
  for (const r of o.regions) {
    if (r.rect[2] <= 0 || r.rect[3] <= 0) r.rect = o.crop.slice();
    const x = Math.max(0, Math.min(W - 1, r.rect[0]));
    const y = Math.max(0, Math.min(H - 1, r.rect[1]));
    r.rect = [x, y, Math.max(4, Math.min(W - x, r.rect[2])), Math.max(4, Math.min(H - y, r.rect[3]))];
  }
  const phases = o.phases.length ? o.phases : [{ name: "all", from: o.from, to }];
  const phaseOf = (frame) => {
    for (const p of phases) if (frame >= p.from && frame <= p.to) return p.name;
    return "other";
  };

  const acc = new Map();
  const bands = new Map();
  const records = [];
  const pairs = to - o.from;
  const bucket = (key) => {
    let b = acc.get(key);
    if (!b) {
      b = { flows: [], exits: 0, exit1: 0, pairs: 0, pts: 0, amb: [], alt: [] };
      acc.set(key, b);
    }
    return b;
  };
  let done = 0;
  let prev = null;
  const t0 = Date.now();

  for await (const g of frames(o.mp4, W, H, o.from, to)) {
    const i = o.from + done;
    if (prev) {
      const pa = pyramid(prev, W, H, o.levels);
      const pb = pyramid(g, W, H, o.levels);
      const ph = phaseOf(i);
      const rec = { i, phase: ph, regions: {} };
      for (const r of o.regions) {
        if (r.kind === "lk" && o.method !== "row") {
          const pts = corners(pa[0], r.rect, o.minEigen, r.maxFeatures);
          const flows = [];
          let exits = 0;
          let exit1 = 0;
          for (const [x, y] of pts) {
            const d = track(pa, pb, x, y, o);
            if (!d) continue;
            if (Math.abs(d[0]) > r.rect[2] || Math.abs(d[1]) > r.rect[3]) continue;
            flows.push(d);
            const nx = x + d[0];
            const ny = y + d[1];
            if (nx < 0 || nx >= W || ny < 0 || ny >= H) exits += 1;
            const px = x + d[0] * o.fps;
            const py = y + d[1] * o.fps;
            if (px < 0 || px >= W || py < 0 || py >= H) exit1 += 1;
          }
          rec.regions[r.name] = {
            n: flows.length,
            corners: pts.length,
            med: qtl(flows.map((d) => Math.hypot(d[0], d[1]) * o.fps).sort((a, b) => a - b), 0.5),
            exits
          };
          const b = bucket(`${ph}|${r.name}`);
          b.flows.push(...flows.map((d) => [d[0] * o.fps, d[1] * o.fps]));
          b.exits += exits;
          b.exit1 += exit1;
          b.pairs += 1;
          b.pts += pts.length;
        }
        if (r.kind === "row" || o.method === "row") {
          const sh = shift1d(profile(r.rect, prev, W), profile(r.rect, g, W), o.maxShift);
          if (!sh) continue;
          const px = sh.shift * o.fps;
          rec.regions[`${r.name}.row`] = { shift: sh.shift, px, residual: sh.residual, margin: sh.margin, alt: sh.alt };
          const b = bucket(`${ph}|${r.name}.row`);
          b.flows.push([0, px]);
          b.pairs += 1;
          b.amb.push(sh.margin);
          b.alt.push(sh.alt);
        }
        if (r.profile > 0) {
          const key = `${ph}|${r.name}.row`;
          if (!bands.has(key)) bands.set(key, { step: r.profile, rows: [] });
          const list = bands.get(key).rows;
          for (let by = r.rect[1]; by + r.profile <= r.rect[1] + r.rect[3]; by += r.profile) {
            const sub = [r.rect[0], by, r.rect[2], r.profile];
            const sh = shift1d(profile(sub, prev, W), profile(sub, g, W), o.maxShift);
            if (!sh || sh.margin < 1.5) continue;
            const slot = list.find((s2) => s2.y === by);
            const v = sh.shift * o.fps;
            if (slot) {
              slot.px.push(v);
              slot.resid.push(sh.residual);
            } else {
              list.push({ y: by, px: [v], resid: [sh.residual] });
            }
          }
        }
      }
      if (o.debug) {
        let h = 0;
        for (let k = 0; k < g.length; k += 4001) h = (h * 31 + Math.round(g[k] * 255)) % 1e9;
        const first = Object.values(rec.regions)[0];
        process.stderr.write(`pair ${i} sum ${h} n ${first ? first.n : "-"} med ${first ? fmt(first.med ?? first.px, 2) : "-"}
`);
      }
      records.push(rec);
    }
    prev = g;
    done += 1;
    if (process.stderr.isTTY && Date.now() - t0 > 3000) process.stderr.write(`\r${done}/${pairs + 1}`);
  }
  if (process.stderr.isTTY) process.stderr.write("\n");

  let pred = null;
  if (o.telemetry && o.plane) {
    const rows = readFileSync(o.telemetry, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const by = new Map(rows.map((r) => [r.i, r]));
    const seq = [];
    for (let i = o.from; i <= to; i += 1) if (by.has(i)) seq.push(by.get(i));
    pred = predict(seq, o, W, H, phaseOf);
  }

  /* --------------------------------------------------------------- output */

  const dur = pairs / o.fps;
  const out = [];
  out.push(`flow-probe  ${o.mp4}`);
  out.push(`frames ${o.from}..${to} (${pairs} pairs, ${dur.toFixed(2)} s at ${o.fps} fps)  ${W}x${H}`);
  out.push(`method ${o.method}  window ${o.window}  levels ${o.levels}  ${o.regions.map((r) => `${r.name}[${r.rect.join(",")}]${r.kind === "row" ? " row" : ""}`).join("  ")}`);
  out.push("");
  const head = `phase            region        n       u       v     med    p90   dir°  exits/s    1s/s  margin  alt`;
  out.push(head);
  out.push("-".repeat(head.length));
  for (const p of phases) {
    for (const r of o.regions) {
      const names = [];
      if (r.kind === "lk" && o.method !== "row") names.push(r.name);
      if (r.kind === "row" || o.method === "row") names.push(`${r.name}.row`);
      for (const nm of names) {
        const b = acc.get(`${p.name}|${nm}`);
        if (!b || !b.flows.length) continue;
        const mags = b.flows.map((f) => Math.hypot(f[0], f[1])).sort((a2, b2) => a2 - b2);
        const us = b.flows.map((f) => f[0]).sort((a2, b2) => a2 - b2);
        const vs = b.flows.map((f) => f[1]).sort((a2, b2) => a2 - b2);
        const dir = circularMedian(b.flows.map((f) => (Math.atan2(f[1], f[0]) * 180) / Math.PI));
        const secs = b.pairs / o.fps;
        out.push(
          `${p.name.padEnd(16)} ${nm.padEnd(13)} ${pad(mags.length, 4)} ${pad(fmt(qtl(us, 0.5)), 7)} ${pad(fmt(qtl(vs, 0.5)), 7)} ${pad(fmt(qtl(mags, 0.5)), 7)} ${pad(fmt(qtl(mags, 0.9)), 6)} ${pad(fmt(dir), 6)} ${pad(fmt(b.exits / Math.max(secs, 1e-9)), 8)} ${pad(fmt(b.exit1 / Math.max(secs, 1e-9)), 8)} ${pad(b.amb.length ? fmt(b.amb.slice().sort((a2, b2) => a2 - b2)[b.amb.length >> 1], 2) : "—", 6)} ${pad(b.alt.length ? fmt(b.alt.slice().sort((a2, b2) => a2 - b2)[b.alt.length >> 1], 1) : "—", 5)}`
        );
      }
    }
    out.push("");
  }
  if (pred) {
    out.push(`predicted from geometry: plane y=${o.plane[0]} x ${o.plane[1]}..${o.plane[3]} z ${o.plane[2]}..${o.plane[4]}`);
    for (const p of phases) {
      for (const r of o.regions) {
        const v = pred.get(`${p.name}|${r.name}`);
        out.push(`  ${p.name.padEnd(16)} ${r.name.padEnd(13)} ${v ? `n=${pad(v.n, 5)}  med ${pad(fmt(v.med), 7)}  p90 ${pad(fmt(v.p90), 6)}` : "no samples"}`);
      }
    }
    out.push("");
  }
  for (const [key, band] of bands) {
    out.push(`row profile — ${key}: px/s by image-row band, positive = down. hit = share of pairs with a shift over 0.5 px, and med+ is the median over those; bands whose best shift did not beat the runner-up by 1.5x are dropped as ambiguous.`);
    out.push(`  rows         n    hit   med+    p90   resid`);
    for (const b of band.rows) {
      const v = b.px.slice().sort((a2, b2) => a2 - b2);
      const res = b.resid.slice().sort((a2, b2) => a2 - b2);
      const hits = v.filter((x) => Math.abs(x) > 30);
      out.push(`  ${pad(b.y, 4)}-${pad(b.y + band.step - 1, 4)} ${pad(v.length, 4)} ${pad(fmt((100 * hits.length) / Math.max(v.length, 1), 0) + "%", 5)} ${pad(fmt(qtl(hits, 0.5)), 6)} ${pad(fmt(qtl(v, 0.9)), 6)} ${pad(fmt(qtl(res, 0.5), 2), 6)}`);
    }
    out.push("");
  }
  process.stdout.write(`${out.join("\n")}\n`);
  if (o.json) {
    writeFileSync(o.json, JSON.stringify({ from: o.from, to, fps: o.fps, regions: o.regions, records }, null, 0));
    process.stdout.write(`records → ${o.json}\n`);
  }
}

main().catch((e) => {
  process.stderr.write(`flow-probe: ${e.message}\n`);
  process.exit(1);
});
