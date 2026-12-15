/**
 * The reduced-motion poster and the share card, rendered from the real build so
 * they cannot drift from what the renderer actually draws.
 *
 *   node scripts/poster.mjs
 */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const base = process.env.URL || "http://127.0.0.1:4325/";

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1"]
});

async function shoot({ w, h, k, path, quality }) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.goto(base, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  // A poster is the render, not the interface: the panels and HUD come off.
  await page.addStyleTag({ content: ".station,.hud,.masthead,.site-foot,.poster{display:none!important}" });
  await page.evaluate((kk) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.round(max * kk));
  }, k);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: join(root, path), type: "jpeg", quality });
  console.log(`${path}  ${w}x${h} at k=${k}`);
  await page.close();
}

await shoot({ w: 1600, h: 1000, k: 0.72, path: "public/poster.jpg", quality: 82 });
await shoot({ w: 900, h: 562, k: 0.72, path: "public/poster-mobile.jpg", quality: 82 });
await shoot({ w: 1200, h: 630, k: 0.32, path: "public/og.jpg", quality: 84 });

await browser.close();
