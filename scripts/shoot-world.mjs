/**
 * Frame capture. Real GPU only: a software raster tells you nothing about how a
 * flat-value render reads, and it is 30x slower.
 *
 *   node scripts/shoot-world.mjs --out renders/frames --ks 0,0.3,0.5,0.75,1
 *   node scripts/shoot-world.mjs --look toon --edge post --out renders/alt
 *
 * Exits non-zero if the canvas never renders a frame, so a capture that quietly
 * photographed an empty page cannot become evidence.
 */
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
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

const base = argv.url || process.env.URL || "http://127.0.0.1:4322/";
const out = argv.out || "renders/frames";
const ks = (argv.ks || "0,0.3,0.5,0.75,1").split(",").map(Number);
const [w, h] = (argv.size || "1440x900").split("x").map(Number);
const look = argv.look || "banded";
const edge = argv.edge || "hull";
const wait = Number(argv.wait || 1600);

await mkdir(join(root, out), { recursive: true });

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (argv.headless === "1") args.push("--use-angle=d3d11", "--use-gl=angle", "--enable-unsafe-swiftshader");

const browser = await chromium.launch({ channel: "chrome", headless: argv.headless === "1", args });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

const url = `${base}${base.includes("?") ? "&" : "?"}look=${look}&edge=${edge}`;
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(1200);

const gpu = await page.evaluate(() => {
  const c = document.createElement("canvas").getContext("webgl2");
  const d = c && c.getExtension("WEBGL_debug_renderer_info");
  return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : "none";
});

let frames = 0;
for (let i = 0; i < 30; i += 1) {
  frames = Number(await page.evaluate(() => document.documentElement.dataset.frames || 0));
  if (frames > 8) break;
  await page.waitForTimeout(400);
}
if (frames === 0) {
  console.log(`FAIL  ${out}: the canvas never rendered (mode ${await page.evaluate(() => document.documentElement.dataset.mode)})`);
  console.log(errors.slice(0, 6).join("\n"));
  await browser.close();
  process.exit(1);
}

const rows = [];
for (const k of ks) {
  await page.evaluate((kk) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.round(max * kk));
  }, k);
  await page.waitForTimeout(wait);
  const state = await page.evaluate(() => ({
    alt: Number(document.getElementById("alt-value")?.textContent || 0),
    station: Number(document.documentElement.dataset.station || 0),
    panels: [...document.querySelectorAll(".station")].map((el) => Number(getComputedStyle(el).opacity))
  }));
  const name = `${out.replace(/^renders\//, "").replace(/\//g, "-")}-${String(k).replace(".", "p")}-${w}.png`;
  await page.screenshot({ path: join(root, out, `${String(k).replace(".", "p")}-${w}.png`) });
  rows.push({ k, ...state, file: name });
}

console.log(`gpu   ${gpu}`);
console.log(`mode  ${await page.evaluate(() => document.documentElement.dataset.mode)}  frames ${frames}`);
for (const row of rows) {
  console.log(
    `k ${row.k.toFixed(2)}  alt ${String(row.alt).padStart(4)} m  st ${row.station}  panels ${row.panels.map((p) => p.toFixed(2)).join("/")}  ${row.file}`
  );
}
if (errors.length) console.log(`\n${errors.length} console message(s):\n${errors.slice(0, 6).join("\n")}`);
await browser.close();
