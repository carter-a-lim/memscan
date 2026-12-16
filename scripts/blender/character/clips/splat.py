"""The splat: the spread caught by the ground, 0.34 s, one shot.

It lands wider than it is tall, which is the one property the motion pass's QC
checks at contact. The clip gets the *pose* there — limbs thrown out sideways,
head down, spine crunched, nothing held back. The quarter-height squash the
greybox applies stays the caller's: scaling the figure's root is a staging
decision that belongs with the camera's catch, and this thread does not own it.

The overshoot at 0.16 is deliberate. A body that stops dead on the frame it
touches reads as a cut, not as an impact.
"""

NAME = "splat"
SECONDS = 0.333
FPS = 24
LOOP = False

_ENTRY = {
    "spine": (-8, 0, 2), "chest": (-5, 0, 3), "neck": (-10, 0, 1), "head": (-6, 0, 1),
    "armLU": (24, 64, -18), "armLF": (32, 12, 0), "handL": (-8, 0, 0),
    "armRU": (18, -58, 18), "armRF": (26, -10, 0), "handR": (-6, 0, 0),
    "legLU": (20, 22, 0), "legLF": (-28, 0, 0), "footL": (-10, 0, 0),
    "legRU": (-14, -18, 0), "legRF": (-36, 0, 0), "footR": (-14, 0, 0),
    "hairA": (-118, 0, 0), "hairB": (-34, 0, 0), "coatTail": (-112, 0, 0),
}

KEYS = [
    (0.00, _ENTRY, (0.0, 0.0, 0.0)),

    # 0.08 — contact. The limbs go out flat, the head drops, the spine folds
    # the last of his length into the floor.
    (0.083, {
        "spine": (26, 0, 0), "chest": (16, 0, 0), "neck": (-22, 0, 0), "head": (-10, 0, 0),
        "armLU": (10, 92, -10), "armLF": (16, 24, 0), "handL": (-14, 0, 0),
        "armRU": (6, -88, 10), "armRF": (12, -22, 0), "handR": (-12, 0, 0),
        "legLU": (8, 54, 0), "legLF": (-14, 0, 0), "footL": (-18, 0, 0),
        "legRU": (-6, -50, 0), "legRF": (-18, 0, 0), "footR": (-20, 0, 0),
        "hairA": (-40, 0, 0), "hairB": (-14, 0, 0), "coatTail": (-30, 0, 0),
    }, (0.0, -0.030, 0.0)),

    # 0.16 — the overshoot: two frames wider than the landing, which is what
    # makes weight read.
    (0.167, {
        "spine": (30, 0, 0), "chest": (19, 0, 0), "neck": (-24, 0, 0), "head": (-12, 0, 0),
        "armLU": (6, 104, -6), "armLF": (10, 30, 0), "handL": (-18, 0, 0),
        "armRU": (2, -100, 6), "armRF": (6, -28, 0), "handR": (-16, 0, 0),
        "legLU": (4, 66, 0), "legLF": (-10, 0, 0), "footL": (-22, 0, 0),
        "legRU": (-2, -62, 0), "legRF": (-14, 0, 0), "footR": (-24, 0, 0),
        "hairA": (-26, 0, 0), "hairB": (-8, 0, 0), "coatTail": (-18, 0, 0),
    }, (0.0, -0.046, 0.0)),

    # 0.26 — it settles back in by a hand's width. Nothing bounces twice.
    (0.250, {
        "spine": (27, 0, 0), "chest": (17, 0, 0), "neck": (-22, 0, 0), "head": (-11, 0, 0),
        "armLU": (8, 96, -8), "armLF": (12, 26, 0), "handL": (-16, 0, 0),
        "armRU": (4, -92, 8), "armRF": (8, -24, 0), "handR": (-14, 0, 0),
        "legLU": (6, 60, 0), "legLF": (-12, 0, 0), "footL": (-20, 0, 0),
        "legRU": (-4, -56, 0), "legRF": (-16, 0, 0), "footR": (-22, 0, 0),
        "hairA": (-32, 0, 0), "hairB": (-11, 0, 0), "coatTail": (-24, 0, 0),
    }, (0.0, -0.038, 0.0)),

    (0.333, {
        "spine": (27, 0, 0), "chest": (17, 0, 0), "neck": (-22, 0, 0), "head": (-11, 0, 0),
        "armLU": (8, 96, -8), "armLF": (12, 26, 0), "handL": (-16, 0, 0),
        "armRU": (4, -92, 8), "armRF": (8, -24, 0), "handR": (-14, 0, 0),
        "legLU": (6, 60, 0), "legLF": (-12, 0, 0), "footL": (-20, 0, 0),
        "legRU": (-4, -56, 0), "legRF": (-16, 0, 0), "footR": (-22, 0, 0),
        "hairA": (-32, 0, 0), "hairB": (-11, 0, 0), "coatTail": (-24, 0, 0),
    }, (0.0, -0.038, 0.0)),
]
