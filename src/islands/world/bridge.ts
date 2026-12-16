export type ToWorker =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      width: number;
      height: number;
      dpr: number;
      search: string;
      /** Scroll position at load, so a reloaded page starts at its station. */
      seed: number;
    }
  | {
      type: "tick";
      /**
       * The page clock's elapsed time, in ms. The worker renders this exact
       * instant, so a capture that pins the clock freezes both renderers on the
       * same frame instead of on two frames a millisecond apart.
       */
      t: number;
      /** This frame's delta, already the one the descent integrates. */
      dt: number;
      /** Scroll position, 0..1 — the spring's mark. */
      target: number;
    }
  | {
      type: "resize";
      width: number;
      height: number;
      dpr: number;
    };

export type FromWorker =
  | { type: "ready" }
  | {
      type: "state";
      k: number;
      alt: number;
      station: number;
      cam: [number, number, number];
      calls: number;
    }
  | { type: "pose"; id: string; hidden: boolean; x: number; y: number; w: number; h: number }
  | { type: "failed"; message: string };
