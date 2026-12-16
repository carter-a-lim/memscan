/**
 * Which tower the pointer is on.
 *
 * The hero skyline is five towers merged into four material meshes, so a
 * raycast against what is drawn can only ever answer "a mass" — never which
 * project the visitor means. `HeroModels` therefore hands each tower in at
 * mount with the slug it already carries, and a pick resolves the pointer's ray
 * against those towers' own bounds rather than the merged geometry.
 *
 * Bounds, not triangles: the four merged meshes are the draws, these boxes are
 * the targets. Each is padded by `PAD_PX` before the ray meets it, converted
 * from pixels at that tower's depth, which is what makes a tower that reads
 * 30 px wide from the street comfortable to click without inventing a hit area
 * that covers the sky between two neighbours — the nearest tower along the ray
 * still wins.
 *
 * The canvas carries `pointer-events: none`, so there is no listener in here:
 * `HoloPanel` owns the window-level pointer and asks this module a question.
 */

import { Box3, Raycaster, Vector2, Vector3, type Camera, type Object3D, type PerspectiveCamera } from "three";

export interface PickSize {
  width: number;
  height: number;
}

/** Screen-space slack on each side of a tower, px. */
export const PAD_PX = 14;

interface Tower {
  slug: string;
  object: Object3D;
  box: Box3;
}

const towers = new Map<string, Tower>();

/**
 * Register one tower. `object` must already carry its world transform — the
 * slot's position, yaw and scale — and geometry whose bounds are the tower's;
 * `box` is an escape hatch for a caller that would rather pass the bounds it
 * already knows. Returns the unregister, so a mount effect can hand it back.
 *
 * `?hero=<slug>` renders a subset and never a different thing: what is not
 * mounted is simply not registered, and picks there return null.
 */
export function registerTower(slug: string, object: Object3D, box?: Box3): () => void {
  object.updateWorldMatrix(true, true);
  towers.set(slug, { slug, object, box: box ? box.clone() : new Box3().setFromObject(object) });
  return () => {
    if (towers.get(slug)?.object === object) towers.delete(slug);
  };
}

/** Drop every registration — the teardown for a mounting component. */
export function clearTowers(): void {
  towers.clear();
}

/** The slugs currently registered, in mount order. */
export function towerSlugs(): string[] {
  return [...towers.keys()];
}

function bounds(tower: Tower): Box3 {
  // A caller may register a holder before its geometry is attached; the lazy
  // pass costs one traversal and only happens while the box is still empty.
  if (tower.box.isEmpty()) {
    tower.object.updateWorldMatrix(true, true);
    tower.box.setFromObject(tower.object);
  }
  return tower.box;
}

/** World units one screen pixel covers at `depth`, on the camera's vertical fov. */
function unitsPerPixel(camera: Camera, size: PickSize, depth: number): number {
  const fov = (camera as PerspectiveCamera).isPerspectiveCamera ? (camera as PerspectiveCamera).fov : 50;
  const tan = Math.tan((fov * Math.PI) / 360);
  return (2 * tan * Math.max(depth, 1)) / Math.max(1, size.height);
}

const raycaster = new Raycaster();
const ndc = new Vector2();
const point = new Vector3();
const centre = new Vector3();
const expanded = new Box3();
const pad = new Vector3();

/**
 * The slug under a client-space point, or null.
 *
 * Each tower's box is widened by `PAD_PX` at its own depth and met by the
 * pointer's ray; the nearest hit wins, so a neighbour's slack never steals a
 * click from the tower in front of it.
 */
export function pickAt(clientX: number, clientY: number, camera: Camera, size: PickSize): string | null {
  if (!(size.width > 0) || !(size.height > 0)) return null;
  if (towers.size === 0) return null;
  ndc.set((clientX / size.width) * 2 - 1, -(clientY / size.height) * 2 + 1);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(ndc, camera);

  let slug: string | null = null;
  let nearest = Infinity;
  for (const tower of towers.values()) {
    const box = bounds(tower);
    if (box.isEmpty()) continue;
    box.getCenter(centre);
    const slack = PAD_PX * unitsPerPixel(camera, size, centre.distanceTo(camera.position));
    pad.set(slack, slack * 0.25, slack);
    expanded.copy(box).expandByVector(pad);
    if (!raycaster.ray.intersectBox(expanded, point)) continue;
    const depth = point.distanceTo(camera.position);
    if (depth < nearest) {
      nearest = depth;
      slug = tower.slug;
    }
  }
  return slug;
}

export interface TowerAnchor {
  /** A point on the tower: its box centre, in client pixels. */
  x: number;
  y: number;
  /** The crown's centre, in client pixels — where the tower's name sits. */
  crownX: number;
  crownY: number;
  /** False when the crown projects outside the frame. */
  onScreen: boolean;
}

const middle = new Vector3();
const crown = new Vector3();
const projected = new Vector3();

/**
 * Where a tower stands on the screen, as two points rather than a rectangle.
 *
 * A box drawn as eight projected corners is the wrong instrument under the
 * fishbowl's 100-degree lens: a corner a hand's width in front of the lens
 * projects hundreds of thousands of pixels away, and the rectangle stops
 * meaning anything. These two points — the tower's centre and the centre of its
 * crown — are inside the tower, so they are always in front of the camera when
 * the tower is, and they are what a label and a click need.
 */
export function anchorAt(slug: string, camera: Camera, size: PickSize): TowerAnchor | null {
  const tower = towers.get(slug);
  if (!tower) return null;
  const box = bounds(tower);
  if (box.isEmpty()) return null;
  camera.updateMatrixWorld();
  box.getCenter(middle);
  if (!inFront(camera, middle)) return null;
  crown.set(middle.x, box.max.y, middle.z);
  if (!inFront(camera, crown)) return null;
  const toPixel = (v: Vector3) => {
    projected.copy(v).project(camera);
    return { x: ((projected.x + 1) / 2) * size.width, y: ((1 - projected.y) / 2) * size.height };
  };
  const mid = toPixel(middle);
  const top = toPixel(crown);
  return {
    x: mid.x,
    y: mid.y,
    crownX: top.x,
    crownY: top.y,
    onScreen: top.x >= 0 && top.x <= size.width && top.y >= 0 && top.y <= size.height
  };
}

function inFront(camera: Camera, v: Vector3): boolean {
  const z = projected.copy(v).applyMatrix4(camera.matrixWorldInverse).z;
  return z < -0.5;
}
