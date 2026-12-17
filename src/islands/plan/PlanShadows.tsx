/**
 * The shadows that make the plan legible as a place with height in it.
 *
 * From directly overhead nothing is taller than anything else: the geometry is a
 * set of tops at a common distance. Only two things can say otherwise on a plan -
 * the length of a shadow, and a value that steps with height - and the length is
 * the one a map has used for four hundred years. So every mass throws one shadow,
 * on one bearing, its length in proportion to its height.
 *
 * The bearing is a single low key at 42 degrees of elevation in the south-west,
 * which is the still's own light: the shadows run up and to the right of their
 * blocks. Nothing here is soft: a shadow is a flat ladder rung on the ground with a
 * hard edge, like everything else in the register.
 */

import { useMemo } from "react";
import { Batched, type Box } from "../world/batch";
import { RAMP } from "../world/manifest";
import { blocks } from "./plan";

/** Shadow length per unit of height: tan(90 − elevation), 42 degrees up. */
const REACH = 1 / Math.tan((42 * Math.PI) / 180);
/** One bearing for the whole plan, radians clockwise from north (−z). */
const BEARING = (218 * Math.PI) / 180;

const GROUND = 0.02;

/**
 * A shadow is the block's own footprint pushed along the bearing and stretched:
 * a parallelogram from the footprint's leading edge to the trailing edge's
 * shadow. Drawn as one box per block, rotated to the footprint's own yaw and
 * offset by half the throw, which is the same rectangle a box's shadow is.
 */
function shadows(): Box[] {
  const out: Box[] = [];
  const dx = Math.sin(BEARING);
  const dz = -Math.cos(BEARING);
  blocks().forEach((b) => {
    const len = b.h * REACH;
    if (len < 1.2) return;
    // Distance from the block's centre to the centre of its shadow band.
    const off = len / 2;
    out.push({
      x: b.x + dx * off,
      z: b.z + dz * off,
      y: GROUND,
      // The shadow is the footprint plus the reach along the bearing; at this
      // bearing the stretch falls mostly on one axis of the block's own frame.
      w: b.w + Math.abs(Math.sin(BEARING - b.ry)) * len,
      d: b.d + Math.abs(Math.cos(BEARING - b.ry)) * len,
      h: 0.04,
      ry: b.ry,
      color: RAMP.K0.base
    });
  });
  return out;
}

export function PlanShadows() {
  const items = useMemo(shadows, []);
  return <Batched items={items} fog={false} />;
}
