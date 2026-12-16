import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, Group, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { NEON } from "./manifest";
import { world } from "./state";

/**
 * The traffic: light trails on the street grid, in both directions, moving.
 *
 * At night the roads are the only thing in the frame that is *going*
 * somewhere, and from orbit the trails are what make the grid read as a city
 * rather than as a diagram of one. A trail is a long thin box, not a sprite:
 * the register has no glow, so the motion is carried by sodium on one side and
 * hot red on the other.
 *
 * Positions are derived from one clock and wrapped per lane, so the pass is a
 * single draw call and costs nothing per frame but the matrix write.
 */

const LANES_X = 10;
const LANES_Z = 12;
const PER_LANE = 5;
/** Metres along a lane before it wraps, and the lane pitch the blocks use. */
const PITCH = 56;
const RUN = 1400;
const SPEED = 26;

export function Traffic() {
  const group = useRef<Group | null>(null);

  const built = useMemo(() => {
    const material = new MeshBasicMaterial({ toneMapped: false, fog: true });
    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, (LANES_X + LANES_Z + 2) * PER_LANE);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(35048);
    return { mesh };
  }, []);

  // One lane record per direction: which axis it runs on, where it sits across.
  const lanes = useMemo(() => {
    const out: { axis: "x" | "z"; at: number; dir: 1 | -1; off: number; y: number }[] = [];
    for (let i = 0; i < LANES_X; i += 1) {
      const at = (i - (LANES_X - 1) / 2) * PITCH + PITCH / 2;
      out.push({ axis: "z", at, dir: i % 2 ? 1 : -1, off: 2.4, y: 0.7 });
    }
    for (let i = 0; i < LANES_Z; i += 1) {
      const at = 30 - i * PITCH;
      out.push({ axis: "x", at, dir: i % 2 ? -1 : 1, off: 2.4, y: 0.7 });
    }
    // The elevated deck carries its own lanes: from above, the deck is the one
    // line of traffic the eye can follow across the whole frame.
    out.push({ axis: "x", at: -72, dir: 1, off: 3.2, y: 8.9 });
    out.push({ axis: "x", at: -72, dir: -1, off: 3.2, y: 8.9 });
    return out;
  }, []);

  useFrame((state) => {
    if (group.current) group.current.position.y = -world.alt;
    const t = state.clock.elapsedTime;
    const dummy = new Object3D();
    const colour = new Color();
    let n = 0;
    for (const lane of lanes) {
      for (let k = 0; k < PER_LANE; k += 1) {
        const phase = ((k / PER_LANE) * RUN + t * SPEED * lane.dir + k * 37) % RUN;
        const along = (phase < 0 ? phase + RUN : phase) - RUN / 2;
        const len = 16 + ((k * 7 + Math.abs(lane.at)) % 13);
        dummy.position.set(
          lane.axis === "z" ? lane.at + lane.off * lane.dir : along,
          lane.y,
          lane.axis === "z" ? along : lane.at + lane.off * lane.dir
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(
          lane.axis === "z" ? 0.7 : len,
          0.22,
          lane.axis === "z" ? len : 0.7
        );
        dummy.updateMatrix();
        built.mesh.setMatrixAt(n, dummy.matrix);
        built.mesh.setColorAt(n, colour.set(lane.dir > 0 ? NEON.sodium : NEON.magenta));
        n += 1;
      }
    }
    built.mesh.instanceMatrix.needsUpdate = true;
    if (built.mesh.instanceColor) built.mesh.instanceColor.needsUpdate = true;
  });

  return (
    <group ref={group}>
      <primitive object={built.mesh} />
    </group>
  );
}
