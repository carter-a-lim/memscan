"""The star fall: spread, loose, held, and drifting so it is never a freeze.

1.2 s, loopable. Authored with **the root unrotated**: he is a standing spread
in his own frame, and the fall beat's room turn — no tilt, the coronal plane
laid across the lens — is the motion pass's, already tuned against the greybox
and not this thread's to change. Put the camera where the tuned rig wants it and
this pose reads.

The shape is an X in his coronal plane, and the terms that make it one are the
`out` terms: the left arm carries 20 degrees above the shoulder line, the right
arm hangs 26 below it, the left leg is the long trailing line and the right knee
is bent in the plane so its foot comes back under him. Elbows are soft, not
straight: the high forearm breaks 8 degrees down off its upper arm, the low one
a further 10, and the wrist falls on top of that. Straight arms were what made
the blockout read as a paper doll.

Every limb also lifts a little toward his front (`fwd` in the low twenties for
the arms, a dozen for the legs). On his back that is away from the ground, and
it keeps the silhouette inside the half-space in front of the coronal plane,
where the grey set's backdrop starts.

What moves is the drift: the left arm swings a few degrees out of plane, the
hair and the coat hem trail it by a fifth of a second, and the chest rolls a
little so the silhouette is never the same twice across the loop. The signals
are a sine on the arms and a cosine lagged on the hem — both smooth across the
seam, which is why the first key and the last are the same pose to the degree.
"""

NAME = "star"
SECONDS = 1.167
FPS = 24
LOOP = True

# The spread. Uneven on purpose — a symmetric star reads as a paper doll.
_SPREAD = {
    # The chest arches up off the floor, the neck and head go back past it and
    # the head tilts to his left, eyes up the wall.
    "spine": (5, 0, 3), "chest": (3, 0, -8), "neck": (-14, 6, 2), "head": (-24, 12, 8),
    # Left arm the high half of the X, right arm the low half, both elbows soft.
    "armLU": (24, 110, -14), "armLF": (12, -8, 0), "handL": (6, -4, 0),
    "armRU": (22, -64, 16), "armRF": (18, 10, 0), "handR": (10, 6, 0),
    # Left leg is the long trailing line; the right knee is bent in the plane,
    # so the knee is its widest point and the foot comes back under him.
    "legLU": (14, 54, 0), "legLF": (4, 2, 0), "footL": (-8, 12, 0),
    "legRU": (12, -38, 0), "legRF": (-10, 28, 0), "footR": (-4, -16, 0),
    # Hair and hem thrown up over his head by the fall.
    "hairA": (-132, 0, 6), "hairB": (-52, 0, 0), "coatTail": (-120, 0, -4),
}


def drift(arm, hem, roll):
    """One moment of the loop: the arms `arm` degrees further out of plane, the
    hair and hem `hem` degrees further up, the chest rolled `roll` degrees."""
    p = dict(_SPREAD)
    p["armLU"] = (24 + arm, 110 - arm * 0.35, -14 + arm * 0.6)
    p["armLF"] = (12 + arm * 0.7, -8, 0)
    p["armRU"] = (22 - arm * 0.6, -64 - arm * 0.25, 16)
    p["armRF"] = (18 + arm * 0.45, 10, 0)
    p["hairA"] = (-132 - hem * 0.7, 0, 6)
    p["hairB"] = (-52 - hem, 0, 0)
    p["coatTail"] = (-120 - hem * 1.15, 0, -4)
    p["chest"] = (3, 0, -8 + roll)
    p["spine"] = (5, 0, 3 + roll * 0.6)
    p["head"] = (-24, 12 - roll * 0.5, 8)
    p["legLU"] = (14 - hem * 0.10, 54 + hem * 0.30, 0)
    p["legRU"] = (12 + hem * 0.10, -38 - hem * 0.22, 0)
    return p


# Quarter-cycle keys: arm = A sin(2 pi t), hem = H cos(2 pi t - 1.08), which is
# a 0.2 s lag on a 1.167 s loop. Both are smooth across the seam, so the last
# key is the first to the degree.
KEYS = [
    (0.000, drift(0.0, 4.3, 2.6), (0.000, 0.004, 0.0)),
    (0.292, drift(7.0, 7.9, 0.0), (0.004, 0.008, 0.0)),
    (0.583, drift(0.0, -4.3, -2.6), (0.000, 0.002, 0.0)),
    (0.875, drift(-7.0, -7.9, 0.0), (-0.004, 0.006, 0.0)),
    (1.167, drift(0.0, 4.3, 2.6), (0.000, 0.004, 0.0)),
]
