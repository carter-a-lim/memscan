import { useMemo } from "react";
import { BufferAttribute, BufferGeometry } from "three";
import { Batched, plate, type Box } from "./batch";
import { mergePieces } from "./massing";
import { massMaterial } from "./toon";
import { ALT_SCALE, NEON, RAMP, VALUES, LANDING } from "./manifest";

/**
 * The landing, in world units: a facade across the end of the street the
 * descent comes down, with the lit window the whole page is built toward.
 *
 * The old landing set was measured in the ortho multiplane's screen heights;
 * that plane does not exist any more, so this one is built where the camera
 * actually is. At 2 m the camera stands 0.63 units off the kerb, the facade's
 * front is 3.2 units (10 m) ahead, and a 9.4 m frame falls out of the lens —
 * the window is 1.4 m of it, so the proportions the manifest authored still
 * hold. The wall is a mass material, so it takes the same ramp, ink and screen
 * as the city.
 *
 * The set is batched by colour: the wall is one merged mass, and the detail is
 * five vertex-coloured meshes instead of twenty-eight. Nothing on this street
 * moves but the reflections, and those were already one instanced pass.
 */

/** World units per metre, the same yardstick the descent uses. */
const U = ALT_SCALE;
const m = (x: number) => x * U;

export function Landing() {
  const wallMaterial = useMemo(() => massMaterial("violet"), []);

  const { x, sillY, w, h } = LANDING.window;
  const wx = x * U;
  const wy = sillY * U + (h * U) / 2;
  const ww = w * U;
  const wh = h * U;
  const dw = LANDING.door.w * U;
  const dh = LANDING.door.h * U;
  const dx = LANDING.door.x * U;

  const wall = useMemo(() => {
    const { position, normal } = mergePieces([
      { x: -7, y: 0.72, z: -3.9, w: 12, h: 1.44, d: 1.4 },
      { x: 7, y: 0.88, z: -3.9, w: 12, h: 1.76, d: 1.4 }
    ]);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("normal", new BufferAttribute(normal, 3));
    g.computeBoundingSphere();
    return g;
  }, []);

  const dark = useMemo<Box[]>(
    () => [
      plate(wx, wy, -3.16, ww + 0.12, wh + 0.12, VALUES.K0),
      plate(dx, dh / 2, -3.185, dw, dh, VALUES.K0)
    ],
    [wx, wy, ww, wh, dx, dw, dh]
  );

  const paper = useMemo<Box[]>(() => [plate(wx, wy, -3.15, ww, wh, NEON.paper)], [wx, wy, ww, wh]);

  const sodium = useMemo<Box[]>(
    () => [
      plate(wx, wy - wh * 0.16, -3.14, ww * 0.5, wh * 0.42, NEON.sodium),
      plate(wx, wy - wh / 2 - 0.12, -3.15, ww + 0.2, 0.02, NEON.sodium),
      plate(3.35, 1.52, -3.17, 0.16, 0.03, NEON.sodium),
      // first-floor windows on the base face: sodium dashes, irregular
      plate(1.58, 0.09, -3.17, 1.31, 0.022, NEON.sodium),
      plate(1.72, 0.06, -3.17, 1.42, 0.022, NEON.sodium),
      plate(1.95, 0.12, -3.17, 1.28, 0.022, NEON.sodium),
      plate(2.16, 0.08, -3.17, 1.47, 0.022, NEON.sodium),
      plate(2.31, 0.1, -3.17, 1.34, 0.022, NEON.sodium),
      // The road is wet: the kerb light runs back toward the camera in long
      // thin streaks, thinner than the light that casts them.
      { x: 0.92, y: 0.05, z: -2.55, w: 0.018, h: 0.02, d: 0.62, color: NEON.sodium },
      { x: 1.06, y: 0.05, z: -2.5, w: 0.014, h: 0.02, d: 0.46, color: NEON.sodium },
      { x: 1.14, y: 0.05, z: -2.6, w: 0.02, h: 0.02, d: 0.7, color: NEON.sodium },
      { x: 1.22, y: 0.05, z: -2.45, w: 0.012, h: 0.02, d: 0.38, color: NEON.sodium }
    ],
    [wx, wy, ww, wh]
  );

  const cyan = useMemo<Box[]>(
    () => [
      plate(dx - dw * 0.3, dh * 0.5, -3.18, 0.012, dh * 0.88, NEON.cyan),
      { x: 1.28, y: 0.05, z: -2.62, w: 0.012, h: 0.02, d: 0.5, color: NEON.cyan }
    ],
    [dx, dw, dh]
  );

  const frame = useMemo<Box[]>(
    () => [
      { x: wx, y: wy + wh / 2 + 0.04, z: -3.1, w: ww + 0.2, h: 0.08, d: 0.16, color: VALUES.K1 },
      { x: wx, y: wy - wh / 2 - 0.085, z: -3.08, w: ww + 0.3, h: 0.1, d: 0.2, color: VALUES.K1 },
      { x: wx - ww / 2 - 0.04, y: wy, z: -3.1, w: 0.08, h: wh + 0.16, d: 0.16, color: VALUES.K1 },
      { x: wx + ww / 2 + 0.04, y: wy, z: -3.1, w: 0.08, h: wh + 0.16, d: 0.16, color: VALUES.K1 },
      // muntins, so it is a window and not a lightbox
      { x: wx, y: wy, z: -3.14, w: 0.02, h: wh, d: 0.03, color: VALUES.K1 },
      { x: wx, y: wy - wh * 0.34, z: -3.14, w: ww, h: 0.02, d: 0.03, color: VALUES.K1 },
      // a second, blank window and the pipe that crosses the wall
      { x: 3.0, y: 1.0, z: -3.14, w: 1.3, h: 0.035, d: 0.035, color: VALUES.K1 },
      { x: 3.65, y: 0.5, z: -3.14, w: 0.035, h: 1.0, d: 0.035, color: VALUES.K1 },
      { x: 2.9, y: 1.3, z: -3.14, w: 0.22, h: 0.16, d: 0.12, color: VALUES.K1 },
      { x: -2.1, y: 0.62, z: -3.15, w: 0.04, h: 1.24, d: 0.04, color: VALUES.K1 },
      // the door surround
      { x: dx, y: dh + 0.04, z: -3.17, w: dw + 0.12, h: 0.08, d: 0.06, color: VALUES.K1 }
    ],
    [wx, wy, ww, wh, dx, dw, dh]
  );

  const pool = useMemo<Box[]>(
    () => [
      { x: 1.1, y: 0.05, z: -2.6, w: 0.42, h: 0.02, d: 0.26, color: RAMP.L4.shade },
      { x: 0.72, y: 0.05, z: -2.35, w: 0.26, h: 0.02, d: 0.18, color: RAMP.L4.shade }
    ],
    []
  );

  // One geometry: every value on this facade is a vertex colour, so the reveal,
  // the frame, the glass, the sodium and the wet road are one draw call.
  const detail = useMemo<Box[]>(() => [...pool, ...dark, ...frame, ...paper, ...sodium, ...cyan], [pool, dark, frame, paper, sodium, cyan]);

  return (
    <group>
      <mesh geometry={wall} material={wallMaterial} />
      <Batched items={detail} />
    </group>
  );
}
