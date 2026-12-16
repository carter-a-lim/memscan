import { ALT_SCALE } from "../../manifest";
import type { CrownBox } from "../crown";

/**
 * MEMS: the rim of the crown, one belt under it, and the mast.
 *
 * The blade is 47.6 × 194.2 × 40.4 units on its foot. From the street it is seen
 * up the avenue slot at 650 m, so it reads as a lit edge between two darker
 * frontages — which is why the rim is four metres and not a hairline.
 */
const m = (metres: number) => metres * ALT_SCALE;

const H = m(620);
const X0 = -23.8;
const X1 = 23.8;
const Z0 = -19.1;
const Z1 = 21.3;
const RIM = m(4);
const HX = X1 - X0;
const HZ = Z1 - Z0;

export const CROWN_BOXES: CrownBox[] = [
  { x: (X0 + X1) / 2, y: H - RIM / 2, z: Z1 - 0.5, w: HX, h: RIM, d: 1.0, slot: "LIT" },
  { x: (X0 + X1) / 2, y: H - RIM / 2, z: Z0 + 0.5, w: HX, h: RIM, d: 1.0, slot: "LIT" },
  { x: X1 - 0.5, y: H - RIM / 2, z: (Z0 + Z1) / 2, w: 1.0, h: RIM, d: HZ, slot: "LIT" },
  { x: X0 + 0.5, y: H - RIM / 2, z: (Z0 + Z1) / 2, w: 1.0, h: RIM, d: HZ, slot: "LIT" },
  { x: (X0 + X1) / 2, y: H - m(26), z: Z1 + 0.15, w: HX - 3, h: m(2.4), d: 0.6, slot: "LIT" },
  { x: 7, y: H + m(5), z: 3, w: 0.9, h: m(10), d: 0.9, slot: "RED" },
  { x: 7, y: H + m(1.2), z: 3, w: 1.5, h: m(1.6), d: 1.5, slot: "LIT" }
];
