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

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(start, { timeout: 1600 });
  } else {
    window.setTimeout(start, 1600);
  }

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
