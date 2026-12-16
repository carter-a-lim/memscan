import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { Batched, type Box } from "./batch";
import { NEON, RAMP, VALUES, mixHex } from "./manifest";
import { world } from "./state";

/**
 * The avenue's frontage, built as signage.
 *
 * The canyon's walls are masses seen edge-on, so anything painted flat on them
 * is foreshortened into a line. Every lit face here therefore stands square to
 * the street: letters, tubes and lightboxes all face down the avenue, and the
 * wall carries only the hardware behind them.
 *
 * The grammar is the one a block of Night City is built from. Blade signs
 * project from the shopfront between four and eight metres, each a column of
 * letter cells on a lit face with a dark back. Returns step the wall out square
 * every few units and carry a tube outline and a short name. Awnings run a lit
 * line along their lip; every doorway has a small lamp over it; and where the
 * frontage is tall enough, boards stack up the wall in a column, so the wall
 * reads as rhythm from the district station instead of as a plate.
 *
 * Letters are boxes, not a texture: a blade sign is a lamp bank, and at twenty
 * metres an eight cell letter is what a name is legible as. One geometry holds
 * the whole street with its colour in the vertex stream, so the frontage costs
 * one draw call. Mount it inside the world rig beside `Signs`: the group
 * carries the descent's altitude so the street stays where it is authored.
 */

/** The shopfront plane's distance from the avenue's centreline, world units. */
export const FRONTAGE = {
  face: 8,
  /** From the station above the canyon down to the plaza's mouth. */
  from: -520,
  to: -848
} as const;

/** The avenue's own surface: the plaza draws its kerb lines at this height. */
const GROUND = 0.06;
/** One shop unit: 22 m of frontage, which is two or three shopfronts. */
const STEP = 7;
const UNITS = Math.round((FRONTAGE.from - FRONTAGE.to) / STEP);

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const INKS = [NEON.sodium, NEON.cyan, NEON.magenta, NEON.acid, NEON.paper] as const;
const inkAt = (n: number) => INKS[Math.floor(hash(n) * INKS.length) % INKS.length];
/** A sign's own ground: dark enough to keep its value, tinted enough to read as lit. */
const groundOf = (ink: string) => mixHex(ink, VALUES.K0, 0.62);
/** Hardware in the shadow of a lamp reads one step above the black. */
const dimOf = (ink: string) => mixHex(ink, VALUES.K0, 0.72);

/**
 * Four cells by five: enough shape that a name is a name and not a dashed bar,
 * small enough that the whole avenue of them is one buffer.
 */
const GLYPHS: Record<string, readonly string[]> = {
  A: ["0110", "1001", "1111", "1001", "1001"],
  C: ["0110", "1000", "1000", "1000", "0110"],
  E: ["1111", "1000", "1110", "1000", "1111"],
  F: ["1111", "1000", "1110", "1000", "1000"],
  G: ["0110", "1000", "1011", "1001", "0110"],
  I: ["1111", "0110", "0110", "0110", "1111"],
  M: ["1001", "1111", "1111", "1001", "1001"],
  N: ["1001", "1101", "1111", "1011", "1001"],
  O: ["0110", "1001", "1001", "1001", "0110"],
  P: ["1110", "1001", "1110", "1000", "1000"],
  R: ["1110", "1001", "1110", "1010", "1001"],
  S: ["0111", "1000", "0110", "0001", "1110"],
  T: ["1111", "0110", "0110", "0110", "0110"],
  U: ["1001", "1001", "1001", "1001", "0110"],
  V: ["1001", "1001", "1001", "0110", "0110"],
  W: ["1001", "1001", "1111", "1111", "1001"],
  Y: ["1001", "1001", "0110", "0110", "0110"],
  " ": ["0000", "0000", "0000", "0000", "0000"]
};

/**
 * A name in cells. `axis` is the direction the letters advance: down a blade,
 * or along a fascia. The cell pitch carries the tracking, so a column of eight
 * letters is one height whatever the word.
 */
function spell(
  out: Box[],
  word: string,
  ink: string,
  x: number,
  y: number,
  z: number,
  cell: number,
  axis: "x" | "y"
) {
  const gap = cell * 1.18;
  for (let i = 0; i < word.length; i += 1) {
    const rows = GLYPHS[word[i]];
    if (!rows) continue;
    for (let r = 0; r < rows.length; r += 1) {
      for (let c = 0; c < rows[r].length; c += 1) {
        if (rows[r][c] !== "1") continue;
        const u = (c - 1.5) * gap;
        const v = (2 - r) * gap;
        out.push({
          x: axis === "y" ? x + u : x + i * cell * 5.2 + u,
          y: axis === "y" ? y - i * cell * 6.4 + v : y + v,
          z,
          w: cell * 0.88,
          h: cell * 0.88,
          d: 0.028,
          color: ink
        });
      }
    }
  }
}

/** A bar: the unit of every tube, rule, arm and bracket in this file. */
const bar = (out: Box[], x: number, y: number, z: number, w: number, h: number, d: number, color: string) =>
  out.push({ x, y, z, w, h, d, color });

/**
 * A rectangle in tube, on a face that looks down the street. Four bars, no
 * fill: a neon sign is a line, and the inside stays the dark it hangs on.
 */
function tube(out: Box[], x: number, y: number, z: number, w: number, h: number, t: number, color: string) {
  bar(out, x, y + h / 2, z, w, t, t, color);
  bar(out, x, y - h / 2, z, w, t, t, color);
  bar(out, x - w / 2, y, z, t, h, t, color);
  bar(out, x + w / 2, y, z, t, h, t, color);
}

/**
 * A blade: a sign square to the street, its face out at z, its back on the
 * wall. `drop` is where the top of the blade hangs, which is what keeps a four
 * letter and an eleven letter blade coming off the same bracket line.
 */
function blade(
  out: Box[],
  side: 1 | -1,
  z: number,
  name: string,
  ink: string,
  drop: number,
  reach = 1.25
) {
  const at = (proud: number) => side * FRONTAGE.face - side * proud;
  const x = at(reach / 2);
  // The cells shrink with the name, so a long one hangs from the same bracket
  // and stays inside a shopfront's height instead of running up the wall.
  const cell = Math.min(0.078, (4.2 - 0.34) / (name.length * 6.4));
  const h = name.length * cell * 6.4 + 0.34;
  const top = drop - 0.2;
  const y = top - h / 2;

  // The body is the dark back; the face plate is the lit one, so the blade has
  // an edge at both ends instead of being one flat card of light.
  bar(out, x, y, z, reach, h, 0.16, RAMP.K1.shade);
  bar(out, x, y, z + 0.095, reach - 0.08, h - 0.1, 0.02, groundOf(ink));
  tube(out, x, y, z + 0.11, reach - 0.1, h - 0.12, 0.05, ink);
  spell(out, name, ink, x, top - 0.3, z + 0.11, cell, "y");

  // Two arms back to the wall, and a lamp under the bracket so the blade is
  // read as hung from the building rather than floating beside it.
  bar(out, at(0.06), top + 0.1, z, 0.5, 0.06, 0.06, RAMP.L4.light);
  bar(out, at(0.06), top - h - 0.14, z, 0.5, 0.06, 0.06, RAMP.L4.light);
  bar(out, at(0.2), top - h - 0.24, z, 0.16, 0.07, 0.16, dimOf(ink));
}

/**
 * One shop unit: the band a person walks past. Plinth, panes, fascia, an awning
 * with a lit lip over half of them, a door with a lamp over a third.
 */
function shopUnit(out: Box[], side: 1 | -1, z: number, n: number) {
  const at = (proud: number) => side * FRONTAGE.face - side * proud;
  const r = hash(n);
  const ink = inkAt(n);
  const tone = r < 0.5 ? RAMP.L3.shade : RAMP.L4.shade;

  // The band the signage hangs on. It stands proud of the wall behind it, which
  // is what gives the street a surface of its own at eye level.
  bar(out, at(-0.8), GROUND + 1.6, z, 1.6, 3.2, STEP * 0.97, tone);
  bar(out, at(-0.8), GROUND + 3.2, z, 1.9, 0.12, STEP * 0.97, RAMP.L4.shade);
  // One lit edge along the top of the arcade, unbroken down both walls. At the
  // district station this line is what says "street" from above: the shopfronts
  // themselves are too small to read there, and a road with no edge is a slot.
  bar(out, at(-0.02), GROUND + 3.24, z, 0.1, 0.05, STEP, mixHex(NEON.paper, RAMP.L3.base, 0.55));
  bar(out, at(0.04), GROUND + 0.16, z, 0.24, 0.32, STEP * 0.98, RAMP.K0.light);

  // Shop window: three panes with dark piers between them, lit on their own
  // hash. One wide bright band at eye level reads as a wall of paint; a run of
  // openings reads as a shop.
  for (let p = 0; p < 3; p += 1) {
    const lit = hash(n + p * 13);
    if (lit < 0.28) continue;
    // A shop window is glass with a room behind it, not a white panel: the
    // paper cell is cut well back and one pane of the three carries the ink, so
    // the band reads as openings rather than as a painted stripe.
    const paneInk = p === 1 ? mixHex(ink, VALUES.K0, 0.3) : mixHex(NEON.paper, VALUES.K0, 0.58);
    bar(out, at(0.06), GROUND + 0.92, z + (p - 1) * STEP * 0.26, 0.05, 0.72, STEP * 0.2, paneInk);
  }
  bar(out, at(0.1), GROUND + 1.44, z, 0.24, 0.28, STEP * 0.92, RAMP.K1.base);
  bar(out, at(0.14), GROUND + 1.3, z, 0.1, 0.05, STEP * 0.86, dimOf(ink));

  if (r < 0.55) {
    // Awning: a hard plate out over the pavement with the light on its lip.
    // The lip is a line, not a rail: it runs short of its neighbours and it is
    // dimmer than a blade, because forty of them down one wall was a yellow
    // stripe across the bottom of the frame rather than forty awnings.
    const lip = mixHex(ink, VALUES.K0, 0.5);
    bar(out, at(0.72), GROUND + 1.72, z, 1.44, 0.05, STEP * 0.66, RAMP.K1.base);
    bar(out, at(1.4), GROUND + 1.66, z, 0.06, 0.07, STEP * 0.66, lip);
    bar(out, at(1.4), GROUND + 1.58, z, 0.05, 0.08, STEP * 0.66, mixHex(lip, VALUES.K0, 0.6));
    for (const p of [-1, 1]) {
      bar(out, at(0.72), GROUND + 1.82, z + p * STEP * 0.26, 1.4, 0.04, 0.04, RAMP.L4.shade);
    }
  }

  if (r < 0.4) {
    // Doorway: a black opening between two jambs, with the lamp over the head
    // of it. The lamp is the only thing at this height that is not the window.
    const dz = z + STEP * 0.16;
    bar(out, at(0.12), GROUND + 0.66, dz, 0.1, 1.2, 0.62, VALUES.K0);
    for (const p of [-1, 1]) {
      bar(out, at(0.16), GROUND + 0.72, dz + p * 0.36, 0.14, 1.32, 0.09, RAMP.L4.light);
    }
    bar(out, at(0.16), GROUND + 1.42, dz, 0.14, 0.12, 0.84, RAMP.L4.light);
    bar(out, at(0.2), GROUND + 1.34, dz, 0.16, 0.14, 0.46, NEON.sodium);
  }
}

/**
 * A return: the frontage steps out square to the street, and the step is the
 * one surface in the street with a face a lens can read at any distance. A tube
 * outline over a black field and a short name go on it, at the height a person
 * turns their head. The field matters: a tube on nothing reads as an empty
 * picture frame.
 */
function shopReturn(out: Box[], side: 1 | -1, z: number, n: number) {
  const at = (proud: number) => side * FRONTAGE.face - side * proud;
  const ink = inkAt(n + 2);
  const face = z + 0.24;
  bar(out, at(0.7), GROUND + 1.6, z, 1.5, 3.2, 0.42, RAMP.L3.shade);
  bar(out, at(0.7), GROUND + 3.24, z, 1.7, 0.1, 0.5, RAMP.L4.shade);
  bar(out, at(0.74), GROUND + 1.85, face + 0.02, 1.02, 1.52, 0.02, RAMP.K1.shade);
  tube(out, at(0.74), GROUND + 1.85, face, 1.02, 1.52, 0.05, ink);
  spell(out, n % 2 === 0 ? "VORA" : "MEMS", ink, at(0.74), GROUND + 2.38, face + 0.04, 0.072, "y");
  bar(out, at(0.74), GROUND + 1.02, face + 0.02, 0.86, 0.05, 0.03, dimOf(ink));
}

/**
 * A board column: three or four screens stacked up the wall at one station,
 * stepping out as they climb. This is the shape the 47 m and 405 m frames read
 * as signage — a single plate per wall is a sticker, a stack is a city.
 *
 * Each board is a tube box over a black field with one bar of light inside it,
 * not a filled rectangle. At three hundred metres a filled plate is a coloured
 * slab lying on the wall; a lit outline with a bright bar is a sign.
 */
function boardColumn(out: Box[], side: 1 | -1, z: number, n: number) {
  const at = (proud: number) => side * FRONTAGE.face - side * proud;
  const mast = mixHex(NEON.paper, RAMP.L4.base, 0.62);
  const count = 2 + Math.floor(hash(n + 9) * 3);
  bar(out, at(0.5), GROUND + 7.4, z, 0.34, 10.4, 0.34, RAMP.L4.shade);
  for (let i = 0; i < count; i += 1) {
    const y = GROUND + 5.2 + i * 2.5;
    const w = 2.1 - i * 0.2;
    const h = 1.7 - i * 0.18;
    const proud = 0.62 + i * 0.18;
    const ink = inkAt(n + i);
    // Frame, then the black field the tube is drawn on, then the light.
    bar(out, at(proud), y, z + 0.2, w + 0.2, h + 0.2, 0.22, RAMP.L3.shade);
    bar(out, at(proud), y, z + 0.32, w, h, 0.02, RAMP.K1.shade);
    tube(out, at(proud), y, z + 0.34, w - 0.12, h - 0.12, 0.045, ink);
    bar(out, at(proud), y - h * 0.18, z + 0.34, w * 0.52, h * 0.16, 0.02, ink);
    for (let k = 0; k < 3; k += 1) {
      bar(out, at(proud), y + h * 0.24, z + 0.34, w * 0.12, h * 0.12, 0.02, mixHex(NEON.paper, VALUES.K0, 0.3));
    }
    bar(out, at(0.5), y, z, 0.4, 0.09, 0.09, mast);
  }
}

/**
 * The blades, in the order the descent passes them. Both walls are armed, and
 * every one of them names something Carter built: the frontage is not a set,
 * it is the index of his work read at walking pace.
 */
const BLADES: ReadonlyArray<{ z: number; side: 1 | -1; name: string; ink: string; drop: number }> = [
  { z: -824, side: 1, name: "VOCAVIEW", ink: NEON.sodium, drop: 5.4 },
  { z: -830, side: -1, name: "OFFMENU", ink: NEON.acid, drop: 5.4 },
  // The run the district station looks down: a blade every dozen units on both
  // walls, so the avenue carries three or four lit signs at three depths.
  { z: -806, side: -1, name: "VORA", ink: NEON.cyan, drop: 4.6 },
  { z: -752, side: 1, name: "MEMS", ink: NEON.paper, drop: 4.8 },
  { z: -730, side: -1, name: "OFFMENU", ink: NEON.magenta, drop: 5.2 },
  { z: -708, side: 1, name: "VORA", ink: NEON.acid, drop: 4.4 },
  { z: -796, side: 1, name: "MEMS", ink: NEON.paper, drop: 4.4 },
  { z: -784, side: -1, name: "VORA", ink: NEON.cyan, drop: 4.6 },
  { z: -762, side: 1, name: "OFFMENU", ink: NEON.magenta, drop: 5.0 },
  { z: -742, side: -1, name: "VOCAVIEW", ink: NEON.acid, drop: 4.2 },
  { z: -718, side: 1, name: "CAMPUSCOMPASS", ink: NEON.cyan, drop: 5.8 },
  { z: -694, side: -1, name: "MEMS", ink: NEON.sodium, drop: 4.4 },
  { z: -664, side: 1, name: "VORA", ink: NEON.paper, drop: 4.8 },
  { z: -640, side: -1, name: "OFFMENU", ink: NEON.sodium, drop: 6.0 },
  { z: -606, side: 1, name: "VOCAVIEW", ink: NEON.magenta, drop: 4.6 },
  { z: -578, side: -1, name: "CAMPUSCOMPASS", ink: NEON.acid, drop: 6.2 },
  { z: -546, side: 1, name: "MEMS", ink: NEON.cyan, drop: 4.2 },
  { z: -528, side: -1, name: "VORA", ink: NEON.sodium, drop: 4.6 }
];

const COLUMNS: ReadonlyArray<{ z: number; side: 1 | -1 }> = [
  { z: -818, side: 1 },
  { z: -790, side: -1 },
  { z: -762, side: 1 },
  { z: -734, side: -1 },
  { z: -706, side: 1 },
  { z: -678, side: -1 },
  { z: -650, side: 1 },
  { z: -622, side: -1 },
  { z: -594, side: 1 },
  { z: -566, side: -1 }
];

function frontage(): Box[] {
  const out: Box[] = [];
  for (const side of [1, -1] as const) {
    for (let i = 0; i < UNITS; i += 1) {
      const z = FRONTAGE.from - (i + 0.5) * STEP;
      shopUnit(out, side, z, i * 2 + (side > 0 ? 0 : 1));
      // A return every third unit, on the far side of it, so the wall steps
      // out at the rhythm a street actually has rather than at the shop's own.
      if (i % 3 === 1) shopReturn(out, side, z + STEP * 0.5, i + (side > 0 ? 0 : 5));
    }
  }
  for (const b of BLADES) blade(out, b.side, b.z, b.name, b.ink, b.drop);
  for (const c of COLUMNS) boardColumn(out, c.side, c.z, Math.abs(c.z));
  return out;
}

export function Dressing() {
  const group = useRef<Group | null>(null);
  const parts = useMemo(frontage, []);

  useFrame(() => {
    if (group.current) group.current.position.y = -world.alt;
  });

  return (
    <group ref={group}>
      <Batched items={parts} />
    </group>
  );
}
