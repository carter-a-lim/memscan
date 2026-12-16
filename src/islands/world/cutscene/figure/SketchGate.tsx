/**
 * The gate, wired into the assembly only while it is being judged: a one-metre
 * skinned chain, held 3 m in front of the lens, bent by `?bend=<degrees>`.
 *
 * It hangs off the scene root rather than the set group so a metre is a metre:
 * the ink's stroke is measured against the 1440 reference, and the set's own
 * scale would shrink the chain and its outline together.
 */

import { useMemo, useRef } from "react";
import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { Group, Matrix4, Vector3 } from "three";
import { buildChain } from "./chain";

export function SketchGate() {
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const group = useRef<Group | null>(null);
  const bend = useMemo(() => {
    const raw = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("bend");
    return raw === null ? 50 : Number(raw);
  }, []);
  const { mesh } = useMemo(() => buildChain(bend), [bend]);

  const place = useMemo(() => new Vector3(), []);
  const m = useMemo(() => new Matrix4(), []);

  useFrame(() => {
    const node = group.current;
    if (!node) return;
    camera.updateMatrixWorld();
    m.copy(camera.matrixWorld);
    place.set(0, -0.15, -3.1).applyMatrix4(m);
    node.position.copy(place);
    node.quaternion.copy(camera.quaternion);
  });

  return createPortal(
    <group ref={group} name="skinning-gate">
      <primitive object={mesh} />
    </group>,
    scene
  );
}
