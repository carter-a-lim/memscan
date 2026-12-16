import { hasWebGL, stackFallback } from "../lib/mode";

/**
 * The canvas is deferred: nothing three.js shaped is fetched until the page is
 * idle, or the visitor scrolls / touches / presses a key first. The panels and
 * the poster are the page; the city is the enhancement.
 */
const root = document.documentElement;

if (root.dataset.mode === "descent") {
  let started = false;

  const start = () => {
    if (started) return;
    started = true;
    void load();
  };

  // The panels and the poster are the first paint. The canvas mounts once the
  // largest element on the page has painted and a frame has gone to the
  // compositor, so building the city can never be the thing that delays the
  // largest contentful paint — and it cannot be the paint itself either.
  const afterLoad = () => {
    // Two frames after load: the panels and the poster have painted, and the
    // city's build starts on a frame the browser has already shown.
    requestAnimationFrame(() => requestAnimationFrame(start));
  };

  if (document.readyState === "complete") afterLoad();
  else window.addEventListener("load", afterLoad, { once: true });

  window.addEventListener("scroll", start, { once: true, passive: true });
  window.addEventListener("pointerdown", start, { once: true, passive: true });
  window.addEventListener("touchstart", start, { once: true, passive: true });
  window.addEventListener("keydown", start, { once: true });
}

async function load() {
  if (!hasWebGL()) {
    stackFallback(new Error("WebGL unavailable"));
    return;
  }

  try {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => window.setTimeout(resolve, 1000))
    ]);
    const { mountCity } = await import("../islands/mount");
    mountCity(document.getElementById("stage"));
  } catch (error) {
    stackFallback(error);
  }
}
