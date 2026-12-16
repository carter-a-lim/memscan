/**
 * The skin gate: does `figure/skin.ts`'s mass program link, and does the body
 * it paints stand where three's own skinning puts it?
 *
 *   node scripts/skin-gate.mjs --url http://127.0.0.1:4344/
 *
 * Real GPU only, and it says so when it is not: a link log out of SwiftShader
 * is still a link log, but the silhouettes are not this pass's.
 *
 * It writes, outside the repo:
 *   skin-gate-shader-error.log   the GL's own words, verbatim, per failed program
 *   skin-gate-vertex.glsl        the vertex source the driver compiled, prefix and all
 *   skin-gate-blind-vertex.glsl  the control's vertex stage, so it can be read
 *   skin-gate-result.json        every number the page measured
 *   skin-gate-<pass>.png         the three passes, one frame each
 *
 * The checks, and what each one is for:
 *   links        the program compiles. The whole defect.
 *   skins        the mass silhouette agrees with three's own skinning, edge by
 *                edge. A bind-pose body is straight where the run folds a knee.
 *   not blind    the same measurement separates the control — the mass program
 *                with three's chunks taken back out, built in the gate — from
 *                three's skinning. If it cannot, `skins` above is not evidence
 *                of anything.
 *   idempotent   splicing the chunks twice is a no-op the second time, so the
 *                day `toon.ts` learns to skin itself this file stops patching.
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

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

const base = argv.url || process.env.URL || "http://127.0.0.1:4344/";
const out = argv.out || "C:/Users/carte/.capy/artifacts/captain-cyberpunk-site-jvk413/renders/MEMS-22/skin";
await mkdir(out, { recursive: true });

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (argv.headless === "1") args.push("--use-angle=d3d11", "--use-gl=angle", "--enable-unsafe-swiftshader");

const browser = await chromium.launch({ channel: "chrome", headless: argv.headless === "1", args });
const messages = [];

const gpu = await (async () => {
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  await page.goto("about:blank");
  const r = await page.evaluate(() => {
    const c = document.createElement("canvas").getContext("webgl2");
    const d = c && c.getExtension("WEBGL_debug_renderer_info");
    return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : "none";
  });
  await page.close();
  return r;
})();

const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") messages.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => messages.push(`pageerror: ${e.message}`));

await page.goto(`${base}skin-gate?pass=skin`, { waitUntil: "load" });
let state = null;
for (let i = 0; i < 90; i += 1) {
  state = await page.evaluate(() => {
    const g = window.__skinGate;
    return g ? { ready: g.ready, error: g.error } : null;
  });
  if (state?.ready || state?.error) break;
  await page.waitForTimeout(500);
}
if (!state?.ready) {
  console.log(`FAIL skin-gate: the page never measured (${JSON.stringify(state)})`);
  for (const m of messages.slice(0, 12)) console.log(`  ${m}`);
  await browser.close();
  process.exit(1);
}

const result = await page.evaluate(() => window.__skinGate.result);
const failures = await page.evaluate(() => window.__skinGate.failures);
await page.screenshot({ path: join(out, "skin-gate-skin.png") });
for (const pass of ["blind", "normal"]) {
  await page.goto(`${base}skin-gate?pass=${pass}`, { waitUntil: "load" });
  for (let i = 0; i < 90; i += 1) {
    const s = await page.evaluate(() => (window.__skinGate ? window.__skinGate.ready || window.__skinGate.error : null));
    if (s) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(out, `skin-gate-${pass}.png`) });
}
await page.close();

const { blindSource, ...slim } = result || {};
await writeFile(join(out, "skin-gate-result.json"), `${JSON.stringify({ gpu, result: slim, blindSource, failures }, null, 2)}\n`);
if (blindSource) await writeFile(join(out, "skin-gate-blind-vertex.glsl"), `${blindSource}\n`);

if (failures.length) {
  const log = failures
    .map((f, i) =>
      [
        `── program ${i + 1} failed to link (LINK_STATUS ${f.link})`,
        `program info log: ${f.programLog || "(empty)"}`,
        `vertex shader log: ${f.vertexLog || "(empty)"}`,
        `fragment shader log: ${f.fragmentLog || "(empty)"}`
      ].join("\n")
    )
    .join("\n\n");
  await writeFile(join(out, "skin-gate-shader-error.log"), `${log}\n`);
  await writeFile(join(out, "skin-gate-vertex.glsl"), failures.map((f) => f.vertexSource).join("\n\n/* ---- */\n\n"));
}

const n = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(d) : "-");
const box = (b) => (b ? `${b.w}x${b.h} px at (${b.x0},${b.y0})-(${b.x1},${b.y1})` : "nothing drawn");
const pct = (v) => (typeof v === "number" && Number.isFinite(v) ? `${(100 * v).toFixed(1)}%` : "-");

console.log(`\ngpu    ${gpu}`);
if (/swiftshader|software|llvmpipe|basic render/i.test(gpu)) {
  console.log("FAIL   a software raster: the silhouettes below are not a measurement of this pass.");
}

console.log(`\npose   ${result.pose}, knee L/R ${n(result.flexion.kneeL, 1)}°/${n(result.flexion.kneeR, 1)}°, elbow L/R ${n(result.flexion.elbowL, 1)}°/${n(result.flexion.elbowR, 1)}°  (180° = straight)`);
console.log(`\n── silhouettes, 900x900, the fall's camera, one body`);
console.log(`   skin   ${box(result.skin.bbox)}  ${result.skin.px} px`);
console.log(`   blind  ${box(result.blind.bbox)}  ${result.blind.px} px  (${result.blind.chunks} skinning chunk(s) left in it)`);
console.log(`   normal ${box(result.normal.bbox)}  ${result.normal.px} px`);

const sk = result.agree.skin;
const pl = result.agree.blind;
if (sk) console.log(`\n   skin vs normal   edges off by ${n(sk.dx0)}/${n(sk.dy0)}/${n(sk.dx1)}/${n(sk.dy1)} px, worst ${n(sk.max)} px, area ${n(sk.px)} px`);
if (pl) console.log(`   blind vs normal  edges off by ${n(pl.dx0)}/${n(pl.dy0)}/${n(pl.dx1)}/${n(pl.dy1)} px, worst ${n(pl.max)} px, area ${n(pl.px)} px`);

if (failures.length) {
  console.log(`\n── the link, verbatim (${failures.length} program(s) refused)`);
  for (const f of failures) {
    console.log(`   program info log: ${f.programLog || "(empty)"}`);
    for (const line of (f.vertexLog || "(empty)").split("\n")) console.log(`   vertex: ${line}`);
  }
  console.log(`   full log and compiled source in ${out}`);
}

const checks = [];
checks.push(["the program links", `${result.link.failures} shader error(s)`, result.link.ok && failures.length === 0]);
checks.push([
  "the mass program skins",
  sk ? `worst edge ${n(sk.max)} px from three's own skinning` : "the mass pass drew nothing",
  !!sk && sk.max <= 2 && sk.px <= 0.01 * result.normal.px
]);
checks.push([
  "the yardstick is not blind",
  pl ? `the de-skinned control sits ${n(pl.max)} px from three's own skinning (${result.blind.chunks} chunk(s) left in it)` : "the control drew nothing",
  !!pl && pl.max >= 8 && result.blind.chunks === 0
]);
checks.push([
  "the splice is idempotent",
  `once ${result.patch.once} chars, twice ${result.patch.twice} chars, ${result.patch.chunks} chunk set(s), vec3 transformed ${result.patch.skins}`,
  result.patch.once > 0 &&
    result.patch.twice === result.patch.once &&
    result.patch.chunks === 1 &&
    result.patch.idempotent &&
    result.patch.skins
]);

console.log("\n── verdict");
for (const [k, v, ok] of checks) console.log(`   ${ok ? "ok  " : "FAIL"} ${k.padEnd(24)} ${v}`);

const ours = messages.filter((m) => !/Failed to load resource|THREE.Clock/.test(m));
console.log(`\nconsole: ${ours.length ? `${ours.length} message(s) from our code` : "clean"}`);
for (const m of ours.slice(0, 8)) console.log(`  ${m}`);

const pass = checks.every(([, , ok]) => ok);
console.log(`\n${pass ? "PASS" : "FAIL"}  ${out}`);
await browser.close();
process.exit(pass ? 0 : 1);
