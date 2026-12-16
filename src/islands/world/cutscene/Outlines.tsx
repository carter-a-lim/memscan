/**
 * Edges on the staging, for reading it — a display layer, not a look.
 *
 * Carter, judging motion in a greybox where every mass is within a few steps of the
 * same grey: "It's hard to tell if it's working. Can you do some maybe outlines
 * around buildings and shapes so I know what is what?" Which is right: a facade, a
 * soffit rib and the block's outer skin are all `#84888f`, so a reviewer cannot tell
 * which surface the camera is looking at, and therefore cannot tell what the camera
 * is doing either.
 *
 * It is geometry, not a shader. Every solid in the bare tier is an axis-aligned box,
 * so its twelve edges are drawn explicitly, one pixel wide, with no perspective
 * scaling. A depth or normal edge filter cannot do this here: a rib lies parallel to
 * the wall behind it, so the two surfaces share a normal and differ by six
 * centimetres of depth — a screen-space filter loses that edge at distance, while an
 * explicit line stays one pixel at every distance.
 *
 * Nothing here touches motion, timing or the master. `?outline=1` is a separate
 * capture path on the bare route only, the line material is unlit and unfogged, and
 * every measurement gate keeps reading the un-outlined film.
 */
import { useEffect, useMemo, useState } from "react";
import { useThree } from "@react-three/fiber";
import {
  BufferGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh
} from "three";

/** Near-black: reads over `#e6e9ef` bands and `#a2a6ae` faces without becoming the
 *  loudest thing in the frame. */
const INK = "#1a1d22";

export function Outlines({ target = "cutscene-bare" }: { target?: string }) {
  const scene = useThree((state) => state.scene);
  const [lines, setLines] = useState<LineSegments | null>(null);

  const material = useMemo(
    () =>
      new LineBasicMaterial({
        color: INK,
        fog: false,
        toneMapped: false,
        // A line lies exactly on the face it belongs to, so it must not write depth:
        // otherwise it cuts the surface behind it out of the frame.
        depthWrite: false
      }),
    []
  );

  useEffect(() => {
    // The set is built by a sibling component, so its geometry exists on the frame
    // after mount, not at effect time.
    let raf = 0;
    const build = () => {
      const group = scene.getObjectByName(target);
      if (!group) {
        raf = requestAnimationFrame(build);
        return;
      }
      group.updateWorldMatrix(true, true);
      // The lines are mounted inside this group, so their vertices have to be in the
      // group's own space: world coordinates here would be scaled and moved twice.
      const toLocal = new Matrix4().copy(group.matrixWorld).invert();
      const points: number[] = [];
      const meshMatrix = new Matrix4();
      const instanceMatrix = new Matrix4();
      group.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const edges = new EdgesGeometry(mesh.geometry);
        const position = edges.getAttribute("position");
        if (position) {
          const instanced = (mesh as InstancedMesh).isInstancedMesh;
          const count = instanced ? (mesh as InstancedMesh).count : 1;
          for (let k = 0; k < count; k++) {
            if (instanced) {
              (mesh as InstancedMesh).getMatrixAt(k, instanceMatrix);
              meshMatrix.copy(toLocal).multiply(mesh.matrixWorld).multiply(instanceMatrix);
            } else {
              meshMatrix.copy(toLocal).multiply(mesh.matrixWorld);
            }
            for (let i = 0; i < position.count; i++) {
              points.push(
                ...apply(meshMatrix, [position.getX(i), position.getY(i), position.getZ(i)])
              );
            }
          }
        }
        edges.dispose();
      });
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
      setLines(new LineSegments(geometry, material));
    };
    raf = requestAnimationFrame(build);
    return () => cancelAnimationFrame(raf);
  }, [scene, target, material]);

  return lines ? <primitive object={lines} /> : null;
}

/** One point through a 4×4, without allocating a Vector3 per vertex. */
function apply(m: Matrix4, p: number[]): number[] {
  const e = m.elements;
  const [x, y, z] = p;
  const w = e[3] * x + e[7] * y + e[11] * z + e[15] || 1;
  return [
    (e[0] * x + e[4] * y + e[8] * z + e[12]) / w,
    (e[1] * x + e[5] * y + e[9] * z + e[13]) / w,
    (e[2] * x + e[6] * y + e[10] * z + e[14]) / w
  ];
}
