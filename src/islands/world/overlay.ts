import { hasDocument } from "./env";

/**
 * Where a painted board and its HTML link line up.
 *
 * Two things project a DOM element onto the render: the VOCAVIEW board in
 * `Signs` and the shopfront link in `Plaza`. The projection needs the camera;
 * the element needs the document. When the renderer is in a worker those are on
 * different threads, so the pose is published here and applied on the side that
 * owns the element — the main thread installs a sink, and with no sink this
 * writes the style directly, which is what the main-thread renderer does.
 */
export interface Pose {
  id: string;
  hidden: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

let sink: ((pose: Pose) => void) | null = null;

export function setPoseSink(next: ((pose: Pose) => void) | null) {
  sink = next;
}

export function publishPose(pose: Pose) {
  if (sink) {
    sink(pose);
    return;
  }
  applyPose(pose);
}

/** Write the pose onto the element that owns it — the main thread's side. */
export function applyPose(pose: Pose) {
  if (!hasDocument()) return;
  const el = document.getElementById(pose.id);
  if (!el) return;
  if (pose.hidden) {
    el.style.visibility = "hidden";
    return;
  }
  el.style.transform = `translate3d(${(pose.x).toFixed(1)}px, ${(pose.y).toFixed(1)}px, 0)`;
  el.style.width = `${pose.w.toFixed(1)}px`;
  el.style.height = `${pose.h.toFixed(1)}px`;
  el.style.visibility = "visible";
}
