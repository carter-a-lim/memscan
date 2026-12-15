import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BloomEffect, DepthOfFieldEffect, EffectComposer, EffectPass, RenderPass } from "postprocessing";
import { HalfFloatType, Vector2, Vector3 } from "three";
import { MemscanFx } from "./fx";
import { sceneState } from "./state";
import { stackFallback } from "../../lib/mode";
import { LOOK_END, WINDOW_X, WINDOW_Y, WINDOW_Z } from "./config";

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
  const focus = useMemo(() => new Vector3(LOOK_END.x, LOOK_END.y, LOOK_END.z), []);
  const screen = useMemo(() => new Vector3(), []);
  const bufferKey = useRef("");

  const { composer, fx, dof } = useMemo(() => {
    const fx = new MemscanFx();
    sceneState.fx = fx;

    const composer = new EffectComposer(gl, {
      frameBufferType: HalfFloatType,
      multisampling: 0
    });
    composer.addPass(new RenderPass(scene, camera));

    // A camera has one focal plane. The near silhouettes and the far towers
    // both fall off it, which is the cheapest thing that stops the frame
    // reading as a diagram.
    const dof = new DepthOfFieldEffect(camera, {
      focusDistance: 18,
      focalLength: 0.06,
      bokehScale: 0.95,
      resolutionScale: 0.5
    });
    // Auto-focus on the descent's own look target, so whatever the visitor is
    // reading is the plane in focus.
    dof.target = new Vector3(LOOK_END.x, LOOK_END.y, LOOK_END.z);
    // A wide in-focus band: the whole street reads, only the closest
    // silhouettes and the far towers fall off it.
    dof.circleOfConfusionMaterial.focusRange = 26;

    const bloom = new BloomEffect({
      luminanceThreshold: 0.78,
      luminanceSmoothing: 0.24,
      intensity: 0.42,
      mipmapBlur: true,
      radius: 0.22
    });

    composer.addPass(new EffectPass(camera, dof));
    composer.addPass(new EffectPass(camera, bloom, fx));
    return { composer, fx, dof };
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

      // The near silhouettes get softer as the camera closes on the street.
      const distance = camera.position.distanceTo(focus);
      dof.bokehScale = 1.1 + Math.min(1.2, Math.max(0, (40 - distance) / 24));

      composer.render();
    } catch (error) {
      stackFallback(error);
    }
  }, 1);

  return null;
}
