/**
 * The reduced-motion poster and the share card, rendered from the real build so
 * they cannot drift from what the renderer actually draws.
 *
 *   node scripts/poster.mjs [url]
 *
 * Both are shot at the 380 m station (k = 0.3503 on the log-altitude axis in
 * src/islands/world/descent.ts), which is the frame the crew accepted at
 * a5b05d1: the district, the avenue spine and the tower. The interface comes
 * off — a poster is the render, not the panels — and the panels are hidden
 * rather than the HUD alone, so no readout is baked into the still.
 *
 * The poster is 16:10 because the stacked document shows it at that ratio; the
 * card is 1200x630 because that is what unfurlers crop to.
 */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const base = process.env.URL || "http://127.0.0.1:4326/";

/** 380 m on the descent's own altitude curve. */
const K_380M = 0.3503;

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1"]
});

async function shoot({ w, h, path, quality }) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.goto(base, { waitUntil: "load" });
  await page.waitForFunction(() => document.documentElement.dataset.city === "ready", null, {
    timeout: 20000
  });
  // A poster is the render, not the interface: the panels, the HUD, the
  // masthead and the footer all come off before the shot.
  await page.addStyleTag({
    content: ".station,.hud,.masthead,.site-foot,.poster{display:none!important}"
  });
  await page.evaluate((k) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.round(max * k));
  }, K_380M);
  // The camera is a spring: it settles in ~420 ms, then the rain and the
  // traffic keep drawing. Wait past the settle and let a few frames land.
  await page.waitForTimeout(2200);
  const alt = await page.evaluate(() => document.getElementById("alt-value")?.textContent ?? "?");
  await page.screenshot({ path: join(root, path), type: "jpeg", quality });
  console.log(`${path}  ${w}x${h} at k=${K_380M}, altitude readout ${alt} m`);
  await page.close();
}

await shoot({ w: 1600, h: 1000, path: "public/poster.jpg", quality: 68 });
await shoot({ w: 900, h: 562, path: "public/poster-mobile.jpg", quality: 66 });
await shoot({ w: 1200, h: 630, path: "public/og.jpg", quality: 80 });

await browser.close();
