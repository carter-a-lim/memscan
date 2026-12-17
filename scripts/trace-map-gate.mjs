// Gate for /trace: the map layer is on the page, the numbers on it match the
// table it reads, and a re-written table lands without a reload.
//
//   node scripts/trace-map-gate.mjs [url]
import { chromium } from "playwright";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const url = process.argv[2] || "http://127.0.0.1:4442/trace";
const payloadPath = resolve("public/trace/ncn-map.json");
const payload = JSON.parse(readFileSync(payloadPath, "utf8"));
const before = statSync(payloadPath).mtimeMs;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console ${m.text()}`);
});

const res = await page.goto(url, { waitUntil: "networkidle" });
await page.waitForFunction(() => /blocks/.test(document.getElementById("status")?.textContent || ""), { timeout: 20000 });

const dom = await page.evaluate(() => {
  const t = (sel) => document.querySelector(sel)?.textContent?.trim() ?? "";
  return {
    status: t("#status"),
    roads: document.querySelectorAll(".layer-roads path").length,
    blocks: document.querySelectorAll(".layer-blocks path").length,
    districts: document.querySelectorAll(".layer-districts path").length,
    areas: document.querySelectorAll(".layer-water path, .layer-green path").length,
    viewBox: document.getElementById("lines")?.getAttribute("viewBox"),
    reg: { mpu: t("#reg-mpu"), rot: t("#reg-rot"), roads_res: t("#reg-roads"), park: t("#reg-park"), ring: t("#reg-ring"), ratio: t("#reg-ratio") }
  };
});

// live update: the page polls the payload, so a new stamp must reach the status line
const stampText = new Date(payload.generated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const liveBefore = dom.status.includes(stampText);
const edited = { ...payload, generated: new Date(Date.now() + 60000).toISOString().slice(0, 19) + "+00:00" };
const editedStamp = new Date(edited.generated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fs = await import("node:fs");
let live = false;
fs.writeFileSync(payloadPath, JSON.stringify(edited));
try {
  await page.waitForFunction(
    (s) => (document.getElementById("status")?.textContent || "").includes(s),
    editedStamp,
    { timeout: 12000 }
  );
  live = true;
} catch {
  live = false;
}
fs.writeFileSync(payloadPath, JSON.stringify(payload));

const checks = [
  ["route responds 200", res.status() === 200],
  ["no page errors", errors.length === 0],
  ["roads drawn", dom.roads >= 20],
  ["blocks match the table", dom.blocks === payload.blocks.length],
  ["districts drawn", dom.districts > 50],
  ["fills drawn", dom.areas >= 2],
  ["readout shows metres per unit", dom.reg.mpu === `${payload.registration.metres_per_unit} m`],
  ["readout says north up", /north up/.test(dom.reg.rot)],
  ["readout shows the road residual", dom.reg.roads_res.startsWith(payload.registration.residual_m.roads.median.toFixed(2))],
  ["readout shows road:block", dom.reg.ratio === payload.ratio.toFixed(3)],
  ["payload stamp on screen", liveBefore],
  ["live update reaches the page", live]
];

let failed = 0;
for (const [name, ok] of checks) {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
}
console.log(`\n${dom.blocks} blocks, ${dom.roads} road paths, viewBox ${dom.viewBox}`);
if (errors.length) console.log(errors.join("\n"));
await browser.close();
process.exit(failed ? 1 : 0);
