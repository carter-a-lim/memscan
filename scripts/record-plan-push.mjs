#!/usr/bin/env node
/**
 * The push, recorded in real time for watching.
 *
 *   node scripts/record-plan-push.mjs --out=renders/MEMS-29/plan
 *
 * This is not the master capture. The master numbers come from
 * `seam-c2 --motion push`, which reads the curve's geometry at 400 Hz and never
 * looks at a picture. A stepped 1440 x 900 capture of this scene costs 17 s a
 * frame on this device (measured: 46 frames in 13 minutes), so 301 frames is a
 * 90-minute render and 151 is 43 - too slow to be the way anyone looks at a
 * five-second move.
 *
 * So: the route is played at its own pace and the browser records what it shows.
 * The clip is evidence of what the move looks like; the numbers are evidence of
 * what it does. The sidecar says exactly that, and names the rate and the size so
 * nobody mistakes one for the other.
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readdirSync, renameSync } from "node:fs";
import { join, resolve } from "node:path";

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}
const out = resolve(argv.out || "renders/MEMS-29/plan");
const url = (argv.url || "http://127.0.0.1:4441").replace(/\/$/, "");
mkdirSync(out, { recursive: true });

const dir = join(out, "record");
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  recordVideo: { dir, size: { width: 1440, height: 900 } }
});
const page = await context.newPage();
await page.goto(`${url}/plan?build=0`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 120000 });
await page.evaluate(() => {
  document.documentElement.dataset.capture = "1";
});

// Play the move from the page's own clock, once, then hold the last pose.
const played = await page.evaluate(
  () =>
    new Promise((done) => {
      const start = performance.now();
      const total = window.__plan.push * 1000;
      const tick = () => {
        const t = Math.min(total, performance.now() - start);
        window.__plan.step({ t: t / 1000 });
        if (t < total + 400) requestAnimationFrame(tick);
        else done(window.__plan.telemetry());
      };
      requestAnimationFrame(tick);
    })
);
await page.waitForTimeout(600);
const video = page.video();
await context.close();
await browser.close();

const raw = video ? await video.path() : null;
const webm = join(out, "plan-push-live.webm");
if (raw) renameSync(raw, webm);
const mp4 = join(out, "plan-push-live.mp4");
execFileSync("ffmpeg", ["-v", "error", "-y", "-i", webm, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", "-movflags", "+faststart", mp4]);

const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim().length > 0;
writeFileSync(
  join(out, "plan-push-live.capture.json"),
  JSON.stringify(
    {
      kind: "real-time recording, for viewing",
      notEvidenceOf: "the camera's numbers - those come from seam-c2 --motion push",
      commit: head,
      dirty,
      size: [1440, 900],
      seconds: played.t,
      note: "stepped master capture measured 17 s/frame on this device; this clip is the route played live and recorded",
      last: played
    },
    null,
    1
  )
);
console.log(`recorded ${webm} and ${mp4}`);
console.log(`commit ${head}${dirty ? " + dirty" : ""}, ${played.t ?? "?"} s of move`);
