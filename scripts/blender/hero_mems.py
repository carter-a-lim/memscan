"""Hero 1 — MEMS, 620 m. The megacorp blade at the centre of the plaza.

The old MEMS was a stack of fat slabs — 310 m across at the base, four times
the 60 m headquarters footprint the plaza was measured for — so at every
station it read as a block, not a tower. This build is the grammar's other
corporate type, the spire: a slender shaft, three deep setbacks, a lit crown
of masts, and a wall carried by full-height fins.

The silhouette, in the order the eye reads it:

  * a 112 m fortress podium with a 54 m gate through the lower 84 m, its legs
    standing proud of the plaza face, the entrance screen glowing inside it;
  * four shaft volumes at 84 / 72 / 60 / 48 m, each stepping back 6 m per side
    and 1.5-2 m sideways, so the profile is a blade with three notches;
  * full-height fins on all four faces (14 / 14 / 12 / 12), tapering from
    3.0 m at the base to 2.1 m at the crown, plus a turned corner bastion at
    each corner and a neon edge line at every corner;
  * banding that changes at every setback, as the brief asks: 15.2 m floor
    bands low, 11.4 m alternating bands mid, sodium floor lines at 22.8 m
    high, and a ribbed neck under the crown;
  * the exposed lift core as a stepped spine on +X, the flank the descent's
    camera rides, with gantry collars and lit lift slots;
  * four glowing boards on the plaza-facing (-Y) face — inside the gate, over
    it, and two higher up — each with a dark frame and content blocks;
  * a 72 m crown: an overhanging lit ring, three stepped decks, one tall mast
    and four shorter ones, dishes, diagonal anchors and red markers.

Everything is planar quads, four ramp slots, no UVs and no smoothing. Fins,
bands, neon edges and screens are zero-thickness plates with their outward
normal authored explicitly: at the distances the descent sees a hero they are
lines, and a plate costs a third of a box's triangles. Massing stays boxes so
the silhouette is solid from every angle.

Re-run: blender -b --python scripts/blender/hero_mems.py -- --height 620
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402
from mathutils import Vector  # noqa: E402

SLUG = "hero-mems"
NAME = "MEMS"

SPEC = {
    "height": 620.0,        # metres to the tip of the main mast
    "podium_h": 36.0,
    "setbacks": 3,
    "crown": "mast_cluster",
    "family": "L4",
    "seed": 11,
}

# Every dimension is a ratio of the height, so --height keeps the tower
# slender instead of fattening it. At 620 m the comments give the metres.
R = 620.0
TIER_Z = (0.403, 0.652, 0.839, 0.884)       # 250, 404, 520, 548 m
SHELF = (0.0677, 0.0581, 0.0710, 0.0387)     # 42, 36, 44, 24 half-width X
DEPTH = (0.0581, 0.0484, 0.0548, 0.0315)     # 36, 30, 34, 19.5 half-depth Y
OFF_X = (0.0, 5.0, 10.0, -6.0)               # the plan drifts at each setback
OFF_Y = (0.0, -3.0, -9.0, -5.0)
PODIUM_W = 0.0903                            # 56 half-width
PODIUM_D = 0.0790                            # 49 half-depth
GATE_H = 0.1355                              # 84 m


def _plate(s, pts, mat, outward):
    """One flat quad with its normal facing `outward`; the cheap face unit."""
    p = [Vector(v) for v in pts]
    n = (p[1] - p[0]).cross(p[2] - p[0])
    if n.length < 1e-9:
        return
    if n.dot(Vector(outward)) < 0.0:
        p = [p[0], p[3], p[2], p[1]]
    base = len(s.verts)
    s.verts.extend((v.x, v.y, v.z) for v in p)
    s.faces.append((base, base + 1, base + 2, base + 3))
    s.mats.append(kit.SLOTS.index(mat))
    s.plates += 1


def wedge(s, center, bottom, top, z0, z1, mat="L3"):
    """A battered block: a rectangular frustum, the same 12 triangles as a box.

    Used for the podium wings, where the outer face leans in as it rises so the
    base reads as fortification rather than another box.
    """
    cx, cy = center
    bx, by = bottom[0] / 2, bottom[1] / 2
    tx, ty = top[0] / 2, top[1] / 2
    base = len(s.verts)
    s.verts.extend([
        (cx - bx, cy - by, z0), (cx + bx, cy - by, z0), (cx + bx, cy + by, z0), (cx - bx, cy + by, z0),
        (cx - tx, cy - ty, z1), (cx + tx, cy - ty, z1), (cx + tx, cy + ty, z1), (cx - tx, cy + ty, z1),
    ])
    for q in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 4, 7, 3), (1, 2, 6, 5), (0, 1, 5, 4), (3, 7, 6, 2)):
        s.faces.append(tuple(base + i for i in q))
        s.mats.append(kit.SLOTS.index(mat))
    s.boxes += 1


def band(s, side, a0, a1, z0, z1, wall, out, mat):
    """A horizontal ledge line on one face, proud of the wall by `out`."""
    if side == "-y":
        _plate(s, [(a0, wall - out, z0), (a1, wall - out, z0),
                   (a1, wall - out, z1), (a0, wall - out, z1)], mat, (0, -1, 0))
    elif side == "+y":
        _plate(s, [(a0, wall + out, z0), (a1, wall + out, z0),
                   (a1, wall + out, z1), (a0, wall + out, z1)], mat, (0, 1, 0))
    elif side == "+x":
        _plate(s, [(wall + out, a0, z0), (wall + out, a1, z0),
                   (wall + out, a1, z1), (wall + out, a0, z1)], mat, (1, 0, 0))
    else:
        _plate(s, [(wall - out, a0, z0), (wall - out, a1, z0),
                   (wall - out, a1, z1), (wall - out, a0, z1)], mat, (-1, 0, 0))


def fin(s, side, wall, c, z0, z1, w0, w1, depth, mat):
    """A vertical fin as an open channel: tip and two side faces.

    Its back is the wall itself, so it is closed where it meets the facade and
    costs three quads instead of a box's twelve triangles.
    """
    if side in ("-y", "+y"):
        tip = wall - depth if side == "-y" else wall + depth
        outward = -1.0 if side == "-y" else 1.0
        _plate(s, [(c - w0 / 2, tip, z0), (c + w0 / 2, tip, z0),
                   (c + w1 / 2, tip, z1), (c - w1 / 2, tip, z1)], mat, (0, outward, 0))
        for sx in (-1.0, 1.0):
            _plate(s, [(c + sx * w0 / 2, wall, z0), (c + sx * w0 / 2, tip, z0),
                       (c + sx * w1 / 2, tip, z1), (c + sx * w1 / 2, wall, z1)],
                   mat, (sx, 0, 0))
    else:
        tip = wall + depth if side == "+x" else wall - depth
        outward = 1.0 if side == "+x" else -1.0
        _plate(s, [(tip, c - w0 / 2, z0), (tip, c + w0 / 2, z0),
                   (tip, c + w1 / 2, z1), (tip, c - w1 / 2, z1)], mat, (outward, 0, 0))
        for sy in (-1.0, 1.0):
            _plate(s, [(wall, c + sy * w0 / 2, z0), (wall, c + sy * w0 / 2, z1),
                       (tip, c + sy * w1 / 2, z1), (tip, c + sy * w1 / 2, z0)],
                   mat, (0, sy, 0))


def corner_neon(s, i, cx, cy, hw, hd, z0, z1):
    """A lit edge at each corner: the vertical line the city reads first."""
    for sx in (-1.0, 1.0):
        _plate(s, [(cx + sx * (hw - 1.4), cy - hd - 0.52, z0 + 1.0),
                   (cx + sx * (hw - 1.4) + 1.4, cy - hd - 0.52, z0 + 1.0),
                   (cx + sx * (hw - 1.4) + 1.4, cy - hd - 0.52, z1 - 1.0),
                   (cx + sx * (hw - 1.4), cy - hd - 0.52, z1 - 1.0)], "LIT", (0, -1, 0))
    for sy in (-1.0, 1.0):
        _plate(s, [(cx + hw + 0.52, cy + sy * (hd - 1.4), z0 + 1.0),
                   (cx + hw + 0.52, cy + sy * (hd - 1.4) + 1.4, z0 + 1.0),
                   (cx + hw + 0.52, cy + sy * (hd - 1.4) + 1.4, z1 - 1.0),
                   (cx + hw + 0.52, cy + sy * (hd - 1.4), z1 - 1.0)], "LIT", (1, 0, 0))


def screen(s, wall, cx, z0, z1, width, rng, blocks=3, mat="LIT"):
    """A framed glowing board on the -Y face.

    The board itself is the emitter, with dark content blocks over it: at the
    distances the site sees a hero a sodium field with a few dark rectangles
    reads as a screen, where a dark panel with thin lit lines reads as a
    ladder. The copy is HTML in the site, so no lettering is modelled.
    """
    hw = width / 2
    _plate(s, [(cx - hw + 1.2, wall - 0.52, z0 + 1.2), (cx + hw - 1.2, wall - 0.52, z0 + 1.2),
               (cx + hw - 1.2, wall - 0.52, z1 - 1.2), (cx - hw + 1.2, wall - 0.52, z1 - 1.2)],
           mat, (0, -1, 0))
    rail = 2.6
    s.box((cx - hw - rail / 2, wall - 1.3, (z0 + z1) / 2), (rail, 2.6, z1 - z0 + rail * 2), "L3")
    s.box((cx + hw + rail / 2, wall - 1.3, (z0 + z1) / 2), (rail, 2.6, z1 - z0 + rail * 2), "L3")
    s.box((cx, wall - 1.3, z1 + rail / 2), (width + rail * 2, 2.6, rail), "L3")
    s.box((cx, wall - 1.3, z0 - rail / 2), (width + rail * 2, 2.6, rail), "L3")
    # Dark content: one full-width band, then two shorter blocks.
    _plate(s, [(cx - hw + 1.4, wall - 0.78, z1 - (z1 - z0) * 0.36),
               (cx + hw - 1.4, wall - 0.78, z1 - (z1 - z0) * 0.36),
               (cx + hw - 1.4, wall - 0.78, z1 - (z1 - z0) * 0.30),
               (cx - hw + 1.4, wall - 0.78, z1 - (z1 - z0) * 0.30)], "L3", (0, -1, 0))
    for k in range(blocks):
        zw = (z1 - z0) * (0.08 + rng.random() * 0.10)
        zz = z0 + (z1 - z0) * (0.12 + rng.random() * 0.62)
        ww = width * (0.22 + rng.random() * 0.52)
        xx = cx + (rng.random() - 0.5) * (width - ww - 2.0)
        _plate(s, [(xx - ww / 2, wall - 0.80, zz), (xx + ww / 2, wall - 0.80, zz),
                   (xx + ww / 2, wall - 0.80, zz + zw), (xx - ww / 2, wall - 0.80, zz + zw)],
               "L3", (0, -1, 0))
    for sx in (-1.0, 1.0):
        _plate(s, [(cx + sx * (hw - 1.8), wall - 0.84, z0 + 2.0),
                   (cx + sx * (hw - 1.8) + 0.8, wall - 0.84, z0 + 2.0),
                   (cx + sx * (hw - 1.8) + 0.8, wall - 0.84, z1 - 2.0),
                   (cx + sx * (hw - 1.8), wall - 0.84, z1 - 2.0)], "L3", (0, -1, 0))


def box_mast(s, x, y, z0, z1, base, mat, mark=True):
    """A three-step antenna mast, lighter than the kit's five-step one."""
    steps = 3
    for i in range(steps):
        t0 = z0 + (z1 - z0) * i / steps
        t1 = z0 + (z1 - z0) * (i + 1) / steps
        w = base * (1.0 - 0.72 * i / steps)
        s.box((x, y, (t0 + t1) / 2), (w, w, t1 - t0), mat)
    if mark:
        s.box((x, y, z1 + 1.0), (1.8, 1.8, 2.0), "RED")


def podium(s, h, ph, fam, dark, rng):
    pw, pd = PODIUM_W * h, PODIUM_D * h
    base_h = 0.0097 * h
    gate = GATE_H * h
    s.box((0, 0, base_h / 2), (2 * pw, 2 * pd, base_h), dark)
    s.box((0, 0, (base_h + ph) / 2), (2 * pw * 0.94, 2 * pd * 0.94, ph - base_h), fam)

    # Wings: a fortress base that projects past the shaft on the two faces the
    # camera sees, with battered outer faces and a lit cap line.
    for sx in (-1.0, 1.0):
        wx = sx * 59.0 * (h / R)
        wedge(s, (wx, -42.0 * (h / R)), (34, 26), (22, 14), 0, 54.0 * (h / R), fam)
        s.box((wx, -42.0 * (h / R), 55.5 * (h / R)), (24.0, 16.0, 3.0), dark)
        _plate(s, [(wx - 11.0, -42.0 * (h / R) - 8.4, 54.2 * (h / R)),
                   (wx + 11.0, -42.0 * (h / R) - 8.4, 54.2 * (h / R)),
                   (wx + 11.0, -42.0 * (h / R) - 8.4, 55.8 * (h / R)),
                   (wx - 11.0, -42.0 * (h / R) - 8.4, 55.8 * (h / R))], "LIT", (0, -1, 0))
    wx = 59.0 * (h / R)
    wedge(s, (wx, 2.0 * (h / R)), (34, 66), (22, 46), 0, 54.0 * (h / R), fam)
    s.box((wx, 2.0 * (h / R), 55.5 * (h / R)), (24.0, 48.0, 3.0), dark)
    _plate(s, [(wx + 11.6, 2.0 * (h / R) - 22.0, 54.2 * (h / R)),
               (wx + 11.6, 2.0 * (h / R) + 22.0, 54.2 * (h / R)),
               (wx + 11.6, 2.0 * (h / R) + 22.0, 55.8 * (h / R)),
               (wx + 11.6, 2.0 * (h / R) - 22.0, 55.8 * (h / R))], "LIT", (1, 0, 0))

    # The gate: two legs through the podium and 48 m of shaft, a lintel, and
    # a dark plane inside so the opening is a void rather than a painted door.
    s.box((0, -pd * 0.94 + 0.4, gate * 0.5), (0.50 * pw * 2, 1.6, gate), dark)
    for sx in (-1.0, 1.0):
        s.box((sx * pw * 0.48, -pd * 0.94 + 0.4, gate * 0.5), (10.0 * (h / R), 9.0 * (h / R), gate), fam)
    s.box((0, -pd * 0.94 + 0.4, gate + 5.0 * (h / R)), (0.76 * pw * 2, 9.0 * (h / R), 10.0 * (h / R)), fam)

    # The gate's lintel carries the wide board the plaza reads first.
    screen(s, -pd * 0.94 + 0.4 - 4.5, 0, ph * 2.34, ph * 2.56, 56.0 * (h / R), rng, blocks=2)

    # The gate legs carry their own lit service slots at street scale.
    for sx in (-1.0, 1.0):
        for k in range(3):
            z = 14.0 + k * 18.0
            _plate(s, [(sx * pw * 0.48 - 4.0, -pd * 0.94 - 4.55, z),
                       (sx * pw * 0.48 + 4.0, -pd * 0.94 - 4.55, z),
                       (sx * pw * 0.48 + 4.0, -pd * 0.94 - 4.55, z + 1.8),
                       (sx * pw * 0.48 - 4.0, -pd * 0.94 - 4.55, z + 1.8)], "LIT", (0, -1, 0))

    # The lobby door at street level, under the gate screen.
    _plate(s, [(-9.0 * (h / R), -pd * 0.94 - 1.45, 0.5),
               (9.0 * (h / R), -pd * 0.94 - 1.45, 0.5),
               (9.0 * (h / R), -pd * 0.94 - 1.45, 12.0 * (h / R)),
               (-9.0 * (h / R), -pd * 0.94 - 1.45, 12.0 * (h / R))], "LIT", (0, -1, 0))

    # Steps down to the plaza, each a real box so the base reads at 2 m.
    for i in range(3):
        z = (base_h - i * base_h * 0.24) / 2
        s.box((0, -pd * 0.94 - 3.0 - i * 3.4, z),
              (0.82 * pw * 2 + i * 4.0, 3.4, base_h - i * base_h * 0.24), dark)

    # Cornice, shopfront line, and the plaza-facing screen inside the gate.
    s.ring(-pw * 0.94, pw * 0.94, -pd * 0.94, pd * 0.94, ph - 2.6, 2.6, 1.8, dark)
    _plate(s, [(-pw * 0.86, -pd * 0.955, ph * 0.14), (pw * 0.86, -pd * 0.955, ph * 0.14),
               (pw * 0.86, -pd * 0.955, ph * 0.14 + 2.4), (-pw * 0.86, -pd * 0.955, ph * 0.14 + 2.4)],
           "LIT", (0, -1, 0))
    _plate(s, [(pw * 0.955, -pd * 0.72, ph * 0.14), (pw * 0.955, pd * 0.72, ph * 0.14),
               (pw * 0.955, pd * 0.72, ph * 0.14 + 2.0), (pw * 0.955, -pd * 0.72, ph * 0.14 + 2.0)],
           "LIT", (1, 0, 0))
    screen(s, -pd * 0.94 - 0.9, 0, ph * 0.36, ph * 0.92, 0.28 * 2 * pw, rng, blocks=2)

    # Light columns, bollards and a checkpoint on the south approach.
    for sx in (-1.0, 1.0):
        for k in (0.42,):
            x = sx * pw * k
            s.box((x, -pd * 0.94 - 11.0, ph * 0.31), (1.5, 1.5, ph * 0.62), dark)
            s.box((x, -pd * 0.94 - 11.0, ph * 0.62 + 0.9), (1.9, 1.9, 1.8), "LIT")
    for x in (-0.42 * pw, -0.20 * pw, 0.20 * pw, 0.42 * pw):
        s.box((x, -pd * 0.94 - 18.0, 1.6), (1.6, 1.6, 3.2), dark)
        s.box((x, -pd * 0.94 - 18.0, 3.35), (1.9, 1.9, 0.35), "RED")
    s.box((-pw * 0.64, -pd * 0.94 - 26.0, 2.8), (2.4, 2.4, 5.6), dark)
    s.box((pw * 0.64, -pd * 0.94 - 26.0, 2.8), (2.4, 2.4, 5.6), dark)
    s.box((0, -pd * 0.94 - 26.0, 4.6), (0.90 * pw * 2, 1.0, 0.7), "LIT")

    # Podium-side service: a duct run and a louvre bank on the +X flank.
    s.box((pw * 0.94 + 1.6, pd * 0.30, ph * 0.30), (3.2, 4.0, ph * 0.46), dark)
    s.box((pw * 0.94 + 1.6, pd * 0.30, ph * 0.57), (4.2, 5.0, 3.2), dark)
    for i in range(4):
        band(s, "+x", pd * 0.02 + i * 5.2, pd * 0.02 + i * 5.2 + 3.4, ph * 0.08,
             ph * 0.16, pw * 0.94, 0.45, dark)


def shaft(s, h, ph, fam, dark, rng):
    """The four stepped volumes, their corner bastions and their wall rhythm."""
    zs = [0.061 * h] + [TIER_Z[i] * h for i in range(4)]
    zs[0] = ph
    widths = [SHELF[i] * h for i in range(4)]
    depths = [DEPTH[i] * h for i in range(4)]
    spacing = (15.2, 11.4, 22.8, 0.0)
    lit_every = (3, 3, 1, 0)

    for i in range(4):
        z0, z1 = zs[i], zs[i + 1]
        w, d = widths[i], depths[i]
        cx, cy = OFF_X[i] * (h / R), OFF_Y[i] * (h / R)
        s.box((cx, cy, (z0 + z1) / 2), (2 * w, 2 * d, z1 - z0), fam)

        # Corner bastions: a 12 m square turned 45 degrees on each corner.
        # They carry a serrated corner line through every setback.
        for sx in (-1.0, 1.0):
            for sy in (-1.0, 1.0):
                s.box_rot((cx + sx * w, cy + sy * d, (z0 + z1) / 2),
                          (14.0 * (h / R), 14.0 * (h / R), z1 - z0), 45.0, dark)

        corner_neon(s, i, cx, cy, w, d, z0, z1)

        # Setbacks: the second one cantilevers instead of stepping in. Its
        # shadow reveal is a dark fascia under the T3 lip; the third carries
        # the big collar; the first is the ordinary 4.5 m terrace.
        if i < 3:
            if i == 1:
                nw, nd = widths[2], depths[2]
                ncx, ncy = OFF_X[2] * (h / R), OFF_Y[2] * (h / R)
                s.ring(ncx - nw - 0.8, ncx + nw + 0.8, ncy - nd - 0.8, ncy + nd + 0.8,
                       z1, 2.6, 1.0, dark)
                _plate(s, [(ncx - nw - 1.4, ncy - nd - 2.0, z1 - 0.2),
                           (ncx + nw + 1.4, ncy - nd - 2.0, z1 - 0.2),
                           (ncx + nw + 1.4, ncy - nd - 2.0, z1 + 0.6),
                           (ncx - nw - 1.4, ncy - nd - 2.0, z1 + 0.6)], "LIT", (0, -1, 0))
                _plate(s, [(ncx + nw + 2.0, ncy - nd - 1.4, z1 - 0.2),
                           (ncx + nw + 2.0, ncy + nd + 1.4, z1 - 0.2),
                           (ncx + nw + 2.0, ncy + nd + 1.4, z1 + 0.6),
                           (ncx + nw + 2.0, ncy - nd - 1.4, z1 + 0.6)], "LIT", (1, 0, 0))
            else:
                reach = 9.0 if i == 2 else 4.5
                thick = 3.6 if i == 2 else 2.8
                s.ring(-w - reach + cx, w + reach + cx, -d - reach + cy, d + reach + cy,
                       z1 - thick, thick, 1.8, dark)
                _plate(s, [(-w - reach - 0.7 + cx, -d - reach - 1.5 + cy, z1 - 0.2),
                           (w + reach + 0.7 + cx, -d - reach - 1.5 + cy, z1 - 0.2),
                           (w + reach + 0.7 + cx, -d - reach - 1.5 + cy, z1 + 0.55),
                           (-w - reach - 0.7 + cx, -d - reach - 1.5 + cy, z1 + 0.55)], "LIT", (0, -1, 0))
                _plate(s, [(w + reach + 1.5 + cx, -d - reach - 0.7 + cy, z1 - 0.2),
                           (w + reach + 1.5 + cx, d + reach + 0.7 + cy, z1 - 0.2),
                           (w + reach + 1.5 + cx, d + reach + 0.7 + cy, z1 + 0.55),
                           (w + reach + 1.5 + cx, -d - reach - 0.7 + cy, z1 + 0.55)], "LIT", (1, 0, 0))

        # Fins: the full-height vertical read. Front and camera flank carry
        # most of them; the far two faces carry a pair each for the silhouette.
        w0 = (4.0 if i == 0 else 3.6 if i == 1 else 3.2 if i == 2 else 2.8) * (h / R)
        w1 = w0 * 0.66
        depth = (4.2, 3.9, 3.5, 3.0)[i] * (h / R)
        front = {
            0: (-40.0, -33.0, -26.0, 26.0, 33.0, 40.0),
            1: (-31.0, -22.0, 22.0, 31.0),
            2: (-34.0, -26.0, -16.0, 16.0, 26.0, 34.0),
            3: (-19.0, -9.0, 9.0, 19.0),
        }[i]
        flank = {
            0: (-30.0, -15.0, 15.0, 30.0),
            1: (-25.0, -13.0, 13.0, 25.0),
            2: (-30.0, -19.0, 19.0, 30.0),
            3: (-15.0, -7.0, 7.0, 15.0),
        }[i]
        for c in front:
            fin(s, "-y", cy - d, cx + c * (h / R), z0 + 1.0, z1 - 1.0, w0, w1, depth, dark)
        for c in flank:
            fin(s, "+x", cx + w, cy + c * (h / R), z0 + 1.0, z1 - 1.0, w0, w1, depth, dark)
        for c in (-17.0, 17.0):
            fin(s, "-x", cx - w, cy + c * (h / R), z0 + 1.0, z1 - 1.0, w0, w1, depth, dark)
        for c in (-17.0, 17.0):
            fin(s, "+y", cy + d, cx + c * (h / R), z0 + 1.0, z1 - 1.0, w0, w1, depth, dark)

        # The wall rhythm the site shader does not draw for heroes.
        if spacing[i] > 0:
            every = spacing[i] * (h / R)
            n = max(1, int((z1 - z0 - 8.0) / every))
            for k in range(n):
                z = z0 + 6.0 + (z1 - z0 - 12.0) * (k + 0.5) / n
                mat = "LIT" if (k % lit_every[i] == 0) else dark
                th = 1.8 if mat == "LIT" else 1.05
                band(s, "-y", cx - w + 1.0, cx + w - 1.0, z, z + th, cy - d, 0.62, mat)
                band(s, "+x", cy - d + 1.0, cy + d - 1.0, z, z + th, cx + w, 0.62, mat)
                if mat == "LIT":
                    band(s, "-y", cx - w + 1.0, cx + w - 1.0, z + 2.2, z + 2.9,
                         cy - d, 0.48, dark)
                if i == 2:
                    band(s, "-y", cx - w + 1.0, cx + w - 1.0, z + 2.0, z + 2.6,
                         cy - d, 0.50, dark)
                    band(s, "+x", cy - d + 1.0, cy + d - 1.0, z + 2.0, z + 2.6,
                         cx + w, 0.50, dark)
        else:
            for c in (-14.0, 0.0, 14.0):
                _plate(s, [(cx + c - 0.6, cy - d - 0.7, z0 + 2),
                           (cx + c + 0.6, cy - d - 0.7, z0 + 2),
                           (cx + c + 0.6, cy - d - 0.7, z1 - 2),
                           (cx + c - 0.6, cy - d - 0.7, z1 - 2)], "LIT", (0, -1, 0))
            for c in (-10.0, 0.0, 10.0):
                _plate(s, [(cx + w + 0.7, cy + c - 0.6, z0 + 2),
                           (cx + w + 0.7, cy + c + 0.6, z0 + 2),
                           (cx + w + 0.7, cy + c + 0.6, z1 - 2),
                           (cx + w + 0.7, cy + c - 0.6, z1 - 2)], "LIT", (1, 0, 0))
    # Recessed service bays on the +X flank, between the flank fins.
    for i, yc, hw in ((0, 22.0, 4.0), (1, 19.0, 3.6)):
        w, d = widths[i], depths[i]
        cx, cy = OFF_X[i] * (h / R), OFF_Y[i] * (h / R)
        z0, z1 = zs[i] + 8.0, zs[i + 1] - 8.0
        face = cx + w
        yy = cy + yc * (h / R)
        hh = hw * (h / R)
        _plate(s, [(face + 0.18, yy - hh, z0), (face + 0.18, yy + hh, z0),
                   (face + 0.18, yy + hh, z1), (face + 0.18, yy - hh, z1)],
               dark, (1, 0, 0))
        for sgn in (-1.0, 1.0):
            _plate(s, [(face + 0.26, yy + sgn * hh - 0.4, z0),
                       (face + 0.26, yy + sgn * hh + 0.4, z0),
                       (face + 0.26, yy + sgn * hh + 0.4, z1),
                       (face + 0.26, yy + sgn * hh - 0.4, z1)], "LIT", (1, 0, 0))
        s.box((face + 0.9, yy - hh + 0.6, (z0 + z1) / 2),
              (1.8, 1.8, z1 - z0 - 2.0), dark)

    # Two pipe runs up the +X flank, with lit slots.
    for i, yc in ((0, -22.0), (1, -19.0)):
        w, d = widths[i], depths[i]
        cx, cy = OFF_X[i] * (h / R), OFF_Y[i] * (h / R)
        z0, z1 = zs[i] + 4.0, zs[i + 1] - 4.0
        yy = cy + yc * (h / R)
        s.box((cx + w + 1.2, yy, (z0 + z1) / 2), (2.4, 2.4, z1 - z0), dark)
        for k in range(4):
            z = z0 + (z1 - z0) * (k + 0.6) / 4
            _plate(s, [(cx + w + 2.45, yy - 0.7, z - 2.0),
                       (cx + w + 2.45, yy + 0.7, z - 2.0),
                       (cx + w + 2.45, yy + 0.7, z - 0.4),
                       (cx + w + 2.45, yy - 0.7, z - 0.4)], "LIT", (1, 0, 0))

    # Greeble cluster in the lower front bay, clear of the boards and bands.
    w1, d1 = widths[0], depths[0]
    for (gx, gz, gsx, gsy, gsz) in ((-10.0, 168.0, 6.0, 4.0, 12.0),
                                     (12.0, 196.0, 5.0, 3.0, 8.0),
                                     (-18.0, 214.0, 4.0, 3.0, 10.0)):
        s.box((gx * (h / R), -d1 - 1.6 * (h / R), gz * (h / R)),
              (gsx * (h / R), gsy * (h / R), gsz * (h / R)), dark)
    _plate(s, [(-13.0 * (h / R), -d1 - 3.7 * (h / R), 220.0 * (h / R)),
               (-7.0 * (h / R), -d1 - 3.7 * (h / R), 220.0 * (h / R)),
               (-7.0 * (h / R), -d1 - 3.7 * (h / R), 221.4 * (h / R)),
               (-13.0 * (h / R), -d1 - 3.7 * (h / R), 221.4 * (h / R))], "LIT", (0, -1, 0))

    return zs, widths, depths


def core(s, h, zs, widths, depths, dark):
    """The exposed lift core: a lit spine stepping in with every setback."""
    for i in range(4):
        z0, z1 = zs[i] + 2.0, zs[i + 1] - 2.0
        w, d = widths[i], depths[i]
        cx, cy = OFF_X[i] * (h / R), OFF_Y[i] * (h / R)
        depth = (14.0, 13.0, 12.0, 11.0)[i] * (h / R)
        wy = (17.0, 16.0, 14.0, 12.0)[i] * (h / R)
        face = cx + w
        ccx = face + depth / 2
        s.box((ccx, cy, (z0 + z1) / 2), (depth, wy, z1 - z0), dark)
        n = max(1, int((z1 - z0) / (40.0 * h / R)))
        for k in range(1, n):
            z = z0 + (z1 - z0) * k / n
            s.box((ccx, cy, z), (depth + 3.0, wy + 2.2, 1.0), "L3")
            _plate(s, [(face + depth + 0.06, cy - wy * 0.24, z - 3.2),
                       (face + depth + 0.06, cy + wy * 0.24, z - 3.2),
                       (face + depth + 0.06, cy + wy * 0.24, z - 1.6),
                       (face + depth + 0.06, cy - wy * 0.24, z - 1.6)], "LIT", (1, 0, 0))
        for c in (-wy * 0.34, wy * 0.34):
            _plate(s, [(face + depth + 0.05, cy + c - 0.55, z0 + 2),
                       (face + depth + 0.05, cy + c + 0.55, z0 + 2),
                       (face + depth + 0.05, cy + c + 0.55, z1 - 2),
                       (face + depth + 0.05, cy + c - 0.55, z1 - 2)], "LIT", (1, 0, 0))
        _plate(s, [(face + depth + 0.05, cy - wy / 2, z1 - 1.2),
                   (face + depth + 0.05, cy + wy / 2, z1 - 1.2),
                   (face + depth + 0.05, cy + wy / 2, z1 - 0.2),
                   (face + depth + 0.05, cy - wy / 2, z1 - 0.2)], "LIT", (1, 0, 0))


def terraces(s, h, zs, widths, depths, dark, rng):
    """Service kit and a landing pad, one per setback, so scale can be read."""
    w1, d1 = widths[0], depths[0]
    pad_x = w1 + 11.0 * (h / R)
    z = zs[1] + 2.8
    kit.helipad(s, pad_x, 0.0, z, 22.0 * (h / R), "L3")
    for sy in (-1.0, 1.0):
        s.beam((w1 + 1.0, sy * 7.0, z - 12.0), (pad_x + 7.0, sy * 15.0, z - 1.0),
               1.1, 1.1, dark)

    s.gantry("-y", -w1 * 0.55, w1 * 0.55, -d1, zs[1] - 7.0, 2.2, dark)
    w2, d2 = widths[1], depths[1]
    s.gantry("+x", -d2 * 0.55, d2 * 0.55, w2, zs[2] - 6.0, 2.0, dark)
    kit.service_kit(s, rng, -w2 + 3.0, w2 - 3.0, -d2, d2, zs[1] + 5.0, zs[2] - 8.0,
                    sides=("-y", "+x"), duct=True)


def screens(s, h, zs, widths, depths, rng):
    """Three boards above the gate, at three scales, plus a corner sign ladder."""
    w1, d1 = widths[0], depths[0]
    screen(s, OFF_Y[0] * (h / R) - d1, OFF_X[0] * (h / R), zs[0] + 0.34 * (zs[1] - zs[0]),
           zs[0] + 0.51 * (zs[1] - zs[0]), 42.0 * (h / R), rng, blocks=2)
    w2, d2 = widths[1], depths[1]
    screen(s, OFF_Y[1] * (h / R) - d2, OFF_X[1] * (h / R), zs[1] + 0.34 * (zs[2] - zs[1]),
           zs[1] + 0.52 * (zs[2] - zs[1]), 34.0 * (h / R), rng, blocks=2)
    w3, d3 = widths[2], depths[2]
    screen(s, OFF_Y[2] * (h / R) - d3, OFF_X[2] * (h / R), zs[2] + 0.22 * (zs[3] - zs[2]),
           zs[2] + 0.40 * (zs[3] - zs[2]), 22.0 * (h / R), rng, blocks=2)

    # A corner blade-sign ladder climbing the +X/-Y corner of the lower shaft.
    for i in range(4):
        z = 54.0 * (h / R) + i * 17.0 * (h / R)
        s.box((w1 - 1.0, -d1 - 3.0, z), (0.6, 5.4, 8.0), "L3")
        _plate(s, [(w1 - 1.0, -d1 - 5.75, z - 3.4), (w1 - 1.0, -d1 - 0.8, z - 3.4),
                   (w1 - 1.0, -d1 - 0.8, z + 3.4), (w1 - 1.0, -d1 - 5.75, z + 3.4)],
               "LIT", (1, 0, 0))

    # A second ladder on the far corner: the left face gets a vertical rhythm.
    for i in range(4):
        z = 54.0 * (h / R) + i * 17.0 * (h / R)
        s.box((-w1 + 9.0, -d1 - 3.0, z), (0.6, 5.4, 8.0), "L3")
        _plate(s, [(-w1 + 9.35, -d1 - 5.75, z - 3.4),
                   (-w1 + 9.35, -d1 - 0.8, z - 3.4),
                   (-w1 + 9.35, -d1 - 0.8, z + 3.4),
                   (-w1 + 9.35, -d1 - 5.75, z + 3.4)], "LIT", (1, 0, 0))


def crown(s, h, zs, widths, depths, fam, dark, rng):
    w4, d4 = widths[3], depths[3]
    zc = TIER_Z[3] * h

    # Asymmetric overhanging deck on a visible diagonal truss, with the
    # largest board hanging under it. The head is the read at 120 px.
    ccx, ccy = 8.0 * (h / R), -8.0 * (h / R)
    hx, hy = w4 + 26.0 * (h / R), d4 + 16.0 * (h / R)
    s.box((ccx, ccy, zc + 2.5), (2 * hx, 2 * hy, 5.0), fam)
    s.ring(ccx - hx - 1.0, ccx + hx + 1.0, ccy - hy - 1.0, ccy + hy + 1.0,
           zc + 4.0, 1.8, 1.2, "LIT")
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            px, py = ccx + sx * (hx - 2.0), ccy + sy * (hy - 2.0)
            s.box((px, py, zc + 10.0), (1.5, 1.5, 12.0), dark)
            s.box((px, py, zc + 16.5), (2.0, 2.0, 2.0), "RED")
    _plate(s, [(ccx - hx - 1.6, ccy - hy - 2.2, zc + 4.1),
               (ccx + hx + 1.6, ccy - hy - 2.2, zc + 4.1),
               (ccx + hx + 1.6, ccy - hy - 2.2, zc + 4.7),
               (ccx - hx - 1.6, ccy - hy - 2.2, zc + 4.7)], "LIT", (0, -1, 0))
    for by in (-22.0, 10.0):
        s.beam((18.0 * (h / R), by * (h / R), 521.0 * (h / R)),
               (ccx + hx - 2.0, by * (h / R), zc + 4.0), 1.4, 1.4, dark)
    for bx in (-20.0, 26.0):
        s.beam((bx * (h / R), -24.5 * (h / R), 521.0 * (h / R)),
               (bx * (h / R), ccy - hy + 2.0, zc + 4.0), 1.4, 1.4, dark)
    screen(s, ccy - hy - 1.0, ccx, zc - 9.0, zc + 3.0, 60.0 * (h / R), rng, blocks=2)
    s.box((0, 0, zc + 9.0), (2 * w4 * 1.06, 2 * d4 * 1.06, 6.0), dark)
    s.box((0, 0, zc + 16.0), (2 * w4 * 0.82, 2 * d4 * 0.82, 8.0), fam)
    s.box((0, 0, zc + 24.0), (2 * w4 * 0.55, 2 * d4 * 0.62, 8.0), dark)
    s.ring(-w4 * 0.58, w4 * 0.58, -d4 * 0.66, d4 * 0.66, zc + 24.5, 1.2, 1.0, "LIT")

    # Four red corner lights on the deck, the aviation read at night.
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            s.box((sx * (w4 + 10.0), sy * (d4 + 8.0), zc + 5.0),
                  (1.5, 1.5, 1.5), "RED")

    # The mast cluster: one tall central mast, four shorter ones, two dishes.
    base = zc + 27.0
    box_mast(s, 0, 0, base, h - 2.0, 7.2 * (h / R), fam)
    s.box((0, 0, base + (h - base) * 0.55), (12.0 * (h / R), 0.9, 0.9), dark)
    s.box((0, 0, base + (h - base) * 0.78), (8.0 * (h / R), 0.8, 0.8), dark)
    for fx, fy, top in ((-0.46, 0.30, 0.58), (0.50, 0.26, 0.82),
                        (-0.30, -0.40, 0.70), (0.40, -0.36, 0.75)):
        x, y = fx * w4, fy * d4
        box_mast(s, x, y, base - 2.0, zc + top * (h - zc), 3.8 * (h / R), dark)
        s.beam((x * 0.25, y * 0.25, base), (x, y, base + 7.0), 0.8, 0.8, dark)

    # One dish on the deck, tilted over the plaza: the cluster is not all masts.
    dx, dy, dz = 18.0 * (h / R), -17.0 * (h / R), zc + 9.5
    s.box((dx, dy, dz), (1.2, 1.2, 4.0), "L3")
    from mathutils import Matrix
    s.box((dx, dy, dz + 3.4), (9.0 * (h / R), 0.5, 6.0 * (h / R)), "L3",
          Matrix.Rotation(math.radians(34), 3, "X"))
    s.box((dx, dy - 2.4, dz + 4.4), (0.6, 2.4, 0.6), "LIT")

    # A lit cap under the mast base and four anchor beams to the ring.
    s.ring(-w4 * 0.26, w4 * 0.26, -d4 * 0.30, d4 * 0.30, zc + 27.2, 1.0, 0.8, "LIT")


def build(spec: dict):
    s = kit.Solid()
    s.plates = 0
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"
    ph = float(spec["podium_h"]) * (h / R)

    podium(s, h, ph, fam, dark, rng)
    zs, widths, depths = shaft(s, h, ph, fam, dark, rng)
    core(s, h, zs, widths, depths, dark)
    terraces(s, h, zs, widths, depths, dark, rng)
    screens(s, h, zs, widths, depths, rng)
    crown(s, h, zs, widths, depths, fam, dark, rng)
    return s


def main() -> None:
    root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
    spec = kit.resolve(SPEC, kit.options())
    solid = build(spec)
    out = os.path.join(root, "public", "models", f"{SLUG}.glb")
    counts = solid.counts()
    counts["plates"] = solid.plates
    counts["tris"] = len(solid.faces) * 2
    print("hero", NAME, spec, counts)
    print("built", kit.finish(solid, out, SLUG))


if __name__ == "__main__":
    main()
