/**
 * The wall: the plan view's one screen, and the words on it.
 *
 * The reference still holds one long billboard on the left of the frame - the only
 * surface in the district that is a screen rather than a mass - and it is what
 * gives the frame a subject. This builds it as two things that share one set of
 * numbers: a leaning slab of emissive geometry standing in the left of the
 * approach, and a DOM layer pinned to its face by the same four corners, so the
 * copy is real HTML that foreshortens exactly as the panel does.
 *
 * **The slab.** A billboard standing straight up is invisible from the plan pose: a
 * vertical face seen from 400 units above is two pixels of edge. So the panel leans
 * back by `LEAN` degrees, its face turning up at the sky, and it reads from
 * directly above as a bright parallelogram with its own frame's depth - which is
 * what a billboard is in an aerial frame. Its site is fitted, not eyeballed: 116 x
 * 21 units of footprint in a street the plan's blocks leave clear, 250 px of screen
 * at the plan pose and 400 at the near one, with no mass standing in front of the
 * face at any of the three settled poses.
 *
 * **The copy.** The frame's own ink is the panel's border: a dark rail, a cyan
 * hairline along its top edge and magenta along its bottom - the chroma split the
 * site's display type carries, drawn as a line in the world instead of a shadow on
 * a glyph. Inside it the face is paper and the type is ink: the one place in this
 * picture where a bright surface is a page.
 *
 * **The pin.** Four corners, projected every frame, become the homography that maps
 * the panel's design rectangle onto the picture; the DOM node carries it as a
 * `matrix3d`, so the text is warped by the same perspective as the wall and a
 * selection lands on the words. Under `NARROW` a panel this size holds a word and
 * not a sentence, and the same markup is laid out as a corner card instead - not a
 * second copy of the text, a second layout of it.
 */

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Vector3 } from "three";
import { NEON, RAMP, mixHex } from "../world/manifest";
import { blocks, type Block } from "./plan";

/** The wall's own numbers, in site units (1 unit = 1.18 m, measured), and degrees. */
const WALL = {
  x: -58,
  z: -908,
  /** The long axis, off the frame's axes so it never runs parallel to an edge. */
  yaw: 30,
  /** Length, height, and how far the panel leans back from vertical. */
  L: 140,
  H: 46,
  lean: 32,
  /** The slab's thickness behind the face, its border, and its hairlines. */
  depth: 6,
  border: 3.2,
  edge: 0.85,
  /**
   * The face's bottom edge: 45 units up, on two masts, because a screen at street
   * level in this district is a screen behind a tower.
   */
  y0: 45,
  /** The masts' thickness, and how far in from each end they stand. */
  mast: 1.6,
  inset: 8
} as const;

/**
 * The panel's design rectangle, in CSS px: the inner face's own proportions, so a
 * type size here is a fraction of the billboard and not of the viewport. Every
 * glyph is measured against this box and then warped with it.
 */
const DESIGN = { w: 1204, h: 356 } as const;

/** Below this a billboard holds a word and not a sentence: the card takes over. */
const NARROW = 700;

/** The mesh's colours, all off the ladder the rig sets for a mass face. */
const FRAME = RAMP.L3.base;
const FRAME_LIT = mixHex(RAMP.L3.light, NEON.cyan, 0.3);
const SLAB = RAMP.L3.shade;
const FACE = NEON.paper;
const INK = "#05060f";

const RAD = Math.PI / 180;

/** The wall's basis in world space: the one thing the geometry and the pin share. */
const basis = (() => {
  const yaw = WALL.yaw * RAD;
  const lean = WALL.lean * RAD;
  return {
    /** Along the wall, +u toward its right end. */
    ux: Math.cos(yaw),
    uz: -Math.sin(yaw),
    /** Out of the face, toward the camera's side of the district. */
    nx: Math.sin(yaw),
    nz: Math.cos(yaw),
    up: Math.cos(lean),
    lean: Math.sin(lean)
  };
})();

/**
 * Where the wall actually stands.
 *
 * The district is rebuilt from `plan.ts` and its blocks move, so a site picked by
 * hand is a site that stands in a tower the next time the plan is retuned. The
 * anchor above is nominal: the wall steps off it along its own length and its own
 * normal by the shortest distance that finds a street the blocks leave free, and
 * because the lattice is walked in a fixed order the same plan always puts the
 * billboard in the same street.
 */
const SITE = (() => {
  const { ux, uz, nx, nz } = basis;
  const slab = WALL.H * basis.lean + WALL.depth * basis.up;
  const list: Block[] = blocks();

  /**
   * True when no mass tall enough to reach the panel stands under it. The slab is
   * up on its masts, so a roof below its foot is a neighbour and not a collision.
   */
  const clear = (x: number, z: number): boolean => {
    for (const b of list) {
      const dx = b.x - x;
      const dz = b.z - z;
      const along = dx * ux + dz * uz;
      const out = dx * nx + dz * nz;
      if (Math.abs(along) > WALL.L / 2 + b.w * 0.35 + 3) continue;
      if (Math.abs(out) > slab / 2 + b.d * 0.35 + 3) continue;
      if (b.h > WALL.y0 - 3) return false;
    }
    return true;
  };

  const step = 4;
  for (let ring = 0; ring <= 10; ring += 1) {
    for (let a = -ring; a <= ring; a += 1) {
      if (Math.max(Math.abs(a), ring) !== ring) continue;
      for (const outward of ring === 0 ? [0] : [ring, -ring]) {
        const x = WALL.x + a * step * ux + outward * step * nx;
        const z = WALL.z + a * step * uz + outward * step * nz;
        if (clear(x, z)) return { x, z };
      }
    }
  }
  return { x: WALL.x, z: WALL.z };
})();

/**
 * A point on the wall: `u` along it from its centre, `h` up from its foot, `o` out
 * of the face. The three numbers are the only way anything here is placed.
 */
const at = (u: number, h: number, o = 0): Vector3 => {
  const push = h * basis.lean + o * basis.up;
  return new Vector3(
    SITE.x + basis.ux * u + basis.nx * push,
    WALL.y0 + h * basis.up - o * basis.lean,
    SITE.z + basis.uz * u + basis.nz * push
  );
};

/** The face's inner corners, in the order the pin walks them. */
const faceCorners = () => {
  const u = WALL.L / 2 - WALL.border;
  const h0 = WALL.border;
  const h1 = WALL.H - WALL.border;
  return [at(-u, h0), at(u, h0), at(u, h1), at(-u, h1)];
};

interface Part {
  quad: Vector3[];
  color: string;
  /** A light: drawn through the haze rather than dissolved in it. */
  lit: boolean;
}

/** The slab and everything on its face, as two world-space meshes. */
function build(): { lit: BufferGeometry; mass: BufferGeometry } {
  const { L, H, border: B, edge: E, depth: D } = WALL;
  const u0 = -L / 2;
  const u1 = L / 2;
  const parts: Part[] = [];
  const add = (a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: string, lit = false) =>
    parts.push({ quad: [a, b, c, d], color, lit });

  // The rails. Dark, with the top one taking the city's glow, because a face that
  // turns up at the sky is the one the district's own light lands on.
  add(at(u0, 0), at(u0, H), at(u0 + B, H), at(u0 + B, 0), FRAME);
  add(at(u1 - B, 0), at(u1 - B, H), at(u1, H), at(u1, 0), FRAME);
  add(at(u0 + B, H - E), at(u0 + B, H), at(u1 - B, H), at(u1 - B, H - E), NEON.cyan, true);
  add(at(u0 + B, H - B), at(u0 + B, H - E), at(u1 - B, H - E), at(u1 - B, H - B), FRAME_LIT);
  add(at(u0 + B, 0), at(u0 + B, E), at(u1 - B, E), at(u1 - B, 0), NEON.magenta, true);
  add(at(u0 + B, E), at(u0 + B, B), at(u1 - B, B), at(u1 - B, E), FRAME);

  // The face. One flat value: a screen may be the bright thing, and a gradient on a
  // single face is the defect that turns a screen into a poster.
  add(at(u0 + B, B), at(u0 + B, H - B), at(u1 - B, H - B), at(u1 - B, B), FACE, true);

  // The masts. A screen this high has to stand on something, and two legs are the
  // whole of the structure: the panel's own frame is the deck.
  for (const side of [-1, 1]) {
    const u = side * (WALL.L / 2 - WALL.inset);
    const m = WALL.mast / 2;
    add(at(u - m, 0), at(u - m, WALL.y0), at(u + m, WALL.y0), at(u + m, 0), SLAB);
    const back = (uu: number, h: number) => at(uu, h, -WALL.mast);
    add(back(u + m, 0), back(u + m, WALL.y0), back(u - m, WALL.y0), back(u - m, 0), SLAB);
  }

  // The slab's back and flanks, so the billboard is a body with an edge of its own
  // against the roofs behind it at the plan pose.
  const back = (u: number, h: number) => at(u, h, -D);
  add(back(u0, 0), back(u0, H), back(u1, H), back(u1, 0), SLAB);
  add(at(u0, 0), at(u0, H), back(u0, H), back(u0, 0), SLAB);
  add(back(u1, 0), back(u1, H), at(u1, H), at(u1, 0), SLAB);
  add(at(u0, H), at(u1, H), back(u1, H), back(u0, H), FRAME_LIT);

  const bake = (keep: (p: Part) => boolean) => {
    const pos: number[] = [];
    const col: number[] = [];
    const c = new Color();
    for (const p of parts) {
      if (!keep(p)) continue;
      c.set(p.color);
      const [a, b, q, d] = p.quad;
      for (const v of [a, b, q, a, q, d]) {
        pos.push(v.x, v.y, v.z);
        col.push(c.r, c.g, c.b);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
    g.computeBoundingSphere();
    return g;
  };

  return { lit: bake((p) => p.lit), mass: bake((p) => !p.lit) };
}

/**
 * The homography taking the design rectangle onto a projected quad.
 *
 * Heckbert's closed form for the unit square, with the design box's own size folded
 * in so the matrix can go straight to CSS: element px in, picture px out. `matrix3d`
 * is column-major, so the projective row lands in slots four, eight and twelve.
 */
function quadMatrix(q: Array<[number, number]>): string {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1[0] - p2[0];
  const dx2 = p3[0] - p2[0];
  const dx3 = p0[0] - p1[0] + p2[0] - p3[0];
  const dy1 = p1[1] - p2[1];
  const dy2 = p3[1] - p2[1];
  const dy3 = p0[1] - p1[1] + p2[1] - p3[1];
  let a = 0;
  let b = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) > 1e-9) {
      a = (dx3 * dy2 - dx2 * dy3) / det;
      b = (dx1 * dy3 - dx3 * dy1) / det;
    }
  }
  const m11 = (p1[0] - p0[0] + a * p1[0]) / DESIGN.w;
  const m12 = (p3[0] - p0[0] + b * p3[0]) / DESIGN.h;
  const m21 = (p1[1] - p0[1] + a * p1[1]) / DESIGN.w;
  const m22 = (p3[1] - p0[1] + b * p3[1]) / DESIGN.h;
  const m31 = a / DESIGN.w;
  const m32 = b / DESIGN.h;
  const f = (n: number) => (Math.abs(n) < 1e-7 ? 0 : Number(n.toFixed(6)));
  return `matrix3d(${f(m11)}, ${f(m21)}, 0, ${f(m31)}, ${f(m12)}, ${f(m22)}, 0, ${f(m32)}, 0, 0, 1, 0, ${f(
    p0[0]
  )}, ${f(p0[1])}, 0, 1)`;
}

export interface PlanWallProps {
  /** His name, as the site's display type sets it. */
  name: string;
  /** One line, and it is the line his page already carries. */
  line: string;
  /** The things he built: a sign in this world names a real project. */
  items?: readonly string[];
  /** -1 for none; the item the panel's own rail marks. */
  litIndex?: number;
}

const NAMES = ["MEMS", "VORA", "VOCAVIEW", "OFFMENU", "CAMPUSCOMPASS"] as const;

const style = (el: HTMLElement, props: Partial<CSSStyleDeclaration>) => Object.assign(el.style, props);

/**
 * The overlay's markup. React's own portal would be adopted by the canvas's
 * reconciler and rendered as three objects, so the layer is built with the DOM
 * directly: it is static text, it has to be real selectable DOM anyway, and this
 * way the node that carries the matrix is created once and never re-rendered.
 */
function paint(
  root: HTMLElement,
  props: { name: string; line: string; items: readonly string[]; litIndex: number }
) {
  root.textContent = "";
  const name = document.createElement("h2");
  name.id = "plan-wall-name";
  name.textContent = props.name;
  style(name, {
    margin: "0",
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: "-0.012em",
    lineHeight: "0.86",
    textShadow: `2px 0 0 ${NEON.magenta}, -2px 0 0 ${NEON.cyan}`
  });

  const line = document.createElement("p");
  line.textContent = props.line;
  style(line, { margin: "0", maxWidth: "46ch", fontWeight: "500", letterSpacing: "0.005em" });

  const list = document.createElement("ul");
  style(list, { listStyle: "none", margin: "0", padding: "0" });
  for (const [i, item] of props.items.entries()) {
    const li = document.createElement("li");
    li.textContent = item;
    style(li, {
      textTransform: "uppercase",
      letterSpacing: "0.16em",
      fontWeight: "600",
      color: i === props.litIndex ? NEON.magenta : INK
    });
    // The lit project is the panel's own answer, so a gate can read which one the
    // medallion picked without having to sample a pixel of type.
    if (i === props.litIndex) li.dataset.lit = "1";
    list.appendChild(li);
  }

  // What the panel says, as data: which project the medallion has picked (or
  // hovered) and whether the wall is carrying one at all.
  root.setAttribute("data-panel", "");
  root.dataset.name = props.litIndex >= 0 ? props.items[props.litIndex] ?? "" : "";
  root.dataset.open = props.litIndex >= 0 ? "1" : "0";
  root.append(name, line, list);
  root.style.setProperty("--wall-name", "");
  return { name, line, list };
}

export function PlanWall({ name, line, items = NAMES, litIndex = -1 }: PlanWallProps) {
  const { lit, mass } = useMemo(() => build(), []);
  const corners = useMemo(() => faceCorners(), []);
  const node = useRef<HTMLDivElement | null>(null);
  const size = useThree((s) => s.size);
  const narrow = useRef(false);

  useEffect(() => {
    const host = document.createElement("div");
    host.setAttribute("data-plan-wall-host", "");
    document.body.appendChild(host);

    const root = document.createElement("div");
    root.dataset.mode = "screen";
    style(root, {
      position: "fixed",
      left: "0",
      top: "0",
      width: `${DESIGN.w}px`,
      height: `${DESIGN.h}px`,
      transformOrigin: "0 0",
      pointerEvents: "none",
      zIndex: "2",
      fontFamily: "var(--font)",
      color: INK,
      visibility: "hidden",
      willChange: "transform"
    });
    host.appendChild(root);
    node.current = root;

    const { name: h, line: p, list } = paint(root, { name, line, items, litIndex });

    const media = window.matchMedia(`(max-width: ${NARROW - 1}px)`);

    /** The panel's own layout, in design px: a billboard, three sizes, one column. */
    const screen = () => {
      root.dataset.mode = "screen";
      root.setAttribute("aria-label", `${name} — projects`);
      style(root, {
        position: "fixed",
        left: "0",
        top: "0",
        right: "auto",
        bottom: "auto",
        width: `${DESIGN.w}px`,
        height: `${DESIGN.h}px`,
        padding: "0",
        background: "transparent",
        border: "0",
        clipPath: "none",
        pointerEvents: "none",
        color: INK,
        visibility: "hidden"
      });
      for (const el of [h, p, list]) style(el, { position: "absolute", pointerEvents: "auto", userSelect: "text" });
      for (const li of Array.from(list.children) as HTMLElement[])
        style(li, { fontSize: "28px", lineHeight: "1" });
      style(list, {
        left: "42px",
        bottom: "32px",
        display: "flex",
        flexWrap: "nowrap",
        gap: "30px",
        pointerEvents: "auto",
        userSelect: "text"
      });
      style(h, { left: "42px", top: "30px", fontSize: "108px" });
      style(p, { left: "42px", top: "162px", fontSize: "44px", lineHeight: "1.08", opacity: "0.82" });
    };

    /** The corner card, under `NARROW`: the same words, at reading size. */
    const card = () => {
      root.dataset.mode = "card";
      root.setAttribute("aria-label", `${name} — projects`);
      style(root, {
        position: "fixed",
        left: "12px",
        right: "12px",
        bottom: "12px",
        top: "auto",
        width: "auto",
        height: "auto",
        padding: "14px 16px 12px",
        transform: "none",
        background: "rgba(5, 2, 10, 0.86)",
        border: "1px solid rgba(239, 235, 228, 0.24)",
        clipPath: "var(--cut-clip)",
        pointerEvents: "auto",
        color: "var(--paper)",
        visibility: "visible"
      });
      for (const el of [h, p, list]) style(el, { position: "static", userSelect: "text" });
      style(h, { fontSize: "26px", color: "var(--paper)", textShadow: `1.5px 0 0 ${NEON.magenta}, -1.5px 0 0 ${NEON.cyan}` });
      style(p, {
        marginTop: "6px",
        fontSize: "14.5px",
        lineHeight: "1.35",
        color: "rgba(239, 235, 228, 0.7)",
        opacity: "1"
      });
      style(list, {
        display: "flex",
        flexWrap: "wrap",
        gap: "2px 14px",
        marginTop: "10px",
        pointerEvents: "auto"
      });
      for (const li of Array.from(list.children) as HTMLElement[]) {
        style(li, { fontSize: "12.5px", lineHeight: "1.4", color: "rgba(239, 235, 228, 0.72)" });
      }
    };

    const apply = () => {
      narrow.current = media.matches;
      if (media.matches) {
        card();
      } else {
        screen();
        root.style.transform = "";
      }
    };
    apply();
    media.addEventListener("change", apply);

    return () => {
      media.removeEventListener("change", apply);
      node.current = null;
      host.remove();
    };
  }, [name, line, items, litIndex]);

  const projected = useMemo(() => [new Vector3(), new Vector3(), new Vector3(), new Vector3()], []);

  useFrame(({ camera }) => {
    const el = node.current;
    if (!el || narrow.current) return;
    // The lens is placed by `Eye` in this same pass; without this the pin trails the
    // frame by one rendering, which reads as the copy sliding across its own face.
    camera.updateMatrixWorld();
    const points: Array<[number, number]> = [];
    let behind = false;
    for (let i = 0; i < 4; i += 1) {
      const v = projected[i].copy(corners[i]).project(camera);
      if (v.z > 1) behind = true;
      points.push([(v.x * 0.5 + 0.5) * size.width, (-v.y * 0.5 + 0.5) * size.height]);
    }
    const wide = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
    const tall = Math.hypot(points[3][0] - points[0][0], points[3][1] - points[0][1]);
    if (behind || wide < 140 || tall < 28) {
      el.style.visibility = "hidden";
      return;
    }
    el.style.visibility = "visible";
    const next = quadMatrix(points);
    if (next !== el.style.transform) el.style.transform = next;
  });

  return (
    <>
      <mesh geometry={mass} frustumCulled={false}>
        <meshBasicMaterial vertexColors toneMapped={false} side={DoubleSide} />
      </mesh>
      <mesh geometry={lit} frustumCulled={false}>
        <meshBasicMaterial vertexColors toneMapped={false} fog={false} side={DoubleSide} />
      </mesh>
    </>
  );
}
