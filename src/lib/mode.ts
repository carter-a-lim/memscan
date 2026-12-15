/** True when a WebGL context can be created at all. */
export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ??
      canvas.getContext("webgl") ??
      canvas.getContext("experimental-webgl");
    if (!gl) return false;
    const lose = (gl as WebGLRenderingContext).getExtension("WEBGL_lose_context");
    lose?.loseContext();
    return true;
  } catch {
    return false;
  }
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
