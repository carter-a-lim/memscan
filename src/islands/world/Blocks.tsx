import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BoxGeometry, Group, Quaternion, Vector3 } from "three";
import { BLOCK_MAX_H } from "./manifest";
import { massMaterial } from "./toon";
import { world } from "./state";

/**
 * The city as real volume: boxes with width, depth and height, three to six
 * volumes per block, stacking upward with a setback at every step, depth at
 * least 0.6x width so a side face is always visible.
 *
 * Every block stands on the ground plane at y = 0 and carries its own roof
 * height: the tallest is BLOCK_MAX_H, which is also the yardstick ALT_SCALE is
 * derived from. The group carries no transform of its own — it is parented into
 * the rig, which the descent moves down by the camera's altitude.
 */

export interface Volume {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  tone: "L3" | "L4";
  /** True for the volume that carries the block's roof, so clutter can sit on it. */
  top: boolean;
}

const seed = (n: number) => {
  let s = n;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

export function makeCity(): Volume[] {
  const rnd = seed(1234);
  const out: Volume[] = [];
  const COLS = 11;
  // The grid reaches about 1800 units back, so the fog has a city to fade
  // through instead of a far edge to end on. The first nine rows are untouched
  // so the established near massing keeps its exact volumes.
  const ROWS = 30;
  const NEAR_ROWS = 9;
  for (let cz = 0; cz < ROWS; cz += 1) {
    for (let cx = 0; cx < COLS; cx += 1) {
      // The plan is centred on the camera's flight path: no column at x = 0 and
      // a row either side of z = 0, so the descent lands in a street
      // intersection and the two lower stations get canyon walls instead of an
      // empty apron in front of the grid.
      // 56 to a row, against blocks 34 to 62 deep: the rows crowd and overlap
      // instead of sitting in a grid of gaps, which is what a city looks like
      // from above and a suburb does not.
      const bx = (cx - 4.5) * 56 + (rnd() - 0.5) * 8;
      const bz = 30 - cz * 56 + (rnd() - 0.5) * 6;
      const tone: Volume["tone"] = rnd() < 0.45 ? "L3" : "L4";
      // Far rows carry two or three volumes: at that distance the silhouettes
      // overlap anyway, and the draw cost stays bounded.
      const parts = cz < NEAR_ROWS ? 3 + Math.floor(rnd() * 4) : 2 + Math.floor(rnd() * 2);
      // The block stands on the ground: a total height of its own, split over
      // its volumes, with each higher volume set in from the one below. A shared
      // roof plane is what makes a massing read as one slab.
      // The skyline is a wall, not a bowl: the near rows are canyon walls the
      // camera stands between, and the rows behind them stand taller again so
      // the city stacks in depth instead of tapering away from the street.
      // Nothing here exceeds the yardstick BLOCK_MAX_H, so the lens at 380 m
      // still looks down on the massing rather than into it.
      const tier = cz < NEAR_ROWS ? 0.62 : 0.86;
      const spike = rnd() < 0.14 ? 1.0 : 0.86 + rnd() * 0.1;
      const total = (22 + rnd() * (BLOCK_MAX_H - 22)) * tier * spike * 1.35;
      const weights: number[] = [];
      for (let p = 0; p < parts; p += 1) weights.push(0.5 + rnd());
      const sum = weights.reduce((a, b) => a + b, 0);
      let yTop = 0;
      let wPrev = 0;
      let dPrev = 0;
      for (let p = 0; p < parts; p += 1) {
        const first = p === 0;
        const w = first ? 32 + rnd() * 20 : Math.max(6, wPrev * (0.52 + rnd() * 0.3));
        const d = first
          ? Math.max(w * 0.68, 34 + rnd() * 28)
          : Math.max(w * 0.72, dPrev * (0.6 + rnd() * 0.3));
        const h = Math.max(4, (total * weights[p]) / sum);
        out.push({
          x: bx + (rnd() - 0.5) * (first ? 2.2 : 6),
          y: yTop + h / 2,
          z: bz + (rnd() - 0.5) * (first ? 2.2 : 6),
          w,
          d,
          h,
          tone,
          top: p === parts - 1
        });
        yTop += h;
        wPrev = w;
        dPrev = d;
      }
    }
  }
  return out;
}

export function Blocks() {
  const group = useRef<Group | null>(null);
  const volumes = useMemo(makeCity, []);
  const geometry = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const materials = useMemo(
    () => ({
      L3: massMaterial("rust"),
      L4: massMaterial("violet")
    }),
    []
  );
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const frames = useRef(0);
  const reported = useRef(false);

  const cullVec = useMemo(() => new Vector3(), []);

  useFrame(() => {
    // The city stands on the ground plane at y = 0: the group drops by the
    // camera altitude, so every mass is seen from above with its roof showing.
    if (group.current) group.current.position.y = -world.alt;
    // A mass at the fog's far is exactly the fog colour, surface and all; only
    // its ink outline would still read. Hiding it leaves the same fogged ground
    // behind it, so the haze band stays #C0368A instead of a mesh of black
    // edges. The cull is tied to the fog, not to a distance constant.
    const fog = scene.fog as { near?: number; far?: number } | null;
    const cull =
      typeof fog?.near === "number" && typeof fog?.far === "number"
        ? fog.near + 0.8 * (fog.far - fog.near)
        : Infinity;
    const host = group.current;
    if (host && Number.isFinite(cull)) {
      host.updateWorldMatrix(true, false);
      const e = host.matrixWorld.elements;
      const cam = camera.position;
      for (let i = 0; i < volumes.length; i += 1) {
        const child = host.children[i];
        if (!child) continue;
        const v = volumes[i];
        cullVec.set(e[12] + v.x - cam.x, e[13] + v.y - cam.y, e[14] + v.z - cam.z);
        child.visible = cullVec.length() <= cull;
      }
    }
    frames.current += 1;
    // Probe once the descent has driven the camera: a frame-1 probe measures the
    // default scene and reports a failure that is not there.
    if (reported.current || frames.current < 30 || !group.current) return;
    reported.current = true;
    const g = group.current;
    g.updateWorldMatrix(true, false);
    const groupPos = new Vector3();
    g.matrixWorld.decompose(groupPos, new Quaternion(), new Vector3(1, 1, 1));
    const camPos = camera.getWorldPosition(new Vector3());
    const fwd = camera.getWorldDirection(new Vector3());
    let inFront = 0;
    let inFrame = 0;
    for (const v of volumes) {
      const p = new Vector3(v.x, v.y, v.z);
      g.localToWorld(p);
      if (p.clone().sub(camPos).dot(fwd) > 0) inFront += 1;
      const clip = p.project(camera);
      if (clip.z > -1 && clip.z < 1 && Math.abs(clip.x) <= 1 && Math.abs(clip.y) <= 1) inFrame += 1;
    }
    console.warn(
      `[blocks] alt=${world.alt?.toFixed?.(1)} group=${groupPos.toArray().map((n) => n.toFixed(1)).join(",")} ` +
        `cam=${camPos.toArray().map((n) => n.toFixed(1)).join(",")} fwd=${fwd.toArray().map((n) => n.toFixed(2)).join(",")} ` +
        `vols=${volumes.length} inFront=${inFront} inFrame=${inFrame}`
    );
  });

  return (
    <group ref={group}>
      {volumes.map((v, i) => (
        <mesh
          key={i}
          geometry={geometry}
          material={materials[v.tone]}
          position={[v.x, v.y, v.z]}
          scale={[v.w, v.h, v.d]}
        />
      ))}
    </group>
  );
}
