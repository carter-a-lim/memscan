import { Color } from "three";

export interface LampSpot {
  x: number;
  y: number;
  z: number;
  color: Color;
}

const SODIUM = new Color(0xff9a3d);
const MAGENTA = new Color(0xff2a6d);

/**
 * One list of street lamps, shared by the meshes that draw them and by the
 * building shader that lights walls from them. Positions are the lamp heads.
 */
export function lampSpots(): LampSpot[] {
  const spots: LampSpot[] = [];
  for (let z = 70; z > -24; z -= 16) {
    for (const x of [0.55, 6.45]) {
      spots.push({ x: x < 3.5 ? x + 0.5 : x - 0.5, y: 7.4, z, color: SODIUM });
    }
  }
  for (let x = -40; x < 40; x += 13) {
    spots.push({ x, y: 7.4, z: -18.4, color: x % 2 === 0 ? SODIUM : MAGENTA });
  }
  return spots;
}

let cached: LampSpot[] | null = null;

export function sharedLamps(): LampSpot[] {
  if (!cached) cached = lampSpots();
  return cached;
}

/** The three lamps closest to a point, for the shader's local light term. */
export function nearestLamps(x: number, z: number, count = 3): LampSpot[] {
  const spots = sharedLamps();
  return spots
    .map((spot) => ({ spot, d: (spot.x - x) ** 2 + (spot.z - z) ** 2 }))
    .sort((a, b) => a.d - b.d)
    .slice(0, count)
    .map((entry) => entry.spot);
}
