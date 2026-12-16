/**
 * The panel's reading half: the payload the route serialized, plus the lookups
 * the four modes share.
 *
 * The panel holds no copy of its own and imports nothing from the cutscene. When
 * the payload is missing — a route that forgot to serialize it — the lookups
 * return empty and every mode falls back to a visible placeholder rather than
 * inventing a line.
 */

import type { PanelData, PanelProject, PanelStory } from "./payload";

export type { PanelData, PanelProject, PanelStory, BioLine, PanelLink, PanelStackRow } from "./payload";

const EMPTY: PanelData = { bio: [], projects: [], stories: [], links: [], stack: [], cv: "" };

let data: PanelData = EMPTY;

export function setData(next: PanelData) {
  data = next;
}

export const getData = () => data;

export const projectOf = (id: string | null): PanelProject | null => (id ? data.projects.find((p) => p.id === id) ?? null : null);

export function projectNumber(id: string | null) {
  const n = data.projects.findIndex((p) => p.id === id);
  return { n: n < 0 ? 0 : n + 1, of: data.projects.length };
}

export const storyOf = (id: string | null): PanelStory | null => (id ? data.stories.find((s) => s.id === id) ?? null : null);

export function storyNumber(id: string | null) {
  const n = data.stories.findIndex((s) => s.id === id);
  return { n: n < 0 ? 0 : n + 1, of: data.stories.length };
}

/** Two digits, because the panel reads like the machine that counts the city. */
export const pad = (n: number) => String(n).padStart(2, "0");
