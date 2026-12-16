import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial } from "three";
import { NEON, RAMP } from "./manifest";
import { world } from "./state";

/**
 * The city past the city, from orbit only.
 *
 * The plan is 1.6 km deep. From 626 units up, a camera pitched below 25 deg sees
 * the frame's top third as ground the plan does not reach, which is why the
 * establishing shot was a dark plate with the city as a rug on it. This is the
 * rest of it: a dense field of blocks on a 32-unit pitch from 1.6 km out to
 * 6.4 km, read through the haze and dissolved by it, so the horizon is a skyline
 * under the smog instead of an empty field.
 *
 * One draw call, one geometry, no detail: nothing this far out resolves further
 * than a rectangle. The matrices and colours are written straight into the
 * instance buffers — this runs while the page is still painting, so it may not
 * cost an object and a matrix decomposition per block. It hides below 900 m,
 * where the fog has eaten it anyway.
 */

const COLUMNS = 150;
const ROWS = 100;
const PITCH = 32;
const NEAR = 1600;
const FADE = 1200;

const seed = (n: number) => {
  let s = n % 2147483647 || 7;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

export function FarCity() {
  const ref = useRef<InstancedMesh | null>(null);
  const built = useMemo(() => {
    const rnd = seed(4421);
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: true });
    const mesh = new InstancedMesh(geometry, material, COLUMNS * ROWS);
    mesh.frustumCulled = false;

    const matrices = mesh.instanceMatrix.array as Float32Array;
    const colours = new Float32Array(COLUMNS * ROWS * 3);
    const palette = [
      new Color(RAMP.L4.shade),
      new Color(RAMP.L3.base),
      new Color(NEON.sodium).lerp(new Color(RAMP.L3.base), 0.62)
    ];
    const warmTint = new Color(NEON.sodium).lerp(new Color(RAMP.L3.base), 0.78);

    let n = 0;
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLUMNS; c += 1) {
        const t = r / ROWS;
        const z = -(NEAR + r * PITCH);
        // The near edge is a fade, not a start: from 1.6 km to 2.8 km the field
        // thins out into the plan's own rows, so there is no boundary where one
        // scale of city stops and the other begins.
        const fade = Math.min(1, Math.max(0, (-z - NEAR) / FADE));
        // Districts: a low-frequency mask empties whole quarters, so the field
        // reads as blocks and streets rather than as an even scatter.
        const district = Math.sin(c * 0.17 + 1.7) * Math.sin(r * 0.11 - 0.4);
        if (rnd() < 0.08 + Math.max(0, district) * 0.5 + (1 - fade) * 0.75) continue;

        const x = (c - (COLUMNS - 1) / 2) * PITCH * (1 + t * 0.55) + (rnd() - 0.5) * 9;
        const h = (6 + rnd() * 26) * (0.65 + t * 0.9);
        const w = 6 + rnd() * 8 + t * (6 + rnd() * 8);
        const d = 6 + rnd() * 8 + t * (6 + rnd() * 8);
        const rot = rnd() * 0.35;
        const cr = Math.cos(rot);
        const sr = Math.sin(rot);
        const o = n * 16;
        matrices[o] = cr * w;
        matrices[o + 1] = 0;
        matrices[o + 2] = -sr * w;
        matrices[o + 3] = 0;
        matrices[o + 4] = 0;
        matrices[o + 5] = h;
        matrices[o + 6] = 0;
        matrices[o + 7] = 0;
        matrices[o + 8] = sr * d;
        matrices[o + 9] = 0;
        matrices[o + 10] = cr * d;
        matrices[o + 11] = 0;
        matrices[o + 12] = x;
        matrices[o + 13] = h / 2;
        matrices[o + 14] = z;
        matrices[o + 15] = 1;

        const pick = rnd();
        const col = pick < 0.52 ? palette[0] : pick < 0.86 ? palette[1] : (pick < 0.94 ? palette[2] : warmTint);
        colours[n * 3] = col.r;
        colours[n * 3 + 1] = col.g;
        colours[n * 3 + 2] = col.b;
        n += 1;
      }
    }

    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor = new InstancedBufferAttribute(colours.subarray(0, n * 3), 3);
    return { mesh };
  }, []);

  useFrame(() => {
    if (ref.current) ref.current.visible = (world.alt || 0) > 820;
  });

  return <primitive ref={ref} object={built.mesh} />;
}
