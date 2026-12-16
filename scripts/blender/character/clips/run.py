"""The run: one gait cycle, two footfalls, 0.667 s at 3.0 steps/s.

The stride frequency is the one the motion pass measured off the build — the
camera's bob runs at 2.9 Hz scaled by his speed — so this cycle is authored at
3.0 steps a second and loops. A cycle is two steps, so 0.667 s, sixteen frames.

Four poses, then the same four mirrored half a cycle later: a run is more
regular than anything else in the set, and mirroring is what keeps the second
half honest. In place; the vertical bob is the only root motion, 2.8 cm peak to
peak, lowest at midstance and highest in flight, so the camera's own bob lands
on the same phase.

What makes it a run and not a fast walk, in the order the silhouette shows it:
the thigh sweeps 74 degrees, the recovery knee folds past a right angle with the
heel at the buttock, the elbows stay inside 85 to 95 degrees all cycle, the
chest turns against the pelvis, and the head stays level over all of it. The hem
and the hair are authored a key late: they turn around two frames after the hips
do.
"""

NAME = "run"
SECONDS = 0.667
FPS = 24
LOOP = True

CENTRAL = ("spine", "chest", "neck", "head", "hips", "hairA", "hairB", "coatTail")
SWAP = {
    "armLU": "armRU", "armRU": "armLU", "armLF": "armRF", "armRF": "armLF",
    "handL": "handR", "handR": "handL",
    "legLU": "legRU", "legRU": "legLU", "legLF": "legRF", "legRF": "legLF",
    "footL": "footR", "footR": "footL",
}


def mirrored(pose):
    """The other half of the cycle: limbs swap sides and every sideways angle
    reverses. `fwd` is the one term a mirror leaves alone — both arms swing
    forward, they just do it out of phase."""
    out = {}
    for bone, (fwd, out_deg, twist) in pose.items():
        target = SWAP.get(bone, bone)
        out[target] = (fwd, -out_deg, -twist)
    return out


# t = 0, left foot contact. The left leg is the longest it gets — thigh forward,
# shank reaching for the floor, foot flattening onto it — while the right has
# already folded up behind him with the heel against the seat of the coat.
# Shoulders are turned the other way from the pelvis, so the right arm, at its
# furthest forward, is the one in front.
_CONTACT = {
    "hips": (-2, -1.5, -5), "spine": (13, 0, 2), "chest": (7, 0, 6),
    "neck": (-11, 0, -1), "head": (-8, 0, -2),
    "armLU": (-36, 12, -6), "armLF": (95, 0, 0), "handL": (6, 0, 0),
    "armRU": (42, -12, 6), "armRF": (88, 0, 0), "handR": (6, 0, 0),
    "legLU": (18, 6, 0), "legLF": (-22, 0, 0), "footL": (2, 0, 0),
    "legRU": (-30, -12, 0), "legRF": (-96, 0, 0), "footR": (-14, 0, 0),
    "hairA": (-18, 0, 0), "hairB": (-14, 0, 0), "coatTail": (-22, 0, 0),
}

# t = 0.083, weight over the left foot: the lowest point of the cycle, the
# pelvis turning under, the right knee still folded as it starts forward.
_PUSH = {
    "hips": (0, -1, -4), "spine": (14, 0, 2), "chest": (8, 0, 5),
    "neck": (-12, 0, -1), "head": (-8, 0, -1),
    "armLU": (-22, 10, -5), "armLF": (93, 0, 0), "handL": (5, 0, 0),
    "armRU": (26, -10, 5), "armRF": (89, 0, 0), "handR": (5, 0, 0),
    "legLU": (12, 4, 0), "legLF": (-30, 0, 0), "footL": (6, 0, 0),
    "legRU": (-8, -13, 0), "legRF": (-88, 0, 0), "footR": (-18, 0, 0),
    "hairA": (-13, 0, 0), "hairB": (-10, 0, 0), "coatTail": (-16, 0, 0),
}

# t = 0.167, left toe-off: the left leg drives out behind him and the right
# thigh has come through under the body, knee still carrying the fold.
_TOEOFF = {
    "hips": (2, 1, 0), "spine": (13, 0, 0), "chest": (7, 0, 0),
    "neck": (-11, 0, 0), "head": (-8, 0, 0),
    "armLU": (10, 8, -4), "armLF": (90, 0, 0), "handL": (4, 0, 0),
    "armRU": (-18, -8, 4), "armRF": (92, 0, 0), "handR": (4, 0, 0),
    "legLU": (-24, 4, 0), "legLF": (-14, 0, 0), "footL": (-20, 0, 0),
    "legRU": (34, -13, 0), "legRF": (-70, 0, 0), "footR": (-14, 0, 0),
    "hairA": (-7, 0, 0), "hairB": (-5, 0, 0), "coatTail": (-8, 0, 0),
}

# t = 0.25, airborne and the highest he gets: nothing carries him, so the shape
# is his alone. The left knee has snapped shut to its full fold, the right leg
# is out in front and unfolding to meet the floor. Shoulders are through the
# middle of their turn as the hips reach the far end of theirs.
_FLIGHT = {
    "hips": (1, 1.5, 4), "spine": (12, 0, -2), "chest": (6, 0, -5),
    "neck": (-10, 0, 1), "head": (-7, 0, 1),
    "armLU": (28, 8, -3), "armLF": (89, 0, 0), "handL": (3, 0, 0),
    "armRU": (-34, -8, 3), "armRF": (93, 0, 0), "handR": (3, 0, 0),
    "legLU": (-34, 4, 0), "legLF": (-104, 0, 0), "footL": (-12, 0, 0),
    "legRU": (40, -5, 0), "legRF": (-34, 0, 0), "footR": (8, 0, 0),
    "hairA": (-12, 0, 0), "hairB": (-9, 0, 0), "coatTail": (-15, 0, 0),
}

KEYS = [
    (0.000, _CONTACT, (0.0, -0.010, 0.0)),
    (0.083, _PUSH, (0.0, -0.014, 0.0)),
    (0.167, _TOEOFF, (0.0, 0.000, 0.0)),
    (0.250, _FLIGHT, (0.0, 0.014, 0.0)),
    (0.333, mirrored(_CONTACT), (0.0, -0.010, 0.0)),
    (0.417, mirrored(_PUSH), (0.0, -0.014, 0.0)),
    (0.500, mirrored(_TOEOFF), (0.0, 0.000, 0.0)),
    (0.583, mirrored(_FLIGHT), (0.0, 0.014, 0.0)),
    (0.667, _CONTACT, (0.0, -0.010, 0.0)),
]
