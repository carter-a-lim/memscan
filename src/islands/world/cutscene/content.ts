/**
 * The content set: one registry, read by the fall's stream, beat 2's signage,
 * beat 5's case studies and — later — the dossier.
 *
 * Nothing here is invented. Every line that is Carter's own is a visible
 * TODO(carter) placeholder until he writes it; the projects' names and heights
 * are facts from the models and are never placeholders.
 */

export type Kind = "fact" | "rule" | "credit" | "project" | "story";

export interface Item {
  id: string;
  kind: Kind;
  /** What the item says. Empty while the line is Carter's to write. */
  line: string;
  /** A rule's parenthetical, a credit's role, a project's one clause. */
  sub?: string;
  /** Only where one exists in the repo's own facts. */
  href?: string;
  /** Projects only: the model's real height, in metres. */
  heightM?: number;
  /** True while `line` is a placeholder, which renders as a designer's note. */
  todo?: boolean;
}

const owed = (line: string) => line.length === 0;

/**
 * The record. Order is descent order for the fall, and the first two
 * fact/credit items are what beat 2's two glances pick up.
 */
const STREAMED: Array<Omit<Item, "todo">> = [
  { id: "fact-origin", kind: "fact", line: "" },
  { id: "fact-craft", kind: "fact", line: "" },
  { id: "rule-one", kind: "rule", line: "", sub: "" },
  { id: "rule-two", kind: "rule", line: "", sub: "" },
  { id: "credit-vocaview", kind: "credit", line: "", sub: "" },
  { id: "credit-stack", kind: "credit", line: "", sub: "" },
  { id: "fact-now", kind: "fact", line: "" },
  { id: "rule-three", kind: "rule", line: "", sub: "" },
  { id: "credit-lab", kind: "credit", line: "", sub: "" }
];

export const CONTENT: Item[] = STREAMED.map((item) => ({ ...item, todo: owed(item.line) }));

/**
 * The five towers. Names and heights are the models' own; the sentence, role and
 * year are Carter's and are placeholders.
 */
const CROWNS: Array<Omit<Item, "todo">> = [
  {
    id: "project-mems",
    kind: "project",
    line: "",
    sub: "620 m",
    heightM: 620
  },
  {
    id: "project-vora",
    kind: "project",
    line: "",
    sub: "380 m",
    heightM: 380
  },
  {
    id: "project-vocaview",
    kind: "project",
    line: "",
    sub: "300 m",
    heightM: 300,
    href: "https://vocaview.com"
  },
  {
    id: "project-offmenu",
    kind: "project",
    line: "",
    sub: "241.6 m",
    heightM: 241.6
  },
  {
    id: "project-campuscompass",
    kind: "project",
    line: "",
    sub: "220 m",
    heightM: 220
  }
];

export const PROJECTS: Item[] = CROWNS.map((item) => ({ ...item, todo: owed(item.line) }));

/** The names the towers carry in the world, in the same order as PROJECTS. */
export const TOWER_LABEL: Record<string, string> = {
  "project-mems": "MEMS",
  "project-vora": "VORA",
  "project-vocaview": "VOCAVIEW",
  "project-offmenu": "OFFMENU",
  "project-campuscompass": "CAMPUSCOMPASS"
};

/** Beat 2's two glances take the first two non-project items. */
export const SIGNAGE_ITEMS = CONTENT.slice(0, 2);

/** Beat 3's stream: nine items, one per 60 m of descent from 540 m down. */
export const STREAM = CONTENT.map((item, i) => ({ ...item, altM: 540 - i * 60 }));

/**
 * The side street. Two kinds of thing stand in it: side quests, which are signs,
 * and up to three storefronts, which are facades that open a story in the panel.
 * No interiors: a storefront is a lit doorway and a sign, and that is the whole
 * of it.
 */
const QUESTS: Array<Omit<Item, "todo">> = [
  { id: "quest-one", kind: "fact", line: "" },
  { id: "quest-two", kind: "fact", line: "" },
  { id: "quest-three", kind: "fact", line: "" }
];

export const SIDE_QUESTS: Item[] = QUESTS.map((item) => ({ ...item, todo: owed(item.line) }));

/** A story: a heading, three short paragraphs and one image. All Carter's. */
export interface Story {
  id: string;
  heading: string;
  paragraphs: [string, string, string];
  image: string | null;
  todo: boolean;
}

const story = (id: string, heading: string): Story => ({
  id,
  heading,
  paragraphs: ["", "", ""],
  image: null,
  todo: owed(heading)
});

export const STORIES: Story[] = [
  story("story-market", "Mustang Market"),
  story("story-storefront-two", ""),
  story("story-storefront-three", "")
];

export const storyById = (id: string) => STORIES.find((s) => s.id === id) ?? null;

export const byId = (id: string) => [...CONTENT, ...PROJECTS].find((i) => i.id === id) ?? null;
