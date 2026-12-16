/**
 * The four settled framings of the locked film, stepped and photographed.
 *
 *   node scripts/shoot-cutscene.mjs --route=/cutscene
 *   node scripts/shoot-cutscene.mjs --route=/greybox --out=renders/MEMS-21/fixture
 *
 * The driver is `window.__cutscene` (contract: ready, step, telemetry, calls,
 * fps). The greybox fixture at `window.__greybox` answers the same questions
 * with different names, and `--route` is how the harness is measured against
 * itself before anyone trusts it on the port: same script, same frames, same
 * metrics, one route over.
 *
 *   --route    path on the dev server              /cutscene
 *   --url      dev server root                     http://127.0.0.1:4321
 *   --api      window key override                 __cutscene (__greybox on /greybox)
 *   --out      directory for images + sidecar      renders/MEMS-21
 *   --jsonl    sidecar path                        <out>/stations.jsonl
 *   --stations name:frame,...                      the four stations (+ one checked)
 *   --size     1440x900[,390x844]                  captures per viewport
 *   --headless 0 to watch it                       headless by default
 *   --walk     1: step every frame up to the station, as the film was captured
 *   --allow-software  accept a SwiftShader/llvmpipe renderer (never for evidence)
 *
 * Why it walks. The greybox driver's fall band adds operator drift at
 * `tRef.current + u*12`, and `tRef.current` is written only in the lead band, so
 * a frame stepped to directly carries the drift phase of whatever frame was
 * stepped before it. Walking 490..900 reproduces the reference row at 0900 to
 * the digit; stepping straight there is 2.2 cm and 0.19 deg out. `--walk=0`
 * still works and is labelled in the sidecar, but the station is then only
 * comparable to the film if the port derives its drift from the forced t.
 *
 * One Chrome at a time: this opens one page, walks it, and closes.
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = (() => {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i].replace(/^--/, "");
    const [k, v] = arg.split("=");
    if (v !== undefined) out[k] = v;
    else if (list[i + 1] && !list[i + 1].startsWith("--")) out[k] = list[++i];
    else out[k] = "1";
  }
  return out;
})();

const base = (argv.url || process.env.URL || "http://127.0.0.1:4321").replace(/\/$/, "");
const route = argv.route || "/cutscene";
const api = argv.api || (route.includes("greybox") ? "__greybox" : "__cutscene");
const out = argv.out || "renders/MEMS-21";
const jsonl = argv.jsonl || `${out}/stations.jsonl`;
const sizes = (argv.size || "1440x900").split(",").map((s) => s.split("x").map(Number));
const headless = argv.headless !== "0";
const walk = argv.walk !== "0";
const allowSoftware = argv.allow === "software" || argv["allow-software"] === "1";

/**
 * The four settled framings of the locked film.
 *
 *   roof    the settle on the sign: the last frame of band 1 before the run band
 *           opens at 0157. The descent's 2.60 s key is the frame after it, so
 *           this is the composition that key lands in.
 *   fall    the held ride: 317 frames after the cut to the fall and 492 before
 *           the crash rig's first key, 39% of the way down the hold, with no cut
 *           within five seconds either side.
 *   crash   contact: the splat lands 2.4 s into the crash band, which starts at
 *           1393, so 1393 + 144 = 1537 — him on the asphalt.
 *   street  the last frame of the film: the 2 m station, walking down the alley.
 */
const STATIONS = [
  { name: "roof", frame: 156, why: "last frame of band 1: the settle on the sign" },
  { name: "fall", frame: 900, why: "the held ride, 39% down, no cut within 5 s either side" },
  { name: "crash", frame: 1537, why: "contact: the splat, 2.4 s into the crash band that starts at 1393" },
  { name: "street", frame: 1824, why: "last frame of the film: the 2 m station, walking down the alley" }
];

const stations = argv.stations
  ? argv.stations.split(",").map((s) => {
      const [name, frame] = s.split(":");
      return { name, frame: Number(frame), why: "named on the command line" };
    })
  : STATIONS;

const pad = (n) => String(n).padStart(4, "0");
const tOf = (frame) => (frame - 1) / 60;
const time = (s) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);
const head = (() => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
})();

await mkdir(join(root, out), { recursive: true });

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (headless) args.push("--use-angle=d3d11", "--use-gl=angle");

const browser = await chromium.launch({ channel: "chrome", headless, args });
const rows = [];
const started = Date.now();
let gpu = "none";
let software = false;
let failed = false;

try {
  for (const [w, h] of sizes) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const noise = [];
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text()}`);
    });
    page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));

    await page.goto(`${base}${route}`, { waitUntil: "load" });
    const renderer = await page.evaluate(() => {
      const c = document.createElement("canvas").getContext("webgl2");
      const d = c && c.getExtension("WEBGL_debug_renderer_info");
      return d ? String(c.getParameter(d.UNMASKED_RENDERER_WEBGL)) : "none";
    });
    gpu = renderer;
    software = /swiftshader|llvmpipe|software|basic render/i.test(renderer);

    const ready = await page
      .waitForFunction((key) => window[key] && window[key].ready === true, api, { timeout: 45000 })
      .then(() => true)
      .catch(() => false);
    if (!ready) {
      console.log(`FAIL  ${route} never reported ${api}.ready within 45 s`);
      if (noise.length) console.log(noise.slice(0, 8).join("\n"));
      failed = true;
      await page.close();
      continue;
    }
    // fps is a 0.5 s rolling sample and reads 0 until the first window closes;
    // a zero in the table would read as "does not draw", which is a lie.
    await page
      .waitForFunction((key) => Number((typeof window[key].fps === "function" ? window[key].fps() : window[key].fps) ?? 0) > 0, api, { timeout: 6000 })
      .catch(() => undefined);

    let cursor = 0;
    for (const st of [...stations].sort((a, b) => a.frame - b.frame)) {
      if (walk) {
        await page.evaluate(
          async ({ key, from, to }) => {
            for (let f = from; f <= to; f += 1) {
              window[key].step((f - 1) / 60);
              await new Promise((r) => requestAnimationFrame(r));
            }
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          },
          { key: api, from: cursor + 1, to: st.frame }
        );
        cursor = st.frame;
      } else {
        await page.evaluate(
          async ({ key, tt }) => {
            window[key].step(tt);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          },
          { key: api, tt: tOf(st.frame) }
        );
      }
      const live = await page.evaluate((key) => {
        const s = window[key];
        const fn = (v) => (typeof v === "function" ? v() : v);
        const tele = fn(s.telemetry) ?? {};
        return { tele, calls: fn(s.calls), fps: fn(s.fps), band: fn(s.band), pose: fn(s.pose), t: fn(s.t) };
      }, api);

      const tele = live.tele ?? {};
      const row = {
        station: st.name,
        i: st.frame,
        t: Number(tele.t ?? tOf(st.frame)),
        band: tele.band ?? live.band ?? null,
        pose: tele.pose ?? live.pose ?? null,
        pos: tele.pos ?? null,
        rot: tele.rot ?? null,
        fov: tele.fov ?? null,
        cut: typeof tele.cut === "boolean" ? tele.cut : null,
        walked: walk,
        calls: Number.isFinite(live.calls) ? live.calls : null,
        fps: Number.isFinite(live.fps) ? live.fps : null,
        size: `${w}x${h}`,
        file: `station-${st.name}-${pad(st.frame)}${w === 1440 && h === 900 ? "" : `-${w}x${h}`}.png`,
        route,
        head,
        gpu: renderer,
        software,
        supplemental: st.supplemental === true,
        why: st.why,
        console: noise.slice(0, 6)
      };
      await page.screenshot({ path: join(root, out, row.file) });
      rows.push(row);
      console.log(
        `  ${st.name.padEnd(10)} ${pad(st.frame)}  t ${row.t.toFixed(4).padStart(8)}  ${String(row.band).padEnd(6)} ${String(row.pose).padEnd(5)}  fov ${String(row.fov).padStart(5)}  calls ${String(row.calls).padStart(3)}  fps ${String(row.fps).padStart(3)}  ${row.file}`
      );
    }
    if (noise.length) console.log(`\n${w}x${h}: ${noise.length} console message(s):\n${noise.slice(0, 6).join("\n")}`);
    await page.close();
  }
} finally {
  await browser.close();
}

await writeFile(join(root, jsonl), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

/* ------------------------------------------------------------- the table */
const byStation = rows.filter((r) => r.size === `${sizes[0][0]}x${sizes[0][1]}`);
console.log(`\nroute ${route}  api window.${api}  head ${head.slice(0, 7)}  ${sizes.length} size(s)  ${time((Date.now() - started) / 1000)}`);
console.log(`gpu   ${gpu}${software ? "  ** SOFTWARE RENDERER **" : ""}`);
console.log(`\n| station | frame | t | band | pose | fov | calls | fps | pos (m) |`);
console.log(`| --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
for (const r of byStation) {
  const pos = Array.isArray(r.pos) ? r.pos.map((n) => Number(n).toFixed(2)).join(", ") : "—";
  console.log(
    `| ${r.station}${r.supplemental ? " (supplemental)" : ""} | ${r.i} | ${r.t.toFixed(3)} | ${r.band} | ${r.pose} | ${r.fov} | ${r.calls ?? "—"} | ${r.fps ?? "—"} | ${pos} |`
  );
}
const calls = byStation.map((r) => r.calls).filter((n) => Number.isFinite(n));
const fps = byStation.map((r) => r.fps).filter((n) => Number.isFinite(n));
if (calls.length) console.log(`\ncalls  min ${Math.min(...calls)}  max ${Math.max(...calls)}   fps  min ${Math.min(...fps)}  max ${Math.max(...fps)}`);
console.log(`sidecar ${jsonl}  (${rows.length} row(s))`);

if (software && !allowSoftware) {
  console.log(`\nFAIL  the WebGL2 context is a software raster (${gpu}); a software render is not a capture. --allow-software to override.`);
  process.exit(2);
}
if (failed) process.exit(1);
