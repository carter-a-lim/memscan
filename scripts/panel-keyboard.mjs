/**
 * The panel's keyboard and focus harness.
 *
 * Twelve checks over the built route, driven the way a keyboard-only visitor
 * meets it: no click anywhere, no `window.__panel` shortcut. Every check prints
 * one PASS or FAIL line carrying the value it measured, the run exits non-zero
 * on any failure, and the whole focus path (each stop's tag, role, accessible
 * name, rect and focus ring) is written to a JSON file.
 *
 *   node scripts/panel-keyboard.mjs [url] [out.json]
 *   node scripts/panel-keyboard.mjs http://127.0.0.1:4415 panel-focus.json
 *
 * Nothing here reads a file outside this script and the built site.
 */

import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const base = (process.argv[2] ?? "http://127.0.0.1:4415").replace(/\/+$/, "");
const outPath = resolve(process.argv[3] ?? "panel-focus.json");
const pageUrl = `${base}/panel/`;
const VIEWPORT = { width: 1440, height: 900 };

/** In-page readers, installed before every navigation. */
function helpers() {
  const textOf = (node) => {
    let out = "";
    const walk = (n) => {
      if (n.nodeType === 3) {
        out += n.nodeValue;
        return;
      }
      if (n.nodeType !== 1) return;
      if (n.getAttribute("aria-hidden") === "true") return;
      if (n.tagName === "SCRIPT" || n.tagName === "STYLE") return;
      for (const child of n.childNodes) walk(child);
    };
    walk(node);
    return out.replace(/\s+/g, " ").trim();
  };

  const nameOf = (el) => {
    if (!el || el.nodeType !== 1) return "";
    const label = el.getAttribute("aria-label");
    if (label && label.trim()) return label.trim();
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const named = by
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map(textOf)
        .join(" ")
        .trim();
      if (named) return named;
    }
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return (el.value || el.getAttribute("placeholder") || "").trim();
    const text = textOf(el);
    if (text) return text;
    return (el.getAttribute("title") || "").trim();
  };

  const classOf = (el) => (typeof el.className === "string" ? el.className.split(/\s+/)[0] : "-");

  /* Identity, not position: the surface is still sliding in when the first tabs
     land, so a rect in the key would read one element as several. */
  let seq = 0;
  const keyOf = (el) => {
    if (!el) return "none";
    if (el === document.body || el === document.documentElement) return "document";
    if (!el.__kbId) el.__kbId = `#${(seq += 1)}`;
    return `${el.__kbId} ${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : `.${classOf(el)}`} "${nameOf(el).slice(0, 40)}"`;
  };

  const ringOf = (cs) => {
    const width = parseFloat(cs.outlineWidth) || 0;
    const shadow = cs.boxShadow || "none";
    const outline = cs.outlineStyle !== "none" && width > 0;
    return {
      outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
      shadow,
      visible: outline || shadow !== "none"
    };
  };

  const info = () => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) {
      return {
        key: "document",
        tag: el ? el.tagName.toLowerCase() : "null",
        id: null,
        role: null,
        selected: null,
        name: "(no element)",
        inside: false,
        docX: null,
        docY: null,
        rect: null,
        ring: { outline: "(none)", shadow: "none", visible: false }
      };
    }
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const panel = document.querySelector(".pnl");
    return {
      key: keyOf(el),
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      role: el.getAttribute("role"),
      selected: el.getAttribute("aria-selected"),
      name: nameOf(el).slice(0, 80),
      inside: !!(panel && panel.contains(el)),
      docX: Math.round(r.left + window.scrollX),
      docY: Math.round(r.top + window.scrollY),
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      ring: ringOf(cs)
    };
  };

  const panelState = () => {
    const p = document.querySelector(".pnl");
    if (!p) return { present: false };
    const r = p.getBoundingClientRect();
    const cs = getComputedStyle(p);
    return {
      present: true,
      mode: p.getAttribute("data-mode"),
      role: p.getAttribute("role"),
      ariaModal: p.getAttribute("aria-modal"),
      title: document.getElementById("pnl-title")?.textContent?.trim() ?? null,
      index: document.querySelector(".pnl-index")?.textContent?.trim() ?? null,
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      opacity: cs.opacity,
      animationDuration: cs.animationDuration,
      animationName: cs.animationName,
      transitionDuration: cs.transitionDuration,
      transitionProperty: cs.transitionProperty,
      animations: p.getAnimations().length
    };
  };

  const tabs = () =>
    [...document.querySelectorAll('.pnl [role="tab"]')].map((t) => ({
      id: t.id,
      name: nameOf(t),
      selected: t.getAttribute("aria-selected"),
      focused: document.activeElement === t
    }));

  window.__kb = { nameOf, keyOf, info, panelState, tabs };
}

const results = [];
const line = (verdict, n, name, measured) => console.log(`${verdict}  ${String(n).padStart(2, "0")}  ${name}\n            ↳ ${measured}`);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: VIEWPORT });
await page.addInitScript(helpers);

const consoleNoise = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") consoleNoise.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => consoleNoise.push(`pageerror: ${e.message}`));

const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
const read = () => page.evaluate(() => window.__kb.info());
const panel = () => page.evaluate(() => window.__kb.panelState());
const tabList = () => page.evaluate(() => window.__kb.tabs());

const quiet = async () => {
  const p = await panel();
  if (p.present) await page.keyboard.press("Escape");
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await settle();
};

/** The 200 ms entrance only: stop measuring the surface while it is still moving. */
const entranceDone = () =>
  page.evaluate(() =>
    Promise.all(
      document.querySelector(".pnl")?.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})) ?? []
    ).then(() => true)
  );

const bodyFocus = async () => {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  return page.evaluate(() => document.activeElement === document.body);
};

/** Tab (or Shift+Tab) until the focused element's key matches; returns the stop. */
async function tabTo(key, { shift = false, max = 14 } = {}) {
  for (let i = 0; i < max; i++) {
    const now = await read();
    if (now.key === key) return now;
    await page.keyboard.press(shift ? "Shift+Tab" : "Tab");
    await settle();
  }
  return read();
}

async function step(n, name, fn) {
  try {
    const { pass, measured, extra } = await fn();
    results.push({ n, name, pass: !!pass, measured, ...(extra ?? {}) });
    line(pass ? "PASS" : "FAIL", n, name, measured);
    return extra;
  } catch (error) {
    const measured = `threw: ${error.message.split("\n")[0]}`;
    results.push({ n, name, pass: false, measured });
    line("FAIL", n, name, measured);
    return null;
  }
}

await page.goto(pageUrl, { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);

// ---------------------------------------------------------------- 1. key opens

let focusPath = [];

await step(1, "menu opens from the keyboard", async () => {
  await quiet();
  const onBody = await bodyFocus();
  await page.keyboard.press("e");
  await page.waitForSelector('.pnl[data-mode="menu"]', { timeout: 8000 });
  await settle();
  await entranceDone();
  const at = await read();
  const state = await panel();
  const isTab = at.role === "tab" && at.selected === "true";
  focusPath = [at];
  return {
    pass: onBody && state.present && isTab && at.inside,
    measured: `${at.tag}[role=${at.role}][aria-selected=${at.selected}] "${at.name}" · panel mode=${state.mode} role=${state.role} · body focused before E=${onBody}`,
    extra: { openedOn: at, panel: state }
  };
});

// ------------------------------------------------------------ 2. tab stays in

let stops = [];

await step(2, "tab is trapped inside the modal", async () => {
  const recorded = [];
  const bodyScroll = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    await settle();
    recorded.push(await read());
    bodyScroll.push(await page.evaluate(() => document.querySelector(".pnl-body")?.scrollTop ?? -1));
  }
  stops = recorded;
  const outside = recorded.filter((s) => !s.inside);
  const scrolled = bodyScroll.filter((v) => v !== 0);
  const distinct = [...new Map(recorded.map((s) => [s.key, s])).values()];
  return {
    pass: recorded.length === 30 && outside.length === 0,
    measured: `${30 - outside.length}/30 stops inside .pnl · ${distinct.length} distinct: ${distinct
      .map((s) => `${s.tag} "${s.name}"`)
      .join(", ")} · panel body scrollTop ${scrolled.length ? `moved to ${Math.max(...bodyScroll)}px` : "held at 0"}${
      outside.length ? ` · ESCAPED: ${outside.map((s) => s.tag + "/" + s.name).join(", ")}` : ""
    }`,
    extra: { stops: recorded.length }
  };
});

// ------------------------------------------------------------------ 3. wraps

let cycle = [];
let firstStop = null;
let lastStop = null;

await step(3, "wrap both ways", async () => {
  cycle = [];
  for (const s of stops) {
    if (cycle.some((c) => c.key === s.key)) break;
    cycle.push(s);
  }
  firstStop = cycle[0] ?? null;
  lastStop = cycle[cycle.length - 1] ?? null;
  if (!firstStop || !lastStop) return { pass: false, measured: "no focusable stop recorded" };

  let wrappedInRecording = 0;
  for (let i = 0; i < stops.length - 1; i++) if (stops[i].key === lastStop.key && stops[i + 1].key === firstStop.key) wrappedInRecording += 1;

  const atLast = await tabTo(lastStop.key);
  await page.keyboard.press("Tab");
  await settle();
  const forward = await read();

  const atFirst = await tabTo(firstStop.key);
  await page.keyboard.press("Shift+Tab");
  await settle();
  const backward = await read();

  const forwardOk = atLast.key === lastStop.key && forward.key === firstStop.key;
  const backwardOk = atFirst.key === firstStop.key && backward.key === lastStop.key;

  const ring = cycle.map((s) => `${s.tag} "${s.name}"`).join(" → ");
  return {
    pass: forwardOk && backwardOk,
    measured:
      `cycle of ${cycle.length} in Tab order: ${ring} · ` +
      `from last "${lastStop.name}" (${lastStop.tag}) Tab → "${forward.name}" (${forward.tag}) ${forward.key === firstStop.key ? "= first" : "≠ first"} · ` +
      `from first "${firstStop.name}" (${firstStop.tag}) Shift+Tab → "${backward.name}" (${backward.tag}) ${backward.key === lastStop.key ? "= last" : "≠ last"} · ` +
      `${wrappedInRecording} wraps seen in the 30-stop run`,
    extra: { first: firstStop, last: lastStop, cycleLength: cycle.length, recordedWraps: wrappedInRecording }
  };
});

// ----------------------------------------------------------- 4. visual order

let visualOrder = [];

await step(4, "tab order is visual order", async () => {
  if (!cycle.length) return { pass: false, measured: "no cycle to measure" };
  let start = 0;
  for (let i = 1; i < cycle.length; i++) {
    if (cycle[i].docY < cycle[start].docY || (cycle[i].docY === cycle[start].docY && cycle[i].docX < cycle[start].docX)) start = i;
  }
  const rotated = [...cycle.slice(start), ...cycle.slice(0, start)];
  const descents = [];
  for (let i = 1; i < rotated.length; i++) {
    if (rotated[i].docY < rotated[i - 1].docY) descents.push(`"${rotated[i - 1].name}" y=${rotated[i - 1].docY} → "${rotated[i].name}" y=${rotated[i].docY}`);
  }
  const trail = rotated.map((s) => `y=${s.docY} ${s.tag} "${s.name}"`).join(" · ");
  return {
    pass: descents.length === 0,
    measured: descents.length
      ? `DESCENDS: ${descents.join("; ")} · order ${trail}`
      : `non-decreasing y over ${rotated.length} stops, ring rotated to its topmost stop · ${trail}`,
    extra: { order: rotated.map((s) => ({ name: s.name, tag: s.tag, docY: s.docY, docX: s.docX })) }
  };
});

// ------------------------------------------------------------ 5. arrow keys

await step(5, "arrow keys move the tab strip", async () => {
  const before = await tabList();
  const selectedKey = await page.evaluate(() => {
    const t = document.querySelector('.pnl [role="tab"][aria-selected="true"]');
    return t ? window.__kb.keyOf(t) : "none";
  });
  await tabTo(selectedKey);
  const ids = before.map((t) => t.id);

  const press = async (key) => {
    await page.keyboard.press(key);
    await settle();
    const state = await page.evaluate(() => {
      const sel = document.querySelector('.pnl [role="tab"][aria-selected="true"]');
      const active = document.activeElement;
      return {
        selected: sel ? sel.id : null,
        focused: active && active.id ? active.id : `${active?.tagName?.toLowerCase() ?? "null"}|${active?.getAttribute?.("role") ?? ""}`,
        same: !!(sel && active === sel)
      };
    });
    return state;
  };

  const state0 = await page.evaluate(() => document.querySelector('.pnl [role="tab"][aria-selected="true"]')?.id ?? null);
  const at = (id) => ids.indexOf(id);

  const right = await press("ArrowRight");
  const rightWant = ids[(at(state0) + 1) % ids.length];
  const left = await press("ArrowLeft");
  const leftWant = state0;
  const end = await press("End");
  const endWant = ids[ids.length - 1];
  const home = await press("Home");
  const homeWant = ids[0];

  const parts = [
    ["→", right, rightWant],
    ["←", left, leftWant],
    ["End", end, endWant],
    ["Home", home, homeWant]
  ];
  const failures = parts.filter(([, got, want]) => got.selected !== want || !got.same);
  return {
    pass: failures.length === 0,
    measured: parts
      .map(([key, got, want]) => `${key}: selected ${got.selected ?? "none"} (want ${want})${got.same ? "" : ` · focus on ${got.focused}`}`)
      .join(" · "),
    extra: { tabs: before, after: parts.map(([key, got, want]) => ({ key, got, want })) }
  };
});

// ------------------------------------------------------------ 6. esc returns

await step(6, "esc closes and focus returns to the opener", async () => {
  await quiet();
  await bodyFocus();
  await page.keyboard.press("e");
  await page.waitForSelector('.pnl[data-mode="menu"]', { timeout: 8000 });
  await settle();
  await page.keyboard.press("Escape");
  await settle();
  const afterBody = await read();
  const goneA = !(await panel()).present;

  const buttonKey = await page.evaluate(() => {
    const button = document.querySelector('[data-panel-open="menu"]');
    button.focus();
    return window.__kb.keyOf(button);
  });
  await page.keyboard.press("e");
  await page.waitForSelector('.pnl[data-mode="menu"]', { timeout: 8000 });
  await settle();
  const opened = await read();
  await page.keyboard.press("Escape");
  await settle();
  const back = await read();
  const goneB = !(await panel()).present;

  const pass = goneA && goneB && afterBody.key === "document" && back.key === buttonKey;
  return {
    pass,
    measured:
      `E from body → esc → panel gone=${goneA}, focus ${afterBody.tag}${afterBody.key === "document" ? " (body, as before)" : ` "${afterBody.name}"`} · ` +
      `E from the menu button (focused: ${opened.name}) → esc → panel gone=${goneB}, focus "${back.name}" ${back.key === buttonKey ? "=" : "≠"} the button`,
    extra: { afterBody, afterButton: back, buttonKey }
  };
});

// ------------------------------------------------------- 7. a control opens

let caseExtra = null;

caseExtra = await step(7, "a route control opens its own mode", async () => {
  await quiet();
  const opener = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button[data-panel-open="case"]')].find((b) => /VOCAVIEW/i.test(b.textContent || ""));
    if (!button) return null;
    button.focus();
    return { key: window.__kb.keyOf(button), id: button.dataset.panelId ?? null, name: window.__kb.nameOf(button) };
  });
  if (!opener) return { pass: false, measured: "no VOCAVIEW case opener on the route" };

  await page.keyboard.press("Enter");
  await page.waitForSelector('.pnl[data-mode="case"]', { timeout: 8000 });
  await settle();
  const state = await panel();
  const at = await read();
  const onClose = at.id === null ? at.tag === "button" && /close/i.test(at.name) : /close/i.test(at.name);
  const rightCase = state.mode === "case" && (state.title || "").trim().toLowerCase() === "vocaview" && state.index !== null;

  await page.keyboard.press("Escape");
  await settle();
  const back = await read();
  const closed = !(await panel()).present;

  return {
    pass: rightCase && onClose && closed && back.key === opener.key,
    measured:
      `opener "${opener.name}" [data-panel-id=${opener.id}] → Enter → mode=${state.mode} title="${state.title}" index="${state.index}" ` +
      `focus "${at.name}" (${at.tag}) → esc → closed=${closed} focus "${back.name}" ${back.key === opener.key ? "=" : "≠"} opener`,
    extra: { opener, state, landed: at, back }
  };
});

// --------------------------------------------------- 8. a typed e is a letter

await step(8, "a typed e does not open the panel", async () => {
  await quiet();
  await page.evaluate(() => {
    document.getElementById("pnl-probe")?.remove();
    const input = document.createElement("input");
    input.id = "pnl-probe";
    input.type = "text";
    input.setAttribute("aria-label", "probe");
    document.body.prepend(input);
  });
  await page.focus("#pnl-probe");
  await page.keyboard.type("e");
  await settle();
  const state = await panel();
  const value = await page.evaluate(() => document.getElementById("pnl-probe").value);
  const stillFocused = await page.evaluate(() => document.activeElement?.id === "pnl-probe");
  await page.evaluate(() => document.getElementById("pnl-probe")?.remove());
  return {
    pass: !state.present && value === "e" && stillFocused,
    measured: `panel opened=${state.present} · input value="${value}" · focus kept=${stillFocused}`,
    extra: { value }
  };
});

// ------------------------------------------------------- 9. no scroll-jacking

let scrollExtra = null;

scrollExtra = await step(9, "no scroll-jacking", async () => {
  await quiet();
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();

  let size = await page.evaluate(() => ({ scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight }));
  let resized = false;
  if (size.scrollHeight <= size.innerHeight + 8) {
    await page.setViewportSize({ width: VIEWPORT.width, height: 640 });
    await settle();
    size = await page.evaluate(() => ({ scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight }));
    resized = true;
  }
  if (size.scrollHeight <= size.innerHeight + 8) {
    return { pass: false, measured: `the route does not scroll: scrollHeight ${size.scrollHeight} vs innerHeight ${size.innerHeight}` };
  }

  const before = await page.evaluate(() => window.scrollY);
  await bodyFocus();
  await page.keyboard.press("e");
  await page.waitForSelector('.pnl[data-mode="menu"]', { timeout: 8000 });
  await settle();
  await page.waitForTimeout(320);
  const afterOpen = await page.evaluate(() => window.scrollY);
  const overflow = await page.evaluate(() => {
    const html = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    return {
      html: `${html.overflowX}/${html.overflowY}`,
      body: `${body.overflowX}/${body.overflowY}`,
      hidden: /hidden/i.test(html.overflowY) || /hidden/i.test(body.overflowY)
    };
  });

  const panelBox = (await panel()).rect;
  const overX = Math.max(40, Math.round(panelBox.x / 2));
  const overY = Math.round(size.innerHeight / 2);
  await page.mouse.move(overX, overY);
  await page.mouse.wheel(0, 640);
  await page.waitForTimeout(420);
  const afterWheel = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Escape");
  if (resized) await page.setViewportSize(VIEWPORT);
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();

  const moved = afterWheel - afterOpen;
  const pass = afterOpen === before && !overflow.hidden && moved > 0;
  return {
    pass,
    measured:
      `scrollY ${before} → ${afterOpen} on open (Δ${afterOpen - before}) · wheel at x=${overX} over the page, left of the panel → scrollY ${afterWheel} (Δ+${moved}) · ` +
      `documentElement overflow ${overflow.html}${overflow.hidden ? " — LOCKED" : ""} (body ${overflow.body})${resized ? " · viewport shortened to 1440×640 so the route overflows" : ""}`,
    extra: { before, afterOpen, afterWheel, overflow, resized }
  };
});

// ------------------------------------------------------- 10. reduced motion

let reducedExtra = null;

reducedExtra = await step(10, "reduced motion at open", async () => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(pageUrl, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await bodyFocus();
  await page.keyboard.press("e");
  await page.waitForSelector('.pnl[data-mode="menu"]', { timeout: 8000 });
  await settle();
  const moving = await panel();
  await page.keyboard.press("Escape");
  await settle();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(pageUrl, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    window.__probe = { at: null, opacity: null, animations: null, duration: null };
    document.addEventListener(
      "keydown",
      () => {
        window.__probe.keyAt = performance.now();
      },
      true
    );
    const observer = new MutationObserver(() => {
      const el = document.querySelector(".pnl");
      if (!el || window.__probe.at !== null) return;
      const cs = getComputedStyle(el);
      window.__probe.at = performance.now();
      window.__probe.opacity = cs.opacity;
      window.__probe.animations = el.getAnimations().length;
      window.__probe.duration = cs.animationDuration;
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

  await bodyFocus();
  await page.keyboard.press("e");
  await page.waitForSelector('.pnl[data-mode="menu"]', { timeout: 8000 });
  await settle();

  const state = await panel();
  const probe = await page.evaluate(() => window.__probe);
  const promise = state.animationDuration === "0s" && state.transitionDuration === "0s";
  const instant = probe.opacity === "1" && probe.animations === 0;
  const ms = probe.at !== null && probe.keyAt ? Math.round(probe.at - probe.keyAt) : null;
  const media = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);

  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: null });
  await settle();

  return {
    pass: promise && instant,
    measured:
      `animation-duration ${state.animationDuration} (name ${state.animationName}), transition-duration ${state.transitionDuration} (property ${state.transitionProperty}) on .pnl · ` +
      `with motion enabled the same surface read ${moving.animationDuration} · ` +
      `at first sight: opacity ${probe.opacity}, running animations ${probe.animations} · ` +
      `keydown → .pnl in the DOM ${ms ?? "?"} ms (chunk load, not a fade) · reduced-motion media matched=${media}`,
    extra: { state, moving: moving.animationDuration, probe, ms, media }
  };
});

// ------------------------------------------------------------ 11. bio is not

await step(11, "bio is not a dialog", async () => {
  await page.goto(`${pageUrl}?open=bio`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector('.pnl[data-mode="bio"]', { timeout: 8000 });
  await page.waitForTimeout(400);
  const state = await panel();
  const at = await read();
  const focusInside = await page.evaluate(() => {
    const p = document.querySelector(".pnl");
    return !!(p && p.contains(document.activeElement));
  });
  return {
    pass: state.role === "complementary" && state.ariaModal === null && !focusInside,
    measured: `role="${state.role}" aria-modal=${state.ariaModal === null ? "absent" : `"${state.ariaModal}"`} · focus stayed on ${at.tag}${at.id ? "#" + at.id : ""} ("${at.name}"), inside the panel=${focusInside}`,
    extra: { state, landed: at }
  };
});

// ------------------------------------------------------ 12. visible focus ring

await step(12, "visible focus on every stop", async () => {
  if (!stops.length) return { pass: false, measured: "no stops recorded in check 2" };
  const dark = stops.filter((s) => !s.ring.visible);
  const rings = [...new Set(stops.map((s) => s.ring.outline))];
  const shadows = [...new Set(stops.map((s) => s.ring.shadow))].filter((s) => s !== "none");
  return {
    pass: dark.length === 0,
    measured: dark.length
      ? `${dark.length}/30 stops without a focus ring: ${dark.map((s) => `"${s.name}" (${s.tag}, outline ${s.ring.outline})`).join(", ")}`
      : `30/30 stops carry: outline ${rings.join(" / ")}${shadows.length ? ` · box-shadow ${shadows.join(" / ")}` : ""}`,
    extra: { rings, shadows, offenders: dark.map((s) => s.name) }
  };
});

// ---------------------------------------------------------------- the report

const order = (cycle.length ? cycle : focusPath).map((s) => ({ name: s.name, tag: s.tag, role: s.role, docY: s.docY }));
const four = results.find((r) => r.n === 4);
visualOrder = four?.order ?? [];
const payload = {
  url: pageUrl,
  at: new Date().toISOString(),
  viewport: VIEWPORT,
  checks: results,
  focusPath: {
    stops: stops.length,
    distinct: cycle.length,
    first: firstStop ? { name: firstStop.name, tag: firstStop.tag, docY: firstStop.docY } : null,
    last: lastStop ? { name: lastStop.name, tag: lastStop.tag, docY: lastStop.docY } : null,
    order,
    visualOrder
  },
  stops
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);

const failed = results.filter((r) => !r.pass);
console.log("");
console.log(`focus path — ${stops.length} stops recorded, ${cycle.length} distinct in Tab order: ${order.map((s) => s.name).join(" → ")}`);
console.log(`visual order — ${visualOrder.map((s) => `${s.name} (y=${s.docY})`).join(" → ")}`);
console.log(`first: "${firstStop?.name}" ${firstStop?.tag} · last: "${lastStop?.name}" ${lastStop?.tag}`);
console.log(`json: ${outPath}`);
console.log(`console: ${consoleNoise.length ? consoleNoise.join(" | ") : "clean"}`);
console.log(`${results.length - failed.length}/${results.length} passed${failed.length ? ` · FAILED ${failed.map((f) => f.n).join(", ")}` : ""}`);

await browser.close();
process.exit(failed.length ? 1 : 0);
