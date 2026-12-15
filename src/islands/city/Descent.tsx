import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import Lenis from "lenis";
import { Color, FogExp2, PerspectiveCamera, Vector3 } from "three";
import {
  APPROACH_Z,
  FOG_ORBIT,
  FOG_COLOR,
  LOOK_END,
  ORBIT_ALT,
  STREET_ALT,
  STREET_X,
  STREET_Z,
  altitudeAt,
  clamp,
  fogAt,
  fovAt,
  smoothstep
} from "./config";
import { sceneState } from "./state";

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

export function Descent() {
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);

  const lenis = useRef<Lenis | null>(null);
  const dom = useRef<RigDom | null>(null);
  const lastStation = useRef(-1);
  const lastAlt = useRef(-999);
  const lastK = useRef(-1);
  const lastPanel = useRef<number[]>([9, 9, 9]);
  const ready = useRef(false);
  const frames = useRef(0);
  const forward = useRef(new Vector3());
  const fogColor = useMemo(() => new Color(FOG_COLOR), []);
  const FOG_STREET = useMemo(() => new Color(FOG_COLOR), []);
  const FOG_HIGH = useMemo(() => new Color(FOG_ORBIT), []);
  const toWindow = useRef(new Vector3());
  const projected = useRef(new Vector3());

  useEffect(() => {
    const stations = Array.from(document.querySelectorAll<HTMLElement>(".station"));
    const navs = Array.from(document.querySelectorAll<HTMLElement>(".nav-item[data-station]"));
    const mini = Array.from(document.querySelectorAll<HTMLElement>(".stations-mini b"));
    const altValue = document.getElementById("alt-value");
    const billboard = document.getElementById("billboard-link");

    dom.current = { stations, navs, mini, altValue, billboard };

    const maxScroll = () =>
      Math.max(1, document.documentElement.scrollHeight - window.innerHeight);

    const jump = (index: number) => {
      const target = (index / 2) * maxScroll();
      lenis.current?.scrollTo(target, { duration: 1.15, easing: easeInOut });
    };

    const smooth = new Lenis({
      lerp: 0.1,
      wheelMultiplier: 1,
      touchMultiplier: 1.5,
      smoothWheel: true
    });
    lenis.current = smooth;
    sceneState.k = clamp(window.scrollY / maxScroll());

    const onNavClick = (event: Event) => {
      event.preventDefault();
      const element = event.currentTarget as HTMLElement;
      const index = Number(element.dataset.station);
      if (Number.isFinite(index)) jump(clamp(index, 0, 2));
    };
    navs.forEach((nav) => nav.addEventListener("click", onNavClick));

    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const index = sceneState.station;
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
    const ease = 1 - Math.pow(0.94, delta * 60);
    sceneState.k += (target - sceneState.k) * ease;

    const k = sceneState.k;
    const time = state.clock.elapsedTime;

    // Position: orbit over the grid, slide to the street, drop, step to the window.
    const orbitAngle = 0.8 + time * 0.006;
    const orbitX = Math.cos(orbitAngle) * 55;
    const orbitZ = Math.sin(orbitAngle) * 55;
    const slide = smoothstep(0.03, 0.42, k);
    const approach = smoothstep(0.82, 1, k);

    const narrow = window.innerWidth < 720 ? -0.3 : 0;
    const x = orbitX + (STREET_X + narrow - orbitX) * slide;
    const z = orbitZ + (STREET_Z - orbitZ) * slide + (APPROACH_Z - STREET_Z) * approach;
    const y = altitudeAt(k);

    camera.position.set(x, y, z);

    // Direction: near vertical at orbit, opening to the street, then the window.
    const yaw = (10 * smoothstep(0.1, 0.9, k) * Math.PI) / 180;
    const pitch = ((-88 + 86 * smoothstep(0.1, 0.95, k)) * Math.PI) / 180;
    forward.current.set(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch)
    );
    toWindow.current.set(
      LOOK_END.x - camera.position.x,
      LOOK_END.y - camera.position.y,
      LOOK_END.z - camera.position.z
    );
    toWindow.current.normalize();
    forward.current.lerp(toWindow.current, smoothstep(0.9, 1, k)).normalize();

    camera.lookAt(
      camera.position.x + forward.current.x,
      camera.position.y + forward.current.y,
      camera.position.z + forward.current.z
    );

    const fov = fovAt(k);
    if (camera instanceof PerspectiveCamera && Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    const fog = fogAt(y);
    sceneState.fog = fog;
    sceneState.lift = Math.pow(clamp(y / ORBIT_ALT), 1.6);
    sceneState.alt = y;
    if (scene.fog instanceof FogExp2) {
      scene.fog.density = fog;
      fogColor.lerpColors(FOG_STREET, FOG_HIGH, Math.pow(clamp(y / ORBIT_ALT), 0.6));
      scene.fog.color.copy(fogColor);
    }

    const station = Math.round(clamp(k) * 2);
    if (lastStation.current !== station) {
      const first = lastStation.current < 0;
      lastStation.current = station;
      sceneState.station = station;
      if (!first) sceneState.glitch = 0.9;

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

    sceneState.glitch = Math.max(0, sceneState.glitch - delta * 2.8);
    sceneState.fx?.set("uTime", time);
    sceneState.fx?.set("uGlitch", Math.min(1, sceneState.glitch));
    sceneState.fx?.set("uAberration", 0.0007);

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
        el.style.transform = `translate3d(0, ${((d - Math.sign(d) * PANEL_HOLD) * 150).toFixed(1)}px, 0) scale(${(1 - (opacity < 1 ? (1 - opacity) * 0.01 : 0)).toFixed(3)})`;
        el.style.filter = `blur(${((1 - opacity) * 1.6).toFixed(2)}px) brightness(${(0.92 + opacity * 0.08).toFixed(3)})`;
        el.style.pointerEvents = opacity > 0.9 ? "auto" : "none";
      }

      const alt = Math.max(1, Math.round(camera.position.y));
      if (alt !== lastAlt.current) {
        lastAlt.current = alt;
        if (rig.altValue) rig.altValue.textContent = String(alt);
      }

      if (Math.abs(k - lastK.current) > 0.0008) {
        lastK.current = k;
        root.style.setProperty("--k", k.toFixed(4));
      }

      if (rig.billboard) {
        if (sceneState.billboard) {
          sceneState.billboard.getWorldPosition(projected.current);
          const distance = camera.position.distanceTo(projected.current);
          projected.current.project(camera);
          const visible =
            projected.current.z < 1 &&
            Math.abs(projected.current.x) < 0.95 &&
            Math.abs(projected.current.y) < 0.95 &&
            distance > 4;
          if (visible) {
            const px = (projected.current.x * 0.5 + 0.5) * window.innerWidth;
            const py = (-projected.current.y * 0.5 + 0.5) * window.innerHeight;
            const height = Math.min(120, Math.max(44, 1500 / distance));
            const width = height * 2.35;
            rig.billboard.style.transform = `translate3d(${(px - width / 2).toFixed(1)}px, ${(py - height / 2).toFixed(1)}px, 0)`;
            rig.billboard.style.width = `${width.toFixed(1)}px`;
            rig.billboard.style.height = `${height.toFixed(1)}px`;
            rig.billboard.style.visibility = "visible";
          } else {
            rig.billboard.style.visibility = "hidden";
          }
        } else {
          rig.billboard.style.visibility = "hidden";
        }
      }

      // A live frame counter, so a capture harness can tell a running descent
      // from a canvas that quietly failed: a check that passes on a dead canvas
      // is worse than no check.
      frames.current += 1;
      if (frames.current % 4 === 0) {
        root.dataset.frames = String(frames.current);
      }

      if (!ready.current) {
        ready.current = true;
        requestAnimationFrame(() => {
          root.dataset.city = "ready";
        });
      }
    }
  });

  return null;
}
