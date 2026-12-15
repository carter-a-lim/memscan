/**
 * The painters. Runs in Chrome (see paint-layers.mjs) and writes one plate per
 * layer into public/art/. Every flat here is one of the values from the
 * art-direction spec §1 — including the rule that the three nearest planes
 * share #05020A and are separated by a half-step (#0B0714) and by rim, never by
 * a lighter fill.
 *
 * Contract with the runtime (src/islands/world/manifest.ts): a plate is a card
 * measured in screen heights. 1536 x 960 is one screen height at a 1.6 aspect
 * frame.
 *
 * Geometry every plate agrees on, so the handovers ghost nothing:
 *   horizon   y = 0.62 H
 *   light     x = 0.72 W, 35 deg above the horizon (the top edge of frame)
 *   sky bands 0.44 H / 0.53 H
 */

const V = {
  /** Silhouette: poles, cable, near struts, and every near mass. */
  K0: "#05020A",
  /** The half-step a near mass sits on so the black has somewhere to sit. */
  K1: "#0B0714",
  /** Mid city, 120-600 m. */
  L3: "#8A3A1C",
  /** Far skyline, 600 m+. */
  L4: "#3B3A6E",
  S0: "#2A2470",
  S1: "#C0368A",
  S2: "#F2A23C"
};

const N = {
  cyan: "#35E0E0",
  magenta: "#FF2A5A",
  acid: "#F5E23A",
  sodium: "#FFC24A",
  paper: "#FFF4DC"
};

/** The 2.5D register: ink, print texture, and a ladder that is not synthwave. */
const INK = "#120712";
const REG = {
  skyHigh: "#2A2470",
  skyMid: "#C0368A",
  skyHorizon: "#F2A23C",
  rust: { base: "#8A3A1C", light: "#C25A2E", shade: "#4E1F0E", ao: "#2A1007" },
  violet: { base: "#3B3A6E", light: "#5A58A0", shade: "#22213F", ao: "#131228" },
  sodium: "#FFC24A",
  paper: "#FFF4DC",
  cyan: "#35E0E0",
  red: "#FF2A5A",
  acid: "#F5E23A"
};

/**
 * Ink. Every mass silhouette and every major interior break carries a dark warm
 * line whose weight falls with distance, with a slight break up so it never
 * reads as a mathematical stroke.
 */
function ink(ctx, x, y, w, h, weight = 2) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = weight;
  const wobble = weight > 1.4 ? 1.5 : 0.8;
  ctx.beginPath();
  ctx.moveTo(x + rnd2(), y + rnd2() * 0.2);
  ctx.lineTo(x + w + rnd2() * 0.2, y + rnd2());
  ctx.lineTo(x + w + rnd2() * 0.2, y + h + rnd2() * 0.2);
  ctx.lineTo(x + rnd2(), y + h + rnd2() * 0.2);
  ctx.closePath();
  ctx.stroke();
  void wobble;
}
let __seed = 7;
function rnd2() {
  __seed = (__seed * 16807) % 2147483647;
  return ((__seed / 2147483647) - 0.5) * 1.6;
}

/**
 * Ben-Day screen on a 45 degree lattice, clipped to one face.
 *
 * `tone` is a paper-tone: 0 is solid ink, 1 is bare face. Dot radius follows
 * r = 0.68 * cell * sqrt(1 - tone), with the cell measured at 1440 final px
 * (2.9 px, x1.25 on the nearest masses).
 *
 * The lattice is authored at 2x and bounded by the face's own width and
 * height — never its diagonal — and each face is one path with one fill().
 */
function benDay(ctx, x, y, w, h, tone = 0.76, cellScale = 1) {
  if (w * PX < 8 || h * PX < 8) return;
  const t = Math.max(0, Math.min(1, tone));
  const cell = u(CELL_FINAL * cellScale);
  const r = 0.68 * cell * Math.sqrt(1 - t);
  if (r < u(0.2)) return;
  if (__plateSubpaths >= MAX_SUBPATHS) {
    __plateCapped = true;
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = INK;
  // In the rotated frame a face of w x h projects to |i-j| <= A, |i+j| <= B.
  const A = Math.ceil(((w / 2 + r) * Math.SQRT2) / cell);
  const B = Math.ceil(((h / 2 + r) * Math.SQRT2) / cell);
  const iMax = Math.ceil((A + B) / 2);
  ctx.beginPath();
  let n = 0;
  outer: for (let i = -iMax; i <= iMax; i += 1) {
    const jLo = Math.max(i - A, -i - B);
    const jHi = Math.min(i + A, -i + B);
    for (let j = jLo; j <= jHi; j += 1) {
      if (__plateSubpaths >= MAX_SUBPATHS) {
        __plateCapped = true;
        break outer;
      }
      const cx = i * cell;
      const cy = j * cell;
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      __plateSubpaths += 1;
      n += 1;
    }
  }
  if (n > 0) ctx.fill();
  ctx.restore();
}

const W = 1536;
const H = 960;
const OUT_W = 1440;
const OUT_H = 900;
const AUTHOR_SCALE = 2;
/** Final plate pixels per logical design unit (1440 / 1536). */
const PX = OUT_W / W;
/** Convert a measurement in final 1440 px to logical design units. */
const u = (finalPx) => finalPx / PX;
const CELL_FINAL = 2.9;
const MAX_SUBPATHS = 160000;
let __plateSubpaths = 0;
let __plateCapped = false;
const HORIZON = 0.62 * H;
const LIGHT = { x: 0.72 * W, y: 0.055 * H };

/* ------------------------------------------------------------- utilities */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Lift a value toward white — only for lamp pools and the sky's lit bank. */
function lift(hex, amount) {
  const [r, g, b] = toRgb(hex);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c + (255 - c) * (amount / 100))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function rect(ctx, x, y, w, h, fill) {
  ctx.fillStyle = fill;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function poly(ctx, pts, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
}

function line(ctx, x0, y0, x1, y1, stroke, width = 1) {
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function label(ctx, text, x, y, size, maxWidth) {
  ctx.fillStyle = N.acid;
  ctx.font = `700 ${Math.round(size)}px CP`;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y, maxWidth);
}

/**
 * A rim is a reflection, not an outline: one edge, on the side the light is on,
 * weight falling with distance, hue inherited from what stands next to it.
 */
function rim(ctx, x0, y0, x1, y1, hue, weight) {
  line(ctx, x0, y0, x1, y1, hue, weight);
}

/** Which neon a rim inherits from the thing it is next to, by position. */
function hueAt(x, w) {
  const t = x / w;
  if (t < 0.42) return N.cyan;
  if (t < 0.78) return N.magenta;
  return N.cyan;
}

/** Sky: three hard bands, a cloud strip per band edge, one lit bank. */
function skyBase() {
  // Nothing. The sky is the art kit's plate (public/art/sky.webp: three bands
  // stepping in L* only, vapour, no silhouette) and it is the only sky in the
  // build. Every other plate is transparent where the sky shows through, so no
  // painted gradient, cloud lobe or lit rectangle can double it or sit above
  // the brightest legal band.
}

/** One silhouette from the fixed set. */
function building(ctx, rnd, x, y, w, h, kind, face, side, rimHue, weight) {
  const top = y + h;
  if (kind === "ziggurat") {
    const step = Math.min(w * 0.24, h * 0.18);
    rect(ctx, x, top - h, w, h, face);
    rect(ctx, x + step, top - h - step * 0.6, w - step * 2, step * 0.6, face);
    rect(ctx, x + step * 1.8, top - h - step * 1.2, w - step * 3.6, step * 0.6, face);
  } else if (kind === "gabled") {
    rect(ctx, x, top - h, w, h, face);
    poly(ctx, [[x - 3, top - h], [x + w / 2, top - h - w * 0.3], [x + w + 3, top - h]], face);
  } else if (kind === "capped") {
    rect(ctx, x, top - h, w, h, face);
    rect(ctx, x - 2, top - h - 8, w + 4, 8, face);
    rect(ctx, x + w * 0.32, top - h - 22, w * 0.36, 14, face);
  } else if (kind === "crane") {
    rect(ctx, x, top - h, w, h, face);
    rect(ctx, x + w * 0.66, top - h - h * 0.3, 5, h * 0.3, face);
    line(ctx, x + w * 0.68, top - h - h * 0.18, x + w * 1.12, top - h - h * 0.22, face, 4);
  } else if (kind === "shed") {
    rect(ctx, x, top - h, w, h, face);
    poly(ctx, [[x, top - h], [x + w * 0.5, top - h - h * 0.12], [x + w, top - h]], face);
  } else {
    rect(ctx, x, top - h, w, h, face);
  }
  if (side) rect(ctx, x + w - Math.max(4, w * 0.1), top - h, Math.max(4, w * 0.1), h, side);
  if (rimHue) rim(ctx, x + w - 1, top - h, x + w - 1, top, rimHue, weight ?? 1);
  return { x, y: top - h, w, h };
}

/** Window blocks on a grid: rectangles that share a pitch, never dots. */
function windows(ctx, rnd, x, y, w, h, colW, rowH, fill, litFill, density) {
  // Blocks, not dots. A storey is lit or dark as a whole and carries one colour
  // temperature, so a building reads as floors with offices on and floors with
  // offices off. Picking per window is what turns a facade into an LED matrix,
  // and a lattice of single dots is the one thing that says "generated".
  const cols = Math.max(1, Math.floor(w / colW));
  const rows = Math.max(1, Math.floor(h / rowH));
  const ww = Math.max(8, Math.round(colW * 0.64));
  const wh = Math.max(6, Math.round(rowH * 0.34));
  for (let r = 0; r < rows; r += 1) {
    const lit = litFill && rnd() < density;
    for (let c = 0; c < cols; c += 1) {
      rect(
        ctx,
        x + c * colW + (colW - ww) / 2,
        y + r * rowH + (rowH - wh) / 2,
        ww,
        wh,
        lit ? litFill : fill
      );
    }
  }
}

/** Trace the silhouette of one mass kind into an array of polygons. */
function massGeometry(shape, x, y, w, h) {
  const bottom = y + h;
  let top = y;
  const polys = [];
  if (shape === "ziggurat") {
    const s = Math.min(w * 0.24, h * 0.18);
    top = y - s * 1.2;
    polys.push([
      [x, bottom], [x, y], [x + s, y], [x + s, y - s * 0.6],
      [x + s * 1.8, y - s * 0.6], [x + s * 1.8, top],
      [x + w - s * 1.8, top], [x + w - s * 1.8, y - s * 0.6],
      [x + w - s, y - s * 0.6], [x + w - s, y], [x + w, y], [x + w, bottom]
    ]);
  } else if (shape === "capped") {
    top = y - 22;
    polys.push([
      [x, bottom], [x, y], [x - 2, y], [x - 2, y - 8],
      [x + w * 0.32, y - 8], [x + w * 0.32, top],
      [x + w * 0.68, top], [x + w * 0.68, y - 8],
      [x + w + 2, y - 8], [x + w + 2, y], [x + w, y], [x + w, bottom]
    ]);
  } else if (shape === "shed") {
    top = y - h * 0.12;
    polys.push([[x, bottom], [x, y], [x + w * 0.5, top], [x + w, y], [x + w, bottom]]);
  } else if (shape === "crane") {
    top = y - h * 0.3;
    polys.push([[x, y], [x + w, y], [x + w, bottom], [x, bottom]]);
    polys.push([[x + w * 0.66, y], [x + w * 0.66, top], [x + w * 0.66 + 5, top], [x + w * 0.66 + 5, y]]);
    const ax = x + w * 0.68;
    const ay = y - h * 0.18;
    const bx = x + w * 1.12;
    const by = y - h * 0.22;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 2;
    const ny = (dx / len) * 2;
    polys.push([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]);
  } else {
    polys.push([[x, y], [x + w, y], [x + w, bottom], [x, bottom]]);
  }
  return { polys, top, bottom };
}

/** Stroke a polyline with the hand wobble: +-0.4 final px at ~10 px wavelength. */
function strokeWobble(ctx, pts, weight, close = false) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = weight;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  const step = u(10);
  const amp = u(0.5);
  const edges = close ? pts.length : pts.length - 1;
  for (let e = 0; e < edges; e += 1) {
    const [x0, y0] = pts[e];
    const [x1, y1] = pts[(e + 1) % pts.length];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) continue;
    const n = Math.max(1, Math.round(len / step));
    const nx = -dy / len;
    const ny = dx / len;
    for (let i = 1; i < n; i += 1) {
      const t = i / n;
      const off = rnd2() * amp;
      ctx.lineTo(x0 + dx * t + nx * off, y0 + dy * t + ny * off);
    }
    ctx.lineTo(x1, y1);
  }
  if (close) ctx.closePath();
  ctx.stroke();
}

/**
 * The one primitive a mass can be painted with: it fills the silhouette,
 * screens the shadow and base faces, leaves the lit face clean, and strokes
 * the silhouette plus one interior break. A mass cannot be painted without ink.
 */
function massBlock(ctx, x, y, w, h, fam, opts = {}) {
  const t = REG[fam] || fam;
  const geom = massGeometry(opts.shape || "rect", x, y, w, h);
  const weight = u(opts.weight ?? 2);
  const shadowTone = opts.shadowTone ?? 0.76;
  const baseTone = opts.baseTone ?? 0.9;
  const cellScale = opts.cellScale ?? 1;
  const trace = () => {
    ctx.beginPath();
    for (const poly of geom.polys) {
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let i = 1; i < poly.length; i += 1) ctx.lineTo(poly[i][0], poly[i][1]);
      ctx.closePath();
    }
  };

  trace();
  ctx.fillStyle = t.base;
  ctx.fill();

  const fy = geom.top;
  const fh = geom.bottom - geom.top;
  const aoH = Math.max(u(3), Math.min(fh * 0.06, u(10)));
  ctx.save();
  trace();
  ctx.clip();
  ctx.fillStyle = t.light;
  ctx.fillRect(x, fy, w * 0.26, fh);
  ctx.fillStyle = t.shade;
  ctx.fillRect(x + w * 0.68, fy, w * 0.32, fh);
  ctx.fillStyle = t.ao;
  ctx.fillRect(x, geom.bottom - aoH, w, aoH);
  benDay(ctx, x + w * 0.68, fy, w * 0.32, fh - aoH, shadowTone, cellScale);
  benDay(ctx, x + w * 0.26, fy, w * 0.42, fh - aoH, baseTone, cellScale);
  ctx.restore();

  for (const poly of geom.polys) strokeWobble(ctx, poly, weight, true);

  ctx.save();
  trace();
  ctx.clip();
  const breakY = opts.breakY ?? fy + Math.min(fh * 0.22, u(22));
  strokeWobble(ctx, [[x, breakY], [x + w, breakY]], Math.max(u(0.9), weight * 0.62));
  if (opts.terminator) {
    strokeWobble(
      ctx,
      [[x + w * 0.68, fy], [x + w * 0.68, geom.bottom]],
      Math.max(u(0.9), weight * 0.55)
    );
  }
  ctx.restore();
  return t;
}

/**
 * The city carpet: blocks with lit streets between them, each row a step darker
 * as it comes nearer camera. Streets are the drawing and the blocks are the
 * fill, so it reads as a grid, not as brickwork — block widths and top edges
 * vary inside every row.
 */
function carpet(ctx, w, rows, streetValues, blockValues) {
  const rnd = mulberry32(101);
  const top = HORIZON + 2;
  const span = H - top;
  const roofRims = [];

  for (let r = 0; r < rows; r += 1) {
    const t = r / (rows - 1);
    const y0 = top + Math.pow(t, 1.5) * span;
    const y1 = top + Math.pow((r + 1) / (rows - 1), 1.5) * span;
    const street = streetValues[Math.min(streetValues.length - 1, Math.round(t * (streetValues.length - 1)))];
    const blockColor = blockValues[Math.min(blockValues.length - 1, Math.round(t * (blockValues.length - 1)))];

    rect(ctx, 0, y0, w, y1 - y0 + 1, street);
    let x = -80 + (r % 2) * 40;
    let k = 0;
    while (x < w + 80) {
      const bw = (0.8 + rnd() * 1.7) * (14 + t * 92);
      const bh = (y1 - y0) * (0.35 + rnd() * 0.6);
      const off = (rnd() - 0.5) * (y1 - y0) * 0.3;
      const fam =
        blockColor === V.L3
          ? k % 4 === 3
            ? "violet"
            : "rust"
          : blockColor === V.L4
            ? "violet"
            : (k + r) % 2 === 0
              ? "violet"
              : "rust";
      const weight = 1.5 + Math.min(1, t) * 0.8;
      massBlock(ctx, x, y0 + 2 + off, bw, bh, fam, {
        weight,
        shadowTone: 0.76,
        baseTone: 0.9
      });
      if (rnd() < 0.22) roofRims.push([x + bw - 18, y0 + 2 + off, Math.min(18, bw * 0.5)]);
      x += bw + 3 + rnd() * (5 + t * 30);
      k += 1;
    }
  }

  // A handful of roof edges catch the light: a rim is a reflection on an edge
  // that turns toward it, never a line drawn over a mass.
  roofRims.slice(-3).forEach(([rx, ry], i) => {
    rim(ctx, rx, ry, rx + 96, ry, i % 2 ? N.magenta : N.cyan, 1);
  });
}

/* --------------------------------------------------------------- painters */

/** L1 — sky. */
function plateSky(ctx, w) {
  // Reference only: public/art/sky.webp is the art kit's plate and is not
  // painted here. These are the three bands it carries.
  rect(ctx, 0, 0, w, H * 0.44, V.S0);
  rect(ctx, 0, H * 0.44, w, H * 0.09, V.S1);
  rect(ctx, 0, H * 0.53, w, HORIZON - H * 0.53, V.S2);
}

/**
 * L2 — orbit, 2000-900 m. No skyline: the city is a low plateau seen from
 * above, filling the bottom third, with silhouette only along its top edge,
 * one tower breaking the plane and the roofs catching the last of the sky.
 * A row of blocks with sky behind it is a skyline at the wrong altitude; what
 * sells 2000 m is that you are above the roofs, not beside them.
 */
function plateFar(ctx, w) {
  skyBase(ctx, w);
  const rnd = mulberry32(17);
  const edge = HORIZON - 6;
  const top = H * 0.66;

  // The plateau, filled to every edge so nothing behind it shows. Its top is
  // never one horizontal line: a ridge edge read across the frame is a
  // horizon, which is the thing that cannot exist at 2000 m.
  let x = -40;
  const ridge = [];
  while (x < w + 40) {
    const rw = 60 + rnd() * 180;
    const rh = 0.02 * H + rnd() * 0.085 * H;
    ridge.push([x, top - rh, rw]);
    x += rw;
  }
  for (const [rx, ry, rw] of ridge) rect(ctx, rx, ry, rw + 2, H - ry, V.K1);
  // A second, nearer rank in front: roofs at a lower value overlapping the
  // first, so the edge reads as depth rather than as a cut-out.
  for (let i = 0; i < 9; i += 1) {
    const rx = rnd() * w;
    const rw = 120 + rnd() * 260;
    const ry = top + rnd() * 0.07 * H;
    rect(ctx, rx, ry, rw, H - ry, V.L3);
    rim(ctx, rx, ry, rx + rw, ry, V.L4, 2);
  }

  // One tower and one crane break the plane; nothing else rises.
  rect(ctx, w * 0.58, edge - H * 0.2, 30, H * 0.2, V.L4);
  rim(ctx, w * 0.58, edge - H * 0.2, w * 0.58 + 30, edge - H * 0.2, N.cyan, 2);
  rim(ctx, w * 0.58 + 30, edge - H * 0.2, w * 0.58 + 30, edge, N.magenta, 1);
  rect(ctx, w * 0.24, edge - H * 0.1, 22, H * 0.1, V.L4);
  line(ctx, w * 0.24 + 11, edge - H * 0.1, w * 0.24 - 60, edge - H * 0.13, V.L4, 4);
  line(ctx, w * 0.24 + 11, edge - H * 0.1, w * 0.24 + 90, edge - H * 0.115, V.L4, 4);

  // The ground is plan, not a field: a grid of blocks in two values separated
  // by dark street lines, a lighter tier at the far edge, and plant only where
  // it breaks a roofline. Specks scattered on a plane read as confetti; a grid
  // with streets through it reads as a city you are above.
  const rows = 7;
  const rowH = (H - top) / rows;
  for (let r = 0; r < rows; r += 1) {
    const y = top + r * rowH;
    const far = r < 2;
    const fade = 1 - (r / rows) * 0.55;
    const blockValue = far ? V.L4 : r % 2 ? V.L3 : V.K1;
    let bx = -20;
    const bh = rowH - 5;
    while (bx < w + 20) {
      const bw = 70 + rnd() * 150 * fade;
      rect(ctx, bx, y, bw, bh, blockValue);
      // A street line between the blocks, and one across each row.
      rect(ctx, bx + bw, y, 4, bh, V.K0);
      // Plant only where it breaks the block's top edge.
      if (r > 1 && rnd() < 0.3) {
        const px = bx + 8 + rnd() * Math.max(4, bw - 24);
        const ph = 6 + rnd() * 10;
        rect(ctx, px, y - ph, 10 + rnd() * 14, ph, V.K0);
      }
      bx += bw + 4;
    }
    rect(ctx, 0, y + bh, w, 5, V.K0);
  }
  // The far tier: one lighter band where the grid meets the plateau edge.
  rect(ctx, 0, top, w, rowH * 0.5, V.L4);
  rim(ctx, 0, top + rowH * 0.5, w, top + rowH * 0.5, V.L3, 2);

  // Two lights on the plateau edge, and the haze under it is gone: the ground
  // is the closest thing to the camera here, so it cannot fade out.
  rim(ctx, w * 0.06, top, w * 0.3, top, N.magenta, 2);
  rim(ctx, w * 0.66, top, w * 0.94, top, N.cyan, 2);
}

/** L3 — megastructure. Three to five oversized masses, rim only. */
function plateMega(ctx, w) {
  skyBase(ctx, w);
  carpet(ctx, w, 6, [V.L4, V.L4, V.L3, V.L3, V.K1], [V.L3, V.L3, V.K1, V.K1, V.K0]);

  const rnd = mulberry32(23);
  massBlock(ctx, w * 0.02, H * 0.2, w * 0.21, H * 0.62, "rust", {
    shape: "ziggurat",
    weight: 2.2,
    breakY: H * 0.29,
    terminator: true
  });
  massBlock(ctx, w * 0.28, H * 0.08, w * 0.18, H * 0.74, "violet", {
    shape: "capped",
    weight: 2.2,
    breakY: H * 0.17,
    terminator: true
  });
  massBlock(ctx, w * 0.52, H * 0.32, w * 0.28, H * 0.52, "rust", {
    shape: "shed",
    weight: 2.0,
    breakY: H * 0.4
  });
  massBlock(ctx, w * 0.82, H * 0.16, w * 0.15, H * 0.68, "violet", {
    shape: "crane",
    weight: 2.2,
    breakY: H * 0.25
  });

  line(ctx, w * 0.06, H * 0.62, w * 0.2, H * 0.26, V.K1, 7);
  line(ctx, w * 0.3, H * 0.24, w * 0.44, H * 0.12, V.K1, 5);
  line(ctx, w * 0.83, H * 0.56, w * 0.94, H * 0.24, V.K1, 5);
  rect(ctx, w * 0.31, H * 0.46, w * 0.05, H * 0.018, N.acid);
}

/** L4 — mid city: window blocks, signs, the bulk of the read. */
function plateMid(ctx, w) {
  // 350-430 m in the 2.5D register: ink line work, a Ben-Day screen over the
  // shaded faces, a chroma split on the terminators, and six silhouette shapes
  // so no two neighbours are the same rectangle with a flat top.
  const rnd = mulberry32(29);
  const horizon = H * 0.5;

  // Back rank: one silhouette, low, no interior detail, screened flat.
  let bx = -50;
  while (bx < w + 50) {
    const bw = 70 + rnd() * 130;
    const bh = H * (0.07 + rnd() * 0.1);
    mass(ctx, bx, horizon - bh, bw, bh + H * 0.1, "violet", 0);
    bx += bw + 6 + rnd() * 24;
  }

  // Front rank: shapes cycle so neighbours never match.
  const KINDS = [0, 1, 2, 3, 4, 5, 1, 0, 3, 5, 2, 1];
  const tower = [];
  let x = -70;
  let i = 0;
  while (x < w + 70) {
    const kind = KINDS[i % KINDS.length];
    const wide = kind === 5;
    const bw = wide ? 240 + rnd() * 200 : 90 + rnd() * 150;
    const bh = wide ? H * (0.1 + rnd() * 0.06) : H * (0.2 + rnd() * 0.26);
    const y = horizon + H * 0.06 - bh;
    const fam = i % 3 === 1 ? "violet" : "rust";
    const t = mass(ctx, x, y, bw, bh + H * 0.1, fam, kind);

    // Sleeper windows in the new ladder, clustered by floor, density per mass.
    const dens = [0.03, 0.12, 0.22, 0.06, 0.18][i % 5];
    const rows = Math.floor((bh - 30) / 24);
    const cols = Math.max(2, Math.floor(bw / 30));
    for (let r = 0; r < rows; r += 1) {
      const whole = rnd() < (dens > 0.1 ? 0.2 : 0.04);
      for (let c = 0; c < cols; c += 1) {
        if (!(whole || rnd() < dens)) continue;
        const wx = x + 10 + c * ((bw - 20) / cols);
        const wy = y + 16 + r * 24;
        const tone = rnd();
        rect(ctx, wx, wy, Math.max(5, (bw - 20) / cols - 8), 10,
          tone < 0.62 ? REG.sodium : tone < 0.86 ? REG.paper : tone < 0.95 ? REG.acid : REG.cyan);
      }
    }

    // A crane on one mass, its jib inked.
    if (kind === 4) {
      line(ctx, x + bw * 0.5, y, x + bw * 0.5, y - H * 0.09, INK, 3);
      line(ctx, x + bw * 0.5 - 60, y - H * 0.08, x + bw * 0.5 + 90, y - H * 0.08, INK, 3);
      line(ctx, x + bw * 0.5 + 90, y - H * 0.08, x + bw * 0.5 + 90, y - H * 0.05, INK, 2);
    }
    tower.push([x, y, bw, bh, t]);
    x += bw + 8 + rnd() * 26;
    i += 1;
  }

  // The ground: a band of ink and screen, not a void.
  rect(ctx, 0, H * 0.94, w, H, REG.violet.shade);
  benDay(ctx, 0, H * 0.94, w, H * 0.06, 0.82);
  line(ctx, 0, H * 0.94, w, H * 0.94, INK, 2);
}

/** L5 — near buildings. One silhouette value, coarse grids, strong rim, no sky. */
function plateNear(ctx, w) {
  // 30-90 m: two walls and a street plane in the bottom 30%. The sky is a strip
  // at the top between the walls, never a horizon; the walls are massed in L4
  // with L3 recesses so a floor can be read, and K0/K1 are the gaps and the
  // street plane, which is where they belong.
  const rnd = mulberry32(53);
  const sky = H * 0.02;
  const street = H * 0.7;

  // Left wall, right wall, and the gap between them carries the sky.
  const gapL = 0.62;
  const gapR = 0.8;
  for (const [x0, x1] of [
    [0, gapL],
    [gapR, 1]
  ]) {
    rect(ctx, x0 * w, sky, (x1 - x0) * w, H - sky, V.L4);
    // Floor bands and one recessed column of windows, whole floors at a time.
    for (let fy = sky + 10; fy < H; fy += 22) {
      rect(ctx, x0 * w, fy, (x1 - x0) * w, 4, V.L3);
      if ((fy / 22) % 3 < 1.4) {
        rect(ctx, (x0 + 0.03) * w, fy + 6, (x1 - x0 - 0.06) * w, 11, V.K1);
      }
    }
    // One vertical structure per wall so the bands are not the only grid.
    const vx = (x0 + (x1 - x0) * 0.42) * w;
    rect(ctx, vx, sky, 22, H - sky, V.L3);
    rim(ctx, vx + 22, sky, vx + 22, H * 0.94, x0 === 0 ? N.magenta : N.cyan, 2);
  }

  // The street plane: two hard bands, a kerb, pools and dashes. Near-black,
  // because the ground is the closest thing in frame.
  rect(ctx, 0, street, w, H, V.K1);
  rect(ctx, 0, street, w, 4, V.L4);
  rect(ctx, 0, street + (H - street) * 0.42, w, 3, V.L4);
  rect(ctx, 0, street + (H - street) * 0.62, w, (H - street) * 0.38, V.K0);
  rect(ctx, 0, street + (H - street) * 0.62, w, 3, V.L4);
  for (const [px, py, rx, ry] of [
    [0.24, 0.8, 0.1, 0.014],
    [0.52, 0.86, 0.13, 0.016],
    [0.78, 0.93, 0.11, 0.015]
  ]) {
    ctx.fillStyle = "#020106";
    ctx.beginPath();
    ctx.ellipse(px * w, py * H, rx * w, ry * H, 0, 0, Math.PI * 2);
    ctx.fill();
    rim(ctx, (px - rx) * w, py * H, (px + rx) * w, py * H, V.L3, 2);
  }
  for (let i = 0; i < 5; i += 1) {
    rect(ctx, 0.04 * w + i * 0.2 * w, street + (H - street) * (0.12 + i * 0.1), 0.1 * w, 5, V.L4);
  }

  // The shop sign: one oversized lit block, the scale anchor.
  const sw = w * 0.2;
  const sx = w * 0.06;
  const sy = sky + H * 0.1;
  rect(ctx, sx, sy, sw, sw * 0.24, V.K1);
  rect(ctx, sx, sy, sw, 4, N.acid);
}

/**
 * L6a — the floors above the street, tiled vertically. Two masses with a gap
 * between them: at 47 m the frame is a facade, and a facade with no gap and no
 * glass is one value, which is a slab. The gap carries the sky, the recesses
 * carry K0, the glass carries L3 and the sills L4.
 */

/**
 * Cel shading, one key for the whole descent: upper-left, 35 deg above the
 * horizon. Every mass gets a light face on the key side, a shadow face on the
 * far side, a hard terminator between them, and one flat AO band where it meets
 * the ground. No gradient across a face: the step is the look.
 */
const CEL = {
  K1: { light: "#120C1F", base: "#0B0714", shade: "#06040A", ao: "#030108" },
  L3: { light: "#C25A2E", base: "#8A3A1C", shade: "#4E1F0E", ao: "#2A1007" },
  L4: { light: "#5A58A0", base: "#3B3A6E", shade: "#22213F", ao: "#131228" },
  S0: { light: "#3B4CB8", base: "#2F3D93", shade: "#253073", ao: "#1C2456" }
};


/**
 * Place one prop from the painted atlas. `pivot` is normalised inside the
 * prop's rect, so the anchor lands where the prop meets its surface: a roof
 * prop pivots on its base, a wall prop on its lower centre.
 */

/**
 * One mass in the new register: a silhouette of the given type, three cel
 * faces, an ink outline, a print screen over the shaded faces, and a chroma
 * split on the silhouette edges. Drawn at plate resolution, not filtered.
 */
function mass(ctx, x, y, w, h, fam, kind) {
  const t = REG[fam];
  const mid = x + w * 0.5;
  ctx.fillStyle = t.base;
  ctx.beginPath();
  if (kind === 1 && h > 40) {
    const cut = w * 0.28;
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + h * 0.35);
    ctx.lineTo(x + cut, y + h * 0.35);
    ctx.lineTo(x + cut, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
  } else if (kind === 2) {
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + h * 0.3);
    ctx.lineTo(mid, y);
    ctx.lineTo(x + w, y + h * 0.3);
    ctx.lineTo(x + w, y + h);
  } else if (kind === 3) {
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + h * 0.22);
    ctx.quadraticCurveTo(mid, y - h * 0.14, x + w, y + h * 0.22);
    ctx.lineTo(x + w, y + h);
  } else if (kind === 5) {
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + h * 0.6);
    ctx.lineTo(x + w, y + h * 0.6);
    ctx.lineTo(x + w, y + h);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Cel faces: key upper-left.
  ctx.fillStyle = t.light;
  ctx.fillRect(x, y, w * 0.26, h);
  ctx.fillStyle = t.shade;
  ctx.fillRect(x + w * 0.68, y, w * 0.32, h);
  // Print screen: heaviest in the shadow, light in the base, none on the lit face.
  benDay(ctx, x + w * 0.68, y, w * 0.32, h, 0.76);
  benDay(ctx, x + w * 0.26, y, w * 0.42, h, 0.9);
  // Chroma split on the internal terminator: red one way, cyan the other.
  ctx.fillStyle = REG.red;
  ctx.fillRect(x + w * 0.26 - 1, y, 2, h);
  ctx.fillStyle = REG.cyan;
  ctx.fillRect(x + w * 0.68, y, 2, h);
  // AO at the foot.
  ctx.fillStyle = t.ao;
  ctx.fillRect(x, y + h - Math.max(5, h * 0.05), w, Math.max(5, h * 0.05));
  ctx.restore();
  ink(ctx, x, y, w, h, 2.4);
  return t;
}

function propAt(ctx, name, x, y, hpx) {
  const atlas = window.__atlas;
  const meta = window.__props;
  if (!atlas || !meta) return;
  const p = meta.props.find((q) => q.name === name);
  if (!p) return;
  const scale = hpx / p.rect.h;
  const w = p.rect.w * scale;
  const h = p.rect.h * scale;
  ctx.drawImage(
    atlas,
    p.rect.x,
    p.rect.y,
    p.rect.w,
    p.rect.h,
    x - p.pivot.x * w,
    y - p.pivot.y * h,
    w,
    h
  );
}

function celMass(ctx, x, y, w, h, tone) {
  const t = CEL[tone];
  rect(ctx, x, y, w, h, t.base);
  const litW = Math.max(3, w * 0.26);
  rect(ctx, x, y, litW, h, t.light);
  rect(ctx, x + w - Math.max(3, w * 0.32), y, Math.max(3, w * 0.32), h, t.shade);
  // The terminator is one hard line where the faces meet.
  line(ctx, x + litW, y, x + litW, y + h, t.shade, 1);
  // AO where the mass meets the ground, and under the parapet.
  rect(ctx, x, y + h - Math.max(6, h * 0.05), w, Math.max(6, h * 0.05), t.ao);
  rect(ctx, x, y + 13, w, 4, t.ao);
  // The warm bounce: the horizon glow catches the faces that point at it, low
  // down. Without it the key has no source in frame and the shading reads as
  // ambient occlusion rather than as a night city with a sky.
  const bounce = Math.max(6, h * 0.045);
  rect(ctx, x, y + h - bounce * 1.5, w, bounce, "#A84563");
  rect(ctx, x, y + h - bounce * 1.5, w, 2, "#8C2C5C");
  return t;
}

function plateStreetFloor(ctx, w) {
  // 47 m: a populated street, off centre. The camera is nearer the left wall,
  // so the left wall is steep and close and the right wall is shallow and far,
  // and they converge on a point that is not the middle of the frame. Every
  // value here is a rung of the ladder, because the posterise on decode snaps
  // anything that is not one to its nearest rung and would otherwise eat the
  // facade detail the frame needs.
  const rnd = mulberry32(71);
  const vpX = w * 0.66;
  const vpY = H * 0.5;
  const roofL = H * 0.08;
  const roofR = H * 0.16;

  // Where a point on a wall sits at a given depth t (0 at the frame edge, 1 at
  // the vanishing point). Both axes compress toward the point together.
  const lerp = (a0, b0, t) => a0 + (b0 - a0) * t;

  // Nothing below eye level is sky: the street closes the frame from the
  // vanishing point down, so the canyon cannot open onto the bands.
  rect(ctx, 0, vpY, w, H - vpY, V.K1);

  // The lit cross-street slot at the end: its own depth, brightest at the
  // point, occluded by both walls so it never runs edge to edge.
  rect(ctx, vpX - w * 0.035, vpY - H * 0.11, w * 0.07, H * 0.22, V.S0);
  rect(ctx, vpX - w * 0.035, vpY - H * 0.055, w * 0.07, H * 0.11, V.S2);
  rect(ctx, vpX - w * 0.035, vpY + H * 0.055, w * 0.07, H * 0.055, V.L3);
  // A traffic light and a figure in the slot: something alive at the end.
  rect(ctx, vpX - w * 0.03, vpY - H * 0.02, 3, H * 0.06, V.K0);
  rect(ctx, vpX - w * 0.034, vpY - H * 0.025, 11, 7, V.K0);
  rect(ctx, vpX - w * 0.032, vpY - H * 0.023, 5, 4, N.acid);
  rect(ctx, vpX + w * 0.012, vpY + H * 0.06, 5, H * 0.03, V.K0);
  rect(ctx, vpX + w * 0.008, vpY + H * 0.087, 12, H * 0.032, V.K0);

  // The two walls, in perspective. `far` walls get smaller, tighter floors.
  for (const side of [-1, 1]) {
    const edgeX = side < 0 ? 0 : w;
    const innerX = vpX + side * w * 0.05;
    const roof = side < 0 ? roofL : roofR;
    const floors = side < 0 ? 11 : 9;

    for (let i = 0; i < floors; i += 1) {
      const t0 = Math.pow(i / floors, 0.55);
      const t1 = Math.pow((i + 1) / floors, 0.55);
      const y0 = lerp(roof, vpY, t0);
      const y1 = lerp(roof, vpY, t1);
      const xIn0 = lerp(edgeX, innerX, t0);
      const xIn1 = lerp(edgeX, innerX, t1);

      // The wall face: L3, with the floor band at its top edge. The band is a
      // named rung (L4) so the posterise keeps it.
      poly(
        ctx,
        [
          [edgeX, y0],
          [xIn0, y0],
          [xIn1, y1],
          [edgeX, y1]
        ],
        V.L3
      );
      line(ctx, edgeX, y0, xIn0, y0, V.L4, Math.max(2, 5 - i * 0.3));

      // Windows: strips broken into individual panes by mullions. A few floors
      // are sodium-lit, most are L4, some are dark and stay the wall.
      const lit = i % 5 === 2;
      const dark = i % 4 === 1;
      const panes = side < 0 ? 9 : 6;
      for (let k = 1; k < panes; k += 1) {
        const t = Math.pow(k / panes, 0.55);
        const wx = lerp(edgeX, innerX, t);
        const wy0 = lerp(y0, y1, 0.18 + rnd() * 0.06);
        const wy1 = lerp(y0, y1, 0.78);
        const ww = Math.max(3, (Math.abs(innerX - edgeX) / panes) * (1 - t * 0.8));
        if (!dark) {
          rect(ctx, wx - ww / 2, wy0, ww, Math.max(3, wy1 - wy0), lit ? N.sodium : V.L4);
        }
        rect(ctx, wx - ww / 2 - 3, wy0, 3, Math.max(3, wy1 - wy0), V.K1);
      }
    }

    // Below eye level the wall keeps going: a canyon does not stop at the
    // horizon, and the floor lines below it rise toward the point.
    poly(
      ctx,
      [
        [edgeX, vpY],
        [innerX, vpY],
        [innerX, H],
        [edgeX, H]
      ],
      V.L3
    );
    for (let i = 1; i < 5; i += 1) {
      const bx = edgeX + (innerX - edgeX) * Math.pow(i / 5, 0.55);
      line(ctx, innerX, vpY, bx, H, V.L4, 3);
    }

    // One vertical break per wall, at a different depth, so the walls are not
    // the same building twice: a fire escape left, a stair core right.
    if (side < 0) {
      for (let i = 1; i < 7; i += 1) {
        const t = Math.pow(i / 8, 0.55);
        const y = lerp(roof, vpY, t);
        const x = lerp(0, innerX, t);
        rect(ctx, x, y - 6, w * 0.09 * (1 - t * 0.7), 6, V.K1);
        line(ctx, x + w * 0.09 * (1 - t * 0.7), y, x + w * 0.09 * (1 - t * 0.7) + 26, y + 34, V.K1, 4);
      }
    } else {
      const coreX = lerp(edgeX, innerX, 0.34);
      rect(ctx, coreX, roofR, w * 0.035, H - roofR, V.K1);
      rim(ctx, coreX, roofR, coreX, H * 0.72, N.cyan, 2);
    }
  }

  // The near roofs cutting across the top of frame, sky above them.
  rect(ctx, 0, 0, w * 0.22, roofL, V.L3);
  rect(ctx, 0, roofL - 8, w * 0.22, 8, V.L4);
  rect(ctx, w * 0.86, 0, w * 0.14, roofR, V.L3);
  rect(ctx, w * 0.86, roofR - 8, w * 0.14, 8, V.L4);

  // Ground floor: a lit sign and a doorway spilling light, on the near wall.
  rect(ctx, w * 0.02, H * 0.72, w * 0.14, H * 0.05, V.K1);
  rect(ctx, w * 0.03, H * 0.73, w * 0.12, H * 0.03, N.acid);
  poly(ctx, [[w * 0.17, H * 0.76], [w * 0.26, H * 0.74], [w * 0.3, H], [w * 0.14, H]], V.L4);
  rect(ctx, w * 0.185, H * 0.78, w * 0.05, H * 0.09, V.K1);

  // Cables across the street, and an awning: the street has a ceiling.
  for (const [x0, y0, sag] of [
    [0, H * 0.06, 26],
    [0, H * 0.13, 34],
    [w * 0.4, H * 0.1, 18]
  ]) {
    ctx.strokeStyle = V.K0;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(w * 0.55, y0 + sag, w, y0 - 6);
    ctx.stroke();
  }
  poly(ctx, [[w * 0.3, H * 0.3], [w * 0.44, H * 0.24], [w * 0.5, H * 0.34], [w * 0.34, H * 0.4]], V.K1);

  // The ground is one plane from the vanishing point to the bottom edge, with
  // its own lines converging on the same point the walls do. Three stacked
  // rectangles was the void band and the stray wedge in one.
  poly(ctx, [[vpX - w * 0.035, vpY], [vpX + w * 0.035, vpY], [w, H], [0, H]], V.K1);
  for (let i = 1; i < 6; i += 1) {
    const bx = w * (i / 6);
    line(ctx, vpX, vpY, bx, H, V.L3, 3);
  }
  line(ctx, vpX - w * 0.035, vpY, 0, H, V.L4, 3);
  line(ctx, vpX + w * 0.035, vpY, w, H, V.L4, 3);
}

/**
 * L6b — the landing set. At street level there is no skyline: the frame is two
 * canyon masses running off all four edges, with the sky as a strip at the top
 * between them, and a near-black road with pools. The road is darker than the
 * buildings, because the ground is the closest thing in frame.
 */
function plateStreet(ctx, w) {
  const wallX = 0.62 * w;
  const leftX = 0.16 * w;
  const skyFloor = 0.3 * H;

  // Two walls to every edge and nothing between them above the sky floor, so
  // the kit sky carries the strip. The faces are L4 with an L3 shadow side:
  // a canyon built from K1 is a black room with a blue slab in it, which is
  // what this frame was at 72% under L*3.
  rect(ctx, 0, 0, leftX, H, V.L4);
  rect(ctx, wallX, 0, w - wallX, H, V.L4);
  rect(ctx, Math.max(0, leftX - 70), 0, 70, H, V.L3);
  rect(ctx, wallX, 0, 70, H, V.L3);
  rim(ctx, leftX, 0, leftX, skyFloor - 0.04 * H, N.magenta, 2);
  rim(ctx, wallX, 0, wallX, skyFloor - 0.04 * H, N.cyan, 2);

  // The dominant rhythm is the floor slab, on both walls, all the way down.
  for (let fy = 0.02 * H; fy < H; fy += 0.055 * H) {
    rect(ctx, 0, fy, leftX, 4, V.L3);
    rect(ctx, wallX, fy, w - wallX, 4, V.L3);
    if ((fy / (0.055 * H)) % 3 < 1.5) {
      rect(ctx, 0, fy + 6, leftX - 90, 14, V.L3);
      rect(ctx, wallX + 90, fy + 6, w - wallX - 90, 14, V.L3);
    }
  }

  // Verticals break rather than run: one per wall, on the near face only, and
  // it stops at a setback instead of crossing every band.
  const vxL = leftX * 0.55;
  rect(ctx, vxL, 0, 26, H * 0.58, V.L3);
  rect(ctx, vxL - 10, H * 0.58, 46, H * 0.42, V.L4);
  const vxR = wallX + (w - wallX) * 0.45;
  rect(ctx, vxR, H * 0.12, 26, H * 0.88, V.L3);

  // The road: one value darker than the walls, running off both bottom corners.
  const vpy = 0.42 * H;
  const vpx = 0.36 * w;
  poly(ctx, [[0, H], [w, H], [vpx + 60, vpy], [vpx - 60, vpy]], V.K0);
  rect(ctx, 0, vpy, w, H - vpy, V.K0);
  poly(ctx, [[0, H], [w, H], [vpx + 60, vpy], [vpx - 60, vpy]], V.K0);

  // Kerbs: the half-step, and one cyan line down the light side.
  poly(ctx, [[0.3 * w, H], [0.4 * w, H], [vpx - 60, vpy], [vpx - 90, vpy]], V.K1);
  poly(ctx, [[w, H], [0.84 * w, H], [vpx + 90, vpy], [vpx + 60, vpy]], V.K1);

  // Lane dashes converging on the point, in the half-step.
  for (let i = 0; i < 8; i += 1) {
    const t = i / 8;
    const y0 = H - Math.pow(t, 1.8) * (H - vpy);
    const y1 = H - Math.pow(t + 0.055, 1.8) * (H - vpy);
    const x0 = 0.5 * w + (vpx - 0.5 * w) * (1 - Math.pow(1 - t, 2.1));
    rect(ctx, x0, y1, Math.max(3, 20 * (1 - t)), Math.max(2, y0 - y1), V.K1);
  }

  // Pools on the lane edges: flat ellipses at L1 + 12%, the only lift on the
  // ground.
  const pool = "#020106";
  for (const [px, py, rx, ry] of [
    [0.2, 0.84, 0.09, 0.014],
    [0.44, 0.9, 0.12, 0.018],
    [0.3, 0.62, 0.05, 0.009]
  ]) {
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(px * w, py * H, rx * w, ry * H, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The near wall on the right: frontal, so a real window can be cut into it.
  rect(ctx, wallX, 0.7 * H, w - wallX, H, V.L4);
  rim(ctx, wallX, 0.03 * H, wallX, 0.62 * H, N.cyan, 3);
  rect(ctx, wallX, 0, w - wallX, 0.035 * H, V.L3);

  for (const [rx, ry, rw, rh] of [
    [0.66, 0.07, 0.16, 0.11],
    [0.66, 0.23, 0.16, 0.11]
  ]) {
    rect(ctx, rx * w, ry * H, rw * w, rh * H, V.K1);
    rect(ctx, rx * w, (ry + rh) * H - 5, rw * w, 5, V.L4);
  }

  // A ledge and a pipe: the 1 m and 6 m anchors.
  rect(ctx, wallX, 0.5 * H, w - wallX, 9, V.K0);
  rect(ctx, wallX, 0.5 * H + 9, w - wallX, 4, V.L4);
  rect(ctx, 0.93 * w, 0, 9, H, V.K0);
  rim(ctx, 0.93 * w + 9, 0.035 * H, 0.93 * w + 9, H, N.cyan, 1);

  // The road's near third. Two hard bands, a kerb along each, the pools and
  // their reflected light, and the dashes running out of the bottom edge.
  // Near-black is the value; empty is the defect.
  rect(ctx, 0, 0.74 * H, w, 3, V.L4);
  rect(ctx, 0, 0.88 * H, w, 0.12 * H, V.K1);
  rect(ctx, 0, 0.88 * H, w, 3, V.L4);
  rect(ctx, 0.36 * w, 0.88 * H, 0.1 * w, 0.12 * H, V.K0);
  for (const [px, py, rx, ry] of [
    [0.3, 0.79, 0.1, 0.012],
    [0.6, 0.83, 0.13, 0.014],
    [0.46, 0.955, 0.15, 0.016],
    [0.18, 0.98, 0.1, 0.011]
  ]) {
    ctx.fillStyle = "#020106";
    ctx.beginPath();
    ctx.ellipse(px * w, py * H, rx * w, ry * H, 0, 0, Math.PI * 2);
    ctx.fill();
    rim(ctx, (px - rx) * w, py * H, (px + rx) * w, py * H, V.L3, 2);
  }
  for (let i = 0; i < 4; i += 1) {
    rect(ctx, 0.42 * w + i * 0.09 * w, 0.9 * H + i * 0.022 * H, 0.05 * w, 0.012 * H, V.L4);
  }
  rect(ctx, 0.26 * w, 0.86 * H, 0.05 * w, 0.012 * H, V.K1);
  rect(ctx, 0.1 * w, 0.93 * H, 0.04 * w, 0.008 * H, V.K1);
}

/** L7 — foreground occluders. One screen, repeated: poles, cable, railing. */
function plateForeground(ctx, w, h) {
  rect(ctx, w * 0.13, 0, 40, h, V.K0);
  rect(ctx, w * 0.13 + 40, 0, 4, h, V.K1);
  rect(ctx, w * 0.13 - 26, h * 0.05, 100, 28, V.K0);
  rect(ctx, w * 0.13 - 26, h * 0.05 + 28, 100, 4, N.sodium);

  rect(ctx, w * 0.86, 0, 48, h, V.K0);
  rect(ctx, w * 0.86 + 48, 0, 5, h, V.K1);

  ctx.strokeStyle = V.K0;
  for (const [y0, sag] of [
    [h * 0.09, 30],
    [h * 0.14, 40]
  ]) {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w * 0.13 + 20, y0);
    ctx.quadraticCurveTo(w * 0.5, y0 + sag * 2, w * 0.86 + 24, y0);
    ctx.stroke();
  }
  line(ctx, w * 0.86 + 24, h * 0.09, w * 0.7, h * 0.4, V.K0, 6);
  line(ctx, w * 0.7, h * 0.4, w * 0.7, h * 0.56, V.K0, 6);

  rect(ctx, 0, h * 0.76, w * 0.32, 8, V.K0);
  for (let i = 0; i < 7; i += 1) rect(ctx, i * (w * 0.045) + 10, h * 0.76, 6, h * 0.24, V.K0);
}

/**
 * `under` — what every layer shows below its own bottom edge.
 *
 * Each plate is one screen tall and its bottom edge lands at 0.66 of the frame,
 * so without this the last third of every station is empty void: a bar of city
 * with a horizon drawn on top, which is the failure this plate exists to stop.
 * Only the top 34% is ever on screen, so every feature lives there.
 */
function plateUnder(ctx, w, h) {
  const top = h * 0.34;
  rect(ctx, 0, 0, w, h, V.K0);

  // City floor, seen from above: big flat masses, two rims, no windows.
  const rnd = mulberry32(53);
  let x = -40;
  while (x < w + 40) {
    const bw = 90 + rnd() * 260;
    const bh = h * (0.04 + rnd() * 0.05);
    rect(ctx, x, h * 0.05, bw, bh, V.K1);
    x += bw + 14 + rnd() * 60;
  }
  rim(ctx, w * 0.12, h * 0.05, w * 0.34, h * 0.05, N.cyan, 1);
  rim(ctx, w * 0.52, h * 0.05, w * 0.8, h * 0.05, N.magenta, 1);

  // The road the descent lands on: two hard bands, pools, a kerb.
  poly(ctx, [[0, top * 0.72], [w, top * 0.66], [w, top], [0, top]], V.K1);
  poly(ctx, [[0, top * 0.88], [w, top * 0.84], [w, top], [0, top]], V.K0);
  rim(ctx, 0, top * 0.72, w, top * 0.66, V.L4, 2);
  for (const [px, py, rx, ry] of [
    [0.2, 0.8, 0.1, 0.03],
    [0.55, 0.9, 0.14, 0.035],
    [0.86, 0.78, 0.08, 0.025]
  ]) {
    ctx.fillStyle = "#1A101E";
    ctx.beginPath();
    ctx.ellipse(px * w, py * top, rx * w, ry * top, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 4; i += 1) rect(ctx, i * 0.26 * w + 0.1 * w, top * 0.93, 0.06 * w, top * 0.02, V.L3);
  rim(ctx, 0, top, w, top, N.cyan, 1);
}


function plateSkyNew(ctx, w) {
  // Three bands: deep violet high, hot magenta mid, gold at the horizon. Print
  // texture only at the boundary, never across the bands.
  rect(ctx, 0, 0, w, H * 0.5, REG.skyHigh);
  rect(ctx, 0, H * 0.5, w, H * 0.14, REG.skyMid);
  rect(ctx, 0, H * 0.64, w, H * 0.36, REG.skyHorizon);
  benDay(ctx, 0, H * 0.46, w, H * 0.08, 0.96);
  benDay(ctx, 0, H * 0.6, w, H * 0.08, 0.97);
  const rnd = mulberry32(11);
  for (let i = 0; i < 7; i += 1) {
    const cy = H * (0.5 + rnd() * 0.14);
    const cw = 120 + rnd() * 320;
    const cx = rnd() * w;
    ctx.fillStyle = rnd() < 0.5 ? REG.skyMid : REG.skyHorizon;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, H * 0.012, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ export */

const PLATES = {
  sky: (ctx, w) => plateSkyNew(ctx, w),
  far: plateFar,
  mega: plateMega,
  mid: plateMid,
  near: plateNear,
  "street-floor": plateStreetFloor,
  street: plateStreet,
  fg: plateForeground
};

function downsample2(src) {
  const sw = src.width;
  const sh = src.height;
  const ow = sw / 2;
  const oh = sh / 2;
  const sctx = src.getContext("2d", { willReadFrequently: true });
  const sd = sctx.getImageData(0, 0, sw, sh).data;
  const out = document.createElement("canvas");
  out.width = ow;
  out.height = oh;
  const octx = out.getContext("2d");
  const od = octx.createImageData(ow, oh);
  const dst = od.data;
  for (let y = 0; y < oh; y += 1) {
    for (let x = 0; x < ow; x += 1) {
      let sa = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      const sx = x * 2;
      const sy = y * 2;
      let idx = (sy * sw + sx) * 4;
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          const a = sd[idx + 3];
          sa += a;
          sr += sd[idx] * a;
          sg += sd[idx + 1] * a;
          sb += sd[idx + 2] * a;
          idx += 4;
        }
        idx += (sw - 2) * 4;
      }
      const o = (y * ow + x) * 4;
      if (sa > 0) {
        dst[o] = Math.round(sr / sa);
        dst[o + 1] = Math.round(sg / sa);
        dst[o + 2] = Math.round(sb / sa);
        dst[o + 3] = Math.round(sa / 4);
      }
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

async function paint(id) {
  const plate = PLATES[id];
  if (!plate) throw new Error(`no plate ${id}`);
  const sw = OUT_W * AUTHOR_SCALE;
  const sh = OUT_H * AUTHOR_SCALE;
  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(sw / W, 0, 0, sh / H, 0, 0);
  __seed = 7;
  __plateSubpaths = 0;
  __plateCapped = false;
  plate(ctx, W, H);
  const out = downsample2(canvas);
  return {
    id,
    png: out.toDataURL("image/png"),
    size: [out.width, out.height],
    subpaths: __plateSubpaths,
    capped: __plateCapped
  };
}

window.__paintAll = async (only = []) => {
  await document.fonts.load("700 40px CP");
  await document.fonts.ready;
  const ids = only && only.length ? only : Object.keys(PLATES);
  const out = [];
  for (const id of ids) out.push(await paint(id));
  window.__lastPainted = out.map(({ id, png }) => ({ id, png }));
  return out;
};

window.__plateSize = { W, H, OUT_W, OUT_H, AUTHOR_SCALE };
