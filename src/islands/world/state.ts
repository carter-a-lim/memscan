import { ORBIT_ALT } from "./descent";
import { LAYERS } from "./manifest";
import type { Camera, Object3D } from "three";

/**
 * One mutable frame state. The rig writes it once per frame; every layer, the
 * rain, the heroes and the HUD read it. Nothing is duplicated between them, so
 * the altitude the HUD prints is the altitude the camera holds is the altitude
 * the parallax is computed from.
 */
export const world = {
  /** Scroll position, snapped (0..1). */
  k: 0,
  /** Camera altitude in metres — the real one, from altitudeAt(k). */
  alt: ORBIT_ALT,
  /** Per-layer lagged altitude, in ms of damping per the spec §4.3. */
  lagAlt: LAYERS.map(() => ORBIT_ALT),
  station: 0,
  glitch: 0,
  /** 0..1, how much rain is falling at this altitude. */
  rain: 0,
  /** A URL mode, not a station: the plan view, seen from directly above. */
  plan: typeof location !== "undefined" && new URLSearchParams(location.search).has("plan"),
  /** Tilt of the plan eye: 90 is straight down, 65 a high oblique. */
  planTilt: (() => {
    if (typeof location === "undefined") return 90;
    const n = Number(new URLSearchParams(location.search).get("pt"));
    return Number.isFinite(n) && n > 25 && n <= 90 ? n : 90;
  })(),
  /** Height of the plan eye, in units; `?plan&ph=800` for the whole district. */
  planY: (() => {
    if (typeof location === "undefined") return 300;
    const n = Number(new URLSearchParams(location.search).get("ph"));
    return Number.isFinite(n) && n > 20 ? n : 300;
  })(),
  camera: null as Camera | null,
  rig: null as Object3D | null,
  layerRoot: null as Object3D | null,
  heroRoot: null as Object3D | null
};
