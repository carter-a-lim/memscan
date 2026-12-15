import { buildCity, type Block } from "./city";
import { END_Z, PROJECTS } from "./config";

export type SignKind = "roof" | "blade" | "billboard";

export interface SignSpec {
  id: string;
  text: string;
  color: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  kind: SignKind;
  yaw: number;
}

const BLADES: Array<{ text: string; color: string; x: number; z: number; y: number; h: number }> = [
  { text: "MINI-PEKKA", color: "#ff9a3d", x: 0.85, z: 26, y: 6.6, h: 5.4 },
  { text: "SIDEQUEST", color: "#fcee0a", x: 6.15, z: 12, y: 7.2, h: 5.6 },
  { text: "VOCAVIEW", color: "#fcee0a", x: 0.85, z: -2, y: 5.4, h: 4.6 },
  { text: "CAMPUSCOMPASS", color: "#00e5ff", x: 6.15, z: -9, y: 8.4, h: 6.2 },
  { text: "MUSTANG MARKET", color: "#ff2a6d", x: 0.85, z: -15, y: 5.8, h: 6 }
];

/** The billboard stands on a real roof on the street, facing the camera's path. */
function pickBillboard(blocks: Block[]): Block | undefined {
  const candidates = blocks.filter(
    (b) =>
      b.h > 12 &&
      b.h < 44 &&
      b.x > 7 &&
      b.x < 34 &&
      b.z > END_Z + 2 &&
      b.z < 46
  );
  return candidates.sort((a, b) => a.h - b.h)[Math.floor(candidates.length / 2)];
}

/**
 * Sign spots come from the generated city, not from a hand list. Every name is
 * one of Carter's projects; the VOCAVIEW board is a door to vocaview.com.
 */
export function buildSigns(): SignSpec[] {
  const blocks = buildCity();
  const tall = blocks
    .filter((b) => b.h > 26 && Math.abs(b.x) < 190 && Math.abs(b.z) < 190)
    .sort((a, b) => b.h - a.h);

  const picks = tall.filter((_, index) => index % 4 === 0).slice(0, 12);

  const roof: SignSpec[] = picks.map((block, index) => {
    const project = PROJECTS[index % PROJECTS.length];
    const width = 10 + (index % 3) * 1.4;
    return {
      id: `roof-${index}`,
      text: project.name,
      color: project.color,
      x: block.x,
      y: block.h + 3.2,
      z: block.z,
      width,
      height: width / 4,
      kind: "roof",
      yaw: 0
    };
  });

  const blade: SignSpec[] = BLADES.map((spec, index) => ({
    id: `blade-${index}`,
    text: spec.text,
    color: spec.color,
    x: spec.x,
    y: spec.y,
    z: spec.z,
    width: spec.h * 0.2,
    height: spec.h,
    kind: "blade",
    yaw: 0
  }));

  const board = pickBillboard(blocks);
  const billboard: SignSpec[] = board
    ? [
        {
          id: "billboard-0",
          text: "VOCAVIEW",
          color: "#fcee0a",
          x: board.x,
          y: board.h + 4.2,
          z: board.z + board.d / 2 + 0.8,
          width: 18,
          height: 6.75,
          kind: "billboard",
          yaw: 0
        }
      ]
    : [];

  return [...roof, ...blade, ...billboard];
}
