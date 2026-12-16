import { Component, useMemo, useState, type ErrorInfo, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { Fog } from "three";
import { stackFallback } from "../../lib/mode";
import { isMobile } from "./descent";
import { Scene } from "./Scene";
import { Descent } from "../city/Descent";
import { SKY } from "./manifest";
import { WorkerStage } from "./WorkerStage";
import { canOffscreen } from "./transport";

class StageGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    stackFallback(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Two renderers, one scene.
 *
 * The city is drawn by a worker on an offscreen canvas wherever the browser can
 * hand one over — that is where its compile and upload cost stops being the
 * page's problem. Everywhere else, and if the worker dies, the same scene is
 * drawn by the same React tree on the main thread, which is what this page has
 * always done. `?screen=main` pins the fallback so it can be photographed beside
 * the worker rather than taken on trust.
 */
export default function WorldStage() {
  const [dpr] = useMemo(() => [isMobile() ? 1.25 : Math.min(2, window.devicePixelRatio || 1)], []);
  const [offscreen] = useState(
    () => canOffscreen() && new URLSearchParams(window.location.search).get("screen") !== "main"
  );
  const [lost, setLost] = useState(false);

  if (offscreen && !lost) {
    return (
      <StageGuard>
        <WorkerStage
          dpr={dpr}
          onFail={(reason) => {
            // Not a fallback to the stacked document: the city still has a
            // renderer, it is just the one on this thread.
            console.warn("[memscan] offscreen renderer unavailable, drawing on the main thread.", reason);
            setLost(true);
          }}
        />
      </StageGuard>
    );
  }

  return (
    <StageGuard>
      <Canvas
        dpr={dpr}
        camera={{ fov: 50, near: 0.1, far: 16000 }}
        style={{ pointerEvents: "none", touchAction: "auto" }}
        gl={{ antialias: true, alpha: true, stencil: false, depth: true, powerPreference: "high-performance" }}
        onCreated={({ gl, scene, camera }) => {
          gl.setClearColor(0x000000, 0);
          // One frame's draw calls are counted by hand: the post pass renders
          // last, so the renderer's own counter only ever shows its final quad.
          gl.info.autoReset = false;
          // Aerial perspective in the sky's own mid field: the far city has to
          // dissolve into the night the way it dissolves into haze by day, and
          // that band is what closes the gap between the city's far edge and
          // the top of a downward-pitched frame, where nothing in view is sky.
          scene.fog = new Fog(SKY.fog, 240, 980);
          if (gl.extensions.has("KHR_parallel_shader_compile")) {
            void gl.compileAsync(scene, camera).catch(() => undefined);
          }
          gl.domElement.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            stackFallback(new Error("WebGL context lost"));
          });
        }}
      >
        <Scene rig={<Descent />} />
      </Canvas>
    </StageGuard>
  );
}
