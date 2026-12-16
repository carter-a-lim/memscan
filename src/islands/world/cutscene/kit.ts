/**
 * The cutscene's shared vocabulary: the two materials a new prop may use, and
 * the one handoff between the figure and the panel.
 *
 * A prop is either a mass (it takes ink, halftone and the ladder's three bands)
 * or an emitter (flat, opaque, self-lit, and therefore skipped by the ink pass
 * because the prepass only keeps mass materials). There is no third kind.
 */

import { Camera, Color, MeshBasicMaterial, Object3D, PerspectiveCamera, Vector3 } from "three";
import { massMaterial, warpStockMaterial, type MassOptions } from "../toon";
import { NEON } from "../manifest";

/** A prop's own step: the two mass families, nothing else. Light is an emitter. */
export type Step = "L3" | "L4";

/** A face on the ladder. `facade: false` because a prop has no window lattice. */
export function mass(step: Step = "L4", opts: MassOptions = {}) {
  return massMaterial(step, { facade: false, ...opts });
}

/** A lit surface: one hex, no falloff, no glow. Never additively blended. */
export function emitter(hex: string, opts: { fog?: boolean } = {}) {
  const color = new Color(hex);
  const material = warpStockMaterial(
    new MeshBasicMaterial({
      color,
      toneMapped: false,
      fog: opts.fog ?? true,
      transparent: false,
      opacity: 1
    })
  );
  // An emitter is not a mass: the ink prepass must never see it.
  material.userData.registerMass = false;
  return material;
}

/** The ladder hexes an emitter may take, by name. */
export const INKS = { ...NEON } as const;

/**
 * The hologram, as state rather than as a parent-child link: the figure owns the
 * watch and writes the quad's world transform, the panel owns the type and reads
 * it. Neither imports the other, so they stay separate files.
 */
export interface HoloState {
  /** 0..1, how far the panel has bloomed out of the bezel. */
  open: number;
  /** Which content the panel is showing. */
  mode: "bio" | "case";
  /** A project id when the mode is `case`. */
  project: string | null;
  /** World transform of the quad's centre, and its size in world units. */
  node: Object3D | null;
  width: number;
  height: number;
  /** Projected screen rect, filled every frame by the panel. */
  rect: { x: number; y: number; w: number; h: number; visible: boolean };
}

export const holo: HoloState = {
  open: 0,
  mode: "bio",
  project: null,
  node: null,
  width: 1,
  height: 1,
  rect: { x: 0, y: 0, w: 0, h: 0, visible: false }
};

const v = new Vector3();

/**
 * Project the hologram's quad to CSS pixels; the panel draws itself there.
 *
 * The quad is a real object in the scene, so it turns and foreshortens with the
 * camera for free: the DOM type is placed on the plane the light is drawn on,
 * which is the only way a panel that lives in the world can hold real text.
 */
export interface ScreenPoint {
  x: number;
  y: number;
  /** Pixels per world unit at the point's depth, so a quad sizes itself. */
  pxPerUnit: number;
  visible: boolean;
}

/**
 * Where a world-space anchor lands on the page, and how big a world unit is
 * there. Both reading surfaces use this — the wrist hologram and the cards
 * passing on the walls — so type lies on the plane the light is drawn on.
 */
export function projectPoint(node: Object3D, camera: Camera, width: number, height: number): ScreenPoint {
  node.updateWorldMatrix(true, false);
  const p = v.setFromMatrixPosition(node.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
  const depth = -p.z;
  if (depth <= 0.01) return { x: 0, y: 0, pxPerUnit: 0, visible: false };
  const ndc = p.clone().applyMatrix4(camera.projectionMatrix);
  const fov = ((camera as PerspectiveCamera).fov ?? 50) * (Math.PI / 180);
  return {
    x: (ndc.x * 0.5 + 0.5) * width,
    y: (-ndc.y * 0.5 + 0.5) * height,
    pxPerUnit: height / (2 * Math.tan(fov / 2) * depth),
    visible: ndc.z < 1 && Math.abs(ndc.x) < 1.6 && Math.abs(ndc.y) < 1.6
  };
}

export function projectHolo(camera: Camera, width: number, height: number) {
  const node = holo.node;
  if (!node || holo.open <= 0.01) {
    holo.rect.visible = false;
    return;
  }
  node.updateWorldMatrix(true, false);
  v.setFromMatrixPosition(node.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
  const depth = -v.z;
  if (depth <= 0.01) {
    holo.rect.visible = false;
    return;
  }
  const ndc = v.clone().applyMatrix4(camera.projectionMatrix);
  const px = (ndc.x * 0.5 + 0.5) * width;
  const py = (-ndc.y * 0.5 + 0.5) * height;
  const fov = ((camera as PerspectiveCamera).fov ?? 50) * (Math.PI / 180);
  const pxPerUnit = height / (2 * Math.tan(fov / 2) * depth);
  const w = holo.width * holo.open * pxPerUnit;
  holo.rect = {
    x: px,
    y: py,
    w,
    h: w * (holo.height / holo.width),
    visible: ndc.z < 1 && Math.abs(ndc.x) < 1.6 && Math.abs(ndc.y) < 1.6
  };
}
