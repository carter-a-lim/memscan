/**
 * The panel's data, assembled on the server and handed over as a payload.
 *
 * Server-side only: imported by a route's frontmatter, never by a client island.
 * That is deliberate. The panel reads the registry through this one file, so the
 * surface has no runtime dependency on `world/cutscene/content.ts` and cannot
 * pull the cutscene's own code into the panel's chunk — or, worse, split the
 * registry into a shared chunk that first paint pays for. The cutscene page and
 * this route both mount the panel the same way: serialize, boot, open by id.
 *
 * Nothing here invents a fact. Names and heights come from the models' registry,
 * the stack comes from `package.json`, and every line Carter owes stays empty
 * with `todo: true` so the surface prints TODO(carter) instead of copy.
 */

import { CONTENT, PROJECTS, STORIES, TOWER_LABEL, byId } from "../world/cutscene/content";
import pkg from "../../../package.json";
import { withBase } from "../../lib/url";

export interface BioLine {
  id: string;
  text: string;
  todo: boolean;
  note: string;
}

export interface PanelProject {
  id: string;
  label: string;
  height: string;
  heightM: number | null;
  sentence: string;
  href: string | null;
  todo: boolean;
}

export interface PanelStory {
  id: string;
  heading: string;
  paragraphs: [string, string, string];
  image: string | null;
  todo: boolean;
}

export interface PanelLink {
  id: string;
  label: string;
  href: string;
  note: string;
}

export interface PanelStackRow {
  name: string;
  version: string;
  what: string;
}

export interface PanelData {
  bio: BioLine[];
  projects: PanelProject[];
  stories: PanelStory[];
  links: PanelLink[];
  stack: PanelStackRow[];
  cv: string;
}

const BIO_SLOTS = [
  { id: "fact-origin", note: "where this starts" },
  { id: "fact-craft", note: "what he builds" },
  { id: "fact-now", note: "what he is on now" }
] as const;

/** The three links that exist as facts in this repository. */
const LINKS: PanelLink[] = [
  { id: "github", label: "GitHub", href: "https://github.com/carter-a-lim", note: "carter-a-lim" },
  { id: "vocaview", label: "Vocaview", href: "https://vocaview.com", note: "vocaview.com" },
  { id: "cv", label: "CV", href: withBase("/Technical-Resume-April-2026.pdf"), note: "pdf" }
];

/** What the site itself is built with; the versions are the declared ranges. */
const WHAT: Record<string, string> = {
  astro: "the site",
  react: "the surface, as components",
  "react-dom": "mounting it in the page",
  "@react-three/fiber": "the city, as react",
  three: "the city, as geometry",
  postprocessing: "ink and halftone",
  lenis: "scroll, smoothed",
  typescript: "all of it, typed",
  playwright: "every capture",
  lighthouse: "the gates"
};

export function buildPayload(): PanelData {
  const bio: BioLine[] = BIO_SLOTS.map((slot) => {
    const item = byId(slot.id);
    return {
      id: slot.id,
      text: item?.line ?? "",
      todo: !item || item.todo === true || !item.line,
      note: slot.note
    };
  });

  const projects: PanelProject[] = PROJECTS.map((project) => ({
    id: project.id,
    label: TOWER_LABEL[project.id] ?? project.id,
    height: project.sub ?? (project.heightM ? `${project.heightM} m` : ""),
    heightM: project.heightM ?? null,
    sentence: project.line,
    href: project.href ?? null,
    todo: project.todo === true || !project.line
  }));

  const stories: PanelStory[] = STORIES.map((story) => ({
    id: story.id,
    heading: story.heading,
    paragraphs: story.paragraphs,
    image: story.image,
    todo: story.todo
  }));

  const deps: Record<string, string> = (pkg as { dependencies?: Record<string, string> }).dependencies ?? {};
  const stack: PanelStackRow[] = Object.keys(WHAT)
    .filter((name) => name in deps)
    .map((name) => ({ name, version: deps[name], what: WHAT[name] }));

  return { bio, projects, stories, links: LINKS, stack, cv: withBase("/Technical-Resume-April-2026.pdf") };
}

/** The count the surface reports: how many items the registry is carrying. */
export const streamCount = CONTENT.length;
