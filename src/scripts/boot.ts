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
    // The city mounts on an idle callback, not on a frame: one second and a
    // bit of three.js is 200 KB of module to evaluate plus a WebGL context, and
    // starting that on the same task as the poster's first paint is what the
    // page paid its blocking time for. The poster is already the page; the city
    // can wait for an idle slot, and the timeout keeps it from waiting forever
    // on a busy machine.
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback;
    if (idle) idle(start, { timeout: 2500 });
    else window.setTimeout(start, 1600);
  };

  if (document.readyState === "complete") afterLoad();
  else window.addEventListener("load", afterLoad, { once: true });

  window.addEventListener("scroll", start, { once: true, passive: true });
  window.addEventListener("pointerdown", start, { once: true, passive: true });
  window.addEventListener("touchstart", start, { once: true, passive: true });
  window.addEventListener("keydown", start, { once: true });
}

/**
 * The frame the poster has actually been painted.
 *
 * Everything after this point — the island's 200 KB, the WebGL context, the
 * scene's programs — is main-thread work that would otherwise land before the
 * poster has reached the screen and push the page's largest paint out by half a
 * second on a throttled phone. The first paint is the page; the city waits for
 * it rather than competing with it.
 */
function painted(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    try {
      const observer = new PerformanceObserver(() => {
        observer.disconnect();
        finish();
      });
      observer.observe({ type: "paint", buffered: true });
    } catch {
      /* no paint timing: fall through to the frame below */
    }
    requestAnimationFrame(() => requestAnimationFrame(finish));
    window.setTimeout(finish, 1500);
  });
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
    await painted();
    const { mountCity } = await import("../islands/mount");
    mountCity(document.getElementById("stage"));
  } catch (error) {
    stackFallback(error);
  }
}
