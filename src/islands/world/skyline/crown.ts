/**
 * One box of a tower's crown, in the tower's own frame.
 *
 * Crowns are geometry, not a material change: a hero mesh may carry only the
 * four emissive slots (`L3`/`L4` mass, `LIT` sodium, `RED` magenta), so a lit
 * crown is the same box vocabulary the kit already speaks, merged into the same
 * four meshes the towers are merged into — the draw calls do not move.
 *
 * Axes are the model's: `x` right, `y` up from the tower's own foot, `z` toward
 * the street, `rotY` a yaw about the box's own centre. Units are site units,
 * the units the GLBs are authored in — one unit is `ALT_SCALE` (3.193 m).
 */
export interface CrownBox {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  slot: "L3" | "L4" | "LIT" | "RED";
  rotY?: number;
}
