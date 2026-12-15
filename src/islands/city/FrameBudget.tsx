import { useRef } from "react";
import { useFrame } from "@react-three/fiber";

/**
 * If the machine cannot hold a frame rate, drop the pixel ratio once. A small
 * watcher rather than a library: this is the only adaptive behaviour the scene
 * needs.
 */
export function FrameBudget({ dpr, onDecline }: { dpr: number; onDecline: () => void }) {
  const state = useRef({ frames: 0, time: 0, done: false });

  useFrame((_, delta) => {
    if (state.current.done) return;
    state.current.frames += 1;
    state.current.time += delta;

    if (state.current.time > 3) {
      const fps = state.current.frames / state.current.time;
      state.current.frames = 0;
      state.current.time = 0;
      if (fps < 38 && dpr > 1) {
        state.current.done = true;
        onDecline();
      }
    }
  });

  return null;
}
