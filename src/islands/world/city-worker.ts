import { makeCity, mergePieces, type Building, type Piece } from "./massing";

/**
 * The city, built off the main thread.
 *
 * Generating the plan and merging five thousand boxes into chunk geometries is
 * the single largest task on the page — it held the main thread for the better
 * part of a second, which Lighthouse reads as total blocking time. None of it
 * touches the DOM, and the result is nothing but typed arrays, so it all runs in
 * a worker and arrives as transferable buffers: the main thread's share of the
 * city is allocating a BufferGeometry around each one.
 *
 * The worker also hands back the building list, unslimmed: the geometry review
 * reads `window.__city` and checks every piece against its neighbours, and a
 * review that cannot see the pieces is not a review.
 */

export interface ChunkData {
  x: number;
  z: number;
  h: number;
  tone: "L3" | "L4";
  hero: boolean;
  count: number;
  position: Float32Array;
  normal: Float32Array;
  cap: Float32Array;
}

export interface CityData {
  chunks: ChunkData[];
  buildings: Building[];
  shop: Piece[];
  lights: Piece[];
  signs: Piece[];
}

const CELL = 400;

self.onmessage = () => {
  const buildings = makeCity(true);
  const cells = new Map<string, Building[]>();
  for (const b of buildings) {
    const key = b.tier === "hero" ? `hero:${b.x}:${b.z}` : `${Math.round(b.x / CELL)}:${Math.round(b.z / CELL)}`;
    const list = cells.get(key) ?? [];
    list.push(b);
    cells.set(key, list);
  }

  const chunks: ChunkData[] = [];
  const transfer: ArrayBufferLike[] = [];
  for (const list of cells.values()) {
    for (const tone of ["L3", "L4"] as const) {
      const mine = list.filter((b) => b.tone === tone);
      if (!mine.length) continue;
      const pieces = mine.flatMap((b) => b.pieces);
      const { position, normal, cap } = mergePieces(pieces);
      chunks.push({
        x: mine.reduce((s, b) => s + b.x, 0) / mine.length,
        z: mine.reduce((s, b) => s + b.z, 0) / mine.length,
        h: Math.max(...mine.map((b) => b.h)),
        tone,
        hero: mine.every((b) => b.tier === "hero"),
        count: position.length / 3,
        position,
        normal,
        cap
      });
      transfer.push(position.buffer, normal.buffer, cap.buffer);
    }
  }

  const data: CityData = {
    chunks,
    buildings,
    shop: buildings.flatMap((b) => b.shop),
    lights: buildings.flatMap((b) => b.lights),
    signs: buildings.flatMap((b) => b.signs ?? [])
  };
  (self as unknown as Worker).postMessage(data, transfer);
};
