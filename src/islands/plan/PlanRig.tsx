/**
 * The night rig for a lens that is above the city looking down.
 *
 * From the street the city is a wall of light against a sky; from straight above
 * there is no sky at all. Nothing is held by silhouette, everything is held by
 * value, and there is no sun: `massMaterial` is unlit, so a light in this rig
 * reaches nothing and the night is made of three things only - the rung each mass
 * face reads, the haze between the masses, and the void the district stops
 * against.
 *
 * **The ladder from above.** On the street the roof is the dark plane and the
 * walls are lit by everything below them. From above the same relation holds but
 * the areas swap: a roof is the largest surface in the frame and the walls are
 * slivers at the ends of blocks. The reference still shows exactly that split -
 * dark roofs, walls that read a teal mid, streets and rims above them - so this
 * rig sets the wall rung and the flank rung from the ladder's top steps pulled
 * toward the city's own cyan, and leaves the roof on the shade rung with its
 * bounce. A wall at `#345067` is a face that carries an edge across the frame;
 * the same wall at the plum base rung is a hole.
 *
 * **The edge.** The district is not a skyline against something: it is an island
 * on a plate. The haze therefore sits below every mass rung, so fog can only sink
 * a mass toward the void and never lift the void into a field - a block at the
 * boundary reads as a block against darkness, and the city stops there.
 *
 * **The band.** Fog is measured from the lens, so it has to be scaled to the
 * lens: a band authored for one altitude saturated the whole frame at another.
 * The band is a multiple of the radius, which is the one number poses, gestures
 * and the push all agree on.
 */

import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Color, Fog, Vector3 } from "three";
import { NEON, RAMP, mixHex } from "../world/manifest";
import { FOG_COLOR, LIGHT_WORLD, isMassMaterial, toRaw } from "../world/toon";
import { AIM, POSES } from "./push";

/**
 * The lens's own altitude at the plan pose, in site units: the fog band below is
 * opened against it, and `useFrame` re-reads the band off the live radius on the
 * first frame, so this only has to be right for the frame before that.
 */
export const PLAN_ALT = POSES.plan.pos[1];

/**
 * The haze every distance sinks into: the smog rung itself, `#1A1233`, a plum at
 * luma 22. It sits between the masses - a gap between two blocks is fogged toward
 * it rather than to the bare plate - and under every wall rung, so the far rows
 * sink and the boundary is a value step rather than a fade.
 */
const HAZE = RAMP.S1.base;

/**
 * The fog band, in multiples of the lens's own distance to the plaza, which is
 * the radius the live rig orbits on. A fixed 620-2450 band was authored for one
 * altitude: at radius 1800 the whole frame saturated and the district read as a
 * dark island in a plum field. Scaling the band to the radius keeps the frame's
 * near-to-far profile at every radius, so pulling back reveals more district.
 *
 * At pose (a) the lens stands 392.65 up, so the band opens at 118 ... 864, and
 * from the first frame the radius reads 400 and it settles at 120 ... 880: the
 * plaza's own deck takes 4 %, the far corner of the plate 55 %, and a roof of 60
 * units at 300 from the lens 13 % - so the near rows stay hard and the far ones
 * sink.
 */
const NEAR_K = 0.3;
const FAR_K = 2.2;

/**
 * The rung the raked walls take, per family: the ladder's own light step pulled
 * toward `NEON.cyan`, so the face stays on the ladder's hue path and lands in the
 * reference's teal mid rather than in a new colour. L3 0.55 is luma 119 and L4
 * 0.50 is 114, both inside the mid band.
 *
 * Only the rung that the raked flank and the roof-edge line read is rewritten.
 * The base rung is left alone, because a roof's own bounce mixes toward it: a
 * bright base rung powers every roof in the frame up into the mid band and the
 * plan loses the darkness that holds its gaps. The result is the still's own
 * split - black roofs, one wall family teal, the other in its own shadow - and
 * the roof edge of every mass carries the flank rung, which is the line work.
 */
const FLANK = {
  L3: mixHex(RAMP.L3.light, NEON.cyan, 0.72),
  L4: mixHex(RAMP.L4.light, NEON.cyan, 0.75)
} as const;

/**
 * The Ben-Day dots on a mass face read a step under the flank: at the flank's own
 * value a roof becomes a teal field with black gaps between the dots and the
 * large surface stops being dark. A dot is a texture on a dark plane, so it is
 * held at the mid band while the plane it sits on stays black.
 */
const SCREEN = {
  L3: mixHex(RAMP.L3.light, NEON.cyan, 0.26),
  L4: mixHex(RAMP.L4.light, NEON.cyan, 0.22)
} as const;

/**
 * The Ben-Day coverage, as the shader's own tone knobs: the dot's radius is
 * `0.68 * sqrt(1 - tone)` of a cell, so a tone of 0.74 is a dot of 0.35 radius and
 * 38 % of a face. On a roof that is dark either way, the dots are what put a
 * third of the largest surface in the frame into the mid band while the plane
 * under them stays black - which is the reference's own structure, and the only
 * way a night roof carries an edge at 2.4 px/unit.
 */
const TONE_SHADOW = 0.74;
const TONE_BASE = 0.82;

const PLUM_BASE = toRaw(RAMP.L3.base);

export function PlanRig() {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const haze = useMemo(() => new Color(HAZE), []);
  const aim = useMemo(() => new Vector3(AIM[0], AIM[1], AIM[2]), []);
  const flank = useMemo(() => ({ L3: toRaw(FLANK.L3), L4: toRaw(FLANK.L4) }), []);
  const screen = useMemo(() => ({ L3: toRaw(SCREEN.L3), L4: toRaw(SCREEN.L4) }), []);

  useEffect(() => {
    const previous = scene.fog;
    scene.fog = new Fog(haze, PLAN_ALT * NEAR_K, PLAN_ALT * FAR_K);
    gl.setClearColor(haze, 1);
    // The masses carry their own copy of the haze, shared by every chunk: it has
    // to be this rig's haze or the district fogs to one tone and the plate it
    // stands on to another, which draws the district's outline as a line.
    const previousHaze = FOG_COLOR.value.clone();
    FOG_COLOR.value.copy(toRaw(HAZE));
    return () => {
      scene.fog = previous;
      FOG_COLOR.value.copy(previousHaze);
    };
  }, [scene, gl, haze]);

  // A grazing light: the roof plane keeps the shade rung, so a roof is mass and
  // only its parapet is the lit edge; the flank the city's glow rakes catches the
  // light rung and the opposite flank falls to shade. 0.22 of vertical is 12.7
  // degrees above the plane, which is a sun long set.
  const previousLight = useMemo(() => LIGHT_WORLD.clone(), []);
  const previousRungs = useMemo(
    () => new Map<unknown, { base: Vector3; light: Vector3; screen: Vector3; toneShadow: number; toneBase: number }>(),
    []
  );

  useEffect(() => {
    LIGHT_WORLD.set(0.62, 0.22, -0.76).normalize();
    return () => {
      LIGHT_WORLD.copy(previousLight);
      applyMass(scene, LIGHT_WORLD, previousRungs, null, null);
    };
  }, [scene, previousLight, previousRungs]);

  useFrame(() => {
    // One band for every radius: the live rig orbits the plaza, so the distance
    // from the lens to the aim is exactly the radius the visitor is at.
    const r = camera.position.distanceTo(aim);
    const fog = scene.fog as Fog | null;
    if (fog) {
      fog.near = r * NEAR_K;
      fog.far = r * FAR_K;
    }
    // `massMaterial` clones the light into its own uniform and takes its rungs at
    // construction, so both are written into the chunks from here. Every frame,
    // because `PlanBlocks` mounts over several frames and this is cheaper than
    // tracking which materials exist.
    applyMass(scene, LIGHT_WORLD, previousRungs, flank, screen);
  });

  return null;
}

type Rungs = { L3: Vector3; L4: Vector3 };
type Saved = { base: Vector3; light: Vector3; screen: Vector3; toneShadow: number; toneBase: number };

/**
 * Write the rig into every mass material: the light direction, and the rung the
 * raked flank reads. `saved` keeps the first value each uniform had, so leaving
 * the route leaves the ladder as it was found rather than as this lens left it.
 */
function applyMass(
  scene: { traverse: (fn: (o: unknown) => void) => void },
  light: Vector3,
  saved: Map<unknown, Saved>,
  flank: Rungs | null,
  screen: Rungs | null
) {
  scene.traverse((node) => {
    const material = (node as { material?: unknown }).material;
    if (!material) return;
    const list = Array.isArray(material) ? material : [material];
    for (const mat of list) {
      if (!isMassMaterial(mat as never)) continue;
      const u = (mat as { uniforms?: Record<string, { value: Vector3 | number }> }).uniforms as
        | (Record<string, { value: Vector3 | number }> & {
            uBase?: { value: Vector3 };
            uLight?: { value: Vector3 };
            uScreen?: { value: Vector3 };
            uToneShadow?: { value: number };
            uToneBase?: { value: number };
          })
        | undefined;
      if (!u?.uLightWorld) continue;
      const lw = u.uLightWorld.value;
      if (typeof lw === "number") continue;
      lw.copy(light);
      if (!u.uBase || !u.uLight || !u.uScreen || typeof u.uToneShadow?.value !== "number" || typeof u.uToneBase?.value !== "number") continue;
      if (!saved.has(mat)) {
        saved.set(mat, {
          base: u.uBase.value.clone(),
          light: u.uLight.value.clone(),
          screen: u.uScreen.value.clone(),
          toneShadow: u.uToneShadow.value,
          toneBase: u.uToneBase.value
        });
      }
      const was = saved.get(mat)!;
      // The family is decided by the rung the material was built with, which is
      // the only thing that tells plum from indigo once the rungs are rewritten.
      const plum = Math.abs(was.base.x - PLUM_BASE.x) < 1e-6 && Math.abs(was.base.z - PLUM_BASE.z) < 1e-6;
      const family = plum ? "L3" : "L4";
      u.uLight!.value.copy(flank ? flank[family] : was.light);
      u.uScreen!.value.copy(screen ? screen[family] : was.screen);
      if (u.uToneShadow && u.uToneBase) {
        u.uToneShadow.value = screen ? TONE_SHADOW : was.toneShadow;
        u.uToneBase.value = screen ? TONE_BASE : was.toneBase;
      }
    }
  });
}
