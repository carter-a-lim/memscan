import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from "postprocessing";
import { HalfFloatType, Vector2 } from "three";
import { MemscanFx } from "./fx";
import { sceneState } from "./state";
import { stackFallback } from "../../lib/mode";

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
      composer.render();
    } catch (error) {
      stackFallback(error);
    }
  }, 1);

  return null;
}
