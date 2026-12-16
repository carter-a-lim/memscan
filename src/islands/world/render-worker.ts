/// <reference lib="webworker" />
import { createElement } from "react";
import { advance, createRoot, extend } from "@react-three/fiber";
import * as THREE from "three";
import { WebGLRenderer } from "three";
import { Drive } from "./Drive";
import { altitudeAt } from "./descent";
import { setEnv } from "./env";
import { LAYERS } from "./manifest";
import { setPoseSink } from "./overlay";
import { world } from "./state";
import { warmDone } from "./warm";
import type { FromWorker, ToWorker } from "./bridge";

/**
 * The renderer's own thread.
 *
 * Everything that used to interrupt the page — compiling a material, uploading
 * a city, drawing a frame — happens here, and the page keeps only the panels.
 * The canvas arrives already transferred, so there is no readback and no copy:
 * the worker draws into the same surface the compositor puts on the screen.
 *
 * Two things about this path are not obvious and both are load bearing:
 *
 *  - `createRoot` does not go through `<Canvas>`, so nothing registers three's
 *    namespace for the JSX catalogue. `extend(THREE)` is that registration, and
 *    without it every intrinsic element is an unknown object.
 *  - the loop is driven from the page's clock, not from this thread's own
 *    frames. `frameloop: "never"` plus an explicit `advance(t)` means the frame
 *    drawn is the instant the page asked for, which is what makes a pinned
 *    capture of this renderer comparable with one of the main-thread renderer.
 */
const post = (message: FromWorker) => self.postMessage(message);

self.addEventListener("error", (event) => {
  const error = event as ErrorEvent;
  post({ type: "failed", message: "uncaught: " + String(error.message) + " <- " + String(error.error?.stack) });
});
self.addEventListener("unhandledrejection", (event) => {
  const reason = (event as PromiseRejectionEvent).reason as Error | undefined;
  post({ type: "failed", message: "rejected: " + String(reason?.message) + " <- " + String(reason?.stack) });
});

self.onmessage = async (event: MessageEvent<ToWorker>) => {
  const message = event.data;

  if (message.type !== "init") return;

  const { canvas, width, height, dpr, search, seed } = message;
  setEnv({ search, width, height });
  setPoseSink((pose) =>
    post({ type: "pose", id: pose.id, hidden: pose.hidden, x: pose.x, y: pose.y, w: pose.w, h: pose.h })
  );

  try {
    const { Scene } = await import("./Scene");

    const gl = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      stencil: false,
      depth: true,
      powerPreference: "high-performance"
    });
    gl.setClearColor(0x000000, 0);
    // One frame's draw calls are counted by hand: the post pass renders last,
    // so the renderer's own counter only ever shows its final quad.
    gl.info.autoReset = false;

    extend(THREE as unknown as Parameters<typeof extend>[0]);

    const root = createRoot(canvas);
    root.configure({
      gl,
      size: { width, height, top: 0, left: 0 },
      dpr,
      frameloop: "never",
      camera: { fov: 50, near: 0.1, far: 16000 }
    });

    // A reloaded page starts at its station rather than descending to it: the
    // scroll it was left at is where the camera belongs on the first frame.
    world.k = seed;
    world.targetK = seed;
    world.alt = altitudeAt(seed);
    world.lagAlt = LAYERS.map(() => world.alt);

    root.render(createElement(Scene, { rig: createElement(Drive) }));

    let armed = false;
    let ready = false;

    self.onmessage = (next: MessageEvent<ToWorker>) => {
      const tick = next.data;
      try {
      if (tick.type === "init") return;
      if (tick.type === "resize") {
        setEnv({ width: tick.width, height: tick.height });
        root.configure({ size: { width: tick.width, height: tick.height, top: 0, left: 0 }, dpr: tick.dpr });
        return;
      }
      if (tick.type !== "tick") return;

      world.targetK = tick.target;
      // `advance` reads the delta as the distance from the clock's elapsed
      // time, so putting the clock back by one frame is what makes this frame's
      // delta exactly the delta the page integrated — pinned frames included.
      if (world.clock) world.clock.elapsedTime = tick.t - tick.dt;
      advance(tick.t);

      // The stage stays invisible until the scene has paid for its programs and
      // then drawn one full frame: see `warm.ts` and `Descent`.
      if (!ready) {
        if (warmDone()) {
          if (armed) {
            ready = true;
            post({ type: "ready" });
          } else {
            armed = true;
          }
        } else {
          armed = false;
        }
      }

      const cam = world.camera?.position;
      post({
        type: "state",
        k: world.k,
        alt: world.alt,
        station: world.station,
        cam: cam ? [cam.x, cam.y, cam.z] : [0, 0, 0],
        calls: world.calls
      });
      } catch (error) {
        post({ type: "failed", message: "tick: " + String(error) + " :: " + String((error as Error)?.stack) });
      }
    };
  } catch (error) {
    post({ type: "failed", message: String(error) });
  }
};
