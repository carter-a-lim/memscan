/**
 * The four settled framings of the film, at three sizes, through the film's own
 * driver.
 *
 * No injected CSS and no harness override: `window.__cutscene.step` is the
 * cutscene's documented clock, so a station is the frame the film draws. The
 * heroes are waited for, because `shoot-cutscene.mjs` photographs the idle
 * callback's absence and that frame has no towers in it.
 *
 *   node scripts/fishbowl-stations.mjs --url=http://127.0.0.1:4331 --out=../shots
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
const out = argv.out || "../fishbowl-shots/stations";
const sizes = (argv.sizes || "1440x900,768x1024,390x844").split(",").map((s) => s.split("x").map(Number));
const STATIONS = [
  { name: "01-roof", frame: 156 },
  { name: "03-fall", frame: 900 },
  { name: "04-crash", frame: 1537 },
  { name: "05-fishbowl", frame: 1739 },
  { name: "06-street", frame: 1824 }
];
const frames = argv.frames ? STATIONS.filter((s) => argv.frames.split(",").includes(s.name)) : STATIONS;

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1", "--use-angle=d3d11", "--use-gl=angle"]
});

const rows = [];
for (const [w, h] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const noise = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text().slice(0, 160)}`);
  });
  page.on("pageerror", (e) => noise.push(`pageerror: ${e.message.slice(0, 200)}`));
  await page.goto(`${base}/cutscene`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__cutscene?.ready === true, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__heroes?.ready === true, null, { timeout: 60000 }).catch(() => null);
  await page.waitForTimeout(1200);

  for (const st of frames) {
    await page.evaluate(async (f) => {
      window.__cutscene.step((f - 1) / 60);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, st.frame);
    await page.waitForTimeout(900);
    const live = await page.evaluate(() => {
      const fn = (v) => (typeof v === "function" ? v() : v);
      const tele = window.__cutscene.telemetry ?? {};
      const t = fn(tele);
      return { calls: fn(window.__cutscene.calls), fps: fn(window.__cutscene.fps), fov: t.fov, pos: t.pos, heroes: window.__heroes };
    });
    const file = `${out}/${st.name}-${w}x${h}.png`;
    await page.screenshot({ path: file });
    rows.push({ station: st.name, frame: st.frame, size: `${w}x${h}`, ...live, file });
    console.log(
      `${st.name.padEnd(12)} ${String(w).padStart(4)}x${String(h).padEnd(4)}  fov ${Number(live.fov).toFixed(1).padStart(5)}  calls ${String(live.calls).padStart(3)}  fps ${String(live.fps).padStart(3)}  heroes ${live.heroes?.slots ?? 0}/${live.heroes?.parts ?? 0}`
    );
  }
  if (noise.length) console.log(`  ${noise.length} console: ` + noise.slice(0, 3).join(" | "));
  await page.close();
}
await browser.close();
