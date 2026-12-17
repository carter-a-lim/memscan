/**
 * The film's own record, without a picture: every frame stepped, every row kept.
 *
 * The master tier costs eleven minutes because reading 1 824 framebuffers back at
 * 1440×900 is what makes it exact. Most of what has to be true of a camera is not
 * a picture at all — the angle a pan reaches, whether the hand-off has a step in
 * it, the speed the crash keeps, whether the pose column matches the beat table —
 * and all of that lives in the driver's telemetry, which costs one rendered frame
 * per step and no readback.
 *
 * So this walks the whole film in order, exactly as the master does, and writes
 * the same sidecar the master writes. It is a record, not evidence of appearance:
 * nothing here can tell you what the frame looked like. It can tell you where the
 * camera went.
 *
 *   node scripts/walk-cutscene.mjs --route=/cutscene --out=renders/x/walk.telemetry.jsonl
 *
 *   --url     dev server root            http://127.0.0.1:4321
 *   --route   path, query included       /cutscene
 *   --api     window key override        __cutscene
 *   --out     the sidecar                renders/walk.telemetry.jsonl
 *   --from    first film frame           1
 *   --to      last film frame            1824
 *   --headless 0 to watch it             1
 *
 * "In order" matters for the same reason it does in the master: the driver keeps
 * operator-drift state between frames.
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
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
const out = resolve(root, argv.out || "renders/walk.telemetry.jsonl");
const from = Number(argv.from || 1);
const to = Number(argv.to || 1824);
const headless = argv.headless !== "0";
const FPS = 60;

const t0 = Date.now();
const browser = await chromium.launch({
  headless,
  args: ["--use-gl=angle", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"]
});
const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
await page.goto(`${base}${route}`, { waitUntil: "load" });
await page.waitForFunction((key) => Boolean(window[key]?.ready), api, { timeout: 120000 });

const rows = await page.evaluate(
  async ({ key, from, to, fps }) => {
    const cc = window[key];
    const out = [];
    // One rAF per frame: the driver reads the forced clock in its own useFrame,
    // so a frame is only stepped once the previous one has been drawn.
    for (let i = from; i <= to; i += 1) {
      const t = Math.min((i - 1) / fps, 30.4 - 1 / fps);
      cc.step(t);
      await new Promise((res) => requestAnimationFrame(res));
      out.push(cc.telemetry());
    }
    return out;
  },
  { key: api, from, to, fps: FPS }
);

await mkdir(dirname(out), { recursive: true });
await writeFile(out, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
console.log(`tier      walk (record, no picture)`);
console.log(`frames    ${rows.length}  (${from}..${to})`);
console.log(`sidecar   ${out}`);
console.log(`walk      ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (errors.length) console.log(`console   ${errors.length} error(s): ${errors[0]}`);
await browser.close();
