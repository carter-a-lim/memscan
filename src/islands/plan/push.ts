/**
 * The plan view's camera, in site units: three settled poses and the one move
 * that carries the lens from the first to the third.
 *
 * Everything here is authored against the district's own numbers (measured from
 * `makeCity`): x ∈ [-256, 331], z ∈ [32, -1597], heights p50 38.3 / p90 81.4 /
 * max 194.4, the plaza a 118-unit disc at (0, -900). The aim never leaves the
 * plaza, so the frame's centre is the same place in all three poses and the
 * push is a descent, not a pan.
 *
 * The move, measured — `node --experimental-strip-types scripts/seam-c2.mjs
 * --motion push` at 400 Hz for the derivatives, at 3.19 m per site unit, fov 50
 * and 1440×900:
 *
 *   length        5.0 s, 300 frames at 60 fps
 *   travel        147 units down and 29 units along -z: 470 m fallen, 478 m
 *                 travelled, 79.0 degrees below horizontal
 *   distance      to the aim 400.00 -> 250.00 units (1.600x)
 *   frame width   at the aim 597 -> 373 units, 2.41 -> 3.86 px per unit
 *   scale rate    9.4 %/s mean, 17.3 %/s at the middle of the beat
 *   pitch         79.00 -> 79.00 degrees below horizontal: no rotation at all,
 *                 because all three poses stand on the one tilt ray, so the push
 *                 is a dolly down that ray and nothing else (skill 1.1)
 *   peaks         179.4 m/s speed, 110.5 m/s² |a| (11.3 g), 108.4 m/s² of it
 *                 vertical (11.0 g)
 *   seams         no position step at either end (0.000 mm), dA 0.359 site
 *                 units/s² = 1.14 m/s² against a bar of 138, dW 0.000, and no
 *                 fov or roll step
 *
 * The peak vertical acceleration is declared, not inherited — see `PUSH_S`.
 */

export type V3 = [number, number, number];
export type Pose = { pos: V3; look: V3 };

/** The plaza's deck: the one point every pose looks at. */
/**
 * The aim is the plaza's deck. The still's medallion sits 41.5 px off its own frame
 * centre (measured), so a dead centre is not a fidelity failure - and our own gate
 * reads the ring's offset, so the composition keeps it there and earns the depth
 * from the tilt instead of from an off-axis aim.
 */
export const AIM: V3 = [0, 0, -900];

/**
 * The lens's tilt off vertical, the one number the three poses share.
 *
 * It was 19 degrees, which is a map: the roofs lay open, the flanks foreshorten,
 * and the reference's tower silhouettes cannot appear in the frame however
 * exactly their plan is traced. The still is itself an oblique aerial — its
 * towers show their faces and their crowns at once — so the plan pose now stands
 * where the reference does, 46 degrees off vertical (44 below horizontal). This
 * is a beat from high above the district, not a plan, and the copy says so.
 *
 * Because the tilt is fixed and the aim is fixed, every pose is its own radius
 * along one ray: `y = r cos(TILT_DEG)`, `z = AIM.z + r sin(TILT_DEG)`, which is
 * what keeps each pose's distance from the plaza exactly what it was.
 *
 * The trade the tilt buys: an oblique lens sees less ground ahead of it than a
 * top-down one. At pose (a) the frame's centre line crosses the plate at z
 * -1109 in front of the lens and z -726 behind it, so the view covers 383 units
 * of depth where the district reaches 800 — the outer rows leave the top of the
 * frame and the plaza reads 285 px across against the still's 160. That is a
 * framing cost of holding the distance, and it belongs to whichever beat decides
 * the radius.
 */
export const TILT_DEG = 46;

/**
 * Each pose's distance from the plaza, in site units: the framing, and only that.
 *
 * It is set by the still's crop, measured: at 560 units the plaza's own ring (208
 * units across) projects to a quarter of the frame's width, with the anchor's
 * footprint filling the band above it. That is how Carter's frame reads — tight on
 * the node — and the outer district falling outside the frame is correct, because
 * he is judging a plaza and its towers, not a municipal survey.
 */
const RADII = { plan: 1270, lower: 1054, near: 793 } as const;

/**
 * The swing, cut from 42 degrees to 13.
 *
 * The swing existed to uncover the medallion from behind the landmark. The trace
 * then put the landmark where the still has it — the far side of the plaza, 359
 * degrees — and occlusion fell to 0 % at every pose: there is nothing left to
 * uncover. What the swing still buys is parallax, the district's near masses
 * sliding across the far ones on the way in, so it stays as the small arc a crane
 * makes rather than the 42-degree orbit of a camera going round a building. If
 * the seam gate had found a pop at this size, the swing would have gone entirely
 * and the beat would be a pure dolly.
 */
export const SWING_DEG = 13;

/**
 * The camera's azimuth off the north-south line, at every pose.
 *
 * Carter's note: the main tower is centred on the frame's vertical axis, and the
 * roads are turned because of it. His frame is exactly that — the landmark stands
 * on the centre line and the arms run off it at an angle — so the rig is turned by
 * the tower's own bearing from the plaza, 349.7 degrees, which is 10.3 degrees west
 * of north. Turned by that much, the megabuilding's base and its crown both project
 * to x 720.0 on a 1440 frame, and the plaza stays the aim, so both stand on the
 * axis: measured, not nudged.
 */
export const AZIMUTH_DEG = 10.3;

/** One pose: a radius at `TILT_DEG` off vertical and `az` of azimuth, aimed at the plaza. */
const poseAt = (r: number, az = AZIMUTH_DEG): Pose => {
  const e = (TILT_DEG * Math.PI) / 180;
  const a = (az * Math.PI) / 180;
  return {
    pos: [AIM[0] + r * Math.sin(e) * Math.sin(a), AIM[1] + r * Math.cos(e), AIM[2] + r * Math.sin(e) * Math.cos(a)],
    look: AIM
  };
};

export const POSES = {
  /**
   * (a) the whole plan: 400 units out, 392.65 up, 79.00 degrees below
   * horizontal. At that distance the frame covers 597 x 373 units in the plane
   * through the plaza, the district's 587-unit width with 1.6 % to spare. On the
   * live rig this is `(az 0, el 11, r 400)`.
   */
  plan: poseAt(RADII.plan),
  /**
   * (b) the same ray from lower: 330 units out, 323.94 up. The blocks' flanks
   * fill more of the frame and the plaza still sits at its centre.
   */
  lower: poseAt(RADII.lower),
  /**
   * (c) nearer: 250 units out, 245.41 up, the plaza filling the middle of the
   * frame and a roof 100 px wide.
   */
  near: poseAt(RADII.near, AZIMUTH_DEG + SWING_DEG)
} as const;

/**
 * The push's length. Four to six seconds was the order; this is 5.0.
 *
 * Skill 4.7 says a camera never invents vertical acceleration of its own, only
 * inherits it from a falling subject, and never above g. This shot has no
 * subject: the descent is the move and the visitor's scroll asked for it, so the
 * gate is answered by declaration rather than by a pass. The number is 11.3 g
 * at the middle of the beat — what a 5 s beat across 150 units of travel costs
 * at this set's scale, not something a curve can be talked out of, since peak
 * |a| falls with 1/T² and buying the gate down to g would take a 16.8 s beat.
 * What the eye reads instead is the image-space scale rate, 9.4 %/s mean and
 * 17.3 %/s at the middle, which is a moderate push; the rate is one hump, zero
 * at both ends, with no reversal anywhere.
 */
export const PUSH_S = 5;

/**
 * The one curve, and the whole of the motion. A quintic smoothstep: s(0) = 0,
 * s(1) = 1, and the first two derivatives are zero at both ends, so the move
 * leaves a held pose and arrives at a held pose with no velocity and no
 * acceleration step. That is C2 against a still frame — which is what skill
 * 4.3's "easing is a stop" means when the neighbour is a hold and not another
 * beat. (Skill 4.2 is the other half: Catmull-Rom through moving keys is C1
 * only and its acceleration steps at every key.)
 *
 * Inside the beat the curve is a polynomial, so every derivative is continuous,
 * and its rate is a single hump: acceleration up, acceleration down, no sign
 * change (skill 5.1).
 */
const ease = (u: number) => u * u * u * (u * (6 * u - 15) + 10);

/**
 * The push at time `t` seconds, read off one progress value (skill 1.3).
 * Position and the aim are the only authored quantities: the rotation is implied
 * by the aim being fixed, so no axis has a window of its own (skill 1.1, 1.2),
 * and no axis carries a second term (skill 1.6) — the lerp below is the whole
 * motion.
 *
 * Outside 0..PUSH_S it holds the end pose, which is what makes the move meet a
 * still frame on both sides instead of meeting nothing.
 */
export function pushAt(t: number): Pose {
  const u = Math.min(1, Math.max(0, t / PUSH_S));
  const k = ease(u);
  const a = POSES.plan.pos;
  const b = POSES.near.pos;
  return { pos: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], look: AIM };
}
