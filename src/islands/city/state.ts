import { FOG_FAR, ORBIT_ALT } from "./config";
import type { Object3D } from "three";

export interface FxTarget {
  set(key: string, value: unknown): void;
}

/**
 * One mutable frame state shared by the camera rig and every scene part that
 * follows it. Written once per frame in Descent, read by the ground and rain.
 * `fx` is filled in when the post-processing chunk arrives, so nothing before
 * that point can touch a composer that does not exist yet.
 */
export const sceneState = {
  k: 0,
  station: 0,
  alt: ORBIT_ALT,
  fog: FOG_FAR,
  lift: 1,
  glitch: 0,
  billboard: null as Object3D | null,
  fx: null as FxTarget | null
};
