import { useMemo } from "react";
import { DoubleSide } from "three";
import { RAMP, BLOCK_MAX_H } from "./manifest";

/**
 * The sky, in world units. The multiplane cards are measured in screen heights
 * against a two-unit ortho frustum, so they cannot cover a camera a hundred units
 * up: the sky belongs with the geometry.
 *
 * Three bands, each a run of vertical strips with a jittered top edge so the
 * boundary is ragged rather than a ruled line. The gold band is anchored at the
 * ground plane, where the city meets the sky, so it can never sit under a
 * silhouette.
 */

const seed = (n: number) => {
  let s = n;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

export function Sky() {
  const strips = useMemo(() => {
    const rnd = seed(99);
    const W = 26 * BLOCK_MAX_H;
    const H = 12 * BLOCK_MAX_H;
    const COUNT = 26;
    const sw = W / COUNT;
    const bands = [
      { base: -H * 0.02, h: H * 0.16, color: RAMP.S2.base },
      { base: H * 0.14, h: H * 0.34, color: RAMP.S1.base },
      { base: H * 0.48, h: H * 0.62, color: RAMP.S0.base }
    ];
    const out: { x: number; y: number; w: number; h: number; color: string }[] = [];
    for (const b of bands) {
      for (let i = 0; i < COUNT; i += 1) {
        const jitter = (rnd() - 0.5) * H * 0.07;
        const top = b.base + b.h + jitter;
        out.push({
          x: -W / 2 + i * sw + sw / 2,
          y: (top + b.base) / 2,
          w: sw + 1,
          h: Math.max(2, top - b.base),
          color: b.color
        });
      }
    }
    return out;
  }, []);

  return (
    <>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -900]}>
      <planeGeometry args={[12000, 12000]} />
      <meshBasicMaterial color={RAMP.K0.base} toneMapped={false} side={DoubleSide} />
    </mesh>
    <group position={[0, 0, -2200]}>
      {strips.map((s, i) => (
        <mesh key={`sky-${i}`} position={[s.x, s.y, 0]}>
          <planeGeometry args={[s.w, s.h]} />
          <meshBasicMaterial color={s.color} toneMapped={false} side={DoubleSide} />
        </mesh>
      ))}
    </group>
    </>
  );
}
