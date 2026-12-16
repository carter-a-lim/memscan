import { hasDocument } from "./env";

/**
 * A 2D scratch canvas, wherever this code is running.
 *
 * Signs, boards, halos, the layer stack's posterise step and the hero stencils
 * all paint their textures with the 2D API before three ever sees them. With
 * the renderer in a worker there is no `document`, so the surface is an
 * OffscreenCanvas instead — same API, same pixels, and it has to be a surface
 * the *scene* owns rather than the page.
 */
export interface Surface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

export function surface(width: number, height: number, readFrequently = false): Surface | null {
  const options: CanvasRenderingContext2DSettings = readFrequently ? { willReadFrequently: true } : {};
  if (hasDocument()) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", options);
    return ctx ? { canvas, ctx } : null;
  }
  if (typeof OffscreenCanvas === "undefined") return null;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", options);
  if (!ctx) return null;
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    ctx: ctx as unknown as CanvasRenderingContext2D
  };
}
