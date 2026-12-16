import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, Group, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { PLAZA, NEON, RAMP, SKY, mixHex } from "./manifest";
import { world } from "./state";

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
 * Masses are dark. A building two kilometres out is a silhouette with points of
 * light on it, never a pale box — the nearest blocks were the lightest and
 * flattest thing in the frame until they were dropped two rungs.
 *
 * Crowns are line work and they are not all the same: a rim along two edges, a
 * gantry on some, a spire on a few, full caps on a handful, and intensity varied
 * so a few read as hot cores and the rest as trim. A city has far more unlit
 * roofs than lit ones.
 */

const CZ = PLAZA.z;
const R0 = 900;
const R1 = 3600;
const PITCH = 112;
/** The avenue's own corridor, left open so the spine reads. */
const SPINE = 30;

export function FarCarpet() {
  const host = useRef<Group | null>(null);
  // The city rides the rig: its masses sit at -alt in world space, so anything
  // laid beside them has to take the same offset or it hangs at the lens.
  useFrame(() => {
    const h = host.current;
    if (!h) return;
    h.position.y = -world.alt;
    // The street stations keep the frame they were approved with: two kilometres
    // of district belong to the altitudes that can see it.
    h.visible = world.alt > 420;
  });

  const { mass, emit } = useMemo(() => {
    let state = 20261216;
    const rnd = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };

    type B = { x: number; y: number; z: number; w: number; h: number; d: number };
    type E = B & { color: string };
    const blocks: Array<B & { color: string }> = [];
    const lights: E[] = [];

    const inks = [RAMP.K0.base, RAMP.K1.shade, RAMP.L3.shade];
    const windowInks = [NEON.sodium, NEON.sodium, NEON.paper, NEON.cyan];
    const trim = (t: number) => (t < 0.78 ? NEON.sodium : t < 0.94 ? "#9C7A38" : NEON.paper);

    for (let gx = -R1; gx <= R1; gx += PITCH) {
      for (let gz = -R1; gz <= R1; gz += PITCH) {
        const x = gx + (rnd() - 0.5) * 16;
        const z = CZ + gz + (rnd() - 0.5) * 16;
        const r = Math.hypot(x, z - CZ);
        if (r < R0 || r > R1) continue;
        if (Math.abs(x) < SPINE) continue;
        const near = 1 - (r - R0) / (R1 - R0);
        const roll = rnd();
        const h = roll < 0.6 ? 26 + rnd() * 60 : roll < 0.9 ? 90 + rnd() * 120 * (0.5 + near) : 200 + rnd() * 200;
        const w = PITCH * (0.52 + rnd() * 0.3);
        const d = PITCH * (0.52 + rnd() * 0.3);
        // Distance is carried by the colour and not by three's fog: past the
        // fog's far plane every block was the same pale haze, which made the
        // nearest mass the lightest thing in the frame. Near blocks stay dark
        // and only the far ones dissolve.
        const fade = Math.min(0.88, Math.max(0, (r - R0) / (R1 - R0)) * 1.15);
        blocks.push({
          x,
          y: h / 2,
          z,
          w,
          h,
          d,
          color: mixHex(inks[Math.floor(rnd() * inks.length)], SKY.fog, fade)
        });

        const top = h;
        const t = rnd();
        if (t > 0.86) {
          // Most towers: nothing at all.
          continue;
        } else if (t > 0.12) {
          // A rim along two edges — a crown drawn as a line, not a lid.
          const ink = trim(rnd());
          // A perimeter, not a lid: four edges and the middle left dark.
          lights.push({ x: x + w * 0.5, y: top - 1.7, z, w: 1.1, h: 6.4, d: d * 1.02, color: ink });
          lights.push({ x: x - w * 0.5, y: top - 1.7, z, w: 1.1, h: 6.4, d: d * 1.02, color: ink });
          lights.push({ x, y: top - 1.7, z: z + d * 0.5, w: w * 1.02, h: 6.4, d: 1.1, color: ink });
          lights.push({ x, y: top - 1.7, z: z - d * 0.5, w: w * 1.02, h: 6.4, d: 1.1, color: ink });
        } else if (t > 0.07) {
          // A gantry: a band with a mast above it.
          const ink = trim(rnd());
          lights.push({ x, y: top - 3.5, z, w: w * 1.04, h: 1.6, d: d * 1.04, color: ink });
          lights.push({ x: x + w * 0.3, y: top + 7, z, w: 1.2, h: 14, d: 1.2, color: ink });
        } else if (t > 0.02) {
          // A full band, hot, on the few.
          const ink = rnd() < 0.6 ? NEON.sodium : NEON.paper;
          lights.push({ x, y: top - 2, z, w: w * 1.03, h: 3.2, d: d * 1.03, color: ink });
        } else {
          // A spire.
          lights.push({ x, y: top + 16, z, w: 2.6, h: 34, d: 2.6, color: NEON.sodium });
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
            if (side === 0) lights.push({ x: x + w * 0.5, y: yy, z: z + (rnd() - 0.5) * d * 0.7, w: 0.6, h: hh, d: ww, color: ink });
            else if (side === 1) lights.push({ x: x - w * 0.5, y: yy, z: z + (rnd() - 0.5) * d * 0.7, w: 0.6, h: hh, d: ww, color: ink });
            else if (side === 2) lights.push({ x: x + (rnd() - 0.5) * w * 0.7, y: yy, z: z + d * 0.5, w: ww, h: hh, d: 0.6, color: ink });
            else lights.push({ x: x + (rnd() - 0.5) * w * 0.7, y: yy, z: z - d * 0.5, w: ww, h: hh, d: 0.6, color: ink });
          }
        }
      }
    }

    // The lit core at the far end of the avenue: the one place the eye is meant
    // to arrive at from orbit.
    for (let i = 0; i < 22; i += 1) {
      const x = (rnd() - 0.5) * 420;
      const z = CZ - 1950 - rnd() * 520;
      const w = 46 + rnd() * 60;
      const d = 46 + rnd() * 60;
      const h = 220 + rnd() * 300;
      blocks.push({ x, y: h / 2, z, w, h, d, color: rnd() < 0.5 ? RAMP.L4.shade : RAMP.K1.base });
      lights.push({ x, y: h + 4, z, w: w * 1.04, h: 5, d: d * 1.04, color: NEON.sodium });
      lights.push({ x, y: h * 0.62, z, w: w * 1.02, h: 2.6, d: d * 1.02, color: "#8A6B33" });
      lights.push({ x: x + w * 0.32, y: h + 22, z, w: 2.4, h: 40, d: 2.4, color: NEON.sodium });
    }

    const geo = new BoxGeometry(1, 1, 1);
    const dummy = new Object3D();
    const colour = new Color();

    const mass = new InstancedMesh(
      geo,
      // Registered as mass so the ink and the geometry matte see it: a district
      // the gates cannot see is a district that cannot be judged.
      new MeshBasicMaterial({ toneMapped: false, fog: false, userData: { registerMass: true } }),
      blocks.length
    );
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

    const emit = new InstancedMesh(
      geo,
      // Unfogged and opaque: an emissive surface that is not blended into the
      // air is the only kind that keeps a colour through two kilometres of it.
      new MeshBasicMaterial({ toneMapped: false, fog: false }),
      lights.length
    );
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

    return { mass, emit };
  }, []);

  return (
    <group ref={host}>
      <primitive object={mass} />
      <primitive object={emit} />
    </group>
  );
}
