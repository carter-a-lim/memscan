/**
 * Frame for frame against the locked reference: camera parity, beat boundaries,
 * the sign, and the street band.
 *
 *   node scripts/compare-cutscene.mjs --route=/cutscene
 *   node scripts/compare-cutscene.mjs --route=/greybox --out=renders/MEMS-21/fixture
 *
 * The reference is MEMS-17's stepped capture, which is the film the motion was
 * locked at: 1824 frames, 30.400 s, 1440x900, with one telemetry row per frame.
 * This script photographs the same frame indices on a route, measures both PNGs
 * the same way in a page (gates.mjs's trick, no image dependency), and prints
 * the differences. It does not decide whether they are good enough: it reports
 * the numbers, and says `unmeasured` where it cannot see.
 *
 * Every capture records the route and the git head it was taken from, because a
 * number without a file and a head is not evidence.
 *
 *   --route      path on the dev server                /cutscene
 *   --url        dev server root                       http://127.0.0.1:4321
 *   --api        window key override                   __cutscene (__greybox on /greybox)
 *   --out        directory for images and the report   renders/MEMS-21
 *   --ref        the reference mp4                     MEMS-17's cutscene-stepped-13.mp4
 *   --size       1440x900, which is the reference size
 *   --refresh    re-extract the reference PNGs (they are cached: the mp4 is fixed)
 *   --headless 0 to watch it                           headless by default
 *   --allow-software  accept a SwiftShader/llvmpipe renderer (never for evidence)
 */
import { chromium } from "playwright";
import { mkdir, readFile, writeFile, access, copyFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    const [k, v] = arg.split("=");
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const ARTIFACTS = "C:/Users/carte/.capy/artifacts/captain-cyberpunk-site-jvk413";
const base = (argv.url || process.env.URL || "http://127.0.0.1:4321").replace(/\/$/, "");
const route = argv.route || "/cutscene";
const api = argv.api || (route.includes("greybox") ? "__greybox" : "__cutscene");
const out = argv.out || "renders/MEMS-21";
const refMp4 = argv.ref || `${ARTIFACTS}/renders/MEMS-17/cutscene-stepped-13.mp4`;
const refSidecar = argv.sidecar || refMp4.replace(/\.mp4$/, ".telemetry.jsonl");
const refTimelinePath = refMp4.replace(/\.mp4$/, ".timeline.json");
const [W, H] = (argv.size || "1440x900").split("x").map(Number);
const headless = argv.headless !== "0";
const allowSoftware = argv["allow-software"] === "1" || argv.allow === "software";
const refresh = argv.refresh === "1";
const walk = argv.walk !== "0";
const ff = process.env.FFMPEG_DIR || "C:/ffmpeg/bin";
const ffmpeg = `${ff}/ffmpeg.exe`;
const ffprobe = `${ff}/ffprobe.exe`;

/** The four settled framings of the locked film. */
const STATIONS = [
  { name: "roof", frame: 156, why: "last frame of band 1: the settle on the sign" },
  { name: "fall", frame: 900, why: "the held ride, 39% down, no cut within 5 s either side" },
  { name: "crash", frame: 1537, why: "contact: the splat, 2.4 s into the crash band that starts at 1393" },
  { name: "street", frame: 1824, why: "last frame of the film: the 2 m station" }
];
const stations = argv.stations
  ? argv.stations.split(",").map((s) => {
      const [name, frame] = s.split(":");
      return { name, frame: Number(frame), why: "named on the command line" };
    })
  : STATIONS;

/** The declared cut list from the locked brief, and the sidecar's own flags. */
const DECLARED = [
  { frame: 493, what: "run -> watch", cut: true, brief: "cut" },
  { frame: 583, what: "watch -> fall", cut: true, brief: "cut" },
  { frame: 1393, what: "fall -> crash rig", cut: true, brief: "cut" },
  { frame: 1669, what: "crash -> street", cut: null, brief: "not a cut in the picture; the band boundary, sidecar flags it" }
];

const pad = (n) => String(n).padStart(4, "0");
const tOf = (frame) => (frame - 1) / 60;
const round = (n, d = 3) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const time = (s) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);
const head = (() => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
})();

const exists = (p) => access(p).then(() => true, () => false);
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 26 });

/* ------------------------------------------------- the reference, verified */
const probe = JSON.parse(
  run(ffprobe, ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_streams", "-of", "json", refMp4])
).streams[0];
const refMeta = {
  file: refMp4,
  frames: Number(probe.nb_read_frames),
  seconds: Number(probe.duration),
  width: Number(probe.width),
  height: Number(probe.height),
  fps: probe.r_frame_rate,
  pixFmt: probe.pix_fmt,
  bytes: Number(probe.nb_read_frames) ? undefined : undefined
};
if (refMeta.frames !== 1824 || refMeta.width !== W || refMeta.height !== H) {
  console.log(
    `FAIL  the reference is ${refMeta.frames} frames at ${refMeta.width}x${refMeta.height}; this harness is written for 1824 at ${W}x${H}. Nothing measured.`
  );
  process.exit(1);
}
const refRows = (await readFile(refSidecar, "utf8"))
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
if (refRows.length !== 1824) {
  console.log(`FAIL  the reference sidecar holds ${refRows.length} rows, not 1824. Nothing measured.`);
  process.exit(1);
}
const refAt = (frame) => refRows.find((r) => r.i === frame) ?? refRows[frame - 1];
const refTimeline = JSON.parse(await readFile(refTimelinePath, "utf8"));

await mkdir(join(root, out, "ref"), { recursive: true });
await mkdir(join(root, out, "world"), { recursive: true });

/* --------------------------------------------- reference PNGs, per station */
/**
 * Stills already extracted from the reference film are used as they stand, so
 * the same frame is never decoded twice and the pixels are the ones the motion
 * was judged on. `--refresh` re-decodes from the mp4. Either way the JSON records
 * where each reference PNG came from.
 */
const DONATED = `${ARTIFACTS}/renders/MEMS-21`;
async function refPng(frame) {
  const local = join(root, out, "ref", `ref-${pad(frame)}.png`);
  if (!refresh && (await exists(local))) return { path: local, from: "cached" };
  if (!refresh) {
    const donated = `${DONATED}/ref-${frame}.png`;
    if (await exists(donated)) {
      await copyFile(donated, local);
      return { path: local, from: `donated ${basename(donated)}` };
    }
  }
  run(ffmpeg, ["-v", "error", "-y", "-i", refMp4, "-vf", `select=eq(n\\,${frame - 1})`, "-vsync", "0", "-frames:v", "1", local]);
  return { path: local, from: "decoded from the mp4" };
}

console.log(`reference ${basename(refMp4)}  ${refMeta.frames} frames  ${refMeta.seconds} s  ${refMeta.width}x${refMeta.height}  ${refMeta.fps}  ${refMeta.pixFmt}`);

/* ------------------------------------------------------------ the capture */
const started = Date.now();
const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (headless) args.push("--use-angle=d3d11", "--use-gl=angle");
const browser = await chromium.launch({ channel: "chrome", headless, args });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const noise = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));

await page.goto(`${base}${route}`, { waitUntil: "load" });
const gpu = await page.evaluate(() => {
  const c = document.createElement("canvas").getContext("webgl2");
  const d = c && c.getExtension("WEBGL_debug_renderer_info");
  return d ? String(c.getParameter(d.UNMASKED_RENDERER_WEBGL)) : "none";
});
const software = /swiftshader|llvmpipe|software|basic render/i.test(gpu);
const readLive = () =>
  page.evaluate((key) => {
    const s = window[key];
    const fn = (v) => (typeof v === "function" ? v() : v);
    const tele = fn(s.telemetry) ?? {};
    return { tele, calls: fn(s.calls), fps: fn(s.fps), band: fn(s.band), pose: fn(s.pose) };
  }, api);
const stepTo = (frame) =>
  page.evaluate(
    async ({ key, tt }) => {
      window[key].step(tt);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    { key: api, tt: tOf(frame) }
  );

const ready = await page
  .waitForFunction((key) => window[key] && window[key].ready === true, api, { timeout: 45000 })
  .then(() => true)
  .catch(() => false);
if (!ready) {
  console.log(`FAIL  ${route} never reported window.${api}.ready within 45 s`);
  if (noise.length) console.log(noise.slice(0, 8).join("\n"));
  await browser.close();
  process.exit(1);
}
// fps is a 0.5 s rolling sample and reads 0 until the first window closes.
await page.waitForTimeout(1200);
/** The greybox publishes its cut seconds rather than a per-frame flag. */
const driverCuts = await page.evaluate((key) => {
  const c = window[key]?.cuts;
  return Array.isArray(c) ? c : null;
}, api);

/**
 * One pass, in film order. Every station and both sides of every boundary are
 * stops on it: the driver keeps state between frames (see the note at the top),
 * so a capture that steps straight to a frame is not the film's frame.
 */
const wanted = new Map();
for (const st of stations) wanted.set(st.frame, { station: st });
for (const d of DECLARED) {
  for (const f of [d.frame - 1, d.frame]) if (!wanted.has(f)) wanted.set(f, {});
}
const stops = [...wanted.keys()].sort((a, b) => a - b);
const byFrame = new Map();
let cursor = 0;
for (const f of stops) {
  if (walk) {
    await page.evaluate(
      async ({ key, from, to }) => {
        for (let g = from; g <= to; g += 1) {
          window[key].step((g - 1) / 60);
          await new Promise((r) => requestAnimationFrame(r));
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      },
      { key: api, from: cursor + 1, to: f }
    );
    cursor = f;
  } else {
    await stepTo(f);
  }
  const l = await readLive();
  let file = null;
  const st = wanted.get(f).station;
  if (st) {
    file = `station-${st.name}-${pad(f)}.png`;
    await page.screenshot({ path: join(root, out, "world", file) });
  }
  byFrame.set(f, { ...l, file });
}
const atFrame = (f) => byFrame.get(f) ?? null;
const live = stations.map((st) => {
  const s = atFrame(st.frame);
  if (!s) throw new Error(`no capture at frame ${st.frame}`);
  return { ...st, ...s, tele: s.tele, file: `world/${s.file}` };
});

/* ------------------------------------------- boundaries, both sides of each */
const boundaries = [];
for (const d of DECLARED) {
  const before = refAt(d.frame - 1);
  const at = refAt(d.frame);
  const lived0 = atFrame(d.frame - 1);
  const lived1 = atFrame(d.frame);
  const band0 = lived0.tele.band ?? lived0.band;
  const band1 = lived1.tele.band ?? lived1.band;
  const cutOf = (s) =>
    typeof s.tele.cut === "boolean"
      ? s.tele.cut
      : Array.isArray(driverCuts)
        ? driverCuts.some((sec) => Math.abs(sec - s.tele.t) < 1 / 120)
        : null;
  boundaries.push({
    frame: d.frame,
    what: d.what,
    brief: d.brief,
    ref: {
      before: { band: before.band, pose: before.pose, cut: before.cut === true },
      at: { band: at.band, pose: at.pose, cut: at.cut === true }
    },
    live: {
      before: { band: band0, pose: lived0.tele.pose ?? lived0.pose, cut: cutOf(lived0) },
      at: { band: band1, pose: lived1.tele.pose ?? lived1.pose, cut: cutOf(lived1) }
    },
    cutSource:
      typeof lived1.tele.cut === "boolean" ? "telemetry" : Array.isArray(driverCuts) ? "the driver's own cut list" : "absent"
  });
}

/* --------------- every band change and every cut the reference sidecar has */
const refChanges = [];
for (let i = 1; i < refRows.length; i += 1) {
  const a = refRows[i - 1];
  const b = refRows[i];
  if (a.band !== b.band || b.cut === true) {
    refChanges.push({ frame: b.i, from: a.band, to: b.band, cut: b.cut === true });
  }
}

/* ------------------------------------------------------- pixel measurement */
/**
 * One page-side measurement of one PNG. Everything here is defined rather than
 * tuned:
 *   luma        Y' = .2126 R + .7152 G + .0722 B on the 8-bit sRGB values, not
 *               linearised: this is a picture measurement, not a colour one.
 *   bright      Y' >= 128, 4-connected, regions of at least 40 px.
 *   sign        the top third of the frame (y < H/3).
 *   street      the bottom half (y >= H/2).
 *   occupied    the colour of the frame's own top 5% of rows is taken as the
 *               sky/void; a pixel is built form if any channel is more than 6
 *               away from it. Self-referential on purpose: it measures how much
 *               of the frame is not the empty background in either renderer.
 *   warm        R - B >= 24 and Y' >= 60: the lit shopfront and the sign's own
 *               sodium, which is the content that has to survive the port.
 */
async function measure(pngPath) {
  const b64 = (await readFile(pngPath)).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, c.width, c.height);
    const W = c.width;
    const H = c.height;
    const Y = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < px.length; i += 4, p += 1) {
      Y[p] = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) | 0;
    }

    const bright = new Uint8Array(W * H);
    const warm = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p += 1) {
      const i = p * 4;
      if (Y[p] >= 128) bright[p] = 1;
      if (px[i] - px[i + 2] >= 24 && Y[p] >= 60) warm[p] = 1;
    }

    /** 4-connected regions of `sel` inside rows [y0, y1), at least 40 px. */
    const regions = (y0, y1, sel) => {
      const seen = new Uint8Array(W * H);
      const out = [];
      const stack = [];
      for (let y = y0; y < y1; y += 1) {
        for (let x = 0; x < W; x += 1) {
          const p = y * W + x;
          if (seen[p] || !sel[p]) continue;
          stack.length = 0;
          stack.push(p);
          seen[p] = 1;
          let n = 0;
          let x0 = x, x1 = x, yy0 = y, yy1 = y;
          while (stack.length) {
            const q = stack.pop();
            n += 1;
            const qx = q % W;
            const qy = (q / W) | 0;
            if (qx < x0) x0 = qx;
            if (qx > x1) x1 = qx;
            if (qy < yy0) yy0 = qy;
            if (qy > yy1) yy1 = qy;
            if (qx > 0 && !seen[q - 1] && sel[q - 1]) { seen[q - 1] = 1; stack.push(q - 1); }
            if (qx < W - 1 && !seen[q + 1] && sel[q + 1]) { seen[q + 1] = 1; stack.push(q + 1); }
            if (qy > y0 && !seen[q - W] && sel[q - W]) { seen[q - W] = 1; stack.push(q - W); }
            if (qy < y1 - 1 && !seen[q + W] && sel[q + W]) { seen[q + W] = 1; stack.push(q + W); }
          }
          if (n >= 40) out.push({ n, x0, y0: yy0, x1, y1: yy1 });
        }
      }
      return out;
    };

    // The sign: the lit band in the top third.
    const signTop = Math.round(H / 3);
    const signRegions = regions(0, signTop, bright);
    const sign = signRegions.length
      ? {
          regions: signRegions.length,
          x0: Math.min(...signRegions.map((r) => r.x0)),
          x1: Math.max(...signRegions.map((r) => r.x1)),
          y0: Math.min(...signRegions.map((r) => r.y0)),
          y1: Math.max(...signRegions.map((r) => r.y1)),
          area: signRegions.reduce((s, r) => s + r.n, 0),
          largest: signRegions.reduce((a, b) => (b.n > a.n ? b : a))
        }
      : null;
    if (sign) {
      sign.width = sign.x1 - sign.x0 + 1;
      sign.height = sign.y1 - sign.y0 + 1;
      sign.cx = (sign.x0 + sign.x1) / 2;
      sign.cy = (sign.y0 + sign.y1) / 2;
    }

    // The warm-lit content: the shopfront and the sodium, anywhere in frame.
    const warmRegions = regions(0, H, warm);
    const lit = warmRegions.length
      ? {
          regions: warmRegions.length,
          area: warmRegions.reduce((s, r) => s + r.n, 0),
          fraction: Math.round((warmRegions.reduce((s, r) => s + r.n, 0) / (W * H)) * 1000) / 1000,
          largest: warmRegions.reduce((a, b) => (b.n > a.n ? b : a))
        }
      : { regions: 0, area: 0, fraction: 0, largest: null };

    // The street band: the bottom half.
    const streetTop = Math.round(H / 2);
    const streetRegions = regions(streetTop, H, bright);
    const hist = new Uint32Array(256);
    let sum = 0;
    let n = 0;
    for (let y = streetTop; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const v = Y[y * W + x];
        hist[v] += 1;
        sum += v;
        n += 1;
      }
    }
    let acc = 0;
    let p95 = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v];
      if (acc >= n * 0.95) { p95 = v; break; }
    }
    const street = {
      mean: Math.round((sum / n) * 10) / 10,
      p95,
      bright: streetRegions.length,
      largest: streetRegions.length ? streetRegions.reduce((a, b) => (b.n > a.n ? b : a)) : null
    };

    // Void: the frame's own top rows are the empty background.
    const key = new Map();
    for (let y = 0; y < Math.max(1, Math.round(H / 20)); y += 1) {
      for (let x = 0; x < W; x += 1) {
        const p = (y * W + x) * 4;
        const k = `${px[p] >> 2},${px[p + 1] >> 2},${px[p + 2] >> 2}`;
        key.set(k, (key.get(k) ?? 0) + 1);
      }
    }
    let voidKey = "0,0,0";
    let voidN = -1;
    for (const [k, v] of key) if (v > voidN) { voidN = v; voidKey = k; }
    const [vr, vg, vb] = voidKey.split(",").map((s) => Number(s) * 4);
    let filled = 0;
    for (let p = 0; p < px.length; p += 4) {
      if (Math.abs(px[p] - vr) > 6 || Math.abs(px[p + 1] - vg) > 6 || Math.abs(px[p + 2] - vb) > 6) filled += 1;
    }
    return {
      w: W,
      h: H,
      sign,
      street,
      lit,
      voidColour: [vr, vg, vb],
      notVoidFraction: Math.round((filled / (W * H)) * 1000) / 1000
    };
  }, b64);
}

// Whatever that probe did, the page has to still be answering.
if (!(await page.evaluate((key) => Boolean(window[key]?.ready), api))) {
  await page.goto(`${base}${route}`, { waitUntil: "load" });
  await page.waitForFunction((key) => window[key] && window[key].ready === true, api, { timeout: 45000 });
}

/* -------------------------------------------------------- the four numbers */
/**
 * The map back from world units to cutscene metres is the port's own, not this
 * script's memory of it: `cutscene/frame.ts` is imported from the dev server so
 * the scale and the origin are read where they are defined. If the route is a
 * production build and the module is not served, the contract's constants are
 * used and the report says so.
 */
/**
 * Read as source, not as a module: fetching the transformed file cannot make the
 * dev server reload the page, and importing it can (and does — an import of a
 * module the page has not loaded triggers Vite's dep pass, the island remounts,
 * and the driver that was answering questions a moment ago is gone).
 */
const conv = await (async () => {
  if (api !== "__cutscene") return null;
  try {
    const src = await page.evaluate(async () => {
      const r = await fetch("/src/islands/world/cutscene/frame.ts");
      return r.ok ? r.text() : null;
    });
    if (!src) return null;
    const num = (name) => {
      const m = src.match(new RegExp(`export const ${name}\s*=\s*(-?[0-9.]+)`));
      return m ? Number(m[1]) : null;
    };
    const scale = num("SET_SCALE");
    const originZ = num("ORIGIN_Z");
    const street = num("STREET");
    if (scale === null || originZ === null || street === null) return null;
    return { scale, originZ, street, source: "cutscene/frame.ts, read from the route" };
  } catch {
    return null;
  }
})();
const CONV = conv ?? {
  scale: Number(argv["alt-scale"] || 0.3132),
  originZ: Number(argv["origin-z"] || -1309),
  street: Number(argv["street"] || 170),
  source: "the contract's constants (frame.ts is not served by this route)"
};
const wrapDeg = (r) => {
  let d = (r * 180) / Math.PI;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};

const report = {
  generated: new Date().toISOString(),
  reference: { ...refMeta, sidecar: refSidecar, timeline: refTimeline },
  live: { route, api, head, gpu, software, size: `${W}x${H}`, console: noise.slice(0, 8) },
  frameMap: CONV,
  defs: {
    luma: "Y' = .2126R + .7152G + .0722B on 8-bit sRGB, not linearised",
    bright: "Y' >= 128, 4-connected, regions >= 40 px",
    sign: "top third of the frame",
    street: "bottom half of the frame",
    occupied: "fraction of the frame more than 6/255 from the modal colour of the top 5% rows",
    refPixelSource: `h264 ${refMeta.pixFmt} at ${refMeta.fps} fps: the reference pixels are lossy and yuv, the live ones are lossless PNG`
  },
  stations: [],
  boundaries,
  referenceChanges: refChanges,
  unmeasured: []
};

for (const l of live) {
  const ref = refAt(l.frame);
  const refPngInfo = await refPng(l.frame);
  const refPath = refPngInfo.path;
  const worldPath = join(root, out, l.file);
  const [mRef, mWorld] = [await measure(refPath), await measure(worldPath)];

  const pos = Array.isArray(l.tele.pos) ? l.tele.pos : null;
  const posRaw = pos ? Math.hypot(pos[0] - ref.pos[0], pos[1] - ref.pos[1], pos[2] - ref.pos[2]) : null;
  const mapped = pos ? [pos[0] / CONV.scale, pos[1] / CONV.scale - CONV.street, (pos[2] - CONV.originZ) / CONV.scale] : null;
  const posMapped = mapped ? Math.hypot(mapped[0] - ref.pos[0], mapped[1] - ref.pos[1], mapped[2] - ref.pos[2]) : null;
  const useMapped = posMapped !== null && posRaw !== null && posMapped < posRaw;
  const posUsed = useMapped ? mapped : pos;
  const rot = Array.isArray(l.tele.rot) ? l.tele.rot : null;
  const rotD = rot ? rot.map((v, i) => Math.abs(wrapDeg(v) - wrapDeg(ref.rot[i]))) : null;

  const station = {
    name: l.name,
    frame: l.frame,
    t: round(tOf(l.frame), 4),
    supplemental: l.supplemental === true,
    why: l.why,
    parity: {
      posFrame: useMapped ? "cutscene metres (live was mapped from world units)" : "cutscene metres (as reported)",
      posDelta: round(posUsed ? Math.hypot(...posUsed.map((v, i) => v - ref.pos[i])) : null, 4),
      posDeltaRaw: round(posRaw, 4),
      posDeltaMapped: round(posMapped, 4),
      posDeltaAxis: posUsed ? posUsed.map((v, i) => round(Math.abs(v - ref.pos[i]), 4)) : null,
      rotDeltaDeg: rotD ? round(Math.max(...rotD), 4) : null,
      rotDeltaAxisDeg: rotD ? rotD.map((d) => round(d, 4)) : null,
      fovRef: ref.fov,
      fovLive: l.tele.fov ?? null,
      fovDelta: l.tele.fov != null ? round(Math.abs(l.tele.fov - ref.fov), 4) : null,
      band: { ref: ref.band, live: l.tele.band ?? l.band },
      pose: { ref: ref.pose, live: l.tele.pose ?? l.pose },
      cut: { ref: ref.cut === true, live: l.tele.cut === true }
    },
    sign: { ref: mRef.sign, world: mWorld.sign },
    street: { ref: mRef.street, world: mWorld.street, refVoid: mRef.voidColour, worldVoid: mWorld.voidColour },
    lit: { ref: mRef.lit, world: mWorld.lit },
    notVoid: { ref: mRef.notVoidFraction, world: mWorld.notVoidFraction },
    calls: Number.isFinite(l.calls) ? l.calls : null,
    fps: Number.isFinite(l.fps) ? l.fps : null,
    files: { ref: `ref/${basename(refPath)}`, refFrom: refPngInfo.from, world: l.file },
    diff: `station-${l.name}-${pad(l.frame)}-diff.png`
  };
  if (!mRef.sign) report.unmeasured.push(`${l.name}: no bright region above Y' 128 in the reference's top third`);
  if (!mWorld.sign) report.unmeasured.push(`${l.name}: no bright region above Y' 128 in the world's top third`);

  // Side by side, ref | world | difference x4.
  run(ffmpeg, [
    "-v", "error", "-y", "-i", refPath, "-i", worldPath,
    "-filter_complex",
    "[0:v]format=rgb24,split=2[a0][a1];[1:v]format=rgb24,split=2[b0][b1];" +
      "[a1][b1]blend=all_mode=difference,lutrgb=r=val*4:g=val*4:b=val*4[d];" +
      "[a0][b0][d]hstack=inputs=3[v]",
    "-map", "[v]", "-frames:v", "1", join(root, out, station.diff)
  ]);
  report.stations.push(station);
}

await browser.close();

/* ---------------------------------------------------------------- results */
const px = (n) => (typeof n === "number" ? n.toFixed(1) : "—");
const printStationTable = () => {
  console.log(`\n### a. camera parity (reference sidecar vs live telemetry)`);
  console.log(`\n| station | frame | d pos (m) | d pos per axis (m) | d rot (deg) | d fov | band | pose |`);
  console.log(`| --- | --- | --- | --- | --- | --- | --- | --- |`);
  for (const s of report.stations) {
    const p = s.parity;
    console.log(
      `| ${s.name}${s.supplemental ? " *" : ""} | ${s.frame} | ${p.posDelta ?? "—"} | ${(p.posDeltaAxis ?? []).join(" / ")} | ${p.rotDeltaDeg ?? "—"} | ${p.fovDelta ?? "—"} | ${p.band.live === p.band.ref ? "" : "**"}${p.band.live}${p.band.live === p.band.ref ? "" : "**"} | ${p.pose.live === p.pose.ref ? "" : "**"}${p.pose.live}${p.pose.live === p.pose.ref ? "" : "**"} |`
    );
  }
  const raw = report.stations.map((s) => s.parity.posDeltaRaw);
  if (raw.every((v) => typeof v === "number" && v > 100)) {
    console.log(`\nnote: the live driver reports world units (raw delta ${Math.min(...raw)}–${Math.max(...raw)} m); the table's d pos is after the contract's worldFrame inverse.`);
  }
};

console.log(`\nlive ${route}  api window.${api}  head ${head.slice(0, 7)}  ${W}x${H}  gpu ${gpu}${software ? "  ** SOFTWARE RENDERER **" : ""}`);
console.log(`${report.stations.length} station(s) in ${time((Date.now() - started) / 1000)}${noise.length ? `, ${noise.length} console message(s)` : ""}`);

printStationTable();

console.log(`\n### b. beat boundaries`);
console.log(`\n| boundary | what | ref before -> at | live before -> at | band | cut |`);
console.log(`| --- | --- | --- | --- | --- | --- |`);
for (const b of report.boundaries) {
  const rb = `${b.ref.before.band}/${b.ref.before.pose} -> ${b.ref.at.band}/${b.ref.at.pose}`;
  const lb = `${b.live.before.band}/${b.live.before.pose} -> ${b.live.at.band}/${b.live.at.pose}`;
  const bandOk = b.ref.before.band === b.live.before.band && b.ref.at.band === b.live.at.band;
  const cutOk = b.ref.at.cut === b.live.at.cut;
  console.log(
    `| ${b.frame} | ${b.what} | ${rb} | ${lb} | ${bandOk ? "ok" : "**mismatch**"} | ${b.live.at.cut === null ? "unmeasured" : cutOk ? `ok (${b.live.at.cut ? "cut" : "no cut"})` : `**ref ${b.ref.at.cut} / live ${b.live.at.cut}**`} |`
  );
}
const boundary1669 = report.boundaries.find((b) => b.frame === 1669);
if (boundary1669) {
  const b = boundary1669;
  const claims = `the brief says this is not a cut; the reference sidecar flags cut=${b.ref.at.cut}; the live driver says cut=${b.live.at.cut}.`;
  console.log(`\n1669: ${claims} The camera moves ${round(Math.hypot(...(refAt(1669).pos.map((v, i) => v - refAt(1668).pos[i]))), 3)} m between frames 1668 and 1669 in the reference.`);
}
console.log(`\nreference band/cut changes (${report.referenceChanges.length}): ${report.referenceChanges.map((c) => `${c.frame} ${c.from}->${c.to}${c.cut ? " cut" : ""}`).join(", ")}`);

console.log(`\n### c. the sign (top third, lit band above Y' 128)`);
console.log(`\n| station | ref regions | ref bbox w x h (px) | ref centre x/y | world regions | world bbox w x h | world centre x/y | d w | d c x | d c y |`);
console.log(`| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
for (const s of report.stations) {
  const r = s.sign.ref;
  const w = s.sign.world;
  const cell = (m) => (m ? `${m.width} x ${m.height}` : "unmeasured");
  const centre = (m) => (m ? `${px(m.cx)} / ${px(m.cy)}` : "—");
  console.log(
    `| ${s.name}${s.supplemental ? " *" : ""} | ${r ? r.regions : "—"} | ${cell(r)} | ${centre(r)} | ${w ? w.regions : "—"} | ${cell(w)} | ${centre(w)} | ${r && w ? w.width - r.width : "—"} | ${r && w ? px(w.cx - r.cx) : "—"} | ${r && w ? px(w.cy - r.cy) : "—"} |`
  );
}

console.log(`\n### d. the street band (bottom half) and the warm-lit content in frame`);
console.log(`\n| station | ref mean/p95 luma | world mean/p95 luma | ref bright regions | world bright regions | ref not-void | world not-void |`);
console.log(`| --- | --- | --- | --- | --- | --- | --- |`);
for (const s of report.stations) {
  const r = s.street.ref;
  const w = s.street.world;
  console.log(
    `| ${s.name}${s.supplemental ? " *" : ""} | ${r.mean} / ${r.p95} | ${w.mean} / ${w.p95} | ${r.bright} | ${w.bright} | ${s.notVoid.ref} | ${s.notVoid.world} |`
  );
}
console.log(`\n| station | ref warm area (px / frac) | ref warm bbox x0,y0 - x1,y1 | world warm area | world warm bbox | d area |`);
console.log(`| --- | --- | --- | --- | --- | --- |`);
for (const s of report.stations) {
  const r = s.lit.ref;
  const w = s.lit.world;
  const box = (m) => (m.largest ? `${m.largest.x0},${m.largest.y0} - ${m.largest.x1},${m.largest.y1}` : "none");
  console.log(
    `| ${s.name}${s.supplemental ? " *" : ""} | ${r.area} / ${r.fraction} | ${box(r)} | ${w.area} / ${w.fraction} | ${box(w)} | ${r.area && w.area ? `${w.area - r.area} (${Math.round(((w.area - r.area) / r.area) * 100)}%)` : "—"} |`
  );
}

console.log(`\n### draw calls and fps`);
for (const s of report.stations) console.log(`  ${s.name.padEnd(10)} ${String(s.frame).padStart(4)}  calls ${s.calls ?? "—"}  fps ${s.fps ?? "—"}`);

if (report.unmeasured.length) {
  console.log(`\nunmeasured:`);
  for (const u of report.unmeasured) console.log(`  ${u}`);
}
if (noise.length) console.log(`\nconsole from the route (${noise.length}):\n${noise.slice(0, 8).join("\n")}`);
console.log(`\nreport ${out}/stations.json   diffs ${out}/station-<name>-<frame>-diff.png (ref | world | |d| x4)`);

await writeFile(join(root, out, "stations.json"), JSON.stringify(report, null, 1) + "\n");

if (software && !allowSoftware) {
  console.log(`\nFAIL  software renderer (${gpu}); this is not a capture. --allow-software to override.`);
  process.exit(2);
}
