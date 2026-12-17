/**
 * The corporate set's light, read off the still.
 *
 * Carter asked for the towers to look like the reference's own, and in the still
 * the light is what makes each one a *particular* tower rather than a dark slab:
 * the megabuilding's podium band and its twin vents, the panel slab's row of lit
 * roof bays, the slit cap's paired magenta strips, the beacon dots down every
 * shoulder, the terrace band, the thin white machinery rails.
 *
 * Those are the `lit` column of `towers.ts`, one reading per row, built here as
 * flat rectangles — the same vocabulary the rest of the district's emission uses,
 * so nothing in this file introduces a glow: every rectangle is one value, and the
 * dark stays dark.
 *
 * Heights come from the trace's own stack, so a tower that grows in the table
 * keeps its light sitting on top of it.
 */

import { useMemo } from "react";
import { Batched, type Box } from "../world/batch";
import { NEON } from "../world/manifest";
import { blocks, type Block } from "./plan";
import { heightOf, tower as tracedTower, type Tower } from "./towers";

/** A box in a tower's own frame, yawed with the tower. */
function at(b: Block, ox: number, oz: number, y: number, w: number, h: number, d: number, color: string): Box {
  const c = Math.cos(b.ry);
  const s = Math.sin(b.ry);
  return { x: b.x + ox * c - oz * s, y, z: b.z + ox * s + oz * c, w, h, d, ry: b.ry, color };
}

/** Beacon dots down a roof edge: the still's corporate signature. */
function beacons(out: Box[], b: Block, oz: number, x0: number, x1: number, y: number, n: number): void {
  for (let i = 0; i < n; i += 1) {
    const x = x0 + ((x1 - x0) * i) / Math.max(1, n - 1);
    out.push(at(b, x, oz, y, 1.7, 1.5, 1.7, NEON.magenta));
  }
}

/** One tower's light: the colours the still puts on that tower, in their places. */
function lightFor(out: Box[], t: Tower, b: Block): void {
  const hw = t.w / 2;
  const hd = t.d / 2;
  const top = t.h;
  const podium = heightOf(t, t.stack[0]);
  // The camera looks down toward −z, so the face a visitor sees is the tower's
  // own +z face, standing a little proud of the wall.
  const front = hd + 0.5;

  switch (t.id) {
    case "megabuilding": {
      // The podium's skirt band, carrying the arc emblem in the still: one hard
      // rectangle of light round the base, and a brighter line under it.
      out.push(at(b, 0, front, podium.h * 0.62, hw * 1.7, 5.2, 0.8, NEON.paper));
      out.push(at(b, 0, front, podium.h * 0.24, hw * 1.84, 1.6, 0.8, NEON.cyan));
      // Twin vents on the cap, the only light above the skyline.
      out.push(at(b, -6, 0, top + 0.6, 9, 1.8, 7, NEON.cyan));
      out.push(at(b, 6, 0, top + 0.6, 9, 1.8, 7, NEON.cyan));
      // Shoulder beacons at the cap's two front corners.
      out.push(at(b, -hw * 0.62, hd * 0.58, top - 2, 2.4, 2, 2.4, NEON.magenta));
      out.push(at(b, hw * 0.62, hd * 0.58, top - 2, 2.4, 2, 2.4, NEON.magenta));
      break;
    }
    case "prow-slab": {
      // A cyan line down the prow's edge and along the ridge spine.
      out.push(at(b, hw - 3, 0, top + 0.5, 5, 1.1, t.d * 0.42, NEON.cyan));
      out.push(at(b, -hw * 0.5, 0, top + 0.4, t.w * 0.62, 0.9, 2.4, NEON.cyan));
      beacons(out, b, hd * 0.72, -hw * 0.82, hw * 0.82, top + 0.3, 7);
      break;
    }
    case "roof-pads": {
      // Machinery frames: three thin rails across each roof, and beacons at the
      // corners — the still's pads are roofs full of equipment, not lit slabs.
      for (let i = 0; i < 3; i += 1) {
        const oz = -hd * 0.5 + i * hd * 0.5;
        out.push(at(b, 0, oz, top + 0.4, hw * 1.5, 0.8, 1.1, NEON.paper));
      }
      beacons(out, b, hd * 0.8, -hw * 0.7, hw * 0.7, top + 0.3, 4);
      beacons(out, b, -hd * 0.8, -hw * 0.7, hw * 0.7, top + 0.3, 4);
      break;
    }
    case "panel-slab": {
      // Five lit bays in a receding row down the slab, one magenta ridge line.
      const n = 5;
      const bay = (t.w * 0.82) / n;
      for (let i = 0; i < n; i += 1) {
        const ox = -t.w * 0.41 + bay * (i + 0.5);
        out.push(at(b, ox, 0, top + 0.5, bay * 0.72, 1.4, hd * 1.1, NEON.paper));
      }
      out.push(at(b, 0, -hd * 0.9, top + 0.3, t.w * 0.9, 0.8, 1.4, NEON.magenta));
      break;
    }
    case "slit-cap": {
      // Four paired slits on the cap's face, and the plinth line under it.
      for (let i = 0; i < 4; i += 1) {
        const ox = -hw * 0.6 + i * hw * 0.4;
        out.push(at(b, ox - 1.4, front, top * 0.86, 1.5, top * 0.09, 0.7, NEON.magenta));
        out.push(at(b, ox + 1.4, front, top * 0.86, 1.5, top * 0.09, 0.7, NEON.magenta));
      }
      out.push(at(b, 0, front, podium.h * 0.5, hw * 1.6, 1.3, 0.7, NEON.cyan));
      break;
    }
    case "terrace-deck": {
      // The terrace band along the roof's edge, and its beacon row.
      out.push(at(b, 0, hd * 0.86, top + 0.3, hw * 1.5, 1.2, 1.6, NEON.cyan));
      out.push(at(b, 0, -hd * 0.86, top + 0.3, hw * 1.5, 1.2, 1.6, NEON.cyan));
      beacons(out, b, 0, -hw * 0.8, hw * 0.8, top + 0.4, 5);
      break;
    }
    default:
      break;
  }
}

/** Every lit rectangle on the corporate set, one batch. */
export function towerLitBoxes(): Box[] {
  const out: Box[] = [];
  for (const b of blocks()) {
    if (!b.tower) continue;
    const t = tracedTower(b.tower);
    if (t) lightFor(out, t, b);
  }
  return out;
}

export function PlanTowerLit() {
  const items = useMemo(towerLitBoxes, []);
  return <Batched items={items} fog={false} />;
}
