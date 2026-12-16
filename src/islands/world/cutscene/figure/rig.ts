/**
 * The figure's skeleton, in metres, and the nine poses it can hold.
 *
 * Bones are placed at their joints, not at their heads: the arm bone starts at
 * the shoulder socket and its geometry hangs down `-y`, so a negative x rotation
 * swings the limb forward and a positive z rotation lifts it away from the body.
 * Every pose is a table of angles in degrees plus a root offset, which is what
 * makes `keel` (flat on his back) the same rig as `stand`.
 *
 * A pose is a target, never a snap: the assembly damps every bone toward it.
 */

import { Bone } from "three";
import type { Pose } from "../beats";

export const JOINTS = [
  "root",
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "armLU",
  "armLF",
  "handL",
  "armRU",
  "armRF",
  "handR",
  "legLU",
  "legLF",
  "footL",
  "legRU",
  "legRF",
  "footR",
  "hairA",
  "hairB",
  "coatTail"
] as const;

export type Joint = (typeof JOINTS)[number];

/** Joint origins in bind space: metres, x right, y up from the feet, z forward. */
export const REST: Record<Joint, [Joint | null, [number, number, number]]> = {
  root: [null, [0, 0, 0]],
  hips: ["root", [0, 0.92, 0]],
  spine: ["hips", [0, 0.1, 0]],
  chest: ["spine", [0, 0.2, 0]],
  neck: ["chest", [0, 0.19, 0]],
  head: ["neck", [0, 0.09, 0]],
  armLU: ["chest", [0.19, 0.2, 0]],
  armLF: ["armLU", [0.012, -0.29, 0]],
  handL: ["armLF", [0.006, -0.27, 0]],
  armRU: ["chest", [-0.19, 0.2, 0]],
  armRF: ["armRU", [-0.012, -0.29, 0]],
  handR: ["armRF", [-0.006, -0.27, 0]],
  legLU: ["hips", [0.09, -0.02, 0]],
  legLF: ["legLU", [0.006, -0.4, 0]],
  footL: ["legLF", [0, -0.41, 0]],
  legRU: ["hips", [-0.09, -0.02, 0]],
  legRF: ["legRU", [-0.006, -0.4, 0]],
  footR: ["legRF", [0, -0.41, 0]],
  hairA: ["head", [0, 0.09, -0.03]],
  hairB: ["hairA", [0, 0.04, -0.1]],
  coatTail: ["hips", [0, 0.02, -0.1]]
};

/** Index of each joint in the skin attribute, and in `Skeleton.bones`. */
export const BONE_ORDER: Joint[] = [...JOINTS];
export const boneIndex = (joint: Joint) => BONE_ORDER.indexOf(joint);

export function buildSkeleton(): { bones: Bone[]; byName: Record<string, Bone> } {
  const byName: Record<string, Bone> = {};
  for (const joint of JOINTS) {
    const bone = new Bone();
    bone.name = joint;
    byName[joint] = bone;
  }
  for (const joint of JOINTS) {
    const [parent, offset] = REST[joint];
    if (parent) {
      byName[parent].add(byName[joint]);
      byName[joint].position.set(offset[0], offset[1], offset[2]);
    }
  }
  return { bones: JOINTS.map((j) => byName[j]), byName };
}

export type Angles = Partial<Record<Joint, [number, number, number]>>;

export interface PoseDef {
  /** Root bone offset in metres, from the bind pose. */
  pos?: [number, number, number];
  /** Yaw of the whole body, degrees; 180 faces away from the tower. */
  yaw: number;
  bones: Angles;
}

const add = (a: [number, number, number] | undefined, b: [number, number, number]) =>
  a ? ([a[0] + b[0], a[1] + b[1], a[2] + b[2]] as [number, number, number]) : b;

/** Standing is the base every other pose deviates from. */
const STAND: Angles = {
  spine: [1, 0, 0],
  chest: [-2, 0, 0],
  neck: [3, 0, 0],
  head: [1, 0, 0],
  armLU: [-5, 0, 8],
  armLF: [-16, 0, 3],
  armRU: [-5, 0, -8],
  armRF: [-18, 0, -3],
  legLU: [2, 0, 2],
  legLF: [-4, 0, 0],
  legRU: [-2, 0, -2],
  legRF: [0, 0, 0]
};

const over = (base: Angles, patch: Angles): Angles => {
  const out: Angles = { ...base };
  for (const key of Object.keys(patch) as Joint[]) out[key] = add(base[key], patch[key]!);
  return out;
};

/**
 * The nine poses, authored as offsets from standing so the arms and legs keep
 * their natural hang unless a pose explicitly changes them.
 */
export const POSES: Record<Exclude<Pose, "hide">, PoseDef> = {
  stand: { yaw: 180, bones: STAND },

  /** Halfway through the glance back: shoulders first, head after. */
  turn: {
    yaw: 180,
    bones: over(STAND, {
      spine: [0, 0, 0],
      chest: [-2, 26, 0],
      neck: [0, 16, 0],
      head: [-4, 12, 0],
      armLU: [-4, 0, 4],
      armLF: [-14, 0, 0],
      armRU: [-14, 0, 0],
      armRF: [-20, 0, 0],
      hairA: [0, 0, 0]
    })
  },

  /** The base of the run; the assembly layers the stride on top of it. */
  run: {
    yaw: -90,
    bones: over(STAND, {
      spine: [-13, 0, 0],
      chest: [-6, 0, 0],
      neck: [16, 0, 0],
      head: [4, 0, 0],
      armLF: [-62, 0, 0],
      armRF: [-62, 0, 0],
      hairA: [-8, 0, 0]
    })
  },

  /** Off the edge: knees up, one arm across, head down. */
  leap: {
    yaw: -90,
    pos: [0, 0.04, 0],
    bones: over(STAND, {
      spine: [-16, 0, 4],
      chest: [-8, 0, 0],
      neck: [14, 0, 0],
      head: [6, 0, 0],
      armLU: [-92, 0, 14],
      armLF: [-48, 0, 0],
      armRU: [-58, 0, -22],
      armRF: [-30, 0, 0],
      legLU: [-82, 0, 4],
      legLF: [96, 0, 0],
      legRU: [-52, 0, -6],
      legRF: [72, 0, 0],
      hairA: [-26, 0, 0],
      hairB: [-16, 0, 0],
      coatTail: [-22, 0, 0]
    })
  },

  /** Loose, no weight anywhere: arms out and back, hem and hair pulled up. */
  fall: {
    yaw: 180,
    bones: over(STAND, {
      spine: [7, 0, 2],
      chest: [5, 0, 0],
      neck: [6, 0, 0],
      head: [10, 0, 0],
      armLU: [26, 0, 56],
      armLF: [-26, 0, 16],
      armRU: [26, 0, -56],
      armRF: [-26, 0, -16],
      legLU: [16, 0, 13],
      legLF: [26, 0, 0],
      legRU: [-20, 0, -11],
      legRF: [38, 0, 0],
      hairA: [-128, 0, 0],
      hairB: [-34, 0, 0],
      coatTail: [-128, 0, 0]
    })
  },

  /** Three-point: right fist and both knees down, back flat. */
  land: {
    yaw: 130,
    pos: [0, -0.4, 0],
    bones: over(STAND, {
      spine: [-26, 4, 0],
      chest: [-14, 6, 0],
      neck: [30, 0, 0],
      head: [8, 0, 0],
      armLU: [38, 0, 28],
      armLF: [-46, 0, 0],
      armRU: [-54, 0, -16],
      armRF: [-8, 0, 0],
      legLU: [-102, 0, 9],
      legLF: [152, 0, 0],
      legRU: [-70, 0, -11],
      legRF: [76, 0, 0],
      hairA: [22, 0, 0],
      coatTail: [18, 0, 0]
    })
  },

  /** Flat on his back, limbs where they landed. */
  keel: {
    yaw: 220,
    pos: [0, 0.16, -0.05],
    bones: over(STAND, {
      root: [-90, 0, 0],
      spine: [6, 0, 0],
      chest: [-4, 0, 0],
      neck: [8, 0, 0],
      head: [14, 0, 0],
      armLU: [0, 0, 44],
      armLF: [-8, 0, 12],
      armRU: [0, 0, -40],
      armRF: [-10, 0, -10],
      legLU: [4, 0, 15],
      legLF: [10, 0, 0],
      legRU: [-6, 0, -13],
      legRF: [18, 0, 0],
      hairA: [10, 0, 0],
      coatTail: [8, 0, 0]
    })
  },

  /** Sat up on his elbows, deciding to get on with it. */
  sit: {
    yaw: 220,
    pos: [0, 0.2, -0.06],
    bones: over(STAND, {
      root: [-90, 0, 0],
      spine: [52, 0, 0],
      chest: [22, 0, 0],
      neck: [-6, 0, 0],
      head: [2, 0, 0],
      armLU: [16, 0, 34],
      armLF: [-24, 0, 6],
      armRU: [10, 0, -30],
      armRF: [-18, 0, -6],
      legLU: [-46, 0, 12],
      legLF: [58, 0, 0],
      legRU: [-40, 0, -10],
      legRF: [50, 0, 0],
      hairA: [6, 0, 0]
    })
  },

  /** Up, and walking down the avenue. */
  up: {
    yaw: 180,
    bones: over(STAND, {
      spine: [-4, 0, 0],
      chest: [-2, 0, 0],
      neck: [6, 0, 0],
      head: [0, 0, 0]
    })
  }
};

/**
 * The stride, layered onto `run`: opposing legs with the knee folding on the
 * back half, arms opposed to the legs, and enough vertical bounce that the
 * silhouette changes shape from frame to frame at 10 m.
 */
export function strideLayer(s: number, c: number): Angles {
  const out: Angles = {};
  out.legLU = [46 * s, 0, 0];
  out.legLF = [Math.max(0, 62 * -s) + 24 * Math.max(0, s), 0, 0];
  out.legRU = [-46 * s, 0, 0];
  out.legRF = [Math.max(0, 62 * s) + 24 * Math.max(0, -s), 0, 0];
  out.footL = [-16 * s, 0, 0];
  out.footR = [16 * s, 0, 0];
  out.armLU = [-40 * s, 0, 0];
  out.armRU = [40 * s, 0, 0];
  out.armLF = [-16 - 14 * s, 0, 0];
  out.armRF = [-16 + 14 * s, 0, 0];
  out.chest = [0, 7 * c, 0];
  out.hips = [0, -6 * c, 0];
  out.head = [0, -5 * c, 0];
  out.hairA = [-7 * Math.abs(c), 0, 0];
  return out;
}
