/**
 * Focus, for a surface that is keyboard-first.
 *
 * A modal mode traps Tab inside the panel and refuses focus that lands outside
 * it; the bio is not modal (it is a wrist readout over a running cutscene), so it
 * never takes focus in the first place. Everything here works on the real DOM
 * order, which is the visual order: the panel is one column, and the tab strip is
 * the only place where the two could drift, so the strip is a roving-tabindex
 * list and Tab leaves it downwards, as the eye does.
 */

import { useEffect, type RefObject } from "react";

const FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "audio[controls]",
  "video[controls]",
  "[tabindex]:not([tabindex='-1'])"
].join(",");

const visible = (el: HTMLElement) => el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0;

export function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => visible(el) && el.tabIndex !== -1);
}

/**
 * Trap Tab and outside focus while `active`. `first` names where focus should
 * land on open; when it returns nothing the first focusable in the surface gets
 * it. Focus in a scrollable panel is moved with `preventScroll`, so opening the
 * panel never scrolls the page underneath it.
 */
export function useFocusTrap(container: RefObject<HTMLElement | null>, active: boolean, first?: () => HTMLElement | null) {
  useEffect(() => {
    const root = container.current;
    if (!active || !root) return;

    const land = first?.() ?? focusables(root)[0] ?? root;
    land.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const list = focusables(root);
      if (!list.length) {
        event.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const firstEl = list[0];
      const lastEl = list[list.length - 1];
      const now = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!now || !root.contains(now)) {
        event.preventDefault();
        (event.shiftKey ? lastEl : firstEl).focus({ preventScroll: true });
        return;
      }
      if (!event.shiftKey && now === lastEl) {
        event.preventDefault();
        firstEl.focus({ preventScroll: true });
      } else if (event.shiftKey && now === firstEl) {
        event.preventDefault();
        lastEl.focus({ preventScroll: true });
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (target === document.body || target === document.documentElement) return;
      if (root.contains(target)) return;
      const list = focusables(root);
      (list[0] ?? root).focus({ preventScroll: true });
    };

    window.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [container, active, first]);
}

/** Return focus to the control that opened the surface, if it is still there. */
export function restoreFocus(from: HTMLElement | null) {
  if (!from || !from.isConnected) return;
  from.focus({ preventScroll: true });
}
