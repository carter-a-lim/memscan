import { useEffect, useRef } from "react";
import { startOffscreen } from "./transport";

/**
 * The offscreen stage: an empty canvas the page owns, and a worker that draws
 * into it. If the worker cannot start, or dies, the caller puts the
 * main-thread renderer up instead — the city is never lost to a worker.
 */
export function WorkerStage({ dpr, onFail }: { dpr: number; onFail: (reason: unknown) => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const fail = useRef(onFail);
  fail.current = onFail;

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const attempt = startOffscreen(element, dpr, (reason) => fail.current(reason));
    return () => attempt.stop();
  }, [dpr]);

  return <canvas ref={canvas} style={{ pointerEvents: "none", touchAction: "auto" }} />;
}
