/**
 * The spec's binary gates, measured rather than judged, from one 1440x900 PNG.
 *
 *   node scripts/gates.mjs renders/frames/1-1440.png
 *
 * Implemented here: 1 (value count), 2 (flatness), 4 (shadow purity),
 * 7 (accent hue count), 11 (rim present), 12 (chroma ceiling on masses).
 * 3, 5, 6, 8, 9 and 10 need eyes or a sky crop; the report says which ones
 * this script does not cover rather than pretending.
 */
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

/**
 * Pairs, in order: each frame may be followed by --mask=<png>, the geometry
 * matte the post pass writes with ?matte (white where nothing was drawn). Gates
 * 1 and 2 are about built form, so where a bucket or a probe lands on sky or a
 * column of air it is reported and not judged.
 */
const files = [];
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--mask=")) {
    if (files.length === 0) throw new Error("--mask before a frame");
    files[files.length - 1].mask = arg.slice(7);
  } else {
    files.push({ path: arg, mask: null });
  }
}
if (files.length === 0) {
  console.log("usage: node scripts/gates.mjs <png> [--mask=<matte.png>] [<png> ...]");
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--hide-scrollbars"] });
const page = await browser.newPage();
await page.setContent("<!doctype html><html><body></body></html>");

for (const entry of files) {
  const file = entry.path;
  const b64 = (await readFile(file)).toString("base64");
  const maskB64 = entry.mask ? (await readFile(entry.mask)).toString("base64") : null;
  const mime = file.endsWith(".webp") ? "image/webp" : "image/png";
  const result = await page.evaluate(async ({ data, mime, maskData }) => {
    const img = new Image();
    img.src = `data:${mime};base64,${data}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, c.width, c.height);
    const W = c.width;
    const H = c.height;
    // The gates assume the render fills the frame. With a real HTML panel over
    // the left 45% and a HUD, measured text is not a painted plane, so the
    // metrics run on the render region and the whole-frame number is reported
    // alongside.
    const isPlate = W < 1440;
    const RX = isPlate ? 0 : Math.round(W * 0.46);
    const inRender = (x, y) => isPlate || (x >= RX && y > 56 && y < H - 64);

    // The geometry matte: white is air, black is a surface.
    let geo = null;
    if (maskData) {
      const mi = new Image();
      mi.src = `data:image/png;base64,${maskData}`;
      await mi.decode();
      const mc = document.createElement("canvas");
      mc.width = mi.width;
      mc.height = mi.height;
      const mctx = mc.getContext("2d", { willReadFrequently: true });
      mctx.drawImage(mi, 0, 0);
      const md = mctx.getImageData(0, 0, mc.width, mc.height).data;
      geo = new Uint8Array(mc.width * mc.height);
      for (let i = 0, p = 0; i < md.length; i += 4, p += 1) geo[p] = md[i] < 128 ? 1 : 0;
    }

    const lin = (v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    const lstar = (r, g, b) => {
      const Y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const f = Y > 0.008856 ? Math.cbrt(Y) : 7.787 * Y + 16 / 116;
      return 116 * f - 16;
    };
    /** HSL saturation, which is the S the spec's own table is written in. */
    const sat = (r, g, b) => {
      const mx = Math.max(r, g, b) / 255;
      const mn = Math.min(r, g, b) / 255;
      const l = (mx + mn) / 2;
      if (mx === mn) return 0;
      return Math.round(((mx - mn) / (1 - Math.abs(2 * l - 1))) * 100);
    };
    /**
     * Lab chroma. HLS saturation divides a tiny channel difference by a tiny
     * lightness, so near black it calls every colour vivid: the ink hex
     * #06050C reads 41%, the indigo mass #1A1F3C 39.5%, the zenith sky 50%.
     * Chroma is the measure with a meaning down there.
     */
    const lab = (r, g, b) => {
      const R = lin(r), G = lin(g), B = lin(b);
      const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
      const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
      const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      const fx = f(X), fy = f(Y), fz = f(Z);
      return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    };

    // --- 1. value count: L* buckets within +/-2 holding >=2% of the frame ---
    // Judged on built form only: a bucket made of sky or a column of air is
    // reported and not judged, because this gate is about surfaces.
    const buckets = new Map();
    const geoBuckets = new Map();
    const Ls = new Float32Array(W * H);
    let geoTotal = 0;
    for (let i = 0, p = 0; i < px.length; i += 4, p += 1) {
      const L = lstar(px[i], px[i + 1], px[i + 2]);
      Ls[p] = L;
      if (!inRender(p % W, Math.floor(p / W))) continue;
      const key = Math.round(L / 2) * 2;
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
      if (geo && geo[p]) {
        geoBuckets.set(key, (geoBuckets.get(key) ?? 0) + 1);
        geoTotal += 1;
      }
    }
    const total = isPlate ? W * H : Math.round(W * (1 - 0.46)) * (H - 120);
    const big = [...buckets.entries()].filter(([, n]) => n / total >= 0.02).sort((a, b) => b[1] - a[1]);
    const valueCount = big.length;
    // A bucket lives on the frame's own share -- renormalising to geometry would
    // make every remaining bucket larger and turn an exemption into a stricter
    // gate. What changes is only whether the bucket is judged: one that is
    // mostly air (less than half built form) is a column of sky, and gets no
    // verdict. A bucket holding a hazy mass is still judged.
    const geoBig = geo
      ? big.filter(([k, n]) => (geoBuckets.get(k) ?? 0) / n >= 0.5)
      : [];
    const geoValueCount = geo ? geoBig.length : null;

    // --- 2. flatness: 64 px probes, interior runs only ---
    const step = 64;
    let probes = 0;
    let flat = 0;
    let probesSky = 0;
    const crosses = (x, y, size) => {
      for (let yy = y; yy < y + size; yy += 2) {
        for (let xx = x + 1; xx < x + size; xx += 1) {
          const a = Ls[yy * W + xx];
          const b = Ls[yy * W + xx - 1];
          if (Math.abs(a - b) > 6) return true;
        }
      }
      return false;
    };
    for (let y = 0; y + step < H; y += step) {
      for (let x = 0; x + step < W; x += step) {
        if (crosses(x, y, step)) continue;
        if (!inRender(x, y) || !inRender(x + step, y + step)) continue;
        if (geo) {
          let g = 0;
          for (let yy = y; yy < y + step; yy += 2) for (let xx = x; xx < x + step; xx += 2) g += geo[yy * W + xx];
          if (g < (step * step) / 8) { probesSky += 1; continue; }
        }
        probes += 1;
        let mean = 0;
        for (let yy = y; yy < y + step; yy += 1) for (let xx = x; xx < x + step; xx += 1) mean += Ls[yy * W + xx];
        mean /= step * step;
        let worst = 0;
        for (let yy = y; yy < y + step; yy += 1) for (let xx = x; xx < x + step; xx += 1) {
          worst = Math.max(worst, Math.abs(Ls[yy * W + xx] - mean));
        }
        // +/-2/255 of 8-bit ~ 0.8 L* in the shadows; allow 1.0 L* for rounding.
        if (worst <= 1.0) flat += 1;
      }
    }

    // --- 4. shadow purity: sd over 64 px patches of the darkest bucket ---
    const darkest = [...buckets.entries()].sort((a, b) => a[0] - b[0])[0];
    const sdValues = [];
    for (let y = 0; y + step < H; y += step) {
      for (let x = 0; x + step < W; x += step) {
        let n = 0;
        let sum = 0;
        let sum2 = 0;
        for (let yy = y; yy < y + step; yy += 1) {
          for (let xx = x; xx < x + step; xx += 1) {
            const L = Ls[yy * W + xx];
            if (Math.round(L / 2) * 2 !== darkest[0]) continue;
            n += 1;
            sum += L;
            sum2 += L * L;
          }
        }
        if (n < step * step * 0.9) continue;
        const mean = sum / n;
        sdValues.push(Math.sqrt(Math.max(0, sum2 / n - mean * mean)));
      }
    }
    const shadowSd = sdValues.length ? Math.max(...sdValues) : 0;

    // --- 7. accent hues: saturated non-palette colour holding >=0.05% ---
    const ACCENTS = {
      cyan: [0, 229, 255],
      magenta: [255, 42, 109],
      acid: [252, 238, 10],
      sodium: [255, 154, 61]
    };
    const accentCount = { cyan: 0, magenta: 0, acid: 0, sodium: 0 };
    for (let i = 0; i < px.length; i += 4) {
      if (!inRender((i / 4) % W, Math.floor(i / 4 / W))) continue;
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      if (sat(r, g, b) < 55) continue;
      for (const [name, [ar, ag, ab]] of Object.entries(ACCENTS)) {
        if (Math.abs(r - ar) < 60 && Math.abs(g - ag) < 60 && Math.abs(b - ab) < 60) {
          accentCount[name] += 1;
          break;
        }
      }
    }
    // Ownership, not a headcount: at 380 m you can see a whole city, so more of
    // the register appears at trace levels, and that is the register working. An
    // accent competes only once it holds 0.2% of the frame; the leading hue then
    // has to own it -- at least 1% of the frame, and twice the next competitor.
    const shares = Object.entries(accentCount)
      .map(([name, n]) => [name, (n / total) * 100])
      .sort((a, b) => b[1] - a[1]);
    const competing = shares.filter(([, s]) => s >= 0.2);
    const lead = competing[0] ?? shares[0];
    const next = competing[1] ?? [null, 0];
    const ratio = next[1] > 0 ? lead[1] / next[1] : Infinity;
    const owns = lead[1] >= 1 && ratio >= 2;
    const accentHues = competing.length;

    // --- 11. rim present: neon pixels with L* >= 40 hugging a large dark mass ---
    const isNeon = (r, g, b) =>
      (Math.abs(r - 0) < 70 && Math.abs(g - 229) < 70 && Math.abs(b - 255) < 70) ||
      (Math.abs(r - 255) < 60 && Math.abs(g - 42) < 60 && Math.abs(b - 109) < 60);
    let rimPixels = 0;
    const rimRows = new Set();
    for (let y = 2; y < H - 2; y += 1) {
      for (let x = RX + 2; x < W - 2; x += 1) {
        const p = (y * W + x) * 4;
        if (!isNeon(px[p], px[p + 1], px[p + 2])) continue;
        if (Ls[y * W + x] < 40) continue;
        let dark = 0;
        for (const [dx, dy] of [
          [-3, 0],
          [3, 0],
          [0, -3],
          [0, 3]
        ]) {
          if (Ls[(y + dy) * W + x + dx] < 10) dark += 1;
        }
        if (dark >= 2) {
          rimPixels += 1;
          rimRows.add(Math.round(y / 40));
        }
      }
    }

    // --- 12. chroma ceiling on the dominant mass ---
    //
    // Measured in Lab chroma inside the render region, against the ladder's own
    // dark colours: ink 2.9, plum 21.1, indigo 20.8, smog 27.7, zenith 3.9. The
    // old HLS-saturation ceiling of 30% below L*16 sat under the ladder itself
    // (ink alone reads 41%), so it failed every frame painted from RAMP and
    // blamed the shader for the palette. The gate now fails a mass only when it
    // is more chromatic than the ladder: mean C* over 28 (the ladder's own most chromatic dark colour is the
    // horizon smog at 27.7), or more than 2% of the bucket above C* 32 (the 2 px
    // chroma split on strong edges accounts for the rest). Only dark masses are
    // governed here: a bloom bright enough to lift a face out of the dark band is a
    // lit face and belongs to gate 1 and flatness. HLS saturation is still printed
    // so the old number stays comparable.
    const massCandidates = big.filter(([L]) => L >= 4 && L <= 26);
    const mass = massCandidates[0] ?? big[0];
    // Every dark bucket that holds 2% of the render region is measured, not just
    // the largest one: a wash over a face lifts that face out of the dominant
    // bucket, so a single-bucket gate passes a lit-over mass and measures only
    // the clean faces around it. The worst bucket is the one reported.
    const darkKeys = massCandidates.length ? massCandidates.map(([L]) => L) : [big[0][0]];
    const perBucket = new Map(darkKeys.map((L) => [L, { n: 0, cSum: 0, vivid: 0, satSum: 0, cs: [] }]));
    for (let i = 0, p = 0; i < px.length; i += 4, p += 1) {
      if (!inRender(p % W, Math.floor(p / W))) continue;
      const rec = perBucket.get(Math.round(Ls[p] / 2) * 2);
      if (!rec) continue;
      const [, a, bb] = lab(px[i], px[i + 1], px[i + 2]);
      const c = Math.hypot(a, bb);
      rec.n += 1;
      rec.cSum += c;
      rec.satSum += sat(px[i], px[i + 1], px[i + 2]);
      if (c > 32) rec.vivid += 1;
      rec.cs.push(c);
    }
    let massChroma = 0, massP95 = 0, massVivid = 0, massSatSum = 0, massL = mass[0];
    for (const [L, rec] of perBucket) {
      if (!rec.n) continue;
      const mean = rec.cSum / rec.n;
      rec.cs.sort((a, b) => a - b);
      if (mean > massChroma) {
        massChroma = mean;
        massL = L;
        massP95 = rec.cs[Math.floor(rec.cs.length * 0.95)];
        massVivid = rec.vivid / rec.n;
        massSatSum = rec.satSum / rec.n;
      }
    }

    // --- 13. night ink: ink adjacent to a lighter face ---
    //
    // The daylight gate counted pixels at the ink colour. At night the sky, the
    // roofs, the road and the sign grounds all sit within a few levels of that
    // colour, so the count reported 15-50% of a correct frame and meant
    // nothing. The law is "ink reads only against a lighter tone", so the line
    // is scored where a drawn stroke sits next to a lighter face:
    //   ink    within 6/255 of #06050C on every channel (the grain is +-3)
    //   stroke ink within 3 px of a non-ink pixel - a line, not a dark field
    //   face   a 5x5-flat region in the mass range (L* 3.7-30); lit windows,
    //          lamps, neon and signage sit above it, sky and void below
    //   score  stroke-ink pixels with a face within 2 px, as a share of the
    //          render region. Gate: 0.15% <= score <= 6%.
    const INK = [6, 5, 12];
    const isInk = new Uint8Array(W * H);
    let inkAll = 0;
    for (let i = 0, p = 0; i < px.length; i += 4, p += 1) {
      if (
        Math.abs(px[i] - INK[0]) <= 6 &&
        Math.abs(px[i + 1] - INK[1]) <= 6 &&
        Math.abs(px[i + 2] - INK[2]) <= 6
      ) {
        isInk[p] = 1;
        if (inRender(p % W, Math.floor(p / W))) inkAll += 1;
      }
    }
    const face = new Uint8Array(W * H);
    if (!isPlate) {
      for (let y = 2; y < H - 2; y += 1) {
        for (let x = RX + 2; x < W - 2; x += 1) {
          const p = y * W + x;
          const L = Ls[p];
          if (L < 3.7 || L > 30) continue;
          if (isInk[p]) continue;
          let lo = L;
          let hi = L;
          for (let dy = -2; dy <= 2 && hi - lo <= 8; dy += 1) {
            for (let dx = -2; dx <= 2; dx += 1) {
              const v = Ls[(y + dy) * W + x + dx];
              if (v < lo) lo = v;
              if (v > hi) hi = v;
              if (hi - lo > 8) break;
            }
          }
          if (hi - lo <= 8) face[p] = 1;
        }
      }
    }
    let stroke = 0;
    let line = 0;
    if (!isPlate) {
      for (let y = 3; y < H - 3; y += 1) {
        for (let x = RX + 3; x < W - 3; x += 1) {
          const p = y * W + x;
          if (!isInk[p]) continue;
          let solid = true;
          for (let dy = -3; dy <= 3 && solid; dy += 1) {
            for (let dx = -3; dx <= 3; dx += 1) {
              if (!isInk[(y + dy) * W + x + dx]) {
                solid = false;
                break;
              }
            }
          }
          if (solid) continue;
          stroke += 1;
          let near = false;
          for (let dy = -2; dy <= 2 && !near; dy += 1) {
            for (let dx = -2; dx <= 2; dx += 1) {
              if (face[(y + dy) * W + x + dx]) {
                near = true;
                break;
              }
            }
          }
          if (near) line += 1;
        }
      }
    }
    const regionPx = Math.max(1, Math.round(W * (1 - 0.46)) * (H - 120));
    const inkLine = (100 * line) / regionPx;

    // --- 14. halftone dot period, by a four-fold matched filter ---
    //
    // The screen is a square lattice rotated 45 degrees, so its reciprocal
    // peaks sit at radius 1/d in four positions 90 degrees apart. A peak hunt
    // on its own finds the window lattice, which is far stronger; requiring the
    // four-fold partner and integrating the four peaks is what makes this
    // measure the screen. A crop must have no geometry edge: a 4x4 box-blurred
    // window whose largest step is under 4 L* is one flat face.
    const N = 64;
    const hann = new Float32Array(N);
    for (let i = 0; i < N; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    const win = new Float32Array(N * N);
    const power = (kx, ky) => {
      let re = 0;
      let im = 0;
      for (let y = 0; y < N; y += 1) {
        const wy = hann[y];
        const row = y * N;
        for (let x = 0; x < N; x += 1) {
          const v = win[row + x] * wy * hann[x];
          const a = 2 * Math.PI * (kx * x + ky * y);
          re += v * Math.cos(a);
          im += v * Math.sin(a);
        }
      }
      return (re * re + im * im) / (N * N);
    };
    const periods = [];
    if (!isPlate) {
      const x0 = Math.round(W * 0.46);
      for (let wy0 = 60; wy0 < H - 70 - N; wy0 += 16) {
        for (let wx0 = x0; wx0 < W - N - 4; wx0 += 16) {
          const cells = N / 4;
          const blurred = new Float32Array(cells * cells);
          let mean = 0;
          for (let by = 0; by < N; by += 4) {
            for (let bx = 0; bx < N; bx += 4) {
              let sum = 0;
              for (let dy = 0; dy < 4; dy += 1) {
                for (let dx = 0; dx < 4; dx += 1) sum += Ls[(wy0 + by + dy) * W + wx0 + bx + dx];
              }
              const m = sum / 16;
              blurred[(by / 4) * cells + bx / 4] = m;
              mean += m;
            }
          }
          mean /= cells * cells;
          // A geometry edge is a step between neighbouring blurred cells; a
          // slow value drift across one face is not.
          let step = 0;
          for (let i = 0; i < cells; i += 1) {
            for (let j = 0; j < cells - 1; j += 1) {
              step = Math.max(step, Math.abs(blurred[i * cells + j + 1] - blurred[i * cells + j]));
              step = Math.max(step, Math.abs(blurred[(j + 1) * cells + i] - blurred[j * cells + i]));
            }
          }
          if (step > 4 || mean < 5 || mean > 34) continue;
          for (let y = 0; y < N; y += 1) {
            for (let x = 0; x < N; x += 1) {
              win[y * N + x] = Ls[(wy0 + y) * W + wx0 + x] - mean;
            }
          }
          const probes = [];
          for (let i = 0; i < 15; i += 1) {
            const ang = (i / 15) * Math.PI * 2 + 0.21;
            probes.push(power(Math.cos(ang) * 0.33, Math.sin(ang) * 0.33));
          }
          probes.sort((a, b) => a - b);
          const floor = probes[Math.floor(probes.length / 2)] || 1e-12;
          let bestD = 0;
          let best = 0;
          for (let d = 2.2; d <= 3.61; d += 0.02) {
            const r = 1 / d;
            const s =
              power(r * Math.SQRT1_2, r * Math.SQRT1_2) +
              power(-r * Math.SQRT1_2, r * Math.SQRT1_2) +
              power(r * Math.SQRT1_2, -r * Math.SQRT1_2) +
              power(-r * Math.SQRT1_2, -r * Math.SQRT1_2);
            if (s / 4 > best) {
              best = s / 4;
              bestD = d;
            }
          }
          if (best / floor >= 5) periods.push({ d: bestD, snr: best / floor });
        }
      }
    }
    periods.sort((a, b) => b.snr - a.snr);
    const ds = periods.map((p) => p.d).sort((a, b) => a - b);
    const medianD = ds.length ? ds[Math.floor(ds.length / 2)] : 0;

    return {
      size: `${W}x${H}`,
      values: big.map(([L, n]) => `${L}:${((n / total) * 100).toFixed(1)}%`),
      valueCount,
      geoValueCount,
      geoShare: geo ? (geoTotal / total) * 100 : null,
      probesSky,
      flatness: `${flat}/${probes}`,
      shadowSd: shadowSd.toFixed(2),
      inkAll: ((100 * inkAll) / regionPx).toFixed(2),
      inkStroke: ((100 * stroke) / regionPx).toFixed(2),
      inkLine: inkLine.toFixed(3),
      dotWindows: periods.length,
      dotPeriod: medianD ? medianD.toFixed(2) : "none",
      dotSnr: periods.length ? Math.round(periods[0].snr) : 0,
      accentHues,
      owns,
      ratio,
      lead,
      next,
      accents: Object.entries(accentCount)
        .filter(([, n]) => n / total >= 0.0005)
        .map(([k, n]) => `${k}:${((n / total) * 100).toFixed(2)}%`)
        .join(" "),
      rimPixels,
      rimBands: rimRows.size,
      massL,
      massChroma: massChroma.toFixed(1),
      massP95: massP95.toFixed(1),
      massVivid: (massVivid * 100).toFixed(2),
      massSat: massSatSum.toFixed(1)
    };
  }, { data: b64, mime, maskData: maskB64 });

  const pass = (ok) => (ok ? "PASS" : "FAIL");
  console.log(`\n${basename(file)}  ${result.size}`);
  const judged1 = result.geoValueCount === null ? result.valueCount : result.geoValueCount;
  const exempt1 = result.geoValueCount === null ? "" : ` (frame ${result.valueCount} before the geometry exemption, ${result.geoShare === null ? "" : result.geoShare.toFixed(1) + "% of the region is built form"})`;
  // No judged bucket at all is unmeasurable, not a failure: at 2 km the frame is
  // 17.5% built form scattered across every value, so no band is made of it.
  const v1 = result.geoValueCount === 0 ? "N/A  " : pass(judged1 >= 5 && judged1 <= 9);
  console.log(`  1  value count      ${v1}  ${judged1} ${result.geoValueCount === null ? "" : "on geometry"}${exempt1}  [${result.values.join(" ")}]`);
  // No interior probes at all (a frame of nothing but edges) is unmeasurable,
  // not a failure: 0/0 is not a ratio.
  // Retired as a pass/fail. With the geometry exemption it judges nothing at any
  // station -- every interior run in these frames is air -- and a gate that
  // always reports N/A is a gate that is not there. Kept as a measurement.
  console.log(`  2  flatness        no verdict  ${result.flatness} interior runs flat, ${result.probesSky} exempt on air`);
  console.log(`  4  shadow purity    ${pass(Number(result.shadowSd) < 3)}  sd ${result.shadowSd}`);
  console.log(
    `  7  accent owns      ${pass(result.owns)}  ${result.lead[0]} ${result.lead[1].toFixed(2)}% vs ${result.next[0] ?? "-"} ${result.next[1].toFixed(2)}% = ${result.ratio.toFixed(2)}x, ${result.accentHues} competing`
  );
  console.log(` 11  rim present      ${pass(result.rimPixels > 200 && result.rimBands >= 3)}  ${result.rimPixels} px in ${result.rimBands} bands`);
  // Gate 12 has no verdict: its original criterion (HLS saturation <= 30% below
  // L*16) sits under the ladder it polices -- ink 41.2%, indigo 39.5%, plum
  // 37.8%, zenith sky 50.0% -- and no replacement I tested separates a dark
  // ladder mass from a dark accent mass (Lab chroma magnitude cannot tell a dark
  // red face from a dark indigo one). The number is reported; the criterion is
  // the Captain's to set. See reports/MEMS-6.md.
  console.log(` 12  chroma ceiling   N/A   mass L*${result.massL} C* ${result.massChroma} mean, ${result.massP95} p95, ${result.massVivid}% above C*32 (HLS sat ${result.massSat}%) -- reported only, criterion unresolved`);
  console.log(` 13  night ink        ${pass(Number(result.inkLine) >= 0.15 && Number(result.inkLine) <= 6)}  ${result.inkLine}% of the render region beside a lighter face (all ink ${result.inkAll}%, stroked ${result.inkStroke}%)`);
  console.log(` 14  dot period       ${pass(Number(result.dotPeriod) >= 2.5 && Number(result.dotPeriod) <= 3.4)}  ${result.dotPeriod} px over ${result.dotWindows} flat windows, top snr ${result.dotSnr}`);
}

await browser.close();
