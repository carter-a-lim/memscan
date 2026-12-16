/**
 * Stylesheets for the surface, injected once, by name.
 *
 * The panel's CSS is imported as a string (`?inline`) so it travels in the async
 * chunk and never lands in the route's inlined stylesheet. The panel is the only
 * surface on the site that is not part of first paint, and this is the mechanism
 * that keeps it that way.
 */

export function injectStyles(id: string, css: string) {
  if (document.head.querySelector(`style[data-panel-css="${id}"]`)) return;
  const style = document.createElement("style");
  style.dataset.panelCss = id;
  style.textContent = css;
  document.head.append(style);
}
