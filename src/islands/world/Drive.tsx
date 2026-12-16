import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { altitudeAt, clamp, smoothstep, travelAt } from "./descent";
import { ALT_SCALE, LAYERS, PLAZA, RAIN_ALT, TIMING, pitchAt } from "./manifest";
import { planView, world } from "./state";

/**
 * The camera rig, with nothing in it that needs a page.
 *
 * This is the descent itself — the spring that carries `world.k` to the scroll
 * mark, the altitude the rig hangs from, the per-layer lag that reads as depth,
 * the glitch the post pass reacts to. `Descent` carries the same maths beside
 * the panel binding for the renderer that runs on the main thread; keeping this
 * one free of DOM is what lets the whole rig move to the worker with the
 * renderer, so there is no second clock and no state crossing a message
 * boundary on the frames that matter.
 */
export function Drive() {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const velocity = useRef(0);
  const lastStation = useRef(-1);

  useFrame((_state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const target = clamp(world.targetK);

    // Snap-settle (spec 4.2): a spring at omega 13 / zeta 0.72 reaches its mark
    // in about 420 ms with one overshoot near 3%, then it pins.
    const acc =
      TIMING.omega * TIMING.omega * (target - world.k) -
      2 * TIMING.zeta * TIMING.omega * velocity.current;
    velocity.current += acc * delta;
    let k = world.k + velocity.current * delta;
    const pinned = clamp(k);
    if (pinned !== k) {
      k = pinned;
      velocity.current = 0;
    } else if (Math.abs(target - k) < 2e-4 && Math.abs(velocity.current) < 2e-2) {
      k = target;
      velocity.current = 0;
    }
    world.k = k;

    const y = altitudeAt(k);
    world.alt = y;
    world.rain = 1 - smoothstep(RAIN_ALT.full, RAIN_ALT.none, y);

    // Per-layer damping: 40 / 70 / 110 / 160 ms. That stagger is what reads as
    // depth when the camera stops.
    for (let i = 0; i < LAYERS.length; i += 1) {
      const alpha = 1 - Math.exp(-delta / (LAYERS[i].lag / 1000));
      world.lagAlt[i] += (y - world.lagAlt[i]) * alpha;
    }

    const lateral =
      y > 400
        ? -70 + (9 + 70) * (1 - Math.min(1, Math.max(0, (y - 60) / 340)))
        : 9 * Math.min(1, Math.max(0, (y - 60) / 340));

    const plan = planView();
    if (plan) {
      const tilt = (plan.tilt * Math.PI) / 180;
      camera.position.set(PLAZA.x, plan.y, PLAZA.z + Math.tan(Math.PI / 2 - tilt) * plan.y + 0.0015);
      camera.lookAt(PLAZA.x, 0.4, PLAZA.z);
      return;
    }
    camera.position.set(lateral, y * ALT_SCALE, travelAt(y));
    camera.rotation.x = -pitchAt(y);
    if (world.rig) {
      world.rig.position.y = y;
      const aspect = sizeRef.current.width / sizeRef.current.height;
      world.rig.position.x = -0.9 * Math.min(1, Math.max(0, (1.2 - aspect) / 0.7));
    }

    const station = Math.round(clamp(k) * 2);
    if (lastStation.current !== station) {
      const first = lastStation.current < 0;
      lastStation.current = station;
      world.station = station;
      if (!first) world.glitch = 0.9;
    }

    world.glitch = Math.max(0, world.glitch - delta * 2.8);
  });

  return null;
}
