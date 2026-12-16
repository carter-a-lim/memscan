/**
 * The four stations, measured: draw calls, frames per second, and a still with
 * its geometry matte, so the register gates can be run on a frame that is known
 * to have rendered.
 *
 *   node scripts/station-gates.mjs --url http://127.0.0.1:4330 --out renders/gates
 *
 * Why this exists: `scripts/perf.mjs` measures one station and `scripts/gates.mjs`
 * judges a PNG somebody else took. A pass that changes what the city looks like
 * has to answer both questions at all four altitudes in one run, from the same
 * build, or a frame and a number drift apart and neither is evidence.
 *
 * The four ks are the station altitudes of `descent.ts`: orbit 2000 m, the
 * district at 405 m, the canyon at 47 m, the street at 2 m.
 */
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const [k, v] = list[i].replace(/^--/, "").split("=");
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const base = argv.url || "http://127.0.0.1:4330";
const out = argv.out || "renders/gates";
const size = (argv.size || "1440x900").split("x").map(Number);
const stations = [
  { name: "orbit", k: 0, alt: 2000 },
  { name: "district", k: 0.345, alt: 405 },
  { name: "canyon", k: 0.599, alt: 47 },
  { name: "street", k: 1, alt: 2 }
];

await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--hide-scrollbars", "--force-device-scale-factor=1"] });
const rows = [];

for (const matte of [false, true]) {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/${matte ? "?matte" : ""}`, { waitUntil: "load" });
  await page.waitForTimeout(2500);

  for (const s of stations) {
    await page.evaluate((k) => {
      window.scrollTo(0, Math.round((document.documentElement.scrollHeight - window.innerHeight) * k));
    }, s.k);
    let prev = -1;
    let alt = 0;
    for (let i = 0; i < 60; i += 1) {
      await page.waitForTimeout(300);
      alt = Number(await page.evaluate(() => Number(document.getElementById("alt-value")?.textContent || 0)));
      if (alt === prev) break;
      prev = alt;
    }
    await page.waitForTimeout(600);
    const probe = await page.evaluate(async () => {
      const a = Number(document.documentElement.dataset.frames || 0);
      const t0 = performance.now();
      await new Promise((r) => setTimeout(r, 1500));
      const b = Number(document.documentElement.dataset.frames || 0);
      return {
        fps: Math.round((b - a) / ((performance.now() - t0) / 1000)),
        calls: window.__calls ?? 0,
        mode: document.documentElement.dataset.mode
      };
    });
    const shot = `${out}/${s.name}-${size[0]}${matte ? "-matte" : ""}.png`;
    await page.screenshot({ path: shot });
    if (matte) {
      const row = rows.find((r) => r.name === s.name);
      if (row) row.matte = shot;
    } else {
      rows.push({ ...s, ...probe, file: shot, errors: errors.length });
    }
  }
  await page.close();
}

console.log(`url   ${base}`);
for (const r of rows) {
  console.log(
    `${r.name.padEnd(9)} alt ${String(r.alt).padStart(4)} m  draw calls ${String(r.calls).padStart(4)}  fps ${String(r.fps).padStart(3)}  ${r.file}`
  );
}
const bad = rows.filter((r) => r.fps < 60);
if (bad.length) console.log(`\nBELOW 60 FPS: ${bad.map((r) => `${r.name} ${r.fps}`).join(", ")}`);
const over = rows.filter((r) => r.calls > 0);
if (over.length === 4) console.log(`calls ${over.map((r) => r.calls).join(" / ")}`);
await browser.close();
