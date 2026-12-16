import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry
} from "three";
import { NEON, PLAZA } from "./manifest";

/**
 * Light that moves, in four draw calls.
 *
 * Three AVs work their lanes around the monolith: a body, a headlight spread, the
 * pool it throws on the stone ahead of it, and a marker blinking on the tail. In
 * a still, a frame with nothing moving in it reads as a backdrop; these are the
 * only things in the plaza that are somewhere else at the next breath.
 *
 * Built imperatively and added to the scene — the reconciler has now cost this
 * scene two meshes that carried correct transforms and materials and drew
 * nothing — and instanced, because five objects a lane was thirteen draw calls
 * and the fps floor is 60.
 */

const CX = PLAZA.x;
const CZ = PLAZA.z;
const DECK = 0.42;

interface Av {
  radius: number;
  speed: number;
  phase: number;
  height: number;
  ink: string;
}

const LANES: Av[] = [
  { radius: 22, speed: 0.13, phase: 0.4, height: 12.4, ink: NEON.paper },
  { radius: 30, speed: -0.09, phase: 2.6, height: 18.2, ink: NEON.cyan },
  { radius: 38, speed: 0.06, phase: 4.4, height: 23.6, ink: NEON.paper }
];

export function Avs() {
  const scene = useThree((s) => s.scene);

  const built = useMemo(() => {
    const ink = new Color();
    const make = (geo: ConstructorParameters<typeof InstancedMesh>[0], mat: MeshBasicMaterial, n: number) => {
      const m = new InstancedMesh(geo, mat, n);
      m.frustumCulled = false;
      return m;
    };

    const bodies = make(
      new BoxGeometry(1.5, 0.42, 3.4),
      new MeshBasicMaterial({ toneMapped: false, fog: false }),
      LANES.length
    );
    bodies.renderOrder = 4;
    const wings = make(
      new BoxGeometry(3.2, 0.12, 0.9),
      new MeshBasicMaterial({ color: new Color("#1A1F3C"), toneMapped: false }),
      LANES.length
    );
    const cones = make(
      new ConeGeometry(0.85, 4.6, 10, 1, true),
      new MeshBasicMaterial({
        transparent: true,
        opacity: 0.2,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        fog: false
      }),
      LANES.length
    );
    cones.renderOrder = 5;
    const pools = make(
      new PlaneGeometry(2.6, 5.6),
      new MeshBasicMaterial({
        transparent: true,
        opacity: 0.16,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false
      }),
      LANES.length
    );
    pools.renderOrder = 4;
    const markers = make(
      new BoxGeometry(0.32, 0.32, 0.32),
      new MeshBasicMaterial({ color: new Color(NEON.magenta), toneMapped: false, fog: false }),
      LANES.length
    );
    markers.renderOrder = 5;

    LANES.forEach((lane, i) => {
      ink.set(lane.ink);
      bodies.setColorAt(i, ink);
      cones.setColorAt(i, ink);
      pools.setColorAt(i, ink);
    });
    [bodies, wings, cones, pools, markers].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });

    return { bodies, wings, cones, pools, markers };
  }, []);

  useEffect(() => {
    const all = [built.bodies, built.wings, built.cones, built.pools, built.markers];
    all.forEach((m) => scene.add(m));
    return () => all.forEach((m) => scene.remove(m));
  }, [built, scene]);

  const body = useMemo(() => new Object3D(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    LANES.forEach((lane, i) => {
      const a = t * lane.speed + lane.phase;
      const x = CX + Math.cos(a) * lane.radius;
      const z = CZ + Math.sin(a) * lane.radius;
      const yaw = -a + (lane.speed > 0 ? -Math.PI / 2 : Math.PI / 2);
      // The lane's tangent, so the body faces the way it is going.
      const fx = -Math.sin(a) * Math.sign(lane.speed || 1);
      const fz = Math.cos(a) * Math.sign(lane.speed || 1);

      body.position.set(x, DECK + lane.height, z);
      body.rotation.set(0, yaw, 0);
      body.scale.set(1, 1, 1);
      body.updateMatrix();
      built.bodies.setMatrixAt(i, body.matrix);

      body.position.set(x, DECK + lane.height - 0.1, z);
      body.updateMatrix();
      built.wings.setMatrixAt(i, body.matrix);

      // The headlight spread: wide end forward, axis laid along the lane.
      body.position.set(x + fx * 2.6, DECK + lane.height - 0.25, z + fz * 2.6);
      body.rotation.set(Math.PI / 2, yaw, 0, "YXZ");
      body.updateMatrix();
      built.cones.setMatrixAt(i, body.matrix);

      body.position.set(x + fx * 4.6, DECK + lane.height - 0.5, z + fz * 4.6);
      body.rotation.set(-Math.PI / 2, 0, yaw, "YXZ");
      body.updateMatrix();
      built.pools.setMatrixAt(i, body.matrix);

      // One blinking light reads as a fault; three out of step read as traffic.
      const blink = Math.floor(t * 1.7 + i * 0.9) % 2 === 0;
      body.position.set(x - fx * 1.9, DECK + lane.height + 0.34, z - fz * 1.9);
      body.rotation.set(0, yaw, 0);
      body.scale.setScalar(blink ? 1 : 0.001);
      body.updateMatrix();
      built.markers.setMatrixAt(i, body.matrix);
      body.scale.set(1, 1, 1);
    });
    [built.bodies, built.wings, built.cones, built.pools, built.markers].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
    });
  });

  return null;
}
