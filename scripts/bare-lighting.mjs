/**
 * Is the grey box readable, or just grey?
 *
 * A debug scene lit for mood is a debug scene nobody can see through. The question
 * this answers is the only one the lighting has to pass: how much of each frame is
 * so dark that nothing in it can be read, and does the figure stand out from what is
 * behind him.
 *
 * Two numbers, both stated so they can be argued with:
 *
 *   - **dark share.** The percentage of pixels below 10% grey (sRGB value 26). The
 *     bar is that no frame of the film puts more than 60% of its pixels there.
 *   - **figure contrast.** Inside a box around his projected position, the 15th
 *     percentile of luminance against the 85th, as a WCAG ratio. The bar is 3:1 at
 *     the roof, in the fall and at the street.
 *
 *   node scripts/bare-lighting.mjs --route="/cutscene?bare=1" --out=renders/MEMS-21/light
 *
 *   --url      dev server root        http://127.0.0.1:4356
 *   --route    path                   /cutscene?bare=1
 *   --frames   frames to measure      156,545,900,1537,1824
 *   --out      directory for stills   renders/MEMS-21/light
 *   --size     viewport               1440x900
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = (() => {
  const out = {};
  for (const arg of process.argv.slice(2)) {
    const [k, v] = arg.replace(/^--/, "").split("=");
    out[k] = v === undefined ? "1" : v;
  }
  return out;
})();

const base = (argv.url || process.env.URL || "http://127.0.0.1:4356").replace(/\/$/, "");
const route = argv.route || "/cutscene?bare=1";
const out = resolve(root, argv.out || "renders/MEMS-21/light");
const [W, H] = (argv.size || "1440x900").split("x").map(Number);
const frames = (argv.frames || "156,545,900,1537,1824").split(",").map(Number);

/* Same transform as `frame.ts`: STREET 170, ORIGIN_Z −1309, SET_SCALE = 1.7*70/380. */
const STREET = 170;
const ORIGIN_Z = -1309;
const S = (1.7 * 70) / 380;
const toWorld = (p) => [p[0] * S, (STREET + p[1]) * S, ORIGIN_Z + p[2] * S];

const MEASURE = String.raw`
window.__light = async function (b64, meta) {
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

  // sRGB value 26 is 10% grey; "so dark nothing in it can be read" is below it.
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  let dark = 0, total = 0;
  const hist = new Array(10).fill(0);
  const lums = new Float32Array(W * H);
  for (let p = 0; p < W * H; p += 1) {
    const i = p * 4;
    const y = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    lums[p] = y;
    if (y < 26) dark += 1;
    total += 1;
    hist[Math.min(9, Math.floor(y / 25.6))] += 1;
  }

  // The figure: inside his projected box, his own value against what is behind it.
  // A percentile spread over the whole box is the wrong measure — he covers under a
  // tenth of it in the fall — so split the box at 60% of its median and take the
  // dark side as him.
  let fig = null;
  if (meta.box) {
    const { x0, x1, y0, y1 } = meta.box;
    const inside = [];
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y += 1) {
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 1) inside.push(lums[y * W + x]);
    }
    if (inside.length > 400) {
      const sorted = Float32Array.from(inside).sort();
      const pick = (q) => sorted[Math.floor(q * (sorted.length - 1))];
      const median = pick(0.5);
      const cut = 0.6 * median;
      const body = inside.filter((v) => v < cut);
      const ground = inside.filter((v) => v >= cut);
      if (body.length > 200 && ground.length > 200) {
        const med = (arr) => {
          const a = Float32Array.from(arr).sort();
          return a[Math.floor(0.5 * (a.length - 1))];
        };
        const lo = med(body), hi = med(ground);
        const ratio = (lin(hi) + 0.05) / (lin(lo) + 0.05);
        fig = {
          figGrey: Math.round(lo),
          bgGrey: Math.round(hi),
          ratio: Math.round(ratio * 100) / 100,
          share: Math.round((100 * body.length) / inside.length)
        };
      }
    }
  }
  return { darkPct: (100 * dark) / total, hist: hist.map((n) => Math.round((100 * n) / total)), fig };
};
`;

const basis = (rot) => {
  const [rx, ry, rz] = rot;
  const ca = Math.cos(rx), sa = Math.sin(rx);
  const cb = Math.cos(ry), sb = Math.sin(ry);
  const cc = Math.cos(rz), sc = Math.sin(rz);
  return {
    right: [cb * cc, ca * sc + sa * sb * cc, sa * sc - ca * sb * cc],
    up: [-cb * sc, ca * cc - sa * sb * sc, sa * cc + ca * sb * sc],
    fwd: [-sb, -sa * cb, -ca * cb]
  };
};

const boxOf = (row) => {
  if (!row.body || !row.rot) return null;
  const b = toWorld(row.body);
  const { right, up, fwd } = basis(row.rot);
  const tanV = Math.tan(((row.fov ?? 50) / 2) * Math.PI / 180);
  const tanH = tanV * (W / H);
  const project = (p) => {
    const d = [p[0] - row.pos[0], p[1] - row.pos[1], p[2] - row.pos[2]];
    const z = d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2];
    if (z <= 0.05) return null;
    return [
      (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / z / tanH,
      (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z / tanV,
      z
    ];
  };
  const feet = project(b);
  const head = project([b[0], b[1] + 1.8 * S, b[2]]);
  if (!feet || !head) return null;
  const cx = (feet[0] + 1) * 0.5 * W;
  const yTop = (1 - head[1]) * 0.5 * H;
  const yBot = (1 - feet[1]) * 0.5 * H;
  const halfW = Math.max(18, Math.abs(yBot - yTop) * 0.75);
  return {
    x0: Math.round(cx - halfW),
    x1: Math.round(cx + halfW),
    y0: Math.round(Math.min(yTop, yBot) - halfW * 0.2),
    y1: Math.round(Math.max(yTop, yBot) + halfW * 0.2)
  };
};

await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=d3d11", "--use-gl=angle"] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.goto(`${base}${route}`, { waitUntil: "load" });
await page.waitForFunction(() => Boolean(window.__cutscene?.ready), null, { timeout: 60000 });

const analyser = await browser.newPage();
await analyser.setContent("<html><body></body></html>");
await analyser.evaluate(MEASURE);

const rows = [];
let cursor = 0;
for (const frame of [...frames].sort((a, b) => a - b)) {
  await page.evaluate(
    async ({ from, to }) => {
      for (let f = from; f <= to; f += 1) {
        window.__cutscene.step((f - 1) / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    { from: cursor + 1, to: frame }
  );
  cursor = frame;
  const live = await page.evaluate(() => window.__cutscene.telemetry());
  const file = `light-${String(frame).padStart(4, "0")}.png`;
  const shot = await page.screenshot({ path: join(out, file), type: "png" });
  const res = await analyser.evaluate(
    async ({ b64, meta }) => window.__light(b64, meta),
    { b64: shot.toString("base64"), meta: { box: boxOf({ ...live, rot: live.rot }) } }
  );
  const row = { frame, band: live.band, pose: live.pose, file, ...res };
  rows.push(row);
  console.log(
    `${String(frame).padStart(4)}  ${(row.band ?? "?")}/${row.pose ?? "?"}  dark ${row.darkPct.toFixed(1)}%  ` +
      `hist ${row.hist.join("/")}  ` +
      (row.fig ? `figure ${row.fig.figGrey} vs ${row.fig.bgGrey} = ${row.fig.ratio}:1 (${row.fig.share}% of box)` : "no figure in shot")
  );
}
await writeFile(join(out, "lighting.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
await browser.close();
