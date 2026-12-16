/**
 * The angle a wall's horizontal band makes *on screen*, measured not argued.
 *
 * World-horizontal is not screen-horizontal. A camera pitched and yawed off the
 * wall's normal sends every world-horizontal line to a vanishing point that sits
 * off the frame's centre lines, so the belts converge and a band reads as a
 * diagonal. The trajectory can be two degrees off vertical and the picture can
 * still say "sliding sideways", because the only strong reference line in the
 * frame is the band — and the band is what the eye believes.
 *
 * So: step to named fall frames, photograph each at master size, threshold the
 * sodium, separate the belts as components, regress each one's centre line
 * column by column. The reported angle is degrees above screen-horizontal,
 * positive when the right end is higher, and it is reported per belt and per
 * frame: a stable sign across all of them is one fault, not seven.
 *
 * For attribution the same run projects the vanishing point of the world +x axis
 * for that frame's own camera. A belt's line must pass through it. If the
 * measured angle equals that prediction to within a tenth of a degree, the tilt
 * is pure aim geometry — no roll, no rotated plane, nothing wrong with the wall —
 * and the fix is the aim, not a counter-roll. If it does not, the leftover is the
 * part only roll or the grid could explain.
 *
 *   node scripts/band-angle.mjs --route="/cutscene?bare=1" --out=renders/MEMS-21/angle \
 *     --frames=615,750,900,1050,1200,1350,1537,1824 --size=1440x900
 *
 *   --url      dev server root          http://127.0.0.1:4356
 *   --route    path, query included     /cutscene?bare=1
 *   --api      window key override      __cutscene
 *   --frames   frames to photograph     615,750,...
 *   --measure  frames to fit belts on   (default: after the fall cut, before the crash)
 *   --wall     z of the belt's face, for the unprojection check  141.5 + 0.6
 *   --out      directory                renders/MEMS-21/angle
 *   --size     master size              1440x900
 *   --headless 0 to watch               1
 *
 * Frames are stepped in order from 1, because the driver keeps operator-drift
 * state between frames: a frame stepped to directly is not the film's frame.
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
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

const base = (argv.url || process.env.URL || "http://127.0.0.1:4356").replace(/\/$/, "");
const route = argv.route || "/cutscene?bare=1";
const api = argv.api || "__cutscene";
const out = resolve(root, argv.out || "renders/MEMS-21/angle");
const frames = (argv.frames || "615,750,900,1050,1200,1350,1537,1824").split(",").map(Number);
const [W, H] = (argv.size || "1440x900").split("x").map(Number);
const FPS = 60;
const headless = argv.headless !== "0";
const FALL_CUT = 615;
const CRASH_CUT = 1393;
const measureSet = new Set(
  argv.measure
    ? argv.measure.split(",").map(Number)
    : frames.filter((f) => f >= FALL_CUT && f < CRASH_CUT)
);

await mkdir(out, { recursive: true });

/* ------------------------------------------------------------------ analysis */

/**
 * One photograph in, one angle series out.
 *
 * `lit` is sodium: strong red, a green channel with weight, no blue to speak of.
 * The wall's own tones are indigo and plum, so the threshold has nothing between
 * it and the belts — which is why this reads on the bare tier and the same fit
 * would have to be rewritten to be pointed at the dressed film.
 *
 * A belt is one connected component. The centre line is the mean y of the
 * component's own pixels in each column, regressed over the frame: that is what
 * the eye follows, and fitting the two halves separately says whether the belt
 * converges (aim) or is simply rotated (roll).
 */
const FIT = String.raw`
window.__fit = async function (b64, meta) {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) buf[i] = bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([buf], { type: "image/png" }));
  const W = bmp.width, H = bmp.height;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0);
  const px = cx.getImageData(0, 0, W, H).data;

  const lit = new Uint8Array(W * H);
  let litCount = 0;
  for (let p = 0; p < W * H; p += 1) {
    const i = p * 4;
    if (px[i] >= 110 && px[i] - px[i + 2] >= 45 && px[i + 1] >= 60) { lit[p] = 1; litCount += 1; }
  }

  // Four-connected components, iterative: each belt is one component.
  const label = new Int32Array(W * H).fill(-1);
  const comps = [];
  const stack = [];
  for (let start = 0; start < W * H; start += 1) {
    if (!lit[start] || label[start] >= 0) continue;
    const id = comps.length;
    const pix = [];
    stack.length = 0;
    stack.push(start);
    label[start] = id;
    let minx = W, maxx = -1, miny = H, maxy = -1;
    while (stack.length) {
      const p = stack.pop();
      pix.push(p);
      const y = (p / W) | 0, x = p - y * W;
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (y < miny) miny = y;
      if (y > maxy) maxy = y;
      if (x > 0 && lit[p - 1] && label[p - 1] < 0) { label[p - 1] = id; stack.push(p - 1); }
      if (x < W - 1 && lit[p + 1] && label[p + 1] < 0) { label[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && lit[p - W] && label[p - W] < 0) { label[p - W] = id; stack.push(p - W); }
      if (y < H - 1 && lit[p + W] && label[p + W] < 0) { label[p + W] = id; stack.push(p + W); }
    }
    comps.push({ id, pix, minx, maxx, miny, maxy });
  }

  const regress = (pts) => {
    const n = pts.length;
    if (n < 8) return null;
    let mx = 0, my = 0;
    for (const [x, y] of pts) { mx += x; my += y; }
    mx /= n; my /= n;
    let sxx = 0, sxy = 0, syy = 0;
    for (const [x, y] of pts) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
    if (sxx <= 0) return null;
    const b = sxy / sxx;
    let rms = 0;
    for (const [x, y] of pts) rms += (y - (my + b * (x - mx))) ** 2;
    return {
      n, mx, my, slope: b,
      // Image y grows downward: a belt whose right end is higher has b < 0.
      deg: Math.atan(-b) * 180 / Math.PI,
      rms: Math.sqrt(rms / n),
      r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 1,
      x0: Math.min(...pts.map((p) => p[0])),
      x1: Math.max(...pts.map((p) => p[0]))
    };
  };

  const belts = [];
  for (const c of comps) {
    if (c.pix.length < 400) continue;
    if (c.maxx - c.minx < 0.3 * W) continue;
    const sum = new Float64Array(W);
    const cnt = new Int32Array(W);
    for (const p of c.pix) {
      const y = (p / W) | 0, x = p - y * W;
      sum[x] += y; cnt[x] += 1;
    }
    const cols = [];
    for (let x = 0; x < W; x += 1) if (cnt[x]) cols.push([x, sum[x] / cnt[x]]);
    if (cols.length < 40) continue;
    const all = regress(cols);
    if (!all) continue;
    const mid = (c.minx + c.maxx) / 2;
    const left = regress(cols.filter((p) => p[0] < mid));
    const right = regress(cols.filter((p) => p[0] >= mid));
    belts.push({
      px: c.pix.length,
      x0: c.minx, x1: c.maxx, y0: c.miny, y1: c.maxy,
      deg: all.deg, rms: all.rms, r2: all.r2, yMid: all.my, xMid: all.mx,
      degLeft: left ? left.deg : null,
      degRight: right ? right.deg : null
    });
  }
  belts.sort((a, b) => a.yMid - b.yMid);

  // Every near-horizontal edge in the frame, found as a line rather than a belt:
  // the bare tier's level references are flat tone steps (a storey band, the foot
  // of the face where it meets the street) and they are not sodium. A coarse
  // Hough over slopes of +/-20 deg, then one least-squares refit on the inliers.
  const lum = new Float32Array(W * H);
  for (let p = 0; p < W * H; p += 1) {
    const i = p * 4;
    lum[p] = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  }
  const pts = [];
  for (let x = 0; x < W; x += 3) {
    for (let y = 6; y < H - 6; y += 1) {
      const g = Math.abs(lum[(y + 3) * W + x] - lum[(y - 3) * W + x]);
      if (g > 6) pts.push([x, y, g]);
    }
  }
  const buckets = new Map();
  for (const [x, y, g] of pts) {
    for (let d = -20; d <= 20; d += 0.5) {
      const m = Math.tan((d * Math.PI) / 180);
      const b = y - m * x;
      const key = d + ":" + Math.round(b / 4);
      const cur = buckets.get(key);
      if (cur) {
        cur.n += 1;
        cur.w += g;
        cur.d = d;
        cur.b = Math.round(b / 4) * 4;
      } else {
        buckets.set(key, { n: 1, w: g, d, b: Math.round(b / 12) * 12 });
      }
    }
  }
  const edges = [...buckets.values()]
    .sort((a, b) => b.w - a.w)
    .slice(0, 6)
    .map((c) => {
      const m = Math.tan((c.d * Math.PI) / 180);
      const near = pts.filter(([x, y]) => Math.abs(y - (c.b + m * x)) < 6);
      if (near.length < 0.3 * (W / 3)) return null;
      // Least squares on the inliers, weighted by nothing: a flat band is a step.
      let sx = 0, sy = 0;
      for (const [x, y] of near) { sx += x; sy += y; }
      const mx = sx / near.length, my = sy / near.length;
      let sxx = 0, sxy = 0, rms = 0;
      for (const [x, y] of near) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); }
      const slope = sxy / sxx;
      for (const [x, y] of near) rms += (y - (my + slope * (x - mx))) ** 2;
      return {
        deg: Math.atan(-slope) * 180 / Math.PI,
        support: near.length,
        w: c.w,
        rms: Math.sqrt(rms / near.length),
        yMid: my
      };
    })
    .filter(Boolean);

  // Where the world +x axis vanishes for this camera: every world-horizontal line
  // passes through it, so the angle a belt *must* have on screen is the angle
  // between the belt's own screen point and that point. The basis comes from the
  // camera's own euler, not from its position and look point: the camera object
  // sits under a translated parent, so those two are in different frames and a
  // position-look subtraction silently measures a yaw of 180 degrees.
  const fov = meta.fov;
  const [rx, ry, rz] = meta.rot;
  const ca = Math.cos(rx), sa = Math.sin(rx);
  const cb = Math.cos(ry), sb = Math.sin(ry);
  const cc = Math.cos(rz), sc = Math.sin(rz);
  // three's Euler 'XYZ': M = Rx Ry Rz, columns are the camera's axes in world.
  const m00 = cb * cc, m01 = -cb * sc, m02 = sb;
  const m10 = ca * sc + sa * sb * cc, m11 = ca * cc - sa * sb * sc, m12 = -sa * cb;
  const m20 = sa * sc - ca * sb * cc, m21 = sa * cc + ca * sb * sc, m22 = ca * cb;
  const rt = [m00, m10, m20];
  const up = [m01, m11, m21];
  const fw = [-m02, -m12, -m22];
  const tanV = Math.tan((fov / 2) * Math.PI / 180);
  const aspect = W / H;
  const fd = fw[0];
  // Aim square to the face and the +x vanishing point goes to infinity: every
  // world-horizontal line is level by construction, whatever the pitch is. That
  // is the fixed point this whole file is pointed at, so it is reported as zero
  // rather than as an arctangent of half a billion pixels.
  const infinite = Math.abs(fd) < 1e-4;
  let vp = null;
  if (!infinite) {
    const X = rt[0] / fd, Y = up[0] / fd;
    vp = [W / 2 + (X / (tanV * aspect)) * (W / 2), H / 2 - (Y / tanV) * (H / 2)];
  }
  for (const b of belts) {
    const raw = infinite ? 0 : Math.atan2(-(vp[1] - b.yMid), vp[0] - b.xMid) * 180 / Math.PI;
    // A vanishing point half a million pixels out gives an arctangent that is
    // correct and unreadable; fold it back to the near-horizontal branch.
    b.predDeg = ((raw + 90) % 180 + 180) % 180 - 90;
    b.residual = b.deg - b.predDeg;
  }
  // And the other axis: where a world-vertical line ends up, because the figure
  // stands on it. A pitched camera converges verticals towards a point above the
  // frame's centre, which is why the edges lean and the middle does not.
  const vpVertY = Math.abs(fw[1]) > 1e-6 ? H / 2 - ((up[1] / fw[1]) / tanV) * (H / 2) : null;
  const vertTilt = (sx) =>
    vpVertY === null ? 0 : Math.atan2(-(vpVertY - H / 2), W / 2 - sx) * 180 / Math.PI + 90;
  const yaw = Math.atan2(fw[0], -fw[2]) * 180 / Math.PI;
  const pitch = Math.asin(Math.max(-1, Math.min(1, fw[1]))) * 180 / Math.PI;

  return {
    W, H, litPct: (100 * litCount) / (W * H), belts, edges, vp, yaw, pitch, infinite,
    vertDeg: { centre: vertTilt(W / 2), left: vertTilt(0), right: vertTilt(W) }
  };
};
`;

/* ------------------------------------------------------------------- capture */

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (headless) args.push("--use-angle=d3d11", "--use-gl=angle");
const browser = await chromium.launch({ channel: "chrome", headless, args });
const t0 = Date.now();

const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const noise = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") noise.push(m.text()); });
page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));
await page.goto(`${base}${route}`, { waitUntil: "load" });
await page.waitForFunction((k) => Boolean(window[k]?.ready), api, { timeout: 60000 });
await page
  .waitForFunction((k) => Number((typeof window[k].fps === "function" ? window[k].fps() : window[k].fps) ?? 0) > 0, api, { timeout: 8000 })
  .catch(() => undefined);

const analyser = await browser.newPage();
await analyser.setContent("<html><body></body></html>");
await analyser.evaluate(FIT);

const rows = [];
let cursor = 0;
for (const frame of [...frames].sort((a, b) => a - b)) {
  await page.evaluate(
    async ({ key, from, to }) => {
      for (let f = from; f <= to; f += 1) {
        window[key].step((f - 1) / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    { key: api, from: cursor + 1, to: frame }
  );
  cursor = frame;

  const live = await page.evaluate((key) => {
    const s = window[key];
    const fn = (v) => (typeof v === "function" ? v() : v);
    return fn(s.telemetry) ?? {};
  }, api);

  const file = `band-${String(frame).padStart(4, "0")}.png`;
  const shot = await page.screenshot({ path: join(out, file), type: "png" });
  const row = {
    frame,
    t: Number(live.t ?? (frame - 1) / FPS),
    band: live.band ?? null,
    pose: live.pose ?? null,
    pos: live.pos ?? null,
    rot: live.rot ?? null,
    look: live.look ?? null,
    body: live.body ?? null,
    file,
    measured: measureSet.has(frame)
  };

  if (measureSet.has(frame) && live.rot) {
    const res = await analyser.evaluate(
      async ({ b64, meta }) => window.__fit(b64, meta),
      { b64: shot.toString("base64"), meta: { rot: live.rot, fov: live.fov ?? 50 } }
    );
    const degs = res.belts.map((b) => b.deg).sort((a, b) => a - b);
    const resids = res.belts.map((b) => b.residual).filter((v) => v !== null).sort((a, b) => a - b);
    const median = (v) => (v.length ? v[Math.floor(v.length / 2)] : null);
    Object.assign(row, {
      litPct: res.litPct,
      yawDeg: res.yaw,
      pitchDeg: res.pitch,
      vp: res.vp,
      vpInfinite: res.infinite,
      vertDeg: res.vertDeg,
      belts: res.belts,
      edges: res.edges,
      beltCount: res.belts.length,
      medianDeg: median(degs),
      minDeg: degs[0] ?? null,
      maxDeg: degs[degs.length - 1] ?? null,
      medianResidual: median(resids)
    });
  }

  rows.push(row);
  const angles = row.belts ? row.belts.map((b) => b.deg.toFixed(2)).join(" ") : "";
  const ed = row.edges && row.edges.length
    ? row.edges.slice(0, 3).map((e) => `${e.deg.toFixed(2)}/${e.support}`).join(" ")
    : "";
  console.log(
    `${String(frame).padStart(4)}  ${(row.band ?? "?")}/${row.pose ?? "?"}  ` +
      (row.measured && row.beltCount
        ? `${String(row.beltCount).padStart(2)} belts ${angles}  median ${row.medianDeg.toFixed(2)} deg  ` +
          `aim predicts ${(row.medianDeg - row.medianResidual).toFixed(2)}${row.vpInfinite ? " (vp at infinity)" : ""}  ` +
          `yaw ${row.yawDeg.toFixed(1)}  pitch ${row.pitchDeg.toFixed(1)}  edges ${ed}`
        : row.measured ? `no belts  edges ${ed}` : "still")
  );
}

await writeFile(join(out, "band-angle.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
console.log(`\n${rows.length} frames, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${out}`);
if (noise.length) console.log(`console  ${noise.length}: ${noise[0]}`);
await browser.close();
