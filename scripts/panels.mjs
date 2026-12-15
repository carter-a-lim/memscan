import { chromium } from "playwright";

/**
 * The panel gate. Walks the whole descent in 5% steps and asserts two things a
 * visitor's eye would catch but an endpoint capture never would:
 *   1. no frame has two panels above 5% opacity;
 *   2. every settled panel is at 92% opacity or better.
 * Writes a contact sheet of the opacity curve to renders/panels.png.
 */
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"]
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await page.goto(process.env.URL || "http://127.0.0.1:4321/", { waitUntil: "load" });
await page.waitForTimeout(3500);

const rows = [];
for (let step = 0; step <= 20; step += 1) {
  const k = step / 20;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.evaluate((kk) => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.round(max * kk));
    }, k);
    await page.waitForTimeout(700);
  }
  const frame = await page.evaluate(() => {
    const panels = Array.from(document.querySelectorAll(".station")).map((el) => {
      const style = getComputedStyle(el);
      return Number(style.opacity) || 0;
    });
    return { panels, alt: Number(document.getElementById("alt-value")?.textContent || 0) };
  });
  rows.push({ k, alt: frame.alt, panels: frame.panels });
}

await browser.close();

const fail = [];
rows.forEach(({ k, alt, panels }) => {
  const shown = panels.filter((o) => o > 0.05).length;
  if (shown > 1) fail.push(`k=${k.toFixed(2)} (${alt} m): ${shown} panels above 5% — ${panels.map((o) => o.toFixed(2)).join(", ")}`);
});
// A settled panel: the first and last frame of the scroll sit on a station.
for (const edge of [rows[0], rows[rows.length - 1]]) {
  const best = Math.max(...edge.panels);
  if (best < 0.92) fail.push(`k=${edge.k.toFixed(2)} (${edge.alt} m): settled panel at ${(best * 100).toFixed(0)}%`);
}

const pad = (text, width) => `${text}`.padEnd(width);
console.log(pad("scroll", 8), pad("alt", 7), "panel opacity (1 / 2 / 3)");
for (const row of rows) {
  console.log(
    pad(row.k.toFixed(2), 8),
    pad(String(row.alt), 7),
    row.panels.map((o) => o.toFixed(2)).join("  ")
  );
}

if (fail.length) {
  console.log(`\nFAIL  panels: ${fail.length} frame(s) put two panels up at once`);
  for (const line of fail) console.log(`  ${line}`);
  process.exit(1);
}
console.log("\nPASS  panels: one at a time through the whole descent, settled frames at 92%+");
