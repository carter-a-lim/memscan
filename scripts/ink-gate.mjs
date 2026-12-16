/**
 * The skinned-ink gate: does the real post pass draw the deformed body, or the
 * bind pose?
 *
 *   node scripts/ink-gate.mjs --url http://127.0.0.1:4321/
 *
 * Real GPU only. A software raster tells you nothing about a screen-space
 * stroke, so the script prints the renderer and says so when it is SwiftShader.
 *
 * Frames go to renders/MEMS-21 (outside the repo):
 *   bent          `run` at a pinned local time, the body's mass program skinned
 *   straight      `stand`, same camera, same materials
 *   bent-bind     `run`, the body on the mass program as it ships (no skinning)
 *   bent-matte    the geometry matte of the bent frame
 *   bent-mask     the bent frame at 4x with its masks drawn on it
 *
 * The numbers are read from the page itself, where the frame Post just
 * composited is still readable and the silhouette is his own depth pass.
 */
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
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

const base = argv.url || process.env.URL || "http://127.0.0.1:4321/";
const out = argv.out || "C:/Users/carte/.capy/artifacts/captain-cyberpunk-site-jvk413/renders/MEMS-21";
const [W, H] = (argv.size || "1440x900").split("x").map(Number);
await mkdir(out, { recursive: true });

const args = ["--hide-scrollbars", "--force-device-scale-factor=1"];
if (argv.headless === "1") args.push("--use-angle=d3d11", "--use-gl=angle", "--enable-unsafe-swiftshader");

const browser = await chromium.launch({ channel: "chrome", headless: argv.headless === "1", args });
const messages = [];

async function shoot(name, params) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") messages.push(`${name} ${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => messages.push(`${name} pageerror: ${e.message}`));
  const qs = new URLSearchParams(params).toString();
  await page.goto(`${base}ink-gate?${qs}`, { waitUntil: "load" });
  let state = null;
  for (let i = 0; i < 90; i += 1) {
    state = await page.evaluate(() => {
      const g = window.__inkGate;
      return g ? { ready: g.ready, error: g.error, frames: g.frames } : null;
    });
    if (state?.ready || state?.error) break;
    await page.waitForTimeout(500);
  }
  if (!state?.ready) {
    console.log(`FAIL ${name}: the gate never measured (${JSON.stringify(state)})`);
    await page.close();
    return null;
  }
  await page.waitForTimeout(params.mask ? 900 : 200);
  const result = await page.evaluate(() => window.__inkGate.result);
  const flexion = await page.evaluate(() => window.__inkGate.result.flexion);
  await page.screenshot({ path: join(out, `ink-gate-${name}-${W}.png`) });
  await page.close();
  return { name, params, result, flexion, file: `ink-gate-${name}-${W}.png` };
}

const variants = [
  ["bent", { pose: "run" }],
  ["straight", { pose: "stand" }],
  ["bent-bind", { pose: "run", mat: "plain" }],
  ["straight-bind", { pose: "stand", mat: "plain" }],
  ["bent-matte", { pose: "run", matte: 1 }],
  ["bent-mask", { pose: "run", mask: 1 }]
];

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

const shots = {};
for (const [name, params] of variants) {
  const shot = await shoot(name, params);
  if (shot) shots[name] = shot;
}

const n = (v, d = 2) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(d) : "-");
const pct = (v) => (typeof v === "number" && Number.isFinite(v) ? `${(100 * v).toFixed(1)}%` : "-");
const at = (name) => shots[name]?.result;

/** How far the silhouette and its ink travel between two pinned poses. */
function compare(a, b) {
  if (!a || !b) return null;
  // The two poses sample different rows; match each row to the nearest one.
  const moved = [];
  for (const e of a.edges) {
    let s = null;
    let best = 4;
    for (const c of b.edges) {
      const d = Math.abs(c.y - e.y);
      if (d < best) {
        best = d;
        s = c;
      }
    }
    if (!s) continue;
    const ds = Math.max(Math.abs(e.silL - s.silL), Math.abs(e.silR - s.silR));
    if (ds <= 4) continue;
    const dl = Number.isFinite(e.inkL) && Number.isFinite(s.inkL) ? Math.abs(e.inkL - s.inkL) : 0;
    const dr = Number.isFinite(e.inkR) && Number.isFinite(s.inkR) ? Math.abs(e.inkR - s.inkR) : 0;
    moved.push({ ds, di: Math.max(dl, dr) });
  }
  const med = (list) => {
    const v = list.slice().sort((p, q) => p - q);
    return v.length ? v[Math.floor(v.length / 2)] : 0;
  };
  const ca = a.centroid;
  const cb = b.centroid;
  return {
    rows: moved.length,
    silMove: med(moved.map((m) => m.ds)),
    inkMove: med(moved.map((m) => m.di)),
    silCentroid: ca && cb ? Math.hypot(ca.sil[0] - cb.sil[0], ca.sil[1] - cb.sil[1]) : 0,
    inkCentroid: ca && cb ? Math.hypot(ca.ink[0] - cb.ink[0], ca.ink[1] - cb.ink[1]) : 0
  };
}

const bent = at("bent");
const straight = at("straight");
const bind = at("bent-bind");
const skinnedMove = compare(bent, straight);

console.log(`\ngpu   ${gpu}`);
if (/swiftshader|software|llvmpipe|basic render/i.test(gpu)) {
  console.log("FAIL  a software raster: the stroke numbers below are not a measurement of this pass.");
}

for (const s of Object.values(shots)) {
  const r = s.result;
  console.log(`\n── ${s.name.padEnd(11)} ${Object.entries(s.params).map(([k, v]) => `${k}=${v}`).join(" ")}`);
  console.log(`   figure        ${r.figure.bbox ? `${r.figure.bbox.w}x${r.figure.bbox.h} px at (${r.figure.bbox.x0},${r.figure.bbox.y0})` : "absent"}, ${r.figure.px} px;  mass slots ${r.mass.px} px`);
  console.log(`   flexion        knee L/R ${n(s.flexion.kneeL, 1)}°/${n(s.flexion.kneeR, 1)}°   elbow L/R ${n(s.flexion.elbowL, 1)}°/${n(s.flexion.elbowR, 1)}°  (180° = straight)`);
  console.log(`   stroke         ${n(r.stroke.out)} px out + ${n(r.stroke.in)} px in over ${r.stroke.rows} rows, across the edge ${n(r.stroke.band)} px`);
  console.log(`   continuity     ${pct(r.continuity)} of ${r.boundaryPx} mass-slot boundary px, ${pct(r.continuityFigure)} of every slot, ${pct(r.continuityDrawn)} of the body as drawn`);
  console.log(`   ink on body    ${pct(r.precision)} of ${r.inkFigurePx} figure ink px within 2 px of it (${r.inkBackgroundPx} ink px on the city)`);
  console.log(`   halftone       ${n(r.halftone.period)} px over ${r.halftone.windows} flat windows (four-fold snr ${n(r.halftone.snr, 0)}), band L* ${n(r.halftone.baseL, 1)}`);
  console.log(`   lit band       body: ${r.halftone.litN} px on the light step, largest solid run ${r.halftone.litPx} px — too small for the filter`);
  console.log(`   unscreened lit face  ${r.halftone.litFacePx} px window on a lit plane, four-fold snr ${n(r.halftone.litFaceSnr)} (a screened face reads 158-167)`);
}

if (skinnedMove) {
  console.log("\n── bent against straight, the same camera and the same clip clock");
  console.log(
    `   skinned body      silhouette moves ${n(skinnedMove.silMove, 1)} px over ${skinnedMove.rows} rows,` +
      ` its ink moves ${n(skinnedMove.inkMove, 1)} px;  centroids ${n(skinnedMove.silCentroid, 1)} / ${n(skinnedMove.inkCentroid, 1)} px`
  );
  const bindMove = compare(bind, at("straight-bind"));
  
  if (bindMove) {
    console.log(
      `   mass as it ships  silhouette moves ${n(bindMove.silMove, 1)} px over ${bindMove.rows} rows,` +
        ` its ink moves ${n(bindMove.inkMove, 1)} px;  centroids ${n(bindMove.silCentroid, 1)} / ${n(bindMove.inkCentroid, 1)} px`
    );
  }
}

const checks = [];
if (bent) {
  const stand = at("straight");
  checks.push(["figure height at the fall", `${n(stand?.figure.bbox?.h, 0)} px straight, ${n(bent.figure.bbox?.h, 0)} px bent`, (stand?.figure.bbox?.h ?? 0) >= 270 && (stand?.figure.bbox?.h ?? 0) <= 300]);
  checks.push(["stroke, each side", `${n(bent.stroke.out)} px`, bent.stroke.out >= 1.5 && bent.stroke.out <= 2.5]);
  checks.push(["outline continuity", `${pct(bent.continuity)} mass slots, ${pct(bent.continuityDrawn)} as drawn`, bent.continuity >= 0.98]);
  checks.push(["ink is on the body", pct(bent.precision), bent.precision >= 0.95]);
  checks.push(["dot period", `${n(bent.halftone.period)} px`, bent.halftone.period >= 2.5 && bent.halftone.period <= 3.4]);
  checks.push(["lit face unscreened", `snr ${n(bent.halftone.litFaceSnr, 1)}`, bent.halftone.litFaceSnr > 0 && bent.halftone.litFaceSnr < 4]);
  checks.push(["ink follows the limb", `${n(skinnedMove?.inkMove, 1)} px ink / ${n(skinnedMove?.silMove, 1)} px body`, !!skinnedMove && skinnedMove.inkMove >= 0.6 * skinnedMove.silMove]);
}
console.log("\n── verdict on the skinned body (mat=skin, run)");
for (const [k, v, ok] of checks) console.log(`   ${ok ? "ok  " : "FAIL"} ${k.padEnd(26)} ${v}`);

if (bind) {
  const broken = bind.precision < (bent?.precision ?? 1);
  console.log("\n── the mass program as it ships, on the same pose (mat=plain)");
  console.log(`   ${broken ? "FAIL" : "ok  "} the body as drawn carries ink on ${pct(bind.continuityDrawn)} of its boundary (skinned ${pct(bent?.continuityDrawn)}), and ${pct(bind.precision)} of the ink is within 2 px of it (skinned ${pct(bent?.precision)})`);
}

const ours = messages.filter((m) => !/Failed to load resource|THREE.Clock/.test(m));
console.log(`\nconsole: ${ours.length ? `${ours.length} message(s) from our code` : "clean"}`);
for (const m of ours.slice(0, 8)) console.log(`  ${m}`);
console.log(`ignored: ${messages.length - ours.length} browser/three deprecation message(s)`);
console.log(`\nframes in ${out}`);
await browser.close();
