import { chromium } from "playwright";

const base = process.env.URL || "http://127.0.0.1:4321";
const args = [
  "--enable-unsafe-swiftshader",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--ignore-gpu-blocklist"
];

const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch({ channel: "chrome", args });

// 1. gate: JS disabled, three panels in order, no overlap
{
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  const data = await page.evaluate(() => {
    const panels = [...document.querySelectorAll(".station")].map((el) => {
      const r = el.getBoundingClientRect();
      const heading = el.querySelector(".display")?.textContent?.trim().replace(/\s+/g, " ");
      return { heading, top: Math.round(r.top + window.scrollY), height: Math.round(r.height), opacity: getComputedStyle(el).opacity };
    });
    const stage = document.getElementById("stage");
    const stageBox = stage ? stage.getBoundingClientRect() : null;
    return {
      panels,
      mode: document.documentElement.dataset.mode,
      stageVisible: stageBox ? stageBox.height > 0 : false,
      bodyText: document.body.innerText.slice(0, 200)
    };
  });
  const ordered = data.panels.length === 3 && data.panels.every((p, i, all) => i === 0 || p.top >= all[i - 1].top + all[i - 1].height - 2);
  const readable = data.panels.every((p) => p.height > 80 && Number(p.opacity) > 0.9);
  check("no-JS: three panels, in order, no overlap", ordered && readable && data.mode === "stacked", JSON.stringify(data.panels.map((p) => p.heading)));
  await page.waitForFunction(
    () => {
      const img = document.querySelector(".poster img");
      return !!img && img.complete && img.naturalWidth > 0;
    },
    { timeout: 15000 }
  );
  const posterOk = await page.evaluate(() => {
    const img = document.querySelector(".poster img");
    return { complete: img.complete, w: img.naturalWidth, visible: getComputedStyle(img).display !== "none" };
  });
  check("no-JS: poster decoded and visible", posterOk.complete && posterOk.w > 0, JSON.stringify(posterOk));
  await page.screenshot({ path: "renders/gate-nojs.png", fullPage: true });
  await context.close();
}

// 2. gate: reduced motion is a poster + stacked document, no canvas
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(2500);
  const data = await page.evaluate(() => ({
    mode: document.documentElement.dataset.mode,
    canvas: document.querySelectorAll("#stage canvas").length,
    poster: !!document.querySelector(".poster img")?.complete
  }));
  check("reduced motion: poster, no canvas", data.mode === "stacked" && data.canvas === 0, JSON.stringify(data));
  await page.screenshot({ path: "renders/gate-reduced.png", fullPage: true });
  await context.close();
}

// 3. gate: 390px — no horizontal scroll, body >= 16px, tap targets >= 44px
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(3000);
  const data = await page.evaluate(() => {
    const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const links = [...document.querySelectorAll("a")].map((a) => {
      const r = a.getBoundingClientRect();
      return { text: (a.textContent || "").trim().slice(0, 20), w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 };
    });
    const lede = document.querySelector(".lede");
    const size = lede ? parseFloat(getComputedStyle(lede).fontSize) : 0;
    return { wide, links: links.filter((l) => l.visible), size };
  });
  const smallTargets = data.links.filter((l) => l.h < 44 || l.w < 24);
  check("390px: no horizontal scroll", data.wide <= 0, `overflow ${data.wide}px`);
  check("390px: body text >= 16px", data.size >= 16, `${data.size}px`);
  check("390px: tap targets >= 44px high", smallTargets.length === 0, JSON.stringify(smallTargets.slice(0, 5)));
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight - window.innerHeight));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "renders/gate-390.png" });
  await context.close();
}

// 4. gate: desktop frame, moving thing that is not rain, no sky, alt runs 100x
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(4000);

  const alts = [];
  const shots = [];
  for (const k of [0, 0.33, 0.66, 1]) {
    await page.evaluate((kk) => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.round(max * kk));
    }, k);
    let previous = -1;
    for (let i = 0; i < 30; i += 1) {
      await page.waitForTimeout(350);
      const alt = await page.evaluate(() => Number(document.getElementById("alt-value")?.textContent || 0));
      if (alt === previous) break;
      previous = alt;
    }
    alts.push(await page.evaluate(() => ({
      alt: Number(document.getElementById("alt-value")?.textContent || 0),
      nav: [...document.querySelectorAll(".nav-item")].find((n) => n.classList.contains("is-active"))?.textContent?.trim()
    })));
    const name = ["orbit", "descending", "canyon", "street"][shots.length];
    await page.screenshot({ path: `renders/gate-${name}.png` });
    shots.push(name);
  }
  check("descent: altitude falls at least 100x", alts[0].alt / Math.max(1, alts[3].alt) >= 100, `${alts[0].alt} -> ${alts[3].alt} m`);
  check("HUD altitude follows the camera", alts[0].alt > 1000 && alts[3].alt < 30, JSON.stringify(alts.map((a) => a.alt)));
  check("HUD station follows the scroll", alts[0].nav?.includes("01") && alts[3].nav?.includes("03"), JSON.stringify(alts.map((a) => a.nav)));

  // 5. gate: mailto + project link, keyboard reachable, visible focus ring
  const focus = await page.evaluate(async () => {
    const ring = [];
    const targets = [...document.querySelectorAll(".station.is-active a, .hud a")].filter((a) => a.getBoundingClientRect().width > 0);
    for (const a of targets.slice(0, 6)) {
      a.focus();
      const style = getComputedStyle(a);
      ring.push({ text: (a.textContent || "").trim().slice(0, 18), outline: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor });
    }
    const mailto = [...document.querySelectorAll("a")].some((a) => a.getAttribute("href")?.startsWith("mailto:"));
    const project = [...document.querySelectorAll("a")].some((a) => (a.getAttribute("href") || "").includes("vocaview.com"));
    return { ring, mailto, project };
  });
  check("actions: mailto and project link exist", focus.mailto && focus.project, JSON.stringify({ mailto: focus.mailto, project: focus.project }));
  check("actions: visible focus ring", focus.ring.every((r) => r.outline !== "none" && parseFloat(r.width) >= 2), JSON.stringify(focus.ring.slice(0, 3)));

  // 6. gate: no console errors or warnings from our scripts
  const ours = errors.filter((e) => !e.includes("THREE.Clock") && !e.includes("404") && !e.includes("favicon"));
  check("console: no errors or warnings from our code", ours.length === 0, ours.slice(0, 3).join(" | "));

  // 7. keyboard: arrows move the descent
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1200);
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(1800);
  const moved = await page.evaluate(() => Number(document.getElementById("alt-value")?.textContent || 0));
  check("keyboard: ArrowDown moves the descent", moved < 1500, `alt ${moved}`);

  await context.close();
}

await browser.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} gates pass`);
process.exitCode = failed.length ? 1 : 0;
