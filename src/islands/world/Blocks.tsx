import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BoxGeometry, Color, Group, MeshBasicMaterial, Quaternion, Vector3 } from "three";
import { RAMP } from "./manifest";
import { world } from "./state";

/**
 * The city as real volume: boxes with width, depth and height, three to six
 * volumes per block with setbacks, depth at least 0.6x width so a side face is
 * always visible. The group carries no transform of its own — it is parented
 * into the rig, which the descent moves to the camera's altitude.
 */

interface Volume {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  tone: "L3" | "L4";
}

const seed = (n: number) => {
  let s = n;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

function makeCity(): Volume[] {
  const rnd = seed(1234);
  const out: Volume[] = [];
  const COLS = 11;
  const ROWS = 9;
  for (let cz = 0; cz < ROWS; cz += 1) {
    for (let cx = 0; cx < COLS; cx += 1) {
      const bx = (cx - (COLS - 1) / 2) * 54 + (rnd() - 0.5) * 2.4;
      const bz = -cz * 66 - 90 + (rnd() - 0.5) * 2.4;
      const tone: Volume["tone"] = rnd() < 0.45 ? "L3" : "L4";
      const parts = 3 + Math.floor(rnd() * 4);
      let yTop = 0;
      for (let p = 0; p < parts; p += 1) {
        const w = 16 + rnd() * 26;
        const d = Math.max(w * 0.62, 12 + rnd() * 20);
        const h = (p === 0 ? 44 + rnd() * 90 : 16 + rnd() * 48) * (1 - cz / (ROWS * 2.2));
        out.push({
          x: bx + (rnd() - 0.5) * 2.2,
          y: -h / 2 - yTop,
          z: bz + (rnd() - 0.5) * 2.2,
          w,
          d,
          h,
          tone
        });
        yTop += h;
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
      L3: new MeshBasicMaterial({ color: new Color(RAMP.L3.base), toneMapped: false }),
      L4: new MeshBasicMaterial({ color: new Color(RAMP.L4.base), toneMapped: false })
    }),
    []
  );
  const camera = useThree((s) => s.camera);
  const frames = useRef(0);
  const reported = useRef(false);

  useFrame(() => {
    // The city stands on the ground plane at y = 0: the group drops by the
    // camera altitude, so every mass is seen from above with its roof showing.
    if (group.current) group.current.position.y = -world.alt;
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
