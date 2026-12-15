/**
 * Card maths. Every plane in the world is a card measured in screen heights:
 * the orthographic frame is [-aspect, aspect] x [-1, 1], so one screen height
 * is two units and a plate is PLATE_ASPECT screen heights wide.
 *
 * A layer only ever has to cover its own altitude band, so the strip's height —
 * and therefore how many plates it stacks — is derived from `p` and the band,
 * never hand-tuned. That is what stops the frame tearing at the edge: the strip
 * is exactly as tall as the layer's travel plus one frame, positioned so the
 * last frame of the band lands on the frame's bottom edge.
 */

import { LAYERS, PLATE_ASPECT, type Layer } from "./manifest";

export interface CardGeometry {
  offsetMax: number;
  screens: number;
  bottom: number;
  top: number;
}

export function cardOf(layer: Layer): CardGeometry {
  const [lo, hi] = layer.band;
  const offsetMax = Math.max(0, 2 * layer.p * Math.log(hi / lo));
  const screens = Math.max(1, Math.ceil((2 + offsetMax) / 2 - 1e-6));
  const bottom = -1 - offsetMax;
  return { offsetMax, screens, bottom, top: bottom + screens * 2 };
}

export const OVERSCAN = 1.014;

export function offsetAt(layer: Layer, alt: number): number {
  const [lo, hi] = layer.band;
  const y = Math.min(hi, Math.max(lo, alt));
  return 2 * layer.p * Math.log(hi / y);
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1)));
  return t * t * (3 - 2 * t);
}

/** Opacity from the authored fade pair; both edges are altitude, not scroll. */
export function opacityAt(layer: Layer, alt: number): number {
  let op = 1;
  if (layer.fade.in) op *= smoothstep(layer.fade.in[0], layer.fade.in[1], alt);
  if (layer.fade.out) op *= 1 - smoothstep(layer.fade.out[0], layer.fade.out[1], alt);
  return op;
}

/** Width of a plate's card at a given frame aspect, cropped rather than squashed. */
export function cardWidth(aspect: number, screens: number): number {
  return Math.max(2 * aspect, PLATE_ASPECT * 2 * screens);
}

export const CARDS = new Map(LAYERS.map((layer) => [layer.id, cardOf(layer)]));
