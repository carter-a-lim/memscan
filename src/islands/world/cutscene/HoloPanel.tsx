/**
 * The panel: one component, two modes. `bio` is the wrist hologram in beat 2,
 * `case` is the project case study in beat 5 — the same surface, the same
 * chrome, the same type, because the site has exactly one reading surface.
 *
 * `case` is the skyline station's. The five towers are the five projects, so
 * pointing at one names it before the click and opening it reads the project
 * record in `content.ts` as real page text. The canvas is `pointer-events:
 * none`, so the pointer is read on `window` and resolved through
 * `skyline/pick`; the `.cut-projects` list in `cutscene.astro` stays the source
 * of truth and the keyboard path, and with this mounted a click on one of its
 * links opens the same panel instead of jumping the page — with JavaScript off
 * the links are still links.
 *
 * `bio` renders nothing yet: beat 2's wrist hologram is its own pass and is
 * built in this same frame, on the same chrome, by its own owner.
 */

import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import type { PerspectiveCamera } from "three";
import { PROJECTS, TOWER_LABEL, type Item } from "./content";
import { live } from "./live";
import { anchorAt, pickAt, type PickSize } from "../skyline/pick";

export type HoloMode = "bio" | "case";

/* ------------------------------------------------------------------ camera */

/**
 * The film's camera, handed to a panel that is DOM.
 *
 * `HoloPanel` renders beside the canvas, so it has no fiber context of its own:
 * `PickCamera` sits inside the Canvas (one line in `Prototype`) and keeps this
 * module's view of where the lens is and how big the frame is.
 */
let view: { camera: PerspectiveCamera; size: PickSize } | null = null;

export function PickCamera(): null {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  useEffect(() => {
    view = { camera, size: { width: size.width, height: size.height } };
    return () => {
      view = null;
    };
  }, [camera, size]);
  return null;
}

/* ----------------------------------------------------------------- content */

/** A tower's slug is its project's, under either the model's or the record's prefix. */
const projectFor = (slug: string): Item | null => {
  const bare = slug.replace(/^hero-/, "");
  return PROJECTS.find((p) => p.id === `project-${bare}`) ?? null;
};

const labelFor = (slug: string): string => {
  const project = projectFor(slug);
  return project ? (TOWER_LABEL[project.id] ?? "") : "";
};

/* ------------------------------------------------------------ interactions */

/** A press shorter than this, with less travel, is a click and not a scroll. */
const PRESS = { move: 6, ms: 600 };
/** No hover reads for a moment after the page moves under the pointer. */
const QUIET_MS = 150;

interface HoloStats {
  /** Every registered tower, at its projected screen position. */
  towers: () => Array<{ slug: string; id: string | null; x: number; y: number; crownX: number; crownY: number; onScreen: boolean }>;
  /** The project id the panel is showing, or null. */
  open: () => string | null;
  /** The slug under a client point, as a pointer over the render would read it. */
  at: (clientX: number, clientY: number) => string | null;
}

declare global {
  interface Window {
    __holo?: HoloStats;
  }
}

export function HoloPanel({ mode = "case" }: { mode?: HoloMode }): React.ReactElement | null {
  const [openId, setOpenId] = useState<string | null>(null);
  /** Held while the panel closes, so the study is still on screen as it goes. */
  const [shownId, setShownId] = useState<string | null>(null);
  const [hoverSlug, setHoverSlug] = useState<string | null>(null);
  const tag = useRef<HTMLDivElement | null>(null);
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const openRef = useRef<string | null>(null);

  useEffect(() => {
    openRef.current = openId;
    if (openId) setShownId(openId);
  }, [openId]);

  const open = (id: string, from: HTMLElement | null) => {
    trigger.current = from;
    setOpenId(id);
  };

  const close = () => {
    const back = trigger.current;
    trigger.current = null;
    setOpenId(null);
    if (back && document.contains(back)) back.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!openId) return;
    closeButton.current?.focus({ preventScroll: true });
  }, [openId]);

  useEffect(() => {
    if (mode !== "case") return;
    let press: { x: number; y: number; at: number } | null = null;
    let moved: number = -Infinity;
    let queued = 0;
    let latest: { x: number; y: number; over: boolean } | null = null;
    let hovering: string | null = null;
    let cursor = "";

    const hitAt = (x: number, y: number) => {
      // The towers are the skyline station's; before the visitor has landed
      // they are not the thing in front of him and they are not clickable.
      if (!view || !live.landed) return null;
      return pickAt(x, y, view.camera, view.size);
    };

    const setHover = (slug: string | null) => {
      if (slug === hovering) return;
      hovering = slug;
      setHoverSlug(slug);
      const next = slug ? "pointer" : "";
      if (next !== cursor) {
        document.documentElement.style.cursor = next;
        cursor = next;
      }
    };

    const readHover = () => {
      queued = 0;
      if (!latest) return;
      if (performance.now() - moved < QUIET_MS) {
        setHover(null);
        return;
      }
      setHover(latest.over ? null : hitAt(latest.x, latest.y));
    };

    const onScroll = () => {
      moved = performance.now();
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const over = e.target instanceof Element ? e.target.closest("a,button,[role='dialog']") !== null : false;
      latest = { x: e.clientX, y: e.clientY, over };
      if (!queued) queued = requestAnimationFrame(readHover);
    };

    const onLeave = () => {
      latest = null;
      setHover(null);
    };

    const onDown = (e: PointerEvent) => {
      press = e.button === 0 ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
    };

    const onUp = (e: PointerEvent) => {
      const down = press;
      press = null;
      if (!down || e.button !== 0) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > PRESS.move) return;
      if (performance.now() - down.at > PRESS.ms) return;
      // A wheel or a touch that moved the page between down and up is a
      // scroll's tail end, not a click at the point it finished on.
      if (performance.now() - moved < QUIET_MS) return;
      if (e.target instanceof Element && e.target.closest("a,button,[role='dialog']")) return;
      const slug = hitAt(e.clientX, e.clientY);
      const project = slug ? projectFor(slug) : null;
      if (!project) return;
      const link = document.querySelector<HTMLElement>(`.cut-projects li#${project.id} a`);
      open(project.id, link);
    };

    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const link = target?.closest<HTMLAnchorElement>(".cut-projects a");
      if (!link) return;
      const id = link.closest("li")?.id ?? "";
      if (!PROJECTS.some((p) => p.id === id)) return;
      e.preventDefault();
      open(id, link);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !openRef.current) return;
      e.preventDefault();
      close();
    };

    const onBlur = () => setHover(null);

    window.addEventListener("wheel", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("touchmove", onScroll, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onBlur);
    document.addEventListener("click", onClick);
    window.addEventListener("keydown", onKey);

    const stats: HoloStats = {
      towers: () => {
        if (!view) return [];
        return [...PROJECTS].flatMap((project) => {
          const slug = `hero-${project.id.replace(/^project-/, "")}`;
          const at = anchorAt(slug, view!.camera, view!.size);
          if (!at) return [];
          return [{ slug, id: project.id, x: at.x, y: at.y, crownX: at.crownX, crownY: at.crownY, onScreen: at.onScreen }];
        });
      },
      open: () => openRef.current,
      at: (x: number, y: number) => hitAt(x, y)
    };
    window.__holo = stats;

    return () => {
      window.removeEventListener("wheel", onScroll);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("touchmove", onScroll);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKey);
      if (queued) cancelAnimationFrame(queued);
      document.documentElement.style.cursor = "";
      if (window.__holo === stats) delete window.__holo;
    };
    // `open` and `close` are re-created each render but read only refs and
    // setters; the listeners are bound once for the panel's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // The name follows the tower while it is hovered: the camera is the thing
  // that moves, so the plate is placed from the lens, not from the pointer.
  useEffect(() => {
    if (!hoverSlug) return;
    let raf = 0;
    const place = () => {
      const el = tag.current;
      if (el && view) {
        const at = anchorAt(hoverSlug, view.camera, view.size);
        if (at) {
          const x = Math.min(Math.max(at.crownX, 72), view.size.width - 72);
          const y = Math.min(Math.max(at.crownY, 60), view.size.height - 24);
          el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
        }
      }
      raf = requestAnimationFrame(place);
    };
    raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [hoverSlug]);

  if (mode === "bio") return null;

  const shown = shownId ? (PROJECTS.find((p) => p.id === shownId) ?? null) : null;

  return (
    <>
      <style>{CSS}</style>
      <div ref={tag} className="holo-tag" data-on={hoverSlug ? "1" : "0"} aria-hidden="true">
        <b>{hoverSlug ? labelFor(hoverSlug) : ""}</b>
        <i />
      </div>
      <section
        id="holo-case"
        className="holo-case"
        role="dialog"
        aria-modal="false"
        aria-labelledby="holo-case-title"
        aria-hidden={openId ? undefined : true}
        inert={openId ? undefined : true}
        data-open={openId ? "open" : "closed"}
      >
        <button ref={closeButton} type="button" className="holo-close" onClick={close}>
          Close
        </button>
        {shown ? (
          <>
            <h2 id="holo-case-title" className="holo-case-title">
              {TOWER_LABEL[shown.id] ?? ""}
            </h2>
            <p className="holo-case-height">{shown.sub}</p>
            {shown.todo ? (
              <p className="holo-case-todo">TODO(carter)</p>
            ) : (
              <p className="holo-case-line">{shown.line}</p>
            )}
            {shown.href ? (
              <a className="holo-case-link" href={shown.href} rel="noopener">
                {shown.href.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </a>
            ) : null}
          </>
        ) : null}
      </section>
    </>
  );
}

/**
 * The same chrome as `panelChrome.ts`, as CSS, because the panel needs focus
 * and hover states and those cannot be written inline. Every selector is
 * `holo-` prefixed, so nothing here reaches anything else on the page.
 */
const CSS = `
.holo-case {
  position: fixed;
  z-index: 4;
  left: 24px;
  bottom: 24px;
  width: min(384px, calc(100vw - 32px));
  margin: 0;
  padding: 20px 20px 18px;
  background: rgba(5, 6, 15, 0.9);
  border: 1px solid rgba(255, 244, 220, 0.22);
  clip-path: polygon(0 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 16px 100%, 0 calc(100% - 16px));
  color: #FFF4DC;
  font-family: "Chakra Petch", sans-serif;
  opacity: 0;
  transform: translateY(12px);
  visibility: hidden;
  pointer-events: none;
  transition:
    opacity 240ms cubic-bezier(0.4, 0, 0.2, 1),
    transform 240ms cubic-bezier(0.4, 0, 0.2, 1),
    visibility 0s linear 240ms;
}
.holo-case[data-open="open"] {
  opacity: 1;
  transform: none;
  visibility: visible;
  pointer-events: auto;
  transition-delay: 0s, 0s, 0s;
}
/* The one edge that is lit: a hairline of sodium, the same line the city uses. */
.holo-case::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  width: 44px;
  height: 1px;
  background: #FFC24A;
}
.holo-case-title {
  margin: 0;
  font-size: clamp(24px, 3vw, 34px);
  line-height: 1;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #FFF4DC;
  text-shadow: 2px 0 0 rgba(53, 224, 224, 0.85), -2px 0 0 rgba(255, 42, 90, 0.85);
}
.holo-case-height {
  margin: 10px 0 0;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.14em;
  color: #FFC24A;
}
.holo-case-line {
  margin: 14px 0 0;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 244, 220, 0.18);
  max-width: 46ch;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.5;
  letter-spacing: 0.01em;
  color: rgba(255, 244, 220, 0.86);
}
.holo-case-todo {
  margin: 14px 0 0;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 244, 220, 0.18);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.06em;
  color: #FF2A5A;
}
.holo-case-link {
  display: inline-block;
  margin-top: 16px;
  color: #FFF4DC;
  font-size: 14px;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
}
.holo-case-link:hover {
  color: #FFC24A;
}
.holo-case-link:focus-visible,
.holo-close:focus-visible {
  outline: 2px solid #35E0E0;
  outline-offset: 3px;
}
.holo-close {
  position: absolute;
  top: 12px;
  right: 12px;
  appearance: none;
  background: transparent;
  border: 1px solid rgba(255, 244, 220, 0.28);
  color: #FFF4DC;
  font: inherit;
  font-size: 11px;
  letter-spacing: 0.1em;
  padding: 5px 9px;
  cursor: pointer;
  clip-path: polygon(0 0, calc(100% - 6px) 0, 100% 6px, 100% 100%, 6px 100%, 0 calc(100% - 6px));
  transition: border-color 160ms cubic-bezier(0.4, 0, 0.2, 1), color 160ms cubic-bezier(0.4, 0, 0.2, 1);
}
.holo-close:hover {
  border-color: #FFC24A;
  color: #FFC24A;
}
/* The tower's own name, in paper, on the tower. */
.holo-tag {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 3;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  opacity: 0;
  transition: opacity 140ms cubic-bezier(0.4, 0, 0.2, 1);
}
.holo-tag[data-on="1"] {
  opacity: 1;
}
.holo-tag b {
  font-family: "Chakra Petch", sans-serif;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #FFF4DC;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8), 0 0 14px rgba(0, 0, 0, 0.65);
  white-space: nowrap;
}
.holo-tag i {
  display: block;
  width: 24px;
  height: 1px;
  background: #FFC24A;
}
@media (prefers-reduced-motion: reduce) {
  .holo-case,
  .holo-tag,
  .holo-close {
    transition: none;
  }
  .holo-case {
    transform: none;
  }
}
@media (max-width: 640px) {
  .holo-case {
    left: 12px;
    bottom: 12px;
    width: calc(100vw - 24px);
  }
}
`;
