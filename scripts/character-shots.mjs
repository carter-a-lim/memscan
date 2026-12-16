/**
 * Capture the figure on the grey set, through the site's own ink and halftone.
 *
 *   node scripts/character-shots.mjs [--base http://127.0.0.1:4321]
 *
 * The Blender harvester judges the motion. This one judges the *register*: it
 * drives the real renderer, at 1440x900, so ink coverage and dot period can be
 * measured off the pixels the site would actually draw. It loads the page fresh
 * for every frame — a pinned capture off a reused page is the trap MEMS-17
 * recorded, where the harness reported a pose from two builds ago.
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const base = (() => {
  const i = args.indexOf("--base");
  return i >= 0 ? args[i + 1] : "http://127.0.0.1:4321";
})();

const OUT = path.join(process.cwd(), "renders", "MEMS-19");
mkdirSync(OUT, { recursive: true });

const SHOTS = [
  ["stand", 0.4, 2.9],
  ["run", 0.0, 3.4],
  ["run", 0.25, 3.4],
  ["jump", 0.33, 3.6],
  ["star", 0.0, 4.6],
  ["splat", 0.17, 4.6],
  ["standup", 0.42, 3.6],
  // A close one on the wrist, for the panel and the projection.
  ["stand", 0.6, 1.5]
];

const consoleErrors = [];

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"]
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
page.on("console", (message) => {
  if (message.type() === "error" || /INVALID|not valid|THREE/i.test(message.text())) {
    consoleErrors.push(message.text().slice(0, 300));
  }
});
page.on("pageerror", (error) => consoleErrors.push(error.message.slice(0, 300)));
const reports = [];

for (const [clip, t, dist] of SHOTS) {
  const url = `${base}/character?clip=${clip}&t=${t}&dist=${dist}`;
  await page.goto(url, { waitUntil: "networkidle" });
  // Astro's dev toolbar is a rounded pill with four icons at the bottom of the
  // frame. It is development chrome, and evidence with development chrome in it
  // cannot be shown to a person or compared against another build. Hiding it
  // here rather than in the astro config keeps the fix where the defect is: this
  // harness. Capturing the built dist through `astro preview` avoids it
  // entirely, which is what the run in the report does.
  await page.addStyleTag({ content: "astro-dev-toolbar,.character-hud{display:none!important}" });
  // The GLB is 108 KiB and Meshopt-decoded; wait for a mesh to exist rather
  // than for a timer, then give the first frames of the mixer somewhere to go.
  await page.waitForFunction(() => {
    const canvas = document.querySelector("canvas");
    return Boolean(canvas && canvas.width > 100);
  }, { timeout: 20000 });
  await page.waitForTimeout(900);
  const file = path.join(OUT, `ink-${clip}-${String(t).replace(".", "p")}.png`);
  await page.screenshot({ path: file });
  reports.push(`${path.basename(file)} ${clip} t=${t} d=${dist}`);
}

const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await browser.close();
console.log(reports.join("\n"));
if (errors.length) console.log("page errors:", errors.join(" | "));
