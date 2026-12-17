#!/usr/bin/env node
/**
 * Does the medallion index answer a hand? Asked of a fresh browser.
 *
 *   node scripts/plan-interaction.mjs
 *   node scripts/plan-interaction.mjs --url=http://127.0.0.1:4441 --route=/plan
 *   node scripts/plan-interaction.mjs --ring=26 --pick=2 --lit-selector=[data-lit]
 *
 * Five segments, five hovers, one pick. The gate waits for `window.__plan.ready`,
 * finds the segments, moves the pointer onto each one, reads back what lit, clicks
 * one and reads the panel:
 *
 *   index    five segments, from the driver (`__plan.segments`) if it answers,
 *            else from the DOM (`[data-seg]`), else from the plan's own geometry
 *   hover    1 hovered -> exactly that segment lit, the other four dark
 *   panel    a panel opens, and it carries the picked segment's own name
 *   unlit    while the panel is open, the other four are still dark
 *
 * Every read goes through one of two contracts, and the gate names which one it
 * used, so "it lit" is never a thing a screenshot was squinted at:
 *
 *   driver   `__plan.hover` / `__plan.telemetry().hover` (id or index), and
 *            `__plan.panel` / `telemetry().panel` for the open panel
 *   dom      a litness attribute or class on the segment element itself
 *            (`data-lit`, `data-active`, `data-selected`, `aria-current`, ...)
 *
 * Positions, in order of preference: the driver's own screen points, the DOM's
 * bounding rects, then the plan pose projected through the lens that draws it —
 * five points every 72 degrees on a ring `--ring` site units out from the aim
 * (default 26, inside the 38-unit core disc, so the ring lands at ~63 px radius
 * at the `plan` pose).
 *
 * A capability that is genuinely absent is SKIPped with the exact thing to add,
 * never passed. Exit 0 all pass, 1 any fail, 3 nothing failed but something could
 * not be tested.
 */
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const argv = {};
for (const a of process.argv.slice(2)) {
  // Split on the first `=` only: a route may carry a query of its own.
  const s = a.replace(/^--/, "");
  const i = s.indexOf("=");
  argv[i < 0 ? s : s.slice(0, i)] = i < 0 ? "1" : s.slice(i + 1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = (argv.url || "http://127.0.0.1:4441").replace(/\/$/, "");
const route = argv.route || "/plan";
const W = Number(argv.w || 1440);
const H = Number(argv.h || 900);
const POSE = argv.pose || "plan";
const PICK = Math.max(1, Number(argv.pick || 1)) - 1;
const SEG_SEL = argv["seg-selector"] || "[data-seg],[data-segment]";
const ROOT_SEL = argv["index-selector"] || "[data-plan-index],#planindex,[data-index]";
const PANEL_SEL = argv["panel-selector"] || '[data-panel],[data-plan-panel],#planpanel,[role="dialog"],[aria-modal="true"]';
const SETTLE = Number(argv.settle || 320);
const dir = argv.out || mkdtempSync(join(tmpdir(), "plan-interaction-"));
mkdirSync(dir, { recursive: true });

/**
 * The medallion's own numbers, read off the source that draws it: the band the
 * keys live in (`PlanIndex` R0..R1, hit-tested with a 1.2-unit pad), the bearing
 * of key 0's leading edge (`PLAN.spin`), and the core disc's radius. A gate that
 * hovers the wrong radius is a gate that tests the plaza and calls it the index.
 * `--ring` / `--spin` (degrees) override, for a band that has moved.
 */
const planSrc = readFileSync(join(root, "src/islands/plan/plan.ts"), "utf8");
const CORE = Number((planSrc.match(/core:\s*([\d.]+)/) || [])[1]) || 38;
let idxSrc = "";
try {
  idxSrc = readFileSync(join(root, "src/islands/plan/PlanIndex.tsx"), "utf8");
} catch {
  idxSrc = "";
}
const BAND0 = Number((idxSrc.match(/export const R0 = ([\d.]+)/) || [])[1]);
const BAND1 = Number((idxSrc.match(/export const R1 = ([\d.]+)/) || [])[1]);
const KEYS = Number((idxSrc.match(/count:\s*(\d+)/) || [])[1]) || 5;
const RING = argv.ring ? Number(argv.ring) : BAND0 && BAND1 ? (BAND0 + BAND1) / 2 : 26;
const SPIN = (() => {
  if (argv.spin) return Number(argv.spin);
  const m = planSrc.match(/spin:\s*([^,\n]+)/);
  if (!m) return 0;
  const deg = /Math\.PI/.test(m[1]) ? Number(m[1].match(/([\d.]+)/)[1]) * (180 / Number((m[1].match(/\/\s*([\d.]+)/) || [0, 180])[1])) : Number((m[1].match(/([\d.]+)/) || [0])[0]);
  return Number.isFinite(deg) ? deg : 0;
})();
/** Key i's centre bearing, radians: `spin + (i + 0.5) * step`, as the ring draws it. */
const bearing = (i) => (SPIN * Math.PI) / 180 + ((i + 0.5) * Math.PI * 2) / KEYS;

const rows = [];
const row = (status, name, got) => {
  rows.push({ status, name, got });
  console.log(`  ${status.padEnd(4)}  ${name.padEnd(10)} ${got}`);
};
const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Reads both contracts off the live page in one round trip. */
const readState = (page, sel) =>
  page.evaluate((s) => {
    const d = window.__plan ?? null;
    const fn = (k) => (d && typeof d[k] === "function" ? d[k]() : d ? d[k] : undefined);
    let tele = null;
    try {
      tele = d ? d.telemetry() : null;
    } catch {
      tele = null;
    }

    const pathOf = (el) => {
      const bits = [];
      let n = el;
      while (n && n.nodeType === 1 && bits.length < 4) {
        bits.unshift(n.tagName.toLowerCase() + (n.id ? `#${n.id}` : "") + (n === el && typeof n.className === "string" && n.className.trim() ? `.${n.className.trim().split(/\s+/)[0]}` : ""));
        n = n.parentElement;
      }
      return bits.join(">");
    };
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity || 1) > 0.05;
    };
    const LIT_ATTR = /^(data-(lit|on|hover|hovered|active|selected|open|current|chosen)|aria-(selected|current|expanded|pressed)|data-state)$/i;
    const LIT_CLASS = /^(is-)?(lit|on|hover|hovered|active|selected|current|chosen|open)$/i;
    const litOf = (el) => {
      for (const a of el.attributes) {
        if (!LIT_ATTR.test(a.name)) continue;
        const v = (a.value || "").toLowerCase();
        if (["", "true", "1", "on", "lit", "active", "selected", "current", "open", "page"].includes(v)) return `${a.name}=${a.value}`;
      }
      for (const c of el.classList || []) if (LIT_CLASS.test(c)) return `class=${c}`;
      return null;
    };
    const nameOf = (el) =>
      el.getAttribute("data-name") ||
      el.getAttribute("data-project") ||
      el.getAttribute("data-label") ||
      el.getAttribute("aria-label") ||
      el.getAttribute("title") ||
      null;

    let segEls = [...document.querySelectorAll(s.segSel)];
    let indexRoot = null;
    if (!segEls.length) {
      indexRoot = document.querySelector(s.rootSel);
      if (indexRoot) {
        segEls = [...indexRoot.querySelectorAll('[role="button"],[role="radio"],[role="tab"],button')];
      }
    }
    const segs = segEls.map((el, i) => {
      const r = el.getBoundingClientRect();
      return {
        i,
        id: el.getAttribute("data-id") || el.getAttribute("data-key") || el.id || null,
        name: nameOf(el),
        x: r.x + r.width / 2,
        y: r.y + r.height / 2,
        w: r.width,
        h: r.height,
        lit: litOf(el),
        path: pathOf(el)
      };
    });

    const panels = [...document.querySelectorAll(s.panelSel)]
      .filter(visible)
      .map((el) => ({
        path: pathOf(el),
        name: nameOf(el) || el.getAttribute("data-open") || null,
        text: (el.textContent || "").replace(/\s+/g, " ").trim()
      }));

    const canvas = document.querySelector("canvas");
    const cr = canvas ? canvas.getBoundingClientRect() : null;

    return {
      driver: {
        hover: fn("hover"),
        teleHover: tele ? (tele.hover ?? tele.hovered ?? tele.lit ?? null) : null,
        pick: fn("pick"),
        panel: fn("panel"),
        segments: fn("segments"),
        /** The stage may publish hover and pick on `window` before the driver does. */
        stubOver: "__over" in window ? window.__over : undefined,
        stubPicked: "__picked" in window ? window.__picked : undefined
      },
      tele,
      segs,
      indexRoot: indexRoot ? pathOf(indexRoot) : null,
      panels,
      canvas: cr ? { x: cr.x, y: cr.y, w: cr.width, h: cr.height } : null
    };
  }, sel);

const litIds = (state) => {
  const d = state.driver;
  let v = d.teleHover ?? d.hover ?? d.stubOver;
  if (v && typeof v === "object") v = v.id ?? v.index ?? v.i ?? null;
  const driverLit = v === null || v === undefined || v === false || v === "" || v === -1 ? [] : [v];
  const domLit = state.segs.filter((s) => s.lit).map((s) => s.id ?? s.i);
  const set = new Set([...driverLit, ...domLit].map((x) => (typeof x === "number" ? x : String(x))));
  return [...set];
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const logs = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") logs.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

console.log(`plan interaction gate  ${base}${route}  ${W}x${H}`);
const res = await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 45000 });
row(res?.status() === 200 ? "PASS" : "FAIL", "route", `${res?.status()} ${base}${route}`);

const t0 = Date.now();
let ready = true;
try {
  await page.waitForFunction(() => window.__plan?.ready === true, undefined, { timeout: 45000 });
} catch {
  ready = false;
}
const driverKeys = await page.evaluate(() => (window.__plan ? Object.keys(window.__plan) : null));
const required = ["ready", "step", "hold", "orbit", "complete", "telemetry", "calls", "fps", "push"];
const missing = driverKeys ? required.filter((k) => !driverKeys.includes(k)) : required;
row(driverKeys && !missing.length ? "PASS" : "FAIL", "driver", driverKeys ? `${required.length - missing.length}/${required.length} ${required.join(",")}${missing.length ? `  missing: ${missing.join(",")}` : ""}` : "window.__plan absent");
row(ready ? "PASS" : "FAIL", "ready", ready ? `ready after ${((Date.now() - t0) / 1000).toFixed(1)} s` : "driver never reported ready");

if (POSE !== "none") {
  await page.evaluate((p) => window.__plan?.step(p), POSE);
  await page.waitForTimeout(220);
}

let state = await readState(page, { segSel: SEG_SEL, rootSel: ROOT_SEL, panelSel: PANEL_SEL });
const cr = state.canvas;
if (!cr || cr.w <= 0) {
  row("FAIL", "canvas", "no canvas element to point at");
  await browser.close();
  process.exit(1);
}
const tele = state.tele;
row(
  tele && tele.pos && tele.pos.length === 3 ? "PASS" : "FAIL",
  "pose",
  tele ? `${tele.name} az ${tele.axis?.[0]?.toFixed?.(1)} el ${tele.axis?.[1]?.toFixed?.(1)} r ${tele.axis?.[2]?.toFixed?.(1)}  fov ${tele.fov}  canvas ${cr.w}x${cr.h}` : "no telemetry"
);

// --- segments: driver, then DOM, then the plan's own geometry ---------------
let segs = [];
let source = null;
const fromDriver = state.driver.segments;
if (Array.isArray(fromDriver) && fromDriver.length === KEYS) {
  source = typeof fromDriver[0]?.x === "number" ? "driver" : "projected";
  segs = fromDriver.map((s, i) => ({
    i,
    id: s.id ?? s.key ?? i,
    name: s.name ?? s.label ?? null,
    x: typeof s.x === "number" && source === "driver" ? s.x : null,
    y: typeof s.y === "number" && source === "driver" ? s.y : null,
    wx: s.x ?? s.world?.x ?? null,
    wz: s.z ?? s.world?.z ?? null
  }));
} else if (state.segs.length === KEYS) {
  source = "dom";
  segs = state.segs;
}

// Positions from the driver, else the DOM, else the medallion's own geometry —
// the annulus PlanIndex hit-tests, read out of that file rather than guessed.
if (source === null) {
  source = "projected";
  segs = Array.from({ length: KEYS }, (_, i) => ({ i, id: i, name: null, x: null, y: null }));
  row(
    "INFO",
    "index",
    `no positions published (__plan.segments ${fromDriver === undefined ? "absent" : "present but not five"}, ${SEG_SEL} matched ${state.segs.length}${state.indexRoot ? ` in ${state.indexRoot}` : `, ${ROOT_SEL} absent`}) — hovering the ring the index draws with`
  );
} else {
  row("PASS", "index", `${segs.length} segments from ${source}: ${segs.map((s) => `${s.id ?? s.i}${s.name ? ` ${s.name}` : ""}@${s.x === null ? "world" : `${s.x.toFixed(0)},${s.y.toFixed(0)}`}`).join("  ")}`);
}

if (segs.some((s) => typeof s.x !== "number" || typeof s.y !== "number")) {
  const camera = new THREE.PerspectiveCamera(tele?.fov ?? 50, cr.w / cr.h, 0.5, 20000);
  camera.position.set(...(tele?.pos ?? [0, 375.9, -763.2]));
  camera.up.set(0, 1, 0);
  camera.lookAt(...(tele?.look ?? [0, 0, -900]));
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const project = (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return { x: cr.x + (v.x * 0.5 + 0.5) * cr.w, y: cr.y + (-v.y * 0.5 + 0.5) * cr.h };
  };
  const [lx, ly, lz] = tele?.look ?? [0, 0, -900];
  segs = segs.map((s, i) => {
    if (typeof s.x === "number" && typeof s.y === "number") return s;
    if (typeof s.wx === "number" && s.wx !== null) return { ...s, ...project(s.wx, ly + (s.wy ?? 0), s.wz) };
    const a = bearing(i);
    return { ...s, ...project(lx + RING * Math.sin(a), ly, lz - RING * Math.cos(a)) };
  });
  const centre = project(lx, ly, lz);
  const radius = Math.hypot(segs[0].x - centre.x, segs[0].y - centre.y);
  const rim = project(lx + CORE, ly, lz);
  const rimPx = Math.hypot(rim.x - centre.x, rim.y - centre.y);
  const inside = segs.every((s) => s.x > cr.x && s.x < cr.x + cr.w && s.y > cr.y && s.y < cr.y + cr.h);
  row(
    inside ? "PASS" : "FAIL",
    "geometry",
    `band ${BAND0 || "?"}..${BAND1 || "?"} u, ring ${RING.toFixed(1)} u -> ${radius.toFixed(0)} px radius, core rim ${CORE} u -> ${rimPx.toFixed(0)} px, ${(rimPx / CORE).toFixed(2)} px/u, spin ${SPIN}°, keys at ${Array.from({ length: KEYS }, (_, i) => `${((bearing(i) * 180) / Math.PI).toFixed(0)}°`).join(" ")}  points ${segs.map((s) => `${(s.x - cr.x).toFixed(0)},${(s.y - cr.y).toFixed(0)}`).join(" ")}`
  );
}

const neutral = { x: cr.x + 24, y: cr.y + cr.h - 24 };
const read = () => readState(page, { segSel: SEG_SEL, rootSel: ROOT_SEL, panelSel: PANEL_SEL });

await page.mouse.move(neutral.x, neutral.y, { steps: 3 });
await page.waitForTimeout(SETTLE);
const s0 = await read();
const idle = litIds(s0);
row(idle.length === 0 ? "PASS" : "FAIL", "idle", idle.length ? `${idle.length} lit before any hover: ${idle.join(",")}` : "nothing lit at rest");

// One hover first: a readout that only exists once something has been hovered
// (a `window.__over` a watcher writes) is invisible at rest, and "no readout" and
// "hovered nothing" are different answers — one is a gate that cannot see, the
// other is an index that did not answer.
await page.mouse.move(segs[0].x, segs[0].y, { steps: 4 });
await page.waitForTimeout(SETTLE);
const probe = await read();
const hooked =
  "stubOver" in probe.driver ||
  probe.driver.hover !== undefined ||
  probe.driver.teleHover !== null ||
  probe.segs.some((s) => s.lit) ||
  probe.segs.length > 0;

if (!hooked) {
  row("SKIP", "hover", "no litness to read: publish `__plan.hover` (id or index, null at rest) or a `data-lit`/`data-active`/`aria-current` on each [data-seg], or `window.__over`");
} else {
  for (const seg of segs) {
    await page.mouse.move(neutral.x, neutral.y, { steps: 3 });
    await page.waitForTimeout(160);
    await page.mouse.move(seg.x, seg.y, { steps: 4 });
    await page.waitForTimeout(SETTLE);
    const st = await read();
    const lit = litIds(st);
    const mine = seg.id ?? seg.i;
    const ok = lit.length === 1 && String(lit[0]) === String(mine);
    row(
      ok ? "PASS" : "FAIL",
      `hover ${String(mine).padEnd(4)}`.trim(),
      `at ${seg.x.toFixed(0)},${seg.y.toFixed(0)}  lit [${lit.join(",")}]  want [${mine}]${seg.name ? `  ${seg.name}` : ""}`
    );
    if (!ok) await page.screenshot({ path: join(dir, `hover-${seg.i}.png`) });
  }
}

// --- one pick -----------------------------------------------------------
const target = segs[PICK] ?? segs[0];
const before = (await read()).panels;
await page.mouse.move(neutral.x, neutral.y, { steps: 3 });
await page.waitForTimeout(160);
await page.mouse.move(target.x, target.y, { steps: 4 });
await page.waitForTimeout(200);
await page.mouse.down();
await page.waitForTimeout(60);
await page.mouse.up();

let opened = null;
let picked = null;
const until = Date.now() + 2500;
while (Date.now() < until) {
  const st = await read();
  const fresh = st.panels.filter((p) => !before.some((b) => b.path === p.path));
  picked = st.driver.pick ?? st.driver.stubPicked ?? picked;
  if (fresh.length) {
    opened = { st, panel: fresh[0] };
    break;
  }
  await page.waitForTimeout(80);
}
// The wall *is* the panel on this beat: a pick lights that project on the
// billboard rather than opening a second surface, so the wall's own lit item is
// the panel reading. Asked for directly, because a wall that persists is never a
// "new" element and the DOM-panel search above cannot see it.
const wall = await page.evaluate(() => {
  const host = document.querySelector("[data-plan-wall-host]");
  if (!host) return null;
  const root = host.querySelector("[data-panel]");
  const lis = Array.from(host.querySelectorAll("li"));
  return {
    lit: lis.filter((l) => l.dataset.lit).map((l) => l.textContent || ""),
    all: lis.map((l) => l.textContent || ""),
    name: root?.getAttribute("data-name") || "",
    open: root?.dataset.open || ""
  };
});
if (!opened && wall && wall.lit.length === 1 && wall.open === "1") {
  opened = {
    st: await read(),
    panel: { path: "[data-plan-wall-host] li[data-lit]", text: wall.lit[0], name: wall.name || null }
  };
}
await page.screenshot({ path: join(dir, `picked-${PICK + 1}.png`) });

const wantPick = target.id ?? target.i;
if (picked === null) {
  row("SKIP", "pick", `no pick result to read: the driver exposes neither __plan.pick nor window.__picked, so a click can only be judged by what it opens`);
} else {
  row(String(picked) === String(wantPick) ? "PASS" : "FAIL", "pick", `click at ${target.x.toFixed(0)},${target.y.toFixed(0)} -> ${picked}, want ${wantPick}${target.name ? ` (${target.name})` : ""}`);
}
row(
  opened ? "PASS" : "FAIL",
  "panel",
  opened
    ? `${opened.panel.path}  "${opened.panel.text.slice(0, 80)}"`
    : picked !== null
      ? `the pick landed on key ${picked}, but nothing new matched ${PANEL_SEL} within 2.5 s — a pick with no panel is a key that lights and says nothing`
      : `nothing new matched ${PANEL_SEL} within 2.5 s of a click at ${target.x.toFixed(0)},${target.y.toFixed(0)}`
);

const driverName = (() => {
  const p = opened?.st.driver.panel ?? state.driver.pick;
  if (!p) return null;
  if (typeof p === "string") return p;
  return p.name ?? p.project ?? p.label ?? p.id ?? null;
})();
const want = target.name || driverName;
// Both strings have to be non-empty: `"vocaview".includes("")` is true, and an
// empty reading is not the name being there.
const carries = (hay, needle) => {
  const h = norm(hay);
  const n = norm(needle);
  return Boolean(h && n && (h.includes(n) || n.includes(h)));
};
if (!opened) {
  row("SKIP", "name", "no panel to read a name out of");
} else if (!want) {
  row("SKIP", "name", `the picked segment carries no name (no data-name/aria-label, no __plan.panel name); panel says "${opened.panel.text.slice(0, 60)}"`);
} else {
  const inText = carries(opened.panel.text, want);
  const inAttr = opened.panel.name === null ? true : carries(opened.panel.name, want);
  row(
    inText && inAttr ? "PASS" : "FAIL",
    "name",
    `want "${want}"; panel text "${opened.panel.text.slice(0, 70)}"${inText ? "" : " (name not in it)"}${opened.panel.name !== null ? `, data-name "${opened.panel.name}"${inAttr ? "" : " (wrong)"}` : ""}`
  );
}

if (opened) {
  const st = opened.st;
  const lit = litIds(st);
  const mine = String(target.id ?? target.i);
  const others = segs.filter((s) => String(s.id ?? s.i) !== mine);
  const otherLit = st.segs.filter((s) => s.lit && String(s.id ?? s.i) !== mine).map((s) => s.id ?? s.i);
  const ok = otherLit.length === 0 && (lit.length === 0 || (lit.length === 1 && lit[0] === mine));
  row(
    ok ? "PASS" : "FAIL",
    "unlit",
    `open on ${mine}${target.name ? ` (${target.name})` : ""}, lit [${lit.join(",")}], other four dark: ${others.map((s) => s.id ?? s.i).join(",")}${otherLit.length ? `  but [${otherLit.join(",")}] lit` : ""}`
  );
} else {
  row("SKIP", "unlit", "no panel open, so nothing to compare the four against");
}

if (logs.length) {
  row(logs.some((l) => l.startsWith("pageerror")) ? "FAIL" : "PASS", "console", `${logs.length} messages`);
  for (const l of logs.slice(0, 8)) console.log(`        ${l}`);
}

await browser.close();
const fails = rows.filter((r) => r.status === "FAIL").length;
const skips = rows.filter((r) => r.status === "SKIP").length;
console.log(
  `  ${fails ? "FAIL" : skips ? "OPEN" : "PASS"}  ${fails ? `${fails} failed` : skips ? `${skips} not testable` : "all steps passed"}  screenshots ${dir}`
);
process.exit(fails ? 1 : skips ? 3 : 0);
