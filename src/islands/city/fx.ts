import { BlendFunction, Effect } from "postprocessing";
import { Uniform, Vector2 } from "three";
import { FX_FRAGMENT } from "./shaders";

/**
 * Chromatic aberration that widens toward the frame edge, film grain, scanline
 * modulation, a vignette and a short row-shift glitch on station changes.
 * Uniforms are written through `set`, which refuses unknown keys.
 */
export class MemscanFx extends Effect {
  constructor() {
    super("MemscanFX", FX_FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ["uTime", new Uniform(0)],
        ["uGlitch", new Uniform(0)],
        ["uAberration", new Uniform(0.0016)],
        ["uResolution", new Uniform(new Vector2(1, 1))],
        ["uGrain", new Uniform(0.008)],
        ["uScan", new Uniform(0.28)],
        ["uLight", new Uniform(new Vector2(0.5, 0.5))],
        ["uRay", new Uniform(0)],
        ["uGrade", new Uniform(1)]
      ])
    });
  }

  set(key: string, value: unknown) {
    const uniform = this.uniforms.get(key);
    if (uniform) uniform.value = value;
  }

  resize(width: number, height: number) {
    const uniform = this.uniforms.get("uResolution");
    if (uniform && uniform.value instanceof Vector2) uniform.value.set(width, height);
  }
}
