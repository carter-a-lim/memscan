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
  L3: "#371B36",
  /** Far skyline, 600 m+. */
  L4: "#2B3050",
  S0: "#323D7B",
  S1: "#B23875",
  S2: "#DF4978"
};

const N = {
  cyan: "#00E5FF",
  magenta: "#FF2A6D",
  acid: "#FCEE0A",
  sodium: "#FF9A3D",
  paper: "#EFEBE4"
};

const W = 1536;
const H = 960;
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
function skyBase(ctx, w) {
  rect(ctx, 0, 0, w, H * 0.44, V.S0);
  rect(ctx, 0, H * 0.44, w, H * 0.09, V.S1);
  rect(ctx, 0, H * 0.53, w, HORIZON - H * 0.53, V.S2);

  const rnd = mulberry32(5);

  for (const [edge, fill, bump] of [
    [H * 0.44, V.S1, 0.03],
    [H * 0.53, V.S2, 0.036]
  ]) {
    let x = -100;
    while (x < w + 100) {
      const cw = 90 + rnd() * 210;
      const ch = H * bump * (0.5 + rnd() * 0.8);
      rect(ctx, x, edge - ch * 0.45, cw, ch * 0.45 + 3, fill);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x + cw * 0.22, edge - ch * 0.45, ch * 0.62, Math.PI, 0);
      ctx.arc(x + cw * 0.52, edge - ch * 0.5, ch * 0.86, Math.PI, 0);
      ctx.arc(x + cw * 0.8, edge - ch * 0.42, ch * 0.58, Math.PI, 0);
      ctx.fill();
      x += cw + 24 + rnd() * 70;
    }
  }

  // The light: one bank of the deck is lit from above at 20 deg right of
  // centre, and that lit edge is the sky's brightest note. Every rim in every
  // plate is derived from this one direction.
  const { x: lx } = LIGHT;
  const bright = lift(V.S2, 30);
  const y = H * 0.53;
  ctx.fillStyle = bright;
  ctx.beginPath();
  ctx.arc(lx - 120, y - H * 0.05, H * 0.036, Math.PI, 0);
  ctx.arc(lx - 20, y - H * 0.06, H * 0.052, Math.PI, 0);
  ctx.arc(lx + 90, y - H * 0.048, H * 0.03, Math.PI, 0);
  ctx.rect(lx - 210, y - H * 0.055, 420, H * 0.055);
  ctx.fill();
  rim(ctx, lx - 210, y - H * 0.055, lx - 210, y, N.cyan, 2);
  rim(ctx, lx + 210, y - H * 0.055, lx + 210, y, N.magenta, 2);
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
  const cols = Math.floor(w / colW);
  const rows = Math.floor(h / rowH);
  const ww = Math.max(8, Math.round(colW * 0.5));
  const wh = Math.max(6, Math.round(rowH * 0.36));
  for (let c = 0; c < cols; c += 1) {
    for (let r = 0; r < rows; r += 1) {
      if (rnd() > density) continue;
      rect(
        ctx,
        x + c * colW + (colW - ww) / 2,
        y + r * rowH + (rowH - wh) / 2,
        ww,
        wh,
        rnd() < 0.28 && litFill ? litFill : fill
      );
    }
  }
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
    const block = blockValues[Math.min(blockValues.length - 1, Math.round(t * (blockValues.length - 1)))];

    rect(ctx, 0, y0, w, y1 - y0 + 1, street);
    let x = -80 + (r % 2) * 40;
    while (x < w + 80) {
      const bw = (0.8 + rnd() * 1.7) * (14 + t * 92);
      const bh = (y1 - y0) * (0.35 + rnd() * 0.6);
      const off = (rnd() - 0.5) * (y1 - y0) * 0.3;
      rect(ctx, x, y0 + 2 + off, bw, bh, block);
      rect(ctx, x, y0 + 2 + off, bw, 2, street);
      if (rnd() < 0.22) roofRims.push([x + bw - 18, y0 + 2 + off, Math.min(18, bw * 0.5)]);
      x += bw + 3 + rnd() * (5 + t * 30);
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
  skyBase(ctx, w);
  rect(ctx, 0, HORIZON, w, H, V.L4);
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
  for (const [rx, ry, rw] of ridge) rect(ctx, rx, ry, rw + 2, H - ry, V.L4);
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

  // Roof planes receding to the bottom edge: hard steps, each one a bit
  // darker as it comes closer to the camera. No verticals — verticals are
  // facades, and a facade at 2000 m is the brickwork that reads as failure.
  const bands = [
    [top, V.L3],
    [top + (H - top) * 0.26, V.K1],
    [top + (H - top) * 0.62, V.K0]
  ];
  for (let i = 0; i < bands.length; i += 1) {
    const [y, v] = bands[i];
    const y2 = i + 1 < bands.length ? bands[i + 1][0] : H;
    rect(ctx, 0, y, w, y2 - y, v);
    rim(ctx, 0, y, w, y, i === 0 ? V.L4 : V.K1, 2);
  }
  // Ridges and water tanks on the roofs, flat blocks in the darkest value.
  for (let i = 0; i < 26; i += 1) {
    const rx = rnd() * w;
    const ry = top + rnd() * (H - top - 40);
    const rw = 20 + rnd() * 70;
    rect(ctx, rx, ry, rw, 8 + rnd() * 14, V.K0);
  }
  for (let i = 0; i < 4; i += 1) {
    const rx = (0.08 + rnd() * 0.8) * w;
    const ry = top + 30 + rnd() * (H - top - 90);
    ctx.fillStyle = V.K0;
    ctx.beginPath();
    ctx.arc(rx, ry, 10 + rnd() * 12, 0, Math.PI * 2);
    ctx.fill();
  }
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
  building(ctx, rnd, w * 0.02, H * 0.2, w * 0.21, H * 0.62, "ziggurat", V.L3, V.K1, N.cyan, 2);
  building(ctx, rnd, w * 0.28, H * 0.08, w * 0.18, H * 0.74, "capped", V.L3, V.K1, N.cyan, 2);
  building(ctx, rnd, w * 0.52, H * 0.32, w * 0.28, H * 0.52, "shed", V.L3, V.K1, null, 1);
  building(ctx, rnd, w * 0.82, H * 0.16, w * 0.15, H * 0.68, "crane", V.L3, V.K1, N.magenta, 2);

  line(ctx, w * 0.06, H * 0.62, w * 0.2, H * 0.26, V.K1, 7);
  line(ctx, w * 0.3, H * 0.24, w * 0.44, H * 0.12, V.K1, 5);
  line(ctx, w * 0.83, H * 0.56, w * 0.94, H * 0.24, V.K1, 5);
  rect(ctx, w * 0.31, H * 0.46, w * 0.05, H * 0.018, N.acid);
}

/** L4 — mid city: window blocks, signs, the bulk of the read. */
function plateMid(ctx, w) {
  const rnd = mulberry32(37);
  skyBase(ctx, w);
  rect(ctx, 0, H * 0.44, w, HORIZON - H * 0.44, V.L4);
  rect(ctx, 0, HORIZON, w, H, V.L3);

  let x = -70;
  while (x < w + 70) {
    const bw = 110 + rnd() * 190;
    const bh = H * (0.26 + rnd() * 0.16);
    rect(ctx, x, HORIZON, bw, H - HORIZON, V.L4);
    rect(ctx, x, HORIZON - bh, bw, bh, V.L4);
    rect(ctx, x, HORIZON - bh, bw, 3, V.S0);
    if (rnd() < 0.3) line(ctx, x + bw * 0.62, HORIZON - bh - 50, x + bw * 0.62, HORIZON - bh, V.L3, 4);
    x += bw + 5 + rnd() * 24;
  }

  const kinds = ["flat", "ziggurat", "gabled", "capped", "shed", "flat"];
  x = -140;
  while (x < w + 140) {
    const bw = 170 + rnd() * 280;
    const bh = H * (0.4 + rnd() * 0.34);
    const kind = kinds[Math.floor(rnd() * kinds.length)];
    const box = building(ctx, rnd, x, HORIZON + 110 - bh, bw, bh, kind, V.K1, V.K0, hueAt(x, w), 2);
    windows(ctx, rnd, box.x + 14, box.y + 16, box.w - 28, box.h - 24, 34, 28, V.L3, V.L4, 0.68);
    x += bw + 10 + rnd() * 28;
  }

  for (const [text, sx, sy, sw] of [
    ["VOCAVIEW", w * 0.05, H * 0.52, w * 0.2],
    ["MUSTANG MARKET", w * 0.4, H * 0.36, w * 0.27],
    ["HIGUERA", w * 0.74, H * 0.68, w * 0.13]
  ]) {
    const sh = sw * 0.19;
    rect(ctx, sx, sy, sw, sh, V.K0);
    rect(ctx, sx, sy, sw, 3, N.acid);
    label(ctx, text, sx + sh * 0.28, sy + sh * 0.56, sh * 0.52, sw - sh * 0.5);
  }

  x = -50;
  while (x < w + 50) {
    const bw = 220 + rnd() * 240;
    const bh = H * (0.34 + rnd() * 0.4);
    rect(ctx, x, H - bh, bw, bh, V.K0);
    rim(ctx, x + bw - 1, H - bh, x + bw - 1, H, hueAt(x, w), 2);
    if (rnd() < 0.5) line(ctx, x + 24, H - bh + 34, x + bw * 0.6, H - bh + 34, V.K1, 3);
    x += bw + 12 + rnd() * 42;
  }
}

/** L5 — near buildings. One silhouette value, coarse grids, strong rim, no sky. */
function plateNear(ctx, w) {
  const rnd = mulberry32(53);
  rect(ctx, 0, 0, w, H, V.K1);

  let x = -170;
  while (x < w + 170) {
    const bw = 380 + rnd() * 300;
    const bh = H * (0.74 + rnd() * 0.4);
    const y = H - bh;
    rect(ctx, x, y, bw, bh, V.K0);
    rect(ctx, x + 6, y + 8, bw - 12, 10, V.L4);
    windows(ctx, rnd, x + bw * 0.1, y + 46, bw * 0.72, bh - 80, 62, 54, V.K1, V.L3, 0.86);
    rim(ctx, x + bw - 2, y, x + bw - 2, H, hueAt(x, w), 3);
    line(ctx, x + 20, y + 30, x + bw * 0.66, y + 30, V.K1, 5);
    if (rnd() < 0.5) {
      for (let i = 0; i < 4; i += 1) {
        const fy = y + 110 + i * 96;
        rect(ctx, x + bw * 0.52, fy, bw * 0.32, 10, V.K0);
        line(ctx, x + bw * 0.52 + 12, fy + 10, x + bw * 0.52 + 80, fy - 80, V.K0, 8);
      }
    }
    x += bw + 26 + rnd() * 56;
  }

  // A front row crossing the bottom of the frame: the near masses that make a
  // frame of one value into a frame of three.
  let fx = -120;
  while (fx < w + 120) {
    const fw = 220 + rnd() * 260;
    const fh = H * (0.18 + rnd() * 0.16);
    rect(ctx, fx, H - fh, fw, fh, V.K0);
    rect(ctx, fx, H - fh, fw, 6, V.L3);
    rim(ctx, fx + fw - 3, H - fh, fx + fw - 3, H, hueAt(fx, w), 3);
    fx += fw + 40 + rnd() * 90;
  }

  const sw = w * 0.25;
  const sx = w * 0.6;
  const sy = H * 0.16;
  rect(ctx, sx, sy, sw, sw * 0.21, V.K0);
  rect(ctx, sx, sy, sw, 4, N.acid);
  label(ctx, "CAMPUSCOMPASS", sx + sw * 0.04, sy + sw * 0.11, sw * 0.1, sw * 0.92);
}

/**
 * L6a — the floors above the street, tiled vertically. Two masses with a gap
 * between them: at 47 m the frame is a facade, and a facade with no gap and no
 * glass is one value, which is a slab. The gap carries the sky, the recesses
 * carry K0, the glass carries L3 and the sills L4.
 */
function plateStreetFloor(ctx, w) {
  const rnd = mulberry32(71);
  rect(ctx, 0, 0, w, H, V.S0);

  // The gap: sky between two masses, with one S1 band at its foot.
  rect(ctx, 0.46 * w, 0, 0.12 * w, H, V.S0);
  rect(ctx, 0.46 * w, H * 0.62, 0.12 * w, 4, V.S1);

  // Left mass and right mass, one value each, with a rim on the gap side.
  rect(ctx, 0, 0, 0.46 * w, H, V.K1);
  rect(ctx, 0.58 * w, 0, 0.42 * w, H, V.K1);
  rim(ctx, 0.46 * w, 0, 0.46 * w, H, N.magenta, 3);
  rim(ctx, 0.58 * w, 0, 0.58 * w, H, N.cyan, 3);

  const floor = H * 0.32;
  for (let i = 0; i <= 3; i += 1) {
    const fy = i * floor;
    rect(ctx, 0, fy - 3, w, 5, V.K0);
    rect(ctx, 0, fy + 2, w, 3, V.L4);
  }

  // Floors read as bands, never as panes: one shadow groove per storey across
  // the whole mass, a sill under it, and a single lit strip where the glass
  // catches the sky. A grid of window rectangles on a mass is what makes a
  // facade read as translucent glass laid over glass.
  for (const [x0, x1] of [
    [0, 0.46],
    [0.58, 1]
  ]) {
    for (let i = 0; i < 3; i += 1) {
      const by = i * floor + floor * 0.3;
      const bh = floor * 0.34;
      rect(ctx, x0 * w, by, (x1 - x0) * w, bh, V.K0);
      rect(ctx, x0 * w, by + 4, (x1 - x0) * w, 9, V.L3);
      rect(ctx, x0 * w, by + bh - 7, (x1 - x0) * w, 7, V.L4);
    }
    const jx = ((x0 + x1) / 2) * w;
    rect(ctx, jx - 7, 0, 14, H, V.K0);
    rim(ctx, jx + 7, 0, jx + 7, H, N.cyan, 1);
  }

  // A fire escape crossing the left mass: one diagonal, the scale anchor.
  for (let i = 0; i < 3; i += 1) {
    const fy = H * 0.12 + i * floor;
    rect(ctx, 0.06 * w, fy, 0.26 * w, 10, V.K0);
    line(ctx, 0.32 * w - 10, fy + 10, 0.32 * w + 70, fy - 70, V.K0, 9);
  }

  // One ledge and one pipe.
  rect(ctx, 0, H * 0.66, w, 9, V.K0);
  rect(ctx, 0, H * 0.66 + 9, w, 8, V.L4);
  rect(ctx, 0.9 * w, 0, 10, H, V.K0);
  rim(ctx, 0.9 * w + 10, 0, 0.9 * w + 10, H, N.cyan, 2);
}

/**
 * L6b — the landing set. At street level there is no skyline: the frame is two
 * canyon masses running off all four edges, with the sky as a strip at the top
 * between them, and a near-black road with pools. The road is darker than the
 * buildings, because the ground is the closest thing in frame.
 */
function plateStreet(ctx, w) {
  const wallX = 0.56 * w;
  const leftX = 0.22 * w;
  const skyFloor = 0.19 * H;

  // Two masses to every edge; the sky is a strip at the top, never a horizon.
  rect(ctx, 0, 0, w, H, V.K1);
  rect(ctx, leftX, 0, wallX - leftX, skyFloor, V.S0);
  rect(ctx, leftX, skyFloor - 0.03 * H, wallX - leftX, 0.03 * H, V.S1);
  rim(ctx, leftX, 0, leftX, skyFloor, N.magenta, 2);
  rim(ctx, wallX, 0, wallX, skyFloor, N.cyan, 2);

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
  rect(ctx, wallX, 0.7 * H, w - wallX, H, V.K0);
  rim(ctx, wallX, 0.03 * H, wallX, 0.7 * H, N.cyan, 3);
  rect(ctx, wallX, 0, w - wallX, 0.035 * H, V.K0);

  for (const [rx, ry, rw, rh] of [
    [0.62, 0.07, 0.18, 0.12],
    [0.62, 0.24, 0.18, 0.12]
  ]) {
    rect(ctx, rx * w, ry * H, rw * w, rh * H, V.K0);
    rect(ctx, rx * w, (ry + rh) * H - 4, rw * w, 4, V.L4);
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

/* ------------------------------------------------------------------ export */

const PLATES = {
  sky: (ctx, w) => plateSky(ctx, w),
  far: plateFar,
  mega: plateMega,
  mid: plateMid,
  near: plateNear,
  "street-floor": plateStreetFloor,
  street: plateStreet,
  fg: plateForeground,
  under: plateUnder
};

async function paint(id) {
  const plate = PLATES[id];
  if (!plate) throw new Error(`no plate ${id}`);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  plate(ctx, W, H);
  return { id, png: canvas.toDataURL("image/png"), webp: canvas.toDataURL("image/webp", 0.95) };
}

window.__paintAll = async () => {
  await document.fonts.load("700 40px CP");
  await document.fonts.ready;
  const out = [];
  for (const id of Object.keys(PLATES)) out.push(await paint(id));
  return out;
};

window.__plateSize = { W, H };
