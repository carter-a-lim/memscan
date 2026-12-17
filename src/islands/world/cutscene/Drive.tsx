/**
 * The drive: scroll becomes the film's clock, and the film becomes the camera.
 *
 * The whole picture is `motion.shotAt(t)` — pure, in metres — and the only
 * stateful things here are the three the film is allowed to have: how far the
 * page has been scrolled (damped), that the fall is held until the visitor
 * lands it, and the crash, which runs 4.6 s with no input. Nothing is retimed:
 * the bands are `motion.ts`'s boundaries and the order of battle is the
 * locked brief's.
 *
 * The camera is placed in world units through `worldFrame`, so the cutscene's
 * metres meet the site's scale exactly once, here.
 */

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { PerspectiveCamera } from "three";
import { live } from "./live";
import {
  bandAt,
  fallU,
  shotAt,
  worldFrame,
  FPS,
  STREET,
  TOTAL_FRAMES,
  TOTAL_S,
  type Band,
  type Pose,
  type V3
} from "./motion";

/** Viewport heights of document the scroll needs for each band. */
const BAND_VH = { lead: 830, fall: 1400, street: 260 };
/** Before the landing the page is only the roof and the held fall. */
const DOC_BEFORE = BAND_VH.lead + BAND_VH.fall;
const DOC_AFTER = DOC_BEFORE + BAND_VH.street;
/** Where the clock is at each band's first frame. */
const T = { watch: 9.7, crash: 23.2, street: 27.8 };
const CRASH_S = 4.6;
/** The last frame the held fall may show; only the landing moves past it. */
const FALL_END = T.crash - 1 / FPS;
/** The scroll follows the wheel like a mass on a spring. */
const SPRING = { omega: 13, zeta: 0.72 };

const VH = (n: number) => (n / 100) * window.innerHeight;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** What the capture harness reads. One object, no DOM scraping. */
export interface CutStats {
  ready: boolean;
  step: (t: number | null) => void;
  t: () => number;
  band: () => string;
  pose: () => string;
  calls: () => number;
  fps: () => number;
  telemetry: () => {
    i: number;
    t: number;
    band: string;
    pose: string;
    pos: number[];
    rot: number[];
    fov: number;
    cut: boolean;
    /** The film's own look point and body, in cutscene metres — what the camera
     * was pointed at, which a euler triple cannot tell you unambiguously. */
    look: number[];
    body: number[];
  };
  scrollTo: (vh: number) => void;
  land: () => void;
}

/** The contract's handle. The page owns the global's declaration; this fills it. */
declare global {
  interface Window {
    __cutscene?: CutStats;
  }
}

const host = window as unknown as { __cutscene?: CutStats };

/** The frame's record in `live.ts`, which the parts read instead of the scroll. */
interface LiveFrame {
  t: number;
  frame: number;
  band: Band;
  pose: Pose;
  body: V3;
  alt: number;
  fallU: number;
  cut: boolean;
  landed: boolean;
}

const frameState = live as unknown as LiveFrame;

const blank = { i: 0, t: 0, band: "lead", pose: "hide", pos: [0, 0, 0], rot: [0, 0, 0], fov: 50, cut: false, look: [0, 0, 0], body: [0, 0, 0] };

export const stats: CutStats = {
  ready: false,
  step: () => undefined,
  t: () => 0,
  band: () => "lead",
  pose: () => "hide",
  calls: () => 0,
  fps: () => 0,
  telemetry: () => blank,
  scrollTo: () => undefined,
  land: () => undefined
};

export function Drive(): null {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const gl = useThree((s) => s.gl);

  const forced = useRef<number | null>(null);
  const mode = useRef<"scroll" | "crash">("scroll");
  const crashT = useRef(0);
  const landed = useRef(false);
  const extra = useRef(0);
  const spring = useRef({ p: 0, v: 0 });
  const shown = useRef(0);
  const drawn = useRef(blank);
  const calls = useRef(0);
  const fps = useRef({ at: 0, n: 0, value: 0 });

  useEffect(() => {
    const scrollTo = (vh: number) => {
      window.scrollTo({ top: Math.round(VH(vh)), behavior: "instant" as ScrollBehavior });
      spring.current = { p: vh, v: 0 };
    };
    const feed = (px: number) => {
      extra.current += px;
    };
    const land = () => {
      // The landing is only ever taken from inside the held fall.
      if (mode.current !== "scroll" || shown.current < T.watch || shown.current >= T.crash) return;
      mode.current = "crash";
      crashT.current = 0;
      landed.current = true;
    };
    stats.step = (t: number | null) => {
      forced.current = t;
      if (t === null) {
        // Handing the film back: pick the scroll up where it already is.
        spring.current = { p: window.scrollY / window.innerHeight * 100, v: 0 };
        return;
      }
      const b = bandAt(t);
      mode.current = b === "crash" ? "crash" : "scroll";
      landed.current = landed.current || b === "crash" || b === "street";
      crashT.current = b === "crash" ? t - T.crash : 0;
    };
    stats.t = () => drawn.current.t;
    stats.band = () => drawn.current.band;
    stats.pose = () => drawn.current.pose;
    stats.calls = () => calls.current;
    stats.fps = () => fps.current.value;
    stats.telemetry = () => drawn.current;
    stats.scrollTo = scrollTo;
    stats.land = land;
    host.__cutscene = stats;

    const atBottom = () => window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2;
    const inFall = () => mode.current === "scroll" && shown.current >= T.watch && shown.current < T.crash;

    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "l") land();
      if (!inFall() || !atBottom()) return;
      const step = window.innerHeight * 0.25;
      if (k === " " || k === "pagedown" || k === "arrowdown") feed(step);
      if (k === "pageup" || k === "arrowup") feed(-step);
    };
    const onWheel = (e: WheelEvent) => {
      if (inFall() && atBottom()) feed(e.deltaY);
    };
    let touchY = 0;
    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY ?? touchY;
      if (inFall() && atBottom()) feed(touchY - y);
      touchY = y;
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      if (host.__cutscene === stats) delete host.__cutscene;
    };
  }, []);

  useEffect(() => {
    // Draw calls are counted by hand: the renderer would zero them itself.
    gl.info.autoReset = false;
    return () => {
      gl.info.autoReset = true;
    };
  }, [gl]);

  useFrame((_state, raw) => {
    const dt = Math.min(raw, 0.05);
    const f = forced.current;
    const docVh = mode.current === "crash" || landed.current ? DOC_AFTER : DOC_BEFORE;
    document.documentElement.style.setProperty("--doc-vh", `${docVh}vh`);

    let t: number;
    if (f !== null) {
      // Deterministic capture: every band follows the second it is given.
      t = clamp(f, 0, TOTAL_S - 1 / FPS);
      shown.current = t;
    } else if (mode.current === "crash") {
      crashT.current = Math.min(CRASH_S, crashT.current + dt);
      t = T.crash + crashT.current;
      shown.current = t;
      if (crashT.current >= CRASH_S) {
        // The crash ends where the street begins: hand the scroll back to the
        // street's first frame, so the visitor is never dropped anywhere else.
        mode.current = "scroll";
        extra.current = 0;
        stats.scrollTo(DOC_BEFORE + 2);
      }
    } else {
      // The scroll as a damped mass: it settles in ~150 ms and never snaps.
      const target = clamp((window.scrollY / window.innerHeight) * 100, 0, docVh);
      let left = Math.min(dt, 0.1);
      const h = 1 / 120;
      while (left > 1e-6) {
        const s = Math.min(h, left);
        const p = spring.current;
        p.v += (SPRING.omega * SPRING.omega * (target - p.p) - 2 * SPRING.zeta * SPRING.omega * p.v) * s;
        p.p += p.v * s;
        left -= s;
      }
      const pos = spring.current.p;
      if (pos < BAND_VH.lead) {
        t = (pos / BAND_VH.lead) * T.watch;
      } else if (pos >= DOC_BEFORE && landed.current) {
        // Only reachable once the landing has grown the document: the street
        // runs on the scroll the crash hands back.
        t = Math.min(TOTAL_S - 1 / FPS, T.street + ((pos - DOC_BEFORE) / BAND_VH.street) * (TOTAL_S - T.street));
      } else {
        // The fall is held: the wheel's overflow advances it, and its end is
        // the last fall frame. Scrolling more never lands him.
        const u = clamp((pos - BAND_VH.lead) / BAND_VH.fall + extra.current / VH(BAND_VH.fall));
        t = Math.min(FALL_END, T.watch + u * (T.crash - T.watch));
      }
      shown.current = t;
    }

    const shot = shotAt(t);
    const frame = Math.min(TOTAL_FRAMES, Math.floor(t * FPS + 1e-6) + 1);
    const band = bandAt(t);

    const p = worldFrame(shot.pos);
    const look = worldFrame(shot.look);
    camera.position.set(p[0], p[1], p[2]);
    camera.lookAt(look[0], look[1], look[2]);
    if (shot.roll !== 0) camera.rotateZ(shot.roll);
    if (Math.abs(camera.fov - shot.fov) > 0.01) {
      camera.fov = shot.fov;
      camera.updateProjectionMatrix();
    }

    frameState.t = t;
    frameState.frame = frame;
    frameState.band = band;
    frameState.pose = shot.pose;
    frameState.body = shot.body;
    frameState.alt = Math.max(0, STREET + shot.body[1]);
    frameState.fallU = fallU(t);
    frameState.cut = shot.cut;
    frameState.landed = landed.current;

    drawn.current = {
      i: frame,
      t,
      band,
      pose: shot.pose,
      pos: [camera.position.x, camera.position.y, camera.position.z].map((n) => Math.round(n * 1000) / 1000),
      rot: [camera.rotation.x, camera.rotation.y, camera.rotation.z].map((n) => Math.round(n * 10000) / 10000),
      fov: Math.round(camera.fov * 100) / 100,
      cut: shot.cut,
      look: shot.look.map((n) => Math.round(n * 1000) / 1000),
      body: shot.body.map((n) => Math.round(n * 1000) / 1000)
    };
    // The count is taken after the post pass, in its own frame (priority 2),
    // because the post pass is the last thing that draws: reading here counts
    // the previous frame's tail and then zeroes it.

    fps.current.n += 1;
    const now = performance.now() / 1000;
    if (now - fps.current.at > 0.5) {
      fps.current.value = Math.round(fps.current.n / (now - fps.current.at));
      fps.current = { at: now, n: 0, value: fps.current.value };
    }
    stats.ready = true;
  });

  // After the post pass: one full frame's draw calls, then reset.
  useFrame(() => {
    calls.current = gl.info.render.calls;
    gl.info.reset();
  }, 2);

  return null;
}
