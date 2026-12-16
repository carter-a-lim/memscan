/**
 * The roof's near field: the furniture the lens passes, not the roof's decor.
 *
 * The run was proved parallax-poor, not slow. Every large object on this deck —
 * the plant box at z 22, the mast base at z 34 — sits 80 m behind where he
 * starts, so across 21.8 m of travel the only discrete thing ahead is the
 * parapet at 26.5 m, which the lens never reaches, and the only surface with
 * near-field flow is the deck under him at 1.65 m, which is a featureless mass.
 * This file puts something in that gap: ducts and vents within 4–8 m of his
 * line, a stair head and a mast on the other side, and pipe runs crossing
 * overhead so the top of the frame moves too.
 *
 * It also answers the second half of the same note. A 90° pan has to land on
 * something: at ±90° from his line this deck was empty sky, which reads as a
 * camera fault however well the curve is eased. Both glances now end on a mass
 * a few metres away — the duct run and its vents to his left, the stair head
 * and the mast to his right.
 *
 * Authored in cutscene metres. One instanced call per family, so the whole set
 * is four draw calls on the station that already carries the most. Nothing is
 * placed inside his lane (x −6.5 .. +1.5), which is the corridor he runs and the
 * camera travels.
 */

import { useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, InstancedMesh, Object3D, type Material } from "three";
import { NEON } from "../manifest";
import { mass, emitter } from "./kit";

/** Unit box, scaled per instance: one geometry holds every prop of a family. */
const UNIT = new BoxGeometry(1, 1, 1);
const BIG = mass("L4");
const SMALL = mass("L3");
const WARM = emitter(NEON.sodium);
const COOL = emitter(NEON.cyan);

interface Prop {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  ry?: number;
}

/** Deterministic variation: the same roof on every visit and every capture. */
const rnd = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;

const Z0 = 94;
const Z1 = 140.2;
const ZC = (Z0 + Z1) / 2;

/** His left: the duct run, its vents and junction boxes, and a low kerb wall. */
const LEFT_BIG: Prop[] = (() => {
  const out: Prop[] = [];
  out.push({ x: -9.6, y: 0.45, z: ZC, w: 1.5, h: 0.9, d: Z1 - Z0 });
  out.push({ x: -6.6, y: 0.26, z: ZC, w: 0.5, h: 0.52, d: Z1 - Z0 });
  for (let i = 0; i < 8; i += 1) {
    const h = 1.7 + rnd(i + 2) * 1.1;
    // 3.4 m off his line, measured: at 5.5 m/s that is 58 deg/s of angular flow,
    // ~1050 px/s at this lens, against the 52-60 px/s the deck's edge strips
    // carried before there was anything here to pass.
    out.push({ x: -7.4 - rnd(i + 5) * 0.4, y: h / 2, z: 100 + i * 5.2, w: 1.2, h, d: 1.2 });
  }
  return out;
})();

/**
 * The right side's near band, 5.9 m off his line and lower than the vents: five
 * short cabinets and a kiosk, so the other half of the frame has something with
 * vertical extent crossing it. Both outer thirds move now, which is what the
 * measurement asked for — nine of eighteen cells were under 100 px/s and every
 * one of the six that carried motion was the flat deck 1.63 m below the lens.
 */
const RIGHT_NEAR: Prop[] = (() => {
  const out: Prop[] = [];
  for (let i = 0; i < 6; i += 1) {
    const h = 0.9 + rnd(i + 9) * 0.8;
    out.push({ x: 1.9 + rnd(i + 3) * 0.3, y: h / 2, z: 102 + i * 5.4, w: 0.9, h, d: 0.9 });
  }
  out.push({ x: 2.1, y: 1.1, z: 133.5, w: 1.4, h: 2.2, d: 1.4 });
  return out;
})();

const LEFT_SMALL: Prop[] = (() => {
  const out: Prop[] = [];
  out.push({ x: -11.9, y: 1.85, z: (Z0 + 8 + Z1) / 2, w: 0.62, h: 0.62, d: Z1 - Z0 - 8 });
  for (let i = 0; i < 8; i += 1) {
    const h = 1.7 + rnd(i + 2) * 1.1;
    out.push({ x: -7.4, y: h + 0.55, z: 100 + i * 5.2, w: 0.24, h: 1.1, d: 0.24 });
  }
  for (let i = 0; i < 5; i += 1) {
    out.push({ x: -10.4, y: 1.05, z: 105 + i * 7.4, w: 0.55, h: 0.42, d: 0.8 });
  }
  return out;
})();

/** His right: the stair head, a mast with its guys, three plant boxes. */
const RIGHT_BIG: Prop[] = (() => {
  const out: Prop[] = [];
  out.push({ x: 7.6, y: 1.45, z: 128, w: 3.6, h: 2.9, d: 3.2 });
  out.push({ x: 7.6, y: 3.05, z: 128, w: 4.0, h: 0.24, d: 3.6 });
  out.push({ x: 5.95, y: 0.95, z: 128, w: 0.5, h: 1.9, d: 1.1 });
  for (let i = 0; i < 3; i += 1) {
    out.push({ x: 6.1, y: 0.55, z: 107 + i * 8.5, w: 2.3, h: 1.1, d: 1.6 });
  }
  out.push({ x: 6.4, y: 0.35, z: 136.4, w: 1.5, h: 0.7, d: 1.5 });
  // The right glance's target. Ray-cast against the authored set, the +90° frame
  // was 41 % sky: the district east of the avenue tops out below a 170 m deck, so
  // a full 90° right had nothing to land on. This is that something — 16 m dead
  // right of the second hold, top at 21.5°, 9 % of frame.
  out.push({ x: 12, y: 4, z: 132.5, w: 3.4, h: 8, d: 3.4 });
  out.push({ x: 8.9, y: 0.9, z: 133.2, w: 1.1, h: 1.8, d: 1.1 });
  return out;
})();

const RIGHT_SMALL: Prop[] = (() => {
  const out: Prop[] = [];
  out.push({ x: 10.4, y: 3.4, z: 117.5, w: 0.3, h: 6.8, d: 0.3 });
  out.push({ x: 10.4, y: 6.9, z: 117.5, w: 1.5, h: 0.14, d: 0.14 });
  for (const [dz, ry] of [
    [-3.4, 0.42],
    [3.4, -0.42]
  ] as const) {
    out.push({ x: 10.4, y: 3.2, z: 117.5 + dz, w: 0.06, h: 6.4, d: 0.06, ry });
  }
  for (let i = 0; i < 3; i += 1) {
    out.push({ x: 6.1, y: 1.14, z: 107 + i * 8.5, w: 2.0, h: 0.12, d: 1.3 });
  }
  return out;
})();

/**
 * Overhead: pipe runs crossing the corridor above his eye. They pass the top of
 * the frame at 5.5 m/s, which is the one cue a forward move gives up there.
 */
const OVERHEAD: Prop[] = (() => {
  const out: Prop[] = [];
  for (const [z, y, s] of [
    [104.5, 3.5, 0.26],
    [111.2, 3.15, 0.34],
    [121.5, 3.7, 0.22],
    [134.6, 3.25, 0.3]
  ] as const) {
    out.push({ x: -2.2, y, z, w: 17, h: s, d: s });
  }
  for (const z of [107.8, 128.1]) {
    out.push({ x: -2.2, y: 3.35, z, w: 0.5, h: 0.16, d: 3.4 });
  }
  return out;
})();

/** The lit marks: duct trim, vent LEDs, the mast lamp. */
const WARM_MARKS: Prop[] = (() => {
  const out: Prop[] = [];
  out.push({ x: -9.6, y: 0.93, z: ZC, w: 1.2, h: 0.06, d: Z1 - Z0 });
  for (let i = 0; i < 8; i += 1) {
    out.push({ x: -7.4, y: 0.62, z: 100 + i * 5.2, w: 0.9, h: 0.05, d: 1.0 });
  }
  for (let i = 0; i < 6; i += 1) {
    out.push({ x: 1.9, y: 0.45, z: 102 + i * 5.4, w: 0.62, h: 0.04, d: 0.62 });
  }
  out.push({ x: 5.94, y: 1.9, z: 127.4, w: 0.7, h: 0.05, d: 0.5 });
  out.push({ x: 10.4, y: 6.6, z: 117.5, w: 0.22, h: 0.22, d: 0.22 });
  out.push({ x: 10.34, y: 3.2, z: 132.5, w: 0.3, h: 1.6, d: 3.3 });
  return out;
})();

const COOL_MARKS: Prop[] = (() => {
  const out: Prop[] = [];
  out.push({ x: 5.94, y: 0.1, z: 128, w: 1.05, h: 0.04, d: 1.05 });
  out.push({ x: 7.6, y: 2.96, z: 128, w: 3.62, h: 0.04, d: 0.06 });
  out.push({ x: -11.9, y: 2.18, z: (Z0 + 8 + Z1) / 2, w: 0.5, h: 0.04, d: Z1 - Z0 - 8 });
  return out;
})();

function Family({ items, material, name }: { items: Prop[]; material: Material; name: string }) {
  const ref = useRef<InstancedMesh | null>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    items.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.ry ?? 0, 0);
      dummy.scale.set(p.w, p.h, p.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [items]);
  return <instancedMesh ref={ref} name={name} args={[UNIT, material, items.length]} frustumCulled={false} />;
}

export function RoofDetail() {
  const big = useMemo(() => [...LEFT_BIG, ...RIGHT_BIG], []);
  const small = useMemo(() => [...LEFT_SMALL, ...RIGHT_SMALL, ...OVERHEAD, ...RIGHT_NEAR], []);
  return (
    <group name="cutscene-roof-detail">
      <Family items={big} material={BIG} name="roof-detail-big" />
      <Family items={small} material={SMALL} name="roof-detail-small" />
      <Family items={WARM_MARKS} material={WARM} name="roof-detail-warm" />
      <Family items={COOL_MARKS} material={COOL} name="roof-detail-cool" />
    </group>
  );
}
