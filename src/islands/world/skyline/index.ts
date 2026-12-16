import type { CrownBox } from "./crown";
import { CROWN_BOXES as MEMS } from "./crowns/mems";

/**
 * The five crowns, by hero slot.
 *
 * Each module speaks in one tower's own frame — x right, y up from its foot, z
 * toward the street — so a tower can be moved without its lighting moving with
 * it by hand. `HeroModels` composes each box through the slot's own matrix and
 * merges it into the same four meshes the models are merged into, so the crowns
 * cost no draw calls.
 */
export const CROWNS: Record<string, CrownBox[]> = {
  "hero-mems": MEMS
};
