import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, Group, Mesh, SRGBColorSpace, Vector3 } from "three";
import { Batched, type Box } from "./batch";
import { NEON, RAMP, VALUES, mixHex } from "./manifest";
import { world } from "./state";

/**
 * The project boards down the canyon, naming the things Carter actually built.
 *
 * The register's rule is that every in-world element *is* the function: a board
 * is not set dressing, it is a project of his, and the VOCAVIEW board is the
 * door to vocaview.com — the DOM link is projected onto it every frame, so the
 * click target is a real anchor and not a canvas hit test.
 *
 * A board used to be one coloured rectangle at road height, which at any
 * distance read as a sticker. Now it is a screen in a wall: a proud bezel, a
 * stack of lit panels with a dark mullion between each one, and a rim of pure
 * accent around the face. The panels sit at three depths down the approach, on
 * both walls, so the district station sees signage in perspective rather than a
 * single plate hung at one distance.
 *
 * The paint is all in the vertex stream: eight boards cost one batch for their
 * frames, rims and arms, and one mesh each for the lettering.
 */

export interface Board {
  name: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  ink: string;
  side: 1 | -1;
}

/**
 * Mounted on the frontage `Dressing` builds, from the plaza's mouth back up the
 * avenue. The two nearest are the pair a person standing at the street station
 * can read without turning their head.
 */
export const BOARDS: Board[] = [
  // Two names a person can read from the street station, and they are not the
  // same size or the same distance apart: a wide one low at the gate, a
  // narrower one high and nearer, so the pair sits on a diagonal instead of a
  // row. Everything behind them is smaller and up the avenue.
  { name: "VOCAVIEW", x: 6.6, y: 4.4, z: -843, w: 2.4, h: 5.8, ink: NEON.sodium, side: 1 },
  { name: "OFFMENU", x: 6.2, y: 8.2, z: -824, w: 1.9, h: 3.8, ink: NEON.acid, side: 1 },
  { name: "VORA", x: -6.6, y: 9.2, z: -846, w: 1.8, h: 3.2, ink: NEON.cyan, side: -1 },
  { name: "MEMS", x: -7.0, y: 8.8, z: -768, w: 2.0, h: 3.6, ink: NEON.paper, side: -1 },
  { name: "MUSTANG MACROS", x: 7.2, y: 10.6, z: -736, w: 2.4, h: 5.0, ink: NEON.sodium, side: 1 },
  { name: "CAMPUSCOMPASS", x: -7.2, y: 11.2, z: -704, w: 2.4, h: 5.4, ink: NEON.magenta, side: -1 },
  { name: "VOCAVIEW", x: 7.4, y: 12.6, z: -656, w: 2.2, h: 5.0, ink: NEON.paper, side: 1 },
  { name: "OFFMENU", x: -7.4, y: 11.8, z: -600, w: 2.0, h: 4.2, ink: NEON.acid, side: -1 }
];
/**
 * The lettering, in a screen.
 *
 * The ground stays dark and the letters carry the light: a lit panel behind a
 * name turns the whole board into a coloured slab at forty metres, which is the
 * fault this replaces. What makes the face a screen rather than a painted sign
 * is the structure over it — a hairline round every letter's panel and a
 * mullion between them, all of it in a dim step of the board's own accent, so
 * at range the board reads as a luminous name in a dark frame and up close it
 * reads as a grid of panels set in a bezel.
 *
 * The canvas matches the board's own proportions, so a letter is a letter and
 * not a smear.
 */
function boardTexture(name: string, ink: string, w: number, h: number): CanvasTexture {
  const letters = name.split("");
  const width = 320;
  const height = Math.round((width * h) / w);
  const panel = height / letters.length;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = VALUES.K0;
  ctx.fillRect(0, 0, width, height);

  const rule = mixHex(ink, VALUES.K0, 0.5);
  ctx.strokeStyle = rule;
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, width - 12, height - 12);

  letters.forEach((letter, i) => {
    const top = i * panel;
    ctx.strokeStyle = rule;
    ctx.strokeRect(12, top + 8, width - 24, panel - 16);
    if (letter === " ") return;
    ctx.fillStyle = ink;
    const size = Math.min(panel * 0.66, width * 0.44);
    ctx.font = `700 ${size.toFixed(0)}px "Chakra Petch", "Bahnschrift", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, width / 2, top + panel / 2);
  });

  // The mullions, drawn last so they cut the faces the letters sit on.
  ctx.fillStyle = mixHex(ink, VALUES.K0, 0.72);
  for (let i = 1; i < letters.length; i += 1) {
    ctx.fillRect(0, i * panel - 1.5, width, 3);
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function Signs() {
  const group = useRef<Group | null>(null);
  const camera = useThree((state) => state.camera);
  const textures = useMemo(() => BOARDS.map((b) => boardTexture(b.name, b.ink, b.w, b.h)), []);
  const anchorRef = useRef<Mesh | null>(null);
  const projected = useMemo(() => new Vector3(), []);

  /**
   * Bezel, rim and the arms back to the frontage. The rim is the one bar that
   * has to survive the haze at four hundred metres, so it sits proud of the
   * face and wears the accent at full strength rather than a dimmed step of it.
   */
  const hardware = useMemo<Box[]>(() => {
    const out: Box[] = [];
    for (const board of BOARDS) {
      const face = board.z + 0.13;
      const bezel = RAMP.L3.shade;
      const hw = board.w / 2;
      const hh = board.h / 2;
      const t = 0.16;

      // The bezel, proud on both sides: a board is carried by its frame.
      out.push({ x: board.x, y: board.y + hh + t / 2, z: board.z, w: board.w + t * 2, h: t, d: 0.34, color: bezel });
      out.push({ x: board.x, y: board.y - hh - t / 2, z: board.z, w: board.w + t * 2, h: t, d: 0.34, color: bezel });
      out.push({ x: board.x - hw - t / 2, y: board.y, z: board.z, w: t, h: board.h + t * 2, d: 0.34, color: bezel });
      out.push({ x: board.x + hw + t / 2, y: board.y, z: board.z, w: t, h: board.h + t * 2, d: 0.34, color: bezel });

      // The rim, just inside the bezel, on all four edges.
      const r = 0.055;
      out.push({ x: board.x, y: board.y + hh, z: face, w: board.w - 0.1, h: r, d: 0.03, color: board.ink });
      out.push({ x: board.x, y: board.y - hh, z: face, w: board.w - 0.1, h: r, d: 0.03, color: board.ink });
      out.push({ x: board.x - hw, y: board.y, z: face, w: r, h: board.h - 0.1, d: 0.03, color: board.ink });
      out.push({ x: board.x + hw, y: board.y, z: face, w: r, h: board.h - 0.1, d: 0.03, color: board.ink });

      // Arms back to the wall, and a mast under the board: the bracket is what
      // makes a screen read as hung on a building rather than pasted on the sky.
      const arm = board.x + board.side * 1.1;
      out.push({ x: arm, y: board.y + hh * 0.62, z: board.z, w: 2.2, h: 0.09, d: 0.09, color: RAMP.L4.light });
      out.push({ x: arm, y: board.y - hh * 0.62, z: board.z, w: 2.2, h: 0.09, d: 0.09, color: RAMP.L4.light });
      out.push({ x: board.x + board.side * 0.55, y: board.y - hh - 0.9, z: board.z, w: 0.14, h: 1.8, d: 0.14, color: RAMP.L4.shade });

      // A light trough on the underside: what a screen throws down its own wall.
      out.push({ x: board.x, y: board.y - hh - 0.22, z: board.z - 0.1, w: board.w * 0.7, h: 0.06, d: 0.24, color: mixHex(board.ink, VALUES.K0, 0.42) });
    }
    return out;
  }, []);

  useEffect(() => {
    return () => {
      textures.forEach((t) => t.dispose());
    };
  }, [textures]);

  useFrame(() => {
    if (group.current) group.current.position.y = -world.alt;

    // Project the VOCAVIEW board onto the page so its DOM link sits exactly on
    // the painted sign. Below the district the board is off frame and the link
    // hides, so nothing invisible is clickable.
    const el = document.getElementById("billboard-link");
    const mesh = anchorRef.current;
    if (!el || !mesh) return;
    mesh.getWorldPosition(projected);
    const dist = projected.distanceTo(camera.position);
    const ndc = projected.clone().project(camera);
    const onScreen = ndc.z < 1 && Math.abs(ndc.x) < 1.1 && Math.abs(ndc.y) < 1.1 && dist < 220;
    if (!onScreen) {
      el.style.visibility = "hidden";
      return;
    }
    const heightPx = (965 / dist) * BOARDS[0].h;
    const widthPx = heightPx * (BOARDS[0].w / BOARDS[0].h);
    const px = (ndc.x * 0.5 + 0.5) * window.innerWidth;
    const py = (-ndc.y * 0.5 + 0.5) * window.innerHeight;
    el.style.transform = `translate3d(${(px - widthPx / 2).toFixed(1)}px, ${(py - heightPx / 2).toFixed(1)}px, 0)`;
    el.style.width = `${widthPx.toFixed(1)}px`;
    el.style.height = `${heightPx.toFixed(1)}px`;
    el.style.visibility = "visible";
  });

  return (
    <group ref={group}>
      <Batched items={hardware} />
      {BOARDS.map((board, i) => (
        <mesh
          key={`${board.name}-${i}`}
          ref={i === 0 ? anchorRef : undefined}
          position={[board.x, board.y, board.z]}
        >
          <boxGeometry args={[board.w, board.h, 0.22]} />
          <meshBasicMaterial map={textures[i]} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
