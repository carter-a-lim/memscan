/**
 * The two look experiments, switchable per frame so they can be photographed
 * side by side:
 *
 *   ?look=banded   (default)  quantised N.L -> palette value, plus one hard rim
 *   ?look=toon                MeshToonMaterial with a 3-step gradient map
 *   ?edge=hull     (default)  inverted hull, expanded along the screen radial
 *   ?edge=post                depth + normal edge detect, post pass
 *
 * The default is the pick. The alternatives exist so the pick can be shown to
 * be a decision rather than a taste.
 */

export interface Look {
  toon: "banded" | "toon";
  edge: "hull" | "post";
}

export function readLook(): Look {
  if (typeof window === "undefined") return { toon: "banded", edge: "hull" };
  const q = new URLSearchParams(window.location.search);
  return {
    toon: q.get("look") === "toon" ? "toon" : "banded",
    edge: q.get("edge") === "post" ? "post" : "hull"
  };
}

export const LOOK: Look = readLook();
