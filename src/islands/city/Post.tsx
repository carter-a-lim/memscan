import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from "postprocessing";
import { HalfFloatType, Vector2, Vector3 } from "three";
import { MemscanFx } from "./fx";
import { sceneState } from "./state";
import { stackFallback } from "../../lib/mode";
import { WINDOW_X, WINDOW_Y, WINDOW_Z } from "./config";

/**
 * The composer is its own chunk. It arrives after the first painted frame, so
 * bloom and the grade never sit between the visitor and content.
 */
export function Post() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

  const drawing = useMemo(() => new Vector2(), []);
  const source = useMemo(() => new Vector3(WINDOW_X, WINDOW_Y, WINDOW_Z), []);
  const screen = useMemo(() => new Vector3(), []);
  const bufferKey = useRef("");

  const { composer, fx } = useMemo(() => {
    const fx = new MemscanFx();
    sceneState.fx = fx;

    const composer = new EffectComposer(gl, {
      frameBufferType: HalfFloatType,
      multisampling: 0
    });
    composer.addPass(new RenderPass(scene, camera));

    const bloom = new BloomEffect({
      luminanceThreshold: 0.78,
      luminanceSmoothing: 0.24,
      intensity: 0.42,
      mipmapBlur: true,
      radius: 0.22
    });

    composer.addPass(new EffectPass(camera, bloom, fx));
    return { composer, fx };
  }, [gl, scene, camera]);

  useFrame(() => {
    if (document.documentElement.dataset.mode !== "descent") return;

    try {
      gl.getDrawingBufferSize(drawing);
      const key = `${drawing.width}x${drawing.height}`;
      if (key !== bufferKey.current) {
        bufferKey.current = key;
        composer.setSize(size.width, size.height);
        fx.resize(drawing.width, drawing.height);
      }
      // The god rays march toward the lit window, so the uniform is its
      // projected position; strength fades in as the descent reaches the street.
      screen.copy(source).project(camera);
      const onScreen =
        screen.z > 0 && screen.z < 1 && Math.abs(screen.x) < 1.4 && Math.abs(screen.y) < 1.4;
      if (onScreen) {
        fx.set("uLight", new Vector2(screen.x * 0.5 + 0.5, screen.y * 0.5 + 0.5));
      }
      fx.set("uRay", onScreen ? Math.max(0, sceneState.k * 1.4 - 0.35) : 0);

      composer.render();
    } catch (error) {
      stackFallback(error);
    }
  }, 1);

  return null;
}
