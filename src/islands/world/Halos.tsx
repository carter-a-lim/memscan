import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace
} from "three";
import { surface } from "./canvas2d";
import { NEON, PLAZA, RAMP, mixHex } from "./manifest";
import { world } from "./state";

/**
 * Light as a thing in the frame, not a property of a material.
 *
 * The register is flat values and hard edges, which is exactly why an emitter
 * needs halation: with no shading gradient anywhere, a light only reads as
 * light if the air beside it is brighter than the air somewhere else. So one
 * radial falloff, additive, drawn twice — once as a billboard on every emitter
 * (halation) and once laid flat on the stone under it (splash). Two draw calls
 * for the whole plaza, because both are instanced batches.
 */

const CX = PLAZA.x;
const CZ = PLAZA.z;
const TOWER = { hx: 9.4, hz: 9.4, h: 194.4, podium: 6.2 };
const DECK = 0.42;
const PARK_IN = 18.8;
const ROAD_OUT = 45.5;
const BLVD = 4.7;

function useHalo() {
  return useMemo(() => {
    const size = 128;
    const buffer = surface(size, size);
    if (!buffer) return new CanvasTexture();
    const { canvas, ctx } = buffer;
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.26, "rgba(255,255,255,0.58)");
    g.addColorStop(0.6, "rgba(255,255,255,0.13)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  }, []);
}

const haloMaterial = (tex: CanvasTexture, opacity: number) =>
  new MeshBasicMaterial({
    map: tex,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    opacity
  });

interface Emitter {
  x: number;
  y: number;
  z: number;
  color: string;
  size: number;
  /** 0..1, how hard it blooms. Street lamps are 0.5, a screen is 1. */
  power: number;
}

/** Every emitter in the plaza worth a halo, in one list. */
function spots(): Emitter[] {
  const out: Emitter[] = [];
  const face = TOWER.hx + 1.2;
  // The two screens: the brightest things in the frame.
  out.push({ x: CX, y: DECK + 30, z: CZ + face, color: NEON.cyan, size: 30, power: 1 });
  out.push({ x: CX, y: DECK + 92, z: CZ + face, color: NEON.magenta, size: 26, power: 0.9 });
  // The blade, and the crown band the haze catches.
  out.push({ x: CX + 2.2, y: DECK + TOWER.podium + 30, z: CZ + TOWER.hz + 1.6, color: NEON.acid, size: 11, power: 0.8 });
  out.push({ x: CX, y: DECK + TOWER.h - 8, z: CZ + face, color: NEON.magenta, size: 40, power: 0.7 });
  out.push({ x: CX + 13, y: DECK + TOWER.h - 8, z: CZ + face, color: NEON.magenta, size: 20, power: 0.5 });
  out.push({ x: CX - 13, y: DECK + TOWER.h - 8, z: CZ + face, color: NEON.magenta, size: 20, power: 0.5 });
  // The park's light columns, and the ring's lamps.
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    out.push({
      x: CX + Math.cos(a) * (PARK_IN + 1.6),
      y: DECK + 3.9,
      z: CZ + Math.sin(a) * (PARK_IN + 1.6),
      color: NEON.cyan,
      size: 5,
      power: 0.55
    });
  }
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    out.push({
      x: CX + Math.cos(a) * (ROAD_OUT - 0.6),
      y: DECK + 2.7,
      z: CZ + Math.sin(a) * (ROAD_OUT - 0.6),
      color: NEON.sodium,
      size: 3.6,
      power: 0.5
    });
  }
  // The checkpoint gates, and the avenue's masts so the road reads lit.
  for (const deg of [0, 90, 180, 270]) {
    const a = (deg * Math.PI) / 180;
    out.push({
      x: CX + Math.cos(a) * (ROAD_OUT + 1),
      y: DECK + 4.3,
      z: CZ + Math.sin(a) * (ROAD_OUT + 1),
      color: NEON.paper,
      size: 6,
      power: 0.6
    });
  }
  for (let r = ROAD_OUT + 9; r < 220; r += 14.8) {
    for (const side of [-1, 1]) {
      out.push({ x: CX + side * (BLVD + 0.7), y: DECK + 3.3, z: CZ + r, color: NEON.sodium, size: 3.2, power: 0.45 });
    }
  }
  return out;
}

/** The four brightest emitters in the plaza, in one list, for whoever needs
 *  to know where the light is: the rain reads them to catch light, the halos
 *  read the whole set. */
export const LIT_SPOTS = spots().slice(0, 4);

/** Halation: a billboard per emitter, always facing the camera. */
export function Halos() {
  const tex = useHalo();
  const list = useMemo(spots, []);
  const mesh = useMemo(() => {
    const m = new InstancedMesh(new PlaneGeometry(1, 1), haloMaterial(tex, 0.34), list.length);
    m.frustumCulled = false;
    m.renderOrder = 4;
    return m;
  }, [tex, list.length]);
  const dummy = useMemo(() => new Object3D(), []);
  const ink = useMemo(() => new Color(), []);
  useMemo(() => {
    const m = mesh.instanceColor ? mesh : mesh;
    list.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(spot.size * 0.55);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      // Halation is light, not dye: pulling each emitter's colour most of the
      // way to paper keeps the bloom while stopping it tinting the masses it
      // crosses — a mass face that gains chroma is the gate failure, not the cue.
      mesh.setColorAt(i, ink.set(mixHex(spot.color, NEON.paper, 0.6)).multiplyScalar(spot.power * 0.8));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [mesh, list, dummy, ink]);
  useFrame((state) => {
    const cam = state.camera.position;
    list.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.lookAt(cam);
      dummy.scale.setScalar(spot.size * 0.55);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

/** Splash: the same light laid flat, which is what the wet stone is made of. */
export function Splash() {
  const tex = useHalo();
  const list = useMemo(() => {
    const out: Array<{ x: number; z: number; w: number; d: number; color: string; power: number }> = [];
    out.push({ x: CX, z: CZ + 16, w: 40, d: 30, color: NEON.cyan, power: 0.5 });
    out.push({ x: CX + 3, z: CZ + 11, w: 30, d: 22, color: NEON.magenta, power: 0.45 });
    for (const a of [0.4, 2.1, 3.6, 5.2]) {
      out.push({
        x: CX + Math.cos(a) * (PARK_IN + 3),
        z: CZ + Math.sin(a) * (PARK_IN + 3),
        w: 16,
        d: 16,
        color: NEON.sodium,
        power: 0.4
      });
    }
    for (let r = ROAD_OUT + 6; r < 200; r += 24) {
      out.push({ x: CX, z: CZ + r, w: 13, d: 22, color: NEON.sodium, power: 0.34 });
      out.push({ x: CX + 3.6, z: CZ + r + 8, w: 6, d: 13, color: NEON.cyan, power: 0.3 });
      out.push({ x: CX - 3.6, z: CZ + r + 15, w: 5, d: 11, color: NEON.magenta, power: 0.24 });
    }
    return out;
  }, []);
  const mesh = useMemo(() => {
    const m = new InstancedMesh(new PlaneGeometry(1, 1), haloMaterial(tex, 0.34), list.length);
    m.frustumCulled = false;
    m.renderOrder = 3;
    const dummy = new Object3D();
    const ink = new Color();
    list.forEach((spot, i) => {
      dummy.position.set(spot.x, DECK + 0.11, spot.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(spot.w, spot.d, 1);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, ink.set(spot.color).multiplyScalar(spot.power));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    return m;
  }, [tex, list]);
  return <primitive object={mesh} />;
}

/**
 * Splash on the walls: the same light, standing up.
 *
 * A lamp that warms only the pavement looks pasted on, because the wall beside
 * it is a metre away and the light is not reaching it. These are upright
 * additive quads on the avenue's two walls — sodium at the kerb height, the
 * screens' cyan and magenta higher up near the ring — so the corridor is lit by
 * the same emitters as the road.
 */
export function WallWash() {
  const tex = useHalo();
  const list = useMemo(() => {
    const out: Array<{ x: number; y: number; z: number; w: number; h: number; color: string; power: number; ry: number }> = [];
    for (let z = PLAZA.z + 74; z < PLAZA.z + 250; z += 15) {
      for (const side of [-1, 1]) {
        out.push({
          x: CX + side * (BLVD + 1.4),
          y: DECK + 3.4,
          z,
          w: 9,
          h: 7,
          color: NEON.sodium,
          power: 0.3,
          ry: side * (Math.PI / 2)
        });
        const near = z > PLAZA.z + 150;
        out.push({
          x: CX + side * (BLVD + 1.4),
          y: DECK + 10,
          z: z + 6,
          w: 7,
          h: 9,
          color: near ? NEON.cyan : NEON.magenta,
          power: near ? 0.26 : 0.2,
          ry: side * (Math.PI / 2)
        });
        if (near) {
          out.push({
            x: CX + side * (BLVD + 1.4),
            y: DECK + 17,
            z: z + 2,
            w: 6,
            h: 10,
            color: NEON.magenta,
            power: 0.22,
            ry: side * (Math.PI / 2)
          });
        }
      }
    }
    return out;
  }, []);
  const mesh = useMemo(() => {
    const m = new InstancedMesh(new PlaneGeometry(1, 1), haloMaterial(tex, 0.34), list.length);
    m.frustumCulled = false;
    m.renderOrder = 4;
    const dummy = new Object3D();
    const ink = new Color();
    list.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, spot.ry, 0);
      dummy.scale.set(spot.w, spot.h, 1);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, ink.set(spot.color).multiplyScalar(spot.power));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    return m;
  }, [tex, list]);
  return <primitive object={mesh} />;
}

/**
 * The landmark's own bloom, at range only.
 *
 * At two kilometres a screen is a sub-pixel and the plaza is a lit patch in a
 * field of lit patches, which is why the establishing shot reads as confetti.
 * A district that bright does bloom in the haze, so at orbit — and only at
 * orbit — the monolith and its ring carry three wide, very soft halos. They are
 * off by three hundred metres up, where the thing is close enough to read.
 */
export function Landmark() {
  const tex = useHalo();
  const list = useMemo(() => {
    const spots: { x: number; y: number; z: number; color: string; size: number; power: number }[] = [
      { x: CX, y: DECK + 120, z: CZ, color: NEON.cyan, size: 190, power: 0.5 },
      { x: CX, y: DECK + 10, z: CZ, color: NEON.sodium, size: 150, power: 0.55 },
      { x: CX, y: DECK + TOWER.h - 12, z: CZ, color: NEON.magenta, size: 120, power: 0.4 }
    ];
    // The ring's own edge. At two kilometres the plaza is ninety pixels wide
    // and its painted kerb is a fifth of a pixel, so the circle that holds the
    // monument has no edge at all and the district reads as one more lit patch
    // in the sprawl. The lit ring is drawn in the air instead, at the radius of
    // the ring towers, so the square reads as a circle from orbit; it is off
    // below nine hundred metres, where the paving carries the edge itself.
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      spots.push({
        x: CX + Math.cos(a) * PLAZA.ring,
        y: DECK + 3,
        z: CZ + Math.sin(a) * PLAZA.ring,
        color: i % 3 === 0 ? NEON.paper : NEON.sodium,
        size: 34,
        power: 0.16
      });
    }
    return spots;
  }, []);
  const mesh = useMemo(() => {
    const m = new InstancedMesh(new PlaneGeometry(1, 1), haloMaterial(tex, 0.2), list.length);
    m.frustumCulled = false;
    m.renderOrder = 5;
    const dummy = new Object3D();
    const ink = new Color();
    list.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.scale.setScalar(spot.size);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, ink.set(spot.color).multiplyScalar(spot.power));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    return m;
  }, [tex, list]);
  const dummy = useMemo(() => new Object3D(), []);
  const ref = useRef<InstancedMesh | null>(null);
  useFrame((state) => {
    const on = world.alt > 900;
    mesh.visible = on;
    if (!on) return;
    const cam = state.camera.position;
    list.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.lookAt(cam);
      dummy.scale.setScalar(spot.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive ref={ref} object={mesh} />;
}

/** A rim of the screen's own colour on the edge where wall meets light. */
export function useScreenRim() {
  return useMemo(() => new Color(RAMP.K0.base), []);
}
