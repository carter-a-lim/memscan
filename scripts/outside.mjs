import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The page outside the canvas, measured instead of asserted.
 *
 *   node scripts/outside.mjs [url] [outDir]
 *
 * Three ways a visitor arrives without the render:
 *   reduced  prefers-reduced-motion: reduce, emulated through the media flag
 *   nogl     WebGL refuses to create a context, so hasWebGL() is false
 *   nojs     JavaScript off, so the document is whatever the server sent
 *
 * For each, at three viewports: the mode the page settled in, whether a canvas
 * ever appeared, whether the poster decoded, whether the three stations read in
 * document order with real links, and whether the document scrolls without
 * sideways overflow. Screenshots land in outDir.
 */
const url = process.argv[2] ?? "http://127.0.0.1:4326/";
const outDir = process.argv[3] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "renders", "outside");

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 }
];

mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1"]
});

let fails = 0;
const rows = [];

const probe = () => {
  const root = document.documentElement;
  const stations = [...document.querySelectorAll("#stations .station")].map((s) => {
    const heading = s.querySelector("h1,h2,h3");
    const links = [...s.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
    return {
      id: s.id,
      heading: (heading?.textContent ?? "").trim().replace(/\s+/g, " "),
      chars: (s.textContent ?? "").trim().length,
      links,
      inert: s.hasAttribute("inert"),
      hidden: getComputedStyle(s).visibility === "hidden" || getComputedStyle(s).display === "none"
    };
  });
  const poster = document.querySelector(".poster img");
  const stage = document.getElementById("stage");
  return {
    mode: root.dataset.mode ?? "",
    city: root.dataset.city ?? "",
    rm: root.dataset.rm ?? "",
    canvas: stage ? stage.querySelectorAll("canvas").length : -1,
    poster: poster
      ? {
          src: poster.getAttribute("src"),
          natural: poster.naturalWidth,
          shown: getComputedStyle(poster).display !== "none" && poster.getBoundingClientRect().height > 40
        }
      : null,
    stations,
    docHeight: document.documentElement.scrollHeight,
    viewport: window.innerHeight,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    hud: getComputedStyle(document.querySelector(".hud")).display
  };
};

async function run(mode, vp) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    javaScriptEnabled: mode !== "nojs",
    reducedMotion: mode === "reduced" ? "reduce" : "no-preference"
  });
  if (mode === "nogl") {
    // The real refusal path: hasWebGL() asks for a context and gets null.
    await ctx.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (typeof type === "string" && type.toLowerCase().includes("webgl")) return null;
        return real.call(this, type, ...rest);
      };
    });
  }

  const page = await ctx.newPage();
  const noise = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text().slice(0, 120)}`);
  });
  page.on("pageerror", (e) => noise.push(`pageerror: ${String(e).slice(0, 120)}`));

  await page.goto(url, { waitUntil: mode === "nojs" ? "domcontentloaded" : "load" });
  // The city mounts on an idle callback with a 2.5 s timeout; give the no-WebGL
  // path time to reach its own conclusion rather than sampling mid-decision.
  await page.waitForTimeout(mode === "nojs" ? 600 : 5000);

  const state = await page.evaluate(probe);
  const order = state.stations.map((s) => s.id).join(",");
  const headings = state.stations.map((s) => s.heading);
  const allReadable = state.stations.every((s) => s.heading && s.chars > 60 && !s.inert && !s.hidden);
  const realLinks = state.stations.every((s) => s.links.length > 0);
  const mailto = state.stations.some((s) => s.links.some((h) => h.startsWith("mailto:")));

  const checks = {
    stacked: state.mode === "stacked",
    noCanvas: state.canvas === 0,
    poster: Boolean(state.poster && state.poster.natural > 0 && state.poster.shown),
    order: order === "orbit,district,street",
    readable: allReadable,
    links: realLinks && mailto,
    scrolls: state.docHeight > state.viewport * 1.4,
    noOverflowX: state.overflowX <= 1,
    noHud: state.hud === "none"
  };
  if (mode === "nogl") checks.fallback = state.city === "failed";
  if (mode === "reduced") checks.rmFlag = state.rm === "1";

  const bad = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (bad.length) fails += 1;

  const tag = `${mode}-${vp.name}`;
  await page.screenshot({ path: join(outDir, `${tag}-top.png`) });
  await page.screenshot({ path: join(outDir, `${tag}-full.png`), fullPage: true });

  rows.push({
    tag,
    mode: state.mode,
    city: state.city,
    canvas: state.canvas,
    poster: state.poster ? `${state.poster.natural}px` : "none",
    doc: `${state.docHeight}/${state.viewport}`,
    overflowX: state.overflowX,
    headings,
    bad,
    noise: noise.filter((n) => !/favicon|preload|Deprecated|third-party/i.test(n))
  });

  await ctx.close();
}

for (const mode of ["reduced", "nogl", "nojs"]) {
  for (const vp of VIEWPORTS) await run(mode, vp);
}

await browser.close();

for (const r of rows) {
  console.log(
    `${r.bad.length ? "FAIL" : "PASS"}  ${r.tag.padEnd(18)} mode=${r.mode}${r.city ? ` city=${r.city}` : ""} canvas=${r.canvas} poster=${r.poster} doc=${r.doc} overflowX=${r.overflowX}`
  );
  console.log(`      ${r.headings.join(" | ")}`);
  if (r.bad.length) console.log(`      failed: ${r.bad.join(", ")}`);
  if (r.noise.length) console.log(`      console: ${r.noise.slice(0, 3).join(" · ")}`);
}
console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
