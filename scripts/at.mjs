import { chromium } from "playwright";
const [k = "1", name = "at"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.error("pageerror:", e.message));
page.on("console", (m) => console.error("console:", m.text()));
await page.goto(process.env.URL || "http://127.0.0.1:4321/", { waitUntil: "load" });
await page.waitForTimeout(4000);
await page.evaluate((kk) => {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  window.scrollTo(0, Math.round(max * Number(kk)));
}, k);
await page.waitForTimeout(14000);
if (Number(k) >= 1) {
  await page.evaluate(() => { const max = document.documentElement.scrollHeight - window.innerHeight; window.scrollTo(0, max); });
  await page.waitForTimeout(4000);
}
console.log("alt", await page.evaluate(() => document.getElementById("alt-value")?.textContent));
console.log("cam", JSON.stringify(await page.evaluate(() => { const c = window.__cam; return c ? { p: c.position.toArray(), fov: c.fov } : null; })));
await page.screenshot({ path: `renders/${name}.png` });
await browser.close();
