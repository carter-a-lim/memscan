import { startHud, type View } from "../city/hud";
import { applyPose } from "./overlay";
import { altitudeAt, clamp, ORBIT_ALT } from "./descent";
import type { FromWorker, ToWorker } from "./bridge";

/**
 * The page's end of the offscreen renderer.
 *
 * The canvas is handed to a worker once and never touched again: the page keeps
 * the element, the worker keeps the context and the whole frame. What crosses
 * the boundary is small and one-directional in each sense — the page says where
 * the scroll is and what the clock reads, the worker says where the camera got
 * to and where a painted board is — so the main thread's per-frame work is the
 * panels and two messages, not a scene.
 */
export interface Attempt {
  stop: () => void;
}

export interface Report {
  k: number;
  alt: number;
  station: number;
  cam: [number, number, number];
  calls: number;
}

export function canOffscreen(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function"
  );
}

export function startOffscreen(
  canvas: HTMLCanvasElement,
  dpr: number,
  onFail: (reason: unknown) => void
): Attempt {
  const search = window.location.search;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const seed = clamp(window.scrollY / maxScroll);

  const view: View & { cam: [number, number, number]; calls: number } = {
    k: seed,
    alt: altitudeAt(seed) || ORBIT_ALT,
    station: Math.round(seed * 2),
    cam: [0, 0, 0],
    calls: 0
  };
  const report: Report = view;

  // The harness reads k, alt and the camera off `__world` exactly as it does on
  // the main-thread renderer; here they are a live view of the worker's state
  // rather than the state itself.
  (window as unknown as { __world: unknown }).__world = {
    get k() {
      return report.k;
    },
    get alt() {
      return report.alt;
    },
    get station() {
      return report.station;
    },
    camera: {
      position: {
        toArray: () => report.cam.slice()
      }
    }
  };

  const offscreen = canvas.transferControlToOffscreen();
  const worker = new Worker(new URL("./render-worker.ts", import.meta.url), { type: "module" });
  let stopped = false;
  let ready = false;
  let drawn = false;

  const fail = (reason: unknown) => {
    if (stopped) return;
    stopped = true;
    onFail(reason);
  };

  worker.onerror = (event) => {
    const error = event as ErrorEvent;
    const where = String(error.filename) + ":" + String(error.lineno);
    const stack = error.error?.stack ?? "";
    fail(new Error([String(event.message || "worker failed"), where, stack].join(" | ")));
  };
  worker.onmessageerror = () => fail(new Error("worker message could not be read"));

  const post = (message: ToWorker) => {
    if (stopped) return;
    if (message.type === "tick") drawn = true;
    worker.postMessage(message);
  };

  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    if (stopped) return;
    if (message.type === "ready") {
      ready = true;
      document.documentElement.dataset.city = "ready";
    } else if (message.type === "state") {
      view.k = message.k;
      view.alt = message.alt;
      view.station = message.station;
      view.cam = message.cam;
      view.calls = message.calls;
      // The draw-call count is read off `__calls` by the harness and the gate;
      // it is the worker's counter, so it is published here rather than there.
      (window as unknown as { __calls: number }).__calls = message.calls;
    } else if (message.type === "pose") {
      applyPose({ id: message.id, hidden: message.hidden, x: message.x, y: message.y, w: message.w, h: message.h });
    } else if (message.type === "failed") {
      fail(new Error(message.message));
    }
  };

  worker.postMessage(
    {
      type: "init",
      canvas: offscreen,
      width,
      height,
      dpr,
      search,
      seed
    } satisfies ToWorker,
    [offscreen]
  );

  const stopHud = startHud(view, post);

  // The canvas being offscreen does not make it self-sizing: the page owns the
  // element, so a resize is a message.
  let resizeFrame = 0;
  const onResize = () => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      post({
        type: "resize",
        width: window.innerWidth,
        height: window.innerHeight,
        dpr
      });
    });
  };
  window.addEventListener("resize", onResize);

  // A renderer that never drew a frame. The clock is the page's, so the worker
  // being alive is not the same as it drawing: it is the state messages that
  // say so, and one arriving means the warm-up is at least running — a slow
  // machine must not be mistaken for a broken one.
  const watchdog = window.setTimeout(() => {
    if (!ready && !drawn) fail(new Error("offscreen renderer never started"));
  }, 20000);

  return {
    stop: () => {
      stopped = true;
      window.clearTimeout(watchdog);
      window.removeEventListener("resize", onResize);
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      stopHud();
      worker.terminate();
    }
  };
}
