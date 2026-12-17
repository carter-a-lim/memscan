/**
 * The edge pass, and its switch.
 *
 * The city routes draw a lit roof line on every mass — the thing that holds a
 * small block's shape at street level, where there is no light behind it. At the
 * plan lens that same line outlines every building in the district, and no city
 * photographed from above has outlines: its edges read because a face is lit and
 * the void beside it is black.
 *
 * So this route keeps the pass off unless it is asked for by name, exactly as
 * `?ink=1` turns the ink register on elsewhere. Off is the default and the
 * rendered frame; `?edges=1` is for comparing the two.
 */
const query = typeof location === "undefined" ? "" : location.search;

export const EDGE_PASS = new URLSearchParams(query).get("edges") === "1";
