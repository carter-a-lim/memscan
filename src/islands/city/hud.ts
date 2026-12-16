import Lenis from "lenis";
import { clamp } from "../world/descent";
import type { ToWorker } from "../world/bridge";

/**
 * The page half of the descent.
 *
 * The camera is in the worker now, so everything that is *page* — the panels'
 * lift doors, the station nav, the altitude readout, the link an event has to
 * land on — stays here and runs on its own frame loop. It publishes the two
 * things the renderer cannot know (where the page is scrolled, what the clock
 * reads) and applies the one thing the renderer cannot do (moving an element
 * onto a painted board).
 *
 * The loop is the page's clock, deliberately: a capture harness that pins
 * `getDelta` freezes this and the renderer on the same instant, and a frame
 * that takes a long time hands the renderer the same delta the descent has
 * always integrated.
 */
export interface View {
  k: number;
  alt: number;
  station: number;
}

const PANEL_HOLD = 0.38;
const PANEL_GAP = 0.09;

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export function startHud(view: View, post: (message: ToWorker) => void): () => void {
  const root = document.documentElement;
  const stations = Array.from(document.querySelectorAll<HTMLElement>(".station"));
  const navs = Array.from(document.querySelectorAll<HTMLElement>(".nav-item[data-station]"));
  const mini = Array.from(document.querySelectorAll<HTMLElement>(".stations-mini b"));
  const altValue = document.getElementById("alt-value");

  const lastStation = { value: -1 };
  const lastAlt = { value: -999 };
  const lastK = { value: -1 };
  const lastPanel = [9, 9, 9];
  let frames = 0;

  const maxScroll = () => Math.max(1, root.scrollHeight - window.innerHeight);

  const lenis = new Lenis({ lerp: 0.4, wheelMultiplier: 1, touchMultiplier: 1.5, smoothWheel: true });

  const jump = (index: number) => {
    lenis.scrollTo((index / 2) * maxScroll(), { duration: 1.15, easing: easeInOut });
  };

  const onNavClick = (event: Event) => {
    event.preventDefault();
    const element = event.currentTarget as HTMLElement;
    const index = Number(element.dataset.station);
    if (Number.isFinite(index)) jump(clamp(index, 0, 2));
  };
  navs.forEach((nav) => nav.addEventListener("click", onNavClick));

  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "ArrowDown" || event.key === "PageDown") {
      event.preventDefault();
      jump(clamp(view.station + 1, 0, 2));
    } else if (event.key === "ArrowUp" || event.key === "PageUp") {
      event.preventDefault();
      jump(clamp(view.station - 1, 0, 2));
    } else if (event.key === "e" || event.key === "E") {
      // The artefact slot advertises E · OPEN, so E has to open it.
      const active = document.querySelector<HTMLElement>(".artefact-item:not([hidden]) a");
      if (active) {
        event.preventDefault();
        active.click();
      }
    } else if (event.key === "Home") {
      event.preventDefault();
      jump(0);
    } else if (event.key === "End") {
      event.preventDefault();
      jump(2);
    }
  };
  window.addEventListener("keydown", onKey);

  // The page clock. `getDelta` is what a capture harness overrides to freeze a
  // frame, so it is the only source of a delta here.
  const clock = { elapsedTime: 0, last: performance.now(), getDelta: () => 0 };
  clock.getDelta = () => {
    const now = performance.now();
    const delta = (now - clock.last) / 1000;
    clock.last = now;
    clock.elapsedTime += delta;
    return delta;
  };
  (window as unknown as { __clock: unknown }).__clock = clock;

  const applyStation = () => {
    if (view.station === lastStation.value) return;
    lastStation.value = view.station;
    const station = view.station;
    navs.forEach((nav, index) => nav.classList.toggle("is-active", index === station));
    mini.forEach((item, index) => item.classList.toggle("is-active", index === station));
    stations.forEach((el, index) => {
      if (index === station) el.removeAttribute("inert");
      else el.setAttribute("inert", "");
    });
    root.dataset.station = String(station);
  };

  const panels = () => {
    const focus = clamp(view.k) * 2;
    for (let i = 0; i < stations.length; i += 1) {
      const el = stations[i];
      const d = i - focus;
      const ad = Math.abs(d);

      // A lift door, not a dissolve: a panel is fully up inside its own window,
      // holds 92% or better, and is gone before the next one starts.
      const opacity = ad <= PANEL_HOLD ? 1 : Math.max(0, 1 - (ad - PANEL_HOLD) / PANEL_GAP);

      if (opacity <= 0.004) {
        if (lastPanel[i] !== 0) {
          el.style.opacity = "0";
          el.style.visibility = "hidden";
          el.style.pointerEvents = "none";
          el.style.transform = `translate3d(0, ${(d * 230).toFixed(1)}px, 0)`;
          lastPanel[i] = 0;
        }
        continue;
      }

      const rounded = Math.round(opacity * 1000) / 1000;
      if (lastPanel[i] === rounded) continue;
      lastPanel[i] = rounded;

      el.style.visibility = "visible";
      el.style.opacity = opacity.toFixed(3);
      // A settled panel gets no transform and no filter: both promote it to its
      // own composited layer, and a layer promoted after the page has painted
      // counts as a fresh paint of its text — which is what made a paragraph of
      // body copy the page's largest contentful paint at eight seconds.
      if (opacity >= 1) {
        el.style.transform = "";
        el.style.filter = "";
      } else {
        el.style.transform = `translate3d(0, ${((d - Math.sign(d) * PANEL_HOLD) * 150).toFixed(1)}px, 0) scale(${(1 - (1 - opacity) * 0.01).toFixed(3)})`;
        el.style.filter = `blur(${((1 - opacity) * 1.6).toFixed(2)}px) brightness(${(0.92 + opacity * 0.08).toFixed(3)})`;
      }
      el.style.pointerEvents = opacity > 0.9 ? "auto" : "none";
    }

    const alt = Math.max(1, Math.round(view.alt));
    if (alt !== lastAlt.value) {
      lastAlt.value = alt;
      if (altValue) altValue.textContent = String(alt);
    }

    if (Math.abs(view.k - lastK.value) > 0.0008) {
      lastK.value = view.k;
      root.style.setProperty("--k", view.k.toFixed(4));
    }
  };

  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const dt = clock.getDelta();
    lenis.raf(performance.now());
    const max = root.scrollHeight - window.innerHeight;
    const target = max > 0 ? clamp(window.scrollY / max) : 0;
    post({ type: "tick", t: clock.elapsedTime, dt: Math.min(Math.max(dt, 0), 0.1), target });
    // A live frame counter, so a capture harness can tell a running descent
    // from a canvas that quietly failed: a check that passes on a dead canvas
    // is worse than no check.
    frames += 1;
    if (frames % 4 === 0) root.dataset.frames = String(frames);
    applyStation();
    panels();
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    lenis.destroy();
    navs.forEach((nav) => nav.removeEventListener("click", onNavClick));
    window.removeEventListener("keydown", onKey);
  };
}
