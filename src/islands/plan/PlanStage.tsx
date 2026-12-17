/**
 * The plan view, live: the district from directly above, on a lens the visitor can
 * move, built a layer at a time so the city can be watched closing in.
 *
 * The camera is one spherical rig about the core - azimuth, tilt from vertical,
 * radius - so orbiting and dropping from the whole plan to a single roof are the
 * same two gestures, and the three settled poses of the stills are points the rig
 * can also be stepped to. Nothing else in the frame moves.
 *
 * The build is four layers and they arrive in the order the still reads: ground,
 * then the road network and the core, then the blocks, then the roofs. `?build=0`
 * mounts everything at once (what the capture harness does); `?city=1` swaps the
 * traced plan for the generated district, for comparison.
 */

import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { PerspectiveCamera } from "three";
import { City } from "../world/City";
import { Ground } from "../world/Ground";
import { Post } from "../world/Post";
import { world } from "../world/state";
import { PlanBlocks } from "./PlanBlocks";
import { PlanIndex } from "./PlanIndex";
import { mountFlat } from "./flat";
import { PlanEmissive } from "./PlanEmissive";
import { PlanTowerLit } from "./PlanTowerLit";
import { PlanRig } from "./PlanRig";
import { PlanRoofs } from "./PlanRoofs";
import { PlanShadows } from "./PlanShadows";
import { PlanSurface } from "./PlanSurface";
import { PlanWall } from "./PlanWall";
import { loadGapRoads, type GapLoad } from "./parcels";
import { selectGapStreets } from "./plan";
import { AIM, AZIMUTH_DEG, POSES, PUSH_S, TILT_DEG, pushAt, type V3 } from "./push";

/** The city rides `world.alt` downward on the site and the descent owns it. */
world.alt = 0;
world.rain = 0;

type VName = "plan" | "lower" | "near";

const q = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);
const INSTANT = q.get("build") === "0";
const GENERATED = q.get("city") === "1";
const DEBUG = q.get("debug") === "1";
/** `?only=roads` draws the network alone, so its count can be measured on a frame. */
const ROADS_OFF = new URLSearchParams(window.location.search).get("only") === "nostreets";
const ROADS_ONLY = q.get("only") === "roads";
/** `?streets=gaps` draws the network the block gaps derive, not the traced one. */
const GAPS = q.get("streets") === "gaps";
/** `?lite=1` drops the post pass and every tier above the masses, so the route
 *  paints one lit frame on a machine that cannot afford the full grade. It is
 *  the fallback when the full route will not draw, not a second design. */
const LITE = q.get("lite") === "1";
/** `?raw=1` is the see-the-city switch: no post pass, pixel ratio 1, antialias off,
 *  no shadows and no roof or emissive tiers — one instanced draw of the box set at
 *  the plan pose. It exists so a machine that cannot afford the grade still shows
 *  the geometry; it is not a second look. */
const RAW = q.get("raw") === "1";
/** `?radius=<metres>` around the park: the 2D projection's performance control. */
const RADIUS = Math.min(2000, Math.max(200, Number(q.get("radius") ?? 400) || 400));

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const view = {
  /** `pose` when a harness has stepped the lens, `live` when the visitor has. */
  mode: "live" as "live" | "pose",
  name: "live" as string,
  pos: [...POSES.plan.pos] as V3,
  look: [...AIM] as V3,
  axis: { az: AZIMUTH_DEG, el: TILT_DEG, r: 400 }
};

const FOV = 50;

/** Spherical about the core: azimuth degrees from +z, tilt degrees from vertical. */
function fromAxis(az: number, el: number, r: number) {
  const a = (az * Math.PI) / 180;
  const e = (el * Math.PI) / 180;
  view.pos = [AIM[0] + r * Math.sin(e) * Math.sin(a), AIM[1] + r * Math.cos(e), AIM[2] + r * Math.sin(e) * Math.cos(a)];
  view.look = [AIM[0], AIM[1], AIM[2]];
  view.axis = { az, el, r };
}

// Open on the still's own framing: the poses' own tilt and distance, read off
// `push.ts` so the route a visitor lands on is the pose the gate measured. The
// distance used to be the literal 400, which silently stopped being the plan pose
// the moment the district was rebuilt at the still's scale.
fromAxis(AZIMUTH_DEG, TILT_DEG, Math.round(Math.hypot(POSES.plan.pos[0] - AIM[0], POSES.plan.pos[1] - AIM[1], POSES.plan.pos[2] - AIM[2])));

export interface PlanStats {
  ready: boolean;
  /** The medallion's state: the hovered key, the picked key, and the key whose
   *  project the wall is carrying. Null means none, never 0-as-false. */
  hover: number | null;
  pick: number | null;
  panel: number | null;
  /** Step to a settled pose, or to the push at `t` seconds. */
  step: (name: VName | { t: number }) => void;
  /** Hand the lens back to the visitor's own gestures. */
  hold: () => void;
  /** Place the rig directly: azimuth, tilt from vertical, radius. */
  orbit: (az: number, el: number, r: number) => void;
  /** Skip the build: everything on, at once. */
  complete: () => void;
  telemetry: () => {
    name: string;
    mode: string;
    t: number;
    pos: number[];
    look: number[];
    fov: number;
    axis: number[];
    built: number;
    objects: number;
    calls: number;
    fps: number;
    /** The medallion, in the same packet as the camera: an index or null. */
    hover: number | null;
    pick: number | null;
    panel: number | null;
  };
  calls: () => number;
  fps: () => number;
  push: number;
}

/** The medallion's latched state, written by the stage and read by telemetry. */
type Latch = { hover: number | null; pick: number | null };

declare global {
  interface Window {
    __plan?: PlanStats;
    __city?: unknown;
  }
}

const host = window as unknown as { __plan?: PlanStats; __city?: unknown; __plan2d?: unknown };

/** The medallion's latched state, written by the stage and read by telemetry. */
const latched: { hover: number | null; pick: number | null } = { hover: null, pick: null };

let calls = 0;
let fps = 0;
let objects = 0;
let pushT = 0;
const layers = { built: INSTANT ? 4 : 0 };

const stats: PlanStats = {
  hover: null,
  pick: null,
  panel: null,
  ready: false,
  step: (name) => {
    layers.built = 4;
    if (typeof name === "object") {
      pushT = name.t;
      const pose = pushAt(name.t);
      view.pos = [...pose.pos];
      view.look = [...pose.look];
      view.name = `push:${name.t.toFixed(3)}`;
      view.mode = "pose";
      return;
    }
    const pose = POSES[name];
    view.pos = [...pose.pos];
    view.look = [...pose.look];
    view.name = name;
    view.mode = "pose";
  },
  hold: () => {
    view.mode = "live";
    view.name = "live";
    fromAxis(view.axis.az, view.axis.el, view.axis.r);
  },
  orbit: (az, el, r) => {
    view.mode = "live";
    view.name = "live";
    fromAxis(az, clamp(el, 0.9, 52), clamp(r, 250, 1800));
  },
  complete: () => {
    layers.built = 4;
  },
  telemetry: () => ({
    name: view.name,
    mode: view.mode,
    t: pushT,
    pos: view.pos.map((v) => Number(v.toFixed(3))),
    look: view.look.map((v) => Number(v.toFixed(3))),
    fov: FOV,
    axis: [view.axis.az, view.axis.el, view.axis.r],
    built: layers.built,
    objects,
    calls,
    fps,
    hover: latched.hover,
    pick: latched.pick,
    panel: latched.pick
  }),
  calls: () => calls,
  fps: () => fps,
  push: PUSH_S
};

/** Places the lens, then lets `Post` (priority 1) draw it. */
function Eye() {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  useFrame(() => {
    camera.position.set(view.pos[0], view.pos[1], view.pos[2]);
    camera.up.set(0, 1, 0);
    camera.lookAt(view.look[0], view.look[1], view.look[2]);
    if (camera.fov !== FOV) {
      camera.fov = FOV;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

/** Counts the frame's draw calls and frames per second, and reports ready. */
function Meter() {
  const gl = useThree((state) => state.gl);
  const frames = useRef(0);
  const since = useRef(0);
  const settle = useRef(0);

  useFrame((_state, raw) => {
    frames.current += 1;
    since.current += raw;
    if (since.current >= 0.5) {
      fps = frames.current / since.current;
      frames.current = 0;
      since.current = 0;
    }
    if (!stats.ready && layers.built >= 4) {
      if (!settle.current) settle.current = performance.now();
      if (performance.now() - settle.current > 700) stats.ready = true;
    }
  }, 2);

  useFrame(() => {
    calls = gl.info.render.calls;
    gl.info.reset();
  }, 3);

  // A frame can be a real frame of an empty scene, so the gate needs the count
  // of things drawn as well as the luma of what came out.
  useFrame(({ scene }) => {
    let n = 0;
    scene.traverse((o) => {
      const mesh = o as unknown as { isMesh?: boolean; visible?: boolean };
      if (mesh.isMesh && mesh.visible) n += 1;
    });
    objects = n;
  }, 4);

  return null;
}

/** Orbiting and dropping: the two gestures the live view exists for. */
function Hands() {
  useEffect(() => {
    const el = document.getElementById("planstage");
    if (!el) return;
    let down = false;
    let px = 0;
    let py = 0;

    const onDown = (e: PointerEvent) => {
      down = true;
      px = e.clientX;
      py = e.clientY;
      el.setPointerCapture(e.pointerId);
      stats.hold();
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - px;
      const dy = e.clientY - py;
      px = e.clientX;
      py = e.clientY;
      fromAxis(view.axis.az - dx * 0.28, clamp(view.axis.el + dy * 0.22, 0.9, 42), view.axis.r);
      view.mode = "live";
      view.name = "live";
    };
    const onUp = (e: PointerEvent) => {
      down = false;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = clamp(view.axis.r * Math.exp(e.deltaY * 0.0011), 250, 1800);
      fromAxis(view.axis.az, view.axis.el, r);
      view.mode = "live";
      view.name = "live";
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const p = view.axis;
      if (k === "ArrowLeft") fromAxis(p.az - 4, p.el, p.r);
      else if (k === "ArrowRight") fromAxis(p.az + 4, p.el, p.r);
      else if (k === "ArrowUp") fromAxis(p.az, clamp(p.el + 2, 0.9, 52), p.r);
      else if (k === "ArrowDown") fromAxis(p.az, clamp(p.el - 2, 0.9, 52), p.r);
      else if (k === "=" || k === "+") fromAxis(p.az, p.el, clamp(p.r / 1.08, 250, 1800));
      else if (k === "-" || k === "_") fromAxis(p.az, p.el, clamp(p.r * 1.08, 250, 1800));
      else return;
      e.preventDefault();
      view.mode = "live";
      view.name = "live";
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return null;
}

/**
 * The build, layer by layer. The order is the order the still reads in: the plate,
 * then the roads and the core, then the masses, then the light on their roofs.
 */
function Build({ setBuilt }: { setBuilt: (n: number) => void }) {
  useEffect(() => {
    if (INSTANT) return;
    const timers = [900, 1800, 2900].map((ms, i) => window.setTimeout(() => setBuilt(i + 2), ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [setBuilt]);
  return null;
}

/** The five keys of the medallion, in the order the wall lists the projects. */
const INDEX_KEYS = [0, 1, 2, 3, 4] as const;

/**
 * What this machine's WebGL actually is, asked before the route builds anything.
 * A software rasteriser draws the same picture at a frame every two minutes, so
 * naming it here is the difference between a slow page and an honest fallback.
 */
const SOFTWARE = /swiftshader|llvmpipe|basic render|software rasterizer|microsoft basic/i;

function probeGpu(): { ok: boolean; why: string } {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return { ok: false, why: "no WebGL context" };
    const d = gl.getExtension("WEBGL_debug_renderer_info");
    const name = d ? String(gl.getParameter(d.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    if (SOFTWARE.test(name)) return { ok: false, why: `software renderer: ${name}` };
    return { ok: true, why: name };
  } catch (err) {
    return { ok: false, why: `WebGL threw: ${String(err)}` };
  }
}

/**
 * The plan pose on a 2D canvas: the same set, the same lens, no rasteriser.
 * A radius around the park is the performance control — it is the first thing the
 * route knows, and everything outside it is never projected at all.
 */
function FlatStage({ why }: { why: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const handle = useRef<{ setRadius: (m: number) => void; stop: () => void } | null>(null);
  const [radius, setRadius] = useState(RADIUS);
  const [count, setCount] = useState<number | null>(null);
  const [ms, setMs] = useState<number | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    stats.ready = true;
    const h = mountFlat(ref.current, {
      radiusM: RADIUS,
      onDone: (s) => {
        host.__plan2d = s;
        setCount(s.boxes);
        setMs(s.done);
      }
    });
    handle.current = h;
    return () => h.stop();
  }, []);

  useEffect(() => {
    console.info(`[plan] canvas-2D projection (${why})`);
  }, [why]);

  return (
    <div style={{ position: "fixed", inset: 0 }}>
      <canvas ref={ref} style={{ display: "block", width: "100%", height: "100%" }} />
      <div
        style={{
          position: "absolute",
          left: 16,
          bottom: 16,
          display: "flex",
          alignItems: "center",
          gap: 12,
          font: '600 11px/1 "Chakra Petch", "Segoe UI", system-ui, sans-serif',
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: "#FFF4DC",
          textShadow: "0 1px 2px #05060F, 0 0 6px #05060F"
        }}
      >
        <label htmlFor="radius-slider">radius</label>
        <input
          id="radius-slider"
          type="range"
          min={200}
          max={2000}
          step={50}
          value={radius}
          onChange={(e) => {
            const m = Number(e.target.value);
            setRadius(m);
            handle.current?.setRadius(m);
          }}
          style={{ width: 200, accentColor: "#35E0E0" }}
        />
        <span style={{ color: "#35E0E0", fontVariantNumeric: "tabular-nums" }}>{radius} m</span>
        <span style={{ color: "#8A90B8", fontVariantNumeric: "tabular-nums" }}>
          {count === null ? "…" : `${count.toLocaleString()} boxes`}
          {ms === null ? "" : ` · ${Math.round(ms)} ms`}
        </span>
      </div>
    </div>
  );
}

declare global {
  interface Window {
    __plan2d?: unknown;
  }
}

export default function PlanStage() {
  const [built, setBuilt] = useState(INSTANT ? 4 : 1);
  /**
   * The 2D projection is mounted first and stays under the WebGL canvas. The probe
   * runs in the background and the 3D scene is only revealed once it has painted a
   * real frame — so a probe can never be the thing that leaves the stage black.
   */
  const [gpu] = useState(() => probeGpu());
  const [webglLive, setWebglLive] = useState(false);

  useEffect(() => {
    console.info(gpu.ok ? `[plan] WebGL available: ${gpu.why}` : `[plan] WebGL refused: ${gpu.why}`);
    if (!gpu.ok) return;
    // A real draw call is the proof the 3D path is painting; a software renderer
    // never gets one, which is exactly when the 2D picture must stay on top.
    const poll = window.setInterval(() => {
      if (stats.ready && stats.calls() > 0) {
        setWebglLive(true);
        window.clearInterval(poll);
      }
    }, 120);
    const stop = window.setTimeout(() => window.clearInterval(poll), 15000);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(stop);
    };
  }, [gpu]);
  /** The medallion's index: one key per project, and the wall lights what a key names. */
  const [picked, setPicked] = useState(-1);
  const [hovered, setHovered] = useState(-1);
  const gapLoad = useGapNetwork();

  useEffect(() => {
    layers.built = built;
  }, [built]);

  useEffect(() => {
    // The driver contract the interaction gate reads: an index or null, never a
    // colour sampled off a pixel.
    latched.hover = hovered >= 0 ? hovered : null;
    latched.pick = picked >= 0 ? picked : null;
    stats.hover = latched.hover;
    stats.pick = latched.pick;
    stats.panel = latched.pick;
  }, [picked, hovered]);

  useEffect(() => {
    host.__plan = stats;
    const t = window.setInterval(() => {
      if (layers.built > built) setBuilt(layers.built);
    }, 80);
    return () => {
      window.clearInterval(t);
      if (host.__plan === stats) delete host.__plan;
    };
  }, [built]);

  return (
    <>
      <FlatStage why={gpu.ok ? "painted first, before the WebGL probe" : gpu.why} />
      {RAW ? null : DEBUG ? <Debug /> : null}
      {GAPS && gapLoad ? <GapReadout load={gapLoad} /> : null}
      {/* A software renderer never gets mounted: its work would block the picture
          that already painted. The probe decides, and the 2D frame stands either way. */}
      {gpu.ok ? (
      <div
        style={{
          position: "fixed",
          inset: 0,
          opacity: webglLive ? 1 : 0,
          pointerEvents: webglLive ? "auto" : "none"
        }}
      >
      <Canvas
      dpr={1}
      camera={{ fov: FOV, near: 0.5, far: 20000 }}
      gl={{ antialias: !RAW, alpha: false, stencil: false, depth: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.info.autoReset = false;
      }}
    >
      {RAW ? null : (
        <PlanWall
          name="Carter Lim"
          line="Full-stack, mechatronics, founder."
          litIndex={hovered >= 0 ? hovered : picked}
        />
      )}
      <PlanRig />
      <Ground y={-2} />
      {built >= 1 && !ROADS_OFF && (!GAPS || gapLoad !== null) ? <PlanSurface /> : null}
      {built >= 2 && !ROADS_ONLY && !RAW ? (
        <PlanIndex
          lit={INDEX_KEYS.map((i) => (i === picked ? 1 : 0))}
          onPick={setPicked}
          onHover={(i: number | null) => setHovered(i ?? -1)}
        />
      ) : null}
      {built >= 2 && !GENERATED && !ROADS_ONLY && !LITE && !RAW ? <PlanShadows /> : null}
      {built >= 2 && !ROADS_ONLY ? (GENERATED ? <City /> : <PlanBlocks />) : null}
      {built >= 3 && !ROADS_ONLY && !LITE && !RAW ? <PlanRoofs /> : null}
      {built >= 3 && !ROADS_ONLY && !LITE && !RAW ? <PlanEmissive /> : null}
      {built >= 3 && !ROADS_ONLY && !LITE && !RAW ? <PlanTowerLit /> : null}
      <Eye />
      <Meter />
      <Hands />
      <Build setBuilt={setBuilt} />
      {LITE || RAW ? null : <Post dpr={1} />}
      </Canvas>
      </div>
      ) : null}
    </>
  );
}

/**
 * The gap network is a fetched payload, so the surface waits for it: nothing
 * that reads `streets()` is built until the roads it will draw are known.
 */
function useGapNetwork(): GapLoad | null {
  const [load, setLoad] = useState<GapLoad | null>(null);
  useEffect(() => {
    if (!GAPS) return;
    let live = true;
    loadGapRoads().then((r) => {
      if (!live) return;
      if (r.ok) selectGapStreets(true);
      setLoad(r);
    });
    return () => {
      live = false;
    };
  }, []);
  return load;
}

/**
 * What the gap network did, said on the frame and only under the flag: a payload
 * that is not there is a fallback, not an error, so the page names the roads it
 * is drawing instead of failing into an empty plate.
 */
function GapReadout({ load }: { load: GapLoad }) {
  const w = (v: number) => `${v.toFixed(1)} m`;
  const line = !load.ok
    ? `streets: gaps unavailable — ${load.why}. Drawing the traced roads.`
    : load.widthSource === "gap"
      ? `streets: gaps — ${load.streets} polylines, ${load.segments} segments, widths are the measured gaps`
      : `streets: gaps — ${load.streets} polylines, ${load.segments} segments · width ${w(load.median)} median ` +
        `(${w(load.p10)}–${w(load.p90)}) · ${load.classed} by class, ${load.defaulted} by default ${w(load.defaultM)}`;
  return (
    <div
      style={{
        position: "fixed",
        left: 12,
        bottom: 10,
        zIndex: 4,
        font: "12px/1.4 ui-monospace, monospace",
        color: "#35e0e0",
        opacity: 0.82,
        textShadow: "0 1px 2px #000",
        pointerEvents: "none"
      }}
    >
      {line}
    </div>
  );
}

/** The one readout on this route, behind ?debug=1 and off the frame otherwise. */
function Debug() {
  const [line, setLine] = useState("");
  useEffect(() => {
    const t = window.setInterval(() => {
      const s = stats.telemetry();
      setLine(`${s.name}  r ${s.axis[2].toFixed(0)}  el ${s.axis[1].toFixed(1)}°  ${s.calls} calls  ${s.fps.toFixed(0)} fps`);
    }, 400);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div
      style={{
        position: "fixed",
        right: 12,
        bottom: 10,
        zIndex: 4,
        font: "12px/1.4 ui-monospace, monospace",
        color: "#35e0e0",
        textShadow: "0 1px 2px #000"
      }}
    >
      {line}
    </div>
  );
}
