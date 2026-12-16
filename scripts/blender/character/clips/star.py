"""The star fall: spread, loose, held, and drifting so it is never a freeze.

1.2 s, loopable. Authored with **the root unrotated**: he is a standing spread
in his own frame, and the fall beat's room turn — no tilt, the coronal plane
laid across the lens — is the motion pass's, already tuned against the greybox
and not this thread's to change. Put the camera where the tuned rig wants it and
this pose reads.

What moves is the drift: an arm drifting a few degrees out of plane, the hem and
the hair lagging behind it by roughly a fifth of a second, and the chest rolling
a little so the silhouette is never the same twice across the loop.
"""

NAME = "star"
SECONDS = 1.167
FPS = 24
LOOP = True

# The spread: arms out and back, legs apart and uneven, hair and hem lifted.
# Uneven on purpose — a symmetric star reads as a paper doll.
_SPREAD = {
    "spine": (-9, 0, 2), "chest": (-6, 0, 3), "neck": (-12, 0, 1), "head": (-7, 0, 1),
    "armLU": (24, 64, -18), "armLF": (32, 12, 0), "handL": (-8, 0, 0),
    "armRU": (18, -58, 18), "armRF": (26, -10, 0), "handR": (-6, 0, 0),
    "legLU": (20, 22, 0), "legLF": (-28, 0, 0), "footL": (-10, 0, 0),
    "legRU": (-14, -18, 0), "legRF": (-36, 0, 0), "footR": (-14, 0, 0),
    "hairA": (-118, 0, 0), "hairB": (-34, 0, 0), "coatTail": (-112, 0, 0),
}


def drift(da, dl, dh, roll):
    """One moment of the loop: arms `da` degrees further out, legs `dl`, hair
    and hem `dh` further up, the chest rolled `roll` degrees."""
    p = dict(_SPREAD)
    p["armLU"] = (24 + da * 0.4, 64 + da, -18)
    p["armRU"] = (18 + da * 0.3, -58 - da, 18)
    p["armLF"] = (32 - da * 0.6, 12, 0)
    p["armRF"] = (26 - da * 0.5, -10, 0)
    p["legLU"] = (20 + dl, 22 + dl * 0.4, 0)
    p["legRU"] = (-14 - dl * 0.8, -18 - dl * 0.4, 0)
    p["hairA"] = (-118 - dh, 0, 0)
    p["hairB"] = (-34 - dh * 0.6, 0, 0)
    p["coatTail"] = (-112 - dh * 1.2, 0, 0)
    p["chest"] = (-6, 0, 3 + roll)
    p["spine"] = (-9, 0, 2 + roll * 0.5)
    return p


KEYS = [
    (0.0, drift(0, 0, 0, 0), (0.0, 0.0, 0.0)),
    (0.292, drift(7, 4, 6, 2), (0.0, 0.012, 0.0)),
    (0.583, drift(-4, -3, -5, 0), (0.0, -0.008, 0.0)),
    (0.875, drift(-9, -6, -8, -2), (0.0, 0.006, 0.0)),
    (1.167, drift(0, 0, 0, 0), (0.0, 0.0, 0.0)),
]
