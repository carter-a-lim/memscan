/**
 * The panel's photographs, at the two sizes the crew judges every surface at.
 *
 *   node scripts/panel-shots.mjs [url] [outDir]
 *
 * Four modes at 1440×900 and 390×844, plus a reduced-motion capture of the menu
 * and the numbers behind the reduced-motion claim (animation and transition
 * durations are read off the element, not assumed from the stylesheet).
 *
 * A capture counts only once it has been looked at: the script also prints each
 * frame's panel rect and the count of elements wider than the viewport, so an
 * overflow cannot pass as a picture.
 */

import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const url = process.argv[2] ?? "http://127.0.0.1:4346";
const out = process.argv[3] ?? "renders/MEMS-20";
mkdirSync(out, { recursive: true });

const FRAMES = [
  ["bio", "?open=bio"],
  ["case", "?open=case&id=project-vocaview"],
  ["story", "?open=story&id=story-market"],
  ["menu-dossier", "?open=menu&tab=dossier"],
  ["menu-loadout", "?open=menu&tab=loadout"],
  ["menu-achievements", "?open=menu&tab=achievements"],
  ["menu-links", "?open=menu&tab=links"]
];

const SIZES = [
  [1440, 900],
  [768, 1024],
  [390, 844]
];

const browser = await chromium.launch({ channel: "chrome" });
let fails = 0;

for (const [width, height] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const noise = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));

  for (const [name, query] of FRAMES) {
    await page.goto(`${url}/panel/${query}`, { waitUntil: "load" });
    await page.waitForTimeout(420);
    const info = await page.evaluate(() => {
      const panel = document.querySelector(".pnl");
      const rect = panel?.getBoundingClientRect();
      const wide = [...document.querySelectorAll(".pnl *")].filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && (box.right > window.innerWidth + 1 || box.left < -1);
      }).length;
      return {
        mode: panel?.getAttribute("data-mode") ?? null,
        rect: rect ? [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)] : null,
        wide,
        scrollW: document.documentElement.scrollWidth,
        viewW: window.innerWidth
      };
    });
    const ok = info.mode !== null && info.wide === 0 && info.scrollW <= info.viewW;
    if (!ok) fails += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${width}×${height} ${name.padEnd(18)} mode ${info.mode} rect ${JSON.stringify(info.rect)} overflowing ${info.wide} scrollW ${info.scrollW}/${info.viewW}`);
    await page.screenshot({ path: `${out}/${width}-${name}.png` });
  }

  console.log(noise.length ? `console: ${noise.join(" | ")}` : "console: clean");
  await page.close();
}

// Reduced motion: the same surface, drawn the instant it is asked for. The
// durations are read off the element itself, at the first frame it exists —
// a stylesheet claim is not a measurement.
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(`${url}/panel/?open=menu&tab=dossier`, { waitUntil: "load" });
  const rm = await page.evaluate(async () => {
    const seen = await new Promise((resolve) => {
      let frames = 0;
      const tick = () => {
        const el = document.querySelector(".pnl");
        if (el) return resolve({ el, frames });
        if ((frames += 1) > 900) return resolve(null);
        requestAnimationFrame(tick);
      };
      tick();
    });
    if (!seen) return { missing: true };
    const cs = getComputedStyle(seen.el);
    return {
      animation: cs.animationDuration,
      name: cs.animationName,
      transition: cs.transitionDuration,
      opacity: cs.opacity,
      framesUntilPresent: seen.frames,
      media: window.matchMedia("(prefers-reduced-motion: reduce)").matches
    };
  });
  const ok = rm.media === true && rm.animation === "0s" && rm.transition === "0s" && rm.opacity === "1";
  if (!ok) fails += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  reduced motion    animation ${rm.animation} (${rm.name}) transition ${rm.transition} opacity ${rm.opacity} present after ${rm.framesUntilPresent} frame(s)`);
  await page.screenshot({ path: `${out}/1440-menu-reduced.png` });
  await page.close();
}

await browser.close();
console.log(fails ? `${fails} frame(s) failed` : "all frames clean");
process.exit(fails ? 1 : 0);
