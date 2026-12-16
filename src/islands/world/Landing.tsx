import { useMemo } from "react";
import { Color, MeshBasicMaterial } from "three";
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
 */

/** World units per metre, the same yardstick the descent uses. */
const U = ALT_SCALE;
const m = (x: number) => x * U;

export function Landing() {
  const wall = useMemo(() => massMaterial("violet"), []);
  const frame = useMemo(
    () => new MeshBasicMaterial({ color: new Color(VALUES.K1), toneMapped: false }),
    []
  );
  const dark = useMemo(
    () => new MeshBasicMaterial({ color: new Color(VALUES.K0), toneMapped: false }),
    []
  );
  const paper = useMemo(
    () => new MeshBasicMaterial({ color: new Color(NEON.paper), toneMapped: false }),
    []
  );
  const sodium = useMemo(
    () => new MeshBasicMaterial({ color: new Color(NEON.sodium), toneMapped: false }),
    []
  );
  const cyan = useMemo(
    () => new MeshBasicMaterial({ color: new Color(NEON.cyan), toneMapped: false }),
    []
  );
  const pool = useMemo(
    () => new MeshBasicMaterial({ color: new Color(RAMP.L4.shade), toneMapped: false }),
    []
  );

  const { x, sillY, w, h } = LANDING.window;
  const wx = x * U;
  const wy = sillY * U + (h * U) / 2;
  const ww = w * U;
  const wh = h * U;
  const dw = LANDING.door.w * U;
  const dh = LANDING.door.h * U;
  const dx = LANDING.door.x * U;

  return (
    <group>
      {/* The facade: 26 units wide, 1.7 tall (5.4 m), its front face 3.2
          units ahead. Low enough that the towers behind it and a band of sky
          stay in the 2 m frame; at 47 m it is below the bottom edge. */}
      <mesh material={wall} position={[-7, 0.72, -3.9]}>
        <boxGeometry args={[12, 1.44, 1.4]} />
      </mesh>
      <mesh material={wall} position={[7, 0.88, -3.9]}>
        <boxGeometry args={[12, 1.76, 1.4]} />
      </mesh>

      {/* The window: a dark reveal border proud of the glass so the opening
          sits in the wall instead of on it, paper glass, sodium core, a deep
          K1 frame that casts the opening's edge. */}
      <mesh material={dark} position={[wx, wy, -3.16]}>
        <planeGeometry args={[ww + 0.12, wh + 0.12]} />
      </mesh>
      <mesh material={paper} position={[wx, wy, -3.15]}>
        <planeGeometry args={[ww, wh]} />
      </mesh>
      <mesh material={sodium} position={[wx, wy - wh * 0.16, -3.14]}>
        <planeGeometry args={[ww * 0.5, wh * 0.42]} />
      </mesh>
      <mesh material={frame} position={[wx, wy + wh / 2 + 0.04, -3.10]}>
        <boxGeometry args={[ww + 0.2, 0.08, 0.16]} />
      </mesh>
      <mesh material={frame} position={[wx, wy - wh / 2 - 0.085, -3.08]}>
        <boxGeometry args={[ww + 0.3, 0.1, 0.2]} />
      </mesh>
      <mesh material={frame} position={[wx - ww / 2 - 0.04, wy, -3.10]}>
        <boxGeometry args={[0.08, wh + 0.16, 0.16]} />
      </mesh>
      <mesh material={frame} position={[wx + ww / 2 + 0.04, wy, -3.10]}>
        <boxGeometry args={[0.08, wh + 0.16, 0.16]} />
      </mesh>
      {/* muntins, so it is a window and not a lightbox */}
      <mesh material={frame} position={[wx, wy, -3.14]}>
        <boxGeometry args={[0.02, wh, 0.03]} />
      </mesh>
      <mesh material={frame} position={[wx, wy - wh * 0.34, -3.14]}>
        <boxGeometry args={[ww, 0.02, 0.03]} />
      </mesh>
      {/* the sodium line under the sill, the halo in flat terms */}
      <mesh material={sodium} position={[wx, wy - wh / 2 - 0.12, -3.15]}>
        <planeGeometry args={[ww + 0.2, 0.02]} />
      </mesh>


      {/* A second, dark window and the pipe that crosses the wall: one blank
          sheet reads as a backdrop, two breaks in it read as a building. */}
      <mesh material={frame} position={[3.0, 1.0, -3.14]}>
        <boxGeometry args={[1.3, 0.035, 0.035]} />
      </mesh>
      <mesh material={frame} position={[3.65, 0.5, -3.14]}>
        <boxGeometry args={[0.035, 1.0, 0.035]} />
      </mesh>
      <mesh material={frame} position={[2.9, 1.3, -3.14]}>
        <boxGeometry args={[0.22, 0.16, 0.12]} />
      </mesh>
      {/* one sodium wall lamp, a line not a glow */}
      <mesh material={sodium} position={[3.35, 1.52, -3.17]}>
        <planeGeometry args={[0.16, 0.03]} />
      </mesh>
      {/* a conduit down the left of the frame */}
      <mesh material={frame} position={[-2.1, 0.62, -3.15]}>
        <boxGeometry args={[0.04, 1.24, 0.04]} />
      </mesh>


      {/* First-floor windows on the base face: sodium dashes, irregular, none
          on the lit face. */}
      {[
        [1.58, 0.09, 1.31], [1.72, 0.06, 1.42], [1.95, 0.12, 1.28], [2.16, 0.08, 1.47], [2.31, 0.1, 1.34]
      ].map(([dx, dw, dy], i) => (
        <mesh key={`win-${i}`} material={sodium} position={[dx, dy, -3.17]}>
          <planeGeometry args={[dw, 0.022]} />
        </mesh>
      ))}
      {/* The road is wet, so the kerb light runs back toward the camera in
          long thin streaks and pools under the window and the door: the street
          reads as a surface, not as the bottom edge of the frame. Nothing here
          blends — a streak is a flat sodium line on a flat K0 road. */}
      <mesh material={pool} rotation={[-Math.PI / 2, 0, 0]} position={[1.1, 0.05, -2.6]}>
        <planeGeometry args={[0.42, 0.26]} />
      </mesh>
      <mesh material={pool} rotation={[-Math.PI / 2, 0, 0]} position={[0.72, 0.05, -2.35]}>
        <planeGeometry args={[0.26, 0.18]} />
      </mesh>
      {[
        [0.92, 0.018, 0.62, -2.55],
        [1.06, 0.014, 0.46, -2.5],
        [1.14, 0.02, 0.7, -2.6],
        [1.22, 0.012, 0.38, -2.45]
      ].map(([sx, sw, sl, sz], i) => (
        <mesh key={`streak-${i}`} material={sodium} rotation={[-Math.PI / 2, 0, 0]} position={[sx, 0.05, sz]}>
          <planeGeometry args={[sw, sl]} />
        </mesh>
      ))}
      {/* one cyan reflection off the door, and one magenta off a sign above */}
      <mesh material={cyan} rotation={[-Math.PI / 2, 0, 0]} position={[1.28, 0.05, -2.62]}>
        <planeGeometry args={[0.012, 0.5]} />
      </mesh>

      {/* The door, with its one cyan edge. */}
      <mesh material={dark} position={[dx, dh / 2, -3.185]}>
        <planeGeometry args={[dw, dh]} />
      </mesh>
      <mesh material={cyan} position={[dx - dw * 0.3, dh * 0.5, -3.18]}>
        <planeGeometry args={[0.012, dh * 0.88]} />
      </mesh>
      <mesh material={frame} position={[dx, dh + 0.04, -3.17]}>
        <boxGeometry args={[dw + 0.12, 0.08, 0.06]} />
      </mesh>
    </group>
  );
}
