/**
 * The five names on the five crowns, as boxes in absolute site units.
 *
 * A sign on a tower is geometry, not canvas text in a texture (memscan#19): the
 * letters are `names.ts`'s stroke alphabet turned into boxes, two slots and no
 * new mesh — `LIT` for the sodium letters and the tower's *other* mass family
 * for the board behind them, so a dark plate sits under a lit name. Merge them
 * into the hero family meshes and the draw calls do not move.
 *
 * Everything that positions a name is measured, not picked:
 *
 *  - the line each plate stands on, in its tower's own model frame, from a
 *    0.25-unit downward-raycast height map of that tower's crown;
 *  - `seat`, the roof height under that line; `left` and `right`, how far the
 *    roof stays at that height either side before it steps or ends — so the
 *    board's base is always over roof, never over the parapet;
 *  - `rail`, the biggest step under the board's own footprint, filled by a
 *    recessed base rail so nothing floats over a roof step.
 *
 * The cap height is then whatever fills the crown's own flat run: the board is
 * `INSET` of that run wide, and the letters take the rest after a `SIDE` margin
 * at each end. One rule for all five, so they read as one system.
 *
 * The size this buys, measured on frame 1739 (fov 100 at 1440×900, camera at
 * `ANCHOR`) is in `MEMSCAN`'s report: cap heights of 8–16 px against a 14 px
 * target, and the reason a crown name cannot be read as a word in that frame at
 * all — see the note on `ANCHOR`.
 */

import slots from "../heroes.json";
import { STREET, worldFrame } from "../cutscene/frame";
import { CAP_CELLS, strokes } from "./names";

/** The four emissive slots a hero mesh may carry. Signs use three of them. */
export type NameSlot = "LIT" | "L3" | "L4";

/**
 * One box, in absolute site units.
 *
 * `x, y, z` is the box's centre. `w, h, d` are its full extents before the yaw,
 * and `rotY` turns it about its own centre, about Y. So a merge is
 * `new BoxGeometry(w, h, d).rotateY(rotY).translate(x, y, z)`, and every box of
 * one name carries that name's yaw.
 */
export interface NameBox {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  slot: NameSlot;
  rotY: number;
}

/**
 * Where the names are lit for: the street shot's own lens at frame 1739, in
 * cutscene metres, mapped through the one map in `cutscene/frame.ts`.
 *
 * This is a yaw and nothing else. At that frame the crowns sit 44–62° off the
 * lens axis, and a vertical plate has no pitch freedom here, so a name on a
 * crown is seen rotated and foreshortened however it is turned: facing the
 * street is the best of the available yaws, not a fix for the frame.
 */
const ANCHOR = worldFrame([3.2, -STREET + 3.4, 583.2]);

/** Board width as a share of the crown's measured flat run. */
const INSET = 0.94;
/** Board margin at each end, in cap heights. */
const SIDE = 0.42;
/** Board and letter thickness, in cap heights, with a floor in site units. */
const BOARD_DEPTH = 0.07;
const LETTER_DEPTH = 0.05;

interface Hero {
  slug: string;
  position: [number, number, number];
  rotationY: number;
}

const HEROES = slots as unknown as Hero[];

interface Crown {
  slug: string;
  name: string;
  /** The tower's own mass family. The board takes the other one. */
  family: "L3" | "L4";
  /** The plate's line on the crown, `[x, z]` in the model's own frame. */
  line: [number, number];
  /** The roof height under that line, site units. */
  seat: number;
  /** How far the roof holds that height either side of the line, site units. */
  left: number;
  right: number;
  /** The biggest step under the board's footprint, site units. */
  rail: number;
}

/**
 * Measured off the five GLBs. `seat`, `left`, `right` and `rail` are raycasts
 * against the delivered meshes at the towers' own scale, so they follow the
 * models if the models are rebuilt.
 */
const CROWNS: Crown[] = [
  {
    slug: "hero-mems",
    name: "MEMS",
    family: "L4",
    line: [2.25, 6.0],
    seat: 190.56,
    left: 6.0,
    right: 5.8,
    rail: 0.25
  },
  {
    slug: "hero-vocaview",
    name: "VOCAVIEW",
    family: "L3",
    line: [0, 6.0],
    seat: 91.45,
    left: 7.8,
    right: 7.0,
    rail: 0.26
  },
  {
    slug: "hero-vora",
    name: "VORA",
    family: "L4",
    line: [17.0, 0],
    seat: 113.05,
    left: 5.8,
    right: 8.0,
    rail: 0.25
  },
  {
    slug: "hero-offmenu",
    name: "OFFMENU",
    family: "L3",
    line: [0.3, 5.0],
    seat: 68.27,
    left: 3.0,
    right: 5.2,
    rail: 0.25
  },
  {
    slug: "hero-campuscompass",
    name: "CAMPUSCOMPASS",
    family: "L4",
    line: [0, -3.5],
    seat: 63.85,
    left: 2.8,
    right: 7.2,
    rail: 0.69
  }
];

const rotate = (x: number, z: number, degrees: number): [number, number] => {
  const c = Math.cos((degrees * Math.PI) / 180);
  const s = Math.sin((degrees * Math.PI) / 180);
  return [x * c + z * s, -x * s + z * c];
};

const invert = (x: number, z: number, degrees: number): [number, number] => rotate(x, z, -degrees);

/**
 * The five names, every box of every plate, in absolute site units.
 *
 * Nothing here touches three, a material or a mesh: the caller merges the boxes
 * into the four hero family meshes by `slot`.
 */
export function towerNameBoxes(): NameBox[] {
  const out: NameBox[] = [];

  for (const crown of CROWNS) {
    const hero = HEROES.find((h) => h.slug === crown.slug);
    if (!hero) throw new Error(`skyline: no hero slot for ${crown.slug}`);

    // The plate's own frame: `across` is the name's baseline, `along` faces the
    // street. Both start at the measured line and live in model space, where the
    // measurement was taken.
    const [mx, mz] = rotate(crown.line[0], crown.line[1], hero.rotationY);
    const base = [hero.position[0] + mx, crown.seat, hero.position[2] + mz] as const;
    const yaw = Math.atan2(ANCHOR[0] - base[0], ANCHOR[2] - base[2]);
    const across: [number, number] = [Math.cos(yaw), -Math.sin(yaw)];
    const [ax, az] = invert(across[0], across[1], hero.rotationY);
    const [ex, ez] = invert(Math.sin(yaw), Math.cos(yaw), hero.rotationY);

    // The plate is centred on the flat run, not on the line it was measured from,
    // so a lopsided run cannot hang the board off one end.
    const cx = crown.line[0] + ax * ((crown.right - crown.left) / 2);
    const cz = crown.line[1] + az * ((crown.right - crown.left) / 2);

    const { strokes: cellRuns, cells } = strokes(crown.name);
    const boardW = (crown.left + crown.right) * INSET;
    const cap = boardW / (cells / CAP_CELLS + SIDE * 2);
    const cell = cap / CAP_CELLS;
    const side = cap * SIDE;
    const boardH = cap + side * 2;
    const boardD = Math.max(0.16, cap * BOARD_DEPTH);
    const letterD = Math.max(0.11, cap * LETTER_DEPTH);
    const board: "L3" | "L4" = crown.family === "L4" ? "L3" : "L4";

    /** Plate space to a site box: `u` along the baseline, `v` up from the seat. */
    const put = (u: number, v: number, n: number, w: number, h: number, d: number, slot: NameSlot) => {
      const [wx, wz] = rotate(cx + ax * u + ex * n, cz + az * u + ez * n, hero.rotationY);
      out.push({
        x: hero.position[0] + wx,
        y: v,
        z: hero.position[2] + wz,
        w,
        h,
        d,
        slot,
        rotY: yaw
      });
    };

    // The base rail: the step under the board, sunk a quarter unit into the roof.
    put(0, crown.seat - crown.rail / 2, 0, boardW, crown.rail, boardD * 0.7, board);
    // The board the name reads against.
    put(0, crown.seat + boardH / 2, 0, boardW, boardH, boardD, board);

    // The letters, standing proud of the board's street face.
    const x0 = -(cells * cell) / 2;
    for (const run of cellRuns) {
      put(
        x0 + (run.col + run.span / 2) * cell,
        crown.seat + side + cap - (run.row + 0.5) * cell,
        boardD / 2 + letterD / 2,
        run.span * cell,
        cell,
        letterD,
        "LIT"
      );
    }
  }

  return out;
}

/** The measured crowns, for a caller that wants to check the seating itself. */
export const CROWN_SIGNS = CROWNS;
