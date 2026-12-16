"""Standing, and the small drift that keeps a still figure alive.

Two seconds, loopable. The rig has no facial expression and never will, so
"standing" has to be body language: a breath in the chest, a half-degree of
weight shifting between the feet, and the coat hem a few milliseconds behind.

Angles are (fwd, out, twist) degrees in the convention `rig.quat_for` documents.
"""

NAME = "stand"
SECONDS = 2.417
FPS = 24
LOOP = True

KEYS = [
    (0.0, {
        "spine": (-1, 0, 0), "chest": (1, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
        "armLU": (2, 7, -6), "armLF": (9, 0, 0), "handL": (4, 0, 0),
        "armRU": (2, -7, 6), "armRF": (7, 0, 0), "handR": (4, 0, 0),
        "legLU": (0, 2, 0), "legLF": (-2, 0, 0), "footL": (1, 0, 0),
        "legRU": (0, -2, 0), "legRF": (0, 0, 0), "footR": (1, 0, 0),
        "hairA": (0, 0, 0), "hairB": (0, 0, 0), "coatTail": (0, 0, 0),
    }, None),
    (0.792, {
        "spine": (-2, 0, 1), "chest": (2, 0, 0), "neck": (1, 0, 1), "head": (-1, 0, 2),
        "armLU": (1, 8, -6), "armLF": (11, 0, 0), "handL": (5, 0, 0),
        "armRU": (3, -7, 6), "armRF": (6, 0, 0), "handR": (3, 0, 0),
        "legLU": (0, 2, 0), "legLF": (-3, 0, 0), "footL": (1, 0, 0),
        "legRU": (1, -2, 0), "legRF": (-1, 0, 0), "footR": (1, 0, 0),
        "hairA": (1, 0, 0), "hairB": (1, 0, 0), "coatTail": (-1, 0, 0),
    }, (0.004, -0.004, 0.0)),
    (1.583, {
        "spine": (-1, 0, -1), "chest": (0, 0, 0), "neck": (3, 0, -1), "head": (1, 0, -1),
        "armLU": (3, 6, -7), "armLF": (8, 0, 0), "handL": (3, 0, 0),
        "armRU": (1, -8, 7), "armRF": (9, 0, 0), "handR": (5, 0, 0),
        "legLU": (1, 2, 0), "legLF": (-1, 0, 0), "footL": (1, 0, 0),
        "legRU": (0, -2, 0), "legRF": (0, 0, 0), "footR": (1, 0, 0),
        "hairA": (-1, 0, 0), "hairB": (-1, 0, 0), "coatTail": (1, 0, 0),
    }, (-0.003, 0.002, 0.0)),
    (2.417, {
        "spine": (-1, 0, 0), "chest": (1, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
        "armLU": (2, 7, -6), "armLF": (9, 0, 0), "handL": (4, 0, 0),
        "armRU": (2, -7, 6), "armRF": (7, 0, 0), "handR": (4, 0, 0),
        "legLU": (0, 2, 0), "legLF": (-2, 0, 0), "footL": (1, 0, 0),
        "legRU": (0, -2, 0), "legRF": (0, 0, 0), "footR": (1, 0, 0),
        "hairA": (0, 0, 0), "hairB": (0, 0, 0), "coatTail": (0, 0, 0),
    }, None),
]
