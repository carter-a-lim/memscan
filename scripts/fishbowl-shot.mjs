/**
 * A fishbowl frame, photographed after the towers are actually in the scene.
 *
 * `scripts/shoot-cutscene.mjs` screenshots as soon as the driver answers, and
 * the heroes arrive on an idle callback afterwards — at low fps that is a frame
 * with no towers in it, which reads as "the towers do not draw". This waits for
 * `window.__heroes.ready`, which `HeroModels` sets once the five meshes are
 * baked, and for the draw-call count to settle before stepping.
 *
 *   node scripts/fishbowl-shot.mjs --url=http://127.0.0.1:4331 --out=../shots --frames=1739
 */
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const argv = {};
for (const a of process.argv.slice(2)) {
  const raw = a.replace(/^--/, "");
  const at = raw.indexOf("=");
  if (at < 0) argv[raw] = "1";
  else argv[raw.slice(0, at)] = raw.slice(at + 1);
}
const base = (argv.url || "http://127.0.0.1:4331").replace(/\/$/, "");
const route = argv.route || "/cutscene";
const out = argv.out || "../fishbowl-shots/shot";
const frames = (argv.frames || "1739").split(",").map(Number);
const query = argv.query ? `?${argv.query}` : "";
const [w, h] = (argv.size || "1440x900").split("x").map(Number);

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1", "--use-angle=d3d11", "--use-gl=angle"]
});
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const noise = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text().slice(0, 180)}`);
});
page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));

await page.goto(`${base}${route}${query}`, { waitUntil: "load" });
const ready = await page
  .waitForFunction(() => window.__cutscene?.ready === true, null, { timeout: 60000 })
  .then(() => true)
  .catch(() => false);
if (!ready) {
  console.log("FAIL the driver never reported ready");
  console.log(noise.slice(0, 6).join("\n"));
  await browser.close();
  process.exit(1);
}
const heroes = await page
  .waitForFunction(() => window.__heroes?.ready === true, null, { timeout: 60000 })
  .then(async () => page.evaluate(() => window.__heroes))
  .catch(() => null);
if (!heroes) console.log("WARN the hero merge never landed — this frame has no towers in it");

const rows = [];
for (const frame of frames) {
  await page.evaluate(async (f) => {
    window.__cutscene.step((f - 1) / 60);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, frame);
  await page.waitForTimeout(Number(argv.settle || 1400));
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const live = await page.evaluate(() => ({
    calls: window.__cutscene.calls,
    fps: window.__cutscene.fps,
    fov: window.__cutscene.telemetry?.fov,
    pos: window.__cutscene.telemetry?.pos,
    heroes: window.__heroes
  }));
  const file = `${out}/f${frame}${query ? "-" + query.replace(/[^a-z0-9]+/gi, "-") : ""}.png`;
  await page.screenshot({ path: file });
  rows.push({ frame, ...live, file });
  console.log(`${String(frame).padStart(4)}  fov ${live.fov?.toFixed(1)}  calls ${live.calls}  fps ${live.fps}  heroes ${JSON.stringify(live.heroes)}  ${file}`);
}
if (noise.length) console.log(`${noise.length} console message(s):\n` + noise.slice(0, 6).join("\n"));
await browser.close();
