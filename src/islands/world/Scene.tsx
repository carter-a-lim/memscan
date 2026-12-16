import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Color, Fog, Group } from "three";
import { env } from "./env";
import { Layers } from "./Layers";
import { City } from "./City";
import { HeroModels } from "./HeroModels";
import { FarCity } from "./FarCity";
import { Overpass } from "./Overpass";
import { Traffic } from "./Traffic";
import { Signs } from "./Signs";
import { Ground } from "./Ground";
import { Bay } from "./Bay";
import { Street } from "./Street";
import { StreetLife } from "./StreetLife";
import { SkyDome } from "./SkyDome";
import { Post } from "./Post";
import { Plaza } from "./Plaza";
import { SKY } from "./manifest";
import { FOG_COLOR, toRaw } from "./toon";
import { hullWidth } from "./Heroes";
import { Rain } from "./Rain";

import { LOOK } from "./look";
import { world } from "./state";

/**
 * The scene, mounted wherever the renderer is.
 *
 * This is the same tree the main-thread canvas has always drawn, lifted out of
 * `Stage` so the offscreen renderer can mount it too: the sky and the layer
 * stack, the massing, the five landmarks, the props, the post pass. Nothing
 * here reaches for the document — the two places that line an HTML element up
 * with a painted board publish a pose instead, and the side that owns the
 * element applies it.
 */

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
    const idle =
      typeof window !== "undefined"
        ? (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
            .requestIdleCallback
        : undefined;
    if (idle) {
      const id = idle(() => setGo(true), { timeout: 1200 });
      return () => (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const t = setTimeout(() => setGo(true), 900);
    return () => clearTimeout(t);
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
    world.clock = get().clock;
    // Aerial perspective is a property of the scene, not of a renderer: it has
    // to exist before the first material compiles, or every program is built
    // twice — once without fog and once with it.
    const scene = get().scene;
    if (!scene.fog) scene.fog = new Fog(SKY.fog, 240, 980);
    if (typeof window !== "undefined") {
      (window as unknown as { __world: unknown }).__world = world;
      (window as unknown as { __clock: unknown }).__clock = get().clock;
    }
    // The hull's screen width: one card is 1.5 of the frame's half-height, so
    // it needs the frame's height and nothing else — which the bridge carries
    // when there is no window to ask.
    const height = typeof window !== "undefined" ? window.innerHeight : env.height;
    hullWidth.value = 1.5 * (2 / height);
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

function World({ rig }: { rig: ReactNode }) {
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
        {/* The five Blender landmarks, on their slots. Their own crowns, their
            own banded walls; the procedural city keeps their plazas clear.
            Suspended on their own: 700 KB of models may not hold the city's
            first paint hostage, so the skyline arrives without them. */}
        {stage >= 2 ? (
          <>
            <Deferred>{<HeroModels />}</Deferred>
            <Overpass />
            <Traffic />
            <Signs />
            <Rain aspect={aspect} />
          </>
        ) : null}
      </group>
      <FogDrive />
      {stage >= 1 ? (
        <>
          <Ground />
          <Bay />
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
      {rig}
    </>
  );
}

/**
 * The whole drawn scene: the world, and the post pass that scores it.
 *
 * The rig is passed in rather than chosen here, and that is what keeps the
 * worker's bundle free of the page: the main-thread renderer brings `Descent`,
 * the camera *and* the panel binding in one loop, exactly as it has always run,
 * while the offscreen renderer brings `Drive`, the same descent with the panel
 * binding left behind. Both are measured against each other at every station,
 * which is what keeps the two in step.
 */
export function Scene({ rig }: { rig: ReactNode }) {
  const dpr = useThree((state) => state.viewport.dpr);
  return (
    <>
      <World rig={rig} />
      {LOOK.edge === "post" ? <Post dpr={dpr} /> : null}
    </>
  );
}
