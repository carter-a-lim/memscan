/**
 * Station capture on the built dist, with the scene clock pinned.
 *
 *   npm run build
 *   npx astro preview --host 127.0.0.1 --port 4342
 *   node scripts/parity-stations.mjs --out <dir> --label base
 *
 * Why the clock and not patience: rain is a function of
 * `state.clock.elapsedTime` snapped to `TIMING.rainFps`, traffic and the sign
 * board are continuous functions of the same clock, and the camera settles
 * through a damped spring. "Wait two seconds" therefore cannot give two
 * identical pictures — the frames land at different clock values. Playwright's
 * `page.clock.install()` does not stop requestAnimationFrame on this page (it
 * keeps firing on the wall clock), so this harness patches `performance.now`
 * before the bundle boots: three's Clock integrates the patched value, so the
 * scene's time is the harness's frame count and nothing else. Each step
 * advances 16 ms and waits for exactly one render tick.
 *
 * The capture is the composited 1440x900 frame — the panel and HUD are part of
 * the page — and the measurement region is `scripts/gates.mjs`'s render region,
 * re-exported by `scripts/parity/measure.mjs` so the two instruments cannot
 * disagree about what "the render" is.
 *
 * Exits non-zero if the canvas never came alive, and prints the run-to-run
 * pixel delta, which is the floor every cross-build delta has to be compared
 * against.
 */
import { chromium } from "playwright";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { assertRegionMatchesGates, diffPair, openRuler, regionFor } from "./parity/measure.mjs";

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

const url = argv.url || process.env.URL || "http://127.0.0.1:4342/";
const outDir = argv.out;
if (!outDir) {
  console.log("usage: node scripts/parity-stations.mjs --out <dir> [--label base] [--commit <sha>] [--url http://127.0.0.1:4342/] [--reps 2]");
  process.exit(1);
}
const label = argv.label || "capture";
const reps = Number(argv.reps || 2);
/** `--size WxH`; the region scales with the frame the same way `gates.mjs` does. */
const [vw, vh] = (argv.size || "1440x900").split("x").map(Number);
/** `--probe uBarrel`: report the value the page actually uploads for a float uniform. */
const probe = argv.probe || null;
const STEP = 16;
const WARM_FRAMES = 30;
const SETTLE_FRAMES = 125;

/**
 * k solved off `altitudeAt` in src/islands/world/descent.ts (log-spaced
 * ALT_KEYS): 0 -> 2000 m, 0.35 -> 380 m, 0.599 -> 47 m, 1 -> 2.3 m. The
 * altitude that actually landed is read back from the HUD and from
 * `window.__world.alt`, never assumed.
 */
const STATIONS = [
  { id: "s0-orbit", k: 0, altRequested: 2000 },
  { id: "s1-380m", k: 0.35, altRequested: 380 },
  { id: "s2-47m", k: 0.599, altRequested: 47 },
  { id: "s3-street", k: 1, altRequested: 2.3 }
];

const INIT = `
  (() => {
    let t = 0;
    Object.defineProperty(window, "__vt", {
      value: { now: () => t, advance: (ms) => { t += ms; } },
      configurable: false
    });
    performance.now = () => t;
  })();
`;

/**
 * Reads a named float uniform out of the live program without touching product
 * source: tag every location with the name it was asked for, then record what
 * `uniform1f` is actually handed. three caches uploads, so a value that never
 * changes is seen once per program — enough to say what the frame was drawn with.
 */
const probeInit = (name) => `
  (() => {
    const want = ${JSON.stringify(name)};
    const names = new WeakMap();
    const seen = { last: null, count: 0, values: [] };
    Object.defineProperty(window, "__uniform", { value: seen, configurable: false });
    const patch = (proto) => {
      const gl = proto.getUniformLocation;
      proto.getUniformLocation = function (program, n) {
        const loc = gl.call(this, program, n);
        if (loc) names.set(loc, String(n));
        return loc;
      };
      const u1 = proto.uniform1f;
      proto.uniform1f = function (loc, v) {
        if (names.get(loc) === want) {
          seen.last = v;
          seen.count += 1;
          if (!seen.values.includes(v)) seen.values.push(v);
        }
        return u1.call(this, loc, v);
      };
    };
    patch(WebGL2RenderingContext.prototype);
    if (typeof WebGLRenderingContext !== "undefined") patch(WebGLRenderingContext.prototype);
  })();
`;

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const readB64 = async (path) => (await readFile(path)).toString("base64");

const commit = argv.commit || (() => {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
})();

await assertRegionMatchesGates();
const region = regionFor(vw, vh);
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  headless: argv.headless === "1",
  args: ["--hide-scrollbars", "--force-device-scale-factor=1"]
});
const ruler = await openRuler(browser);

async function capture(rep) {
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });

  await page.addInitScript(INIT);
  if (probe) await page.addInitScript(probeInit(probe));
  await page.goto(url, { waitUntil: "load" });

  // `src/pages/ink-gate.astro` carries an unscoped `html, body { height: 100%;
  // overflow: hidden }` and `cssCodeSplit: false` ships it on every page, so `/`
  // cannot scroll: `scrollHeight == innerHeight`, the descent never leaves 2000 m,
  // and four stations silently become four copies of the orbit frame. Put the
  // document's own scroll back, identically on every tree being compared, and say
  // so in the summary — both sides carrying the same rule still leaves a real delta.
  await page.addStyleTag({ content: "html, body { height: auto !important; overflow: visible !important; }" });

  const gpu = await page.evaluate(() => {
    const c = document.createElement("canvas").getContext("webgl2");
    const d = c && c.getExtension("WEBGL_debug_renderer_info");
    return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : "none";
  });

  // Everything below happens at virtual time 0: the scene is frozen while the
  // network and the deferred hero load catch up, so load duration cannot move
  // the picture.
  await page.waitForFunction(() => document.documentElement.dataset.city === "ready", null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForLoadState("networkidle");
  await new Promise((r) => setTimeout(r, 1500));

  const step = async (n) => {
    for (let i = 0; i < n; i += 1) {
      await page.evaluate((s) => {
        window.__vt.advance(s);
        return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, STEP);
    }
  };

  await step(WARM_FRAMES);

  const frames = [];
  for (const station of STATIONS) {
    await page.evaluate((k) => {
      const d = document.scrollingElement;
      window.scrollTo({ top: Math.round(k * (d.scrollHeight - innerHeight)), behavior: "instant" });
    }, station.k);
    await step(SETTLE_FRAMES);

    const state = await page.evaluate(() => ({
      altHud: Number(document.getElementById("alt-value")?.textContent),
      altM: window.__world?.alt ?? null,
      k: window.__world?.k ?? null,
      calls: window.__calls ?? null,
      frames: Number(document.documentElement.dataset.frames || 0),
      virtualMs: window.__vt.now(),
      scrollY: window.scrollY,
      maxScroll: document.documentElement.scrollHeight - innerHeight
    }));
    const uniform = probe ? await page.evaluate(() => window.__uniform ?? null) : null;
    const buf = await page.screenshot();
    const file = `${station.id}-r${rep}.png`;
    await writeFile(join(outDir, file), buf);
    frames.push({
      station: station.id,
      kRequested: station.k,
      kSettled: state.k,
      altRequested: station.altRequested,
      altM: state.altM,
      altHud: state.altHud,
      drawCalls: state.calls,
      scrollY: state.scrollY,
      maxScroll: state.maxScroll,
      framesAtCapture: state.frames,
      virtualMs: state.virtualMs,
      ...(probe ? { uniform: { name: probe, ...uniform } } : {}),
      file,
      bytes: buf.length,
      sha256: sha256(buf)
    });
    console.log(
      `${label} rep${rep} ${station.id}: k=${station.k} alt=${state.altHud} m (${state.altM?.toFixed(2)}), calls=${state.calls}, ` +
        `frames=${state.frames}, vt=${state.virtualMs}ms, ${(buf.length / 1e3).toFixed(0)} KB` +
        (probe ? `, ${probe}=${uniform?.last}` : "")
    );
  }

  await page.close();
  return { rep, gpu, errors, frames };
}

const runs = [];
for (let rep = 0; rep < reps; rep += 1) runs.push(await capture(rep));

// Run-to-run determinism: same build, same station, independent page loads.
const floor = [];
for (let a = 0; a < runs.length; a += 1) {
  for (let b = a + 1; b < runs.length; b += 1) {
    for (let i = 0; i < STATIONS.length; i += 1) {
      const fa = runs[a].frames[i];
      const fb = runs[b].frames[i];
      const A = await readB64(join(outDir, fa.file));
      const B = await readB64(join(outDir, fb.file));
      const d = await diffPair(ruler, A, B, region);
      floor.push({
        pair: `r${a}/r${b}`,
        station: fa.station,
        shaEqual: fa.sha256 === fb.sha256,
        alt: `${fa.altHud}/${fb.altHud}`,
        changed: d.changed,
        changedPct: d.changedPct,
        maxAbs: d.maxAbs
      });
      console.log(
        `floor ${fa.station} r${a} vs r${b}: ${fa.sha256 === fb.sha256 ? "bit-identical" : "DIFFERS"} ` +
          `${d.changed} px (${d.changedPct.toFixed(4)}%), max |d| ${d.maxAbs}`
      );
    }
  }
}

const worst = floor.reduce((m, f) => Math.max(m, f.changed), 0);
const allIdentical = floor.every((f) => f.shaEqual);
const deadCanvas = runs.some((r) =>
  r.frames.some((f) => !f.drawCalls || f.virtualMs === 0 || f.altM === null)
);
// A page that cannot scroll returns four copies of the orbit frame, which diffs
// to zero against any build — the most convincing false zero this harness can
// print. Refuse the reading instead.
const stuckDescent = runs.some((r) => r.frames.some((f) => !(f.maxScroll > 0)));
const offStation = runs.some((r) => r.frames.some((f) => Math.abs(f.altM - f.altRequested) > f.altRequested * 0.02));

const summary = {
  label,
  capturedAt: new Date().toISOString(),
  commit,
  url,
  viewport: { width: vw, height: vh, deviceScaleFactor: 1 },
  renderer: runs[0].gpu,
  clock: { pinned: "performance.now patched before boot", stepMs: STEP, warmFrames: WARM_FRAMES, settleFrames: SETTLE_FRAMES },
  scrollOverride: "html, body { height: auto; overflow: visible } — the ink-gate stylesheet leaks `overflow: hidden` onto `/` and the descent cannot scroll without it",
  region: { ...region, source: "scripts/gates.mjs (x >= round(W*0.46), 57 <= y <= H-64)" },
  stations: runs[0].frames,
  runs: runs.map((r) => ({ rep: r.rep, errors: r.errors, frames: r.frames.map((f) => f.framesAtCapture) })),
  determinism: { reps, allIdentical, maxDifferingPixels: worst, pairs: floor }
};

await writeFile(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
await ruler.close();
await browser.close();

const pageErrors = runs.flatMap((r) => r.errors);
if (pageErrors.length) console.log(`page errors:\n  ${pageErrors.slice(0, 5).join("\n  ")}`);
if (deadCanvas) {
  console.log("FAIL: a station was captured without draw calls or without a clock — the canvas was not alive");
  process.exit(2);
}
if (stuckDescent) {
  console.log("FAIL: the document did not scroll — the stations were not taken; this reading is void");
  process.exit(4);
}
if (offStation) {
  console.log("FAIL: a station settled away from its requested altitude — the descent did not reach it");
  process.exit(5);
}
if (pageErrors.length) {
  console.log("FAIL: console errors on the page");
  process.exit(3);
}
if (!allIdentical) {
  console.log(`note: run-to-run noise is ${worst} px, not zero — cross-build deltas must be read against that floor`);
}
console.log(`\n${label}: ${STATIONS.length} stations x ${reps} runs -> ${outDir}`);
