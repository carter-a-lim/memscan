"""The blockout body: proportions first, surface later.

This is the figure at correct proportions with no detail — tapered prisms on the
rig's own joints, a flat coat, a flat head with no face. It exists so the six
clips can be judged against a body of the right mass before a single fold is
modelled, which is the order the brief asks for.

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

SIDES = 8
# A quarter-turn phase puts a flat face to +Z (his front) and another to -Z, so
# his silhouette is a plane and not a facet edge.
PHASE = math.pi / SIDES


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

    # Deltoid caps: the shoulder is the widest thing on him and the one place a
    # coat visibly hangs, so it gets its own wedge rather than a rounded tube.
    for side, sx in (("L", 1.0), ("R", -1.0)):
        m.box((sx * 0.178, 1.395, 0.0), (0.078, 0.085, 0.115), A[f"arm{side}U"], "L3", taper=0.72)

    # The sternum line: one flat plate proud of the chest, which is what the
    # halftone screen lands on and what reads at thirty metres.
    m.plate([
        (0.030, 1.30, 0.092), (-0.030, 1.30, 0.092),
        (-0.036, 1.06, 0.079), (0.036, 1.06, 0.079),
    ], (0.0, 0.0, 1.0), 0.012, A["chest"], "L4")


# -- neck and head -----------------------------------------------------------

def _neck_head(m: Skin) -> None:
    m.tube(0.0, 0.0, [
        (1.395, 0.050, 0.048, mix(A["chest"], A["neck"], 0.5)),
        (1.455, 0.044, 0.043, A["neck"]),
        (1.500, 0.046, 0.045, mix(A["neck"], A["head"], 0.6)),
    ], "L3", 6, PHASE)

    # The skull: pointed chin, wide cheek, square crown. Anime heads read from
    # the chin corner and the jaw plane, so the lower rings do the work and the
    # crown only has to be broad enough to hold hair.
    m.tube(0.0, 0.004, [
        (1.470, 0.030, 0.036, A["head"]),
        (1.500, 0.052, 0.056, A["head"]),
        (1.545, 0.066, 0.070, A["head"]),
        (1.600, 0.072, 0.076, A["head"]),
        (1.655, 0.070, 0.074, A["head"]),
        (1.700, 0.054, 0.058, A["head"]),
        (1.720, 0.026, 0.030, A["head"]),
    ], "L3", SIDES, PHASE)

    # The face plane: one blank plate, no features. Carter's likeness is his,
    # and the brief marks every identifiable feature TODO(carter) rather than
    # inventing one; a face here would be a guess drawn in geometry.
    m.plate([
        (0.058, 1.605, 0.078), (-0.058, 1.605, 0.078),
        (-0.052, 1.500, 0.070), (0.052, 1.500, 0.070),
    ], (0.0, 0.0, 1.0), 0.008, A["head"], "L3")


# -- arms --------------------------------------------------------------------

def _arms(m: Skin) -> None:
    for side, sx in (("L", 1.0), ("R", -1.0)):
        u, f, h = A[f"arm{side}U"], A[f"arm{side}F"], A[f"hand{side}"]
        x0, x1, x2 = sx * 0.19, sx * 0.202, sx * 0.208

        m.tube(x0, 0.0, [
            (1.420, 0.048, 0.048, mix(A["chest"], u, 0.5), (sx * 0.010, 0.0)),
            (1.330, 0.044, 0.044, u, (sx * 0.010, 0.0)),
            (1.230, 0.039, 0.039, u, (sx * 0.010, 0.0)),
            (1.140, 0.036, 0.036, mix(u, f, 0.5), (sx * 0.010, 0.0)),
        ], "L3", 6, PHASE)

        m.tube(x1, 0.0, [
            (1.130, 0.037, 0.037, mix(u, f, 0.5)),
            (1.030, 0.033, 0.033, f),
            (0.930, 0.028, 0.028, f),
            (0.880, 0.026, 0.026, mix(f, h, 0.55)),
        ], "L3", 6, PHASE)

        # Hand: a mitt, not fingers. At a third of frame height a finger is two
        # pixels and a folded mitt is a readable shape; fingers would cost
        # triangles the silhouette never returns.
        m.box((x2, 0.800, 0.004), (0.052, 0.108, 0.062), h, "L4", taper=0.82)


# -- legs --------------------------------------------------------------------

def _legs(m: Skin) -> None:
    for side, sx in (("L", 1.0), ("R", -1.0)):
        t, s = A[f"leg{side}U"], A[f"leg{side}F"]
        x = sx * 0.096

        m.tube(x, 0.0, [
            (0.940, 0.080, 0.082, mix(A["hips"], t, 0.45)),
            (0.840, 0.078, 0.080, t),
            (0.700, 0.068, 0.070, t),
            (0.560, 0.058, 0.060, t),
            (0.510, 0.055, 0.057, mix(t, s, 0.5)),
        ], "L3", SIDES, PHASE)

        m.tube(x, 0.0, [
            (0.500, 0.056, 0.058, mix(t, s, 0.5)),
            (0.400, 0.050, 0.052, s, (0.0, -0.004)),
            (0.280, 0.042, 0.044, s),
            (0.160, 0.034, 0.036, s),
            (0.100, 0.032, 0.034, mix(s, A[f"foot{side}"], 0.5)),
        ], "L3", SIDES, PHASE)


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
    """A blunt cap and four locks. Flat planes with hard ends, never strands:
    the anime read is one flat tone per lock and one line per edge."""
    m.tube(0.0, 0.004, [
        (1.600, 0.078, 0.082, A["head"]),
        (1.660, 0.078, 0.082, A["head"]),
        (1.706, 0.062, 0.066, A["head"]),
        (1.734, 0.030, 0.034, A["head"]),
    ], "L4", SIDES, PHASE, bottom=False)

    # Fringe: one plane across the brow with three points cut into it, tilted
    # forward so it catches the light differently from the cap behind it.
    a = A["head"]
    m.plate([
        (0.074, 1.648, 0.052), (0.074, 1.648, 0.086),
        (0.030, 1.610, 0.096), (0.000, 1.592, 0.100),
        (-0.030, 1.610, 0.096), (-0.074, 1.648, 0.086),
        (-0.074, 1.648, 0.052),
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
