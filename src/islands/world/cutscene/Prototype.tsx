/**
 * The cutscene prototype: one route, six beats, no site around it.
 *
 * This is the only place the beats are assembled, and the only place the scroll
 * becomes a camera. Each beat's geometry is a file beside this one, authored in
 * metres against `beats.ts` and the keys in it — no part file owns a camera, and
 * no part file imports another.
 *
 * The scene is two groups. The city's own components are authored in site units
 * and take the altitude as a downward offset, exactly as under `Stage`. The
 * cutscene's set is authored in metres, so it takes the altitude as a multiply:
 * `scale = ALT_SCALE`, `y = −alt · ALT_SCALE`.
 *
 * The fall is a held state: it keeps running while the visitor keeps going, and
 * it ends only when they choose to land. The landing runs beat 4 as a fixed
 * timeline with no input, then hands the scroll back at the street.
 */

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Fog, Group, PerspectiveCamera } from "three";
import { City } from "../City";
import { FarCarpet } from "../FarCarpet";
import { FarCity } from "../FarCity";
import { Ground } from "../Ground";
import { Plaza } from "../Plaza";
import { Overpass } from "../Overpass";
import { Traffic } from "../Traffic";
import { Signs } from "../Signs";
import { Rain } from "../Rain";
import { Street } from "../Street";
import { StreetLife } from "../StreetLife";
import { SkyDome } from "../SkyDome";
import { HeroModels } from "../HeroModels";
import { Post } from "../Post";
import { SKY } from "../manifest";
import { world } from "../state";
import { STREAM } from "./content";
import { live } from "./live";
import {
  ALT_SCALE,
  BANDS,
  CRASH_SECONDS,
  DOC_VH_AFTER_LANDING,
  DOC_VH_BEFORE_LANDING,
  STREET_START_VH,
  altAt0,
  arcAt,
  bodyAt,
  camAt,
  crashBody,
  crashCam,
  crashAlt,
  fallAlt,
  streamPassed,
  units,
  unitsZ,
  heightUnits,
  ORIGIN_Z
} from "./beats";
import { Roof } from "./Roof";
import { NameSign } from "./NameSign";
import { TowerNames } from "./TowerNames";
import { Signage } from "./Signage";
import { Figure } from "./Figure";
import { Fall } from "./Fall";
import { Crash } from "./Crash";
import { SideStreet } from "./SideStreet";
import { HoloPanel } from "./HoloPanel";

/** What the capture harness reads. One object, no DOM scraping. */
export interface CutStats {
  ready: boolean;
  band: string;
  alt: number;
  fallU: number;
  passed: number;
  calls: number;
  fps: number;
  frames: number;
  scrollTo: (vh: number) => void;
  feed: (px: number) => void;
  land: () => void;
}

declare global {
  interface Window {
    __cutscene?: CutStats;
  }
}

export const state: CutStats = {
  ready: false,
  band: "roof",
  alt: 575,
  fallU: 0,
  passed: 0,
  calls: 0,
  fps: 0,
  frames: 0,
  scrollTo: () => undefined,
  feed: () => undefined,
  land: () => undefined
};

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error("[cutscene]", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const VH = (vh: number) => (vh / 100) * window.innerHeight;

/**
 * The driver: scroll to band to camera. Also the fall's extra input, the landing
 * control and the crash timeline, because they are one state machine.
 */
function Rig() {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const smooth = useRef(0);
  const vel = useRef(0);
  const extra = useRef(0);
  const crashT = useRef(0);
  const mode = useRef<"scroll" | "crash">("scroll");
  const fpsClock = useRef({ last: 0, frames: 0 });
  const calls = useRef(0);

  useEffect(() => {
    const land = () => {
      if (mode.current === "crash" || live.landed) return;
      // Landing is only meaningful inside the fall.
      if (live.band !== "fall") return;
      mode.current = "crash";
      crashT.current = 0;
    };

    // The fall keeps taking input at the bottom of the page, so scrolling more
    // never lands him and never runs out.
    const onWheel = (event: WheelEvent) => {
      if (mode.current === "crash" || live.band !== "fall") return;
      const atBottom = window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2;
      if (atBottom) extra.current += event.deltaY;
    };
    let lastTouch = 0;
    const onTouch = (event: TouchEvent) => {
      if (mode.current === "crash" || live.band !== "fall") return;
      const y = event.touches[0]?.clientY ?? 0;
      if (lastTouch) extra.current += (lastTouch - y) * 1.4;
      lastTouch = y;
    };
    const onKey = (event: KeyboardEvent) => {
      if (mode.current === "crash") return;
      const key = event.key.toLowerCase();
      if (key === "l" || (key === "enter" && document.activeElement?.id === "cut-land")) {
        event.preventDefault();
        land();
      }
      if (live.band === "fall" && (key === "arrowdown" || key === " " || key === "pagedown")) {
        const atBottom = window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2;
        if (atBottom) {
          extra.current += event.key === " " ? 700 : 240;
          if (key === " ") event.preventDefault();
        }
      }
    };

    state.scrollTo = (vh: number) => {
      smooth.current = vh;
      vel.current = 0;
      window.scrollTo({ top: Math.round(VH(vh)), behavior: "instant" as ScrollBehavior });
    };
    state.feed = (px: number) => {
      extra.current += px;
    };
    state.land = land;
    window.__cutscene = state;
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchmove", onTouch, { passive: true });
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("keydown", onKey);
      delete window.__cutscene;
    };
  }, []);

  useFrame((frame, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const cam = camera as PerspectiveCamera;
    live.camera = cam;
    if (cam.fov !== 50) {
      cam.fov = 50;
      cam.updateProjectionMatrix();
    }

    const docVh = live.landed ? DOC_VH_AFTER_LANDING : DOC_VH_BEFORE_LANDING;
    document.documentElement.style.setProperty("--doc-vh", `${docVh}vh`);

    const targetVh = (window.scrollY / window.innerHeight) * 100;
    const omega = 13;
    const zeta = 0.72;
    const acc = omega * omega * (targetVh - smooth.current) - 2 * zeta * omega * vel.current;
    vel.current += acc * delta;
    smooth.current = Math.max(0, smooth.current + vel.current * delta);
    const vh = smooth.current;

    let phase = 0;
    let alt = 0;
    let band: typeof live.band = "roof";
    let x = 0;
    let y = 0;
    let z = 0;

    if (mode.current === "crash") {
      crashT.current = Math.min(CRASH_SECONDS, crashT.current + delta);
      const t = crashT.current;
      live.band = "crash";
      live.crashT = t;
      const body = crashBody(t);
      live.pos = body.pos;
      live.pose = body.pose;
      live.alt = crashAlt(t);
      alt = live.alt;
      const shot = crashCam(t);
      const pos = shot.pos;
      const look = shot.look;
      cam.position.set(units(pos[0]), heightUnits(pos[1]), unitsZ(pos[2]));
      cam.lookAt(units(look[0]), heightUnits(look[1]), unitsZ(look[2]));
      world.k = 1;
      world.alt = alt;
      if (crashT.current >= CRASH_SECONDS) {
        // Control comes back at the street, at its first frame.
        live.landed = true;
        mode.current = "scroll";
        extra.current = 0;
        state.scrollTo(STREET_START_VH + 0.5);
      }
      report(frame);
      return;
    }

    if (vh < 160) {
      band = "roof";
      phase = (vh / 160) * 0.16;
      alt = 575;
      const body = bodyAt(phase);
      live.pos = body.pos;
      live.pose = body.pose;
    } else if (vh < 400) {
      band = "jump";
      phase = 0.16 + ((vh - 160) / 240) * 0.24;
      alt = altAt0(phase);
      const body = bodyAt(phase);
      live.pos = body.pos;
      live.pose = body.pose;
    } else if (vh < 2000) {
      band = "fall";
      const u = (vh - 400) / 1600 + extra.current / (window.innerHeight * 16);
      live.fallU = u;
      alt = fallAlt(u);
      live.pos = arcAt(alt);
      live.pose = "fall";
      phase = 0.4 + 0.26 * Math.min(1, u);
    } else {
      band = "street";
      phase = 0.78 + ((vh - 2000) / 260) * 0.22;
      alt = 2;
      live.pos = [0, 0, 1596 - (vh - 2000) * 0.02];
      live.pose = "up";
    }

    live.band = band;
    live.alt = alt;
    live.phase = phase;
    live.passed = band === "fall" ? streamPassed(alt) : live.passed;
    const near = STREAM.find((item) => Math.abs(item.altM - alt) < 26);
    live.passing = band === "fall" && near ? near.id : null;

    world.k = phase;
    world.alt = alt;

    const { pos, look } = camAt(phase, alt);
    cam.position.set(units(pos[0]), heightUnits(pos[1]), unitsZ(pos[2]));
    cam.lookAt(units(look[0]), heightUnits(look[1]), unitsZ(look[2]));

    report(frame);
  }, 2);

  function report(frame: { clock: { elapsedTime: number } }) {
    state.band = live.band;
    state.alt = live.alt;
    state.fallU = live.fallU;
    state.passed = live.passed;
    state.frames += 1;
    if (state.frames % 2 === 0) state.calls = calls.current;
    const now = frame.clock.elapsedTime;
    fpsClock.current.frames += 1;
    if (now - fpsClock.current.last > 0.5) {
      state.fps = Math.round(fpsClock.current.frames / (now - fpsClock.current.last));
      fpsClock.current.frames = 0;
      fpsClock.current.last = now;
    }
    state.ready = true;
  }

  useFrame(() => {
    calls.current = gl.info.render.calls;
    gl.info.reset();
  }, 3);

  return null;
}

/** Both groups ride the altitude; the driver writes it, not the scroll. */
function AltDrive({ setRig, cityRig }: { setRig: React.RefObject<Group | null>; cityRig: React.RefObject<Group | null> }) {
  useFrame(() => {
    const s = setRig.current;
    if (s) s.scale.setScalar(ALT_SCALE);
    // The city's components each carry their own −alt offset and expect a rig
    // that puts it back: net zero, street at y = 0, the camera does the falling.
    const c = cityRig.current;
    if (c) c.position.y = world.alt;
  });
  return null;
}

/** Aerial perspective on the altitude, as the shipped descent drives it. */
function FogDrive() {
  const scene = useThree((s) => s.scene);
  useFrame(() => {
    const fog = scene.fog as Fog | null;
    if (!fog) return;
    const alt = Math.max(2, world.alt || 2);
    const t = Math.min(1, Math.max(0, Math.log(alt / 380) / Math.log(2000 / 380)));
    fog.near = 420 + 240 * t;
    fog.far = 1150 + 7900 * t + 900 * t;
  });
  return null;
}

function Set() {
  return (
    <>
      <Roof />
      <NameSign />
      <TowerNames />
      <Signage />
      <Figure />
      <Fall />
      <Crash />
      <SideStreet />
    </>
  );
}

function Deferred({ children }: { children: ReactNode }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setGo(true), 350);
    return () => window.clearTimeout(t);
  }, []);
  return go ? <Suspense fallback={null}>{children}</Suspense> : null;
}

function World() {
  const setRig = useRef<Group | null>(null);
  const cityRig = useRef<Group | null>(null);
  return (
    <>
      <FogDrive />
      <AltDrive setRig={setRig} cityRig={cityRig} />
      <group
        ref={(node) => {
          cityRig.current = node;
        }}
      >
        <City />
        <Overpass />
        <Traffic />
        <Signs />
        <Rain aspect={1.6} />
        <Deferred>{<HeroModels />}</Deferred>
      </group>
      <group
        ref={(node) => {
          setRig.current = node;
        }}
        position={[0, 0, ORIGIN_Z]}
        scale={ALT_SCALE}
      >
        <Set />
      </group>
      <Ground />
      <FarCity />
      <FarCarpet />
      <Street />
      <StreetLife />
      <Plaza />
      <SkyDome />
      <Rig />
    </>
  );
}

/** The only HUD in the cutscene, bound to the only state the visitor changes. */
function Hud() {
  const alt = useRef<HTMLSpanElement | null>(null);
  const count = useRef<HTMLSpanElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (alt.current) alt.current.textContent = `${Math.round(live.alt)} m`;
      if (count.current) count.current.textContent = `${live.passed} of ${STREAM.length}`;
      if (wrap.current) wrap.current.dataset.mode = live.band;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="cut-hud" ref={wrap} data-mode="roof">
      <p className="cut-readout">
        <span ref={alt}>575 m</span>
        <span className="cut-sep" aria-hidden="true"> · </span>
        <span ref={count}>0 of {STREAM.length}</span>
      </p>
      <button id="cut-land" className="cut-land" type="button" onClick={() => state.land()}>
        Land
      </button>
    </div>
  );
}

export default function Prototype() {
  const [dpr] = useMemo(() => [Math.min(2, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1)], []);
  void BANDS;
  return (
    <Guard>
      <Canvas
        dpr={dpr}
        camera={{ fov: 50, near: 0.1, far: 16000 }}
        style={{ position: "fixed", inset: 0, pointerEvents: "none", touchAction: "auto" }}
        gl={{ antialias: true, alpha: true, stencil: false, depth: true, powerPreference: "high-performance" }}
        onCreated={({ gl, scene }) => {
          gl.setClearColor(0x000000, 0);
          gl.info.autoReset = false;
          scene.fog = new Fog(SKY.fog, 400, 3000);
        }}
      >
        <World />
        <Post dpr={dpr} />
      </Canvas>
      <HoloPanel />
      <Hud />
    </Guard>
  );
}
