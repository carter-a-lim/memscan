import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const base = process.env.URL || "http://127.0.0.1:4321";
mkdirSync("renders/final", { recursive: true });

const sizes = [
  { name: "1440x900", w: 1440, h: 900 },
  { name: "768x1024", w: 768, h: 1024 },
  { name: "390x844", w: 390, h: 844 }
];

const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--ignore-gpu-blocklist"
  ]
});

for (const { name, w, h } of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(4000);

  for (const [k, label] of [[0, "orbit"], [0.55, "descent"], [1, "street"]]) {
    await page.evaluate((kk) => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.round(max * kk));
    }, k);
    let previous = -1;
    for (let i = 0; i < 40; i += 1) {
      await page.waitForTimeout(350);
      const alt = await page.evaluate(() => Number(document.getElementById("alt-value")?.textContent || 0));
      if (alt === previous) break;
      previous = alt;
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: `renders/final/${label}-${name}.png` });
  }
  await page.close();
}

await browser.close();
console.log("final shots done");
