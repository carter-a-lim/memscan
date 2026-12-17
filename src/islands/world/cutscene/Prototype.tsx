/**
 * The cutscene in the real world: one route, six beats, the district around it.
 *
 * The city is `src/islands/world/` entire — the ink pass, the fog, the massing,
 * the five hero towers — and nothing here changes what any of it is. What is
 * replaced is the camera and the scroll timeline: `motion.ts` owns the film,
 * `Drive` drives it, and this file assembles the scene the film is shot in.
 *
 * Two coordinate spaces, and one map between them: the city is authored in site
 * units, the cutscene's own set in metres, and `frame.ts` scales the set once
 * (`SET_SCALE`) and stands it at the deck's altitude. There is no second lift
 * anywhere — in particular `world.alt` is pinned to 0 for the whole film,
 * because seven of the city's components ride it downward as a translation and
 * a camera that is *in* the city cannot also be carrying it.
 */

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Color, Fog } from "three";
import { City } from "../City";
import { FarCity } from "../FarCity";
import { Ground } from "../Ground";
import { HeroModels } from "../HeroModels";
import { Overpass } from "../Overpass";
import { Plaza } from "../Plaza";
import { Rain } from "../Rain";
import { Signs } from "../Signs";
import { SkyDome } from "../SkyDome";
import { Street } from "../Street";
import { StreetLife } from "../StreetLife";
import { Traffic } from "../Traffic";
import { Post } from "../Post";
import { SKY } from "../manifest";
import { FOG_COLOR, toRaw } from "../toon";
import { world } from "../state";
import { Drive } from "./Drive";
import { Host } from "./Host";
import { Crash } from "./Crash";
import { Fall } from "./Fall";
import { NameSign } from "./NameSign";
import { Roof } from "./Roof";
import { RoofDetail } from "./RoofDetail";
import { Bare } from "./Bare";
import { Outlines } from "./Outlines";
import { SideStreet } from "./SideStreet";
import { ORIGIN_Z, SET_SCALE, STREET } from "./frame";
import { live } from "./live";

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

function Deferred({ children }: { children: ReactNode }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setGo(true), 350);
    return () => window.clearTimeout(t);
  }, []);
  return go ? <Suspense fallback={null}>{children}</Suspense> : null;
}

/**
 * Aerial perspective on the camera's own altitude — `live.alt`, not `world.alt`,
 * which is pinned at ground level so the city stays where it stands. The haze is
 * thick at the street and thins with height, as the descent drives it.
 */
function FogAerial() {
  const scene = useThree((state) => state.scene);
  const near = useMemo(() => new Color(SKY.fog), []);
  const glow = useMemo(() => new Color(SKY.glow), []);
  const lit = useMemo(() => new Color(), []);
  useFrame(() => {
    const fog = scene.fog as Fog | null;
    if (!fog) return;
    const alt = Math.max(2, live.alt || 2);
    const t = Math.min(1, Math.max(0, Math.log(alt / 380) / Math.log(2000 / 380)));
    lit.copy(near).lerp(glow, t * 0.9);
    fog.color.copy(lit);
    FOG_COLOR.value.copy(toRaw("#" + lit.getHexString()));
    const low = 1 - Math.min(1, Math.max(0, Math.log(alt / 30) / Math.log(300 / 30)));
    fog.near = 260 + 240 * t;
    fog.far = 1150 + 7900 * t + 900 * low;
    world.rain = 1 - Math.min(1, Math.max(0, (alt - 55) / (620 - 55)));
  });
  return null;
}

/** The set: authored in cutscene metres, scaled once, standing at the deck. */
function Set({ bare, outlined = false }: { bare: boolean; outlined?: boolean }) {
  // `?bare=1` swaps the authored set for boxes: the film's staging with nothing
  // dressed on it, for judging the camera while the motion is still moving. The
  // camera, the body and the clock are identical in both — this is a scene swap,
  // not a second opinion about motion.
  return (
    <group position={[0, STREET * SET_SCALE, ORIGIN_Z]} scale={SET_SCALE} name="cutscene-set">
      {bare ? (
        <>
          <Bare />
          {outlined ? <Outlines /> : null}
        </>
      ) : (
        <>
          <Roof />
          <RoofDetail />
          <NameSign />
          <Fall />
          <Crash />
          <SideStreet />
        </>
      )}
      <Host />
    </group>
  );
}

function World({ bare, outline }: { bare: boolean; outline?: boolean }) {
  // The rain field is sized in screen heights, so it takes the frame's own aspect.
  // 1440×900 is 1.6 and this was a constant, which meant the capture size was right
  // by luck and every other width drew a field for a frame it was not in.
  const aspect = useThree((state) => state.size.width / state.size.height);
  // `?bare=1` is the staging and nothing else: the judge of a camera cannot be a
  // picture with a city in it, and Carter was right that the old bare tier still
  // had one. No far city, no rain, no signs, no heroes, no street life, no sky.
  if (bare) {
    return (
      <>
        <Set bare outlined={outline} />
        <Drive />
      </>
    );
  }
  return (
    <>
      <FogAerial />
      <City />
      <Overpass />
      <Traffic />
      <Signs />
      <Rain aspect={aspect} />
      {<Deferred>{<HeroModels />}</Deferred>}
      <Ground />
      <FarCity />
      <Street />
      <StreetLife />
      <Plaza />
      <SkyDome />
      <Set bare={false} />
      <Drive />
    </>
  );
}

/**
 * The bare tier draws itself. `Drive` counts draw calls at render priority 2, which
 * is what switches r3f's own render off for the whole canvas — the ink pass fills
 * that gap in the dressed scene, and without it the frame is the clear colour and
 * nothing else. One plain render per frame is all the bare scene needs.
 */
function Plain() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  useFrame(() => {
    gl.render(scene, camera);
  }, 1);
  return null;
}

/** The one readout in the cutscene, bound to the one state the film has. */
function Hud() {
  const alt = useRef<HTMLSpanElement | null>(null);
  const band = useRef<HTMLSpanElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const land = useRef<HTMLButtonElement | null>(null);
  const shown = useRef("");
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const label = `${Math.round(live.alt)} m`;
      if (alt.current && alt.current.textContent !== label) alt.current.textContent = label;
      if (band.current && band.current.textContent !== live.band) band.current.textContent = live.band;
      if (wrap.current && shown.current !== live.band) {
        shown.current = live.band;
        wrap.current.dataset.mode = live.band;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="cut-hud" ref={wrap} data-mode="lead">
      <p className="cut-readout">
        <span ref={alt}>170 m</span>
        <span className="cut-sep" aria-hidden="true"> · </span>
        <span ref={band}>lead</span>
      </p>
      <button
        id="cut-land"
        ref={land}
        className="cut-land"
        type="button"
        onClick={() => window.__cutscene?.land()}
      >
        Land
      </button>
    </div>
  );
}

export default function Prototype() {
  const [dpr] = useMemo(() => [Math.min(2, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1)], []);
  const bare = useMemo(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("bare"),
    []
  );
  // `?outline=1` draws every solid's edges on the bare scene, one pixel, near-black:
  // a reading aid for the greybox review, never part of the film. It is a separate
  // capture path, and every measurement gate still reads the un-outlined film.
  const outline = useMemo(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("outline"),
    []
  );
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
          scene.fog = new Fog(SKY.fog, 260, 3000);
          if (bare) {
            // A flat sky and no haze: the bare frame has to be read as geometry,
            // and a fog ramp is a value ramp nobody asked the camera to produce.
            gl.setClearColor(0xcfd4dc, 1);
            scene.fog = null;
          }
          // The city's components translate themselves by `world.alt`; the film
          // moves the camera through the city, so that offset is zero here.
          world.alt = 0;
        }}
      >
        <World bare={bare} outline={outline} />
        {bare ? <Plain /> : <Post dpr={dpr} />}
      </Canvas>
      {bare ? null : <Hud />}
    </Guard>
  );
}
