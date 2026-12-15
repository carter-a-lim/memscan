import { chromium } from "playwright";
const b = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader","--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto("http://127.0.0.1:4321/", { waitUntil: "load" });
await p.waitForTimeout(6000);
console.log(JSON.stringify(await p.evaluate(() => ({
  mode: document.documentElement.dataset.mode,
  h: document.documentElement.scrollHeight,
  ih: window.innerHeight,
  y: window.scrollY,
  alt: document.getElementById("alt-value")?.textContent
}))));
await p.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * 0.45));
await p.waitForTimeout(3000);
console.log(JSON.stringify(await p.evaluate(() => ({ y: window.scrollY, alt: document.getElementById("alt-value")?.textContent }))));
await b.close();
