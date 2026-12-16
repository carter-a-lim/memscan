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

    _hem(m)
    _folds(m)


# The hem's cut edge, point by point. The loft ends on one polygon; a band of
# fabric with its own thickness, ending at a different height at every point, is
# what gives the ink pass an edge to draw all the way round and keeps the hem
# from being one clean polyline.
HEM_GATE = (-0.016, 0.008, -0.022, 0.012, 0.005, -0.010, 0.018, -0.020, 0.009, -0.012, 0.014)


def _hem_point(az: float, rx: float, rz: float, y: float, out: float) -> tuple:
    a = math.radians(az)
    return (math.sin(a) * (rx + out), y, math.cos(a) * (rz + out))


def _hem(m: Skin) -> None:
    """A band along the hem with real thickness, gated per point so the cut
    falls at a different height at every point."""
    weights = mix(A["hips"], A["coatTail"], 0.85)
    count = len(COAT_ANGLES)
    top_out, bot_out, bot_in, top_in = [], [], [], []
    for k, az in enumerate(COAT_ANGLES):
        rx, rz, y = COAT_HEM_RX[k], COAT_HEM_RZ[k], COAT_HEM[k]
        top, bot = y + 0.070, y + HEM_GATE[k]
        top_out.append(m.add(_hem_point(az, rx, rz, top, 0.006), weights))
        bot_out.append(m.add(_hem_point(az, rx, rz, bot, 0.007), weights))
        bot_in.append(m.add(_hem_point(az, rx, rz, bot, -0.014), weights))
        top_in.append(m.add(_hem_point(az, rx, rz, top, -0.013), weights))

    for k in range(count - 1):
        j = k + 1
        a = math.radians((COAT_ANGLES[k] + COAT_ANGLES[j]) * 0.5)
        out = Vector((math.sin(a), 0.0, math.cos(a)))
        _face(m, (top_out[k], top_out[j], bot_out[j], bot_out[k]), "L4", out)
        _face(m, (bot_out[k], bot_out[j], bot_in[j], bot_in[k]), "L4", DOWN)
        _face(m, (top_out[k], top_out[j], top_in[j], top_in[k]), "L4", UP)
    for k, other in ((0, 1), (count - 1, count - 2)):
        a0, a1 = math.radians(COAT_ANGLES[k]), math.radians(COAT_ANGLES[other])
        tangent = Vector((math.sin(a0) - math.sin(a1), 0.0, math.cos(a0) - math.cos(a1)))
        _face(m, (top_out[k], bot_out[k], bot_in[k], top_in[k]), "L4", tangent)


def _skirt(i: int, t: float, u: float, out: float = 0.0) -> Vector:
    """A point on the coat's skirt: between hem points `i` and `i+1` (`t`), and
    between the 0.740 loop (`u` 0) and the hem (`u` 1). That is the loft's own
    wall, so a fold can be laid on it rather than near it."""
    az = COAT_ANGLES[i] + (COAT_ANGLES[i + 1] - COAT_ANGLES[i]) * t
    rx = COAT_HEM_RX[i] + (COAT_HEM_RX[i + 1] - COAT_HEM_RX[i]) * t
    rz = COAT_HEM_RZ[i] + (COAT_HEM_RZ[i + 1] - COAT_HEM_RZ[i]) * t
    y = COAT_HEM[i] + (COAT_HEM[i + 1] - COAT_HEM[i]) * t
    a = math.radians(az)
    return Vector((
        math.sin(a) * (rx + (rx - 0.218) * (u - 1.0) + out),
        y + (y - 0.740) * (u - 1.0),
        math.cos(a) * (rz + (rz - 0.156) * (u - 1.0) + out),
    ))


def _folds(m: Skin) -> None:
    """Three shallow wedges where the fabric turns: each stands a centimetre and
    a half proud at the hem and dies flush at the top, so it catches a different
    tone from the skirt behind it and puts a second edge on the hem line."""
    folds = (
        (2, 0.28, 0.60, 0.014, 0.70),
        (4, 0.18, 0.56, 0.017, 0.85),
        (6, 0.40, 0.70, 0.015, 0.90),
    )
    for i, t0, t1, depth, tail in folds:
        mid, span = (t0 + t1) * 0.5, (t1 - t0) * 0.5
        a = math.radians(COAT_ANGLES[i] + (COAT_ANGLES[i + 1] - COAT_ANGLES[i]) * mid)
        _panel(m, [
            _skirt(i, mid - span * 0.45, 0.26, 0.002),
            _skirt(i, mid + span * 0.45, 0.30, 0.002),
            _skirt(i, mid + span * 1.30, 0.98, depth),
            _skirt(i, mid - span * 1.30, 0.98, depth),
        ], (math.sin(a), 0.0, math.cos(a)), 0.008, mix(A["hips"], A["coatTail"], tail), "L4")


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
    """The jaw as a cheek line over the skull, from the cheekbone to the chin
    corner — an edge the ink pass can score, not an octagon that rounds off the
    one corner an anime head is read by.

    The points are taken off the skull's own profile at four millimetres of
    clearance, so this reads as a plane on the head rather than a plate floating
    beside it. The face itself stays a blank flat plane: TODO(carter). No eye,
    mouth or nose geometry is invented anywhere in this file.
    """
    for side, sx in (("L", 1.0), ("R", -1.0)):
        _panel(m, [
            _skull_pt(sx * 112, 1.598, 0.003), _skull_pt(sx * 100, 1.540, 0.004),
            _skull_pt(sx * 74, 1.492, 0.004), _skull_pt(sx * 48, 1.472, 0.004),
        ], (sx * 0.90, -0.12, 0.26), 0.007, A["head"], "L3")


# -- hair -------------------------------------------------------------------
#
# The hair is a mass of clumps, not a cap. A lock is a ribbon of flat facets
# that lies on the skull, ends in a hard point, and is a different width, length
# and stand-off from every other lock — so the head's silhouette is ragged and
# the ink pass has an edge to draw on both sides of every lock.
#
# The skull profile here is body.py's, copied at its ring heights. body.py owns
# the head: this table moves with it, and nothing in the hair moves the head to
# suit itself.

SKULL_RINGS = (
    (1.470, 0.030, 0.036),
    (1.500, 0.052, 0.056),
    (1.545, 0.066, 0.070),
    (1.600, 0.072, 0.076),
    (1.655, 0.070, 0.074),
    (1.700, 0.054, 0.058),
    (1.720, 0.026, 0.030),
    (1.734, 0.002, 0.002),
)

SKULL_Z = 0.004                        # the skull tubes' own forward offset
HEAD_C = Vector((0.0, 1.575, SKULL_Z))  # what every hair facet faces away from
CREST = 172.0                          # the whorl's azimuth, at the back of the crown
CROWN = 1.722                          # the whorl's height


def _skull_r(y: float) -> tuple[float, float]:
    """The skull's radius in x and z at height `y`."""
    for (y0, x0, z0), (y1, x1, z1) in zip(SKULL_RINGS, SKULL_RINGS[1:]):
        if y <= y1:
            t = 0.0 if y1 <= y0 else min(max((y - y0) / (y1 - y0), 0.0), 1.0)
            return x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
    return SKULL_RINGS[-1][1], SKULL_RINGS[-1][2]


def _skull_pt(az: float, y: float, lift: float = 0.0) -> Vector:
    """A point `lift` metres off the skull at height `y`, azimuth `az` measured
    from his front toward his left."""
    rx, rz = _skull_r(y)
    a = math.radians(az)
    return Vector((math.sin(a) * (rx + lift), y, SKULL_Z + math.cos(a) * (rz + lift)))


def _clump(m: Skin, spine, widths, thickness: float, weights, mat: str = "L4") -> None:
    """One lock: a ribbon of flat facets over the skull that ends in a point.

    The spine is the lock's centre line and `widths` its half width at each
    station, the last zero so the lock closes to a tip. Every facet faces away
    from the head's centre, so a lock turning over the crown breaks into facets
    the ink pass can score, and the two long edges are a hard fold from root to
    tip. `weights` is one dict for the whole lock, or one per station so the
    tip can swing while the root stays on the skull.
    """
    pts = [Vector(p) for p in spine]
    count = len(pts)
    per_vert = [weights] * count if isinstance(weights, dict) else list(weights)

    frames = []
    for i, p in enumerate(pts):
        before = pts[max(i - 1, 0)]
        after = pts[min(i + 1, count - 1)]
        radial = p - HEAD_C
        normal = radial.normalized() if radial.length > 1e-6 else Vector((0.0, 1.0, 0.0))
        side = (after - before).cross(normal)
        if side.length < 1e-6:
            side = normal.cross(Vector((0.0, 0.0, 1.0)))
        frames.append((normal, side.normalized()))

    half_t = thickness * 0.5
    outer, inner = [], []
    for i, p in enumerate(pts):
        normal, side = frames[i]
        w = per_vert[i]
        if widths[i] <= 1e-5:
            apex = m.add(p + normal * (half_t * 0.4), w)
            outer.append([apex])
            inner.append([apex])
            continue
        outer.append([
            m.add(p + side * widths[i] + normal * half_t, w),
            m.add(p - side * widths[i] + normal * half_t, w),
        ])
        inner.append([
            m.add(p + side * widths[i] - normal * half_t, w),
            m.add(p - side * widths[i] - normal * half_t, w),
        ])

    for i in range(count - 1):
        side = frames[i][1]
        mid = (frames[i][0] + frames[i + 1][0]).normalized()
        a, c = outer[i], inner[i]
        b, d = outer[i + 1], inner[i + 1]
        if len(b) == 1:
            _face(m, (a[0], a[1], b[0]), mat, mid)
            _face(m, (c[1], c[0], d[0]), mat, -mid)
            _face(m, (a[0], b[0], c[0]), mat, side)
            _face(m, (a[1], c[1], b[0]), mat, -side)
            continue
        _face(m, (a[0], a[1], b[1], b[0]), mat, mid)
        _face(m, (c[1], c[0], d[0], d[1]), mat, -mid)
        _face(m, (a[0], b[0], d[0], c[0]), mat, side)
        _face(m, (a[1], c[1], d[1], b[1]), mat, -side)

    root = (pts[0] - pts[1]) if count > 1 else Vector((0.0, 1.0, 0.0))
    _face(m, (outer[0][0], outer[0][1], inner[0][1], inner[0][0]), mat, root)


def _fall(az: float, y: float, lift=(0.010, 0.016), steps: int = 5) -> list[Vector]:
    """A spine from the whorl down to (`az`, `y`), standing further off the
    skull as it goes.

    The azimuth is spent inside the first third of the path, while the crown is
    still narrow enough for that to be a twist at the whorl; the rest of the
    lock falls at its own azimuth, which is what keeps it a lock rather than a
    band around the head. The stand-off ramps in only toward the tip, so the
    lock lies on the skull where it starts and lifts away where it ends.
    """
    out = []
    for i in range(steps + 1):
        t = i / steps
        reach = min(1.0, t / 0.35)
        out.append(_skull_pt(
            CREST + (az - CREST) * reach,
            CROWN + (y - CROWN) * (t ** 0.85),
            lift[0] + (lift[1] - lift[0]) * (t ** 1.8),
        ))
    return out


def _hair(m: Skin) -> None:
    """The hair as a mass of locks: eleven off the whorl, five across the brow
    and two at the nape, over a scalp that only shows where a lock ends.

    At 180 px the skull alone is smaller than an open hand on the sheet and the
    widest thing on him is the arm line, so the hair is the head's mass. It is a
    mass with points in it — every lock a different width, length and stand-off,
    each ending in its own hard tip — rather than a shell around the skull.
    """
    head = A["head"]

    # The scalp, fifteen millimetres proud of the skull: it takes the tone
    # between the locks so no gap in the hair is a hole through to the head, and
    # the hairline at the brow is where the locks stop, not where a tube does.
    m.tube(0.0, SKULL_Z, [
        (y, _skull_r(y)[0] + lift, _skull_r(y)[1] + lift, head)
        for y, lift in ((1.560, 0.022), (1.610, 0.028), (1.660, 0.030),
                        (1.702, 0.026), (1.724, 0.014), (1.736, 0.0))
    ], "L4", 8, math.pi / 8, bottom=False)

    # (tip azimuth, tip height, half width, root lift, tip lift, thickness, bone)
    # The lifts are the hair's volume: each lock hugs the skull at the whorl and
    # stands two to three and a half centimetres off it by its tip, and no two
    # neighbours stand off by the same amount — that is where the mass is read,
    # in silhouette and along the hairline.
    # Six locks, not eleven. Eleven narrow ones at 460 px read as a band of
    # shards around a bare dome — the mass was in the count and not in the
    # shape. Hair at this size is three or four big planes with points cut into
    # their ends; the small ones only made noise.
    locks = (
        (66, 1.536, 0.064, 0.012, 0.030, 0.022, "hairA"),
        (-68, 1.522, 0.060, 0.010, 0.026, 0.022, "hairA"),
        (122, 1.474, 0.066, 0.016, 0.030, 0.024, "hairB"),
        (-124, 1.466, 0.062, 0.014, 0.026, 0.024, "hairB"),
    )
    shape = (0.62, 0.95, 1.00, 0.85, 0.58, 0.0)
    for az, tip_y, half, lift0, lift1, thick, bone in locks:
        weights = [head if bone == "head" else mix(head, A[bone], min(1.0, (i / 5) * 2.2))
                   for i in range(len(shape))]
        _clump(m, _fall(az, tip_y, (lift0, lift1)),
               [half * s for s in shape], thick, weights)

    # Two points off the crown, different heights and leanings: the top of the
    # silhouette breaks instead of doming.
    _clump(m, [
        _skull_pt(160, 1.706, 0.016), Vector((0.030, 1.748, -0.062)),
        Vector((0.044, 1.772, -0.126)),
    ], [0.062, 0.040, 0.0], 0.022, head)
    _clump(m, [
        _skull_pt(-162, 1.700, 0.014), Vector((-0.026, 1.738, -0.078)),
        Vector((-0.040, 1.752, -0.140)),
    ], [0.056, 0.034, 0.0], 0.020, head)

    # The fringe is CUT INTO the shell, not hung in front of it. Five plates
    # standing off the brow read as a crown of thorns around a bare dome; what
    # says "hair" at any size is a mass with points taken out of its lower
    # edge, so each point starts at the shell's own radius and only the tip
    # comes away from it.
    for tip_x, half, drop, out in (
        (-0.058, 0.026, 0.030, 0.004),
        (-0.020, 0.024, 0.044, 0.006),
        (0.014, 0.022, 0.036, 0.004),
        (0.046, 0.025, 0.048, 0.006),
        (0.072, 0.020, 0.026, 0.002),
    ):
        root = Vector((tip_x * 0.80, 1.678, 0.010))
        rr = _skull_r(1.678)[1] + 0.026
        _clump(m, [
            Vector((root.x, 1.678, rr - 0.004)),
            Vector((tip_x * 0.94, 1.678 - drop * 0.55, rr + out)),
            Vector((tip_x, 1.678 - drop, rr + out + 0.002)),
        ], [half, half * 0.74, 0.0], 0.014, head)

    # Two longer locks at the nape, over the collar and past it. They leave the
    # skull, so their weight walks from head to hairB as they fall: they swing
    # with the head in the fall instead of staying pinned to the crown.
    _clump(m, [
        _skull_pt(166, 1.700, 0.014), _skull_pt(172, 1.640, 0.020),
        Vector((0.054, 1.588, -0.088)), Vector((0.046, 1.520, -0.104)),
        Vector((0.038, 1.462, -0.112)),
    ], [0.024, 0.030, 0.028, 0.018, 0.0], 0.018, [
        mix(head, A["hairB"], 0.25), mix(A["hairA"], A["hairB"], 0.5),
        A["hairB"], A["hairB"], A["hairB"],
    ])
    _clump(m, [
        _skull_pt(-166, 1.696, 0.014), _skull_pt(-172, 1.636, 0.020),
        Vector((-0.058, 1.590, -0.082)), Vector((-0.050, 1.534, -0.098)),
    ], [0.022, 0.026, 0.022, 0.0], 0.017, [
        mix(head, A["hairB"], 0.2), A["hairB"], A["hairB"], A["hairB"],
    ])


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
        ], "L4", 12, math.pi / 12, bottom=False, top=False)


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
        ], "L4", 14, math.pi / 14, bottom=False, top=False)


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
        ], "L4", 14, math.pi / 14)

        # A longer foot: heel to toe in one plane, flat on the floor.
        m.box((x, 0.026, 0.106), (0.100, 0.052, 0.220), foot, "L4", taper=0.92)


def _shin_guard(m: Skin) -> None:
    """One leg carries a plate and the other does not. From the side that is
    the break that keeps his two legs from sharing a silhouette."""
    _panel(m, [
        (-0.052, 0.576, 0.070), (-0.146, 0.560, 0.040),
        (-0.140, 0.404, 0.034), (-0.054, 0.398, 0.066),
    ], (0.0, 0.0, 1.0), 0.016, mix(A["legRU"], A["legRF"], 0.55), "L3")
