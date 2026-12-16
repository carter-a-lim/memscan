"""The detail pass: the silhouette, and the flat planes the halftone lands on.

The blockout is tapered prisms on the rig's joints. This module puts the figure
back into the site's register: large flat mass faces at least a hand wide, a
silhouette with hard breaks in it, and an outline a stranger can name from a
contact sheet at a third of frame height.

Three rules decide every shape here:

  * A face has to be 6-8 cm across to hold the 2.9 px dot screen at 180 px of
    figure. So: few large planes, never many small ones.
  * The ink pass draws the crease the geometry makes, so every edge is a real
    fold. The coat is one loft with a hem whose height varies per point — that
    is where the diagonal hem and the asymmetry come from, not a rotation.
  * Nothing is bevelled, smoothed or textured. Flat ink, hard ends.

The face is a flat plane and stays one: TODO(carter). His likeness is his to
give, so no eyes, mouth or nose are invented here.
"""

from __future__ import annotations

import math

from mathutils import Vector

from skin import Skin, mix

A = {name: {name: 1.0} for name in (
    "root", "hips", "spine", "chest", "neck", "head",
    "armLU", "armLF", "handL", "armRU", "armRF", "handR",
    "legLU", "legLF", "footL", "legRU", "legRF", "footR",
    "hairA", "hairB", "coatTail", "watch", "holo",
)}

UP = (0.0, 1.0, 0.0)
DOWN = (0.0, -1.0, 0.0)


def build(m: Skin) -> None:
    _coat(m)
    _collar(m)
    _shoulders(m)
    _chest(m)
    _jaw(m)
    _hair(m)
    _sleeves(m)
    _gauntlet(m)
    _legs(m)
    _boots(m)
    _shin_guard(m)


# -- winding ----------------------------------------------------------------
# Every face is ordered to face the way its part faces. A plane wound inward is
# invisible in the browser even though the workbench render still shows it, so
# the direction is decided from the geometry and checked, never assumed.

def _newell(m: Skin, idx) -> Vector:
    n = Vector((0.0, 0.0, 0.0))
    pts = [m.verts[i] for i in idx]
    for i, a in enumerate(pts):
        b = pts[(i + 1) % len(pts)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


def _face(m: Skin, idx, mat: str, want) -> None:
    if _newell(m, idx).dot(Vector(want)) < 0.0:
        idx = tuple(reversed(idx))
    m.face(idx, mat)


# -- shapes -----------------------------------------------------------------

def _panel(m: Skin, points, want, thickness: float, weights: dict, mat: str) -> None:
    """A flat polygon with thickness, wound so its front faces `want`.

    `skin.plate` extrudes along the normal it is given and trusts the caller's
    point order; this derives the winding from the direction the panel faces,
    so a lapel or a hair lock cannot end up inside out.
    """
    n = Vector(want).normalized()
    centre = sum((Vector(p) for p in points), Vector()) / len(points)
    front = [m.add(Vector(p) + n * (thickness * 0.5), weights) for p in points]
    back = [m.add(Vector(p) - n * (thickness * 0.5), weights) for p in points]
    _face(m, tuple(front), mat, n)
    _face(m, tuple(back), mat, -n)
    count = len(points)
    for i in range(count):
        j = (i + 1) % count
        mid = (Vector(points[i]) + Vector(points[j])) * 0.5
        _face(m, (front[i], back[i], back[j], front[j]), mat, mid - centre)


def _loft(m: Skin, loops, thickness: float, weights, mat: str, axis=(0.0, 0.0),
          closed: bool = False) -> None:
    """A band of flat walls between successive loops of equal length.

    `loops` is a list of point lists and `weights` one dict per loop, so a
    single wall can run from a shoulder to a hem and hand its sway to the
    coatTail bone as it goes down.
    """
    cx, cz = axis
    outer = [[m.add(p, w) for p in loop] for loop, w in zip(loops, weights)]
    inner = []
    for loop, w in zip(loops, weights):
        row = []
        for p in loop:
            d = Vector((p[0] - cx, 0.0, p[2] - cz))
            q = Vector(p) - (d.normalized() * thickness if d.length > 1e-6 else Vector())
            row.append(m.add((q.x, q.y, q.z), w))
        inner.append(row)

    n = len(loops[0])
    span = range(n) if closed else range(n - 1)
    for k in range(len(loops) - 1):
        for i in span:
            j = (i + 1) % n
            a0, a1, b0, b1 = outer[k], outer[k + 1], inner[k], inner[k + 1]
            mid = (Vector(loops[k][i]) + Vector(loops[k + 1][i])
                   + Vector(loops[k][j]) + Vector(loops[k + 1][j])) * 0.25
            out = Vector((mid.x - cx, 0.0, mid.z - cz))
            _face(m, (a0[i], a0[j], a1[j], a1[i]), mat, out)
            _face(m, (b0[i], b0[j], b1[j], b1[i]), mat, -out)

    first, last = 0, len(loops) - 1
    falling = sum(p[1] for p in loops[first]) > sum(p[1] for p in loops[last])
    for i in span:
        j = (i + 1) % n
        _face(m, (outer[last][i], outer[last][j], inner[last][j], inner[last][i]), mat,
              DOWN if falling else UP)
        _face(m, (outer[first][i], outer[first][j], inner[first][j], inner[first][i]), mat,
              UP if falling else DOWN)

    if not closed:
        for end, other in ((0, 1), (n - 1, n - 2)):
            tangent = Vector(loops[0][end]) - Vector(loops[0][other])
            _face(m, (outer[first][end], outer[last][end], inner[last][end], inner[first][end]),
                  mat, tangent)


def _ring(cx: float, cz: float, y, rx, rz, angles):
    """Points around an axis at `angles` degrees, measured from his front
    toward his left: angle 0 is the sternum, 180 the spine.

    `y`, `rx` and `rz` take a number or one number per point, which is the
    whole trick behind a hem cut on a diagonal.
    """
    def at(value, k):
        return value[k] if isinstance(value, (list, tuple)) else value
    out = []
    for k, a in enumerate(angles):
        r = math.radians(a)
        out.append((cx + at(rx, k) * math.sin(r), at(y, k), cz + at(rz, k) * math.cos(r)))
    return out


# -- coat -------------------------------------------------------------------

# One open-front shell from the shoulder yoke to the hem, because the coat is
# the body at this size: a torso tube plus flaps on top of it reads as a
# scarecrow. The front opens at 26 degrees each side, which is the V the chest
# plate shows through and where the lapels fold out.
COAT_ANGLES = (26, 58, 92, 126, 158, 180, 202, 234, 268, 302, 334)

# The hem falls per point: cut to the knee at the front so the legs read, and
# hanging to just above the knee at his right rear — half a head lower than his
# left. That one asymmetry is what stops him reading as a symmetrical standee.
COAT_HEM = (0.84, 0.78, 0.68, 0.56, 0.46, 0.43, 0.35, 0.44, 0.58, 0.72, 0.83)
COAT_HEM_RX = (0.140, 0.170, 0.202, 0.222, 0.232, 0.234, 0.234, 0.222, 0.202, 0.170, 0.140)
COAT_HEM_RZ = (0.130, 0.148, 0.164, 0.174, 0.180, 0.182, 0.182, 0.174, 0.164, 0.148, 0.130)


def _coat(m: Skin) -> None:
    loops = [
        _ring(0.0, 0.0, 1.400, 0.148, 0.094, COAT_ANGLES),
        _ring(0.0, 0.0, 1.290, 0.170, 0.106, COAT_ANGLES),
        _ring(0.0, 0.0, 1.120, 0.136, 0.094, COAT_ANGLES),
        _ring(0.0, 0.0, 1.020, 0.128, 0.090, COAT_ANGLES),
        _ring(0.0, 0.0, 0.930, 0.186, 0.128, COAT_ANGLES),
        _ring(0.0, 0.0, 0.740, 0.218, 0.156, COAT_ANGLES),
        _ring(0.0, 0.0, COAT_HEM, COAT_HEM_RX, COAT_HEM_RZ, COAT_ANGLES),
    ]
    weights = [
        A["chest"],
        A["chest"],
        mix(A["spine"], A["chest"], 0.45),
        mix(A["hips"], A["spine"], 0.55),
        mix(A["hips"], A["coatTail"], 0.3),
        mix(A["hips"], A["coatTail"], 0.62),
        mix(A["hips"], A["coatTail"], 0.85),
    ]
    _loft(m, loops, 0.022, weights, "L4")

    # Lapels: the coat's front edge folded outward, one hard line from collar to
    # belt. Two planes angled off the chest are what says "coat" rather than
    # "painted on".
    for side, sx in (("L", 1.0), ("R", -1.0)):
        _panel(m, [
            (sx * 0.062, 1.386, 0.092), (sx * 0.150, 1.330, 0.036),
            (sx * 0.146, 1.010, 0.070), (sx * 0.058, 1.020, 0.104),
        ], (sx * 0.55, 0.15, 0.82), 0.016, mix(A["spine"], A["chest"], 0.6), "L4")

    # A back vent, hanging a little past the hem at the spine: the coat's back
    # face gets a second tone and the tail gets another edge to swing by.
    _panel(m, [
        (0.050, 1.010, -0.086), (-0.050, 1.010, -0.086),
        (-0.038, 0.470, -0.198), (0.038, 0.470, -0.198),
    ], (0.0, 0.0, -1.0), 0.014, mix(A["hips"], A["coatTail"], 0.75), "L4")


def _collar(m: Skin) -> None:
    """A standing collar: low at the throat, rising to a point behind the head.
    From the side it is the break that says coat rather than torso."""
    angles = (42, 70, 100, 130, 160, 180, 200, 230, 260, 290, 318)
    top_y = (1.408, 1.436, 1.478, 1.518, 1.550, 1.558, 1.550, 1.518, 1.478, 1.436, 1.408)
    _loft(m, [
        _ring(0.0, 0.0, 1.380, 0.120, 0.100, angles),
        _ring(0.0, 0.0, top_y, 0.094, 0.088, angles),
    ], 0.018, [A["chest"], mix(A["chest"], A["neck"], 0.22)], "L4")


def _shoulders(m: Skin) -> None:
    """The shoulder as a straight line with a hard outer corner.

    The blockout's shoulders slope off the neck like a bean. A pauldron that
    runs level to the deltoid and then drops dead gives the figure the
    horizontal it needs to be read at 180 px.
    """
    for side, sx in (("L", 1.0), ("R", -1.0)):
        w = mix(A["chest"], A[f"arm{side}U"], 0.45)
        _panel(m, [
            (sx * 0.072, 1.446, 0.070), (sx * 0.242, 1.414, 0.038),
            (sx * 0.248, 1.408, -0.066), (sx * 0.076, 1.440, -0.078),
        ], (sx * 0.24, 0.96, -0.05), 0.020, w, "L4")

        # The outer corner falls in one plane, not in a curve.
        _panel(m, [
            (sx * 0.242, 1.414, 0.038), (sx * 0.248, 1.408, -0.066),
            (sx * 0.250, 1.300, -0.054), (sx * 0.240, 1.306, 0.030),
        ], (sx, 0.0, 0.0), 0.020, w, "L4")

    # One accent only: a bar on the left pauldron, where a camera at his side
    # sees a single stroke and nothing else red.
    _panel(m, [
        (0.196, 1.442, 0.038), (0.244, 1.428, 0.020),
        (0.246, 1.386, 0.014), (0.198, 1.398, 0.030),
    ], (0.40, 0.34, 0.85), 0.012, mix(A["chest"], A["armLU"], 0.45), "RED")


def _chest(m: Skin) -> None:
    """A breastplate that is one plane and a belt that cuts the torso in two
    tones. The single LIT seam runs down it: the only light on him, and the one
    thing a dark mass can be read by."""
    _panel(m, [
        (0.064, 1.372, 0.094), (-0.064, 1.372, 0.094),
        (-0.060, 1.040, 0.100), (0.060, 1.040, 0.100),
    ], (0.0, 0.08, 1.0), 0.014, mix(A["spine"], A["chest"], 0.62), "L3")

    # Belt: a hard band at the waist, and the waist is the narrow point.
    belt = mix(A["hips"], A["spine"], 0.5)
    _panel(m, [
        (0.128, 1.068, 0.096), (-0.128, 1.068, 0.096),
        (-0.128, 1.004, 0.096), (0.128, 1.004, 0.096),
    ], (0.0, 0.0, 1.0), 0.012, belt, "L4")
    for side, sx in (("L", 1.0), ("R", -1.0)):
        _panel(m, [
            (sx * 0.142, 1.068, 0.082), (sx * 0.146, 1.068, -0.062),
            (sx * 0.146, 1.004, -0.064), (sx * 0.142, 1.004, 0.084),
        ], (sx, 0.0, 0.0), 0.012, belt, "L4")

    # Five millimetres each side, not twelve. On the first capture at 1440 a
    # 24 mm bar of sodium came out as a lit plank down his front: at a third of
    # frame height that is four saturated pixels, and "neon is a line" is the
    # register's own rule. A line is what a dark mass is read by; a plank is a
    # panel light, and this is not a panel.
    _panel(m, [
        (0.005, 1.344, 0.103), (-0.005, 1.344, 0.103),
        (-0.005, 1.100, 0.103), (0.005, 1.100, 0.103),
    ], (0.0, 0.0, 1.0), 0.006, mix(A["spine"], A["chest"], 0.62), "LIT")


def _jaw(m: Skin) -> None:
    """The jaw as two planes meeting at the chin, not an octagon that rounds off
    the one corner an anime head is read by.

    The face itself stays a blank flat plane: TODO(carter). No eye, mouth or
    nose geometry is invented anywhere in this file.
    """
    for side, sx in (("L", 1.0), ("R", -1.0)):
        _panel(m, [
            (sx * 0.070, 1.560, 0.020), (sx * 0.072, 1.552, -0.046),
            (sx * 0.030, 1.472, -0.024), (sx * 0.026, 1.474, 0.038),
        ], (sx * 0.92, -0.10, 0.18), 0.010, A["head"], "L3")


def _hair(m: Skin) -> None:
    """The hair is what makes the head read. At 180 px the skull alone is
    smaller than an open hand on the sheet, and the widest thing on him is the
    arm line, so the hair mass is grown out past the cranium until the head is
    a fifth of his width. Every lock ends in a corner: one flat tone, one line
    per edge, no strands."""
    head = A["head"]

    # A shell over the cap, wider than the skull in both axes and cut off hard
    # at the top. This is the mass the halftone screen lands on at the head.
    m.tube(0.0, 0.004, [
        (1.548, 0.088, 0.090, head),
        (1.612, 0.098, 0.100, head),
        (1.686, 0.092, 0.094, head),
        (1.742, 0.068, 0.074, head),
        (1.786, 0.028, 0.040, head),
    ], "L4", 8, math.pi / 8, bottom=False)

    # One spike swept off the back of the crown: the second hard point, and the
    # one that gives the head a direction even when he is standing still.
    _panel(m, [
        (0.0, 1.714, -0.028), (0.0, 1.646, -0.088),
        (0.0, 1.664, -0.198),
    ], (1.0, 0.0, 0.0), 0.052, A["hairA"], "L4")

    # A second, shorter point under the first: a jagged nape instead of one
    # blade, so the hair reads as a mass with corners rather than a fin.
    _panel(m, [
        (0.0, 1.652, -0.078), (0.0, 1.584, -0.104),
        (0.0, 1.596, -0.186),
    ], (1.0, 0.0, 0.0), 0.046, A["hairB"], "L4")

    # Fringe: one plane with three points cut into it, over the blank brow.
    _panel(m, [
        (0.094, 1.678, 0.104), (0.094, 1.600, 0.104),
        (0.050, 1.548, 0.104), (0.020, 1.606, 0.104),
        (-0.010, 1.566, 0.104), (-0.046, 1.612, 0.104),
        (-0.074, 1.572, 0.104), (-0.094, 1.600, 0.104),
        (-0.094, 1.678, 0.104),
    ], (0.0, 0.0, 1.0), 0.014, head, "L4")

    # Sideburn locks hanging off the shell past the jaw, tapering to a point on
    # the cheek. They widen the head where the sheet reads it, at the cheek.
    for side, sx in (("L", 1.0), ("R", -1.0)):
        _panel(m, [
            (sx * 0.098, 1.660, 0.052), (sx * 0.100, 1.654, -0.052),
            (sx * 0.076, 1.542, -0.068), (sx * 0.044, 1.462, -0.012),
            (sx * 0.070, 1.548, 0.056),
        ], (sx, 0.0, 0.0), 0.013, A["hairA"], "L4")

    # The nape, on hairB, so the back of the head is a plane of its own.
    _panel(m, [
        (0.068, 1.640, -0.086), (-0.068, 1.640, -0.086),
        (-0.044, 1.428, -0.122), (0.042, 1.428, -0.122),
    ], (0.0, 0.06, -1.0), 0.016, A["hairB"], "L4")


def _sleeves(m: Skin) -> None:
    """The coat's sleeves. The blockout's arms taper to a 5 cm tube, which at
    180 px reads as a stick with a gap at the elbow; a sleeve is the mass that
    makes the arm part of the figure."""
    for side, sx in (("L", 1.0), ("R", -1.0)):
        upper, fore = A[f"arm{side}U"], A[f"arm{side}F"]
        m.tube(sx * 0.196, 0.0, [
            (1.404, 0.062, 0.060, mix(A["chest"], upper, 0.55), (sx * 0.008, 0.0)),
            (1.290, 0.058, 0.056, upper, (sx * 0.010, 0.0)),
            (1.160, 0.052, 0.050, mix(upper, fore, 0.5), (sx * 0.008, 0.0)),
            (1.060, 0.048, 0.046, fore, (sx * 0.006, 0.0)),
            (0.948, 0.044, 0.042, fore, (sx * 0.004, 0.0)),
        ], "L4", 6, math.pi / 6)


def _gauntlet(m: Skin) -> None:
    """A hard cuff on his right forearm and none on his left — where the wrist
    panel's arm is left plain. From the side the two arms stop being the same
    shape, which is the difference between a figure and a limb set."""
    m.tube(-0.200, 0.0, [
        (0.978, 0.062, 0.060, A["armRF"]),
        (1.036, 0.068, 0.066, A["armRF"]),
    ], "L3", 6, math.pi / 6, bottom=False)


def _legs(m: Skin) -> None:
    """Straight legs: one column from the hem of the coat to the boot, so the
    calf is not a pinch between the thigh and a cuff ring."""
    for side, sx in (("L", 1.0), ("R", -1.0)):
        upper, lower = A[f"leg{side}U"], A[f"leg{side}F"]
        m.tube(sx * 0.096, 0.0, [
            (0.640, 0.072, 0.074, mix(upper, lower, 0.72)),
            (0.480, 0.066, 0.068, lower),
            (0.340, 0.060, 0.062, lower),
            (0.226, 0.056, 0.058, lower),
        ], "L4", 8, math.pi / 8, bottom=False, top=False)


def _boots(m: Skin) -> None:
    """Boots to mid calf with a hard flare at the cuff and a long sole. The
    blockout's feet are two small boxes, and at 180 px a foot is the tell."""
    for side, sx in (("L", 1.0), ("R", -1.0)):
        shin, foot = A[f"leg{side}F"], A[f"foot{side}"]
        x = sx * 0.096
        m.tube(x, 0.0, [
            (0.020, 0.066, 0.068, mix(shin, foot, 0.55), (0.0, 0.008)),
            (0.120, 0.060, 0.062, mix(shin, foot, 0.3), (0.0, 0.002)),
            (0.200, 0.056, 0.058, shin),
            (0.238, 0.074, 0.076, shin),
        ], "L4", 8, math.pi / 8)

        # A longer foot: heel to toe in one plane, flat on the floor.
        m.box((x, 0.026, 0.106), (0.100, 0.052, 0.220), foot, "L4", taper=0.92)


def _shin_guard(m: Skin) -> None:
    """One leg carries a plate and the other does not. From the side that is
    the break that keeps his two legs from sharing a silhouette."""
    _panel(m, [
        (-0.052, 0.576, 0.070), (-0.146, 0.560, 0.040),
        (-0.140, 0.404, 0.034), (-0.054, 0.398, 0.066),
    ], (0.0, 0.0, 1.0), 0.016, mix(A["legRU"], A["legRF"], 0.55), "L3")
