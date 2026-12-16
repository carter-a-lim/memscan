/**
 * The two look experiments, switchable per frame so they can be photographed
 * side by side:
 *
 *   ?look=banded   (default)  quantised N.L -> palette value, plus one hard rim
 *   ?look=toon                MeshToonMaterial with a 3-step gradient map
 *   ?edge=hull     inverted hull, expanded along the screen radial
 *   ?edge=post     (default)  depth + normal edge detect, post pass
 *
 * The default is the pick. The alternatives exist so the pick can be shown to
 * be a decision rather than a taste.
 */

import { env } from "./env";

export interface Look {
  toon: "banded" | "toon";
  edge: "hull" | "post";
}

export function readLook(): Look {
  const q = new URLSearchParams(env.search);
  return {
    toon: q.get("look") === "toon" ? "toon" : "banded",
    edge: q.get("edge") === "hull" ? "hull" : "post"
  };
}

export const LOOK: Look = readLook();
