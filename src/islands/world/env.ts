/**
 * The page's own facts, for code that has to run with no document.
 *
 * The renderer can live in a worker now, and a worker has neither `window` nor
 * `location.search`: the query string, the frame size and the device pixel
 * ratio arrive over the bridge instead. These are the same values on both
 * threads — the main thread reads them once and sends them — so a look switch
 * or a capture URL means the same thing on either path.
 */
export interface Env {
  search: string;
  width: number;
  height: number;
}

const shared = globalThis as { __msEnv?: Env };

export const env: Env =
  shared.__msEnv ??
  (shared.__msEnv = {
    search: typeof window !== "undefined" ? window.location.search : "",
    width: typeof window !== "undefined" ? window.innerWidth : 1440,
    height: typeof window !== "undefined" ? window.innerHeight : 900
  });

export function setEnv(patch: Partial<Env>) {
  Object.assign(env, patch);
}

export const hasDocument = () => typeof document !== "undefined";
