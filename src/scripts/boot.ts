import { hasWebGL, stackFallback } from "../lib/mode";

/**
 * The canvas is deferred: nothing three.js shaped is fetched until the page is
 * idle, or the visitor scrolls / touches / presses a key first. The panels are
 * the LCP, the city is the enhancement.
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
  // load event has fired and a frame has been handed to the compositor, so it
  // can never be the largest contentful paint.
  const afterLoad = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => requestAnimationFrame(start), { timeout: 3200 });
    } else {
      window.setTimeout(() => requestAnimationFrame(start), 900);
    }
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
