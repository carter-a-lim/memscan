import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from "postprocessing";
import { HalfFloatType, Vector2 } from "three";
import { isMobile } from "./config";
import type { MemscanFx } from "./fx";
import { stackFallback } from "../../lib/mode";

export function Post({ fx }: { fx: MemscanFx }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

  const drawing = useMemo(() => new Vector2(), []);
  const bufferKey = useRef("");

  const composer = useMemo(() => {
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
    return composer;
  }, [gl, scene, camera, fx]);

  // Phones and anything that reports a small screen render the scene straight
  // to the canvas: the bloom and the grade are an enhancement, never the load.
  const straight = useMemo(() => isMobile(), []);

  useFrame(() => {
    if (document.documentElement.dataset.mode !== "descent") return;

    if (straight) {
      try {
        gl.render(scene, camera);
      } catch (error) {
        stackFallback(error);
      }
      return;
    }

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
