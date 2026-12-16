/**
 * The greybox figure: boxes on the skeleton, nothing else.
 *
 * This pass is about timing and staging, so the body is eighteen rigid segments
 * parented to the bones the rig already defines — no skinning, no face, no hair,
 * no coat. The silhouette has to read at four poses (run, leap, the star fall,
 * the splat) and nothing else is asked of it.
 *
 * A small box on the left wrist marks where the hologram will be, and a flat
 * plane above it stands in for the panel, so the composition has the thing in it
 * while the panel itself is still a stub.
 */

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Group, Mesh } from "three";
import type { Bone } from "three";
import { emitter, mass } from "../kit";
import { live } from "../live";
import { POSES, buildSkeleton, boneIndex, strideLayer, type Angles, type Joint } from "./rig";
import type { Pose } from "../beats";

/** joint → [width, height, depth, drop below the joint in metres] */
const SEGMENTS: Array<[Joint, number, number, number, number]> = [
  ["hips", 0.3, 0.22, 0.19, 0.1],
  ["spine", 0.26, 0.24, 0.17, 0.12],
  ["chest", 0.36, 0.3, 0.21, 0.15],
  ["neck", 0.1, 0.09, 0.1, 0.04],
  ["head", 0.21, 0.24, 0.23, 0.12],
  ["armLU", 0.1, 0.3, 0.1, 0.15],
  ["armLF", 0.09, 0.28, 0.09, 0.14],
  ["handL", 0.09, 0.13, 0.11, 0.06],
  ["armRU", 0.1, 0.3, 0.1, 0.15],
  ["armRF", 0.09, 0.28, 0.09, 0.14],
  ["handR", 0.09, 0.13, 0.11, 0.06],
  ["legLU", 0.13, 0.41, 0.13, 0.2],
  ["legLF", 0.12, 0.4, 0.12, 0.2],
  ["footL", 0.11, 0.09, 0.27, 0.03],
  ["legRU", 0.13, 0.41, 0.13, 0.2],
  ["legRF", 0.12, 0.4, 0.12, 0.2],
  ["footR", 0.11, 0.09, 0.27, 0.03]
];

/** The star fall lays the body flat to the world, so the tilt lives on the root. */
const TILT: Partial<Record<Pose, number>> = { fall: -Math.PI / 2, keel: -Math.PI / 2 };

const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

export function Greybox() {
  const host = useRef<Group | null>(null);
  const bones = useMemo(() => buildSkeleton(), []);
  const body = useMemo(() => {
    const material = mass("L4");
    const made: Mesh[] = [];
    for (const [joint, w, h, d, drop] of SEGMENTS) {
      const mesh = new Mesh(new BoxGeometry(w, h, d), material);
      mesh.position.y = -drop;
      mesh.castShadow = false;
      bones.byName[joint].add(mesh);
      made.push(mesh);
    }
    return made;
  }, [bones]);

  // Where the hologram will be: a bezel on the left wrist and a stand-in plane.
  const wrist = useMemo(() => {
    const box = new Mesh(new BoxGeometry(0.06, 0.05, 0.1), emitter("#FFC24A"));
    box.position.set(0, -0.02, 0.05);
    bones.byName.handL.add(box);
    return box;
  }, [bones]);

  const holo = useMemo(() => {
    const plane = new Mesh(new BoxGeometry(0.62, 1.0, 0.01), emitter("#1A1233"));
    plane.position.set(0.0, 0.62, 0.1);
    plane.visible = false;
    bones.byName.handL.add(plane);
    return plane;
  }, [bones]);

  const angle = useRef<Record<string, [number, number, number]>>({});
  const shown = useRef(false);

  useEffect(() => {
    for (const joint of Object.keys(bones.byName)) angle.current[joint] = [0, 0, 0];
    return () => {
      for (const mesh of body) mesh.geometry.dispose();
      body.forEach((mesh) => mesh.removeFromParent());
      wrist.removeFromParent();
      holo.removeFromParent();
      bones.byName.root.removeFromParent();
    };
  }, [body, bones, holo, wrist]);

  useFrame((state, rawDelta) => {
    const node = host.current;
    if (!node) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = state.clock.elapsedTime;
    const pose = live.pose;
    const visible = pose !== "hide";
    node.visible = visible;
    if (!visible) return;
    shown.current = true;

    const def = POSES[pose as Exclude<Pose, "hide">];
    const [offX, offY, offZ] = def.pos ?? [0, 0, 0];
    node.position.set(live.pos[0] + offX, live.pos[1] + offY, live.pos[2] + offZ);
    node.rotation.set(0, (def.yaw * Math.PI) / 180, 0);
    node.rotateX(TILT[pose] ?? 0);

    // A run is the pose plus a stride; everything else is the pose alone.
    const stride = pose === "run" ? strideLayer(Math.sin(t * 9.2), Math.cos(t * 9.2)) : {};
    const target: Angles = { ...def.bones, ...stride };
    const rate = pose === "run" ? 22 : 13;

    for (const joint of Object.keys(bones.byName) as Joint[]) {
      const bone = bones.byName[joint] as Bone;
      const want = target[joint] ?? [0, 0, 0];
      const now = angle.current[joint];
      now[0] = damp(now[0], want[0], rate, dt);
      now[1] = damp(now[1], want[1], rate, dt);
      now[2] = damp(now[2], want[2], rate, dt);
      bone.rotation.set(
        (now[0] * Math.PI) / 180,
        (now[1] * Math.PI) / 180,
        (now[2] * Math.PI) / 180
      );
    }

    holo.visible = pose === "fall" || pose === "leap";
    void boneIndex;
  });

  return (
    <group ref={host} name="cutscene-greybox">
      <primitive object={bones.byName.root} />
    </group>
  );
}
