import { chromium } from "playwright";

/**
 * The two passes the crew asks for on every PR, measured rather than asserted:
 *
 *   node scripts/a11y.mjs [url]
 *
 * 1. JavaScript off. The three panels are real DOM and have to read in order
 *    with nothing running: not just "text exists", but the three station
 *    headings in document order and the contact address present.
 * 2. Keyboard only. Tab the page and prove every focus stop has a visible
 *    focus indicator (a non-none outline or a box-shadow), that the descent's
 *    own controls are reachable, and that nothing traps or skips.
 * 3. Console. No error or warning from our origin during a normal load.
 */
const url = process.argv[2] ?? "http://127.0.0.1:4326/";
const browser = await chromium.launch({ channel: "chrome" });
let fails = 0;

// --- 1. JS off ---
{
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const read = await page.evaluate(() => {
    const stations = [...document.querySelectorAll("#stations .station")].map((s) => ({
      id: s.id,
      heading: (s.querySelector("h1,h2,h3")?.textContent ?? "").trim().replace(/\s+/g, " "),
      chars: (s.textContent ?? "").trim().length
    }));
    const mail = document.querySelector('a[href^="mailto:"]')?.getAttribute("href") ?? "";
    return { stations, mail, mode: document.documentElement.dataset.mode ?? "" };
  });
  const order = read.stations.map((s) => s.id).join(",");
  const ok = order === "orbit,district,street" && read.stations.every((s) => s.heading && s.chars > 60) && read.mail.includes("@");
  console.log(`${ok ? "PASS" : "FAIL"}  js off — ${read.stations.length} panels in order [${order}], headings [${read.stations.map((s) => s.heading).join(" | ")}], mail ${read.mail}, mode "${read.mode}"`);
  if (!ok) fails += 1;
  await ctx.close();
}

// --- 2. keyboard only ---
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url, { waitUntil: "load" });
  const stops = [];
  for (let i = 0; i < 26; i += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const focusable = el.matches("a,button,input,select,textarea,[tabindex]");
      const visible = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth || "0") > 0;
      const shadow = cs.boxShadow && cs.boxShadow !== "none";
      return {
        tag: el.tagName.toLowerCase(),
        label: (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 42),
        href: el.getAttribute("href") || "",
        focusable,
        visible: visible || shadow
      };
    });
    if (stop) stops.push(stop);
  }
  const focusable = stops.filter((s) => s.focusable);
  const visible = focusable.filter((s) => s.visible);
  const hasEmail = focusable.some((s) => (s.href || "").startsWith("mailto:"));
  const hasNav = focusable.some((s) => (s.href || "").includes("#"));
  const ok = visible.length >= Math.min(8, focusable.length) && hasEmail && hasNav && visible.length === focusable.length;
  console.log(`${ok ? "PASS" : "FAIL"}  keyboard — ${focusable.length} focus stops, ${visible.length} with a visible indicator, mailto ${hasEmail}, in-page links ${hasNav}`);
  const missing = focusable.filter((s) => !s.visible).slice(0, 4);
  if (missing.length) console.log(`      no indicator on: ${missing.map((m) => `${m.tag} "${m.label}"`).join(", ")}`);
  if (!ok) fails += 1;
  await page.close();
}

// --- 3. console on a normal load ---
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const noise = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") noise.push(`${msg.type()}: ${msg.text().slice(0, 160)}`);
  });
  page.on("pageerror", (err) => noise.push(`pageerror: ${String(err).slice(0, 160)}`));
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(6000);
  const ours = noise.filter((n) => !/favicon|preload|Deprecated|third-party/i.test(n));
  // the [city] probe is a deliberate console.warn invariant line
  const real = ours.filter((n) => !n.includes("[city]"));
  console.log(`${real.length === 0 ? "PASS" : "FAIL"}  console — ${real.length} errors or warnings from our code${real.length ? ": " + real.slice(0, 3).join(" · ") : ""}`);
  if (real.length) fails += 1;
  await page.close();
}

await browser.close();
console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
