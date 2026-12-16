import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  SRGBColorSpace,
  Vector3
} from "three";
import { Batched, type Box } from "./batch";
import { Avs } from "./Avs";
import { Halos, Landmark, Splash } from "./Halos";
import { massMaterial } from "./toon";
import { NEON, PLAZA, RAMP, VALUES, mixHex } from "./manifest";

/**
 * Memorial Park and Corpo Plaza: the ring the descent lands in.
 *
 * Measured off the real place in metres and converted at ALT_SCALE, so the
 * plaza is 450 m across and the monolith is the only thing in it taller than
 * 400 m. Park band 60-120 m out, ring road to 145, five corporate towers on a
 * 190 m ring on fortified plinths, two 30 m boulevards with checkpoint gates,
 * AV lanes at 40-80 m, an elevated line across at 20 m.
 *
 * Everything drawn here is a box in one of two batches — a paving batch and a
 * light batch — so the whole plaza is two draw calls and every value is a
 * ladder hex. The register does not change: values abut, nothing blends, every
 * bright thing is an emitter, and wet stone is long thin smears of the lights
 * above it.
 */

const CX = PLAZA.x;
const CZ = PLAZA.z;

/** Memorial Park: a 60 m green band from 60 to 120 m out. */
const PARK_IN = 18.8;
const PARK_OUT = 37.6;
/** The ring road: 120-145 m, four lanes a side. */
const ROAD_OUT = 45.5;
/** The central tower: 60 x 60 m on a raised podium, 620 m. */
const TOWER = { hx: 9.4, hz: 9.4, h: 194.4, podium: 6.2 };
/** The deck the camera stands on, and the height of its stone. */
const DECK = 0.42;
/** The boulevards, 30 m wide. */
const BLVD = 4.7;

type V3 = [number, number, number];

/** A plate on the ground: `y` is its height, and it is thin enough to read flat. */
const flat = (x: number, z: number, w: number, d: number, y: number, color: string, ry = 0): Box => ({
  x,
  y,
  z,
  w,
  h: 0.04,
  d,
  ry,
  color
});

/** A ring of plates between two radii, at one height. */
const ring = (out: Box[], r0: number, r1: number, y: number, color: string, seg = 96) => {
  const rm = (r0 + r1) / 2;
  const chord = (2 * Math.PI * rm) / seg;
  for (let i = 0; i < seg; i += 1) {
    const a = (i / seg) * Math.PI * 2;
    out.push(
      flat(CX + Math.cos(a) * rm, CZ + Math.sin(a) * rm, r1 - r0, chord * 1.02, DECK + y, color, -a)
    );
  }
};

/** One arc segment of a ring, in plates. */
const arc = (out: Box[], r0: number, r1: number, a0: number, a1: number, y: number, color: string, seg = 6) => {
  for (let i = 0; i < seg; i += 1) {
    const am = a0 + ((i + 0.5) / seg) * (a1 - a0);
    const rm = (r0 + r1) / 2;
    const chord = ((a1 - a0) / seg) * rm;
    out.push(flat(CX + Math.cos(am) * rm, CZ + Math.sin(am) * rm, r1 - r0, chord * 1.02, DECK + y, color, -am));
  }
};

/**
 * The ground: the park, the ring road, the boulevards, the podium apron.
 *
 * Two values do the whole thing at this distance — the drawn surfaces abut, so
 * the circle reads as a park inside a road inside a plaza rather than as a
 * painted ring.
 */
function paving(): Box[] {
  const out: Box[] = [];
  ring(out, 0, ROAD_OUT + 1, 0.02, RAMP.K0.light, 72);
  // Memorial Park: the band, then its paths.
  ring(out, PARK_IN, PARK_OUT, 0.05, RAMP.L3.shade);
  ring(out, PARK_IN, PARK_IN + 0.7, 0.06, RAMP.L3.base);
  ring(out, PARK_OUT - 0.7, PARK_OUT, 0.06, RAMP.L3.base);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    arc(out, PARK_IN, PARK_OUT, a - 0.012, a + 0.012, 0.07, RAMP.L3.light);
  }
  // The ring road, and four lanes each way as dashed rings.
  ring(out, PARK_OUT, ROAD_OUT, 0.04, RAMP.K0.base, 72);
  for (let i = 0; i < 5; i += 1) {
    const r = PARK_OUT + 1.4 + i * 1.6;
    for (let k = 0; k < 40; k += 1) {
      const a = (k / 40) * Math.PI * 2;
      arc(out, r, r + 0.3, a, a + 0.055, 0.05, RAMP.L4.light, 1);
    }
  }
  // The two boulevards crossing the whole plaza, and their kerb lines.
  for (const deg of [0, 90]) {
    const a = (deg * Math.PI) / 180;
    for (let i = 0; i < 12; i += 1) {
      const r0 = PARK_OUT + (i / 12) * 8;
      const r1 = r0 + 8 / 12;
      for (const side of [-1, 1]) {
        const ca = Math.cos(a) * side;
        const sa = Math.sin(a) * side;
        out.push(
          flat(
            CX + (ca * (r0 + r1)) / 2 - sa * (BLVD / 2),
            CZ + (sa * (r0 + r1)) / 2 + ca * (BLVD / 2),
            BLVD,
            r1 - r0,
            0.055,
            RAMP.K0.base,
            -a + Math.PI / 2
          )
        );
      }
    }
  }
  return out;
}

/** Everything that emits: park lamps, lane lights, checkpoints, smears. */
function glow(): Box[] {
  const out: Box[] = [];
  // The park's edge lights: a sodium rung either side of the green.
  ring(out, PARK_IN + 0.1, PARK_IN + 0.4, 0.09, NEON.sodium);
  ring(out, PARK_OUT - 0.4, PARK_OUT - 0.1, 0.09, NEON.paper);
  // Light columns: eight, at the inner edge, three and a half metres of paper
  // with a cyan cap — the one thing at eye level that says "park".
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = CX + Math.cos(a) * (PARK_IN + 1.6);
    const z = CZ + Math.sin(a) * (PARK_IN + 1.6);
    out.push({ x, y: DECK + 1.9, z, w: 0.26, h: 3.4, d: 0.26, color: mixHex(NEON.paper, RAMP.L4.base, 0.18) });
    out.push({ x, y: DECK + 3.75, z, w: 0.5, h: 0.3, d: 0.5, color: NEON.cyan });
  }
  // Streetlights round the ring road: a stem and a sodium head.
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const x = CX + Math.cos(a) * (ROAD_OUT - 0.6);
    const z = CZ + Math.sin(a) * (ROAD_OUT - 0.6);
    out.push({ x, y: DECK + 1.3, z, w: 0.18, h: 2.4, d: 0.18, color: RAMP.L4.light });
    out.push({ x, y: DECK + 2.6, z, w: 0.62, h: 0.12, d: 0.62, color: RAMP.L4.shade });
    out.push({ x, y: DECK + 2.52, z, w: 0.48, h: 0.1, d: 0.48, color: NEON.sodium });
  }
  // Avenue lamps: one every twenty metres down the approach, sodium heads on
  // paper stems, so the eye has a rhythm to travel on into the ring.
  for (let r = ROAD_OUT + 2; r < 228; r += 7.4) {
    for (const side of [-1, 1]) {
      out.push({
        x: CX + side * (BLVD + 0.7),
        y: DECK + 1.6,
        z: CZ + r,
        w: 0.1,
        h: 3.2,
        d: 0.1,
        color: mixHex(NEON.paper, RAMP.L3.base, 0.4)
      });
      // The standard ends in a fixture, not in nothing: an arm over the road, a
      // hood under it, and the sodium lens on the hood's underside — the
      // downward face is what a person reads as "lamp" from below.
      const px = CX + side * (BLVD + 0.7);
      out.push({ x: px - side * 0.42, y: DECK + 3.34, z: CZ + r, w: 0.95, h: 0.1, d: 0.13, color: mixHex(NEON.paper, RAMP.L4.base, 0.5) });
      out.push({ x: px - side * 0.86, y: DECK + 3.26, z: CZ + r, w: 0.68, h: 0.1, d: 0.38, color: RAMP.L4.shade });
      out.push({ x: px - side * 0.86, y: DECK + 3.18, z: CZ + r, w: 0.56, h: 0.09, d: 0.3, color: NEON.sodium });
      out.push({ x: px, y: DECK + 3.4, z: CZ + r, w: 0.16, h: 0.12, d: 0.16, color: RAMP.L4.base });
    }
  }
  // The boulevards' own light, running out of the plaza.
  for (const deg of [0, 90]) {
    const a = (deg * Math.PI) / 180;
    for (let k = 0; k < 10; k += 1) {
      const r = PARK_OUT + k * 1.1;
      for (const side of [-1, 1]) {
        const u = side * (BLVD - 0.35);
        out.push(
          flat(
            CX + Math.cos(a) * r - Math.sin(a) * u,
            CZ + Math.sin(a) * r + Math.cos(a) * u,
            0.32,
            0.9,
            0.075,
            NEON.sodium,
            -a
          )
        );
      }
    }
  }
  // The southern avenue, out of the plaza and into the city: two kerb lines, a
  // dashed centre and long smears on the wet stone. It is the road the descent
  // arrives on, so it is the one road that is lit all the way back.
  // Twelve percent of the near ground sat above L 90, which is a field of paint
  // with gaps in it, not a street with markings on it. A person at 2 m sees a
  // couple of markings in the near field: the kerb dashes go out to a gap, the
  // centre line thins to one in nine, and the smears are the kerb's own colour
  // rather than four inks over the same stone.
  // The kerb itself is one continuous lit edge, not a run of dashes: it is the
  // line the eye follows down the avenue at 47 m, and at 2 m it is the street's
  // own frame. Everything inside it stays sparse.
  for (const side of [-1, 1]) {
    out.push(flat(CX + side * (BLVD - 0.3), CZ + (ROAD_OUT + 230) / 2, 0.3, 230 - ROAD_OUT, 0.075, NEON.sodium));
    out.push(flat(CX + side * (BLVD + 0.08), CZ + (ROAD_OUT + 230) / 2, 0.1, 230 - ROAD_OUT, 0.07, NEON.sodium));
  }
  let i = 0;
  for (let r = ROAD_OUT; r < 230; r += 1.6, i += 1) {
    if (i % 9 === 4) {
      out.push(flat(CX, CZ + r, 0.26, 0.9, 0.07, NEON.paper));
    }
    if (i % 14 === 3) {
      out.push(flat(CX - 1.8, CZ + r + 0.7, 0.34, 3.2, 0.072, mixHex(NEON.sodium, RAMP.L3.base, 0.66)));
    }
  }
  // Wet stone: the lights above smeared toward the kerb, in three lengths.
  const inks = [NEON.paper, NEON.sodium];
  for (let i = 0; i < 48; i += 1) {
    const a = (i / 48) * Math.PI * 2;
    const ink = inks[i % inks.length];
    const len = 6 + ((i * 53) % 9);
    arc(out, PARK_IN, PARK_IN + len * 0.5, a - 0.006, a + 0.006, 0.08, mixHex(ink, RAMP.L3.light, 0.4), 4);
    arc(out, PARK_IN + len * 0.5, PARK_OUT - 0.6, a - 0.005, a + 0.005, 0.08, mixHex(ink, RAMP.L3.base, 0.66), 4);
  }
  return out;
}

/** Opaque hardware: parapets, memorial walls, plinths, gates, the viaduct. */
function hardware(): Box[] {
  const out: Box[] = [];
  for (let i = 0; i < 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    out.push({
      x: CX + Math.cos(a) * (PARK_OUT + 0.3),
      y: DECK + 0.35,
      z: CZ + Math.sin(a) * (PARK_OUT + 0.3),
      w: 4.4,
      h: 0.7,
      d: 0.7,
      ry: -a,
      color: RAMP.L3.base
    });
  }
  for (const deg of [40, 160, 280]) {
    const a = (deg * Math.PI) / 180;
    const x = CX + Math.cos(a) * (PARK_OUT - 3.2);
    const z = CZ + Math.sin(a) * (PARK_OUT - 3.2);
    out.push({ x, y: DECK + 1.1, z, w: 7.5, h: 2.2, d: 0.9, ry: -a, color: RAMP.L3.light });
    out.push({ x, y: DECK + 2.3, z, w: 7.5, h: 0.2, d: 1.1, ry: -a, color: NEON.cyan });
  }
  // The podium under the monolith, with its sodium edge.
  out.push({ x: CX, y: DECK + TOWER.podium / 2, z: CZ, w: TOWER.hx * 2 + 6, h: TOWER.podium, d: TOWER.hz * 2 + 6, color: RAMP.L3.base });
  out.push({ x: CX, y: DECK + TOWER.podium + 0.2, z: CZ + TOWER.hz + 3.2, w: TOWER.hx * 2 + 6, h: 0.4, d: 0.6, color: NEON.sodium });
  // Checkpoint gates where each boulevard enters the ring.
  for (const deg of [0, 90, 180, 270]) {
    const a = (deg * Math.PI) / 180;
    for (const side of [-1, 1]) {
      out.push({
        x: CX + Math.cos(a) * (ROAD_OUT + 1) - Math.sin(a) * side * (BLVD + 0.6),
        y: DECK + 1.9,
        z: CZ + Math.sin(a) * (ROAD_OUT + 1) + Math.cos(a) * side * (BLVD + 0.6),
        w: 1.2,
        h: 3.8,
        d: 1.2,
        color: RAMP.L4.light
      });
    }
    out.push({
      x: CX + Math.cos(a) * (ROAD_OUT + 1),
      y: DECK + 4.1,
      z: CZ + Math.sin(a) * (ROAD_OUT + 1),
      w: BLVD * 2 + 3.4,
      h: 0.7,
      d: 0.9,
      ry: -a + Math.PI / 2,
      color: RAMP.L4.base
    });
  }
  return out;
}

/** The elevated line across the plaza at 20 m, with a station on the ring road. */
function ncarts(out: Box[]) {
  const y = DECK + 6.3;
  const z = CZ - 62;
  for (let i = -3; i <= 3; i += 1) {
    out.push({ x: CX + i * 18, y: y / 2, z, w: 1.4, h: y, d: 1.4, color: RAMP.L4.shade });
  }
  out.push({ x: CX, y, z, w: 120, h: 1.2, d: 3, color: RAMP.L4.base });
  out.push({ x: CX, y: y + 0.7, z: z - 1.4, w: 120, h: 0.25, d: 0.3, color: NEON.sodium });
  out.push({ x: CX + 34, y: y + 2.4, z, w: 26, h: 3.4, d: 6, color: RAMP.L3.base });
  out.push({ x: CX + 34, y: y + 3.6, z: z + 3.1, w: 24, h: 0.5, d: 0.3, color: NEON.cyan });
}

/**
 * The monolith's face, in light.
 *
 * The mass behind it carries the wall and its pane lattice; this carries what a
 * person standing under it reads: a lobby at the base, piers up the shaft, a
 * gantry every sixty metres, window rows in the block's own rhythm, and the
 * crown band. Every one of those is an emitter, so they live in the light batch
 * and never in the wall's value.
 */
function towerFace(out: Box[]) {
  const face = TOWER.hx + 0.9;
  const band = (y0: number, y1: number, w: number, color: string, u = 0) =>
    out.push({ x: CX + u, y: DECK + (y0 + y1) / 2, z: CZ + face, w, h: y1 - y0, d: 0.06, color });
  // Lobby: the base is the brightest thing at eye level.
  band(0.2, 7.4, 18.4, NEON.sodium);
  band(7.4, 7.8, 18.4, NEON.paper);
  for (let d = 0; d < 5; d += 1) band(0.2, 7.4, 0.9, RAMP.K0.shade, -8.4 + d * 4.2);
  // Piers, five lines up the shaft, dim paper so the wall keeps its value.
  for (let p = 0; p < 5; p += 1) band(8, TOWER.h - 10, 0.22, mixHex(NEON.paper, RAMP.L4.base, 0.72), -7.6 + p * 3.8);
  // Window rows: a run of cells every 4.4 units, lit and dark on its own hash.
  for (let r = 0; r < 78; r += 1) {
    const y = 10 + r * 2.36;
    if (y > TOWER.h - 12) break;
    const seed = (r * 7919) % 997;
    for (let c = 0; c < 13; c += 1) {
      const h = (seed + c * 373) % 1000;
      if (h < 250) continue;
      const ink = h < 660 ? NEON.sodium : h < 790 ? NEON.paper : h < 910 ? NEON.cyan : RAMP.L4.light;
      out.push({
        x: CX - 8.4 + c * 1.4,
        y: DECK + y,
        z: CZ + face,
        w: 0.95,
        h: 0.8,
        d: 0.05,
        color: ink
      });
    }
  }
  // Gantries: a service deck every 40 units with a sodium edge light. Sodium
  // owns this frame; the one cool note is the tower's own windows and the one
  // hot note is its magenta screen, so the hardware does not compete with them.
  for (let g = 0; g < 4; g += 1) {
    const y = 30 + g * 40;
    if (y > TOWER.h - 24) break;
    band(y, y + 0.5, 20, RAMP.L4.shade);
    band(y + 0.5, y + 0.8, 20, NEON.sodium);
  }
  // Crown: out of frame from the street, in frame from the avenue.
  band(TOWER.h - 10, TOWER.h - 6, 18.4, NEON.sodium);
  band(TOWER.h - 6, TOWER.h - 5.4, 18.4, NEON.paper);
}

/** Two screens on the face, with content rather than a flat panel. */
function screens(out: Box[]) {
  const face = TOWER.hx + 1.1;
  const spec: Array<[number, number, number, number, string]> = [
    [0, 30, 9.6, 15, NEON.cyan],
    [0, 92, 8.4, 19, NEON.magenta]
  ];
  for (const [x, y, w, h, ink] of spec) {
    // The board: a dark plate, a frame in the screen's own colour, then a grid
    // of cells whose content is a moving band — the one thing on the face that
    // is a picture rather than a light.
    out.push({ x: CX + x, y: DECK + y, z: CZ + face, w: w + 1.4, h: h + 1.4, d: 0.05, color: RAMP.K0.shade });
    out.push({ x: CX + x, y: DECK + y + (h + 1.4) / 2, z: CZ + face + 0.03, w: w + 1.4, h: 0.28, d: 0.04, color: ink });
    out.push({ x: CX + x, y: DECK + y - (h + 1.4) / 2, z: CZ + face + 0.03, w: w + 1.4, h: 0.28, d: 0.04, color: ink });
    const cols = Math.round(w / 1.05);
    const rows = Math.round(h / 1.05);
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < rows; r += 1) {
        const hsh = (c * 733 + r * 197 + Math.round(w * 13)) % 100;
        const inBand = Math.abs(r - rows * 0.55 + Math.sin(c * 0.6) * rows * 0.22) < rows * 0.16;
        const cellInk = hsh < 12 ? NEON.paper : inBand ? ink : mixHex(ink, RAMP.K0.base, 0.72);
        out.push({
          x: CX + x - w / 2 + (c + 0.5) * (w / cols),
          y: DECK + y - h / 2 + (r + 0.5) * (h / rows),
          z: CZ + face + 0.08,
          w: (w / cols) * 0.72,
          h: (h / rows) * 0.66,
          d: 0.03,
          color: cellInk
        });
      }
    }
  }
  // The lobby, drawn on the podium rather than behind it: an arcade of doors
  // under a sodium band, which is what a person sees at the foot of the tower.
  const podZ = CZ + TOWER.hx + 3.1;
  out.push({ x: CX, y: DECK + 5.1, z: podZ, w: 23, h: 0.34, d: 0.05, color: NEON.sodium });
  out.push({ x: CX, y: DECK + 4.3, z: podZ, w: 23, h: 1.1, d: 0.04, color: NEON.paper });
  for (let d = 0; d < 6; d += 1) {
    out.push({ x: CX - 9.6 + d * 3.84, y: DECK + 2.1, z: podZ + 0.01, w: 1.5, h: 3.2, d: 0.04, color: RAMP.K0.shade });
  }
}

export function Plaza() {
  const deckMat = useMemo(() => massMaterial("violet", { facade: false, screen: false, ao: false }), []);
  const deckGeo = useMemo(() => new CylinderGeometry(ROAD_OUT + 2, ROAD_OUT + 2, 0.4, 72, 1), []);
  const pave = useMemo(paving, []);
  const lights = useMemo(() => {
    const out = glow();
    towerFace(out);
    screens(out);
    return out;
  }, []);
  const hard = useMemo(() => {
    const out = hardware();
    ncarts(out);
    return out;
  }, []);

  const dbg = new URLSearchParams(location.search).has("dbg");
  const paint = (items: Box[], ink: string) => (dbg ? items.map((b) => ({ ...b, color: ink })) : items);
  return (
    <group>
      <mesh geometry={deckGeo} material={deckMat} position={[CX, 0.2, CZ]} />
      <Batched items={paint(pave, NEON.magenta)} />
      <Batched items={paint(lights, NEON.cyan)} fog={false} />
      <Batched items={paint(hard, NEON.acid)} />
      <Avs />
      <Splash />
      <Halos />
      <Landmark />
      <Blade />
      <Anchor />
    </group>
  );
}

/** AVs on their lanes at 40-80 m, circling the monolith. */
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
      dummy.position.set(CX + Math.cos(a) * r, DECK + 13 + i * 5, CZ + Math.sin(a) * r);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1.4, 0.42, 3.2);
      dummy.updateMatrix();
      built.setMatrixAt(i, dummy.matrix);
      built.setColorAt(i, colour.set(i === 1 ? NEON.magenta : NEON.paper));
    }
    built.instanceMatrix.needsUpdate = true;
    if (built.instanceColor) built.instanceColor.needsUpdate = true;
  });
  return <primitive object={built} />;
}

/**
 * The VOCAVIEW blade, and the DOM link that is drawn onto it.
 *
 * The blade is the one place in the world that is a page link, so it is a
 * textured quad rather than a batch: the letters are drawn once, and the
 * projected anchor keeps the focusable element exactly on top of it.
 */
const SIGN = { x: CX + 2.2, y: DECK + TOWER.podium + 30, z: CZ + TOWER.hz + 1.6 };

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
    ctx.font = '700 122px "Chakra Petch", "Bahnschrift", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const letters = "VOCAVIEW".split("");
    const step = 920 / letters.length;
    const top = 512 - (step * letters.length) / 2 + step / 2;
    letters.forEach((letter, i) => ctx.fillText(letter, 128, top + i * step));
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, []);
}

const BLADE = { w: 2.2, h: 9.6 };

function Blade() {
  const textures = useSign();
  return (
    <group position={[CX, DECK + TOWER.podium, CZ]}>
      <mesh position={[2.2, 30, TOWER.hz + 1.6]}>
        <boxGeometry args={[BLADE.w, BLADE.h, 0.5]} />
        <meshBasicMaterial map={textures} toneMapped={false} side={DoubleSide} />
      </mesh>
      <mesh position={[0.4, 30, TOWER.hz + 1.6]}>
        <boxGeometry args={[1.6, 0.35, 0.35]} />
        <meshBasicMaterial color={RAMP.L4.shade} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** The blade is the page's own link, projected onto it. */
function Anchor() {
  const camera = useThree((s) => s.camera);
  const p = useMemo(() => new Vector3(), []);
  const ndc = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const el = document.getElementById("billboard-link");
    if (!el) return;
    p.set(SIGN.x, SIGN.y + 1.22, SIGN.z);
    const dist = p.distanceTo(camera.position);
    ndc.copy(p).project(camera);
    const onScreen = ndc.z < 1 && Math.abs(ndc.x) < 1.05 && Math.abs(ndc.y) < 1.05 && dist < 220;
    if (!onScreen) {
      el.style.visibility = "hidden";
      return;
    }
    const fov = (camera as PerspectiveCamera).fov * (Math.PI / 180);
    const pxPerUnit = window.innerHeight / 2 / Math.tan(fov / 2) / dist;
    const heightPx = BLADE.h * pxPerUnit;
    const widthPx = heightPx * (BLADE.w / BLADE.h);
    const px = (ndc.x * 0.5 + 0.5) * window.innerWidth;
    const py = (-ndc.y * 0.5 + 0.5) * window.innerHeight;
    el.style.transform = `translate3d(${(px - widthPx / 2).toFixed(1)}px, ${(py - heightPx / 2).toFixed(1)}px, 0)`;
    el.style.width = `${widthPx.toFixed(1)}px`;
    el.style.height = `${heightPx.toFixed(1)}px`;
    el.style.visibility = "visible";
  });
  return null;
}
