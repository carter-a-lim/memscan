// The rig lives at this path because the build thread owns this file: the
// panel lift doors, the HUD binding and the live frame counter below are
// theirs, carried across unchanged. Only the camera drive and the in-world
// billboard changed, because the city was replaced by the layer stack.
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import Lenis from "lenis";
import { altitudeAt, clamp, smoothstep, travelAt } from "../world/descent";
import { ALT_SCALE, PLAZA, pitchAt } from "../world/manifest";
import { offsetAt } from "../world/cards";
import { LANDING, LAYERS, RAIN_ALT, TIMING } from "../world/manifest";
import { world } from "../world/state";
import { warmDone } from "../world/warm";

interface RigDom {
  stations: HTMLElement[];
  navs: HTMLElement[];
  mini: HTMLElement[];
  altValue: HTMLElement | null;
  billboard: HTMLElement | null;
}

/** The panel window: fully up inside HOLD, gone by HOLD + GAP. 2 * HOLD < 1
 *  keeps the two windows from ever overlapping. */
const PANEL_HOLD = 0.38;
const PANEL_GAP = 0.09;

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

const U = 2 / LANDING.frameHeightM;
const KERB = LANDING.kerbY;
const STREET = LAYERS.findIndex((layer) => layer.id === "street");

export function Descent() {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const lenis = useRef<Lenis | null>(null);
  const dom = useRef<RigDom | null>(null);
  const lastStation = useRef(-1);
  const lastAlt = useRef(-999);
  const lastK = useRef(-1);
  const lastPanel = useRef<number[]>([9, 9, 9]);
  const ready = useRef(false);
  const armed = useRef(false);
  const frames = useRef(0);
  const velocity = useRef(0);

  useEffect(() => {
    const stations = Array.from(document.querySelectorAll<HTMLElement>(".station"));
    const navs = Array.from(document.querySelectorAll<HTMLElement>(".nav-item[data-station]"));
    const mini = Array.from(document.querySelectorAll<HTMLElement>(".stations-mini b"));
    const altValue = document.getElementById("alt-value");

    dom.current = { stations, navs, mini, altValue, billboard: null };

    const maxScroll = () =>
      Math.max(1, document.documentElement.scrollHeight - window.innerHeight);

    const jump = (index: number) => {
      const target = (index / 2) * maxScroll();
      lenis.current?.scrollTo(target, { duration: 1.15, easing: easeInOut });
    };

    const smooth = new Lenis({
      lerp: 0.4,
      wheelMultiplier: 1,
      touchMultiplier: 1.5,
      smoothWheel: true
    });
    lenis.current = smooth;
    world.k = clamp(window.scrollY / maxScroll());

    const onNavClick = (event: Event) => {
      event.preventDefault();
      const element = event.currentTarget as HTMLElement;
      const index = Number(element.dataset.station);
      if (Number.isFinite(index)) jump(clamp(index, 0, 2));
    };
    navs.forEach((nav) => nav.addEventListener("click", onNavClick));

    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const index = world.station;
      if (event.key === "ArrowDown" || event.key === "PageDown") {
        event.preventDefault();
        jump(clamp(index + 1, 0, 2));
      } else if (event.key === "ArrowUp" || event.key === "PageUp") {
        event.preventDefault();
        jump(clamp(index - 1, 0, 2));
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

    return () => {
      navs.forEach((nav) => nav.removeEventListener("click", onNavClick));
      window.removeEventListener("keydown", onKey);
      smooth.destroy();
      lenis.current = null;
    };
  }, []);

  useFrame((state, rawDelta) => {
    const root = document.documentElement;
    if (root.dataset.mode !== "descent") return;

    const delta = Math.min(rawDelta, 0.1);
    lenis.current?.raf(performance.now());

    const max = document.documentElement.scrollHeight - window.innerHeight;
    const target = max > 0 ? clamp(window.scrollY / max) : 0;

    // Snap-settle (spec 4.2): a spring at omega 13 / zeta 0.72 reaches its mark
    // in about 420 ms with one overshoot near 3%, then it pins. The old
    // exponential ease is gone; the camera accelerates and stops.
    const acc =
      TIMING.omega * TIMING.omega * (target - world.k) -
      2 * TIMING.zeta * TIMING.omega * velocity.current;
    velocity.current += acc * delta;
    let k = world.k + velocity.current * delta;
    const pinned = clamp(k);
    if (pinned !== k) {
      k = pinned;
      velocity.current = 0;
    } else if (Math.abs(target - k) < 2e-4 && Math.abs(velocity.current) < 2e-2) {
      k = target;
      velocity.current = 0;
    }
    world.k = k;

    const y = altitudeAt(k);
    world.alt = y;
    world.rain = 1 - smoothstep(RAIN_ALT.full, RAIN_ALT.none, y);

    // Per-layer damping: 40 / 70 / 110 / 160 ms. That stagger is what reads as
    // depth when the camera stops.
    for (let i = 0; i < LAYERS.length; i += 1) {
      const alpha = 1 - Math.exp(-delta / (LAYERS[i].lag / 1000));
      world.lagAlt[i] += (y - world.lagAlt[i]) * alpha;
    }

    // The establishing shot's azimuth: the camera stands a little left of the
    // avenue's axis, so the plaza and its tower sit clear of the panel instead
    // of underneath it.
    const lateral = y > 400 ? -70 + (9 + 70) * (1 - Math.min(1, Math.max(0, (y - 60) / 340))) : 9 * Math.min(1, Math.max(0, (y - 60) / 340));
    // Forward travel is what makes the last leg an avenue: by the street the
    // camera stands on the plaza's rim, not a kilometre back up the road.
    // A plan view: the whole plaza from directly above, orthographic in effect
    // at this height. It is the only way to check the drawn layout against the
    // real one, so it is a URL mode rather than a station.
    if (world.plan) {
      const tilt = (world.planTilt * Math.PI) / 180;
      camera.position.set(PLAZA.x, world.planY, PLAZA.z + Math.tan(Math.PI / 2 - tilt) * world.planY + 0.0015);
      camera.lookAt(PLAZA.x, 0.4, PLAZA.z);
      document.documentElement.classList.add("is-plan");
      return;
    }
    camera.position.set(lateral, y * ALT_SCALE, travelAt(y));
    camera.rotation.x = -pitchAt(y);
    if (world.rig) {
      world.rig.position.y = y;
      // Portrait frames see the middle 29% of a 1.6 card, which is the road,
      // not the window the descent lands on. On a narrow frame the whole
      // multiplane is composed to the right of centre, so the window is in it.
      const aspect = sizeRef.current.width / sizeRef.current.height;
      world.rig.position.x = -0.9 * Math.min(1, Math.max(0, (1.2 - aspect) / 0.7));
    }

    const station = Math.round(clamp(k) * 2);
    if (lastStation.current !== station) {
      const first = lastStation.current < 0;
      lastStation.current = station;
      world.station = station;
      if (!first) world.glitch = 0.9;

      dom.current?.navs.forEach((nav, index) => {
        nav.classList.toggle("is-active", index === station);
      });
      dom.current?.mini.forEach((item, index) => {
        item.classList.toggle("is-active", index === station);
      });
      dom.current?.stations.forEach((el, index) => {
        if (index === station) el.removeAttribute("inert");
        else el.setAttribute("inert", "");
      });
      // The artefact slot follows the station, in CSS.
      document.documentElement.dataset.station = String(station);
    }

    world.glitch = Math.max(0, world.glitch - delta * 2.8);

    const rig = dom.current;
    if (rig) {
      const focus = clamp(k) * 2;
      for (let i = 0; i < rig.stations.length; i += 1) {
        const el = rig.stations[i];
        const d = i - focus;
        const ad = Math.abs(d);

        // A lift door, not a dissolve: a panel is fully up inside its own
        // window, holds 92% or better, and is gone before the next one starts.
        // Two panels must never both be legible at once.
        const opacity = ad <= PANEL_HOLD ? 1 : Math.max(0, 1 - (ad - PANEL_HOLD) / PANEL_GAP);

        if (opacity <= 0.004) {
          if (lastPanel.current[i] !== 0) {
            el.style.opacity = "0";
            el.style.visibility = "hidden";
            el.style.pointerEvents = "none";
            el.style.transform = `translate3d(0, ${(d * 230).toFixed(1)}px, 0)`;
            lastPanel.current[i] = 0;
          }
          continue;
        }

        const rounded = Math.round(opacity * 1000) / 1000;
        if (lastPanel.current[i] === rounded) continue;
        lastPanel.current[i] = rounded;

        el.style.visibility = "visible";
        el.style.opacity = opacity.toFixed(3);
        // A settled panel gets no transform and no filter: both promote it to
        // its own composited layer, and a layer promoted after the page has
        // painted counts as a fresh paint of its text — which is what made a
        // paragraph of body copy the page's largest contentful paint at eight
        // seconds. The focus pull still filters, but only while it is moving.
        if (opacity >= 1) {
          el.style.transform = "";
          el.style.filter = "";
        } else {
          el.style.transform = `translate3d(0, ${((d - Math.sign(d) * PANEL_HOLD) * 150).toFixed(1)}px, 0) scale(${(1 - (1 - opacity) * 0.01).toFixed(3)})`;
          el.style.filter = `blur(${((1 - opacity) * 1.6).toFixed(2)}px) brightness(${(0.92 + opacity * 0.08).toFixed(3)})`;
        }
        el.style.pointerEvents = opacity > 0.9 ? "auto" : "none";
      }

      const alt = Math.max(1, Math.round(world.alt));
      if (alt !== lastAlt.current) {
        lastAlt.current = alt;
        if (rig.altValue) rig.altValue.textContent = String(alt);
      }

      if (Math.abs(k - lastK.current) > 0.0008) {
        lastK.current = k;
        root.style.setProperty("--k", k.toFixed(4));
      }

      // The VOCAVIEW link is projected onto the in-world board by `Signs.tsx`.

      // A live frame counter, so a capture harness can tell a running descent
      // from a canvas that quietly failed: a check that passes on a dead canvas
      // is worse than no check.
      frames.current += 1;
      if (frames.current % 4 === 0) {
        root.dataset.frames = String(frames.current);
      }

      // The stage is invisible until this flips, so the city is revealed on a
      // frame that has already paid for its programs rather than on the one
      // that builds them: see `warm.ts`. The flip waits for one *drawn* frame
      // after the warm-up ends, too: the first full-size draw of the scene and
      // the compositor's first look at the finished canvas are two separate
      // long tasks, and putting them on the same frame makes one of them.
      if (!ready.current) {
        if (warmDone()) {
          if (armed.current) {
            ready.current = true;
            requestAnimationFrame(() => {
              root.dataset.city = "ready";
            });
          } else {
            armed.current = true;
          }
        } else {
          armed.current = false;
        }
      }
    }
  });

  return null;
}
