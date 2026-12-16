/**
 * The scroll sweep contact sheet, and the panel gate that goes with it.
 *
 *   node scripts/sheet.mjs            # 1440x900, every 5% of the scroll
 *   node scripts/sheet.mjs --w 390    # phones
 *
 * Two rules, both automated, both from one frame per 5% of the scroll:
 *   no frame may show two panels above 5% opacity;
 *   no settled panel may sit below 92% opacity.
 * The sheet itself is the evidence: 21 frames tiled into one image, so a
 * regression is visible in a single glance rather than in a log.
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const base = process.env.URL || "http://127.0.0.1:4325/";
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "1"];
  })
);
const width = Number(args.w || 1440);
const height = Number(args.h || (width === 390 ? 844 : 900));
const outDir = join(root, "renders", width === 390 ? "sheet-mobile" : "sheet");
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1"]
});
const page = await browser.newPage({
  viewport: { width, height },
  deviceScaleFactor: 1,
  isMobile: width === 390,
  hasTouch: width === 390
});
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(base, { waitUntil: "load" });
await page.waitForTimeout(1200);

// A frame counter, so a sweep on a dead canvas cannot pass.
let frames = 0;
for (let i = 0; i < 30; i += 1) {
  frames = Number(await page.evaluate(() => document.documentElement.dataset.frames || 0));
  if (frames > 8) break;
  await page.waitForTimeout(400);
}
if (frames === 0) {
  console.log(`FAIL  sheet: the canvas never rendered in ${await page.evaluate(() => document.documentElement.dataset.mode)} mode`);
  console.log(errors.slice(0, 5).join("\n"));
  await browser.close();
  process.exit(1);
}

const shots = [];
const rows = [];
for (let step = 0; step <= 20; step += 1) {
  const k = step / 20;
  await page.evaluate((kk) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.round(max * kk));
  }, k);
  await page.waitForTimeout(700);
  const state = await page.evaluate(() => ({
    alt: Number(document.getElementById("alt-value")?.textContent || 0),
    panels: [...document.querySelectorAll(".station")].map((el) => Number(getComputedStyle(el).opacity))
  }));
  const file = join(outDir, `${String(step).padStart(2, "0")}.png`);
  await page.screenshot({ path: file });
  shots.push(file);
  rows.push({ k, ...state });
}
await browser.close();

// Tile the frames into one contact sheet, in the page, so no image dependency.
const tileBrowser = await chromium.launch({ channel: "chrome", headless: true });
const tilePage = await tileBrowser.newPage({ viewport: { width: 1600, height: 1000 } });
await tilePage.setContent("<!doctype html><html><body></body></html>");
const files = [];
for (const file of shots) {
  const { readFile } = await import("node:fs/promises");
  files.push((await readFile(file)).toString("base64"));
}
const sheet = await tilePage.evaluate(async (list) => {
  const cols = 7;
  const cw = 228;
  const ch = Math.round((cw * 900) / 1440);
  const rowsN = Math.ceil(list.length / cols);
  const c = document.createElement("canvas");
  c.width = cols * cw;
  c.height = rowsN * (ch + 16);
  const x = c.getContext("2d");
  x.fillStyle = "#05020A";
  x.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < list.length; i += 1) {
    const img = new Image();
    img.src = `data:image/png;base64,${list[i]}`;
    await img.decode();
    const px = (i % cols) * cw;
    const py = Math.floor(i / cols) * (ch + 16);
    x.drawImage(img, px, py, cw, ch);
    x.fillStyle = "#FCEE0A";
    x.font = "700 11px monospace";
    x.fillText(`${(i * 5).toString().padStart(2, "0")}%`, px + 4, py + ch + 12);
  }
  return c.toDataURL("image/png");
}, files);
const sheetPath = join(root, "renders", width === 390 ? "contact-mobile.png" : "contact.png");
await writeFile(sheetPath, Buffer.from(sheet.split(",")[1], "base64"));
await tileBrowser.close();

const fail = [];
for (const row of rows) {
  const shown = row.panels.filter((o) => o > 0.05).length;
  if (shown > 1) fail.push(`${row.k.toFixed(2)} (${row.alt} m): ${shown} panels above 5% — ${row.panels.map((o) => o.toFixed(2)).join(", ")}`);
}
for (const edge of [rows[0], rows[rows.length - 1]]) {
  const best = Math.max(...edge.panels);
  if (best < 0.92) fail.push(`${edge.k.toFixed(2)} (${edge.alt} m): settled panel at ${(best * 100).toFixed(0)}%`);
}

console.log(`scroll  alt     panels`);
for (const row of rows) {
  console.log(`${row.k.toFixed(2)}  ${String(row.alt).padStart(5)}   ${row.panels.map((o) => o.toFixed(2)).join("  ")}`);
}
console.log(`\nsheet  renders/${width === 390 ? "contact-mobile.png" : "contact.png"}`);
if (errors.length) console.log(`${errors.length} console message(s): ${errors.slice(0, 4).join(" | ")}`);

if (fail.length) {
  console.log(`FAIL  panels: ${fail.length} frame(s) broke the one-at-a-time rule`);
  for (const line of fail) console.log(`  ${line}`);
  process.exit(1);
}
console.log("PASS  panels: one at a time through the whole descent, settled frames at 92%+");
