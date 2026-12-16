/**
 * Capture the preview: every hero in the night frame at 1440, plus the contact
 * sheet. Run against the preview dev server:
 *
 *   npx vite preview? — no. `npx vite --config preview/vite.config.mjs`
 *   node preview/shoot.mjs --out <dir> --base http://127.0.0.1:5199
 *
 * The page reports `window.__shot` with the camera it actually used, so the
 * frames in the report carry their own numbers instead of my say-so.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

const OUT = path.resolve(argOf("out", "renders"));
const BASE = argOf("base", "http://127.0.0.1:5199");
const ONLY = argOf("only", "");
const SHEET = argOf("sheet", "landmarks");
const SHEET_ONLY = args.includes("--sheet-only");
/** Extra query params for every shot, e.g. --extra facade=0 */
const EXTRA = argOf("extra", "");
const W = 1440;
const H = 900;

const HEROES = [
  ["hero-mems", "MEMS", 600],
  ["hero-vocaview", "VOCAVIEW", 420],
  ["hero-vora", "VORA", 380],
  ["hero-offmenu", "OFFMENU", 300],
  ["hero-campuscompass", "CAMPUSCOMPASS", 240]
];

const shots = SHEET_ONLY ? [] : [
  { id: "orbit", query: "shot=orbit" },
  { id: "lattice-probe", query: "shot=probe" },
  { id: "compare-site-post", query: "shot=compare&heroes=0&shared=1" },
  { id: "compare-fixed-post", query: "shot=compare&heroes=0" },
  { id: "district-380", query: "shot=district" },
  ...HEROES.flatMap(([slug]) => [
    { id: `near-${slug}`, query: `shot=near&slug=${slug}` },
    { id: `read-${slug}`, query: `shot=read&slug=${slug}` },
    { id: `crown-${slug}`, query: `shot=crown&slug=${slug}` },
    { id: `whole-${slug}`, query: `shot=whole&slug=${slug}` }
  ])
].filter((s) => !ONLY || s.id.includes(ONLY));

await mkdir(OUT, { recursive: true });

// The machine's own Chrome: its bundled WebGL is what the site is judged in,
// and the pinned playwright build is not installed here.
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--disable-gpu-sandbox",
    "--hide-scrollbars"
  ]
});
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on("pageerror", (e) => console.error("pageerror:", e.message));
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") console.error(`console.${m.type()}:`, m.text());
});

const manifest = [];
for (const shot of shots) {
  const url = `${BASE}/preview/index.html?${shot.query}${EXTRA ? `&${EXTRA}` : ""}`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__ready === true || window.__error, null, { timeout: 180000 });
  const err = await page.evaluate(() => window.__error ?? null);
  if (err) {
    console.error(shot.id, "FAILED\n" + err);
    continue;
  }
  const meta = await page.evaluate(() => window.__shot);
  await page.evaluate(() => {
    const hud = document.getElementById("hud");
    if (hud) hud.remove();
  });
  const file = path.join(OUT, `${shot.id}.png`);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: W, height: H } });
  manifest.push({ id: shot.id, file, ...meta });
  console.log(shot.id, "->", path.basename(file), `${meta.pitchDeg ?? "?"}deg`, `${meta.masses} masses`);
}

// The contact sheet: the six reading frames on one page, drawn in the same
// browser so there is no image library in the pipeline.
if (!ONLY) {
  const tiles = SHEET === "near"
    ? HEROES.map(([slug, name, h]) => [`near-${slug}`, `${name} · ${h} m · the 47 m station`])
    : [
        ["district-380", "district · 380 m station · 5 heroes, one field"],
        ...HEROES.map(([slug, name, h]) => [`whole-${slug}`, `${name} · ${h} m · landmark read`])
      ];
  const images = [];
  for (const [id, label] of tiles) {
    const b64 = await readFile(path.join(OUT, `${id}.png`)).then((b) => b.toString("base64"));
    images.push({ id, label, src: `data:image/png;base64,${b64}` });
  }
  const sheet = await context.newPage();
  await sheet.setViewportSize({ width: W, height: 700 });
  await sheet.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    :root { color-scheme: dark; }
    body { margin: 0; background: #05060f; font-family: "Consolas", monospace; }
    .wrap { padding: 14px; }
    .grid { display: grid; grid-template-columns: repeat(3, 464px); gap: 8px; }
    figure { margin: 0; }
    img { width: 464px; height: 289px; display: block; }
    figcaption { color: #ffc24a; font-size: 11px; letter-spacing: .1em; text-transform: uppercase; padding: 5px 2px 0; }
    .head { color: #fff4dc; font-size: 12px; letter-spacing: .16em; text-transform: uppercase; padding: 0 2px 10px; }
  </style></head><body><div class="wrap">
    <div class="head">memscan — hero models in the night frame · 1440 stills, scaled 1:3</div>
    <div class="grid">${images
      .map((i) => `<figure><img src="${i.src}"><figcaption>${i.label}</figcaption></figure>`)
      .join("")}</div>
  </div></body></html>`);
  await sheet.waitForTimeout(600);
  const sheetFile = path.join(OUT, SHEET === "near" ? "contact-sheet-near.png" : "contact-sheet.png");
  await sheet.screenshot({ path: sheetFile, clip: { x: 0, y: 0, width: W, height: 700 } });
  console.log(path.basename(sheetFile), "->");
}

await writeFile(path.join(OUT, "shots.json"), JSON.stringify(manifest, null, 2));
await browser.close();
