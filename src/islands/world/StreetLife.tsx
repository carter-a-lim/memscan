import { useMemo } from "react";
import { Batched, type Box } from "./batch";
import { NEON, RAMP, mixHex } from "./manifest";

/**
 * The street's own life on the avenue, in world units.
 *
 * At 2 m the frame stands at the plaza's rim and looks back up the road the
 * descent came down; at 47 m it looks along that road into the circle. Either
 * way the avenue is the only surface close enough to hold anything at eye
 * level, so this is where the props go: bollards at the kerb, bins, a hydrant,
 * planters, cars left against the pavement, a shelter with a lit panel, and two
 * vents of steam that catch the sodium.
 *
 * Everything is flat values on hard edges in one batch, plus the steam in a
 * second: two draw calls for the whole kerbside, and nothing soft but weather.
 */

/** The kerb line this pavement runs behind, kept clear of the road's own kerb. */
const EDGE = 9.4;
/** The stretch of avenue the camera stands in or looks down. */
const FROM = -846;
const TO = -560;

const flat = (x: number, z: number, w: number, d: number, y: number, color: string): Box => ({
  x,
  y,
  z,
  w,
  h: 0.03,
  d,
  color
});

const up = (x: number, z: number, w: number, h: number, d: number, base: number, color: string): Box => ({
  x,
  y: base + h / 2,
  z,
  w,
  h,
  d,
  color
});

function kerbside(): Box[] {
  const out: Box[] = [];
  let state = 4071;
  const rnd = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };

  // The pavement itself: one plate a rung above the road, so a prop has a
  // surface to stand on and the kerb has a step behind it.
  for (const side of [-1, 1]) {
    out.push(flat(side * (EDGE + 1.4), (FROM + TO) / 2, 3.6, TO - FROM, 0.016, RAMP.K0.shade));
    out.push(flat(side * (EDGE - 0.3), (FROM + TO) / 2, 0.5, TO - FROM, 0.026, mixHex(NEON.sodium, RAMP.L4.light, 0.5)));
  }

  for (let z = FROM; z < TO; z += 16) {
    const side = ((z / 16) | 0) % 2 === 0 ? -1 : 1;
    const x = side * (EDGE + 0.9);
    const roll = rnd();
    if (roll < 0.3) {
      // Bollards in a short run: three, with sodium caps, the commonest thing a
      // kerb has on it.
      for (let k = 0; k < 3; k += 1) {
        out.push(up(x, z + k * 1.5, 0.18, 0.52, 0.18, 0, RAMP.L4.light));
        out.push(up(x, z + k * 1.5, 0.16, 0.06, 0.16, 0.52, NEON.sodium));
      }
    } else if (roll < 0.5) {
      // A bin and its lid, one value up from the pavement.
      out.push(up(x, z, 0.44, 0.86, 0.44, 0, RAMP.L3.shade));
      out.push(flat(x, z, 0.48, 0.48, 0.9, mixHex(NEON.sodium, RAMP.L3.base, 0.72)));
    } else if (roll < 0.62) {
      // A hydrant: a stub and a band of sodium on it.
      out.push(up(x, z, 0.2, 0.56, 0.2, 0, RAMP.L3.light));
      out.push(up(x, z, 0.24, 0.08, 0.24, 0.28, NEON.sodium));
      out.push(up(x, z, 0.42, 0.08, 0.12, 0.5, RAMP.L3.light));
    } else if (roll < 0.78) {
      // A planter with its low hedge: a dark mass on the pavement.
      out.push(up(x, z, 0.9, 0.4, 1.6, 0, RAMP.L4.base));
      out.push(up(x, z, 0.72, 0.34, 1.4, 0.4, RAMP.L3.shade));
    } else if (roll < 0.9) {
      // A car left at the kerb: a body, a cabin, one tail light still on.
      const zc = z;
      out.push(up(x - side * 0.6, zc, 1.7, 0.62, 3.4, 0, RAMP.K1.light));
      out.push(up(x - side * 0.6, zc - 0.3, 1.5, 0.5, 1.7, 0.6, RAMP.K0.light));
      out.push(flat(x - side * 0.6, zc + 1.72, 0.5, 0.08, 0.5, mixHex(NEON.magenta, RAMP.K0.base, 0.35)));
    } else {
      // A shelter: two posts, a roof, a lit panel in its back.
      const zs = z;
      for (const dz of [-1.8, 1.8]) out.push(up(x, zs + dz, 0.12, 2.4, 0.12, 0, RAMP.L4.base));
      out.push(up(x, zs, 1.5, 0.12, 4.2, 2.3, RAMP.L4.shade));
      out.push(up(x + side * 0.5, zs, 0.08, 1.7, 3.0, 0.4, mixHex(NEON.paper, RAMP.L3.base, 0.55)));
      out.push(up(x - side * 0.1, zs, 0.3, 0.5, 3.4, 0.3, RAMP.L3.shade));
    }
  }
  return out;
}

/** Steam: a stack of plates that rises and thins, catching the sodium. */
function steam(x: number, z: number): Box[] {
  const out: Box[] = [];
  for (let i = 0; i < 7; i += 1) {
    out.push({
      x,
      y: 0.6 + i * 0.75,
      z,
      w: 1.1 + i * 0.55,
      h: 0.5,
      d: 0.02,
      ry: i * 0.5,
      color: NEON.sodium,
      alpha: 0.14 - i * 0.016
    });
  }
  return out;
}

export function StreetLife() {
  const props = useMemo(kerbside, []);
  const vents = useMemo(() => [...steam(-9.4, -822), ...steam(9.6, -688), ...steam(-9.2, -604)], []);

  return (
    <group>
      <Batched items={props} />
      <Batched items={vents} transparent />
    </group>
  );
}
