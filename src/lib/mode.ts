/**
 * True when this browser exposes WebGL at all.
 *
 * This deliberately does not create a context. Probing one costs 170 ms of
 * blocking main thread on a throttled phone — the driver initialises, then the
 * probe throws that context away and the renderer pays for a second one — and
 * it is the same answer the canvas gets a moment later. A browser without the
 * API is turned away here; a browser whose driver refuses to hand out a context
 * is caught by the stage guard, which falls back to the stacked document.
 */
export function hasWebGL(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof WebGLRenderingContext !== "undefined" &&
    typeof WebGL2RenderingContext !== "undefined"
  );
}

/**
 * If the city cannot start, the panels must still work. Drop the fixed-panel
 * descent layout, clear the inline styles the camera rig wrote, and let the
 * stacked document render. Called from the mount guard, the error boundary and
 * a failed post-processing pass.
 */
export function stackFallback(reason?: unknown) {
  const root = document.documentElement;
  if (root.dataset.mode !== "descent") return;

  root.setAttribute("data-mode", "stacked");
  root.setAttribute("data-city", "failed");
  document.querySelectorAll<HTMLElement>(".station").forEach((el) => {
    el.removeAttribute("style");
    el.removeAttribute("inert");
  });

  const stage = document.getElementById("stage");
  if (stage) stage.replaceChildren();
  if (reason) {
    console.warn("[memscan] city unavailable, showing the stacked document.", reason);
  }
}
