/**
 * How repetitive is a rendered frame sequence?
 *
 *   node scripts/blender/clip-redundancy.mjs --dir renders/MEMS-17/fall
 *   node scripts/blender/clip-redundancy.mjs --self-test
 *
 * Flags: --lag 30 (how far back a match has to be), --threshold 0.90, and
 * --tolerance 18 (how far a pixel has to sit from the border colour to count as
 * subject — raise it when a render has a wall and a floor rather than a fill).
 * --gate turns the verdict into an exit code.
 *
 * A clip that holds a pose for a beat cannot hide behind a moving background:
 * the wall streams past, the pixels change, and every "is it moving?" check
 * says yes. This asks the other question — how many of these frames are the
 * same thing again — and answers it in one score.
 *
 * The metric, fixed:
 *
 *   crop      the union, over the whole sequence, of each frame's subject box
 *             (pixels further from that frame's own border colour than the
 *             tolerance), plus a small margin — one box for every frame, so
 *             nothing is cropped differently from its neighbours
 *   patch     the crop box-averaged down to 32x32, then to greyscale
 *   score     normalised cross-correlation of two 32x32 grey patches, against
 *             every earlier frame at least LAG away: best[i] = max NCC(i, j)
 *
 *   redundancy @ 0.90   % of frames whose best earlier match is at or above it
 *   median              the median best[i]
 *   greedy cover        sweep the frames in order and keep one only if no kept
 *                       frame is already within 0.90 of it — the length of the
 *                       shortest useful excerpt, as a count and a fraction
 *
 * Frames are decoded by a ~90-line reader over node:zlib rather than a package:
 * 8-bit greyscale/truecolour/palette/grey-alpha/RGBA, non-interlaced, all five
 * filter types. Alpha is ignored — a capture has none, and compositing it would
 * be inventing a frame. Frames are read twice (once to find the shared crop,
 * once to make the patches) so a 740-frame sequence stays under 4 MB of RAM.
 */

import { readFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { inflateSync, deflateSync } from "node:zlib";
import path from "node:path";
import os from "node:os";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PATCH = 32;

// -- PNG reader -------------------------------------------------------------

/** Decode a PNG to {width, height, rgb} with 8 bits per channel. */
function decodePng(file) {
  const buf = readFileSync(file);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new Error(`${file}: not a PNG`);
  let off = 8;
  let head = null;
  let palette = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (type === "IHDR") {
      head = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        colourType: body[9],
        interlace: body[12]
      };
    } else if (type === "PLTE") palette = body;
    else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
  }
  if (!head) throw new Error(`${file}: no IHDR`);
  if (head.depth !== 8) throw new Error(`${file}: ${head.depth}-bit, this reader wants 8`);
  if (head.interlace !== 0) throw new Error(`${file}: interlaced, this reader wants progressive`);
  const { width, height, colourType } = head;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colourType];
  if (!channels) throw new Error(`${file}: colour type ${colourType} is not a PNG colour type`);
  if (colourType === 3 && !palette) throw new Error(`${file}: indexed with no PLTE`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error(`${file}: image data is short`);
  const flat = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = flat.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v;
      switch (filter) {
        case 0: v = line[i]; break;
        case 1: v = line[i] + a; break;
        case 2: v = line[i] + b; break;
        case 3: v = line[i] + ((a + b) >> 1); break;
        case 4: v = line[i] + paeth(a, b, c); break;
        default: throw new Error(`${file}: filter type ${filter} on row ${y}`);
      }
      cur[i] = v & 0xff;
    }
    prev = cur;
  }

  const rgb = new Uint8Array(width * height * 3);
  for (let p = 0; p < width * height; p += 1) {
    const s = p * channels;
    if (channels === 3) {
      rgb[p * 3] = flat[s];
      rgb[p * 3 + 1] = flat[s + 1];
      rgb[p * 3 + 2] = flat[s + 2];
    } else if (channels === 1) {
      const v = colourType === 0 ? flat[s] : palette[flat[s] * 3];
      const g = colourType === 0 ? v : palette[flat[s] * 3 + 1];
      const b2 = colourType === 0 ? v : palette[flat[s] * 3 + 2];
      rgb[p * 3] = v;
      rgb[p * 3 + 1] = g;
      rgb[p * 3 + 2] = b2;
    } else if (channels === 2) {
      rgb[p * 3] = flat[s];
      rgb[p * 3 + 1] = flat[s];
      rgb[p * 3 + 2] = flat[s];
    } else {
      rgb[p * 3] = flat[s];
      rgb[p * 3 + 1] = flat[s + 1];
      rgb[p * 3 + 2] = flat[s + 2];
    }
  }
  return { width, height, rgb };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

// -- subject box ------------------------------------------------------------

/** The median colour of the outer ring: the backdrop is a flat fill. */
function borderColour(img, ring = 2) {
  const { width, height, rgb } = img;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let n = 0;
  const take = (x, y) => {
    const p = (y * width + x) * 3;
    hist[0][rgb[p]] += 1;
    hist[1][rgb[p + 1]] += 1;
    hist[2][rgb[p + 2]] += 1;
    n += 1;
  };
  for (let y = 0; y < Math.min(ring, height); y += 1) for (let x = 0; x < width; x += 1) take(x, y);
  for (let y = Math.max(0, height - ring); y < height; y += 1) for (let x = 0; x < width; x += 1) take(x, y);
  for (let y = ring; y < height - ring; y += 1) {
    for (let x = 0; x < Math.min(ring, width); x += 1) take(x, y);
    for (let x = Math.max(0, width - ring); x < width; x += 1) take(x, y);
  }
  const median = (h) => {
    let seen = 0;
    for (let v = 0; v < 256; v += 1) {
      seen += h[v];
      if (seen * 2 >= n) return v;
    }
    return 0;
  };
  return [median(hist[0]), median(hist[1]), median(hist[2])];
}

/** Bounding box of the pixels that differ from `bg` by more than `tol`, or null. */
function subjectBox(img, bg, tol) {
  const { width, height, rgb } = img;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y += 1) {
    let rowHit = -1;
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 3;
      const d = Math.max(
        Math.abs(rgb[p] - bg[0]),
        Math.abs(rgb[p + 1] - bg[1]),
        Math.abs(rgb[p + 2] - bg[2])
      );
      if (d > tol) {
        if (x < x0) x0 = x;
        rowHit = x;
      }
    }
    if (rowHit >= 0) {
      if (y < y0) y0 = y;
      y1 = y;
      if (rowHit > x1) x1 = rowHit;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/**
 * The crop box downsampled to PATCH x PATCH grey, box-averaged. When the crop is
 * narrower than PATCH a cell repeats a source pixel rather than inventing one.
 */
function greyPatch(img, box) {
  const { width, rgb } = img;
  const w = box.x1 - box.x0 + 1;
  const h = box.y1 - box.y0 + 1;
  const out = new Float32Array(PATCH * PATCH);
  const span = (start, index, extent) => {
    const a = start + Math.floor((index * extent) / PATCH);
    const b = start + Math.floor(((index + 1) * extent) / PATCH);
    return [a, Math.max(a + 1, b)];
  };
  for (let cy = 0; cy < PATCH; cy += 1) {
    const [y0, y1] = span(box.y0, cy, h);
    for (let cx = 0; cx < PATCH; cx += 1) {
      const [x0, x1] = span(box.x0, cx, w);
      let sum = 0;
      let n = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const p = (y * width + x) * 3;
          sum += 0.2126 * rgb[p] + 0.7152 * rgb[p + 1] + 0.0722 * rgb[p + 2];
          n += 1;
        }
      }
      out[cy * PATCH + cx] = sum / n;
    }
  }
  return out;
}

/** Centre a patch on zero and scale it to unit length, so NCC is a dot product. */
function unitise(patch) {
  let mean = 0;
  for (let i = 0; i < patch.length; i += 1) mean += patch[i];
  mean /= patch.length;
  let norm = 0;
  for (let i = 0; i < patch.length; i += 1) {
    patch[i] -= mean;
    norm += patch[i] * patch[i];
  }
  norm = Math.sqrt(norm);
  if (norm > 1e-6) {
    for (let i = 0; i < patch.length; i += 1) patch[i] /= norm;
    return { patch, norm, mean };
  }
  return { patch, norm: 0, mean };
}

const ncc = (a, b) => {
  if (a.norm === 0 || b.norm === 0) {
    // A featureless patch has no structure to correlate; identical flatness is
    // a perfect match, and anything else is none.
    return a.norm === 0 && b.norm === 0 && Math.abs(a.mean - b.mean) < 1 ? 1 : 0;
  }
  let dot = 0;
  const p = a.patch;
  const q = b.patch;
  for (let i = 0; i < p.length; i += 1) dot += p[i] * q[i];
  return Math.max(-1, Math.min(1, dot));
};

// -- the measurement --------------------------------------------------------

const frameFiles = (dir) =>
  readdirSync(dir)
    .filter((f) => /\.png$/i.test(f))
    .sort(new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare)
    .map((f) => path.join(dir, f));

function measure(dir, { lag = 30, threshold = 0.9, tolerance = 18 } = {}) {
  const files = frameFiles(dir);
  if (files.length === 0) throw new Error(`${dir}: no PNG frames`);
  const started = Date.now();

  let union = null;
  let fallback = null;
  for (const file of files) {
    const img = decodePng(file);
    const bg = borderColour(img);
    const box = subjectBox(img, bg, tolerance);
    if (box) {
      union = union
        ? {
            x0: Math.min(union.x0, box.x0),
            y0: Math.min(union.y0, box.y0),
            x1: Math.max(union.x1, box.x1),
            y1: Math.max(union.y1, box.y1)
          }
        : box;
    } else {
      fallback = { x0: 0, y0: 0, x1: img.width - 1, y1: img.height - 1 };
    }
  }
  const raw = union ?? fallback;
  if (!raw) throw new Error(`${dir}: no frame has any pixel to measure`);
  const margin = Math.max(2, Math.round(0.03 * Math.max(raw.x1 - raw.x0 + 1, raw.y1 - raw.y0 + 1)));
  const first = decodePng(files[0]);
  const crop = {
    x0: Math.max(0, raw.x0 - margin),
    y0: Math.max(0, raw.y0 - margin),
    x1: Math.min(first.width - 1, raw.x1 + margin),
    y1: Math.min(first.height - 1, raw.y1 + margin)
  };

  const patches = [];
  for (const file of files) patches.push(unitise(greyPatch(decodePng(file), crop)));
  const n = patches.length;

  const best = new Float64Array(n).fill(NaN);
  for (let i = lag; i < n; i += 1) {
    let top = -1;
    for (let j = 0; j <= i - lag; j += 1) {
      const v = ncc(patches[i], patches[j]);
      if (v > top) top = v;
    }
    best[i] = top;
  }
  const scored = [];
  for (let i = 0; i < n; i += 1) if (!Number.isNaN(best[i])) scored.push(best[i]);

  const accepted = [0];
  for (let i = 1; i < n; i += 1) {
    let covered = false;
    for (const a of accepted) {
      if (ncc(patches[i], patches[a]) >= threshold) {
        covered = true;
        break;
      }
    }
    if (!covered) accepted.push(i);
  }

  const sorted = scored.slice().sort((a, b) => a - b);
  const at = (q) =>
    sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] : NaN;

  const coverage = ((crop.x1 - crop.x0 + 1) * (crop.y1 - crop.y0 + 1)) / (first.width * first.height);
  return {
    dir,
    frames: n,
    coverage,
    scored: scored.length,
    width: first.width,
    height: first.height,
    crop,
    lag,
    threshold,
    tolerance,
    redundancy: scored.length ? scored.filter((v) => v >= threshold).length / scored.length : NaN,
    median: at(0.5),
    p10: at(0.1),
    p90: at(0.9),
    cover: accepted.length,
    coverFraction: accepted.length / n,
    ms: Date.now() - started
  };
}

function report(r, { gate = false } = {}) {
  const pctf = (v) => `${(v * 100).toFixed(1)}%`;
  const f3 = (v) => v.toFixed(3);
  console.log(`clip-redundancy  ${path.relative(process.cwd(), r.dir) || r.dir}`);
  console.log(
    `  frames ${r.frames} at ${r.width}x${r.height}  ·  lag ${r.lag}  ·  threshold ${r.threshold}  ·  bg tolerance ${r.tolerance}`
  );
  console.log(
    `  crop ${r.crop.x1 - r.crop.x0 + 1}x${r.crop.y1 - r.crop.y0 + 1} at (${r.crop.x0},${r.crop.y0})` +
      `  ·  ${(r.coverage * 100).toFixed(0)}% of the frame  ·  ${r.scored} frames scored`
  );
  if (r.coverage > 0.9) {
    console.log(
      "  note: nothing in this sequence separates from its own border colour by more than the\n" +
        "        tolerance — there is no flat backdrop to key on, so the crop is the whole frame\n" +
        "        and the score counts the background moving as change."
    );
  }
  console.log("");
  if (r.scored === 0) {
    console.log(
      `  redundancy @ ${r.threshold.toFixed(2)}   none   — ${r.frames} frames is not more than ${r.lag}, nothing has an earlier frame to match`
    );
    console.log("");
    console.log("  verdict  UNMEASURED  — the sequence is shorter than the lag");
    return;
  }
  console.log(
    `  redundancy @ ${r.threshold.toFixed(2)}   ${pctf(r.redundancy).padStart(6)}  (${Math.round(r.redundancy * r.scored)}/${r.scored} frames repeat an earlier one)`
  );
  console.log(`  median best-earlier   ${f3(r.median).padStart(6)}`);
  console.log(`  p10 / p90             ${f3(r.p10)} / ${f3(r.p90)}`);
  console.log(
    `  greedy cover          ${String(r.cover).padStart(4)} frames  ${pctf(r.coverFraction).padStart(6)} of the sequence`
  );
  console.log("");
  const barRedundant = r.redundancy < 0.25;
  const barMedian = r.median < 0.8;
  const pass = barRedundant && barMedian;
  console.log(
    `  verdict  ${pass ? "PASS" : "FAIL"}  — bar: under 25% redundancy and under 0.80 median  ` +
      `(redundancy ${barRedundant ? "ok" : "over"}, median ${barMedian ? "ok" : "over"})  ·  ${r.ms} ms`
  );
  if (gate && !pass) process.exitCode = 1;
}

// -- self-test --------------------------------------------------------------

const CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** Minimal truecolour writer, so the self-test never needs a package. */
function encodePng(width, height, rgb, filter = 0) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  const prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const ft = typeof filter === "function" ? filter(y) : filter;
    const cur = rgb.subarray(y * stride, (y + 1) * stride);
    const dst = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    raw[y * (stride + 1)] = ft;
    for (let i = 0; i < stride; i += 1) {
      const a = i >= 3 ? cur[i - 3] : 0;
      const b = prev[i];
      const c = i >= 3 ? prev[i - 3] : 0;
      let v;
      if (ft === 0) v = cur[i];
      else if (ft === 1) v = cur[i] - a;
      else if (ft === 2) v = cur[i] - b;
      else if (ft === 3) v = cur[i] - ((a + b) >> 1);
      else v = cur[i] - paeth(a, b, c);
      dst[i] = v & 0xff;
    }
    prev.set(cur);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const W = 96;
const BG = [8, 10, 16];

function canvas() {
  const rgb = new Uint8Array(W * W * 3);
  for (let p = 0; p < W * W; p += 1) {
    rgb[p * 3] = BG[0];
    rgb[p * 3 + 1] = BG[1];
    rgb[p * 3 + 2] = BG[2];
  }
  return rgb;
}

/** A rect with fractional edges, filled by exact area coverage: sub-pixel motion. */
function rect(rgb, x, y, w, h, colour) {
  for (let py = Math.floor(y); py < Math.ceil(y + h); py += 1) {
    for (let px = Math.floor(x); px < Math.ceil(x + w); px += 1) {
      if (px < 0 || py < 0 || px >= W || py >= W) continue;
      const cov =
        Math.max(0, Math.min(px + 1, x + w) - Math.max(px, x)) *
        Math.max(0, Math.min(py + 1, y + h) - Math.max(py, y));
      if (cov <= 0) continue;
      const p = (py * W + px) * 3;
      for (let c = 0; c < 3; c += 1) rgb[p + c] = Math.round(rgb[p + c] * (1 - cov) + colour[c] * cov);
    }
  }
}

function selfTest() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "clip-redundancy-"));
  const results = [];
  let failed = 0;
  const check = (name, ok, detail) => {
    results.push({ name, ok, detail });
    if (!ok) failed += 1;
  };

  // The reader has to undo all five filters, and a real capture mixes them per
  // row. Encode one image five ways and insist they decode to the same pixels.
  const sample = canvas();
  rect(sample, 20.5, 30.25, 40, 22, [201, 140, 62]);
  let filterOk = true;
  for (let f = 0; f <= 4; f += 1) {
    const file = path.join(tmp, `filter-${f}.png`);
    writeFileSync(file, encodePng(W, W, sample, f));
    const got = decodePng(file);
    if (got.rgb.length !== sample.length) filterOk = false;
    else for (let i = 0; i < sample.length; i += 1) if (got.rgb[i] !== sample[i]) filterOk = false;
  }
  check("png reader round-trips all five filter types", filterOk, "5 images, decoded to the encoded pixels");

  const build = (name, frameAt, count = 40) => {
    const dir = path.join(tmp, name);
    mkdirSync(dir);
    for (let i = 0; i < count; i += 1) {
      const rgb = canvas();
      frameAt(rgb, i);
      writeFileSync(path.join(dir, `f${String(i).padStart(3, "0")}.png`), encodePng(W, W, rgb, i % 5));
    }
    return dir;
  };

  // 1. forty identical frames: nothing changes at all.
  const still = measure(
    build("still", (rgb) => rect(rgb, 40, 30, 24, 30, [200, 120, 60]))
  );
  check(
    "40 identical frames: 100% redundant, median 1.000",
    still.redundancy === 1 && still.median > 0.9999,
    `redundancy ${(still.redundancy * 100).toFixed(1)}%, median ${still.median.toFixed(3)}, cover ${still.cover}`
  );

  // 2. one pixel a frame: by frame 30 the subject has left where it started.
  const slide = measure(
    build("slide", (rgb, i) => rect(rgb, 4 + i, 40, 12, 12, [200, 120, 60]))
  );
  check(
    "40 frames moving 1 px/frame: under 5% redundant",
    slide.redundancy < 0.05,
    `redundancy ${(slide.redundancy * 100).toFixed(1)}%, median ${slide.median.toFixed(3)}, cover ${slide.cover}`
  );

  // 3. two poses on a 3-frame cycle: every lag that is a multiple of 3 repeats.
  const cycle = measure(
    build("cycle", (rgb, i) =>
      i % 3 === 0
        ? rect(rgb, 18, 28, 20, 22, [210, 150, 70])
        : (rect(rgb, 52, 34, 16, 26, [190, 110, 50]), rect(rgb, 30, 60, 10, 10, [120, 200, 220]))
    )
  );
  check(
    "40 frames on a 3-frame two-pose cycle: 100% redundant at lag 30",
    cycle.redundancy > 0.99,
    `redundancy ${(cycle.redundancy * 100).toFixed(1)}%, median ${cycle.median.toFixed(3)}, cover ${cycle.cover}`
  );

  // 4. one slow monotone drift, no repetition: every frame is new, but adjacent
  //    ones overlap — so it must land strictly inside the two extremes.
  const drift = measure(
    build("drift", (rgb, i) => rect(rgb, 38 + 0.15 * i, 30, 22, 30, [200, 120, 60]))
  );
  check(
    "40 frames drifting 0.15 px/frame: between the two extremes",
    drift.median > slide.median + 0.05 &&
      drift.median < still.median - 0.05 &&
      drift.redundancy < 1 &&
      drift.cover > still.cover,
    `redundancy ${(drift.redundancy * 100).toFixed(1)}%, median ${drift.median.toFixed(3)} ` +
      `(still ${still.median.toFixed(3)}, slide ${slide.median.toFixed(3)}), cover ${drift.cover}`
  );

  console.log(`self-test  ${path.relative(process.cwd(), tmp) || tmp}`);
  for (const r of results) console.log(`  ${r.ok ? "ok  " : "FAIL"}  ${r.name}\n        ${r.detail}`);
  console.log(
    `\n  still ${(still.redundancy * 100).toFixed(1)}% / ${still.median.toFixed(3)}` +
      `   slide ${(slide.redundancy * 100).toFixed(1)}% / ${slide.median.toFixed(3)}` +
      `   cycle ${(cycle.redundancy * 100).toFixed(1)}% / ${cycle.median.toFixed(3)}` +
      `   drift ${(drift.redundancy * 100).toFixed(1)}% / ${drift.median.toFixed(3)}`
  );
  rmSync(tmp, { recursive: true, force: true });
  if (failed) {
    console.error(`\n✗ ${failed} of ${results.length} self-test assertions failed`);
    process.exit(1);
  }
  console.log(`\nself-test: ok (${results.length} assertions)`);
}

// -- cli --------------------------------------------------------------------

function parse(argv) {
  const opts = { dir: null, selfTest: false, gate: false, lag: 30, threshold: 0.9, tolerance: 18 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--self-test") opts.selfTest = true;
    else if (a === "--gate") opts.gate = true;
    else if (a === "--dir") opts.dir = argv[++i];
    else if (a === "--lag") opts.lag = Number(argv[++i]);
    else if (a === "--threshold") opts.threshold = Number(argv[++i]);
    else if (a === "--tolerance") opts.tolerance = Number(argv[++i]);
    else if (a === "-h" || a === "--help") {
      console.log("usage: clip-redundancy.mjs --dir <frames> [--lag 30] [--threshold 0.9] [--tolerance 18] [--gate]");
      console.log("       clip-redundancy.mjs --self-test");
      process.exit(0);
    } else throw new Error(`unknown argument ${a}`);
  }
  return opts;
}

const opts = parse(process.argv.slice(2));
if (opts.selfTest) selfTest();
else if (!opts.dir) {
  console.error("usage: clip-redundancy.mjs --dir <frames> | --self-test");
  process.exit(2);
} else {
  if (!statSync(opts.dir).isDirectory()) {
    console.error(`${opts.dir} is not a directory`);
    process.exit(2);
  }
  report(measure(opts.dir, opts), { gate: opts.gate });
}
