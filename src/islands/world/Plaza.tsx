import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  SRGBColorSpace,
  Vector3
} from "three";
import { Batched, plate, type Box } from "./batch";
import { massMaterial } from "./toon";
import { NEON, PLAZA, RAMP, VALUES, mixHex } from "./manifest";

/**
 * Memorial Park and Corpo Plaza: the ring the descent lands in.
 *
 * This is the place type from the map, not an invention. A ring park around a
 * central headquarters, a ring road outside that, two boulevards crossing it,
 * five corporate towers on the ring on fortified plinths, AV lanes above and an
 * elevated line through. All of it is measured off the real place in metres and
 * converted at ALT_SCALE, so the plaza is 450 m across and the tower is the only
 * thing in it taller than 400 m.
 *
 * The register is unchanged: values abut, nothing blends, every bright thing is
 * an emitter, and wet stone is long thin smears of the lights above it.
 *
 * Everything here is in units; metres are in the comments.
 */

const CX = PLAZA.x;
const CZ = PLAZA.z;

/** Memorial Park: a 60 m green band from 60 to 120 m out. */
const PARK_IN = 18.8;
const PARK_OUT = 37.6;
/** The ring road: 120-145 m, four lanes a side. */
const ROAD_OUT = 45.5;
/** The five corporate towers stand on the ring at 190 m. */
const HQ_R = 60;
/** The central tower: 60 x 60 m on a raised podium, 600 m. */
/**
   * 620 m and 140 floors: the tallest thing in the city, on a 20 m podium. The
   * deck is 0.4 units thick and sits at 0.2, so the camera at the 2 m station
   * (eye 0.7) stands above the stone rather than inside it.
   */
const TOWER = { hx: 9.4, hz: 9.4, h: 194.4, podium: 6.2 };
const DECK = 0.42;
/** The boulevards, 30 m wide. */
const BLVD = 4.7;

type V3 = [number, number, number];

interface Geo {
  pos: number[];
  col: number[];
}

const _c = new Color();

function push(out: Geo, a: V3, b: V3, c: V3, d: V3, hex: string) {
  _c.set(hex);
  out.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < 6; i += 1) out.col.push(_c.r, _c.g, _c.b);
}

/** A flat annulus in the ground plane. */
function annulus(out: Geo, r0: number, r1: number, hex: string, y = 0.03) {
  const seg = 96;
  for (let i = 0; i < seg; i += 1) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    push(
      out,
      [CX + Math.cos(a0) * r0, y, CZ + Math.sin(a0) * r0],
      [CX + Math.cos(a0) * r1, y, CZ + Math.sin(a0) * r1],
      [CX + Math.cos(a1) * r1, y, CZ + Math.sin(a1) * r1],
      [CX + Math.cos(a1) * r0, y, CZ + Math.sin(a1) * r0],
      hex
    );
  }
}

function wedge(out: Geo, r0: number, r1: number, a0: number, a1: number, hex: string, y = 0.03) {
  push(
    out,
    [CX + Math.cos(a0) * r0, y, CZ + Math.sin(a0) * r0],
    [CX + Math.cos(a0) * r1, y, CZ + Math.sin(a0) * r1],
    [CX + Math.cos(a1) * r1, y, CZ + Math.sin(a1) * r1],
    [CX + Math.cos(a1) * r0, y, CZ + Math.sin(a1) * r0],
    hex
  );
}

function rect(out: Geo, x0: number, x1: number, z0: number, z1: number, y: number, hex: string) {
  push(out, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], hex);
}

/** A square prism between two points: light columns, masts, the viaduct. */
function bar(out: Geo, a: V3, b: V3, w: number, hex: string) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  let px = -uy;
  let py = ux;
  let pz = 0;
  if (Math.abs(uz) > 0.9) {
    px = 1;
    py = 0;
    pz = 0;
  }
  const pl = Math.hypot(px, py, pz) || 1;
  px /= pl;
  py /= pl;
  pz /= pl;
  const qx = uy * pz - uz * py;
  const qy = uz * px - ux * pz;
  const qz = ux * py - uy * px;
  const h = w / 2;
  const corners = (t: number): V3[] => {
    const cx = a[0] + dx * t;
    const cy = a[1] + dy * t;
    const cz = a[2] + dz * t;
    return [
      [cx + (px + qx) * h, cy + (py + qy) * h, cz + (pz + qz) * h],
      [cx + (px - qx) * h, cy + (py - qy) * h, cz + (pz - qz) * h],
      [cx - (px + qx) * h, cy - (py + qy) * h, cz - (pz + qz) * h],
      [cx - (px - qx) * h, cy - (py - qy) * h, cz - (pz - qz) * h]
    ];
  };
  const c0 = corners(0);
  const c1 = corners(1);
  for (let i = 0; i < 4; i += 1) push(out, c0[i], c0[(i + 1) % 4], c1[(i + 1) % 4], c1[i], hex);
}

/** A flat rectangle facing the camera, with optional rows of raster content. */
function panel(out: Geo, x: number, y: number, z: number, w: number, h: number, hex: string, cells = 0) {
  if (cells <= 0) {
    push(out, [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], hex);
    return;
  }
  const rows = cells;
  for (let r = 0; r < rows; r += 1) {
    const y0 = y - h / 2 + (h / rows) * r + 0.05;
    const y1 = y - h / 2 + (h / rows) * (r + 1) - 0.05;
    const ww = w * (0.4 + 0.55 * (((r * 37) % 7) / 7));
    const xx = x + (w - ww) * (((r * 13) % 5) / 5 - 0.5) * 0.5;
    push(out, [xx - ww / 2, y0, z], [xx + ww / 2, y0, z], [xx + ww / 2, y1, z], [xx - ww / 2, y1, z], hex);
  }
}

const geometry = (m: Geo) => {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(m.pos), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(m.col), 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
};

/**
 * The ground: the park, the ring road, the boulevards, the podium apron.
 *
 * Two values do the whole thing at this distance — the drawn surfaces abut, so
 * the circle reads as a park inside a road inside a plaza rather than as a
 * painted ring.
 */
function ground(): Geo {
  const out: Geo = { pos: [], col: [] };
  // The apron under everything: the plaza's own paving, out to the ring road.
  annulus(out, 0, ROAD_OUT + 1, RAMP.K0.light, 0.02);
  // Memorial Park: the band itself, then its paths.
  annulus(out, PARK_IN, PARK_OUT, RAMP.L4.shade, 0.05);
  annulus(out, PARK_IN + 0.4, PARK_IN + 1.1, RAMP.L3.base, 0.06);
  annulus(out, PARK_OUT - 1.1, PARK_OUT - 0.4, RAMP.L3.base, 0.06);
  // Radial paths through the green, one at each boulevard bearing and one
  // between: the park is walked, and a walk is a line.
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    wedge(out, PARK_IN, PARK_OUT, a - 0.012, a + 0.012, RAMP.L3.light, 0.07);
  }
  // The ring road, and four lanes each way as dashed rings.
  annulus(out, PARK_OUT, ROAD_OUT, RAMP.K0.base, 0.04);
  for (let i = 0; i < 6; i += 1) {
    const r = PARK_OUT + 1.2 + i * 1.45;
    for (let k = 0; k < 48; k += 1) {
      const a = (k / 48) * Math.PI * 2;
      wedge(out, r, r + 0.35, a, a + 0.055, RAMP.L4.light, 0.05);
    }
  }
  annulus(out, (PARK_OUT + ROAD_OUT) / 2 - 0.18, (PARK_OUT + ROAD_OUT) / 2 + 0.18, RAMP.S1.light, 0.05);
  // The two boulevards crossing the whole plaza.
  for (const dir of [0, Math.PI / 2]) {
    const ca = Math.cos(dir);
    const sa = Math.sin(dir);
    const seg = 24;
    for (let i = 0; i < seg; i += 1) {
      const r0 = (i / seg) * (ROAD_OUT + 1);
      const r1 = ((i + 1) / seg) * (ROAD_OUT + 1);
      // a slab from -BLVD to +BLVD across the bearing
      push(
        out,
        [CX + ca * r0 - sa * BLVD, 0.055, CZ + sa * r0 + ca * BLVD],
        [CX + ca * r1 - sa * BLVD, 0.055, CZ + sa * r1 + ca * BLVD],
        [CX + ca * r1 + sa * BLVD, 0.055, CZ + sa * r1 - ca * BLVD],
        [CX + ca * r0 + sa * BLVD, 0.055, CZ + sa * r0 - ca * BLVD],
        RAMP.K0.base
      );
    }
  }
  return out;
}

/** Everything that emits: park lamps, lane lights, checkpoints, pads, smears. */
function lights(): Geo {
  const out: Geo = { pos: [], col: [] };
  // The park's edge lights: a sodium rung either side of the green.
  annulus(out, PARK_IN + 0.1, PARK_IN + 0.5, NEON.sodium, 0.09);
  annulus(out, PARK_OUT - 0.5, PARK_OUT - 0.1, NEON.paper, 0.09);
  // Light columns: eight, ten metres tall, at the inner edge.
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = CX + Math.cos(a) * (PARK_IN + 1.6);
    const z = CZ + Math.sin(a) * (PARK_IN + 1.6);
    bar(out, [x, 0.3, z], [x, 3.6, z], 0.5, NEON.paper);
    bar(out, [x, 3.6, z], [x, 3.9, z], 0.9, NEON.cyan);
  }
  // Streetlights around the ring road: lamp heads on the outer kerb.
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const x = CX + Math.cos(a) * (ROAD_OUT - 0.6);
    const z = CZ + Math.sin(a) * (ROAD_OUT - 0.6);
    bar(out, [x, 0.2, z], [x, 2.4, z], 0.22, RAMP.L4.light);
    bar(out, [x, 2.4, z], [x, 2.6, z], 0.7, NEON.sodium);
  }
  // The tower's podium edge, lit all the way round, and its corner lines.
  for (let i = 0; i < 4; i += 1) {
    const sx = i < 2 ? -1 : 1;
    const sz = i % 2 === 0 ? -1 : 1;
    bar(
      out,
      [CX + sx * (TOWER.hx + 0.6), 0.3, CZ + sz * (TOWER.hz + 0.6)],
      [CX + sx * (TOWER.hx + 0.6), TOWER.h - 12, CZ + sz * (TOWER.hz + 0.6)],
      0.4,
      NEON.magenta
    );
  }
  for (const y of [TOWER.podium, TOWER.h - 14]) {
    panel(out, CX, y, CZ + TOWER.hz + 0.5, TOWER.hx * 2 + 1.2, 0.5, NEON.paper);
  }
  // Wet stone: the lights above smeared toward the kerb, in three lengths.
  const inks = [NEON.paper, NEON.cyan, NEON.sodium, NEON.magenta];
  for (let i = 0; i < 40; i += 1) {
    const a = (i / 40) * Math.PI * 2;
    const ink = inks[i % inks.length];
    const len = 8 + ((i * 53) % 12);
    const w = 0.006 + ((i * 7) % 5) * 0.002;
    wedge(out, PARK_IN, PARK_IN + len * 0.5, a - w, a + w, mixHex(ink, RAMP.L3.light, 0.45), 0.08);
    wedge(out, PARK_IN + len * 0.5, PARK_OUT - 1, a - w * 0.8, a + w * 0.8, mixHex(ink, RAMP.L3.base, 0.7), 0.08);
  }
  // The boulevards' own light, running out of the plaza.
  for (const dir of [0, Math.PI / 2]) {
    const ca = Math.cos(dir);
    const sa = Math.sin(dir);
    for (let k = 0; k < 6; k += 1) {
      const r = PARK_OUT + k * 1.6;
      for (const side of [-1, 1]) {
        const w = 0.5;
        push(
          out,
          [CX + ca * r - sa * side * (BLVD - 0.4) - 0.2, 0.09, CZ + sa * r + ca * side * (BLVD - 0.4)],
          [CX + ca * (r + 1.1) - sa * side * (BLVD - 0.4) - 0.2, 0.09, CZ + sa * (r + 1.1) + ca * side * (BLVD - 0.4)],
          [CX + ca * (r + 1.1) - sa * side * (BLVD - 0.4) + 0.2, 0.09, CZ + sa * (r + 1.1) + ca * side * (BLVD - 0.4)],
          [CX + ca * r - sa * side * (BLVD - 0.4) + 0.2, 0.09, CZ + sa * r + ca * side * (BLVD - 0.4)],
          NEON.sodium
        );
        void w;
      }
    }
  }
  return out;
}

/** Opaque hardware: parapets, benches, plinths, checkpoints, the viaduct. */
function hardware(): Box[] {
  const out: Box[] = [];
  // The park's parapet: a low wall at the outer edge, in segments.
  for (let i = 0; i < 40; i += 1) {
    const a = (i / 40) * Math.PI * 2;
    out.push({
      x: CX + Math.cos(a) * (PARK_OUT + 0.3),
      y: 0.35,
      z: CZ + Math.sin(a) * (PARK_OUT + 0.3),
      w: 4.4,
      h: 0.7,
      d: 0.7,
      ry: -a,
      color: RAMP.L3.base
    });
  }
  // Memorial wall segments: three short walls standing in the green.
  for (const deg of [40, 160, 280]) {
    const a = (deg * Math.PI) / 180;
    out.push({
      x: CX + Math.cos(a) * (PARK_OUT - 3.2),
      y: 1.1,
      z: CZ + Math.sin(a) * (PARK_OUT - 3.2),
      w: 7.5,
      h: 2.2,
      d: 0.9,
      ry: -a,
      color: RAMP.L3.light
    });
    out.push({
      x: CX + Math.cos(a) * (PARK_OUT - 3.2),
      y: 2.3,
      z: CZ + Math.sin(a) * (PARK_OUT - 3.2),
      w: 7.5,
      h: 0.2,
      d: 1.1,
      ry: -a,
      color: NEON.cyan
    });
  }
  // The podium the central tower stands on.
  out.push({ x: CX, y: TOWER.podium / 2, z: CZ, w: TOWER.hx * 2 + 6, h: TOWER.podium, d: TOWER.hz * 2 + 6, color: RAMP.L3.base });
  out.push({ x: CX, y: TOWER.podium + 0.2, z: CZ + TOWER.hz + 3.2, w: TOWER.hx * 2 + 6, h: 0.4, d: 0.6, color: NEON.sodium });
  // Checkpoint gates where each boulevard enters the ring: two pylons and a
  // lintel, in the standard's own language.
  for (const deg of [0, 90, 180, 270]) {
    const a = (deg * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (const side of [-1, 1]) {
      out.push({
        x: CX + ca * (ROAD_OUT + 1) - sa * side * (BLVD + 0.6),
        y: 1.9,
        z: CZ + sa * (ROAD_OUT + 1) + ca * side * (BLVD + 0.6),
        w: 1.2,
        h: 3.8,
        d: 1.2,
        color: RAMP.L4.light
      });
    }
    out.push({
      x: CX + ca * (ROAD_OUT + 1),
      y: 4.1,
      z: CZ + sa * (ROAD_OUT + 1),
      w: BLVD * 2 + 3.4,
      h: 0.7,
      d: 0.9,
      ry: -a,
      color: RAMP.L4.base
    });
  }
  return out;
}

/** The five corporate towers on the ring: plinth, shaft, crown, landing pad. */
function hqTowers(): Box[] {
  const out: Box[] = [];
  const spec: Array<[number, number, number, number]> = [
    // bearing, height in units (metres / 3.19), footprint half-width, tone
    [18, 119, 9, 0],
    [90, 78, 7.5, 1],
    [162, 50, 6.5, 0],
    [234, 96, 8.5, 1],
    [306, 63, 7, 0]
  ];
  for (const [deg, h, hw, tone] of spec) {
    const a = (deg * Math.PI) / 180;
    const x = CX + Math.cos(a) * HQ_R;
    const z = CZ + Math.sin(a) * HQ_R;
    const mass = tone === 0 ? RAMP.L3.base : RAMP.L4.base;
    const lit = tone === 0 ? RAMP.L3.light : RAMP.L4.light;
    // fortified plinth
    out.push({ x, y: 1.4, z, w: hw * 2 + 4, h: 2.8, d: hw * 2 + 4, ry: -a, color: mass });
    // three stacked volumes with setbacks
    let y = 2.8;
    const shares = [0.46, 0.32, 0.22];
    for (let i = 0; i < 3; i += 1) {
      const hh = h * shares[i];
      const ww = hw * 2 * (1 - i * 0.16);
      out.push({ x, y: y + hh / 2, z, w: ww, h: hh, d: ww * 0.86, ry: -a, color: mass });
      out.push({ x, y: y + hh - 0.3, z, w: ww + 1, h: 0.5, d: ww * 0.86 + 1, ry: -a, color: lit });
      y += hh;
    }
    // lit crown band
    out.push({ x, y: y + 0.4, z, w: hw * 1.2, h: 0.7, d: hw * 1.1, ry: -a, color: NEON.sodium });
    // roof landing pad: a lit ring on the deck
    out.push({ x, y: y + 0.9, z, w: hw * 1.1, h: 0.25, d: hw * 1.0, ry: -a, color: RAMP.L3.shade });
    out.push({ x, y: y + 1.1, z, w: hw * 0.9, h: 0.12, d: hw * 0.14, ry: -a, color: NEON.paper });
    out.push({ x, y: y + 1.1, z, w: hw * 0.14, h: 0.12, d: hw * 0.8, ry: -a, color: NEON.paper });
  }
  return out;
}

/** The elevated line: a viaduct across the plaza at 20 m, with a station. */
function ncarts(out: Box[]) {
  const y = 6.3;
  const z = CZ - 62;
  for (let i = -3; i <= 3; i += 1) {
    out.push({ x: CX + i * 18, y: y / 2, z, w: 1.4, h: y, d: 1.4, color: RAMP.L4.shade });
  }
  out.push({ x: CX, y, z, w: 120, h: 1.2, d: 3, color: RAMP.L4.base });
  out.push({ x: CX, y: y + 0.7, z: z - 1.4, w: 120, h: 0.25, d: 0.3, color: NEON.sodium });
  // the station over the ring road
  out.push({ x: CX + 34, y: y + 2.4, z, w: 26, h: 3.4, d: 6, color: RAMP.L3.base });
  out.push({ x: CX + 34, y: y + 3.6, z: z + 3.1, w: 24, h: 0.5, d: 0.3, color: NEON.cyan });
}


/**
 * A vertical wall carrying the mass shader's glazing.
 *
 * The shader reads aCap.z for how lit the building is and aCap.xy for the roof
 * gap, and a plain plane has none of those, so the card supplies them: without
 * it the face renders as unlit masonry and the tower is a slab.
 */
function facadePlane(w: number, h: number, site: number) {
  const g = new BufferGeometry();
  const pos = new Float32Array([
    -w / 2, -h / 2, 0,
    w / 2, -h / 2, 0,
    w / 2, h / 2, 0,
    -w / 2, h / 2, 0
  ]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
  const cap = new Float32Array(12);
  for (let i = 0; i < 4; i += 1) cap[i * 3 + 2] = site;
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("uv", new BufferAttribute(uv, 2));
  g.setAttribute("aCap", new BufferAttribute(cap, 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeBoundingSphere();
  return g;
}


/**
 * The tower's glazing, drawn rather than shaded.
 *
 * A 620 m monolith at 280 m needs a window rhythm finer than its real 3.1 m
 * bays would give at that distance, so the cells are drawn as flat quads on the
 * register's own values: dark glass, sodium, paper, cyan, and one floor in nine
 * a spandrel band. Three faces are drawn; the north one is never seen.
 */
function towerFacade(): Geo {
  const out: Geo = { pos: [], col: [] };
  const bay = 0.55;
  const floorH = 0.72;
  const half = TOWER.hx - 0.1;
  const top = TOWER.h - 2;
  const nb = Math.floor((half * 2) / bay);
  const nf = Math.floor(top / floorH);
  const rect = (face: number, u0: number, u1: number, y0: number, y1: number, hex: string) => {
    const p0 = facePoint(face, u0, y0);
    const p1 = facePoint(face, u0, y1);
    const p2 = facePoint(face, u1, y1);
    const p3 = facePoint(face, u1, y0);
    push(out, p0, p1, p2, p3, hex);
  };
  for (let f = 0; f < nf; f += 1) {
    const y = f * floorH;
    const band = ((f * 7919) % 9) === 0;
    if (band) {
      for (const face of [0, 1, 2]) rect(face, -half, half, y + 0.02, y + floorH - 0.02, RAMP.L4.shade);
      continue;
    }
    for (let b = 0; b < nb; b += 1) {
      const u = -half + b * bay;
      const h = ((f * 2654435761 + b * 40503) >>> 0) % 1000;
      let ink: string = RAMP.K0.shade;
      if (h < 118) ink = NEON.sodium;
      else if (h < 158) ink = NEON.paper;
      else if (h < 186) ink = NEON.cyan;
      else if (h < 470) ink = RAMP.K0.base;
      else if (h < 560) ink = RAMP.L4.shade;
      for (const face of [0, 1, 2]) rect(face, u + 0.05, u + bay - 0.05, y + 0.09, y + floorH - 0.1, ink);
    }
  }
  return out;
}

/** A point on the tower's skin: 0 is south (+z), 1 east (+x), 2 west (-x). */
function facePoint(face: number, u: number, y: number): V3 {
  if (face === 1) return [TOWER.hx + 0.04, y, -u];
  if (face === 2) return [-TOWER.hx - 0.04, y, u];
  return [u, y, TOWER.hz + 0.04];
}

export function Plaza() {
  const deckMat = useMemo(() => massMaterial("violet", { facade: false, screen: false, ao: false }), []);
  const deckGeo = useMemo(() => new CylinderGeometry(ROAD_OUT + 2, ROAD_OUT + 2, 0.4, 96, 1), []);
  const g = useMemo(ground, []);
  const l = useMemo(lights, []);
  const hard = useMemo(() => {
    const out = hardware();
    out.push(...hqTowers());
    ncarts(out);
    return out;
  }, []);
  const gGeo = useMemo(() => geometry(g), [g]);
  const lGeo = useMemo(() => geometry(l), [l]);
  const paveMat = useMemo(
    () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true, side: DoubleSide }),
    []
  );
  const glowMat = useMemo(
    () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, side: DoubleSide }),
    []
  );

  return (
    <group>
      <mesh geometry={deckGeo} material={deckMat} position={[CX, 0.2, CZ]} />
      <mesh geometry={gGeo} material={paveMat} position={[0, DECK, 0]} />
      <mesh geometry={lGeo} material={glowMat} position={[0, DECK, 0]} renderOrder={2} />
      <group position={[0, DECK, 0]}>
        <Batched items={hard} />
      </group>
      <CentralTower />
      <AvLanes />
      <Beams />
      <Anchor />
    </group>
  );
}

/**
 * The headquarters: a 60 x 60 m podium, a 600 m shaft, a lit crown.
 *
 * The glb is authored at 339 x 278 m across, which at this plaza's real scale is
 * four times too wide, so it is squeezed in plan and left at full height: the
 * tower is a needle standing in a park, which is what the place is.
 */
function CentralTower() {
  const screens = useMemo(() => {
    const out: Geo = { pos: [], col: [] };
    const z = CZ + TOWER.hz + 0.9;
    const spec: Array<[number, number, number, number, string]> = [
      [0, 22, 12, 26, NEON.cyan],
      [0, 74, 15, 34, NEON.magenta],
      [0, 130, 11, 26, NEON.acid]
    ];
    for (const [x, y, w, h, ink] of spec) {
      panel(out, CX + x, y + DECK, z + 1.1, w + 1.2, h + 1.2, VALUES.K0);
      panel(out, CX + x, y + DECK, z + 1.4, w, h, ink, Math.max(4, Math.round(h / 3.4)));
    }
    return out;
  }, []);
  const screenGeo = useMemo(() => geometry(screens), [screens]);
  const glowMat = useMemo(
    () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, side: DoubleSide }),
    []
  );
  const textures = useSign();
  const skin = useMemo(() => {
    const geo = geometry(towerFacade());
    return geo;
  }, []);
  const skinMat = useMemo(
    () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true, side: DoubleSide }),
    []
  );
  return (
    <group position={[CX, DECK + TOWER.podium, CZ]}>
      <mesh geometry={skin} material={skinMat} renderOrder={1} />
      <mesh geometry={screenGeo} material={glowMat} renderOrder={2} />
      {/* the blade, on the face the southern boulevard looks at */}
      <mesh position={[2.2, 30, TOWER.hz + 1.6]}>
        <boxGeometry args={[2.2, 9.6, 0.5]} />
        <meshBasicMaterial map={textures} toneMapped={false} />
      </mesh>
      <mesh position={[0.4, 30, TOWER.hz + 1.6]}>
        <boxGeometry args={[1.6, 0.35, 0.35]} />
        <meshBasicMaterial color={RAMP.L4.shade} toneMapped={false} />
      </mesh>
    </group>
  );
}

function useSign() {
  return useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 1024;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = VALUES.K0;
    ctx.fillRect(0, 0, 256, 1024);
    ctx.strokeStyle = NEON.acid;
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, 232, 1000);
    ctx.fillStyle = NEON.acid;
    ctx.font = '700 132px "Chakra Petch", "Bahnschrift", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const letters = "VOCAVIEW".split("");
    const step = 940 / letters.length;
    const top = 512 - (step * letters.length) / 2 + step / 2;
    letters.forEach((letter, i) => ctx.fillText(letter, 128, top + i * step));
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, []);
}

/** AVs on their lanes at 40-80 m, circling the tower. */
function AvLanes() {
  const dummy = useMemo(() => new Object3D(), []);
  const colour = useMemo(() => new Color(), []);
  const built = useMemo(() => {
    const m = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ toneMapped: false, fog: false }), 3);
    m.frustumCulled = false;
    return m;
  }, []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (let i = 0; i < 3; i += 1) {
      const r = 22 + i * 7;
      const a = t * (0.11 + i * 0.03) + i * 2.1;
      const y = 13 + i * 5 + DECK;
      dummy.position.set(CX + Math.cos(a) * r, y, CZ + Math.sin(a) * r);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1.6, 0.5, 3.2);
      dummy.updateMatrix();
      built.setMatrixAt(i, dummy.matrix);
      built.setColorAt(i, colour.set(i === 1 ? NEON.magenta : NEON.paper));
    }
    built.instanceMatrix.needsUpdate = true;
    if (built.instanceColor) built.instanceColor.needsUpdate = true;
  });
  return <primitive object={built} />;
}

/** Searchlights from the ring, thick at the lamp and thin in the air. */
function Beams() {
  const beams = useMemo<Geo>(() => {
    const out: Geo = { pos: [], col: [] };
    const inks = [NEON.cyan, NEON.magenta, NEON.acid];
    [234, 306, 18].forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const from: V3 = [CX + Math.cos(a) * (HQ_R + 2), 34 + i * 5, CZ + Math.sin(a) * (HQ_R + 2)];
      const to: V3 = [CX + Math.cos(a) * (HQ_R + 34), 96 + i * 8, CZ + Math.sin(a) * (HQ_R + 34)];
      const mid: V3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
      bar(out, from, mid, 0.55, inks[i]);
      bar(out, mid, to, 0.22, mixHex(inks[i], RAMP.L3.base, 0.5));
    });
    return out;
  }, []);
  const geo = useMemo(() => geometry(beams), [beams]);
  const mat = useMemo(
    () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, transparent: true, opacity: 0.8, depthWrite: false }),
    []
  );
  return <mesh geometry={geo} material={mat} renderOrder={3} position={[0, DECK, 0]} />;
}

/** The blade is the page's own link, projected onto it. */
const SIGN = { x: CX + 2.2, y: DECK + TOWER.podium + 30, z: CZ + TOWER.hz + 1.6 };

function Anchor() {
  const camera = useThree((s) => s.camera);
  const p = useMemo(() => new Vector3(), []);
  const ndc = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const el = document.getElementById("billboard-link");
    if (!el) return;
    p.set(SIGN.x, SIGN.y, SIGN.z);
    const dist = p.distanceTo(camera.position);
    ndc.copy(p).project(camera);
    const onScreen = ndc.z < 1 && Math.abs(ndc.x) < 1.05 && Math.abs(ndc.y) < 1.05 && dist < 160;
    if (!onScreen) {
      el.style.visibility = "hidden";
      return;
    }
    const fov = (camera as PerspectiveCamera).fov * (Math.PI / 180);
    const pxPerUnit = window.innerHeight / 2 / Math.tan(fov / 2) / dist;
    const heightPx = 9.6 * pxPerUnit;
    const widthPx = heightPx * (2.2 / 9.6);
    const px = (ndc.x * 0.5 + 0.5) * window.innerWidth;
    const py = (-ndc.y * 0.5 + 0.5) * window.innerHeight;
    el.style.transform = `translate3d(${(px - widthPx / 2).toFixed(1)}px, ${(py - heightPx / 2).toFixed(1)}px, 0)`;
    el.style.width = `${widthPx.toFixed(1)}px`;
    el.style.height = `${heightPx.toFixed(1)}px`;
    el.style.visibility = "visible";
  });
  return null;
}
