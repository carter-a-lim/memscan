import { chromium } from "playwright";

/**
 * Draw calls, frames per second and the bytes a first load actually pulls.
 * The budget gate in CREW.md names all three; this measures them on the built
 * dist rather than trusting the source.
 */
const url = process.argv[2] ?? "http://127.0.0.1:4326/";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

const bytes = new Map();
page.on("response", async (res) => {
  try {
    const len = Number(res.headers()["content-length"] || 0);
    if (len) bytes.set(new URL(res.url()).pathname, len);
  } catch {
    /* ignore */
  }
});
const lines = [];
page.on("console", (m) => {
  if (m.text().startsWith("[city]")) lines.push(m.text());
});

await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(7000);
await page.evaluate(() => window.scrollTo({ top: 0.599 * (document.documentElement.scrollHeight - innerHeight), behavior: "instant" }));
await page.waitForTimeout(3500);

const fps = await page.evaluate(async () => {
  const start = performance.now();
  const a = Number(document.documentElement.dataset.frames || 0);
  await new Promise((r) => setTimeout(r, 2000));
  const b = Number(document.documentElement.dataset.frames || 0);
  const dt = (performance.now() - start) / 1000;
  return { fps: Math.round((b - a) / dt), frames: b - a };
});

const total = [...bytes.values()].reduce((a, b) => a + b, 0);
const big = [...bytes.entries()].filter(([, v]) => v > 400_000).sort((a, b) => b[1] - a[1]);
const calls = await page.evaluate(() => window.__calls ?? 0);
console.log(`draw calls: ${calls}`);
console.log(`probe: ${lines[lines.length - 1] ?? "none"}`);
console.log(`fps: ${fps.fps} over ${fps.frames} frames`);
console.log(`first load: ${(total / 1e6).toFixed(2)} MB over ${bytes.size} requests`);
console.log(`over 400 KB: ${big.length ? big.map(([k, v]) => `${k} ${(v / 1e3).toFixed(0)} KB`).join(", ") : "none"}`);
await browser.close();
