/**
 * The frame's own state, written once by the driver and read by every part.
 *
 * The figure cannot work out where it is from the scroll: the fall is a held
 * state, the crash is a fixed timeline, and only the driver knows which one is
 * running. So the driver writes it here and the parts read it.
 */

import type { Pose, Vec3 } from "./beats";

export type Mode = "scroll" | "crash";

export interface Live {
  mode: Mode;
  /** Which band the scroll is in, or `crash` while the cutscene plays. */
  band: "roof" | "jump" | "fall" | "street" | "crash";
  pose: Pose;
  pos: Vec3;
  alt: number;
  phase: number;
  /** 0..1 through the fall's own band, and beyond 1 once it is held. */
  fallU: number;
  /** Stream items already gone past, out of STREAM.length. */
  passed: number;
  /** The item currently on the wall nearest to him, if any. */
  passing: string | null;
  landed: boolean;
  /** Seconds into the crash timeline. */
  crashT: number;
  /** The lens, published for the DOM surfaces that project onto world quads. */
  camera: unknown;
}

export const live: Live = {
  mode: "scroll",
  band: "roof",
  pose: "hide",
  pos: [0, 575, 44],
  alt: 575,
  phase: 0,
  fallU: 0,
  passed: 0,
  passing: null,
  landed: false,
  crashT: 0,
  camera: null
};
