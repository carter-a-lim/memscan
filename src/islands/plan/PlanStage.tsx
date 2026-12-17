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
import { PlanEmissive } from "./PlanEmissive";
import { PlanTowerLit } from "./PlanTowerLit";
import { PlanRig } from "./PlanRig";
import { PlanRoofs } from "./PlanRoofs";
import { PlanShadows } from "./PlanShadows";
import { PlanSurface } from "./PlanSurface";
import { PlanWall } from "./PlanWall";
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

const host = window as unknown as { __plan?: PlanStats; __city?: unknown };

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

export default function PlanStage() {
  const [built, setBuilt] = useState(INSTANT ? 4 : 1);
  /** The medallion's index: one key per project, and the wall lights what a key names. */
  const [picked, setPicked] = useState(-1);
  const [hovered, setHovered] = useState(-1);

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
      {DEBUG ? <Debug /> : null}
      <Canvas
      dpr={1}
      camera={{ fov: FOV, near: 0.5, far: 20000 }}
      gl={{ antialias: true, alpha: false, stencil: false, depth: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.info.autoReset = false;
      }}
    >
      <PlanWall
        name="Carter Lim"
        line="Full-stack, mechatronics, founder."
        litIndex={hovered >= 0 ? hovered : picked}
      />
      <PlanRig />
      <Ground y={-2} />
      {built >= 1 && !ROADS_OFF ? <PlanSurface /> : null}
      {built >= 2 && !ROADS_ONLY ? (
        <PlanIndex
          lit={INDEX_KEYS.map((i) => (i === picked ? 1 : 0))}
          onPick={setPicked}
          onHover={(i: number | null) => setHovered(i ?? -1)}
        />
      ) : null}
      {built >= 2 && !GENERATED && !ROADS_ONLY ? <PlanShadows /> : null}
      {built >= 2 && !ROADS_ONLY ? (GENERATED ? <City /> : <PlanBlocks />) : null}
      {built >= 3 && !ROADS_ONLY ? <PlanRoofs /> : null}
      {built >= 3 && !ROADS_ONLY ? <PlanEmissive /> : null}
      {built >= 3 && !ROADS_ONLY ? <PlanTowerLit /> : null}
      <Eye />
      <Meter />
      <Hands />
      <Build setBuilt={setBuilt} />
      <Post dpr={1} />
      </Canvas>
    </>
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
