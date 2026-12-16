import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BoxGeometry, Color, Fog, Group, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { PLAZA, NEON, RAMP, SKY, mixHex } from "./manifest";
import { world } from "./state";
import { driveFogMix, fogMix } from "./hazeFade";

/**
 * The district under the orbit camera: a carpet, not a scatter.
 *
 * Measured from the frame, not from the plan. The geometry matte says built form
 * covered 17.5% of the render region at 2000 m, scattered across thirteen value
 * buckets with the middle distance empty. Two kilometres up, a city is a
 * continuous mass with streets cut into it, so this lays the distance between
 * the plaza and the horizon on a grid: one instanced mesh for the mass, one for
 * everything that emits, and no mass face brighter than a lit window.
 *
 * A district read from above is a ladder of values, not one value. The near
 * blocks are the darkest and the most contrasted — dark roofs, hard crowns,
 * windows you can count — and each band further out takes the next rung up the
 * ink ladder until the last blocks are the smog itself. That lift is distance,
 * so it is a uniform the frame writes (`fogMix`) and not a colour baked at build
 * time: the air at orbit is full of the city's own light and the air at 400 m is
 * dark smog, and a baked far edge is a cut-out on whichever sky it was never
 * matched to.
 *
 * Streets are lit lines between the blocks, on the same grid the blocks stand
 * on, so the plan reads as a plan: the lattice runs out to where the value
 * dissolves, and the avenue's own corridor is left open so the spine the
 * descent comes down is the one gap that reaches the horizon.
 *
 * Crowns are line work and they are not all the same: a rim along four edges, a
 * gantry on some, a spire on a few, full caps on a handful, and intensity varied
 * so a few read as hot cores and the rest as trim. A city has far more unlit
 * roofs than lit ones, and a crown three kilometres out is a point in the haze,
 * not a sodium bar — the near half carries the lit roofs, the far half carries
 * the rungs.
 */

const CZ = PLAZA.z;
const R0 = 900;
/**
 * The district reaches past the ground the frame resolves at 405 m, because a
 * field that stops where the frame can still count its streets ends on a line
 * across the frame. It dissolves instead: the last kilometre of the ring is
 * most of the way into the haze before the ring's own edge arrives.
 */
const R1 = 4600;
const PITCH = 112;
/** The avenue's own corridor, left open so the spine reads. */
const SPINE = 84;
/** A street's width in plan, and the width of the ones that carry the grid. */
const LANE = 26;
const AVENUE = 40;
/**
 * A street is drawn as a lit kerb, not a painted line. At the orbit pitch the
 * frame looks down eighteen degrees, so a flat line of any width on the ground
 * projects to `width * sin(18)` — a hairline — and everything taller than the
 * gap between two blocks hides it. Two metres of lit kerb is what survives that
 * foreshortening and reads as a street from two kilometres.
 */
const KERB = 3;

/** The ink ladder, darkest first: the order every roof is picked along. */
// Plum at the top of the ladder on purpose: a far roof that stays indigo keeps
// its own hue while the smog behind it turns plum, and then distance reads as a
// colour change instead of a value one. Near the camera both families are in
// play, because contrast is what a near roof is for.
const INKS = [RAMP.K0.base, RAMP.K1.shade, RAMP.L4.shade, RAMP.L3.shade, RAMP.L3.base];

/** Which rung a roof takes, by its distance band and its own roll. */
function inkFor(band: number, roll: number): string {
  // Near the plaza only the bottom rungs are in play, so the nearest third of
  // the district has somewhere to sit below the smog; by the edge every rung is
  // available and the haze carries it the rest of the way.
  const k = Math.min(0.999, roll * (0.35 + band * 0.95));
  return INKS[Math.floor(k * INKS.length)];
}

/** A crown or a window at its distance: hot in the near half, a point further out. */
function trimInk(roll: number, band: number): string {
  if (band < 0.45) {
    return roll < 0.78 ? NEON.sodium : roll < 0.94 ? mixHex(NEON.sodium, RAMP.K1.base, 0.35) : NEON.paper;
  }
  return roll < 0.92 ? mixHex(NEON.sodium, SKY.smog, 0.3 + band * 0.45) : mixHex(NEON.paper, SKY.smog, 0.35 + band * 0.4);
}

/**
 * A street's own light: sodium, held a step below a window so it cannot compete,
 * and taken into the smog's own hue fast with distance. A sodium line only a
 * third of the way to the smog is a tan bar, and a field of them at the horizon
 * is the brown hatch that read as desert rather than as streets.
 */
function roadInk(band: number): string {
  return mixHex(NEON.sodium, SKY.smog, 0.34 + Math.pow(band, 1.3) * 0.55);
}

export function FarCarpet() {
  const host = useRef<Group | null>(null);
  const scene = useThree((state) => state.scene);
  // The city rides the rig: its masses sit at -alt in world space, so anything
  // laid beside them has to take the same offset or it hangs at the lens.
  useFrame(() => {
    const h = host.current;
    if (!h) return;
    h.position.y = -world.alt;
    // The street stations keep the frame they were approved with, but the
    // district belongs to every altitude that can look *across* it: at 405 m the
    // city has to end somewhere, and without this the frame ended in fogged
    // ground with the far towers missing.
    h.visible = world.alt > 130;
  });

  const { mass, emit, mats } = useMemo(() => {
    let state = 20261216;
    const rnd = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };

    type B = { x: number; y: number; z: number; w: number; h: number; d: number; r: number };
    type E = B & { color: string };
    const blocks: Array<B & { color: string }> = [];
    const lights: E[] = [];

    const bandAt = (x: number, z: number) =>
      Math.min(1, Math.max(0, (Math.hypot(x, z - CZ) - R0) / (R1 - R0)));
    const windowInks = [NEON.sodium, NEON.sodium, NEON.paper, NEON.cyan];

    for (let gx = -R1; gx <= R1; gx += PITCH) {
      for (let gz = -R1; gz <= R1; gz += PITCH) {
        const x = gx + (rnd() - 0.5) * 16;
        const z = CZ + gz + (rnd() - 0.5) * 16;
        const r = Math.hypot(x, z - CZ);
        if (r < R0 || r > R1) continue;
        if (Math.abs(x) < SPINE) continue;
        const band = bandAt(x, z);
        const roll = rnd();
        // The skyline rises with distance: low blocks against the plaza and the
        // towers behind them, never the other way round. A near block that
        // stands three hundred units tall has no facade to show at 405 m and
        // becomes the blank wall the frame is trying to get away from.
        const h =
          band < 0.25
            ? roll < 0.06 ? 80 + rnd() * 90 : 14 + rnd() * 46
            : band < 0.6
              ? roll < 0.08 ? 150 + rnd() * 120 : 40 + rnd() * 90
              : roll < 0.14 ? 200 + rnd() * 190 : 60 + rnd() * 140;
        const w = PITCH * (0.42 + rnd() * 0.2);
        const d = PITCH * (0.42 + rnd() * 0.2);
        blocks.push({ x, y: h / 2, z, w, h, d, r, color: inkFor(band, rnd()) });

        // Roof clutter on the blocks the frame is close enough to read: a bulk
        // head, a tank, a mast. From 405 m the near third of the frame is these
        // roofs at a few hundred metres, and a field of bare slabs at that
        // distance reads as a car park, not a district.
        if (band < 0.5) {
          const kit = 1 + Math.floor(rnd() * 3);
          for (let i = 0; i < kit; i += 1) {
            const cw = w * (0.1 + rnd() * 0.22);
            const cd = d * (0.1 + rnd() * 0.22);
            const ch = 3 + rnd() * 9;
            lights.push({
              x: x + (rnd() - 0.5) * w * 0.6,
              y: h + ch / 2,
              z: z + (rnd() - 0.5) * d * 0.6,
              w: cw,
              h: ch,
              d: cd,
              r,
              color: mixHex(RAMP.K1.base, RAMP.L3.shade, rnd())
            });
          }
        }

        const top = h;
        const t = rnd();
        // A crown is worth a line only where the frame can resolve one.
        const lit = band < 0.45 ? 0.11 : 0.03;
        if (t > lit) {
          // Most towers: nothing at all.
          continue;
        } else if (t > lit - 0.12) {
          // Two edges of the parapet, not four: a lit roof seen from above is a
          // line along the side the street is on. Four edges is a rectangle, and
          // a field of rectangles is the stickers the frame used to be.
          const ink = trimInk(rnd(), band);
          if (rnd() < 0.5) {
            lights.push({ x: x + w * 0.5, y: top - 1.7, z, w: 1.1, h: 6.4, d: d * 1.02, r, color: ink });
            lights.push({ x, y: top - 1.7, z: z - d * 0.5, w: w * 1.02, h: 6.4, d: 1.1, r, color: ink });
          } else {
            lights.push({ x: x - w * 0.5, y: top - 1.7, z, w: 1.1, h: 6.4, d: d * 1.02, r, color: ink });
            lights.push({ x, y: top - 1.7, z: z + d * 0.5, w: w * 1.02, h: 6.4, d: 1.1, r, color: ink });
          }
        } else if (t > lit - 0.17 && band < 0.45) {
          // A gantry: a band with a mast above it.
          const ink = trimInk(rnd(), band);
          lights.push({ x, y: top - 3.5, z, w: w * 1.04, h: 1.6, d: d * 1.04, r, color: ink });
          lights.push({ x: x + w * 0.3, y: top + 7, z, w: 1.2, h: 14, d: 1.2, r, color: ink });
        } else if (t > lit - 0.19 && band < 0.3) {
          // A full band, hot, on the few.
          const ink = rnd() < 0.6 ? NEON.sodium : NEON.paper;
          lights.push({ x, y: top - 2, z, w: w * 1.03, h: 3.2, d: d * 1.03, r, color: ink });
        } else if (band < 0.6) {
          // A spire: the one thing that survives the haze at any distance.
          lights.push({ x, y: top + 16, z, w: 2.6, h: 34, d: 2.6, r, color: mixHex(NEON.sodium, SKY.smog, band * 0.4) });
        }

        // Windows on the blocks the frame can actually resolve: points of light
        // on a dark mass, which is what a tower at night is.
        if (r < 2400) {
          const n = 2 + Math.floor(rnd() * 5);
          for (let i = 0; i < n; i += 1) {
            const yy = h * (0.12 + rnd() * 0.74);
            const ink = windowInks[Math.floor(rnd() * windowInks.length)];
            const side = Math.floor(rnd() * 4);
            const ww = 2.4 + rnd() * 3.2;
            const hh = 2 + rnd() * 2.6;
            if (side === 0) lights.push({ x: x + w * 0.5, y: yy, z: z + (rnd() - 0.5) * d * 0.7, w: 0.6, h: hh, d: ww, r, color: ink });
            else if (side === 1) lights.push({ x: x - w * 0.5, y: yy, z: z + (rnd() - 0.5) * d * 0.7, w: 0.6, h: hh, d: ww, r, color: ink });
            else if (side === 2) lights.push({ x: x + (rnd() - 0.5) * w * 0.7, y: yy, z: z + d * 0.5, w: ww, h: hh, d: 0.6, r, color: ink });
            else lights.push({ x: x + (rnd() - 0.5) * w * 0.7, y: yy, z: z - d * 0.5, w: ww, h: hh, d: 0.6, r, color: ink });
          }
        }
      }
    }

    // The streets, as light: one line down the middle of every gap the blocks
    // stand off, on both axes, clipped to the ring. This is what makes the plan
    // read as a plan from two kilometres up — blocks alone are rubble, and the
    // lattice is the city. Every fourth line is the one that carries the grid.
    const street = (ax: number, az: number, bx: number, bz: number, width: number) => {
      const w = Math.abs(bx - ax);
      const d = Math.abs(bz - az);
      if (Math.max(w, d) < 60) return;
      const ink = roadInk(bandAt((ax + bx) / 2, (az + bz) / 2));
      const r = Math.hypot((ax + bx) / 2, (az + bz) / 2 - CZ);
      if (w > d) lights.push({ x: (ax + bx) / 2, y: KERB / 2, z: az, w, h: KERB, d: width, r, color: ink });
      else lights.push({ x: ax, y: KERB / 2, z: (az + bz) / 2, w: width, h: KERB, d, r, color: ink });
    };
    // Where a line at offset `u` enters and leaves the ring, in offsets from CZ:
    // two spans while it crosses the plaza's own hole, one once it passes it.
    const spans = (u: number): Array<[number, number]> => {
      const out = Math.sqrt(Math.max(0, R1 * R1 - u * u));
      if (Math.abs(u) >= R1) return [];
      if (Math.abs(u) >= R0) return [[-out, out]];
      const inner = Math.sqrt(R0 * R0 - u * u);
      return [
        [-out, -inner],
        [inner, out]
      ];
    };
    for (let u = -R1; u <= R1; u += PITCH) {
      const width = Math.round(u / PITCH) % 4 === 0 ? AVENUE : LANE;
      // Past the middle of the ring every other thin street is dropped: at four
      // kilometres a street is a warm sliver in the smog, and a full lattice of
      // them there reads as a sandy hatch across the horizon rather than as a
      // plan.
      const ringBand = Math.abs(u) / R1;
      if (width === LANE && ringBand > 0.55 && Math.round(u / PITCH) % 2 !== 0) continue;
      for (const [a, b] of spans(u)) {
        // Along the avenue: skipped inside its corridor, which stays open.
        if (Math.abs(u) >= SPINE) street(u, CZ + a, u, CZ + b, width);
        // Across it: cut where the corridor is, so no line runs along it.
        if (Math.abs(u) >= R0) {
          street(a, CZ + u, -SPINE, CZ + u, width);
          street(SPINE, CZ + u, b, CZ + u, width);
        } else {
          street(a, CZ + u, b, CZ + u, width);
        }
      }
    }
    // The corridor itself is drawn as nothing at all: an avenue read from above
    // is the gap in the grid, and a lit line down its middle turns the spine the
    // descent follows into a runway.

    // The lit core at the far end of the avenue: the one place the eye is meant
    // to arrive at from orbit.
    for (let i = 0; i < 22; i += 1) {
      const x = (rnd() - 0.5) * 420;
      const z = CZ - 1950 - rnd() * 520;
      const w = 46 + rnd() * 60;
      const d = 46 + rnd() * 60;
      const h = 220 + rnd() * 300;
      const core = Math.hypot(x, z - CZ);
      blocks.push({ x, y: h / 2, z, w, h, d, r: core, color: inkFor(bandAt(x, z), rnd() * 0.6) });
      lights.push({ x, y: h + 4, z, w: w * 1.04, h: 5, d: d * 1.04, r: core, color: NEON.sodium });
      lights.push({ x, y: h * 0.62, z, w: w * 1.02, h: 2.6, d: d * 1.02, r: core, color: mixHex(NEON.sodium, SKY.smog, 0.35) });
      lights.push({ x: x + w * 0.32, y: h + 22, z, w: 2.4, h: 40, d: 2.4, r: core, color: NEON.sodium });
    }

    const geo = new BoxGeometry(1, 1, 1);
    const dummy = new Object3D();
    const colour = new Color();

    const massMat = fogMix(
      // Deliberately *not* registered as mass. Registration puts a mesh into the
      // post pass's normal/depth target, and that pass rims every silhouette
      // whose neighbour above is farther than `fog.far * 0.88` — a test that
      // cannot tell sky from the haze the far city is dissolving into. At 405 m
      // the readable air is 1.3 km, so every roof in this field beyond that had
      // its top painted the rim's cyan, and a field of cyan parallelogram tops
      // sat above the skyline. A district whose whole job is to dissolve into
      // the smog carries no ink and no rim: it is air, not mass.
      new MeshBasicMaterial({ toneMapped: false, fog: false }),
      { near: R0, far: R1, amount: 1, lift: 0.3, rise: 150 }
    );
    const mass = new InstancedMesh(geo, massMat, blocks.length);
    blocks.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      mass.setMatrixAt(i, dummy.matrix);
      mass.setColorAt(i, colour.set(b.color));
    });
    mass.instanceMatrix.needsUpdate = true;
    if (mass.instanceColor) mass.instanceColor.needsUpdate = true;
    mass.frustumCulled = false;

    const emitMat = fogMix(
      // Unfogged and opaque: an emissive surface that is not blended into the
      // air is the only kind that keeps a colour through two kilometres of it.
      // It still steps into the haze, but by less than a mass does: a light at
      // three kilometres is what survives the smog, and that is the last thing
      // the frame should lose.
      new MeshBasicMaterial({ toneMapped: false, fog: false }),
      { near: R0, far: R1, amount: 0.5, lift: 0.16, rise: 150 }
    );
    const emit = new InstancedMesh(geo, emitMat, lights.length);
    lights.forEach((l, i) => {
      dummy.position.set(l.x, l.y, l.z);
      dummy.scale.set(l.w, l.h, l.d);
      dummy.updateMatrix();
      emit.setMatrixAt(i, dummy.matrix);
      emit.setColorAt(i, colour.set(l.color));
    });
    emit.instanceMatrix.needsUpdate = true;
    if (emit.instanceColor) emit.instanceColor.needsUpdate = true;
    emit.frustumCulled = false;

    return { mass, emit, mats: [massMat, emitMat] };
  }, []);

  useFrame(() => {
    const fog = scene.fog as Fog | null;
    if (!fog) return;
    driveFogMix(mats, fog);
  });

  return (
    <group ref={host}>
      <primitive object={mass} />
      <primitive object={emit} />
    </group>
  );
}
