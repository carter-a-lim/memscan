/**
 * The panel's front door, and the only part of it that is in the first chunk.
 *
 * It binds `E` and the `[data-panel-open]` controls, resolves a deep link, and
 * then — only then — imports the surface. Everything that draws is in the async
 * chunk, so the page a visitor lands on never pays for a panel they have not
 * asked for.
 *
 * `E` is the site's key, not the page's: it works from any beat, from any element
 * that is not a text field, and never while a modifier is held.
 */

import { close, getSnapshot, isOpen, open, type MenuTab, type PanelMode } from "./state";
import { setData, type PanelData } from "./data";

const MODES: readonly PanelMode[] = ["bio", "case", "story", "menu"];

const asMode = (value: string | null | undefined): PanelMode | null =>
  value && (MODES as readonly string[]).includes(value) ? (value as PanelMode) : null;

const asTab = (value: string | null | undefined): MenuTab | undefined =>
  value === "dossier" || value === "loadout" || value === "achievements" || value === "links" ? value : undefined;

/** A text field keeps its letter; the site's key must not eat a typed `e`. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");

let booted = false;
let mounting: Promise<void> | null = null;

/**
 * The route serializes the registry into the page; the panel reads it here. A
 * missing payload leaves the modes on their placeholders instead of guessing.
 */
function takePayload() {
  const node = document.getElementById("panel-data");
  if (!node?.textContent) return;
  try {
    setData(JSON.parse(node.textContent) as PanelData);
  } catch (error) {
    console.warn("[panel] the payload did not parse", error);
  }
}

function ensure() {
  if (!mounting) mounting = import("./mount").then((module) => module.mountPanel());
  return mounting;
}

async function ask(mode: PanelMode, id?: string | null, tab?: MenuTab, from?: HTMLElement | null) {
  await ensure();
  open(mode, { id: id ?? null, tab, from: from ?? null });
}

export function bootPanel() {
  if (booted) return;
  booted = true;
  takePayload();

  window.addEventListener(
    "keydown",
    (event) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (typing(event.target)) return;
      if (event.key.toLowerCase() !== "e") return;
      const state = getSnapshot();
      if (isOpen() && state.mode === "menu") {
        event.preventDefault();
        close();
        return;
      }
      event.preventDefault();
      void ask("menu");
    },
    true
  );

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-panel-open]") : null;
    if (!(target instanceof HTMLElement)) return;
    const mode = asMode(target.dataset.panelOpen);
    if (!mode) return;
    event.preventDefault();
    void ask(mode, target.dataset.panelId ?? null, asTab(target.dataset.panelTab), target);
  });

  const query = new URLSearchParams(window.location.search);
  const mode = asMode(query.get("open"));
  if (mode) void ask(mode, query.get("id"), asTab(query.get("tab")));

  window.__panel = {
    open: (next, id) => void ask(next, id ?? null),
    close,
    state: getSnapshot,
    loaded: () => document.getElementById("panel-root") !== null
  };
}

declare global {
  interface Window {
    __panel?: {
      open: (mode: PanelMode, id?: string | null) => void;
      close: () => void;
      state: () => ReturnType<typeof getSnapshot>;
      loaded: () => boolean;
    };
  }
}
