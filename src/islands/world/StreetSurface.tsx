import { useMemo } from "react";
import { Batched, type Box } from "./batch";
import { NEON, PLAZA, RAMP, mixHex } from "./manifest";

/**
 * The street's own surface, in the band the last station stands in.
 *
 * Measured, not assumed: a raycast down the frame at station three hits
 * `Ground.tsx` — one plate at y = 0 in `RAMP.K0.base` — and nothing else. The
 * plaza's deck is a 47.5-unit cylinder that ends forty units short of where the
 * camera stands, so between the paving and the lens there was no surface at all,
 * only the painted lanes floating on the world's floor. This lays that surface
 * on the plate's own level.
 *
 * Nothing here lifts the asphalt. Its mean is L 12.6 under walls at L 35.2, which
 * is the right way round at night: the joints are one rung up and thin, the
 * aggregate is one rung up and sparse, and the only warm thing in the band is the
 * wet line where the drain runs and the sodium the kerb tops catch.
 */

const CZ = PLAZA.z;
/** The roadway's half width: kerb to centre. */
const HALF = 8.6;
/** Where the plaza's paving stops and this surface starts. */
const Z0 = CZ + 47.6;
/** Behind the camera at station three, so the band has no visible end. */
const Z1 = CZ + 134;
const SPAN = Z0 - Z1;
const MID = (Z0 + Z1) / 2;

const asphalt = RAMP.K0.base;
const joint = RAMP.K0.light;

/** A plate lying on the ground. */
const flat = (x: number, z: number, w: number, d: number, y: number, color: string, ry = 0): Box => ({
  x,
  y,
  z,
  w,
  h: 0.03,
  d,
  ry,
  color
});

/** A box standing on the ground, given its base. */
const up = (x: number, z: number, w: number, h: number, d: number, base: number, color: string, ry = 0): Box => ({
  x,
  y: base + h / 2,
  z,
  w,
  h,
  d,
  ry,
  color
});

export function StreetSurface() {
  const items = useMemo<Box[]>(() => {
    const out: Box[] = [];
    let state = 8123;
    const rnd = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };

    // Transverse joints: the surface is laid in panels, and the seams run across it.
    for (let z = Z0; z > Z1; z -= 4.2) {
      out.push(flat(0, z, HALF * 2 + 0.5, 0.13, 0.012, joint));
    }
    // Patch seams: a repair meets sound asphalt on a straight line, one rung off
    // the surface, never a fray.
    for (let i = 0; i < 10; i += 1) {
      out.push(
        flat(
          -HALF + 2 + rnd() * (HALF * 2 - 4),
          Z0 - rnd() * (SPAN - 8),
          2.4 + rnd() * 4,
          2 + rnd() * 5,
          0.014,
          rnd() < 0.5 ? RAMP.K0.shade : joint
        )
      );
    }
    // Aggregate: the stones that keep a large dark area from going dead. Sparse,
    // small, one rung above the asphalt.
    for (let i = 0; i < 170; i += 1) {
      out.push(
        flat(
          -HALF + rnd() * HALF * 2,
          Z0 - rnd() * SPAN,
          0.12 + rnd() * 0.24,
          0.12 + rnd() * 0.24,
          0.018,
          RAMP.K1.base
        )
      );
    }

    for (const side of [-1, 1]) {
      // Drain channel, cut into the surface at the kerb, and the wet line that
      // is the one place this band catches sodium.
      out.push(flat(side * (HALF - 0.5), MID, 0.72, SPAN, 0.013, RAMP.K0.shade));
      out.push(flat(side * (HALF - 0.86), MID, 0.09, SPAN, 0.022, mixHex(NEON.sodium, asphalt, 0.72)));
      // Kerb, with real height, and the lit line along its top edge.
      out.push(up(side * (HALF + 0.24), MID, 0.52, 0.17, SPAN, 0, RAMP.L4.base));
      out.push(flat(side * (HALF + 0.24), MID, 0.42, SPAN, 0.176, mixHex(NEON.sodium, RAMP.L4.light, 0.45)));
    }

    // Props are placed to what the lens measures, not to the plan: the camera
    // sits 5.5 m above this plate with a 50-degree frame, so the ground band is
    // 13 to 24 m ahead and the frame is 0.746 of a distance wide. Everything
    // below sits inside those numbers and clear of the reading panel.
    const CAMZ = -813;

    // Left there: two crates and a bin, off the driving line.
    out.push(up(-5.2, CAMZ - 15, 0.66, 0.62, 0.66, 0, RAMP.L3.shade, 0.2));
    out.push(flat(-5.2, CAMZ - 15, 0.62, 0.62, 0.6, mixHex(NEON.sodium, RAMP.L3.base, 0.72), 0.2));
    out.push(up(4.4, CAMZ - 19.5, 0.52, 0.46, 0.52, 0, RAMP.L4.shade, -0.4));
    out.push(up(9.2, CAMZ - 22, 0.54, 0.92, 0.54, 0, RAMP.L4.base));

    // The shopfront's light on the kerb, thrown flat, and the shutter it comes
    // out from: a value on the ground and a value standing up, abutted.
    out.push(flat(11, CAMZ - 19, 3.2, 2.2, 0.026, mixHex(NEON.sodium, RAMP.L3.base, 0.62)));
    out.push(up(11.6, CAMZ - 24.6, 4.2, 2.6, 0.4, 0, RAMP.L4.shade));
    out.push(up(11.6, CAMZ - 24.72, 3.9, 0.12, 0.06, 2.5, mixHex(NEON.sodium, RAMP.L4.light, 0.5)));

    // Two silhouettes at the kerb, held by one rim and nothing else: feet, a
    // coat with shoulders, a narrower head, and the rim scoring the shoulder.
    for (const [x, z, h] of [
      [7.6, CAMZ - 17, 1.78],
      [-8.4, CAMZ - 21, 1.72]
    ] as const) {
      out.push(up(x, z, 0.34, h * 0.26, 0.26, 0, RAMP.K0.shade));
      out.push(up(x, z, 0.52, h * 0.6, 0.3, h * 0.24, RAMP.K0.shade));
      out.push(up(x, z + 0.02, 0.24, h * 0.16, 0.24, h * 0.82, RAMP.K0.shade));
      out.push(up(x, z - 0.14, 0.5, 0.07, 0.02, h * 0.76, mixHex(NEON.paper, RAMP.L4.base, 0.3)));
      out.push(up(x - 0.2, z - 0.13, 0.22, h * 0.28, 0.02, h * 0.28, mixHex(NEON.sodium, RAMP.L4.base, 0.62)));
    }

    return out;
  }, []);

  return <Batched items={items} />;
}
