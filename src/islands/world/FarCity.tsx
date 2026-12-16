import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BoxGeometry, Color, Fog, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { NEON, RAMP, SKY, mixHex } from "./manifest";
import { world } from "./state";
import { driveFogMix, fogMix } from "./hazeFade";

/**
 * The city past the city, from orbit only.
 *
 * The plan is 1.6 km deep. From 626 units up, a camera pitched below 25 deg
 * sees the frame's top third as ground the plan does not reach, which is why the
 * establishing shot was a dark plate with the city as a rug on it. This is the
 * rest of it: a *sprawl*, not a scatter.
 *
 * A night city read from above is its street grid — sodium lines running to the
 * horizon — with dark blocks between them. So the far field is one instanced
 * mesh holding three kinds of box: the roofs, the kerbs of the streets they
 * stand between, and a parapet line on the towers tall enough to keep one. One
 * draw call, because a field that costs a call per kind is a field the frame
 * cannot afford.
 *
 * It begins where `FarCarpet`'s district ends and takes that district's next
 * rung up: the same grid at twice the pitch, every avenue widened to carry a
 * grid of this scale, and every roof a step lighter than anything nearer —
 * because the value a city takes at six kilometres is the smog it is standing
 * in. The haze is a uniform the frame writes, so the last row is the tone the
 * sky holds at this altitude and the city's edge dissolves instead of stopping.
 * What is left of it at the end is the thing that was always meant to survive:
 * tall towers, their tops held off the haze by height, and the bright points
 * along them.
 *
 * The avenue's corridor stays open through the whole field, so the spine the
 * descent comes down is the one gap that reaches the horizon.
 */

const PITCH = 224;
const COLUMNS = 50;
const ROWS = 14;
/** The deep field starts past the district's own edge. */
const NEAR = 4750;
/** The avenue's corridor, two cells wide, open to the horizon. */
const CORRIDOR = PITCH;
const LANE = 40;
const AVENUE = 56;
/**
 * A street is drawn as a lit kerb, not a painted line: at the orbit pitch the
 * frame looks down eighteen degrees, so a flat line on the ground projects to
 * `width * sin(18)` and every block taller than the gap hides it.
 */
const KERB = 4.5;

/** The rung ladder of the deep field, darkest first. */
const INKS = [RAMP.K1.shade, RAMP.L3.shade, RAMP.L3.base, RAMP.S1.base, RAMP.S2.shade];

const seed = (n: number) => {
  let s = n % 2147483647 || 7;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

export function FarCity() {
  const ref = useRef<InstancedMesh | null>(null);
  const scene = useThree((state) => state.scene);

  const { built, mat } = useMemo(() => {
    const rnd = seed(4421);
    const half = (COLUMNS * PITCH) / 2;
    const depth = ROWS * PITCH;
    type B = { x: number; y: number; z: number; w: number; h: number; d: number; col: Color };
    const boxes: B[] = [];

    /** A street's light: sodium at the near edge, the smog's rung at the far one. */
    const road = (band: number) => new Color(mixHex(NEON.sodium, SKY.smog, 0.3 + band * 0.45));
    const bandAt = (z: number) => Math.min(1, Math.max(0, (-z - NEAR) / depth));
    const street = (x: number, z: number, w: number, d: number, ink: Color) =>
      boxes.push({ x, y: KERB / 2, z, w, h: KERB, d, col: ink });

    // The streets first: one per cell boundary on both axes, the wide ones
    // every fourth line, so the lattice reads at this pitch.
    for (let r = 0; r <= ROWS; r += 1) {
      const z = -(NEAR + r * PITCH);
      street(0, z, half * 2, LANE, road(bandAt(z)));
    }
    for (let c = -Math.floor(half / PITCH); c <= Math.floor(half / PITCH); c += 1) {
      const x = c * PITCH;
      if (Math.abs(x) < CORRIDOR) continue;
      street(x, -(NEAR + depth / 2), c % 4 === 0 ? AVENUE : LANE, depth, road(0.5));
    }
    // The corridor's own lips: the avenue is open, so its edges are what the eye
    // follows to the horizon.
    for (const side of [-CORRIDOR, CORRIDOR]) {
      street(side, -(NEAR + depth / 2), 10, depth, road(0.2));
    }

    // The field's lights are edges, never faces: a roof at six kilometres that is
    // one pale slab reads as daylight and becomes the brightest thing in the
    // frame. A parapet line is two metres deep, and that is what the haze lets
    // through.
    const crown = new Color(mixHex(NEON.sodium, SKY.smog, 0.25));

    for (let r = 0; r < ROWS; r += 1) {
      const z = -(NEAR + r * PITCH);
      const t = r / ROWS;
      // Districts: a low-frequency mask empties whole quarters, so the field
      // reads as blocks and avenues rather than as an even scatter.
      const district = Math.sin(z / 900 - 0.4) * Math.cos(z / 2100 + 1.1);
      for (let c = 0; c < COLUMNS; c += 1) {
        const x = (c - (COLUMNS - 1) / 2) * PITCH + (rnd() - 0.5) * 30;
        // The corridor, and the quarters the mask empties.
        if (Math.abs(x) < CORRIDOR + PITCH * 0.5) continue;
        if (rnd() < 0.12 + Math.max(0, district) * 0.4) continue;
        // One or two volumes in a cell: a block is a cluster, not a cube.
        const cluster = rnd() < 0.45 ? 2 : 1;
        for (let k = 0; k < cluster; k += 1) {
          const bx = x + (cluster === 2 ? (k === 0 ? -0.22 : 0.22) * PITCH + (rnd() - 0.5) * 20 : 0);
          const bz = z + (rnd() - 0.5) * PITCH * 0.5;
          const w = PITCH * (0.34 + rnd() * 0.26);
          const d = PITCH * (0.34 + rnd() * 0.26);
          // A ridge of taller blocks a third of the way out, so the horizon has
          // a skyline in it and not a hedge. Everything the eye can still see of
          // this field is that ridge: past it the air has taken the rest.
          const ridge = Math.exp(-Math.pow((r - ROWS * 0.3) / (ROWS * 0.22), 2));
          const h = (60 + rnd() * 120) * (0.7 + t * 0.5) * (1 + ridge * (1.6 + rnd() * 2.2));
          const roll = rnd();
          const ink = INKS[Math.floor(Math.min(0.999, roll * (0.45 + t * 0.9)) * INKS.length)];
          boxes.push({ x: bx, y: h / 2, z: bz, w, h, d, col: new Color(ink) });
          // A parapet line on the towers tall enough for the haze to spare.
          if (h > 200 && rnd() < 0.6) {
            const side = rnd() < 0.5;
            boxes.push({
              x: side ? bx + w * 0.5 : bx,
              y: h - 1.75,
              z: side ? bz : bz - d * 0.5,
              w: side ? 2.5 : w * 1.02,
              h: 3.5,
              d: side ? d * 1.02 : 2.5,
              col: crown.clone()
            });
          }
        }
      }
    }

    const mat = fogMix(
      new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }),
      // The far edge is the sky's own rung, but only just: a mass that is
      // ninety per cent haze still holds its own silhouette, and a horizon that
      // is one hundred per cent haze is a frame with no city in it.
      // `tone` keeps the field a step under the air it dissolves into: at orbit
      // that air is the brightest rung in the frame, and a mass that lands on it
      // is brighter than the sky above the horizon.
      { near: 1200, far: 7000, amount: 0.9, lift: 0.34, rise: 420, tone: 0.6 }
    );
    const built = new InstancedMesh(new BoxGeometry(1, 1, 1), mat, boxes.length);
    const dummy = new Object3D();
    boxes.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      built.setMatrixAt(i, dummy.matrix);
      built.setColorAt(i, b.col);
    });
    built.instanceMatrix.needsUpdate = true;
    if (built.instanceColor) built.instanceColor.needsUpdate = true;
    built.frustumCulled = false;

    return { built, mat };
  }, []);

  useFrame(() => {
    const on = (world.alt || 0) > 820;
    if (ref.current) ref.current.visible = on;
    if (!on) return;
    const fog = scene.fog as Fog | null;
    if (fog) driveFogMix([mat], fog);
  });

  return <primitive ref={ref} object={built} />;
}
