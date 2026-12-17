/**
 * One plan block's vertical form: how its plate turns into a compound.
 *
 * `plan.ts` measures the plate — the block's footprint, yaw, design height and
 * its distance from the core. This file turns that plate into a podium and one
 * to three shafts standing on it, each with its own height and its own small
 * setback, and a crown on the tallest. That is the reference's own grammar: a
 * low plate covering the lot with two or three towers of different heights
 * growing out of it, never one extruded polygon per block.
 *
 * Everything is deterministic from the building's index and the block it came
 * from, so a capture can be compared with the one before it and two runs of the
 * plan agree.
 *
 * The grammar is the film's own (`world/massing.ts`): a mass is a stack of
 * volumes, each inset from the one below and shorter, topped by a crown. Here it
 * is closed-form instead of greedy — every stack closes on the block's own
 * height, every prism rests on the face beneath it, and the crown is built out
 * of the same prisms rather than drawn as furniture above the roof, so the
 * silhouette a gate measures is the silhouette the geometer gets.
 *
 * Neighbours never share a crown: the plan's own blocks are 5-coloured once on
 * their real adjacency graph (plates that touch, or come within a kerb — four
 * units — of each other), so two blocks that stand beside each other always
 * carry different crowns. The colouring is a pure function of the traced plan,
 * so it is the same every run. The shaft count, the shaft heights and the prism
 * count come from the building's own seed, so the two axes do not correlate into
 * stripes.
 */

import { blocks as planBlocks } from "./plan";

export interface Prism {
  /** Centre, in world x/z, like every other mass in the district. */
  x: number;
  z: number;
  w: number;
  d: number;
  /** Yaw, radians — the block's own, so a mass lines up with its road. */
  ry: number;
  /** Bottom of the prism; the one below ends exactly here. */
  y0: number;
  h: number;
}

export interface Form {
  prisms: Prism[];
  crown: string;
  setback: string;
  /** Short key over (shaft count, crown, prism count, height band) for a diversity gate. */
  silhouette: string;
}

type Crown = "flat" | "chamfer" | "spire" | "antenna" | "frame";

/** Five crowns — the vocabulary the film's own masses already use. */
const CROWNS: Crown[] = ["flat", "chamfer", "spire", "antenna", "frame"];

/** The lattice the colouring falls back to for a block outside the traced plan. */
const CELL = 26;

/** mulberry32 — the same generator class `massing.ts` uses, seeded per building. */
const rng = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const seedFor = (index: number, block: { x: number; z: number; h: number }) =>
  (Math.imul(index + 1, 2654435761) ^
    Math.imul(Math.round(block.x * 8), 40503) ^
    Math.imul(Math.round(block.z * 8), 12289) ^
    Math.imul(Math.round(block.h * 16), 7919)) >>>
  0;

/** Do two plates come within `margin` of each other, each in its own yaw? */
const touches = (
  a: { x: number; z: number; w: number; d: number; ry: number },
  b: { x: number; z: number; w: number; d: number; ry: number },
  margin: number
) => {
  const axes = [a.ry, a.ry + Math.PI / 2, b.ry, b.ry + Math.PI / 2];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const ang of axes) {
    const ux = Math.cos(ang);
    const uz = -Math.sin(ang);
    const ra = (a.w / 2) * Math.abs(ux * Math.cos(a.ry) - uz * Math.sin(a.ry)) +
      (a.d / 2) * Math.abs(ux * Math.sin(a.ry) + uz * Math.cos(a.ry));
    const rb = (b.w / 2) * Math.abs(ux * Math.cos(b.ry) - uz * Math.sin(b.ry)) +
      (b.d / 2) * Math.abs(ux * Math.sin(b.ry) + uz * Math.cos(b.ry));
    if (Math.abs(dx * ux + dz * uz) > ra + rb + margin) return false;
  }
  return true;
};

let CROWN_OF: Map<string, Crown> | null = null;

const positionKey = (x: number, z: number) => `${Math.round(x * 4)}:${Math.round(z * 4)}`;

/** The lattice every repaint starts from: five colours, balanced by construction. */
const latticeColour = (x: number, z: number) => {
  const ix = Math.floor(x / CELL);
  const iz = Math.floor(z / CELL);
  return (((ix * 3 + iz * 2) % 5) + 5) % 5;
};

/**
 * A crown for every block in the plan, from one colouring of the real adjacency
 * graph: two plates that touch, or come within four units (a kerb) of each
 * other, count as neighbours. Four units is as far as five crowns can be made
 * to reach on a plan this dense — at six units the same graph needs six colours,
 * measured, so a five-colour guarantee over a wider gap cannot exist and the
 * living variety is carried by the setback, the prism count and the height.
 *
 * A lattice colour alone leaves neighbours in the same band sharing a crown, so
 * the lattice is only the balanced starting point. The colouring is then
 * repaired by min-conflicts with a short tabu list — move a clashing block to
 * the least-crowded colour that clashes least, and never undo that move for a
 * few steps — which lands on a proper 5-colouring within a couple of hundred
 * moves and keeps the five classes within a few blocks of each other. Both the
 * seed and the iteration cap are fixed, so the map is identical every run.
 */
const crownMap = (): Map<string, Crown> => {
  if (CROWN_OF) return CROWN_OF;
  const list = planBlocks();
  const adj: number[][] = list.map(() => []);
  // Bucket by a grid a little wider than the widest plate, so only plates that
  // can actually reach each other are tested.
  const buckets = new Map<string, number[]>();
  list.forEach((b, i) => {
    const k = `${Math.round(b.x / 48)}:${Math.round(b.z / 48)}`;
    const run = buckets.get(k);
    if (run) run.push(i);
    else buckets.set(k, [i]);
  });
  for (let i = 0; i < list.length; i += 1) {
    const cx = Math.round(list[i].x / 48);
    const cz = Math.round(list[i].z / 48);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (const j of buckets.get(`${cx + dx}:${cz + dz}`) ?? []) {
          if (j > i && touches(list[i], list[j], 4)) {
            adj[i].push(j);
            adj[j].push(i);
          }
        }
      }
    }
  }
  const colour = list.map((b) => latticeColour(b.x, b.z));
  const next = rng(7919);
  const clashes = (v: number) => adj[v].reduce((n, w) => n + (colour[w] === colour[v] ? 1 : 0), 0);
  const clashList = () => list.map((_, v) => v).filter((v) => clashes(v) > 0);
  const taboo = new Map<string, number>();
  for (let step = 0; step < 4000; step += 1) {
    const bad = clashList();
    if (!bad.length) break;
    const sizes = [0, 0, 0, 0, 0];
    for (const c of colour) sizes[c] += 1;
    const v = bad[Math.floor(next() * bad.length)];
    let best = colour[v];
    let bestClash = Infinity;
    let bestSize = Infinity;
    for (let c = 0; c < CROWNS.length; c += 1) {
      if (c === colour[v] || (taboo.get(`${v}:${c}`) ?? -1) > step) continue;
      const clash = adj[v].reduce((n, w) => n + (colour[w] === c ? 1 : 0), 0);
      if (clash < bestClash || (clash === bestClash && sizes[c] < bestSize)) {
        best = c;
        bestClash = clash;
        bestSize = sizes[c];
      }
    }
    taboo.set(`${v}:${colour[v]}`, step + 7);
    colour[v] = best;
  }
  CROWN_OF = new Map(list.map((b, i) => [positionKey(b.x, b.z), CROWNS[colour[i]]]));
  return CROWN_OF;
};

/** The crown a block carries: its colour, or the lattice for a block off-plan. */
const crownFor = (x: number, z: number): Crown =>
  crownMap().get(positionKey(x, z)) ?? CROWNS[latticeColour(x, z)];

let HEIGHT_Q: Map<string, number> | null = null;

/**
 * Where in the ±18 % band each block's height sits.
 *
 * Left to one random draw per building, four blocks on the same plate land
 * inside 5 % of each other often enough to read as one building. So plates that
 * repeat (area ±2 %, aspect ±5 %) take evenly spaced places across the band,
 * dealt in design-height order: any two of them end up at least 36 %/n apart,
 * which for the tightest class in the plan is still four times the tolerance
 * that defines "the same building". Same range, same determinism, no clumping.
 * A block off the traced plan keeps its own draw.
 */
const heightQuantile = (): Map<string, number> => {
  if (HEIGHT_Q) return HEIGHT_Q;
  const list = planBlocks();
  const area = (b: { w: number; d: number }) => b.w * b.d;
  const aspect = (b: { w: number; d: number }) => Math.max(b.w, b.d) / Math.min(b.w, b.d);
  const order = list.map((_, i) => i).sort((i, j) => area(list[i]) - area(list[j]) || i - j);
  const near = (a: (typeof list)[number], b: (typeof list)[number]) =>
    Math.abs(area(a) - area(b)) / Math.max(area(a), area(b)) <= 0.02 &&
    Math.abs(aspect(a) - aspect(b)) / Math.max(aspect(a), aspect(b)) <= 0.05;
  const runs: number[][] = [];
  for (const i of order) {
    const run = runs[runs.length - 1];
    if (run && near(list[run[0]], list[i])) run.push(i);
    else runs.push([i]);
  }
  HEIGHT_Q = new Map<string, number>();
  for (const run of runs) {
    run.sort((a, b) => list[a].h - list[b].h || a - b);
    run.forEach((v, k) => HEIGHT_Q!.set(positionKey(list[v].x, list[v].z), (k + 0.5) / run.length));
  }
  return HEIGHT_Q;
};

/** How tall the crown is, as a share of the form's height. */
const CROWN_H: Record<Crown, [number, number]> = {
  flat: [0.02, 0.035],
  chamfer: [0.07, 0.11],
  spire: [0.16, 0.24],
  antenna: [0.12, 0.2],
  frame: [0.08, 0.14]
};

const mix = (r: () => number, a: number, b: number) => a + r() * (b - a);

/**
 * The crown prisms, standing on the tallest shaft's top plate. The grammar is the
 * film's own: nothing is floated above the roof, an open frame has no roof
 * between its posts, and the tallest crown prism closes exactly on the form's
 * height.
 */
const crownPrisms = (
  crown: Crown,
  deck: Prism,
  y0: number,
  h: number,
  ry: number,
  r: () => number
): Prism[] => {
  const out: Prism[] = [];
  const add = (px: number, pz: number, pw: number, pd: number, py: number, ph: number) =>
    out.push({ x: px, z: pz, w: pw, d: pd, ry, y0: py, h: Math.max(0.05, ph) });
  const cs = Math.cos(ry);
  const sn = Math.sin(ry);

  switch (crown) {
    case "flat": {
      // a plant deck: one shallow block, the roof furniture the still reads as
      // a rectangle of plant on a flat top
      const s = mix(r, 0.1, 0.2);
      add(deck.x, deck.z, deck.w * (1 - s), deck.d * (1 - s), y0, h);
      break;
    }
    case "chamfer": {
      // two plates, each set in and stacked: at plan scale the step is the chamfer
      const s1 = mix(r, 0.1, 0.16);
      const s2 = mix(r, 0.08, 0.14);
      const w1 = deck.w * (1 - s1);
      const d1 = deck.d * (1 - s1);
      add(deck.x, deck.z, w1, d1, y0, h * 0.55);
      add(deck.x, deck.z, w1 * (1 - s2), d1 * (1 - s2), y0 + h * 0.55, h * 0.45);
      break;
    }
    case "spire": {
      // one slender prism from the deck: the mass narrows to a point
      const s = mix(r, 0.58, 0.7);
      add(deck.x, deck.z, Math.max(3, deck.w * (1 - s)), Math.max(3, deck.d * (1 - s)), y0, h);
      break;
    }
    case "antenna": {
      // a cluster of thin masts on the deck, one running to the full height
      const n = 3 + (r() < 0.45 ? 1 : 0);
      const post = Math.min(deck.w, deck.d) * mix(r, 0.1, 0.16);
      const ring = Math.min(deck.w, deck.d) * 0.22;
      for (let i = 0; i < n; i += 1) {
        const ang = (i / n) * Math.PI * 2 + r() * 0.5;
        const lx = Math.cos(ang) * ring * (0.6 + r() * 0.5);
        const lz = Math.sin(ang) * ring * (0.6 + r() * 0.5);
        add(deck.x + lx * cs + lz * sn, deck.z - lx * sn + lz * cs, post, post, y0, i === 0 ? h : h * mix(r, 0.5, 0.85));
      }
      break;
    }
    case "frame": {
      // four corner posts and nothing between them: the sky shows through
      const post = Math.min(deck.w, deck.d) * mix(r, 0.1, 0.16);
      const inset = post / 2 + Math.min(deck.w, deck.d) * 0.04;
      const hx = Math.max(0, deck.w / 2 - inset);
      const hz = Math.max(0, deck.d / 2 - inset);
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1]
      ]) {
        add(deck.x + dx * hx * cs + dz * hz * sn, deck.z - dx * hx * sn + dz * hz * cs, post, post, y0, h);
      }
      break;
    }
  }
  return out;
};

/**
 * One building's vertical form from its index and the plan's block.
 *
 * The grammar: a podium over the whole lot, then one to three shafts, each with
 * its own height, its own small setback and its own place on the plate. The
 * tallest shaft ends where the crown begins, so the form closes exactly on the
 * block's own height and the skyline `plan.ts` authored survives compounding.
 */

/**
 * The corporate language, applied to a tower once it is tall enough to be one.
 *
 * A Night City corporate tower is not a prism with window cells painted on it: it
 * steps in as it rises (two to four setbacks, each a visible horizontal band), it
 * carries a mast and a lit rim at the top, its podium reads as a separate, wider
 * base, and it very often wears an armature — a slab cantilevered off the façade
 * at three-quarters height, where a skybridge would land.
 *
 * Carter, reading our frame: "the buildings esp the corpo center big ones are just
 * completely wrong." He was reading prisms. This is the fix applied where he is
 * looking: the ring towers around the node and the landmark, by height, since in
 * this district height is what puts a building at the corporate shoulder.
 */
function corporate(prisms: Prism[], deck: Prism, block: { ry: number }, r: () => number): void {
  const top = deck.y0 + deck.h;
  if (deck.h < 18) return;
  const i = prisms.indexOf(deck);
  if (i < 0) return;
  prisms.splice(i, 1);
  const cs = Math.cos(block.ry);
  const sn = Math.sin(block.ry);
  // Three setbacks: each step rises and pulls in, so the silhouette is a stack of
  // shoulders rather than one edge from street to roof.
  const steps = 3;
  let y = deck.y0;
  let w = deck.w;
  let d = deck.d;
  for (let k = 0; k < steps; k += 1) {
    const h = (deck.h / steps) * (0.85 + r() * 0.3);
    const reach = Math.min(h, top - y);
    if (reach < 1.2) break;
    const pull = 0.86 - k * 0.06;
    const ox = (r() - 0.5) * (deck.w - w) * 0.5;
    const oz = (r() - 0.5) * (deck.d - d) * 0.5;
    prisms.push({ x: deck.x + ox * cs - oz * sn, z: deck.z + ox * sn + oz * cs, w, d, ry: block.ry, y0: y, h: reach });
    y += reach;
    w *= pull;
    d *= pull;
  }
  // The mast: a thin prism on the roof, the thing that makes a corporate tower
  // recognisable from directly above.
  const mastH = 12 + r() * 16;
  prisms.push({ x: deck.x, z: deck.z, w: Math.max(1.6, deck.w * 0.09), d: Math.max(1.6, deck.d * 0.09), ry: block.ry, y0: Math.min(top, y), h: mastH });
  // The armature: a slab off one face at three-quarters height.
  if (r() < 0.7) {
    const len = deck.w * (0.5 + r() * 0.3);
    const side = r() < 0.5 ? -1 : 1;
    const off = (deck.d / 2 + 1.6) * side;
    prisms.push({
      x: deck.x - off * sn,
      z: deck.z + off * cs,
      w: len,
      d: 2.4,
      ry: block.ry,
      y0: deck.y0 + deck.h * 0.62,
      h: 2.2
    });
  }
}

export function form(
  index: number,
  block: { x: number; z: number; w: number; d: number; h: number; ry: number; ring: number }
): Form {
  const r = rng(seedFor(index, block));

  // Height: the block's design height varied ±18 %, which leaves plan.ts's
  // falloff out from the core intact in every band's median — the core stays
  // the tall place because this file only ever jitters around the traced h.
  const draw = r();
  const place = heightQuantile().get(positionKey(block.x, block.z)) ?? draw;
  const height = Math.max(4, block.h * (1 + 0.18 * (2 * place - 1)));

  const crown = crownFor(block.x, block.z);
  const crownH = height * mix(r, CROWN_H[crown][0], CROWN_H[crown][1]);
  const shaftTop = height - crownH;

  // The podium: the whole lot at street level, low, so the ground the block was
  // given is covered by the block. This is the number that stops a compound
  // reading as separated shafts with a black lot under them.
  const podiumH = Math.max(2.6, shaftTop * mix(r, 0.1, 0.22));
  const prisms: Prism[] = [{ x: block.x, z: block.z, w: block.w, d: block.d, ry: block.ry, y0: 0, h: podiumH }];

  // One to three shafts. One shaft per plate is what made a field of slabs; the
  // reference's compounds are a podium with a shaft beside it, and often a third
  // in front at its own height.
  const u = r();
  const n = u < 0.32 ? 1 : u < 0.76 ? 2 : 3;

  // Lanes: the plate is cut along its longer axis, one lane per shaft with a kerb
  // between them, so two shafts never read as one wide one.
  const alongX = block.w >= block.d;
  const long = alongX ? block.w : block.d;
  const short = alongX ? block.d : block.w;
  const kerb = n > 1 ? 1.6 + r() * 2.4 : 0;
  const span = long - kerb * (n - 1);
  const shares: number[] = [];
  for (let i = 0; i < n; i += 1) shares.push(0.7 + r() * 0.6);
  const total = shares.reduce((a, b) => a + b, 0);
  const tall = Math.min(n - 1, Math.floor(r() * n));
  const cs = Math.cos(block.ry);
  const sn = Math.sin(block.ry);

  let cursor = -long / 2;
  let deck: Prism | null = null;
  for (let i = 0; i < n; i += 1) {
    const lane = (shares[i] / total) * span;
    const centre = cursor + lane / 2;
    cursor += lane + kerb;

    // Across the plate the shaft takes most of the depth and drifts inside the
    // slack it leaves, so no two plates line up flush.
    const cross = short * mix(r, 0.56, 0.92);
    const drift = (r() - 0.5) * Math.max(0, short - cross) * 0.6;
    const ox = alongX ? centre : drift;
    const oz = alongX ? drift : centre;
    const x = block.x + ox * cs - oz * sn;
    const z = block.z + ox * sn + oz * cs;
    const w = alongX ? lane : cross;
    const d = alongX ? cross : lane;

    // Its own height, and its own small setback: a shaft is a lower plate and an
    // upper one set back inside it. The tallest shaft ends where the crown does.
    const top = i === tall ? shaftTop : podiumH + (shaftTop - podiumH) * mix(r, 0.38, 0.86);
    const mid = podiumH + (top - podiumH) * mix(r, 0.56, 0.78);
    prisms.push({ x, z, w, d, ry: block.ry, y0: podiumH, h: mid - podiumH });

    const inset = mix(r, 0.05, 0.13);
    const slackX = (w * inset) / 2;
    const slackZ = (d * inset) / 2;
    const lx = (r() * 2 - 1) * slackX * 0.6;
    const lz = (r() * 2 - 1) * slackZ * 0.6;
    const upper: Prism = {
      x: x + lx * cs + lz * sn,
      z: z - lx * sn + lz * cs,
      w: w * (1 - inset),
      d: d * (1 - inset),
      ry: block.ry,
      y0: mid,
      h: Math.max(0.6, top - mid)
    };
    prisms.push(upper);
    if (i === tall) deck = upper;
  }

  if (deck && height >= 96) corporate(prisms, deck, block, r);

  const standing = deck ?? prisms[prisms.length - 1];
  const deckTop = standing.y0 + standing.h;
  prisms.push(...crownPrisms(crown, standing, deckTop, Math.max(0.3, height - deckTop), block.ry, r));

  // The band the silhouette gate reads: a rounded height, so two blocks of the
  // same grammar at nearly the same height count as one silhouette. The step is
  // proportional — 5 %, the same tolerance the plan is judged by when two
  // buildings are called one building — so a 12-unit block and a 130-unit one
  // are both banded at the scale they are read at.
  const band = Math.round(Math.log(height) / Math.log(1.05));
  return {
    prisms,
    crown,
    setback: `n${n}`,
    silhouette: `n${n}-${crown}-${prisms.length}-${band}`
  };
}
