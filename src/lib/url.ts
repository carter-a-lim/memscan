/** Base-aware paths, so the same build works at / and at /memscan/. */
export const BASE = import.meta.env.BASE_URL;

export function withBase(path: string): string {
  const base = BASE.endsWith("/") ? BASE.slice(0, -1) : BASE;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
