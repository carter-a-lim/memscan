import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, SRGBColorSpace, Vector3 } from "three";
import { Batched, type Box } from "./batch";
import { NEON, RAMP, VALUES } from "./manifest";
import { world } from "./state";
import { env } from "./env";
import { publishPose } from "./overlay";
import { surface } from "./canvas2d";

/**
 * Blade signs down the canyon, naming the things Carter actually built.
 *
 * The register's rule is that every in-world element *is* the function: a sign
 * is not set dressing, it is a project of his, and the VOCAVIEW board is the
 * door to vocaview.com — the DOM link is projected onto it every frame, so the
 * click target is a real anchor and not a canvas hit test.
 *
 * A blade runs out from the wall so its face looks down the street, which is
 * the only orientation the camera can read at 47 m. Letters stack vertically,
 * one lamp per letter column, black ground: no glow, no gradient.
 *
 * The arms and the sodium lines are batched into two geometries: eight boards
 * used to cost thirty-two draw calls for hardware that never moves.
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

export const BOARDS: Board[] = [
  { name: "VOCAVIEW", x: 4.9, y: 12.4, z: -44, w: 2.6, h: 10.5, ink: NEON.sodium, side: 1 },
  { name: "VORA", x: -4.9, y: 15.0, z: -78, w: 2.2, h: 6.4, ink: NEON.cyan, side: -1 },
  { name: "OFFMENU", x: 5.2, y: 9.4, z: -128, w: 2.4, h: 8.4, ink: NEON.acid, side: 1 },
  { name: "MUSTANG", x: -5.2, y: 11.8, z: -186, w: 2.6, h: 8.0, ink: NEON.paper, side: -1 },
  { name: "COMPASS", x: 5.4, y: 13.4, z: -244, w: 2.4, h: 8.0, ink: NEON.cyan, side: 1 },
  // Mid-altitude boards: at 380 m the street signs are specks, and without one
  // warm and one cool panel up here the city is one indigo field.
  { name: "MEMS", x: 15.0, y: 26.0, z: -320, w: 9.0, h: 15.0, ink: NEON.paper, side: 1 },
  { name: "MUSTANG MACROS", x: -17.0, y: 30.0, z: -430, w: 8.0, h: 20.0, ink: NEON.sodium, side: -1 },
  { name: "CAMPUSCOMPASS", x: 20.0, y: 34.0, z: -560, w: 10.0, h: 22.0, ink: NEON.magenta, side: 1 }
];

function boardTexture(name: string, ink: string): CanvasTexture {
  const buffer = surface(256, 1024);
  if (!buffer) throw new Error("no 2d surface for the board texture");
  const { canvas, ctx } = buffer;
  ctx.fillStyle = VALUES.K0;
  ctx.fillRect(0, 0, 256, 1024);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 236, 1004);
  ctx.fillStyle = ink;
  ctx.font = '700 150px "Chakra Petch", "Bahnschrift", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const letters = name.split("");
  const step = Math.min(170, 940 / letters.length);
  const top = 512 - (step * letters.length) / 2 + step / 2;
  letters.forEach((letter, i) => {
    ctx.fillText(letter, 128, top + i * step);
  });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function Signs() {
  const group = useRef<Group | null>(null);
  const camera = useThree((state) => state.camera);
  const textures = useMemo(() => BOARDS.map((b) => boardTexture(b.name, b.ink)), []);
  const anchorRef = useRef<Mesh | null>(null);
  const projected = useMemo(() => new Vector3(), []);

  const hardware = useMemo<Box[]>(
    () =>
      BOARDS.flatMap((board) => {
        const cx = board.x - board.side * board.w * 0.5;
        const arm = RAMP.L4.shade;
        return [
          { x: cx + board.side * 3.6, y: board.y + board.h / 2 + 0.4, z: board.z, w: 7.4, h: 0.16, d: 0.16, color: arm },
          { x: cx + board.side * 3.6, y: board.y - board.h / 2 - 0.4, z: board.z, w: 7.4, h: 0.16, d: 0.16, color: arm }
        ] as Box[];
      }),
    []
  );

  const lines = useMemo<Box[]>(
    () =>
      BOARDS.map((board) => {
        const cx = board.x - board.side * board.w * 0.5;
        return {
          x: cx,
          y: board.y - board.h / 2 - 0.3,
          z: board.z,
          w: board.w * 0.8,
          h: 0.06,
          d: 0.3,
          color: board.ink
        };
      }),
    []
  );

  // Arms and sodium lines in one geometry: both are hardware that never moves,
  // and the colour rides in the vertex stream.
  const parts = useMemo<Box[]>(() => [...hardware, ...lines], [hardware, lines]);

  useEffect(() => {
    return () => {
      textures.forEach((t) => t.dispose());
    };
  }, [textures]);

  useFrame(() => {
    if (group.current) group.current.position.y = -world.alt;

    // Project the VOCAVIEW board onto the page so its DOM link sits exactly on
    // the painted sign. Below the district the board is off frame and the link
    // hides, so nothing invisible is clickable. The pose is published rather
    // than written: the element belongs to the page, the camera to the render.
    const mesh = anchorRef.current;
    if (!mesh) return;
    mesh.getWorldPosition(projected);
    const dist = projected.distanceTo(camera.position);
    const ndc = projected.clone().project(camera);
    const onScreen = ndc.z < 1 && Math.abs(ndc.x) < 1.1 && Math.abs(ndc.y) < 1.1 && dist < 220;
    if (!onScreen) {
      publishPose({ id: "billboard-link", hidden: true, x: 0, y: 0, w: 0, h: 0 });
      return;
    }
    const heightPx = (965 / dist) * BOARDS[0].h;
    const widthPx = heightPx * (BOARDS[0].w / BOARDS[0].h);
    const px = (ndc.x * 0.5 + 0.5) * env.width;
    const py = (-ndc.y * 0.5 + 0.5) * env.height;
    publishPose({ id: "billboard-link", hidden: false, x: px - widthPx / 2, y: py - heightPx / 2, w: widthPx, h: heightPx });
  });

  return (
    <group ref={group}>
      <Batched items={parts} />
      {BOARDS.map((board, i) => (
        <mesh
          key={board.name}
          ref={i === 0 ? anchorRef : undefined}
          position={[board.x - board.side * board.w * 0.5, board.y, board.z]}
        >
          <boxGeometry args={[board.w, board.h, 0.22]} />
          <meshBasicMaterial map={textures[i]} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
