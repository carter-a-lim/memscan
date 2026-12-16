"""The jump: crouch, extend, hang, catch — 0.67 s, in place.

The four phases and their durations are the motion pass's own measurement
(200 ms crouch, 120 extend, 80 hang, 130 catch, plus the settle), so this clip
is authored to that rhythm and not to a guess. The vertical offset here is only
the crouch and the catch: the arc through the air belongs to the caller, which
is already staging it with its own keys.

Read as four silhouettes rather than four sets of numbers. The crouch is a
loaded squat — hips behind the heels, chest over the knees, both arms driven
back past the hip line — so the extension can be the opposite extreme: one
frame of one tall narrow line, toes pointed, arms overhead. Nothing in the
air is symmetric; the catch is the only pose that takes weight again, and it
lands in a shallower bend than it left from.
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
    (0.000, _STAND, (0.0, 0.0, 0.0)),

    # 0.13 — the breakdown of the drop. Not a beat of its own: a squat shortens
    # the leg along a cosine, so the hips have to come down slower here than a
    # straight interpolation between standing and the crouch would take them,
    # or the boots sink through the floor on the way.
    (0.125, {
        "spine": (16, 0, 0), "chest": (8, 0, 0), "neck": (-14, 0, 0), "head": (-6, 0, 0),
        "armLU": (-30, 10, -8), "armLF": (8, 0, 0), "handL": (2, 0, 0),
        "armRU": (-30, -10, 8), "armRF": (8, 0, 0), "handR": (2, 0, 0),
        "legLU": (34, 4, 0), "legLF": (-56, 0, 0), "footL": (22, 0, 0),
        "legRU": (34, -4, 0), "legRF": (-56, 0, 0), "footR": (22, 0, 0),
        "hairA": (6, 0, 0), "hairB": (4, 0, 0), "coatTail": (10, 0, 0),
    }, (0.0, -0.097, 0.0)),

    # 0.21 — the crouch. A real squat, not a bend: the hips travel back and
    # down until the thigh is under the chest, the shins lean back past the
    # heels, and the arms swing behind the hip line. The head stays up, so the
    # line of the pose runs from the crown down the back to the trailing heel.
    (0.208, {
        "spine": (30, 0, 0), "chest": (14, 0, 0), "neck": (-26, 0, 0), "head": (-12, 0, 0),
        "armLU": (-34, 16, -12), "armLF": (6, 0, 0), "handL": (0, 0, 0),
        "armRU": (-30, -18, 12), "armRF": (8, 0, 0), "handR": (0, 0, 0),
        "legLU": (62, 5, 0), "legLF": (-96, 0, 0), "footL": (34, 0, 0),
        "legRU": (62, -5, 0), "legRF": (-96, 0, 0), "footR": (34, 0, 0),
        "hairA": (12, 0, 0), "hairB": (8, 0, 0), "coatTail": (20, 0, 0),
    }, (0.0, -0.282, 0.0)),

    # 0.25 — the breakdown of the drive. The legs are already two thirds open
    # while the arms are still coming forward, which is what makes the throw
    # read as one line from the trailing foot to the hands.
    (0.250, {
        "spine": (14, 0, 0), "chest": (6, 0, 0), "neck": (-10, 0, 0), "head": (-4, 0, 0),
        "armLU": (68, 10, -10), "armLF": (20, 0, 0), "handL": (-2, 0, 0),
        "armRU": (68, -10, 10), "armRF": (20, 0, 0), "handR": (-2, 0, 0),
        "legLU": (34, 4, 0), "legLF": (-54, 0, 0), "footL": (20, 0, 0),
        "legRU": (34, -4, 0), "legRF": (-54, 0, 0), "footR": (20, 0, 0),
        "hairA": (-4, 0, 0), "hairB": (-4, 0, 0), "coatTail": (-6, 0, 0),
    }, (0.0, -0.092, 0.0)),

    # 0.33 — the extension, one frame of everything straight: knees locked,
    # ankles pointed, both arms thrown up past the shoulders and barely wide.
    # The whole pose is a single line, and it is the tallest frame in the clip.
    (0.333, {
        "spine": (-8, 0, 0), "chest": (-5, 0, 0), "neck": (5, 0, 0), "head": (3, 0, 0),
        "armLU": (156, 8, -10), "armLF": (10, 0, 0), "handL": (-6, 0, 0),
        "armRU": (156, -8, 10), "armRF": (10, 0, 0), "handR": (-6, 0, 0),
        "legLU": (-8, 3, 0), "legLF": (2, 0, 0), "footL": (-36, 0, 0),
        "legRU": (-8, -3, 0), "legRF": (2, 0, 0), "footR": (-36, 0, 0),
        "hairA": (-24, 0, 0), "hairB": (-18, 0, 0), "coatTail": (-30, 0, 0),
    }, (0.0, 0.040, 0.0)),

    # 0.42 — the hang. Nothing is carrying him, so nothing lines up: both knees
    # come up, the left far harder than the right, the arms go wide out of
    # phase, the shoulders counter-twist, and hair and coat keep travelling up.
    (0.417, {
        "spine": (-2, 0, 9), "chest": (-4, 0, -7), "neck": (2, 0, 6), "head": (-4, 0, 8),
        "armLU": (118, 32, -16), "armLF": (26, 0, 0), "handL": (-4, 0, 0),
        "armRU": (30, -62, 18), "armRF": (40, 0, 0), "handR": (0, 0, 0),
        "legLU": (74, 6, 0), "legLF": (-104, 0, 0), "footL": (-30, 0, 0),
        "legRU": (46, -4, 0), "legRF": (-88, 0, 0), "footR": (-26, 0, 0),
        "hairA": (-30, 0, 0), "hairB": (-20, 0, 0), "coatTail": (-38, 0, 0),
    }, (0.0, 0.0, 0.0)),

    # 0.54 — the catch. Both knees take about twelve centimetres of the
    # landing under a chest that has come forward again, the stance widens, and
    # the arms open into a diagonal — the left thrown forward, the right back —
    # so the profile is not a plumb line.
    (0.542, {
        "spine": (22, 0, 5), "chest": (10, 0, -4), "neck": (-16, 0, 0), "head": (-4, 0, 0),
        "armLU": (40, 72, -14), "armLF": (22, 0, 0), "handL": (2, 0, 0),
        "armRU": (-30, -52, 14), "armRF": (36, 0, 0), "handR": (2, 0, 0),
        "legLU": (30, 12, 0), "legLF": (-60, 0, 0), "footL": (30, 0, 0),
        "legRU": (32, -12, 0), "legRF": (-62, 0, 0), "footR": (30, 0, 0),
        "hairA": (16, 0, 0), "hairB": (12, 0, 0), "coatTail": (22, 0, 0),
    }, (0.0, -0.115, 0.0)),

    # 0.58 — the recovery. The knees are still doing the work here, and the
    # root stays low enough to match them; it is the last quarter that straightens.
    (0.583, {
        "spine": (12, 0, 0), "chest": (6, 0, 0), "neck": (-8, 0, 0), "head": (-2, 0, 0),
        "armLU": (26, 40, -10), "armLF": (30, 0, 0), "handL": (4, 0, 0),
        "armRU": (0, -44, 10), "armRF": (34, 0, 0), "handR": (4, 0, 0),
        "legLU": (18, 4, 0), "legLF": (-40, 0, 0), "footL": (22, 0, 0),
        "legRU": (18, -4, 0), "legRF": (-40, 0, 0), "footR": (22, 0, 0),
        "hairA": (8, 0, 0), "hairB": (6, 0, 0), "coatTail": (12, 0, 0),
    }, (0.0, -0.050, 0.0)),

    (0.667, _STAND, (0.0, 0.0, 0.0)),
]
