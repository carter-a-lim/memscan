#!/usr/bin/env node
/**
 * One rule, and it reads the page two ways so a React island cannot hide from it:
 * **the only text nodes in the document are inside the wall element.**
 *
 *   node scripts/plan-text-gate.mjs
 *   node scripts/plan-text-gate.mjs --url=http://127.0.0.1:4441 --route=/plan
 *   node scripts/plan-text-gate.mjs --wall=[data-wall] --head
 *   node scripts/plan-text-gate.mjs --http          (no browser: the served HTML only)
 *
 * This replaces "no text anywhere". The plan view keeps one wall that carries the
 * district's words; every other caption, HUD, legend and readout is still banned,
 * because a word on the picture is what the frame is not for. So the check is not
 * "does it look clean on my machine": every text node in the body is walked, the
 * subtrees of <script>, <style>, <noscript> and <template> are skipped, and any
 * text node whose ancestor chain does not pass through the wall is printed with
 * where it lives and how long it is.
 *
 * Two scans, because the wall is React and the route is not:
 *   html   the route as served, parsed by the same walker (catches layout copy)
 *   dom    the hydrated page (catches anything an island paints in)
 *
 * The wall is found by `--wall`; the default accepts `[data-wall]`,
 * `[data-plan-wall]`, the host `PlanWall` mounts (`[data-plan-wall-host]`), a
 * `#planwall` id, and any class or id containing "wall", so an implementation only
 * has to say "this element is the wall" once. An absent wall
 * is not a failure by itself — it means nothing may be text anywhere, which is
 * exactly what the old gate held — but the row says so plainly instead of
 * passing in silence.
 *
 * The <head> is out of frame (`<title>`, the description) and is reported, not
 * failed; `--head` includes it in the tally for anyone who wants the stricter read.
 */
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const argv = {};
for (const a of process.argv.slice(2)) {
  const s = a.replace(/^--/, "");
  const i = s.indexOf("=");
  argv[i < 0 ? s : s.slice(0, i)] = i < 0 ? "1" : s.slice(i + 1);
}

const base = (argv.url || "http://127.0.0.1:4441").replace(/\/$/, "");
const route = argv.route || "/plan";
const WALL = argv.wall || '[data-wall],[data-plan-wall],[data-plan-wall-host],#planwall,[class*="wall" i],[id*="wall" i]';
const HEAD = argv.head === "1";
const HTTP_ONLY = argv.http === "1";
const LIST = Number(argv.list || 20);
const W = Number(argv.w || 1440);
const H = Number(argv.h || 900);
const dir = argv.out || mkdtempSync(join(tmpdir(), "plan-text-"));
mkdirSync(dir, { recursive: true });

const rows = [];
const row = (status, name, got) => {
  rows.push({ status, name, got });
  console.log(`  ${status.padEnd(4)}  ${name.padEnd(10)} ${got}`);
};

/** One walker, injected once, used by both scans. */
const WALKER = `
window.__walkText = function (doc, sel, withHead) {
  const pathOf = (el) => {
    const bits = [];
    let n = el;
    while (n && n.nodeType === 1 && bits.length < 4) {
      const cl = typeof n.className === "string" ? n.className.trim().split(/\\s+/).filter(Boolean) : [];
      const cls = cl.length && cl.length <= 2 ? "." + cl.join(".") : "";
      bits.unshift(n.tagName.toLowerCase() + (n.id ? "#" + n.id : "") + cls);
      n = n.parentElement;
    }
    return bits.join(">");
  };
  let walls = [];
  try { walls = [...doc.querySelectorAll(sel)]; } catch (e) { walls = []; }
  const inWall = (n) => walls.some((w) => w.contains(n));
  const insideWall = [];
  const outside = [];
  const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let t;
  while ((t = walk.nextNode())) {
    const p = t.parentElement;
    if (!p) continue;
    if (p.closest("script,style,noscript,template")) continue;
    const s = t.nodeValue.replace(/\\s+/g, " ").trim();
    if (!s) continue;
    (inWall(t) ? insideWall : outside).push({ path: pathOf(p), chars: s.length, at: s.slice(0, 90) });
  }
  let head = [];
  const title = doc.querySelector("title");
  if (title && title.textContent.trim()) head.push({ path: "head>title", chars: title.textContent.trim().length, at: title.textContent.trim().slice(0, 90) });
  for (const m of doc.querySelectorAll("meta[name=description],meta[property='og:description'],meta[property='og:title']")) {
    const v = (m.getAttribute("content") || "").trim();
    if (v) head.push({ path: "head>meta[" + (m.getAttribute("name") || m.getAttribute("property")) + "]", chars: v.length, at: v.slice(0, 90) });
  }
  const kept = [...doc.querySelectorAll("body [style],body script,body noscript")].length;
  return {
    counts: { elements: doc.body ? doc.body.querySelectorAll("*").length : 0 },
    walls: walls.map((w) => ({
      path: pathOf(w),
      chars: (w.textContent || "").replace(/\\s+/g, " ").trim().length,
      at: (w.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 120)
    })),
    inside: insideWall,
    outside,
    head: withHead ? head : [],
    headAll: head
  };
};
true;
`;

const report = (tag, scan, res) => {
  const wallText = scan.walls.map((w) => `${w.path} ${w.chars} chars`).join("; ");
  row(
    scan.walls.length ? "PASS" : "INFO",
    `${tag} wall`,
    scan.walls.length ? `${wallText}  (${res} scan, ${scan.counts.elements} body elements)` : `no element matched ${WALL} — so nothing may be text`
  );
  if (scan.walls.length > 1) console.log(`        ${scan.walls.length} elements matched; all their subtrees are allowed`);
  if (scan.walls.length === 1 && scan.walls[0].chars === 0) console.log(`        the wall is empty (${scan.walls[0].chars} chars): it exists but carries no words`);
  const total = scan.outside.reduce((n, t) => n + t.chars, 0);
  row(scan.outside.length === 0 ? "PASS" : "FAIL", `${tag} outside`, scan.outside.length ? `${scan.outside.length} text nodes, ${total} chars outside the wall` : `0 text nodes outside the wall`);
  for (const t of scan.outside.slice(0, LIST)) console.log(`        ${String(t.chars).padStart(3)} chars  ${t.path}  "${t.at}"`);
  if (scan.outside.length > LIST) console.log(`        ... ${scan.outside.length - LIST} more`);
};

let status = 200;
let bytes = 0;
let live = null;
let served = null;
let HYDRATED = null;

if (HTTP_ONLY) {
  const res = await fetch(`${base}${route}`);
  status = res.status;
  const html = await res.text();
  bytes = html.length;
  if (status !== 200) {
    console.log(`plan text gate  ${base}${route}`);
    row("FAIL", "route", `${status} ${base}${route}`);
    process.exit(1);
  }
  // A browser to parse one string: DOMParser is the tolerant reader the page
  // itself was built for, and it needs no regex over markup.
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addScriptTag({ content: WALKER });
  served = await page.evaluate(({ html, sel, head }) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return window.__walkText(doc, sel, head);
  }, { html, sel: WALL, head: HEAD });
  await browser.close();
} else {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const logs = [];
  page.on("pageerror", (e) => logs.push(e.message));
  const res = await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 45000 });
  status = res?.status() ?? 0;
  bytes = (await res?.body().catch(() => Buffer.alloc(0)))?.length ?? 0;
  // A page that never hydrated has no text and would pass vacuously: the wall is
  // React, so the scan is only worth its name once the island is up.
  const hydrated = await page
    .waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 60000 })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(400);
  await page.addScriptTag({ content: WALKER });
  live = await page.evaluate(({ sel, head }) => window.__walkText(document, sel, head), { sel: WALL, head: HEAD });
  served = await page.evaluate(async ({ url, sel, head }) => {
    const html = await (await fetch(url)).text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    return window.__walkText(doc, sel, head);
  }, { url: `${base}${route}`, sel: WALL, head: HEAD });
  const shot = join(dir, "text-gate.png");
  await page.screenshot({ path: shot });
  await browser.close();
  if (logs.length) console.log(`  page errors: ${logs.slice(0, 3).join(" | ")}`);
  HYDRATED = hydrated;
}

console.log(`plan text gate  ${base}${route}  ${status}  ${bytes} bytes  ${HTTP_ONLY ? "served HTML" : `${W} x ${H} served + hydrated`}`);
row(status === 200 ? "PASS" : "FAIL", "route", `${status} ${base}${route}`);
if (!HTTP_ONLY) {
  row(HYDRATED ? "PASS" : "FAIL", "hydrated", HYDRATED ? "window.__plan.ready — the island is up before the scan" : "the island never reported ready, so an empty scan proves nothing");
}
row("PASS", "rule", "the only text nodes in the document are inside the wall");
report("html", served, "served");
if (live) report("dom", live, "hydrated");

const headAll = (live ?? served).headAll;
if (headAll.length) {
  const chars = headAll.reduce((n, t) => n + t.chars, 0);
  row(HEAD ? "FAIL" : "INFO", "head", `${headAll.length} text nodes, ${chars} chars out of frame: ${headAll.map((t) => t.path).join(", ")}`);
}

const fails = rows.filter((r) => r.status === "FAIL").length;
// Per scan, not summed: the same caption is one text node that both scans can
// see, and "2 outside" would read as two violations.
const everywhere = live ? `served ${served.outside.length}, hydrated ${live.outside.length}` : `served ${served.outside.length}`;
const insideText = (live ?? served).inside.length;
const bodyFails = rows.filter((r) => r.status === "FAIL" && r.name !== "head").length;
console.log(
  `  ${fails ? "FAIL" : "PASS"}  ${
    bodyFails
      ? `text outside the wall — ${everywhere}`
      : fails
        ? `nothing outside the wall; ${headAll.length} head text nodes failed under --head`
        : `${insideText} text node${insideText === 1 ? "" : "s"} inside the wall, none outside — the frame is the city, the wall is the words`
  }`
);
if (argv.json === "1") {
  console.log(JSON.stringify({ status, bytes, wall: WALL, served: served.outside, live: live?.outside ?? null, inside: (live ?? served).inside.length }, null, 1));
}
process.exit(fails ? 1 : 0);
