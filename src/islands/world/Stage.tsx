import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Color, Fog, Group } from "three";
import { stackFallback } from "../../lib/mode";
import { isMobile } from "./descent";
import { ORBIT_ALT } from "./descent";
import { Layers } from "./Layers";
import { City } from "./City";
import { HeroModels } from "./HeroModels";
import { FarCity } from "./FarCity";
import { Overpass } from "./Overpass";
import { Traffic } from "./Traffic";
import { Signs } from "./Signs";
import { Dressing } from "./Dressing";
import { Ground } from "./Ground";
import { Street } from "./Street";
import { StreetLife } from "./StreetLife";
import { SkyDome } from "./SkyDome";
import { Post } from "./Post";
import { Plaza } from "./Plaza";
import { SKY } from "./manifest";
import { FOG_COLOR, toRaw } from "./toon";
import { hullWidth } from "./Heroes";
import { Rain } from "./Rain";
import { Descent } from "../city/Descent";
import { LOOK } from "./look";
import { world } from "./state";

class StageGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    stackFallback(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Children that mount only once the page is idle.
 *
 * The five glb towers are 700 KB to parse and five models to merge, and that is
 * main-thread work in the same task as the city's first frame. The skyline is
 * not worth a long task: it arrives a moment later, on a frame that had nothing
 * else to do.
 */
function Deferred({ children }: { children: ReactNode }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback;
    if (idle) {
      const id = idle(() => setGo(true), { timeout: 1200 });
      return () => (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(() => setGo(true), 900);
    return () => window.clearTimeout(t);
  }, []);
  return go ? <Suspense fallback={null}>{children}</Suspense> : null;
}

/** The world is a multiplane: an orthographic lens, cards measured in screens. */
function OrthoLens() {
  const aspect = useThree((state) => state.size.width / state.size.height);
  const get = useThree((state) => state.get);

  useLayoutEffect(() => {
    // The renderer own camera, configured by the canvas camera prop, so the
    // descent drives the lens the frame is actually drawn with.
    world.camera = get().camera;
    (window as unknown as { __world: unknown }).__world = world;
    hullWidth.value = 1.5 * (2 / window.innerHeight);
  }, [aspect, get]);

  return null;
}

/**
 * Aerial perspective is a layer, not a constant: the haze is thick at the
 * altitude the city is read from (380 m and below) and thinner up at orbit,
 * where a fixed thick fog would swallow the whole massing. The mass shader
 * reads scene.fog every frame, so this drives city and ground together.
 */
function FogDrive() {
  const scene = useThree((state) => state.scene);
  const near = useMemo(() => new Color(SKY.fog), []);
  const glow = useMemo(() => new Color(SKY.glow), []);
  const lit = useMemo(() => new Color(), []);
  useFrame(() => {
    const fog = scene.fog as Fog | null;
    if (!fog) return;
    const alt = Math.max(2, world.alt || 2);
    const t = Math.min(1, Math.max(0, Math.log(alt / 380) / Math.log(2000 / 380)));
    // Up at orbit the haze is not thinner, it is *lit*: the city's light pools
    // in it and that pool is the horizon glow. Down at 380 m the same haze reads
    // as smog and stays dark, so the masses keep their value.
    lit.copy(near).lerp(glow, t * 0.9);
    fog.color.copy(lit);
    FOG_COLOR.value.copy(toRaw("#" + lit.getHexString()));
    // The haze is city glow, not daylight: it stays close at the altitude the
    // city is read from, and lifts off further down so a canyon recedes into
    // silhouettes instead of ending in a flat wall of colour.
    const low = 1 - Math.min(1, Math.max(0, Math.log(alt / 30) / Math.log(300 / 30)));
    // At orbit the frame holds eight kilometres of ground and a horizon, so the
    // haze has to reach as far as the eye does: the far city dissolves into the
    // dome instead of ending in a plate. At 380 m the range is the canyon's.
    // The far field is a sprawl of 26 000 volumes out to eleven kilometres: if
    // the haze does not thicken with distance the near ones stay crisp and read
    // as confetti on a plain. At orbit the range is the sprawl's, so an
    // individual block at three kilometres is gone and only the street lattice
    // survives it.
    fog.near = 420 + 240 * t;
    fog.far = (1150 + 7900 * t) + 900 * low;
  });
  return null;
}

/**
 * The tree arrives in three commits, not one.
 *
 * The first frame of a scene is where every material compiles and every buffer
 * uploads, and doing it as one commit is a single long task — which is exactly
 * what total blocking time counts. The sky and the layer stack go first, the
 * city and its ground a frame later, the noise and the props after that: three
 * tasks of a hundred-odd milliseconds instead of one of six hundred, and the
 * frame looks the same forty milliseconds later.
 */
function useStages(count: number) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (stage >= count) return;
    const raf = requestAnimationFrame(() => setStage((s) => s + 1));
    return () => cancelAnimationFrame(raf);
  }, [stage, count]);
  return stage;
}

function World() {
  const aspect = useThree((state) => state.size.width / state.size.height);
  const layerHost = useRef<Group | null>(null);
  const stage = useStages(3);

  return (
    <>
      <OrthoLens />
      {LOOK.toon === "toon" ? <directionalLight position={[0.3, 0.55, 0.78]} intensity={Math.PI} /> : null}
      <group
        ref={(node) => {
          world.rig = node;
        }}
      >
        <Layers aspect={aspect} host={layerHost} />
        {stage >= 1 ? <City /> : null}
        {stage >= 2 ? (
          <>
            <Overpass />
            <Traffic />
            <Signs />
            <Dressing />
            <Rain aspect={aspect} />
          </>
        ) : null}
      </group>
      {/* The five Blender landmarks, on their slots. Their own crowns, their
          own banded walls; the procedural city keeps their plazas clear.
          Suspended on their own: 700 KB of models may not hold the city's
          first paint hostage, so the skyline arrives without them.

          They stand beside `Ground` and `FarCity`, not inside the rig: the rig
          carries the descent's altitude as a translation in metres (`Descent`
          sets `rig.position.y = y`), while the site's own geometry is authored
          in `ALT_SCALE` units. The towers are baked in site coordinates, so the
          rig's offset is a second, three-times-too-large lift — at orbit it puts
          them four frame heights above the camera. */}
      {stage >= 2 ? <Deferred>{<HeroModels />}</Deferred> : null}
      <FogDrive />
      {stage >= 1 ? (
        <>
          <Ground />
          <FarCity />
        </>
      ) : null}
      <Street />
      <StreetLife />
      {/* The finale's place: the circle the descent lands on, with the
          megatower standing in it. `Landing` — the old 2 m shopfront — stays in
          the tree beside this file; the plaza is what the last station is now. */}
      <Plaza />
      <SkyDome />
      <Descent />
    </>
  );
}

export default function WorldStage() {
  const [dpr] = useMemo(() => [isMobile() ? 1.25 : Math.min(2, window.devicePixelRatio || 1)], []);

  return (
    <StageGuard>
      <Canvas
        dpr={dpr}
        camera={{ fov: 50, near: 0.1, far: 16000 }}
        style={{ pointerEvents: "none", touchAction: "auto" }}
        gl={{ antialias: true, alpha: true, stencil: false, depth: true, powerPreference: "high-performance" }}
        onCreated={({ gl, scene, camera }) => {
          gl.setClearColor(0x000000, 0);
          // One frame's draw calls are counted by hand: the post pass renders
          // last, so the renderer's own counter only ever shows its final quad.
          gl.info.autoReset = false;
          // Aerial perspective in the sky's own mid field: the far city has to
          // dissolve into the night the way it dissolves into haze by day, and
          // that band is what closes the gap between the city's far edge and
          // the top of a downward-pitched frame, where nothing in view is sky.
          scene.fog = new Fog(SKY.fog, 240, 980);
          if (gl.extensions.has("KHR_parallel_shader_compile")) {
            void gl.compileAsync(scene, camera).catch(() => undefined);
          }
          gl.domElement.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            stackFallback(new Error("WebGL context lost"));
          });
        }}
      >
        <World />
        {LOOK.edge === "post" ? <Post dpr={dpr} /> : null}
      </Canvas>
    </StageGuard>
  );
}
