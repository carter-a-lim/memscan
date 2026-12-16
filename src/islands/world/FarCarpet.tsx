import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, Group, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { PLAZA, NEON, RAMP } from "./manifest";
import { world } from "./state";

/**
 * The district under the orbit camera: a carpet, not a scatter.
 *
 * Measured from the frame, not from the plan. The geometry matte says built form
 * covers 17.5% of the render region at 2000 m, with the city scattered across
 * thirteen value buckets and a hole where the middle distance should be — "a
 * field of small lights" in the Captain's words. Two kilometres up, a city is a
 * continuous mass with streets cut into it, so this fills the distance between
 * the plaza and the horizon with blocks the near stations never see: one
 * instanced mesh, three values, and no mass face brighter than a lit window.
 *
 * The avenue stays open as a spine. Its far end closes on a lit core — tall
 * crowns, self-lit and unfogged, because an emissive surface that is not blended
 * into the haze is the only kind that can hold a colour through two kilometres
 * of air. Nothing here is additive and nothing here is at grade.
 */

const CZ = PLAZA.z;
/** Block counts in the band the frame needs, and the far edge of the mass. */
const R0 = 900;
const R1 = 3600;
/** The avenue's own corridor, left open so the spine reads. */
const SPINE = 30;

type V3 = [number, number, number];

export function FarCarpet() {
  const host = useRef<Group | null>(null);
  // The city rides the rig: its masses sit at -alt in world space, so anything
  // laid beside them has to take the same offset or it hangs at the lens.
  useFrame(() => {
    const host_ = host.current;
    if (!host_) return;
    host_.position.y = -world.alt;
    // The street stations keep the frame they were approved with: two kilometres
    // of district belong to the two altitudes that can see it, and the descent's
    // own compositions were judged without it.
    host_.visible = world.alt > 420;
  });

  const { mass, crowns } = useMemo(() => {
    let state = 20261216;
    const rnd = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };

    const blocks: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; color: string }> = [];
    const caps: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> = [];

    // Laid on a grid, because at two kilometres a city reads by its streets:
    // blocks with gaps between them are a street plan, and the same count
    // scattered at random is gravel.
    const PITCH = 112;
    const inks = [RAMP.K1.base, RAMP.K1.light, RAMP.L3.base];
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
        blocks.push({ x, y: h / 2, z, w, h, d, color: inks[Math.floor(rnd() * inks.length)] });
        if (roll >= 0.88) caps.push({ x, y: h + 2, z, w: w * 1.04, h: 4.5, d: d * 1.04 });
      }
    }

    // The lit core at the far end of the avenue: the one place the eye is meant
    // to arrive at from orbit.
    for (let i = 0; i < 26; i += 1) {
      const x = (rnd() - 0.5) * 420;
      const z = CZ - 1950 - rnd() * 520;
      const w = 46 + rnd() * 60;
      const d = 46 + rnd() * 60;
      const h = 220 + rnd() * 300;
      blocks.push({ x, y: h / 2, z, w, h, d, color: rnd() < 0.5 ? RAMP.L4.base : RAMP.K1.light });
      caps.push({ x, y: h + 6, z, w: w * 1.06, h: 16, d: d * 1.06 });
      caps.push({ x, y: h * 0.62, z, w: w * 1.03, h: 5, d: d * 1.03 });
    }

    const mesh = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      // Registered as mass so the ink and the geometry matte see it: the carpet
      // is built form, and a district that the gates cannot see is a district
      // that cannot be judged.
      new MeshBasicMaterial({ toneMapped: false, fog: true, userData: { registerMass: true } }),
      blocks.length
    );
    const dummy = new Object3D();
    const colour = new Color();
    blocks.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, colour.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;

    // Crowns and cornices, self-lit and unfogged: an opaque emissive surface is
    // the only kind that keeps a colour through two kilometres of air, and this
    // is the accent the frame was missing at orbit.
    const cap = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial({ toneMapped: false, fog: false, color: new Color(NEON.sodium) }),
      caps.length
    );
    caps.forEach((c, i) => {
      dummy.position.set(c.x, c.y, c.z);
      dummy.scale.set(c.w, c.h, c.d);
      dummy.updateMatrix();
      cap.setMatrixAt(i, dummy.matrix);
    });
    cap.instanceMatrix.needsUpdate = true;
    cap.frustumCulled = false;

    return { mass: mesh, crowns: cap };
  }, []);

  return (
    <group ref={host}>
      <primitive object={mass} />
      <primitive object={crowns} />
    </group>
  );
}

export const farCarpetBounds: V3 = [R0, R1, SPINE];
