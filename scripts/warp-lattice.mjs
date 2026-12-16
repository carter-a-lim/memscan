/**
 * One frame of the locked film, photographed only once the hero towers are
 * actually in the scene — for measuring the Ben-Day lattice under the barrel
 * warp, before and after.
 *
 *   node scripts/warp-lattice.mjs --url=http://127.0.0.1:4342 --out=<dir> --label=before
 *
 * Why it exists next to `shoot-cutscene.mjs`: that script screenshots as soon
 * as the driver answers, and `Prototype` mounts `HeroModels` inside a
 * `Deferred` (idle callback -> Suspense -> glTF decode), so at low fps the
 * shot lands before the merge. On this scene the two readings are
 * indistinguishable from a shader regression, which is the trap
 * `handoffs/MEMS-23/fishbowl-placement.md` lists.
 *
 * The readiness signal is `window.__heroes.ready` where the build has it. At
 * `dca41003` — the base this milestone is measured against — `HeroModels` does
 * not set that global, so the fallback is the draw-call count settling: the
 * heroes are four merged meshes in four material families, so their arrival is
 * a step in `renderer.info.render.calls` that never comes back down. The
 * settled number is printed either way, and the frame is diffed against
 * MEMS-23's capture of the same tree afterwards: a capture whose towers are
 * missing cannot match it.
 *
 *   --url     preview root                    http://127.0.0.1:4342
 *   --route   path                            /cutscene
 *   --frame   film frame to step to           1739
 *   --out     directory for the PNG + sidecar
 *   --label   file stem                       before | after
 *   --reps    independent page loads          2
 *   --settle  ms between the step and the shot 1400
 *   --size    WxH                             1440x900
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const argv = {};
for (const a of process.argv.slice(2)) {
  const raw = a.replace(/^--/, "");
  const at = raw.indexOf("=");
  if (at < 0) argv[raw] = "1";
  else argv[raw.slice(0, at)] = raw.slice(at + 1);
}

const base = (argv.url || process.env.URL || "http://127.0.0.1:4342").replace(/\/$/, "");
const route = argv.route || "/cutscene";
const frame = Number(argv.frame || 1739);
const out = argv.out || join(root, "renders", "warp-lattice");
const label = argv.label || "shot";
const reps = Number(argv.reps || 2);
const settle = Number(argv.settle || 1400);
const [W, H] = (argv.size || "1440x900").split("x").map(Number);

const head = (() => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
})();

await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1", "--use-angle=d3d11", "--use-gl=angle"]
});

const rows = [];

for (let rep = 0; rep < reps; rep += 1) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const noise = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text().slice(0, 160)}`);
  });
  page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));

  await page.goto(`${base}${route}`, { waitUntil: "load" });

  const renderer = await page.evaluate(() => {
    const c = document.createElement("canvas").getContext("webgl2");
    const d = c && c.getExtension("WEBGL_debug_renderer_info");
    return d ? String(c.getParameter(d.UNMASKED_RENDERER_WEBGL)) : "none";
  });
  if (/swiftshader|llvmpipe|software|basic render/i.test(renderer)) {
    console.log(`FAIL the WebGL2 context is a software raster (${renderer}); a software render is not a capture`);
    await page.close();
    await browser.close();
    process.exit(2);
  }

  const ready = await page
    .waitForFunction(() => window.__cutscene?.ready === true, null, { timeout: 60000 })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    console.log(`FAIL ${route} never reported window.__cutscene.ready`);
    if (noise.length) console.log(noise.slice(0, 6).join("\n"));
    await page.close();
    await browser.close();
    process.exit(1);
  }

  await page.waitForLoadState("networkidle");

  // The hero merge: the global where the build has one, else a settled
  // draw-call count. Either way the number that came out is reported.
  const viaGlobal = await page
    .waitForFunction(() => window.__heroes?.ready === true, null, { timeout: 6000 })
    .then(() => true)
    .catch(() => false);
  let heroes = null;
  if (viaGlobal) {
    heroes = await page.evaluate(() => window.__heroes);
  } else {
    const settled = await page.evaluate(async () => {
      const sample = () => new Promise((r) => requestAnimationFrame(() => r(window.__cutscene.calls())));
      let prev = -1;
      let same = 0;
      let calls = 0;
      let frames = 0;
      for (let i = 0; i < 900 && same < 40; i += 1) {
        calls = await sample();
        frames += 1;
        if (calls === prev) same += 1;
        else same = 0;
        prev = calls;
      }
      return { calls, frames, stable: same >= 40 };
    });
    heroes = { ready: settled.stable, via: "draw-call settle", ...settled };
  }

  const stepped = await page.evaluate(async (f) => {
    window.__cutscene.step((f - 1) / 60);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return window.__cutscene.telemetry();
  }, frame);

  await page.waitForTimeout(settle);
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

  const live = await page.evaluate(() => ({
    calls: window.__cutscene.calls(),
    fps: window.__cutscene.fps(),
    band: window.__cutscene.band(),
    pose: window.__cutscene.pose(),
    tele: window.__cutscene.telemetry()
  }));

  const file = `${label}-${frame}-r${rep}.png`;
  await page.screenshot({ path: join(out, file) });

  const row = {
    label,
    rep,
    frame,
    file,
    head,
    route,
    size: `${W}x${H}`,
    renderer,
    heroes,
    calls: live.calls,
    fps: live.fps,
    band: live.band,
    pose: live.pose,
    telemetry: live.tele,
    stepped,
    console: noise.slice(0, 6)
  };
  rows.push(row);
  console.log(
    `${label} r${rep} f${frame}: t=${Number(live.tele?.t).toFixed(4)} band=${live.band} pose=${live.pose} ` +
      `fov=${live.tele?.fov} calls=${live.calls} heroes=${JSON.stringify(heroes)} -> ${file}`
  );
  if (noise.length) console.log(`  ${noise.length} console message(s): ${noise.slice(0, 3).join(" | ")}`);
  await page.close();
}

await browser.close();

const summary = {
  label,
  capturedAt: new Date().toISOString(),
  head,
  url: `${base}${route}`,
  frame,
  size: `${W}x${H}`,
  settleMs: settle,
  runs: rows,
  callsAgree: new Set(rows.map((r) => r.calls)).size === 1,
  framesAgree: new Set(rows.map((r) => Number(r.telemetry?.t).toFixed(6))).size === 1
};
await writeFile(join(out, `${label}-${frame}.json`), JSON.stringify(summary, null, 2));
console.log(`sidecar ${join(out, `${label}-${frame}.json`)}`);

if (rows.some((r) => Number(r.telemetry?.t).toFixed(4) !== ((frame - 1) / 60).toFixed(4))) {
  console.log("FAIL the frame did not land where it was asked to land");
  process.exit(3);
}
