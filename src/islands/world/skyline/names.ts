/**
 * The sign face: one stroke alphabet, built out of boxes.
 *
 * The register says a name on a sign is geometry, not canvas text in a texture
 * (memscan#19), and the box contract allows no rotation inside the glyph plane —
 * a box carries a yaw and nothing else. So the face is drawn on a lattice where
 * every stroke is a run of square cells: constant stroke, square terminals, no
 * serifs, no rounded corners, and the diagonals of A, M, N, V and W are
 * staircases one cell per row, which is what an engineering display face does at
 * this size. Every glyph is 5 cells wide and 9 cells tall except `I`, which is a
 * bare stem — no serifs means no crossbars on it.
 *
 * Nothing here knows about a tower, a size or a colour. `letters.ts` sets the
 * cap height, the tracking is one cell, and the callers turn runs into boxes.
 */

/** Cap height in cells. One cell is one stroke, so a stroke is 1/9 of a cap. */
export const CAP_CELLS = 9;

/** Glyphs are 5 cells wide unless noted; the gap between letters is one cell. */
export const TRACK_CELLS = 1;

/**
 * Top row first. `#` is a cell of ink, `.` is air. The five names need
 * A C E F I M N O P R S U V W — the brief listed D but no name carries one, and
 * left W out, which VOCAVIEW needs; both are here so the face is complete.
 */
export const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ["..#..", ".#.#.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#", "#...#"],
  C: [".###.", "#...#", "#....", "#....", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "#....", "####.", "#....", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "#....", "####.", "#....", "#....", "#....", "#...."],
  I: ["#", "#", "#", "#", "#", "#", "#", "#", "#"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#.#.#", "#..##", "#...#", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "#...#", "####.", "#....", "#....", "#....", "#...."],
  R: ["####.", "#...#", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#", "#...#"],
  S: [".###.", "#...#", "#....", "#....", ".###.", "....#", "....#", "#...#", ".###."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", ".#.#.", "..#..", "..#.."],
  W: ["#...#", "#...#", "#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"]
};

/** One stroke: a horizontal run of `span` cells starting at `col`, on row `row`. */
export interface Stroke {
  /** Cells from the left of the word. */
  col: number;
  /** Cells from the top of the cap. */
  row: number;
  /** Cells long. */
  span: number;
}

/** A word as strokes, plus the width it needs, both in cells. */
export interface WordStrokes {
  strokes: Stroke[];
  /** Width in cells, tracking included, no side bearing. */
  cells: number;
}

/**
 * Lay a word out in cells. Only the twelve letters the five names need exist;
 * a character with no glyph is a defect in the caller, so it throws rather than
 * drawing a sign with a hole in it.
 */
export function strokes(text: string): WordStrokes {
  const out: Stroke[] = [];
  let cursor = 0;
  for (const ch of text) {
    const glyph = GLYPHS[ch];
    if (!glyph) throw new Error(`skyline: no glyph for "${ch}"`);
    const width = Math.max(...glyph.map((row) => row.length));
    glyph.forEach((row, line) => {
      let col = 0;
      while (col < width) {
        if (row[col] === "#") {
          let span = 1;
          while (row[col + span] === "#") span += 1;
          out.push({ col: cursor + col, row: line, span });
          col += span;
        } else col += 1;
      }
    });
    cursor += width + TRACK_CELLS;
  }
  return { strokes: out, cells: cursor - TRACK_CELLS };
}
