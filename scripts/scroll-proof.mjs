/**
 * Does the document scroll, driven the way a visitor drives it?
 *
 *   node scripts/scroll-proof.mjs --mode=scroll  --url=http://127.0.0.1:4321 --out=...
 *   node scripts/scroll-proof.mjs --mode=stations --url=http://127.0.0.1:4321 --out=...
 *
 * `scroll` walks `/` from the top to the last station and `/cutscene` from the
 * opening to the last frame of the film at three viewports, using real wheel
 * events and the page's own keys and buttons. Nothing is injected: no CSS, no
 * forced heights, no `__cutscene.step()`. The numbers printed are read from the
 * document after the walk — `scrollHeight`, `innerHeight`, the computed
 * `overflow-y` on `html` and `body`, the scroll position, and the HUD's own
 * altitude, which is bound to the live camera and not to the scroll.
 *
 * `stations` parks the descent on 380 m, 47 m and 2 m the same way (scroll
 * only) and photographs each at 1440x900, for `scripts/gates.mjs`.
 *
 * Hardware ANGLE only; one browser at a time. `astro preview` keeps its
 * manifest from startup, so restart it after every build.
 */
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";

const argv = {};
for (const a of process.argv.slice(2)) {
  const raw = a.replace(/^--/, "");
  const at = raw.indexOf("=");
  if (at < 0) argv[raw] = "1";
  else argv[raw.slice(0, at)] = raw.slice(at + 1);
}

const base = (argv.url || "http://127.0.0.1:4321").replace(/\/$/, "");
const out = argv.out || "scroll-proof";
const mode = argv.mode || "scroll";
const sizes = (argv.sizes || "1440x900,768x1024,390x844").split(",");
const only = argv.routes ? argv.routes.split(",") : ["/", "/cutscene"];
const settle = Number(argv.settle || 1600);

const FALL_END = 23.2 - 1 / 60;
const TOTAL_END = 30.4 - 1 / 60;

await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1", "--use-angle=d3d11", "--use-gl=angle"]
});

const rows = [];
const noise = [];

async function open(w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") noise.push(`${m.type()}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => noise.push(`pageerror: ${e.message}`));
  return page;
}

/** Everything the brief asks for, read off the live document. */
const readDoc = (page) =>
  page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    const cs = (el) => getComputedStyle(el);
    return {
      scrollHeight: html.scrollHeight,
      clientHeight: html.clientHeight,
      innerHeight: window.innerHeight,
      scrollY: Math.round(window.scrollY * 100) / 100,
      maxScroll: Math.max(0, html.scrollHeight - window.innerHeight),
      overflowYHtml: cs(html).overflowY,
      overflowXHtml: cs(html).overflowX,
      overflowYBody: cs(body).overflowY,
      heightHtml: cs(html).height,
      heightBody: cs(body).height,
      mode: html.dataset.mode,
      cityReady: html.dataset.city || null,
      alt: document.getElementById("alt-value")?.textContent ?? null,
      frames: Number(html.dataset.frames || 0)
    };
  });

const readCut = (page) =>
  page.evaluate(() => ({
    t: window.__cutscene?.telemetry().t ?? null,
    band: window.__cutscene?.band() ?? null,
    pose: window.__cutscene?.pose() ?? null,
    calls: window.__cutscene?.calls() ?? null,
    heroes: window.__heroes?.ready === true,
    readout: document.querySelector(".cut-readout")?.textContent?.replace(/\s+/g, " ").trim() ?? null
  }));

/** Real wheel, the way the page hears it. Stops at the bottom or on a stall. */
async function wheelToBottom(page, { dy = 900, max = 400, onTick } = {}) {
  let stall = 0;
  let last = -1;
  for (let i = 0; i < max; i += 1) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(90);
    const at = await page.evaluate(() => ({
      y: window.scrollY,
      max: Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    }));
    if (onTick) await onTick(at);
    if (at.y >= at.max - 2) return { reached: true, at: i + 1, y: at.y, max: at.max };
    if (at.y === last) stall += 1;
    else stall = 0;
    last = at.y;
    if (stall > 25) return { reached: false, at: i + 1, y: at.y, max: at.max };
  }
  const at = await page.evaluate(() => ({
    y: window.scrollY,
    max: Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
  }));
  return { reached: at.y >= at.max - 2, at: max, y: at.y, max: at.max };
}

/** Wait until the altitude readout has stopped moving: the descent is settled. */
async function settleAlt(page, id = "alt-value") {
  let prev = null;
  let steady = 0;
  for (let i = 0; i < 60; i += 1) {
    const v = await page.evaluate((sel) => document.getElementById(sel)?.textContent ?? null, id);
    steady = v === prev ? steady + 1 : 0;
    prev = v;
    if (steady >= 3) return v;
    await page.waitForTimeout(120);
  }
  return prev;
}

async function captureIndex(page, w, h, file, tag) {
  await page.goto(`${base}/`, { waitUntil: "load" });
  const ready = await page
    .waitForFunction(() => document.documentElement.dataset.city === "ready", null, { timeout: 90000 })
    .then(() => true)
    .catch(() => false);
  // The five hero towers mount on an idle callback after the city. A frame taken
  // before they land is a frame with no landmarks in it.
  const heroes = await page
    .waitForFunction(() => window.__heroes?.ready === true, null, { timeout: 90000 })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(settle);
  const top = await readDoc(page);
  await page.screenshot({ path: `${out}/${file}-top.png` });
  const walk = await wheelToBottom(page);
  const altEnd = await settleAlt(page);
  const end = await readDoc(page);
  await page.screenshot({ path: `${out}/${file}-bottom.png` });
  const row = { route: "/", size: `${w}x${h}`, tag, ready, heroes, top, end, anchor: altEnd, wheel: walk, frames: end.frames };
  rows.push(row);
  console.log(
    `/${w}x${h}  ready ${ready} heroes ${heroes}  scrollHeight ${top.scrollHeight} vs innerHeight ${top.innerHeight}  overflow-y html ${top.overflowYHtml} / body ${top.overflowYBody}  wheel ${walk.at} to y ${walk.y}/${walk.max}  alt ${top.alt} m -> ${end.alt} m (anchor ${altEnd})`
  );
  return row;
}

async function captureCutscene(page, w, h, file, tag) {
  await page.goto(`${base}/cutscene`, { waitUntil: "load" });
  const driver = await page
    .waitForFunction(() => window.__cutscene?.ready === true, null, { timeout: 90000 })
    .then(() => true)
    .catch(() => false);
  const heroes = await page
    .waitForFunction(() => window.__heroes?.ready === true, null, { timeout: 90000 })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(settle);
  const top = await readDoc(page);
  const topCut = await readCut(page);
  await page.screenshot({ path: `${out}/${file}-top.png` });

  // Down the film: the lead band, then the held fall, which ends at the
  // document's own bottom. The wheel is the only input here.
  const walk = await wheelToBottom(page);
  await page.waitForTimeout(settle);
  const fallCut = await readCut(page);
  const fallDoc = await readDoc(page);

  // The landing is the visitor's own input, not the stepper: the button where
  // the record does not cover it, the page's own `L` key where it does.
  let landBy = "click";
  await page.click("#cut-land", { timeout: 2500 }).catch(async () => {
    landBy = "key L (the record covers the button)";
    await page.keyboard.press("l");
  });
  await page.waitForTimeout(5400);
  const afterCrash = await readCut(page);

  // The crash hands the scroll back at the street's first frame; the street
  // band runs on what is left of the document.
  const street = await wheelToBottom(page, { dy: 700 });
  await page.waitForTimeout(settle);
  const end = await readDoc(page);
  const endCut = await readCut(page);
  await page.screenshot({ path: `${out}/${file}-bottom.png` });

  const row = {
    route: "/cutscene",
    size: `${w}x${h}`,
    tag,
    driver,
    heroes,
    landBy,
    top,
    topCut,
    fallDoc,
    fallCut,
    afterCrash,
    street,
    end,
    endCut
  };
  rows.push(row);
  console.log(
    `/cutscene ${w}x${h}  driver ${driver} heroes ${heroes}  scrollHeight ${top.scrollHeight} vs innerHeight ${top.innerHeight}  overflow-y html ${top.overflowYHtml} / body ${top.overflowYBody}\n` +
      `    top t ${topCut.t?.toFixed(3)} ${topCut.band} "${topCut.readout}"  ->  fall end t ${fallCut.t?.toFixed(3)} (target ${FALL_END.toFixed(3)})  ->  crash ${afterCrash.band} t ${afterCrash.t?.toFixed(3)}\n` +
      `    street doc ${end.scrollHeight} y ${end.scrollY}/${end.maxScroll} t ${endCut.t?.toFixed(3)} (target ${TOTAL_END.toFixed(3)}) ${endCut.band} "${endCut.readout}"  calls ${endCut.calls}`
  );
  return row;
}

if (mode === "scroll") {
  for (const size of sizes) {
    const [w, h] = size.split("x").map(Number);
    const file = `${size.replace("x", "-")}`;
    if (only.includes("/")) {
      const page = await open(w, h);
      await captureIndex(page, w, h, `index-${file}`, size);
      await page.close();
    }
    if (only.includes("/cutscene")) {
      const page = await open(w, h);
      await captureCutscene(page, w, h, `cutscene-${file}`, size);
      await page.close();
    }
  }
}

/**
 * The three descent stations, parked by scroll alone. `altitudeAt` is
 * log-spaced between keys, so the scroll value for an altitude is found by
 * search on the page rather than assumed: the HUD reads the camera back.
 */
if (mode === "stations") {
  const stations = [
    { alt: 2000, name: "orbit" },
    { alt: 380, name: "380" },
    { alt: 47, name: "47" },
    { alt: 2.3, name: "2" }
  ];
  for (const size of sizes) {
  const [w, h] = size.split("x").map(Number);
  const page = await open(w, h);
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForFunction(() => document.documentElement.dataset.city === "ready", null, { timeout: 90000 });
  const heroes = await page
    .waitForFunction(() => window.__heroes?.ready === true, null, { timeout: 90000 })
    .then(() => true)
    .catch(() => false);
  console.log(`heroes ${heroes}`);
  await page.waitForTimeout(settle);
  for (const s of stations) {
    // Bisect on the scroll position until the live camera altitude — `world.alt`,
    // not the rounded readout — sits on the station. The spring needs a moment
    // to arrive, so each probe waits for the altitude to stop moving.
    const probe = async (y) => {
      await page.evaluate((v) => window.scrollTo(0, v), Math.round(y));
      let last = null;
      let alt = null;
      for (let i = 0; i < 40; i += 1) {
        await page.waitForTimeout(140);
        alt = await page.evaluate(() => window.__world?.alt ?? null);
        if (alt !== null && last !== null && Math.abs(alt - last) < 0.02) break;
        last = alt;
      }
      if (alt !== null && (best.alt === null || Math.abs(alt - s.alt) < Math.abs(best.alt - s.alt))) best = { y: Math.round(y), alt };
      return alt;
    };
    const maxScroll = await page.evaluate(() => Math.max(1, document.documentElement.scrollHeight - window.innerHeight));
    let lo = 0;
    let hi = maxScroll;
    let best = { y: 0, alt: null };
    let alt = await probe(0);
    for (let i = 0; i < 22 && Math.abs(alt - s.alt) > 0.3; i += 1) {
      const mid = (lo + hi) / 2;
      alt = await probe(mid);
      if (alt === null) break;
      if (alt > s.alt) lo = mid;
      else hi = mid;
    }
    // The bisect's last midpoint is not the answer when the station was already
    // satisfied at the top of the document (2000 m sits at scroll 0), so take
    // the probe that actually landed closest rather than the interval midpoint,
    // then refine it: one scroll pixel is about 0.06 m down here.
    for (let y = Math.max(0, best.y - 40); y <= Math.min(maxScroll, best.y + 40); y += 8) await probe(y);
    alt = await probe(best.y);
    const altText = await settleAlt(page);
    const doc = await readDoc(page);
    const calls = await page.evaluate(() => window.__calls ?? null);
    const fps = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let n = 0;
          const t0 = performance.now();
          const tick = () => {
            n += 1;
            if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
            else resolve(Math.round((n * 1000) / (performance.now() - t0)));
          };
          requestAnimationFrame(tick);
        })
    );
    const file = `${out}/station-${s.name}m-${w}x${h}.png`;
    await page.screenshot({ path: file });
    rows.push({ route: "/", size: `${w}x${h}`, station: s.name, target: s.alt, alt, altText, doc, calls, fps, file });
    console.log(`station ${s.name} m  ${w}x${h}  y ${doc.scrollY}/${doc.maxScroll}  alt ${alt?.toFixed(2)} m  HUD ${altText} m  calls ${calls}  fps ${fps}  ${file}`);
  }
  await page.close();
  }
}

if (noise.length) console.log(`${noise.length} console message(s):\n` + noise.slice(0, 8).join("\n"));
await writeFile(`${out}/readings-${mode}.json`, JSON.stringify({ base, mode, rows, noise }, null, 2));
await browser.close();
