/**
 * The five names on the five crowns, as boxes in absolute site units.
 *
 * A sign on a tower is geometry, not canvas text in a texture (memscan#19): the
 * letters are `names.ts`'s stroke alphabet turned into boxes, two slots and no
 * new mesh — `LIT` for the sodium letters and the tower's *other* mass family
 * for the board behind them, so a dark plate sits under a lit name. Merge them
 * into the hero family meshes and the draw calls do not move.
 *
 * **Two decks.** The cap height used to come off the plate's width, so a long
 * name on a narrow crown was small by arithmetic: thirteen glyphs at five cells
 * each is 41 cells, and on CAMPUSCOMPASS's crown that is a 2 px cap at the
 * street frame. Each name is now set as two rows — the same word, the second
 * row under the first — which halves the glyph count per row and roughly
 * doubles the cap inside the same crown width. The break is typography, not
 * arithmetic: `CAMPUS`/`COMPASS` where a reader expects it, `VOCA`/`VIEW`,
 * `OFF`/`MENU`, and even splits for the four-letter names. Both rows are
 * centred on the board, so the lockup reads as one sign.
 *
 * Everything that positions a name is measured, not picked:
 *
 *  - the line each plate stands on, in its tower's own model frame, from a
 *    0.25-unit downward-raycast height map of that tower's crown;
 *  - `seat`, the roof height under that line; `left` and `right`, how far the
 *    roof under the plate's *own footprint* holds that height either side before
 *    it steps or ends — the band, not a single line under the letters, so no
 *    corner of a board can hang over a parapet;
 *  - `rail`, the biggest step under the board's own footprint, filled by a
 *    recessed base rail sunk a quarter unit into all of it.
 *
 * The cap height is then whatever fills the crown's own flat run: the board is
 * `INSET` of that run wide, and the letters take the rest after a `SIDE` margin
 * at each end. One rule for all five, so they read as one system.
 *
 * The size this buys, measured on frame 1739 (fov 100 at 1440×900, camera at
 * `ANCHOR`) by connected-component PCA of the lit lettering on a black gate
 * frame, is in the report: MEMS 18.0, VOCAVIEW 15.8, VORA 25.1, OFFMENU 16.0 and
 * CAMPUSCOMPASS 5.5 px. The last one cannot reach 14 inside its crown at any
 * line the crown holds: its top deck's longest free band is 8.5 units, and a
 * 6/7 split at 41 cells needs 20.9 units for a 14 px cap. See the note on
 * `ANCHOR` for the other half of that story — the frame's roll.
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

/** Board width as a share of the crown's measured free band. */
const INSET = 0.94;
/** Board margin at each end, in cap heights. */
const SIDE = 0.34;
/** Gap between the two decks, in cap heights. */
const GAP = 0.62;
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
  /** The word as two rows. Glyph count per row sets the cap. */
  decks: readonly [string, string];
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
 * Measured off the five GLBs, at the ring the towers now stand on: `seat`,
 * `left`, `right` and `rail` are raycasts against the delivered meshes at the
 * towers' own scale, so they follow the models if the models are rebuilt.
 * `left`/`right` are the band under the plate's own footprint — the towers that
 * moved took their plate's baseline direction with them, and VORA,
 * OFFMENU and CAMPUSCOMPASS were re-seated on the longest band their crown
 * holds at the current yaw.
 */
const CROWNS: Crown[] = [
  {
    slug: "hero-mems",
    name: "MEMS",
    decks: ["ME", "MS"],
    family: "L4",
    line: [2.25, 6.0],
    seat: 190.56,
    left: 6.0,
    right: 5.75,
    rail: 0.25
  },
  {
    slug: "hero-vocaview",
    name: "VOCAVIEW",
    decks: ["VOCA", "VIEW"],
    family: "L3",
    line: [0, 6.0],
    seat: 91.45,
    left: 9.0,
    right: 9.0,
    rail: 0.25
  },
  {
    slug: "hero-vora",
    name: "VORA",
    decks: ["VO", "RA"],
    family: "L4",
    line: [17.5, -1.0],
    seat: 113.05,
    left: 2.5,
    right: 12.5,
    rail: 0.25
  },
  {
    slug: "hero-offmenu",
    name: "OFFMENU",
    decks: ["OFF", "MENU"],
    family: "L3",
    line: [7.75, -0.25],
    seat: 68.27,
    left: 8.0,
    right: 8.0,
    rail: 0.25
  },
  {
    slug: "hero-campuscompass",
    name: "CAMPUSCOMPASS",
    decks: ["CAMPUS", "COMPASS"],
    family: "L4",
    line: [1.75, -8.5],
    seat: 63.42,
    left: 6.25,
    right: 2.25,
    rail: 0.25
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

    // The plate is centred on the free band, not on the line it was measured
    // from, so a lopsided band cannot hang the board off one end.
    const cx = crown.line[0] + ax * ((crown.right - crown.left) / 2);
    const cz = crown.line[1] + az * ((crown.right - crown.left) / 2);

    const decks = crown.decks.map((deck) => strokes(deck));
    const widest = Math.max(...decks.map((deck) => deck.cells));
    const boardW = (crown.left + crown.right) * INSET;
    const cap = boardW / (widest / CAP_CELLS + SIDE * 2);
    const cell = cap / CAP_CELLS;
    const side = cap * SIDE;
    const gap = cap * GAP;
    const boardH = cap * 2 + gap + side * 2;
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

    // The letters, standing proud of the board's street face: the first deck
    // over the second, each centred on the board.
    decks.forEach((deck, row) => {
      const top = crown.seat + side + (row === 0 ? cap * 2 + gap : cap);
      const x0 = -(deck.cells * cell) / 2;
      for (const run of deck.strokes) {
        put(
          x0 + (run.col + run.span / 2) * cell,
          top - (run.row + 0.5) * cell,
          boardD / 2 + letterD / 2,
          run.span * cell,
          cell,
          letterD,
          "LIT"
        );
      }
    });
  }

  return out;
}

/** The measured crowns, for a caller that wants to check the seating itself. */
export const CROWN_SIGNS = CROWNS;
