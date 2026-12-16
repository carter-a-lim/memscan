/**
 * The frame's own state, written once by the driver and read by every part.
 *
 * The figure cannot work out where it is from the scroll: the fall is a held
 * state, the crash is a fixed timeline, and only the driver knows which one is
 * running. So the driver writes it here and the parts read it — the same
 * handoff the greybox uses, cut down to what the real world needs.
 */

export type Pose = "hide" | "stand" | "run" | "leap" | "fall" | "splat" | "keel" | "sit" | "up";

export type Vec3 = [number, number, number];

export interface Live {
  /** Seconds along the 30.400 s film. */
  t: number;
  /** 1-based frame index, `t = (frame − 1) / 60`. */
  frame: number;
  band: "lead" | "fall" | "crash" | "street";
  pose: Pose;
  /** Where he stands, in cutscene metres — staging carries position and yaw only. */
  body: Vec3;
  /** Metres above the street. */
  alt: number;
  /** 0..1 through the held fall, and past 1 once it is holding. */
  fallU: number;
  /** True on the first frame of a declared cut. */
  cut: boolean;
  /** True once he has landed and the street is the visitor's. */
  landed: boolean;
}

export const live: Live = {
  t: 0,
  frame: 1,
  band: "lead",
  pose: "hide",
  body: [-4, 0, 114.5],
  alt: 170,
  fallU: 0,
  cut: false,
  landed: false
};
