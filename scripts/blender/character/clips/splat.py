"""The splat: the spread caught by the ground, 0.34 s, one shot.

It lands wider than it is tall, which is the one property the motion pass's QC
checks at contact. Everything here is thrown sideways, and the pose is authored
in the coronal plane rather than folded forward: a forward fold sends each arm's
swing axis toward the view vector, so the arms foreshorten and the head turns
away from the lens. Folding sideways instead keeps the shoulders' out axis
square to the camera, which is why every limb lies flat in the picture and the
side view stays half a metre deep.

The body goes over the hip as a diagonal, both arms past the horizontal, the
legs into a wide V, and the head hangs over to his left with the face turned
away. Nothing points up.

The quarter-height squash the greybox applies stays the caller's: scaling the
figure's root is the staging pass's, and this file does not touch it. This is
the pose that squash lands on, so it is authored at hip height and not lowered
into the floor — the squash is what puts him on the asphalt.

The overshoot at 0.167 is deliberate and is the widest frame in the clip: the
elbows and knees that are still soft at contact whip straight, a hand's width
past the settle on each side. A body that stops dead on the frame it touches
reads as a cut, not as an impact. The last two keys are identical so the caller
may hold or cross-fade it.

The feet are left unposed. The blockout's ankle cap is a 1 mm plate blended
between shin and foot, and any foot rotation shears it off the boot as a chip
that reads at sheet size.
"""

NAME = "splat"
SECONDS = 0.333
FPS = 24
LOOP = False

# The star's spread, unchanged: this clip is entered from that pose.
_ENTRY = {
    "spine": (-9, 0, 2), "chest": (-6, 0, 3), "neck": (-12, 0, 1), "head": (-7, 0, 1),
    "armLU": (24, 64, -18), "armLF": (32, 12, 0), "handL": (-8, 0, 0),
    "armRU": (18, -58, 18), "armRF": (26, -10, 0), "handR": (-6, 0, 0),
    "legLU": (20, 22, 0), "legLF": (-28, 0, 0), "footL": (-10, 0, 0),
    "legRU": (-14, -18, 0), "legRF": (-36, 0, 0), "footR": (-14, 0, 0),
    "hairA": (-118, 0, 0), "hairB": (-34, 0, 0), "coatTail": (-112, 0, 0),
}

# 0.083 — contact. Soft at the elbows and knees, so the overshoot has somewhere
# to go; the head already over to his left with the chin down.
_CONTACT = {
    "hips": (2, 10, 0),
    "spine": (14, 20, -3), "chest": (10, 14, 2), "neck": (6, 20, -4),
    "head": (4, 54, 44),
    "armLU": (0, 118, 0), "armLF": (12, 4, 0), "handL": (-10, 0, 0),
    "armRU": (14, -30, 0), "armRF": (10, -4, 0), "handR": (-12, 0, 0),
    "legLU": (-2, 72, 0), "legLF": (-6, -22, 0),
    "legRU": (4, -54, 0), "legRF": (-10, 20, 0),
    "hairA": (-8, 22, 0), "hairB": (-4, 11, 0), "coatTail": (-22, 12, 0),
}

# 0.167 — the overshoot. Every limb straight and level, the fold and the head a
# touch further over. Widest frame in the clip.
_OVERSHOOT = {
    "hips": (1, 12, 0),
    "spine": (16, 24, -4), "chest": (12, 16, 3), "neck": (4, 24, -5),
    "head": (2, 60, 48),
    "armLU": (-12, 138, 0), "armLF": (2, 2, 0), "handL": (-10, 0, 0),
    "armRU": (16, -36, 0), "armRF": (0, -2, 0), "handR": (-12, 0, 0),
    "legLU": (-4, 82, 0), "legLF": (-2, -6, 0),
    "legRU": (2, -56, 0), "legRF": (-6, 4, 0),
    "hairA": (-4, 28, 0), "hairB": (-2, 14, 0), "coatTail": (-34, 16, 0),
}

# 0.250 — it settles back in by a hand's width a side. Nothing bounces twice.
_SETTLE = {
    "hips": (2, 10, 0),
    "spine": (14, 20, -3), "chest": (10, 14, 2), "neck": (7, 18, -4),
    "head": (4, 51, 41),
    "armLU": (0, 113, 0), "armLF": (17, 4, 0), "handL": (-10, 0, 0),
    "armRU": (14, -26, 0), "armRF": (15, -4, 0), "handR": (-12, 0, 0),
    "legLU": (-2, 72, 0), "legLF": (-6, -29, 0),
    "legRU": (4, -52, 0), "legRF": (-10, 27, 0),
    "hairA": (-10, 20, 0), "hairB": (-5, 10, 0), "coatTail": (-16, 10, 0),
}

KEYS = [
    (0.000, _ENTRY, (0.0, 0.0, 0.0)),
    (0.083, _CONTACT, (0.0, -0.010, 0.0)),
    (0.167, _OVERSHOOT, (0.0, -0.020, 0.0)),
    (0.250, _SETTLE, (0.0, -0.012, 0.0)),
    (0.333, _SETTLE, (0.0, -0.012, 0.0)),
]
