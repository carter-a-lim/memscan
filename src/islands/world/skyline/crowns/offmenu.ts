/**
 * OFFMENU's crown: three trays, each turned eight degrees from the one below.
 *
 * The tower's identity is the turn â€” the market hall carries a shaft of three
 * stacked plates, and the plates twist as they rise. At 239 m the mass of a
 * plate is a slab the ink pass cannot outline, so the crown says the same thing
 * in light: at the top of each plate a sodium tray oversails the wall, and each
 * tray sits at a different yaw. Read from below, three trays step round a
 * quarter of an eighth turn each and the skyline gets a silhouette the other
 * four towers do not have.
 *
 * The magenta marks are the turn made explicit: one bar at the same corner of
 * each tray, so the twist shows as three ticks walking outward rather than as
 * one ambiguous shape, and they are RED because a corner cut in a market is a
 * hot colour, not a sign face.
 *
 * The belt at 96 m is the one horizontal the shaft gets: a thin sodium ring on
 * the lowest plate, which is the only part of the tower the street can see at
 * eye level.
 *
 * Units are site units in the model's own frame (x right, y up from the tower's
 * foot, z toward the street); metres are multiplied by ALT_SCALE. Everything
 * here lands in the four emissive slots HeroModels merges by material name, so
 * the crown costs no draw call. `scripts/blender/crown-offmenu.mjs` writes
 * exactly these boxes into `public/models/hero-offmenu.glb`, which is where the
 * engine reads them; this file is the source of that geometry.
 */
import { ALT_SCALE } from "../../manifest";
import type { CrownBox } from "../crown";

/** Metres to the model's own units. */
const M = ALT_SCALE;

/** The bar section: thick enough to be a line at 239 m, inside the 0.4-1.6 m contract. */
const BAR = 1.6;

/** How far a tray oversails the wall under it. */
const OVER = 4.5;

/** Half the opening cut out of each tray at the street corner. */
const GAP = 5.5;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** A point in a tray's own frame, placed in the model's frame at that tray's yaw. */
function place(x: number, z: number, yawDeg: number): [number, number] {
  const a = rad(yawDeg);
  return [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
}

/**
 * One tray: four sodium bars round a rectangle at height `y`, turned `yaw` about
 * its own centre.
 *
 * The frame is **open at one corner** — the street corner, where the two bars
 * stop `GAP` short of meeting. A closed rectangle reads as a plate; a frame
 * with a corner missing reads as a frame, and because every tray is missing the
 * same corner of its own turned footprint, the notch walks round the stack and
 * the twist is legible even when the bars themselves are only 5 px wide.
 */
function tray(hx: number, hy: number, y: number, yaw: number): CrownBox[] {
  const [fx, fz] = place(0, hy, yaw);
  const [bx, bz] = place(0, -hy, yaw);
  const [rx, rz] = place(hx, 0, yaw);
  const [lx, lz] = place(-hx, 0, yaw);
  return [
    { x: fx * M, y: y * M, z: fz * M, w: (hx * 2 + BAR * 2) * M, h: BAR * M, d: BAR * M, slot: "LIT", rotY: rad(yaw) },
    { x: bx * M, y: y * M, z: bz * M, w: (hx * 2 - GAP * 2) * M, h: BAR * M, d: BAR * M, slot: "LIT", rotY: rad(yaw) },
    { x: rx * M, y: y * M, z: rz * M, w: BAR * M, h: BAR * M, d: (hy * 2 - GAP * 2) * M, slot: "LIT", rotY: rad(yaw) },
    { x: lx * M, y: y * M, z: lz * M, w: BAR * M, h: BAR * M, d: (hy * 2 + BAR * 2) * M, slot: "LIT", rotY: rad(yaw) }
  ];
}

/**
 * The corner blade: a sodium post standing up out of the tray's notch.
 *
 * The trays are rims, and a rim seen from the street is 2-3 px of edge — a line,
 * but a line the tower's own setback bands already draw. The blade is the
 * vertical a tower with a twist needs: 14 m of lit post at the corner each
 * plate is cut away from, so the three corners of the three plates read as
 * three posts walking round the stack instead of as one banded shaft.
 */
function blade(hx: number, hy: number, y: number, yaw: number): CrownBox {
  const [x, z] = place(hx - GAP * 0.5, -(hy - GAP * 0.5), yaw);
  return { x: x * M, y: (y + 5) * M, z: z * M, w: 1.4 * M, h: 14 * M, d: 1.4 * M, slot: "LIT", rotY: rad(yaw) };
}

/**
 * The corner mark: a magenta bar standing on the tray's street corner, riding
 * the same yaw so it names the plate's own turn rather than the tower's slot.
 *
 * It is 9 m tall because 5.4 m was a 4 px fleck at 239 m: the tick is only
 * legible as a corner if it is long enough to out-run the antialiasing, and a
 * long thin bar is still a line, not a wash.
 */
function tick(hx: number, hy: number, y: number, yaw: number): CrownBox {
  const [x, z] = place(hx - GAP * 0.5, -(hy - GAP * 0.5), yaw);
  return { x: x * M, y: (y + 3) * M, z: z * M, w: 1.4 * M, h: 12 * M, d: 1.4 * M, slot: "RED", rotY: rad(yaw) };
}

/** One belt ring on the lowest plate, hugging the wall. */
function belt(hx: number, hy: number, y: number, h: number, d: number): CrownBox[] {
  return [
    { x: 0, y: y * M, z: hy * M, w: (hx * 2 + d) * M, h: h * M, d: d * M, slot: "LIT" },
    { x: 0, y: y * M, z: -hy * M, w: (hx * 2 + d) * M, h: h * M, d: d * M, slot: "LIT" },
    { x: hx * M, y: y * M, z: 0, w: d * M, h: h * M, d: (hy * 2 - d) * M, slot: "LIT" },
    { x: -hx * M, y: y * M, z: 0, w: d * M, h: h * M, d: (hy * 2 - d) * M, slot: "LIT" }
  ];
}

// The plates, as built: half extents and tops in metres, from hero_offmenu.py.
const PLATES = [
  { top: 120, hx: 40, hy: 34 },
  { top: 180, hx: 34, hy: 29 },
  { top: 214, hx: 28, hy: 24 }
];

/** The crown board the roof rig stands on: it is what the skyline actually ends at. */
const BOARD = { y: 218, hx: 32, hy: 28 };

/**
 * The three trays: one per plate, at 0, 8 and 16 degrees, plus the roof tray on
 * the board. They sit a bar's height below each plate's top so the sodium line
 * is the edge, not a stripe across the wall below it.
 */
export const CROWN_BOXES: CrownBox[] = [
  ...tray(PLATES[0].hx + OVER, PLATES[0].hy + OVER, PLATES[0].top + BAR * 0.5, 0),
  ...tray(PLATES[1].hx + OVER, PLATES[1].hy + OVER, PLATES[1].top + BAR * 0.5, 8),
  ...tray(BOARD.hx + OVER, BOARD.hy + OVER, BOARD.y + BAR * 0.5, 16),
  blade(PLATES[0].hx + OVER, PLATES[0].hy + OVER, PLATES[0].top, 0),
  blade(PLATES[1].hx + OVER, PLATES[1].hy + OVER, PLATES[1].top, 8),
  blade(BOARD.hx + OVER, BOARD.hy + OVER, BOARD.y, 16),
  tick(PLATES[0].hx + OVER, PLATES[0].hy + OVER, PLATES[0].top, 0),
  tick(PLATES[1].hx + OVER, PLATES[1].hy + OVER, PLATES[1].top, 8),
  tick(BOARD.hx + OVER, BOARD.hy + OVER, BOARD.y, 16),
  ...belt(PLATES[0].hx, PLATES[0].hy, 96, 1.2, 0.8)
];
