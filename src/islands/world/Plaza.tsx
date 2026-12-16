import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  SRGBColorSpace,
  Vector3
} from "three";
import { Batched, plate, type Box } from "./batch";
import { massMaterial } from "./toon";
import { NEON, PLAZA, RAMP, VALUES, mixHex } from "./manifest";

/**
 * The plaza at the foot of the descent: the finale's place.
 *
 * A circle 236 units across, one step above the street, with the megatower
 * rising out of its centre. Everything here exists to make that tower
 * monumental — the paving is concentric so the eye is taken to the middle, the
 * planters close the horizon at 2 m, and the light strips are set *into* the
 * stone, so the ground itself is an emitter rather than a lit surface.
 *
 * Wet stone is not a reflection pass. A polished deck at night reflects the
 * lights above it as long thin smears, so each light on the plaza throws a
 * streak outward toward the rim, thinner and darker as it runs out — the same
 * rule the street uses, at a scale that only works because the circle is this
 * big.
 *
 * The megatower is 106 x 87 units on the ground (its own glb), so every inlay
 * starts outside 60: a ring under the tower would be paving the inside of a
 * building. Its light is the plaza's: a lit band at the base, four corner lines
 * climbing the full height, a crown band, and the VOCAVIEW blade on the face the
 * rim looks at — which is also the page's own link, projected.
 */

const CX = PLAZA.x;
const CZ = PLAZA.z;
const R = PLAZA.r;
const DECK = PLAZA.deck;
const SEG = 128;

/** The megatower's own footprint, from the model. */
const TOWER = { hx: 54, hz: 44, h: 188 };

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

/** A flat annulus in the paving plane. */
function annulus(out: Geo, r0: number, r1: number, hex: string, y = DECK + 0.02) {
  for (let i = 0; i < SEG; i += 1) {
    const a0 = (i / SEG) * Math.PI * 2;
    const a1 = ((i + 1) / SEG) * Math.PI * 2;
    const ca0 = Math.cos(a0);
    const sa0 = Math.sin(a0);
    const ca1 = Math.cos(a1);
    const sa1 = Math.sin(a1);
    push(
      out,
      [CX + ca0 * r0, y, CZ + sa0 * r0],
      [CX + ca0 * r1, y, CZ + sa0 * r1],
      [CX + ca1 * r1, y, CZ + sa1 * r1],
      [CX + ca1 * r0, y, CZ + sa1 * r0],
      hex
    );
  }
}

/** A wedge of the annulus, for radial seams and gate markings. */
function wedge(out: Geo, r0: number, r1: number, a0: number, a1: number, hex: string, y = DECK + 0.02) {
  const ca0 = Math.cos(a0);
  const sa0 = Math.sin(a0);
  const ca1 = Math.cos(a1);
  const sa1 = Math.sin(a1);
  push(
    out,
    [CX + ca0 * r0, y, CZ + sa0 * r0],
    [CX + ca0 * r1, y, CZ + sa0 * r1],
    [CX + ca1 * r1, y, CZ + sa1 * r1],
    [CX + ca1 * r0, y, CZ + sa1 * r0],
    hex
  );
}

/** An axis-aligned rectangle at a height, for slabs and road work. */
function rect(out: Geo, x0: number, x1: number, z0: number, z1: number, y: number, hex: string) {
  push(out, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], hex);
}

/** A square prism between two points: searchlights, masts. */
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
  for (let i = 0; i < 4; i += 1) {
    const j = (i + 1) % 4;
    push(out, c0[i], c0[j], c1[j], c1[i], hex);
  }
}

/** A flat rectangle facing the rim, for holographic panels; cells for content. */
function panel(out: Geo, x: number, y: number, z: number, w: number, h: number, hex: string, cells = 0) {
  if (cells <= 0) {
    push(out, [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], hex);
    return;
  }
  const rows = cells;
  for (let r = 0; r < rows; r += 1) {
    const y0 = y - h / 2 + (h / rows) * r + 0.08;
    const y1 = y - h / 2 + (h / rows) * (r + 1) - 0.08;
    const ww = w * (0.45 + 0.5 * (((r * 37) % 7) / 7));
    const xx = x + (w - ww) * (((r * 13) % 5) / 5 - 0.5) * 0.6;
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
 * The paving: concentric bands, radial seams, the gates. Every radius here is
 * outside the tower's own footprint, so the circle reads as a ring around the
 * building and not as a floor it is standing through.
 */
function paving(): Geo {
  const out: Geo = { pos: [], col: [] };
  const bands: Array<[number, number, string]> = [
    [60, 62.6, RAMP.L4.light],
    [62.6, 64, RAMP.L3.shade],
    [76, 78, RAMP.L3.base],
    [78.6, 80, RAMP.L4.light],
    [94, 96.4, RAMP.L4.light],
    [96.4, 98, RAMP.L3.shade],
    [110, 112, RAMP.L3.base],
    [112.6, 114, RAMP.L4.light]
  ];
  // The floor is laid in sectors, two near values alternating, so the stone
  // reads as stone at 47 m instead of as a black field the rings float on.
  for (let i = 0; i < 12; i += 1) {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = ((i + 1) / 12) * Math.PI * 2;
    wedge(out, 56, R, a0, a1, i % 2 === 0 ? RAMP.L4.shade : RAMP.L3.shade, DECK + 0.012);
  }
  for (const [a, b, hex] of bands) annulus(out, a, b, hex);
  // Joints, dense: at eye level the near stone is a metre from the camera and a
  // paving set every fifteen degrees is one line at the edge of sight. Five
  // degrees, and a course every six units, is what makes it stone.
  for (let i = 0; i < 72; i += 1) {
    const a = (i / 72) * Math.PI * 2;
    wedge(out, 62, R - 0.5, a, a + 0.0022, VALUES.K0);
  }
  for (let r = 62; r < R - 1; r += 6) {
    annulus(out, r, r + 0.35, VALUES.K0, DECK + 0.03);
  }
  // The gates: a wider marking where each avenue meets the circle.
  for (const g of PLAZA.gates) {
    const a = (g * Math.PI) / 180;
    wedge(out, R - 18, R - 1, a - 0.03, a + 0.03, RAMP.L4.light);
  }
  // The apron: the avenue's last stretch, so the frame the descent lands in is
  // road and not a black field. It runs south from the rim.
  rect(out, CX - 17, CX + 17, CZ + R - 2, CZ + R + 96, 0.02, RAMP.K0.light);
  rect(out, CX - 0.4, CX + 0.4, CZ + R + 2, CZ + R + 96, 0.03, RAMP.L3.shade);
  return out;
}

/** Lit strips in the paving, the tower's own light, and the smears on wet stone. */
function glow(): Geo {
  const out: Geo = { pos: [], col: [] };
  annulus(out, 64.6, 65.4, NEON.sodium);
  annulus(out, 80.4, 81.2, NEON.cyan);
  annulus(out, 98.4, 99.2, NEON.sodium);
  annulus(out, 114.4, 115.2, NEON.magenta);
  annulus(out, 87.6, 88, NEON.paper);
  // Radial dashes at the gate bearings, running out to the rim.
  for (const g of PLAZA.gates) {
    const a = (g * Math.PI) / 180;
    for (let k = 0; k < 4; k += 1) {
      const r0 = 66 + k * 13;
      wedge(out, r0, r0 + 7, a - 0.004, a + 0.004, k % 2 === 0 ? NEON.sodium : NEON.cyan);
    }
  }
  // The tower's light, smeared across the wet stone toward the rim.
  // A reflection is dimmer than the thing that casts it and it breaks up as it
  // runs out, so each smear is three lengths of one hue, the far one mixed back
  // into the stone.
  const inks = [NEON.paper, NEON.cyan, NEON.sodium, NEON.magenta];
  for (let i = 0; i < 44; i += 1) {
    const a = (i / 44) * Math.PI * 2;
    const ink = inks[i % inks.length];
    const len = 34 + ((i * 53) % 22);
    const w = 0.0028 + ((i * 7) % 5) * 0.0008;
    wedge(out, 56, 56 + len * 0.45, a - w, a + w, mixHex(ink, RAMP.L3.light, 0.35));
    wedge(out, 56 + len * 0.45, 56 + len * 0.8, a - w * 0.8, a + w * 0.8, mixHex(ink, RAMP.L3.base, 0.6));
    wedge(out, 56 + len * 0.8, Math.min(R - 1, 56 + len * 1.5), a - w * 0.6, a + w * 0.6, mixHex(ink, RAMP.L3.shade, 0.78));
  }
  // The ring towers' boards, smeared radially inside the rim.
  for (const g of PLAZA.gates) {
    const a = ((g + 30) * Math.PI) / 180;
    const ink = g % 120 === 0 ? NEON.acid : NEON.magenta;
    wedge(out, 60, 112, a - 0.010, a + 0.010, ink);
    wedge(out, 60, 96, a - 0.022, a - 0.016, RAMP.L4.light);
  }
  // The baulk: the wall's first eight units are stone, not glass. A 600 m
  // building whose windows start at the pavement is a texture, not a building.
  const baulk = DECK + 8;
  panel(out, CX, baulk / 2, CZ + TOWER.hz + 0.5, TOWER.hx * 2 + 1, baulk, RAMP.L3.shade);
  // The base band of the tower: where it meets the circle, lit all the way
  // round. This is what makes the building an object standing in the plaza.
  const yb = 1.6;
  rect(out, CX - TOWER.hx - 1.4, CX + TOWER.hx + 1.4, CZ + TOWER.hz + 0.9, CZ + TOWER.hz + 1.7, yb, NEON.paper);
  rect(out, CX - TOWER.hx - 1.4, CX + TOWER.hx + 1.4, CZ - TOWER.hz - 1.7, CZ - TOWER.hz - 0.9, yb, NEON.sodium);
  rect(out, CX + TOWER.hx + 0.9, CX + TOWER.hx + 1.7, CZ - TOWER.hz - 1.4, CZ + TOWER.hz + 1.4, yb, NEON.sodium);
  rect(out, CX - TOWER.hx - 1.7, CX - TOWER.hx - 0.9, CZ - TOWER.hz - 1.4, CZ + TOWER.hz + 1.4, yb, NEON.sodium);
  // Four corner lines climbing the full height: the tower's edge in the dark.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      bar(
        out,
        [CX + sx * (TOWER.hx + 0.5), 2, CZ + sz * (TOWER.hz + 0.5)],
        [CX + sx * (TOWER.hx + 0.5), TOWER.h - 6, CZ + sz * (TOWER.hz + 0.5)],
        0.5,
        NEON.magenta
      );
    }
  }
  // The tower's floors, as lit bands across the face: a megabuilding is read by
  // its horizontals long before anything on it is legible.
  const yb2 = 6;
  const band = [NEON.sodium, NEON.cyan, NEON.sodium, NEON.paper, NEON.magenta, NEON.cyan, NEON.sodium, NEON.acid];
  for (let i = 0; i < 8; i += 1) {
    const y = 22 + i * 20;
    if (y > TOWER.h - 16) break;
    panel(out, CX, y, CZ + TOWER.hz + 0.35, TOWER.hx * 1.86, 0.9, band[i]);
  }
  void yb2;
  // The crown band, and the ring platform under it.
  const yc = TOWER.h - 5;
  rect(out, CX - TOWER.hx - 0.8, CX + TOWER.hx + 0.8, CZ + TOWER.hz + 0.2, CZ + TOWER.hz + 0.9, yc, NEON.paper);
  rect(out, CX - TOWER.hx - 0.8, CX + TOWER.hx + 0.8, CZ - TOWER.hz - 0.9, CZ - TOWER.hz - 0.2, yc, NEON.paper);
  rect(out, CX + TOWER.hx + 0.2, CX + TOWER.hx + 0.9, CZ - TOWER.hz - 0.8, CZ + TOWER.hz + 0.8, yc, NEON.paper);
  rect(out, CX - TOWER.hx - 0.9, CX - TOWER.hx - 0.2, CZ - TOWER.hz - 0.8, CZ + TOWER.hz + 0.8, yc, NEON.paper);
  return out;
}

/** Planters, bollards and the tower's plinth: opaque hardware on the deck. */
function hardware(): Box[] {
  const out: Box[] = [];
  const y = DECK;
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2 + Math.PI / 24;
    const gap = PLAZA.gates.some((g) => Math.abs((g * Math.PI) / 180 - a) < 0.22);
    if (gap) continue;
    const x = CX + Math.cos(a) * 112;
    const z = CZ + Math.sin(a) * 112;
    out.push({ x, y: y + 0.7, z, w: 22, h: 1.4, d: 2.4, ry: -a, color: RAMP.L4.base });
    out.push({ x, y: y + 1.5, z, w: 22, h: 0.16, d: 1.5, ry: -a, color: NEON.sodium });
  }
  // The tower's plinth: a raised band the building stands in, so its base is an
  // object and not a wall growing out of the floor.
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    out.push({
      x: CX + Math.cos(a) * 63,
      y: y + 0.9,
      z: CZ + Math.sin(a) * 63,
      w: 46,
      h: 1.8,
      d: 1.8,
      ry: -a,
      color: RAMP.L3.base
    });
  }
  // Kerb lights down both sides of the apron.
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 6; i += 1) {
      out.push({
        x: CX + sx * 17.4,
        y: 0.5,
        z: CZ + R + 12 + i * 14,
        w: 0.5,
        h: 0.12,
        d: 8,
        color: NEON.sodium
      });
    }
  }
  return out;
}

/** Holographic ad panels floating over the circle at 30-80 m. */
function holo(): Box[] {
  const out: Box[] = [];
  const spec: Array<[number, number, number, number, number, string]> = [
    [22, 78, 11, 15, 7, NEON.cyan],
    [64, 96, 17, 11, 13, NEON.magenta],
    [116, 70, 8, 9, 5, NEON.acid],
    [151, 100, 21, 16, 8, NEON.cyan],
    [204, 86, 12, 12, 6, NEON.magenta],
    [248, 104, 25, 10, 14, NEON.acid],
    [302, 74, 9, 13, 6, NEON.cyan],
    [338, 90, 18, 9, 11, NEON.magenta]
  ];
  for (const [deg, r, y, w, h, ink] of spec) {
    const a = (deg * Math.PI) / 180;
    const x = CX + Math.cos(a) * r;
    const z = CZ + Math.sin(a) * r;
    // Both plates turn to the same bearing: a panel whose frame faces the rim
    // and whose picture faces the plaza is a black rectangle at eye level.
    const ry = -a + Math.PI / 2;
    out.push({ ...plate(x, y, z, w + 1, h + 1, VALUES.K0), ry });
    out.push({ ...plate(x, y, z, w, h, ink), ry });
  }
  return out;
}

/**
 * The megatower's inhabited wall.
 *
 * The glb carries its own banded mass and no windows — at 600 m that is a dark
 * slab, and a megabuilding is the most inhabited thing in the frame. So its two
 * facing walls get a façade card: the city's own mass material with the lattice
 * on, at the same 4.2 m bay / 3.8 m floor as every other wall in the descent, so
 * the tower's windows are cut by the same rule and light at the same density as
 * the blocks around it.
 */
function TowerFacade() {
  const front = useMemo(() => massMaterial("violet", { facade: true }), []);
  const side = useMemo(() => massMaterial("violet", { facade: true }), []);
  return (
    <>
      <mesh material={front} position={[CX, TOWER.h / 2, CZ + TOWER.hz + 0.7]} renderOrder={1}>
        <planeGeometry args={[TOWER.hx * 2 - 1, TOWER.h - 1]} />
      </mesh>
      <mesh material={side} position={[CX + TOWER.hx + 0.7, TOWER.h / 2, CZ]} rotation={[0, Math.PI / 2, 0]} renderOrder={1}>
        <planeGeometry args={[TOWER.hz * 2 - 1, TOWER.h - 1]} />
      </mesh>
    </>
  );
}

/** Façade-scale boards on the megatower: the colour of the plaza, at height. */
function towerBoards(): Box[] {
  const out: Box[] = [];
  const z = CZ + TOWER.hz + 0.6;
  const spec: Array<[number, number, number, number, string]> = [
    [-26, 30, 22, 13, NEON.cyan],
    [18, 96, 30, 20, NEON.magenta],
    [-20, 140, 16, 11, NEON.acid]
  ];
  for (const [x, y, w, h, ink] of spec) {
    out.push({ ...plate(CX + x, y, z - 0.2, w + 1.6, h + 1.6, VALUES.K0) });
    out.push(plate(CX + x, y, z, w, h, ink));
  }
  return out;
}

export function Plaza() {
  const deckMat = useMemo(() => massMaterial("violet", { facade: false, screen: false, ao: false }), []);
  const deckGeo = useMemo(() => new CylinderGeometry(R, R * 1.03, DECK, 96, 1), []);
  const pave = useMemo(paving, []);
  const light = useMemo(glow, []);
  const hard = useMemo(hardware, []);
  const panels = useMemo(holo, []);
  const boards = useMemo(towerBoards, []);
  const paveGeo = useMemo(() => geometry(pave), [pave]);
  const glowGeo = useMemo(() => geometry(light), [light]);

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
      <mesh geometry={deckGeo} material={deckMat} position={[CX, DECK / 2, CZ]} />
      <mesh geometry={paveGeo} material={paveMat} />
      <mesh geometry={glowGeo} material={glowMat} renderOrder={2} />
      <Batched items={hard} />
      <Batched items={panels} />
      <Batched items={boards} />
      <TowerFacade />
      <Beams />
      <TowerSign />
      <Anchor />
    </group>
  );
}

/**
 * Searchlights crossing above the plaza, from the ring towers toward a point
 * over the tower. They are prisms, not sprites: at this altitude a beam is a
 * line, and a line is what the register draws.
 */
function Beams() {
  const beams = useMemo<Geo>(() => {
    const out: Geo = { pos: [], col: [] };
    const inks = [NEON.cyan, NEON.magenta, NEON.acid];
    PLAZA.gates.forEach((g, i) => {
      const a = ((g + 30) * Math.PI) / 180;
      const from: V3 = [CX + Math.cos(a) * (PLAZA.ring + 4), 58 + (i % 3) * 14, CZ + Math.sin(a) * (PLAZA.ring + 4)];
      const to: V3 = [CX - Math.cos(a) * 34, 132 + (i % 2) * 22, CZ - Math.sin(a) * 34];
      bar(out, from, to, 0.9, inks[i % inks.length]);
    });
    return out;
  }, []);
  const geo = useMemo(() => geometry(beams), [beams]);
  const mat = useMemo(
    () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, transparent: true, opacity: 0.72, depthWrite: false }),
    []
  );
  return <mesh geometry={geo} material={mat} renderOrder={3} />;
}

/** The megatower's blade: the face the rim looks at. */
const SIGN = { x: 30, z: CZ + TOWER.hz + 1.2, y: 46, w: 7.6, h: 32 };

function TowerSign() {
  const textures = useMemo(() => {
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

  return (
    <group position={[SIGN.x, 0, SIGN.z]}>
      <mesh position={[0, SIGN.y, 0]}>
        <boxGeometry args={[SIGN.w, SIGN.h, 0.6]} />
        <meshBasicMaterial map={textures} toneMapped={false} />
      </mesh>
      <mesh position={[-SIGN.w / 2 - 2.4, SIGN.y + SIGN.h / 2 - 2, 0]}>
        <boxGeometry args={[5, 0.5, 0.5]} />
        <meshBasicMaterial color={RAMP.L4.shade} toneMapped={false} />
      </mesh>
      <mesh position={[-SIGN.w / 2 - 2.4, SIGN.y - SIGN.h / 2 + 2, 0]}>
        <boxGeometry args={[5, 0.5, 0.5]} />
        <meshBasicMaterial color={RAMP.L4.shade} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * The blade is the page's own link. `#billboard-link` is a real anchor in the
 * DOM; every frame it is placed over the painted sign and hidden once the sign
 * leaves the frame, so nothing invisible is clickable.
 */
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
    const onScreen = ndc.z < 1 && Math.abs(ndc.x) < 1.05 && Math.abs(ndc.y) < 1.05 && dist < 420;
    if (!onScreen) {
      el.style.visibility = "hidden";
      return;
    }
    const fov = (camera as PerspectiveCamera).fov * (Math.PI / 180);
    const pxPerUnit = window.innerHeight / 2 / Math.tan(fov / 2) / dist;
    const heightPx = SIGN.h * pxPerUnit;
    const widthPx = heightPx * (SIGN.w / SIGN.h);
    const px = (ndc.x * 0.5 + 0.5) * window.innerWidth;
    const py = (-ndc.y * 0.5 + 0.5) * window.innerHeight;
    el.style.transform = `translate3d(${(px - widthPx / 2).toFixed(1)}px, ${(py - heightPx / 2).toFixed(1)}px, 0)`;
    el.style.width = `${widthPx.toFixed(1)}px`;
    el.style.height = `${heightPx.toFixed(1)}px`;
    el.style.visibility = "visible";
  });

  return null;
}
