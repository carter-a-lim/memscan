/**
 * The panel's own state: which mode is open, on what, and which menu tab.
 *
 * Nothing here reads the world. A mode is opened by handing over a mode name and
 * an id; the cutscene's pick handler and the keyboard both call the same
 * `open`. The store is a plain module so opening the panel never imports React:
 * the lazy chunk is the only thing that pays for the surface.
 */

export type PanelMode = "bio" | "case" | "story" | "menu";

export type MenuTab = "dossier" | "loadout" | "achievements" | "links";

export interface PanelState {
  mode: PanelMode | null;
  /** A project id for `case`, a story id for `story`, null for bio and menu. */
  id: string | null;
  tab: MenuTab;
}

export const TABS: ReadonlyArray<{ id: MenuTab; label: string }> = [
  { id: "dossier", label: "Dossier" },
  { id: "loadout", label: "Loadout" },
  { id: "achievements", label: "Achievements" },
  { id: "links", label: "Links" }
];

const CLOSED: PanelState = { mode: null, id: null, tab: "dossier" };

let current: PanelState = CLOSED;
let opener: HTMLElement | null = null;

const listeners = new Set<() => void>();

const announce = () => {
  for (const listener of listeners) listener();
};

export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getSnapshot = () => current;

export interface OpenOptions {
  id?: string | null;
  tab?: MenuTab;
  /** The control that asked for the panel; focus returns to it on close. */
  from?: HTMLElement | null;
}

export function open(mode: PanelMode, options: OpenOptions = {}) {
  const from = options.from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  if (from && from !== document.body) opener = from;
  const next: PanelState = {
    mode,
    id: options.id ?? null,
    tab: options.tab ?? current.tab
  };
  if (next.mode === current.mode && next.id === current.id && next.tab === current.tab) return;
  current = next;
  announce();
}

export function close() {
  if (!current.mode) return;
  current = CLOSED;
  announce();
}

export function setTab(tab: MenuTab) {
  if (current.tab === tab) return;
  current = { ...current, tab };
  announce();
}

/** The element focus came from, consumed by the panel when it closes. */
export function takeOpener(): HTMLElement | null {
  const from = opener;
  opener = null;
  return from;
}

export const isOpen = () => current.mode !== null;
