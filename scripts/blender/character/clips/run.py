"""The run: one gait cycle, two footfalls, 0.69 s at 2.9 Hz.

The stride frequency is the one the motion pass measured off the build — the
camera's bob runs at 2.9 Hz scaled by his speed — so this cycle is authored at
2.9 steps a second and loops. A cycle is two steps, so 0.69 s.

Four poses, then the same four mirrored half a cycle later: a run is more
regular than anything else in the set, and mirroring is what keeps the second
half honest. In place; the vertical bob is the only root motion.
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


# t = 0, left foot contact.
_CONTACT = {
    "spine": (10, 0, 3), "chest": (6, 0, -5), "neck": (-8, 0, 2), "head": (-4, 0, 2),
    "armLU": (-30, 8, -8), "armLF": (88, 0, 0), "handL": (10, 0, 0),
    "armRU": (34, -9, 8), "armRF": (80, 0, 0), "handR": (10, 0, 0),
    "legLU": (36, 3, 0), "legLF": (-14, 0, 0), "footL": (4, 0, 0),
    "legRU": (-30, -3, 0), "legRF": (-58, 0, 0), "footR": (-10, 0, 0),
    "hairA": (-12, 0, 0), "hairB": (-8, 0, 0), "coatTail": (-16, 0, 0),
}

# t = 0.125, weight over the left foot: the whole body the lowest it gets.
_PUSH = {
    "spine": (11, 0, 1), "chest": (7, 0, -2), "neck": (-9, 0, 1), "head": (-4, 0, 1),
    "armLU": (-12, 7, -6), "armLF": (86, 0, 0), "handL": (8, 0, 0),
    "armRU": (16, -8, 6), "armRF": (84, 0, 0), "handR": (8, 0, 0),
    "legLU": (8, 3, 0), "legLF": (-10, 0, 0), "footL": (6, 0, 0),
    "legRU": (-14, -3, 0), "legRF": (-72, 0, 0), "footR": (-14, 0, 0),
    "hairA": (-9, 0, 0), "hairB": (-6, 0, 0), "coatTail": (-12, 0, 0),
}

# t = 0.25, left toe-off: the trailing leg is longest, the leading knee highest.
_TOEOFF = {
    "spine": (10, 0, -2), "chest": (6, 0, 3), "neck": (-8, 0, -1), "head": (-4, 0, -1),
    "armLU": (8, 6, -5), "armLF": (80, 0, 0), "handL": (6, 0, 0),
    "armRU": (-6, -7, 5), "armRF": (86, 0, 0), "handR": (6, 0, 0),
    "legLU": (-22, 2, 0), "legLF": (-32, 0, 0), "footL": (-2, 0, 0),
    "legRU": (18, -2, 0), "legRF": (-62, 0, 0), "footR": (-6, 0, 0),
    "hairA": (-7, 0, 0), "hairB": (-5, 0, 0), "coatTail": (-9, 0, 0),
}

# t = 0.375, airborne: nothing is carrying him, so the shape is his alone.
_FLIGHT = {
    "spine": (9, 0, -4), "chest": (5, 0, 5), "neck": (-7, 0, -2), "head": (-3, 0, -2),
    "armLU": (22, 5, -4), "armLF": (78, 0, 0), "handL": (5, 0, 0),
    "armRU": (-22, -6, 4), "armRF": (88, 0, 0), "handR": (5, 0, 0),
    "legLU": (-30, 2, 0), "legLF": (-62, 0, 0), "footL": (-8, 0, 0),
    "legRU": (34, -2, 0), "legRF": (-34, 0, 0), "footR": (2, 0, 0),
    "hairA": (-14, 0, 0), "hairB": (-10, 0, 0), "coatTail": (-18, 0, 0),
}

KEYS = [
    (0.000, _CONTACT, (0.0, -0.006, 0.0)),
    (0.083, _PUSH, (0.0, 0.006, 0.0)),
    (0.167, _TOEOFF, (0.0, -0.002, 0.0)),
    (0.250, _FLIGHT, (0.0, 0.014, 0.0)),
    (0.333, mirrored(_CONTACT), (0.0, -0.006, 0.0)),
    (0.417, mirrored(_PUSH), (0.0, 0.006, 0.0)),
    (0.500, mirrored(_TOEOFF), (0.0, -0.002, 0.0)),
    (0.583, mirrored(_FLIGHT), (0.0, 0.014, 0.0)),
    (0.667, _CONTACT, (0.0, -0.006, 0.0)),
]
