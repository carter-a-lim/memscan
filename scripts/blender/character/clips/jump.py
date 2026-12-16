"""The jump: crouch, extend, hang, catch — 0.66 s, in place.

The four phases and their durations are the motion pass's own measurement
(200 ms crouch, 120 extend, 80 hang, 130 catch, plus the settle), so this clip
is authored to that rhythm and not to a guess. The vertical offset here is only
the crouch and the catch: the arc through the air belongs to the caller, which
is already staging it with its own keys.
"""

NAME = "jump"
SECONDS = 0.667
FPS = 24
LOOP = False

_STAND = {
    "spine": (0, 0, 0), "chest": (0, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
    "armLU": (2, 7, -6), "armLF": (10, 0, 0), "handL": (3, 0, 0),
    "armRU": (2, -7, 6), "armRF": (8, 0, 0), "handR": (3, 0, 0),
    "legLU": (0, 2, 0), "legLF": (-2, 0, 0), "footL": (1, 0, 0),
    "legRU": (0, -2, 0), "legRF": (0, 0, 0), "footR": (1, 0, 0),
    "hairA": (0, 0, 0), "hairB": (0, 0, 0), "coatTail": (0, 0, 0),
}

KEYS = [
    (0.00, _STAND, (0.0, 0.0, 0.0)),

    # 0.20 — the crouch. Knees forward over the toes, arms driven back, eyes
    # still up: the whole of the anticipation is in the two lines of the thighs.
    (0.208, {
        "spine": (22, 0, 0), "chest": (10, 0, 0), "neck": (-16, 0, 0), "head": (-6, 0, 0),
        "armLU": (-48, 10, -10), "armLF": (30, 0, 0), "handL": (6, 0, 0),
        "armRU": (-48, -10, 10), "armRF": (28, 0, 0), "handR": (6, 0, 0),
        "legLU": (50, 4, 0), "legLF": (-80, 0, 0), "footL": (30, 0, 0),
        "legRU": (50, -4, 0), "legRF": (-80, 0, 0), "footR": (30, 0, 0),
        "hairA": (10, 0, 0), "hairB": (6, 0, 0), "coatTail": (14, 0, 0),
    }, (0.0, -0.165, 0.0)),

    # 0.32 — the extension. Everything straight at once, toes last, arms up.
    (0.333, {
        "spine": (-6, 0, 0), "chest": (-3, 0, 0), "neck": (4, 0, 0), "head": (2, 0, 0),
        "armLU": (104, 12, -12), "armLF": (18, 0, 0), "handL": (-4, 0, 0),
        "armRU": (104, -12, 12), "armRF": (18, 0, 0), "handR": (-4, 0, 0),
        "legLU": (-14, 3, 0), "legLF": (-4, 0, 0), "footL": (-32, 0, 0),
        "legRU": (-14, -3, 0), "legRF": (-4, 0, 0), "footR": (-32, 0, 0),
        "hairA": (-18, 0, 0), "hairB": (-12, 0, 0), "coatTail": (-24, 0, 0),
    }, (0.0, 0.045, 0.0)),

    # 0.40 — the hang. Legs tuck under, arms go wide; nothing has weight.
    (0.417, {
        "spine": (-2, 0, 0), "chest": (-4, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
        "armLU": (58, 34, -14), "armLF": (26, 0, 0), "handL": (0, 0, 0),
        "armRU": (58, -34, 14), "armRF": (26, 0, 0), "handR": (0, 0, 0),
        "legLU": (26, 5, 0), "legLF": (-44, 0, 0), "footL": (-20, 0, 0),
        "legRU": (30, -5, 0), "legRF": (-40, 0, 0), "footR": (-20, 0, 0),
        "hairA": (-24, 0, 0), "hairB": (-16, 0, 0), "coatTail": (-30, 0, 0),
    }, (0.0, 0.020, 0.0)),

    # 0.53 — the catch. Both knees absorb, arms out for balance, chest up.
    (0.542, {
        "spine": (14, 0, 0), "chest": (7, 0, 0), "neck": (-9, 0, 0), "head": (-3, 0, 0),
        "armLU": (12, 40, -10), "armLF": (38, 0, 0), "handL": (4, 0, 0),
        "armRU": (12, -40, 10), "armRF": (38, 0, 0), "handR": (4, 0, 0),
        "legLU": (38, 4, 0), "legLF": (-58, 0, 0), "footL": (26, 0, 0),
        "legRU": (38, -4, 0), "legRF": (-58, 0, 0), "footR": (26, 0, 0),
        "hairA": (14, 0, 0), "hairB": (10, 0, 0), "coatTail": (18, 0, 0),
    }, (0.0, -0.105, 0.0)),

    (0.667, _STAND, (0.0, 0.0, 0.0)),
]
