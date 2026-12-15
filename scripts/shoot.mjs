import { chromium } from "playwright";

const shots = process.argv.slice(2);
const out = process.env.OUT || "renders";
const width = Number(process.env.W || 1440);
const height = Number(process.env.H || 900);

const list = shots.length
  ? shots.map((s) => {
      const [k, name] = s.split(":");
      return [Number(k), name || `k${k}`];
    })
  : [
      [0, "orbit"],
      [0.5, "district-at"],
      [0.75, "canyon"],
      [1, "street"]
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
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const logs = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") logs.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

await page.goto(process.env.URL || "http://127.0.0.1:4321/", { waitUntil: "load" });
await page.waitForTimeout(3500);

for (const [k, name] of list) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const reached = await page.evaluate((kk) => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const target = Math.round(max * kk);
      window.scrollTo(0, target);
      return Math.abs(window.scrollY - target) < 4;
    }, k);
    await page.waitForTimeout(2200);
    if (reached) break;
  }
  let previous = -1;
  for (let i = 0; i < 40; i += 1) {
    await page.waitForTimeout(400);
    const alt = await page.evaluate(() => Number(document.getElementById("alt-value")?.textContent || 0));
    if (alt === previous) break;
    previous = alt;
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.error(name, await page.evaluate(() => document.getElementById("alt-value")?.textContent));
}

const info = await page.evaluate(() => ({
  alt: document.getElementById("alt-value")?.textContent,
  mode: document.documentElement.dataset.mode,
  city: document.documentElement.dataset.city
}));

await browser.close();
console.log(JSON.stringify(info));
console.log(logs.length ? logs.join("\n") : "console clean");
