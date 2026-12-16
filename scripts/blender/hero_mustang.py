"""Hero 3 — MUSTANG MACROS, 340 m. A fortified brutalist corporate block.

The plaza's hard mass. Everything about it is defensive: the plinth is battered
(the wall is widest at the street and leans inward as it rises), the mass is
chamfered so each corner is an armoured facet with a proud steel plate running
its height, concrete blast blades stand off the two faces the descent sees, and
the whole street level lights only at the security gate and the hangar apron.
Almost no glass: a band of narrow lit slits two thirds up is the entire window
schedule.

The crown is the silhouette: a boxy control block, a steel lattice mast, and a
helipad cantilevered off the roof on two deep brackets, so the skyline reads as
a fist with a pad on it rather than another tapered shaft.
"""

import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import kit  # noqa: E402

SLUG = "hero-mustang"
NAME = "MUSTANG MACROS"

SPEC = {
    "height": 340,
    "skirt_h": 46,
    "split_low": 170,
    "split_mid": 250,
    "pad": 40,
    "fins": 3,
    "family": "L3",
    "render": True,
    "preview": False,
    "samples": 24,
    "out": "",
}

# Sections, bottom to top: (z0, z1, w0, d0, w1, d1, chamfer). The skirt is the
# batter — 9 m of inset over 24 m of rise — and the chamfer is the armoured
# corner that runs all the way to the crown.

PAL = {
    "L3": "241733",
    "L4": "1A1F3C",
    "LIT": "FFC24A",
    "RED": "FF2A5A",
    "CYAN": "35E0E0",
    "PLUM": "3B1B3F",
    "INK": "05060F",
}


# -- geometry helpers -------------------------------------------------------


def volumes(spec):
    """Four chamfered sections; the crown keeps the last 40 m of the height."""
    h = float(spec["height"])
    skirt = float(spec["skirt_h"])
    z_low = min(float(spec["split_low"]), h - 94.0)
    z_mid = min(float(spec["split_mid"]), h - 54.0)
    roof = h - 40.0
    return (
        (6.0, skirt, 120.0, 100.0, 92.0, 74.0, 8.0),
        (skirt, z_low, 92.0, 74.0, 86.0, 68.0, 7.0),
        (z_low, z_mid, 82.0, 66.0, 78.0, 62.0, 6.0),
        (z_mid, roof, 72.0, 56.0, 66.0, 50.0, 5.0),
    )


def section(z, vols):
    for z0, z1, w0, d0, w1, d1, c in vols:
        if z0 <= z <= z1:
            t = 0.0 if z1 == z0 else (z - z0) / (z1 - z0)
            return w0 + (w1 - w0) * t, d0 + (d1 - d0) * t, c
    raise ValueError(f"no mass at z={z}")


def face_y(z, vols):
    return -section(z, vols)[1] * 0.5


def face_x(z, vols):
    return section(z, vols)[0] * 0.5


def octagon(x, y, z, w, d, c):
    hw, hd = w * 0.5, d * 0.5
    return [
        (x + hw, y - hd + c), (x + hw, y + hd - c), (x + hw - c, y + hd),
        (x - hw + c, y + hd), (x - hw, y + hd - c), (x - hw, y - hd + c),
        (x - hw + c, y - hd), (x + hw - c, y - hd),
    ]


def chamfered_prism(s, x, y, z0, z1, w0, d0, w1, d1, mat, chamfer, front=None):
    """A chamfered prism between two rectangular sections: the whole mass."""
    base = len(s.verts)
    slot = kit.SLOTS.index(mat)
    for pts, z in ((octagon(x, y, z0, w0, d0, chamfer), z0), (octagon(x, y, z1, w1, d1, chamfer), z1)):
        s.verts.extend((px, py, z) for px, py in pts)
    s.faces.append((base + 7, base + 6, base + 5, base + 4, base + 3, base + 2, base + 1, base + 0))
    s.mats.append(slot)
    s.faces.append(tuple(base + 8 + i for i in range(8)))
    s.mats.append(slot)
    for i in range(8):
        j = (i + 1) % 8
        s.faces.append((base + i, base + j, base + 8 + j, base + 8 + i))
        s.mats.append(kit.SLOTS.index(front) if (i == 6 and front) else slot)
    s.boxes += 1


def blade(s, side, along, vols, z0, z1, p0, p1, t0, t1, segs, mat):
    """A concrete blast blade: a tapered buttress projecting from a face."""
    dz = (z1 - z0) / segs
    for i in range(segs):
        a = (i + 0.5) / segs
        z = z0 + dz * (i + 0.5)
        p = p0 + (p1 - p0) * a
        t = t0 + (t1 - t0) * a
        if side == "-y":
            s.box((along, face_y(z, vols) - p * 0.5, z), (t, p, dz), mat)
        else:
            s.box((face_x(z, vols) + p * 0.5, along, z), (p, t, dz), mat)


def corner_plate(s, sx, sy, w, d, c, z0, z1, t, mat):
    """An armoured plate on one chamfered corner, proud of the facet."""
    hw, hd = w * 0.5, d * 0.5
    off = (t * 0.5 - 0.6) / math.sqrt(2.0)
    cx = sx * (hw - c * 0.5) + sx * off
    cy = sy * (hd - c * 0.5) + sy * off
    deg = 45.0 if sx * sy > 0 else -45.0
    s.box_rot((cx, cy, (z0 + z1) * 0.5), (t, c * math.sqrt(2.0) + 2.0, z1 - z0), deg, mat)


def corner_lamps(s, sx, sy, w, d, c, z, mat="LIT"):
    hw, hd = w * 0.5, d * 0.5
    off = 0.9 / math.sqrt(2.0)
    cx = sx * (hw - c * 0.5 + off)
    cy = sy * (hd - c * 0.5 + off)
    deg = 45.0 if sx * sy > 0 else -45.0
    s.box_rot((cx, cy, z), (1.4, 2.6, 1.1), deg, mat)


def cornice(s, x, y, w, d, c, z, h, t, mat):
    """A setback cornice wrapped round a chamfered section: eight segments."""
    hw, hd = w * 0.5, d * 0.5
    s.box((x, y - hd - t * 0.5 + 0.6, z + h * 0.5), (w - 2 * c, t, h), mat)
    s.box((x, y + hd + t * 0.5 - 0.6, z + h * 0.5), (w - 2 * c, t, h), mat)
    s.box((x - hw - t * 0.5 + 0.6, y, z + h * 0.5), (t, d - 2 * c, h), mat)
    s.box((x + hw + t * 0.5 - 0.6, y, z + h * 0.5), (t, d - 2 * c, h), mat)
    for sx in (-1, 1):
        for sy in (-1, 1):
            off = (t * 0.5 - 0.6) / math.sqrt(2.0)
            cx = x + sx * (hw - c * 0.5 + off)
            cy = y + sy * (hd - c * 0.5 + off)
            s.box_rot((cx, cy, z + h * 0.5), (t, c * math.sqrt(2.0) + 2.0, h), 45.0 if sx * sy > 0 else -45.0, mat)


def lamp(s, center, size, mat="LIT"):
    """A security lamp: dark hood over a sodium lens."""
    cx, cy, cz = center
    w, d, h = size
    s.box((cx, cy, cz + h * 0.55), (w, d, h * 0.5), "L3")
    s.box((cx, cy, cz - h * 0.25), (w * 0.82, d * 0.82, h * 0.5), mat)


def lattice(s, z0, z1, b0, t1, mat):
    """A tapered comms lattice: four legs and two brace rings."""
    legs = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    for sx, sy in legs:
        s.beam((sx * b0[0], sy * b0[1], z0), (sx * t1[0], sy * t1[1], z1), 1.5, 1.5, mat)
    for i in (1, 2):
        t = i / 2.0
        zz = z0 + (z1 - z0) * t
        w = b0[0] + (t1[0] - b0[0]) * t
        d = b0[1] + (t1[1] - b0[1]) * t
        for j in range(4):
            ax, ay = legs[j]
            bx, by = legs[(j + 1) % 4]
            s.beam((ax * w, ay * d, zz), (bx * w, by * d, zz), 0.9, 0.9, mat)


# -- the tower --------------------------------------------------------------


def build(spec):
    s = kit.Solid()
    fam = spec["family"]
    dark = "L4" if fam == "L3" else "L3"
    h = float(spec["height"])
    roof = h - 40.0
    batter = float(spec["skirt_h"])
    vols = volumes(spec)
    pad = float(spec["pad"])

    # -- plinth and the batter: the wall leans away from the street ---------
    for i, (z, w, d) in enumerate(((0.0, 128.0, 108.0), (3.0, 123.0, 103.0))):
        s.box((0, 0, z + 1.5), (w, d, 3.0), fam if i % 2 == 0 else dark)
    for z0, z1, w0, d0, w1, d1, c in vols:
        chamfered_prism(s, 0, 0, z0, z1, w0, d0, w1, d1, fam, c, front=dark)

    # -- gate court: wall wings, returns, two bastions ---------------------
    for sx in (-1, 1):
        s.box((sx * 57.0, -88.0, 3.5), (58.0, 5.0, 7.0), fam)
        s.box((sx * 88.0, -76.0, 3.5), (5.0, 20.0, 7.0), fam)
        s.box_rot((sx * 88.0, -88.0, 5.0), (16.0, 16.0, 10.0), 45, dark)
    s.box((0, -78.0, 0.2), (30.0, 20.0, 0.4), dark)
    for sx in (-1, 1):
        s.box((sx * 14.2, -78.0, 0.28), (0.6, 19.6, 0.2), "LIT")

    for sx in (-1, 1):
        for i in range(3):
            t = (i + 0.5) / 3.0
            z = 6.0 + 34.0 * t
            w, d, c = section(z, vols)
            s.box((sx * 42.0, -d * 0.5 - 1.0, z), (7.0, 2.0, 34.0 / 3.0), dark)

    # -- security gate: a monumental low portal, a lintel, a watchtower ---
    for sx in (-1, 1):
        s.box((sx * 17.0, -53.0, 9.0), (12.0, 16.0, 18.0), fam)
        s.box((sx * 17.0, -53.0, 18.4), (13.2, 17.2, 1.2), dark)
        s.box((sx * 17.0, -61.2, 3.8), (1.8, 0.5, 1.2), "LIT")
        s.box((sx * 17.0, -61.0, 13.0), (6.0, 0.4, 1.4), "LIT")
    s.box((0, -54.0, 21.5), (46.0, 17.0, 7.0), fam)
    s.box((0, -55.0, 25.2), (47.0, 17.6, 1.2), dark)
    s.box((0, -62.9, 21.4), (26.0, 0.5, 1.2), "LIT")
    s.box((0, -58.0, 8.5), (22.0, 0.8, 17.0), dark)
    for k in (-1, 1):
        s.box((k * 9.6, -57.5, 8.5), (0.5, 0.4, 16.4), "LIT")
        s.box((k * 10.6, -58.0, 8.5), (0.4, 0.5, 16.8), fam)
    s.box((0, -59.4, 17.4), (24.0, 4.0, 0.5), "LIT")
    s.box((0, -62.2, 12.0), (20.0, 0.6, 1.0), dark)
    s.box((0, -57.5, 9.6), (21.0, 0.4, 0.5), "LIT")
    s.box((0, -54.0, 29.0), (42.0, 15.0, 8.0), fam)
    s.box((0, -54.0, 33.4), (43.0, 16.0, 1.0), dark)
    for sx in (-1, 1):
        s.box((sx * 10.0, -61.4, 30.0), (4.0, 0.4, 1.8), "LIT")
    # watchtower on the left jamb, breaking the gate's symmetry
    s.box((-23.0, -52.0, 31.0), (11.0, 20.0, 18.0), fam)
    s.box((-23.0, -52.0, 40.4), (12.0, 21.0, 1.0), dark)
    s.box((-23.0, -62.2, 34.0), (3.8, 0.4, 6.0), "LIT")
    s.box((-23.0, -62.2, 38.2), (2.2, 0.4, 1.6), "LIT")
    s.box((-23.0, -52.0, 41.6), (1.5, 1.5, 1.4), "RED")
    # barrier, bollards and forecourt furniture
    for sx in (-1, 1):
        s.box((sx * 11.0, -70.0, 1.2), (1.2, 1.2, 2.4), fam)
        s.box((sx * 11.0, -70.0, 2.6), (1.1, 1.1, 0.7), "LIT")
    s.beam((-11.0, -70.0, 3.0), (11.0, -70.0, 3.0), 0.45, 0.6, dark)
    s.box((-4.5, -70.0, 3.0), (1.8, 0.6, 0.7), "LIT")

    # -- hangar: a low armoured annex on +X, two doors, lit apron -----------
    s.box((66.0, -10.0, 7.0), (24.0, 48.0, 14.0), fam)
    s.box((66.0, -10.0, 14.4), (25.0, 49.0, 0.9), dark)
    for dy in (-23.0, 3.0):
        s.box((78.8, dy - 11.0, 6.0), (3.6, 3.0, 12.0), fam)
        s.box((78.8, dy + 11.0, 6.0), (3.6, 3.0, 12.0), fam)
        s.box((78.8, dy, 11.5), (3.6, 23.0, 2.6), fam)
        s.box((77.2, dy, 5.5), (0.8, 20.0, 10.4), dark)
        s.box((77.7, dy, 5.5), (0.4, 1.3, 10.2), fam)
        for i in range(3):
            s.box((78.4, dy - 6.0 + i * 6.0, 13.2), (1.6, 4.6, 0.6), "LIT")
        s.box((77.9, dy, 0.4), (0.5, 18.0, 0.6), "LIT")
        s.box((80.6, dy - 12.0, 12.9), (0.5, 0.9, 0.7), "RED")
    s.box((90.0, -10.0, 0.3), (28.0, 56.0, 0.6), dark)
    for sy in (-1, 1):
        s.box((94.0, -10.0 + sy * 27.4, 0.34), (26.0, 0.6, 0.2), "LIT")
    s.box((104.0, -32.0, 13.0), (1.4, 1.4, 26.0), fam)
    s.beam((104.0, -32.0, 25.0), (100.5, -32.0, 26.2), 0.6, 0.6, fam)
    s.box((99.6, -32.0, 26.0), (3.4, 2.2, 1.0), "LIT")
    s.box((66.0, -10.0, 17.0), (10.0, 14.0, 5.0), dark)

    for x in (-40.0, 40.0):
        s.box((x, -54.25, 1.4), (2.6, 0.5, 2.8), "LIT")
    s.box((66.0, -34.25, 1.7), (2.6, 0.5, 3.4), "LIT")

    # -- armoured corners: plates on the chamfers, shaft only --------------
    for sx in (-1, 1):
        for sy in (-1, 1):
            z0 = batter
            for z1, t in ((vols[1][1], 2.6), (vols[2][1], 2.1), (roof, 1.9)):
                w, d, c = section((z0 + z1) * 0.5, vols)
                corner_plate(s, sx, sy, w, d, c, z0 + 0.7, z1 - 0.7, t, dark)
                z0 = z1
            for zz in (118.0,):
                w, d, c = section(zz, vols)
                corner_lamps(s, sx, sy, w, d, c, zz)

    # -- blast blades on the two faces the descent sees --------------------
    fins = int(spec["fins"])
    for i in range(fins):
        x = -28.0 + i * 28.0
        blade(s, "-y", x, vols, batter + 8.0, 166.0, 10.0, 2.6, 10.0, 2.4, 5, fam)
        y = -20.0 + i * 20.0
        blade(s, "+x", y, vols, batter + 8.0, 202.0, 9.0, 2.4, 9.0, 2.2, 5, fam)
        if i != 1:
            s.box((x, face_y(166.0, vols) - 1.3, 166.6), (2.8, 3.4, 1.2), dark)
            s.box((face_x(202.0, vols) + 1.2, y, 202.6), (3.0, 2.8, 1.2), dark)

    # -- formwork reveals: the model's own 11 m banding --------------------
    for z0, z1, w0, d0, w1, d1, c in vols:
        z = z0 + 7.0
        if z0 < 10.0:
            z = z0 + 11.0
        while z < z1 - 5.0:
            w, d, cc = section(z, vols)
            s.band("-y", -w * 0.5 + cc + 1.6, w * 0.5 - cc - 1.6, -d * 0.5, d * 0.5,
                   z - 0.55, 1.1, 0.8, dark)
            s.band("+x", -w * 0.5, w * 0.5, -d * 0.5 + cc + 1.6, d * 0.5 - cc - 1.6,
                   z - 0.55, 1.1, 0.8, dark)
            z += 11.0

    # -- cornices: the batter's rampart and every setback ------------------
    for zz, t in ((batter, 3.0), (vols[1][1], 2.2), (vols[2][1], 1.9)):
        w, d, c = section(zz, vols)
        cornice(s, 0, 0, w, d, c, zz - 2.2, 2.8, t, dark)
    s.box((0, face_y(43.0, vols) - 0.3, 43.4), (72.0, 0.4, 0.5), "LIT")
    s.box((face_x(43.0, vols) + 0.3, 0, 43.4), (0.4, 60.0, 0.5), "LIT")

    # -- security decks and their strips -----------------------------------
    s.gantry("-y", -30.0, 26.0, face_y(136.0, vols), 136.0, 2.4, dark)
    s.box((-2.0, face_y(136.0, vols) - 0.25, 135.1), (42.0, 0.4, 0.45), "LIT")
    s.gantry("+x", -24.0, 22.0, face_x(222.0, vols), 222.0, 2.4, dark)
    s.box((face_x(222.0, vols) + 0.25, -1.0, 221.1), (0.4, 36.0, 0.45), "LIT")

    # -- awake: the slits burn deep, a stair band climbs the shaded face --
    for i in range(4):
        s.box((-20.0 + i * 12.0, face_y(272.0, vols) - 0.3, 272.0), (1.9, 0.5, 7.0), "LIT")
    for i in range(2):
        s.box((face_x(272.0, vols) + 0.3, -10.0 + i * 20.0, 272.0), (0.5, 1.9, 7.0), "LIT")
    for z0, z1 in ((54.0, 110.0), (110.0, 166.0)):
        s.box((16.0, face_y((z0 + z1) * 0.5, vols) - 0.35, (z0 + z1) * 0.5),
              (1.5, 0.5, z1 - z0), "LIT")
    # a lit crown line at the 250 m setback: the eye's scale reference
    s.box((0.0, face_y(251.0, vols) - 0.3, 251.2), (60.0, 0.4, 0.7), "LIT")
    s.box((face_x(251.0, vols) + 0.3, 0.0, 251.2), (0.4, 44.0, 0.7), "LIT")

    # -- roof deck and parapet ---------------------------------------------
    chamfered_prism(s, 0, 0, roof, roof + 3.4, 70.0, 54.0, 70.0, 54.0, fam, 4.0, front=dark)
    cornice(s, 0, 0, 70.0, 54.0, 4.0, roof + 3.4, 2.2, 1.4, dark)
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((sx * 31.0, sy * 23.0, roof + 6.4), (1.6, 1.6, 1.6), "RED")

    # -- crown: low control cab, raised helipad, comms lattice ------------
    cbase = roof + 3.4
    cab = roof + 14.0
    chamfered_prism(s, -6.0, 0.0, cbase, cab, 40.0, 28.0, 38.0, 26.0, fam, 3.0, front=dark)
    cornice(s, -6.0, 0.0, 34.0, 24.0, 3.0, cab - 1.0, 1.2, 1.2, dark)
    for sy in (-1, 1):
        s.box((-6.0, sy * 12.6, cab - 5.0), (20.0, 0.5, 0.9), "LIT")
    for sx in (-1, 1):
        s.box((-6.0 + sx * 17.5, 0.0, cab - 5.0), (0.5, 16.0, 0.9), "LIT")
    chamfered_prism(s, -6.0, 0.0, cab, cab + 2.0, 42.0, 30.0, 42.0, 30.0, fam, 3.0, front=dark)
    lattice(s, cab + 2.0, h - 1.0, (16.0, 11.0), (5.0, 3.5), dark)
    s.box((-6.0, 0.0, h - 1.1), (3.0, 3.0, 1.2), dark)
    s.box((-6.0, 0.0, h - 0.5), (1.5, 1.5, 1.0), "RED")
    s.beam((4.0, 4.0, cab + 3.0), (8.0, 4.0, cab + 7.0), 0.8, 0.8, dark)
    s.box((9.0, 4.0, cab + 7.4), (6.0, 6.0, 0.6), dark, Matrix.Rotation(math.radians(30), 3, "Y"))

    # -- helipad: cantilevered off the roof on a pylon and two struts ------
    padz = roof + 17.0
    s.box((38.0, 0.0, roof + 9.5), (9.0, 10.0, 15.2), dark)
    s.beam((33.0, -12.0, roof + 2.0), (58.0, -12.0, padz - 0.2), 2.4, 3.2, dark)
    s.beam((33.0, 12.0, roof + 2.0), (58.0, 12.0, padz - 0.2), 2.4, 3.2, dark)
    s.beam((33.0, -12.0, roof + 2.0), (58.0, 12.0, padz - 0.2), 1.0, 1.0, dark)
    s.box((50.0, 0.0, padz - 1.6), (26.0, 22.0, 3.0), dark)
    kit.helipad(s, 50.0, 0.0, padz, pad, fam)
    for i in (-1, 0, 1):
        s.box((50.0 + pad * 0.5 - 0.8, i * 9.0, padz + 1.55), (1.6, 1.6, 0.7), "LIT")
    s.box((50.0 + pad * 0.5 - 2.0, -pad * 0.5 - 1.8, padz + 4.4), (1.2, 1.2, 6.4), dark)
    s.box((50.0 + pad * 0.5 - 2.0, -pad * 0.5 - 1.8, padz + 8.0), (1.5, 1.5, 0.9), "RED")

    # -- roof plant ---------------------------------------------------------
    for px, py, w, d, hh in (
        (-6.0, 12.0, 8.0, 7.0, 6.5),
    ):
        s.box((px, py, roof + 3.4 + hh * 0.5), (w, d, hh), dark)
    s.box((-6.0, 12.0, roof + 3.4 + 6.5 + 4.0), (1.6, 1.6, 8.0), fam)

    return s


# -- render -----------------------------------------------------------------

_SRGB = {}


def _lin(hexstr, mul=1.0):
    key = (hexstr, mul)
    if key not in _SRGB:
        c = [int(hexstr[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
        lin = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
        _SRGB[key] = (min(lin[0] * mul, 1.0), min(lin[1] * mul, 1.0), min(lin[2] * mul, 1.0), 1.0)
    return _SRGB[key]


def _sky(scene):
    world = bpy.data.worlds.new("night")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    remap = nt.nodes.new("ShaderNodeMapRange")
    remap.inputs["From Min"].default_value = -0.30
    remap.inputs["From Max"].default_value = 0.90
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    bg = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.new("ShaderNodeOutputWorld")
    els = ramp.color_ramp.elements
    els[0].position = 0.0
    els[0].color = _lin(PAL["INK"], 1.0)
    els[1].position = 0.235
    els[1].color = _lin("0B0714", 1.0)
    for pos, hexstr, mul in (
        (0.244, PAL["LIT"], 0.10),
        (0.252, "3B1B3F", 0.55),
        (0.28, "1A1233", 0.95),
        (0.40, "120D24", 1.0),
        (0.66, "080713", 1.0),
        (1.0, PAL["INK"], 1.0),
    ):
        el = els.new(pos)
        el.color = _lin(hexstr, mul)
    bg.inputs["Strength"].default_value = 0.4
    nt.links.new(coord.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], remap.inputs["Value"])
    nt.links.new(remap.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def _material(name, hexstr, mul, rough, emit=None, strength=0.0):
    mat = bpy.data.materials.get(name)
    if mat is None:
        return
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = _lin(hexstr, mul)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    if emit is not None:
        bsdf.inputs["Emission Color"].default_value = _lin(emit)
        bsdf.inputs["Emission Strength"].default_value = strength


def _sun(scene, name, loc, hexstr, energy, angle=2.0, shadow=True):
    data = bpy.data.lights.new(name, "SUN")
    data.color = _lin(hexstr)[:3]
    data.energy = energy
    data.angle = math.radians(angle)
    data.use_shadow = shadow
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def _point(scene, name, loc, hexstr, energy, radius=2.0, shadow=True):
    data = bpy.data.lights.new(name, "POINT")
    data.color = _lin(hexstr)[:3]
    data.energy = energy
    data.shadow_soft_size = radius
    data.use_shadow = shadow
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    ob.location = loc
    return ob


def _plane(scene, name, size, z, hexstr, mul, rough):
    mesh = bpy.data.meshes.new(name)
    h = size * 0.5
    mesh.from_pydata([(-h, -h, z), (h, -h, z), (h, h, z), (-h, h, z)], [], [(0, 1, 2, 3)])
    mat = bpy.data.materials.new(name + "-night")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = _lin(hexstr, mul)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.0
    # Aerial perspective: at grazing angles the ground fades into the same plum
    # haze the sky carries at the horizon, so the ground has no hard far edge.
    facing = nt.nodes.new("ShaderNodeLayerWeight")
    facing.inputs["Blend"].default_value = 0.35
    remap = nt.nodes.new("ShaderNodeMapRange")
    remap.inputs["From Min"].default_value = 0.55
    remap.inputs["From Max"].default_value = 0.92
    haze = nt.nodes.new("ShaderNodeEmission")
    haze.inputs["Color"].default_value = _lin("241733", 1.0)
    haze.inputs["Strength"].default_value = 0.30
    mix = nt.nodes.new("ShaderNodeMixShader")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(facing.outputs["Facing"], remap.inputs["Value"])
    nt.links.new(remap.outputs["Result"], mix.inputs["Fac"])
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[1])
    nt.links.new(haze.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    mesh.materials.append(mat)
    ob = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(ob)
    return ob


def _camera(scene, name, loc, target, fov):
    data = bpy.data.cameras.new(name)
    data.sensor_fit = "VERTICAL"
    data.sensor_height = 36.0
    data.lens = 18.0 / math.tan(math.radians(fov * 0.5))
    data.clip_start = 1.0
    data.clip_end = 400000.0
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = ob
    return ob


def _glare(scene):
    scene.use_nodes = True
    nt = scene.node_tree
    nt.nodes.clear()
    layers = nt.nodes.new("CompositorNodeRLayers")
    glare = nt.nodes.new("CompositorNodeGlare")
    glare.glare_type = "FOG_GLOW"
    glare.quality = "MEDIUM"
    glare.threshold = 0.9
    glare.size = 7
    glare.mix = -0.6
    comp = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(layers.outputs["Image"], glare.inputs["Image"])
    nt.links.new(glare.outputs["Image"], comp.inputs["Image"])


def render(spec, solid, root):
    """Three stills judged against the night register: whole, crown, base."""
    scene = bpy.context.scene
    ob = bpy.data.objects.get(SLUG)
    if ob is None:
        raise RuntimeError("mesh is not in the scene")
    ob.scale = (1.0 / kit.UNIT,) * 3
    h = float(spec["height"])
    roof = h - 40.0

    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.eevee.taa_render_samples = 8 if spec["preview"] else int(spec["samples"])
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 50 if spec["preview"] else 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 60
    scene.render.dither_intensity = 1.0
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.45
    bpy.context.view_layer.use_pass_mist = True

    _sky(scene)
    scene.world.mist_settings.start = 160.0
    scene.world.mist_settings.depth = 2200.0
    scene.world.mist_settings.falloff = "LINEAR"
    _material("L3", PAL["L3"], 3.0, 0.86)
    _material("L4", PAL["L4"], 2.8, 0.88)
    _material("LIT", PAL["LIT"], 1.0, 0.5, PAL["LIT"], 1.0)
    _material("RED", PAL["RED"], 1.0, 0.5, PAL["RED"], 1.5)

    _plane(scene, "ground", 400000.0, -0.15, "01030A", 0.6, 0.95)

    _sun(scene, "key-sodium", (600.0, 520.0, 560.0), PAL["LIT"], 2.6, 4.0)
    _sun(scene, "rim-sodium", (200.0, 900.0, 360.0), PAL["LIT"], 0.5, 4.0, shadow=False)
    _sun(scene, "rim-cyan", (-720.0, -240.0, 320.0), PAL["CYAN"], 1.4, 3.0, shadow=False)
    _sun(scene, "fill-magenta", (720.0, -420.0, 160.0), PAL["RED"], 0.35, 5.0, shadow=False)
    _sun(scene, "fill-violet", (-560.0, -720.0, 380.0), "6A5AA0", 1.5, 6.0, shadow=False)
    _point(scene, "gate-light", (0.0, -66.0, 15.0), PAL["LIT"], 16000.0, 14.0)
    _point(scene, "gate-room", (0.0, -60.0, 10.0), PAL["LIT"], 9000.0, 8.0, shadow=False)
    _point(scene, "gate-front", (0.0, -62.0, 8.5), PAL["LIT"], 12000.0, 9.0, shadow=False)
    _point(scene, "hangar-light", (80.0, -23.0, 12.0), PAL["LIT"], 18000.0, 11.0)
    _point(scene, "hangar-light-b", (80.0, 3.0, 12.0), PAL["LIT"], 16000.0, 11.0, shadow=False)
    _point(scene, "apron-cyan", (94.0, 8.0, 22.0), PAL["CYAN"], 7000.0, 12.0, shadow=False)
    _point(scene, "pad-light", (47.0, 0.0, roof + 7.0), PAL["LIT"], 4200.0, 9.0, shadow=False)
    _point(scene, "pad-under", (44.0, 0.0, roof - 12.0), PAL["RED"], 2200.0, 10.0, shadow=False)
    _point(scene, "pad-rim", (63.0, 0.0, roof + 6.0), PAL["CYAN"], 1600.0, 5.0, shadow=False)
    _point(scene, "pad-top", (34.0, 0.0, roof + 23.0), PAL["LIT"], 4200.0, 8.0, shadow=False)

    _glare(scene)

    out = spec["out"] or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "renders", SLUG)
    os.makedirs(out, exist_ok=True)
    k = h / 340.0
    shots = (
        ("whole", (200.0 * k, -425.0 * k, 100.0 * k), (0.0, 0.0, 180.0 * k), 50.0),
        ("crown", (150.0, -205.0, roof + 42.0), (30.0, 0.0, roof + 12.0), 38.0),
        ("base", (118.0, -128.0, 22.0), (4.0, -12.0, 36.0), 60.0),
    )
    files = []
    suffix = "preview" if spec["preview"] else "1440"
    for name, loc, target, fov in shots:
        _camera(scene, f"cam-{name}", loc, target, fov)
        scene.render.filepath = os.path.join(out, f"{name}-{suffix}.png")
        bpy.ops.render.render(write_still=True)
        files.append(scene.render.filepath)
    print("renders", files)
    return files


# -- contract ---------------------------------------------------------------


def glb_contract(path):
    with open(path, "rb") as f:
        buf = f.read()
    length = int.from_bytes(buf[12:16], "little")
    doc = json.loads(buf[20:20 + length])
    mats = [m.get("name", "") for m in doc.get("materials", [])]
    tris = sum(doc["accessors"][p["indices"]]["count"] // 3 for m in doc["meshes"] for p in m["primitives"])
    pos = [doc["accessors"][p["attributes"]["POSITION"]] for m in doc["meshes"] for p in m["primitives"]]
    base_y = min(a["min"][1] for a in pos)
    top_y = max(a["max"][1] for a in pos)
    return {
        "slots": mats,
        "stray": [n for n in mats if not any(n.startswith(s) for s in kit.SLOTS)],
        "tris": tris,
        "bytes": len(buf),
        "base_y": round(base_y, 3),
        "height_m": round((top_y - base_y) / kit.UNIT, 1),
    }


def main():
    root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
    spec = kit.resolve(SPEC, kit.options())
    solid = build(spec)
    out = os.path.join(root, "public", "models", f"{SLUG}.glb")
    print("hero", NAME, spec, solid.counts())
    print("built", kit.finish(solid, out, SLUG))
    report = glb_contract(out)
    print("contract", report)
    if report["stray"]:
        raise SystemExit(f"materials outside the ramp family: {report['stray']}")
    if report["tris"] > 6000 or report["bytes"] > 200 * 1024:
        raise SystemExit(f"over budget: {report['tris']} tris, {report['bytes']} bytes")
    if abs(report["base_y"]) > 0.01:
        raise SystemExit(f"pivot is not at the base: y={report['base_y']}")
    if spec["render"]:
        render(spec, solid, root)


if __name__ == "__main__":
    main()
