"""The blockout body: proportions first, surface later.

This is the figure at correct proportions with no detail — tapered prisms on the
rig's own joints, a flat coat, a flat head with no face. It exists so the six
clips can be judged against a body of the right mass before a single fold is
modelled, which is the order the brief asks for.

A limb here is **one continuous tapered form**, not a stack of plates. An arm
runs from the shoulder to the wrist as a single tube of many rings, and a leg
from hip to ankle the same way; the elbow and the knee are a break in that one
form — three rings close together with a small pinch — rather than a cap and a
step. A joint that reads as a plate ending reads as armour. The sharp edges in
the figure belong to the silhouette, the hair and the coat.

`detail.py` adds the silhouette over this; nothing here is final except the
proportions, which the detail pass also measures from.
"""

from __future__ import annotations

import math

from skin import Skin, mix

A = {name: {name: 1.0} for name in (
    "root", "hips", "spine", "chest", "neck", "head",
    "armLU", "armLF", "handL", "armRU", "armRF", "handR",
    "legLU", "legLF", "footL", "legRU", "legRF", "footR",
    "hairA", "hairB", "coatTail", "watch", "holo",
)}

SIDES = 12
# A quarter-turn phase puts a flat face to +Z (his front) and another to -Z, so
# his silhouette is a plane and not a facet edge.
PHASE = math.pi / SIDES

# Limbs carry more sides than the torso: a limb is a single long taper, and the
# hand-over of one flat facet to the next is what stops it reading as a pipe.
LIMB_SIDES = 16
LIMB_PHASE = math.pi / LIMB_SIDES

def build(m: Skin) -> None:
    _torso(m)
    _neck_head(m)
    _arms(m)
    _legs(m)
    _boots(m)
    _coat(m)
    _hair(m)


# -- torso -------------------------------------------------------------------

def _torso(m: Skin) -> None:
    # Pelvis: the widest point of the hip line, weighted to hips and taking a
    # little spine at its top edge so a lean does not crease at the waist.
    m.tube(0.0, 0.0, [
        (0.84, 0.098, 0.070, A["hips"]),
        (0.92, 0.112, 0.078, A["hips"]),
        (1.00, 0.104, 0.074, mix(A["hips"], A["spine"], 0.45)),
    ], "L3", SIDES, PHASE)

    # Chest: waist to the shoulder line, widening in both axes, with the collar
    # ring already weighted to chest so a neck turn cannot drag the shoulders.
    m.tube(0.0, 0.0, [
        (1.00, 0.104, 0.074, mix(A["hips"], A["spine"], 0.45)),
        (1.08, 0.100, 0.072, A["spine"]),
        (1.18, 0.122, 0.082, mix(A["spine"], A["chest"], 0.55)),
        (1.28, 0.152, 0.090, A["chest"]),
        (1.38, 0.176, 0.094, A["chest"]),
        (1.44, 0.150, 0.086, A["chest"], (0.0, -0.006)),
    ], "L3", SIDES, PHASE)

    # The deltoid is the arm's own top rings now, not a wedge bolted on: the
    # shoulder is where the arm tube meets the chest, so a separate block there
    # read as a pauldron ending rather than a shoulder turning.

    # The sternum line: one flat plate proud of the chest, which is what the
    # halftone screen lands on and what reads at thirty metres.
    m.plate([
        (0.030, 1.30, 0.092), (-0.030, 1.30, 0.092),
        (-0.036, 1.06, 0.079), (0.036, 1.06, 0.079),
    ], (0.0, 0.0, 1.0), 0.012, A["chest"], "L4")


# -- neck and head -----------------------------------------------------------

# The skull's cross-section at unit radius, as (x, z) per vertex, wound the way
# `skin.ring` winds. Four things are baked into the table:
#
#   * vertices 2, 3 and 4 sit at the same depth, so the brow is one flat plane
#     across 45% of the head's half-width. A plane, not a curve: that edge is
#     the one the ink pass draws and the one the eye reads as a face.
#   * 0 and 6 are the widest points and they sit just behind the cheek, which
#     is where a skull is widest.
#   * 7 to 13 fall away faster than an ellipse, so the occiput tapers instead of
#     running straight back into a dome.
HEAD_PROFILE = (
    (0.98, 0.26), (0.80, 0.62), (0.45, 1.00), (0.00, 1.00),
    (-0.45, 1.00), (-0.80, 0.62), (-0.98, 0.26), (-0.94, -0.34),
    (-0.66, -0.72), (-0.32, -0.95), (0.00, -1.00), (0.32, -0.95),
    (0.66, -0.72), (0.94, -0.34),
)

# The jaw line, per vertex: high at the gonial corner behind the ear (0 and 6)
# and at the back of the jaw, dropping to the chin at 3. That diagonal is the
# whole jaw read — a stack of level rings has no jaw at all.
JAW_LINE = (1.545, 1.512, 1.497, 1.492, 1.497, 1.512, 1.545, 1.542,
            1.532, 1.518, 1.512, 1.518, 1.532, 1.542)

# The hairline: high across the forehead at 3, dropping at the temples and
# lower again around the back, which is where a hair shell has to stop.
HAIRLINE = (1.648, 1.653, 1.660, 1.666, 1.660, 1.653, 1.648, 1.641,
            1.634, 1.628, 1.626, 1.628, 1.634, 1.641)

# The forehead, kept between the brow and the hairline at every vertex so no
# band ever folds over on itself at the back of the skull.
FOREHEAD = tuple(1.620 + 0.6 * (y - 1.620) for y in HAIRLINE)


def _head_ring(m: Skin, y, rx: float, rz: float, cz: float):
    ys = y if isinstance(y, (list, tuple)) else [y] * len(HEAD_PROFILE)
    return [
        m.add((rx * ux, ys[k], cz + rz * uz), A["head"])
        for k, (ux, uz) in enumerate(HEAD_PROFILE)
    ]


def _shell(m: Skin, rings, mat: str = "L3") -> None:
    """Loft horizontal-ish rings around the skull, capped top and bottom.

    Each ring is (y, rx, rz, cz) and `y` may be one height per vertex, which is
    what lets the jaw and the hairline be lines rather than levels.
    """
    loops = [_head_ring(m, *ring) for ring in rings]
    n = len(HEAD_PROFILE)
    for a, b in zip(loops, loops[1:]):
        for i in range(n):
            j = (i + 1) % n
            m.quad(a[i], a[j], b[j], b[i], mat)
    m.face(tuple(reversed(loops[0])), mat)
    m.face(tuple(loops[-1]), mat)


def _neck_head(m: Skin) -> None:
    m.tube(0.0, 0.0, [
        (1.395, 0.050, 0.048, mix(A["chest"], A["neck"], 0.5)),
        (1.455, 0.044, 0.043, A["neck"]),
        (1.500, 0.046, 0.045, mix(A["neck"], A["head"], 0.6)),
    ], "L3", 6, PHASE)

    # The head. A chin that comes to a point, a jaw line running up to the ear,
    # a flat brow, a tapered occiput and a squared crown: the silhouette of a
    # person's head under hair rather than a shell with a face plate on it.
    #
    # The face between the chin and the brow is a plane and stays blank:
    # TODO(carter). His likeness is his to give, so no eyes, mouth or nose are
    # invented here in geometry, and none are drawn anywhere in this file.
    _shell(m, [
        (1.484, 0.016, 0.015, 0.057),   # chin: a point, proud of the face plane
        (JAW_LINE, 0.058, 0.052, 0.024),
        (1.556, 0.063, 0.060, 0.010),   # mouth, set back under the brow so the
        (1.594, 0.069, 0.066, 0.011),   # profile is not one flat slab
        (1.620, 0.074, 0.072, 0.006),   # brow, and the face plane above it
        (FOREHEAD, 0.073, 0.071, 0.006),
        (HAIRLINE, 0.068, 0.066, 0.006),  # inset 6 mm: the hairline edge
        (1.694, 0.060, 0.062, 0.002),   # crown, pulled back
        (1.722, 0.032, 0.038, -0.004),  # flat top, behind the hairline
    ])


# -- arms --------------------------------------------------------------------

def _arms(m: Skin) -> None:
    """One tube per arm, shoulder to wrist.

    The shoulder sweep widens the second ring into the deltoid and then the
    form tapers all the way to the wrist without a single step. The elbow is
    three rings 3 cm apart with a 2.5 mm pinch in the middle: the form narrows
    as it turns, which reads as a joint flexing rather than as a plate ending.
    """
    for side, sx in (("L", 1.0), ("R", -1.0)):
        u, f, h = A[f"arm{side}U"], A[f"arm{side}F"], A[f"hand{side}"]

        m.tube(sx * 0.19, 0.0, [
            (1.432, 0.046, 0.046, mix(A["chest"], u, 0.35), (sx * 0.000, 0.0)),
            (1.380, 0.052, 0.052, mix(A["chest"], u, 0.75), (sx * 0.002, 0.0)),
            (1.340, 0.0495, 0.0495, u, (sx * 0.003, 0.0)),
            (1.300, 0.047, 0.047, u, (sx * 0.005, 0.0)),
            (1.220, 0.043, 0.043, u, (sx * 0.009, 0.0)),
            (1.160, 0.0405, 0.0405, mix(u, f, 0.30), (sx * 0.011, 0.0)),
            (1.130, 0.0375, 0.0375, mix(u, f, 0.50), (sx * 0.012, 0.0)),
            (1.100, 0.0395, 0.0395, mix(u, f, 0.70), (sx * 0.013, 0.0)),
            (1.040, 0.0372, 0.0372, mix(u, f, 0.9), (sx * 0.0145, 0.0)),
            (0.980, 0.0350, 0.0350, f, (sx * 0.016, 0.0)),
            (0.912, 0.0318, 0.0318, f, (sx * 0.017, 0.0)),
            (0.848, 0.0285, 0.0285, mix(f, h, 0.45), (sx * 0.018, 0.0)),
        ], "L3", LIMB_SIDES, LIMB_PHASE, bottom=False, top=False)

        # Hand: a mitt, not fingers. At a third of frame height a finger is two
        # pixels and a folded mitt is a readable shape; fingers would cost
        # triangles the silhouette never returns.
        m.box((sx * 0.208, 0.800, 0.004), (0.052, 0.108, 0.062), h, "L4", taper=0.82)


# -- legs --------------------------------------------------------------------

def _legs(m: Skin) -> None:
    """One tube per leg, hip to ankle, with the knee as a break in the taper.

    The thigh narrows into the knee, the knee pinches 2.5 mm and is nudged 2 mm
    forward as a kneecap, and the shin carries on — one form with a crease in
    it, no cap and no step at the joint.
    """
    for side, sx in (("L", 1.0), ("R", -1.0)):
        t, s = A[f"leg{side}U"], A[f"leg{side}F"]

        m.tube(sx * 0.096, 0.0, [
            (0.940, 0.080, 0.082, mix(A["hips"], t, 0.45)),
            (0.862, 0.078, 0.080, t),
            (0.816, 0.0755, 0.0775, t),
            (0.770, 0.073, 0.075, t),
            (0.672, 0.066, 0.068, t),
            (0.580, 0.060, 0.062, t),
            (0.532, 0.0565, 0.0585, mix(t, s, 0.28)),
            (0.500, 0.0540, 0.0560, mix(t, s, 0.50), (0.0, 0.002)),
            (0.468, 0.0565, 0.0585, mix(t, s, 0.72), (0.0, 0.002)),
            (0.380, 0.0530, 0.0550, s, (0.0, -0.004)),
            (0.318, 0.0482, 0.0502, s, (0.0, -0.002)),
            (0.260, 0.0435, 0.0455, s),
            (0.100, 0.0335, 0.0355, mix(s, A[f"foot{side}"], 0.5)),
        ], "L3", LIMB_SIDES, LIMB_PHASE, bottom=False, top=False)


def _boots(m: Skin) -> None:
    """A boot is a wedge: high at the ankle, long at the toe, flat on the floor."""
    for side, sx in (("L", 1.0), ("R", -1.0)):
        w = A[f"foot{side}"]
        blend = mix(A[f"leg{side}F"], w, 0.5)
        m.plate([
            (sx * 0.096 - 0.046, 0.088, -0.062), (sx * 0.096 + 0.046, 0.088, -0.062),
            (sx * 0.096 + 0.046, 0.088, 0.0),
        ], (0.0, 1.0, 0.0), 0.001, blend, "L3")  # ankle cap, kept for the crease
        m.tube(sx * 0.096, 0.0, [
            (0.105, 0.040, 0.046, blend, (0.0, -0.004)),
            (0.055, 0.044, 0.070, w, (0.0, 0.012)),
            (0.000, 0.046, 0.090, w, (0.0, 0.026)),
        ], "L4", SIDES, PHASE)

    # The toe: one box per foot, following the boot's own forward shift.
    for side, sx in (("L", 1.0), ("R", -1.0)):
        m.box((sx * 0.096, 0.052, 0.116), (0.084, 0.054, 0.052), A[f"foot{side}"], "L4", taper=0.86)


# -- coat --------------------------------------------------------------------

def _coat(m: Skin) -> None:
    """A knee-length coat, flared, split at the front — the silhouette.

    At rest it hangs; `coatTail` carries its hem, which is the bone the star fall
    throws up over his head, so the hem must be a real part of the mesh and not
    a texture.
    """
    for side, sx in (("L", 1.0), ("R", -1.0)):
        hem = mix(A["hips"], A["coatTail"], 0.85)
        # One panel per side: front edge at the placket, back edge wrapping the
        # hip. `plate` gives it thickness so the hem has an edge to draw.
        m.plate([
            (sx * 0.030, 1.06, 0.104), (sx * 0.150, 1.02, 0.086),
            (sx * 0.190, 0.760, 0.108), (sx * 0.070, 0.700, 0.130),
        ], (0.0, 0.0, 1.0), 0.014, hem, "L4")

        m.plate([
            (sx * 0.150, 1.02, 0.086), (sx * 0.176, 1.00, -0.072),
            (sx * 0.208, 0.762, -0.104), (sx * 0.190, 0.760, 0.108),
        ], (sx, 0.0, 0.0), 0.014, hem, "L4")

        m.plate([
            (sx * 0.176, 1.00, -0.072), (sx * 0.040, 1.04, -0.100),
            (sx * 0.052, 0.712, -0.126), (sx * 0.208, 0.762, -0.104),
        ], (0.0, 0.0, -1.0), 0.014, hem, "L4")

    # Shoulder yoke: a flat cape over the deltoids, which is the shape that
    # makes the coat read as clothing rather than as a second skin.
    for side, sx in (("L", 1.0), ("R", -1.0)):
        m.plate([
            (sx * 0.010, 1.430, 0.070), (sx * 0.196, 1.408, 0.052),
            (sx * 0.206, 1.300, 0.058), (sx * 0.014, 1.316, 0.078),
        ], (0.0, 0.0, 1.0), 0.016, A["chest"], "L4")

    # Collar: three panels standing off the neck, sodium on the inner face.
    m.plate([
        (0.078, 1.400, -0.030), (0.078, 1.470, -0.038),
        (-0.078, 1.470, -0.038), (-0.078, 1.400, -0.030),
    ], (0.0, 0.0, -1.0), 0.020, A["chest"], "L4")
    for side, sx in (("L", 1.0), ("R", -1.0)):
        m.plate([
            (sx * 0.062, 1.398, 0.052), (sx * 0.074, 1.474, 0.040),
            (sx * 0.078, 1.462, -0.036), (sx * 0.066, 1.392, -0.028),
        ], (sx, 0.0, 0.0), 0.016, A["chest"], "L4")


# -- hair --------------------------------------------------------------------

def _hair(m: Skin) -> None:
    """Hair that starts on the hairline, and four locks.

    The cap's bottom rim *is* the hairline ring of the skull: same curve, 8 mm
    proud of it, so there is a hard edge where the hair ends and the forehead
    begins instead of a blunt cap sitting on the top of a dome. Flat planes with
    hard ends, never strands: the anime read is one flat tone per lock and one
    line per edge.
    """
    _shell(m, [
        (HAIRLINE, 0.076, 0.074, 0.004),  # rim on the hairline, proud of it
        (1.706, 0.080, 0.080, 0.002),
        (1.744, 0.062, 0.064, 0.000),   # still wide this high: a crown with a
        (1.762, 0.030, 0.040, -0.004),  # corner on it, not a dome closing over
    ], "L4")

    # Fringe: one plane across the brow with three points cut into it, sitting
    # on the face plane rather than standing off it.
    a = A["head"]
    m.plate([
        (0.074, 1.664, 0.048), (0.074, 1.664, 0.082),
        (0.030, 1.628, 0.090), (0.000, 1.612, 0.094),
        (-0.030, 1.628, 0.090), (-0.074, 1.664, 0.082),
        (-0.074, 1.664, 0.048),
    ], (0.0, 0.0, 1.0), 0.012, a, "L4")

    # Two long locks at the temples, on hairA so they swing with the head.
    for side, sx in (("L", 1.0), ("R", -1.0)):
        m.plate([
            (sx * 0.076, 1.650, 0.050), (sx * 0.082, 1.646, -0.030),
            (sx * 0.070, 1.520, -0.048), (sx * 0.062, 1.536, 0.058),
        ], (sx, 0.0, 0.0), 0.014, A["hairA"], "L4")

    # The tail at the back: the one part that hangs, on hairB.
    m.plate([
        (0.062, 1.640, -0.080), (-0.062, 1.640, -0.080),
        (-0.048, 1.520, -0.116), (0.048, 1.520, -0.116),
    ], (0.0, 0.0, -1.0), 0.016, A["hairB"], "L4")
