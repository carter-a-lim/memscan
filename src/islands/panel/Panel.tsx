/**
 * The panel: one surface, four modes.
 *
 * The shell owns everything the four modes share — the docking edge, the header,
 * the index readout, the close control, the focus trap and the return of focus —
 * and hands the body to one of four files. `bio` is the exception it must keep:
 * it is a wrist readout over a running cutscene, so it is not a dialog, it never
 * takes focus and it never traps anything.
 *
 * The world behind is never paused and never scroll-locked. The cutscene is the
 * subject; an opaque surface over a frozen city reads as a crash, and freezing it
 * would mean reaching into the driver in `islands/world/`, which another thread
 * owns tonight.
 */

import { useEffect, useRef, useSyncExternalStore } from "react";
import { close, getSnapshot, setTab, subscribe, takeOpener, type PanelMode } from "./state";
import { restoreFocus, useFocusTrap } from "./focus";
import { pad, projectNumber, projectOf, storyNumber, storyOf } from "./data";
import { Bio } from "./Bio";
import { Case } from "./Case";
import { Story } from "./Story";
import { Menu } from "./Menu";

const MODAL: ReadonlySet<PanelMode> = new Set<PanelMode>(["case", "story", "menu"]);

export function Panel() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const surface = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const mode = state.mode;
  const modal = mode !== null && MODAL.has(mode);

  const title = (() => {
    if (mode === "case") return projectOf(state.id)?.label ?? "Project";
    if (mode === "story") return storyOf(state.id)?.heading || "Story";
    if (mode === "menu") return "Menu";
    return "Carter Lim";
  })();

  const index = (() => {
    if (mode === "case") {
      const { n, of } = projectNumber(state.id);
      const height = projectOf(state.id)?.heightM;
      return `case · ${pad(n)}/${pad(of)}${height ? ` · ${height} m` : ""}`;
    }
    if (mode === "story") {
      const { n, of } = storyNumber(state.id);
      return `story · ${pad(n)}/${pad(of)}`;
    }
    if (mode === "menu") return `menu · ${state.tab}`;
    return "bio · 3 lines";
  })();

  useFocusTrap(surface, modal, () => {
    if (mode === "menu") return surface.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? null;
    return closeRef.current;
  });

  useEffect(() => {
    if (!mode) return;
    return () => restoreFocus(takeOpener());
  }, [mode]);

  useEffect(() => {
    if (!mode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [mode]);

  if (!mode) return null;

  return (
    <div
      className="pnl"
      ref={surface}
      data-mode={mode}
      role={modal ? "dialog" : "complementary"}
      aria-modal={modal ? true : undefined}
      aria-labelledby="pnl-title"
      tabIndex={-1}
    >
      <header className="pnl-head">
        <div className="pnl-heading">
          <p className="pnl-index">{index}</p>
          <h2 className="pnl-title" id="pnl-title">
            {title}
          </h2>
        </div>
        <button className="pnl-close" type="button" ref={closeRef} onClick={close}>
          <span className="pnl-close-x" aria-hidden="true">
            ×
          </span>
          <span>close</span>
          <span className="pnl-close-k" aria-hidden="true">
            esc
          </span>
        </button>
      </header>
      <div className="pnl-body">
        {mode === "bio" ? <Bio /> : null}
        {mode === "case" ? <Case id={state.id} /> : null}
        {mode === "story" ? <Story id={state.id} /> : null}
        {mode === "menu" ? <Menu tab={state.tab} onTab={setTab} /> : null}
      </div>
    </div>
  );
}
