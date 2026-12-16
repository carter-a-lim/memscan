"""The stand-up: flat on his back to his feet, 0.90 s, one shot.

The crash beat gives him 3.9 s to be flat and 4.6 s to be up, so this is the
0.7–0.9 s of work in between: a sit-up onto a hand, a foot under him, and a rise
that leans forward until his weight is over it.

The root bone carries the whole get-up — from −90° (flat on his back, head
away) through the sit to 0° — because the figure is one hierarchy and there is
no second pivot to cheat with.
"""

NAME = "standup"
SECONDS = 0.917
FPS = 24
LOOP = False

_UP = {
    "spine": (0, 0, 0), "chest": (0, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
    "armLU": (2, 7, -6), "armLF": (10, 0, 0), "handL": (3, 0, 0),
    "armRU": (2, -7, 6), "armRF": (8, 0, 0), "handR": (3, 0, 0),
    "legLU": (0, 2, 0), "legLF": (-2, 0, 0), "footL": (1, 0, 0),
    "legRU": (0, -2, 0), "legRF": (0, 0, 0), "footR": (1, 0, 0),
    "hairA": (0, 0, 0), "hairB": (0, 0, 0), "coatTail": (0, 0, 0),
}


def lie(spine=6, legs=8, arms=44, head=12, pitch=-90):
    p = dict(_UP)
    p["root"] = (pitch, 0, 0)
    p["spine"] = (spine, 0, 0)
    p["chest"] = (-spine * 0.6, 0, 0)
    p["neck"] = (head, 0, 0)
    p["head"] = (head * 0.5, 0, 0)
    p["armLU"] = (arms, 58, -12)
    p["armRU"] = (arms, -54, 12)
    p["armLF"] = (14, 10, 0)
    p["armRF"] = (12, -10, 0)
    p["legLU"] = (legs, 16, 0)
    p["legRU"] = (-legs, -14, 0)
    p["legLF"] = (-16, 0, 0)
    p["legRF"] = (-12, 0, 0)
    p["hairA"] = (-96, 0, 0)
    p["hairB"] = (-30, 0, 0)
    p["coatTail"] = (-92, 0, 0)
    return p


KEYS = [
    # Flat. The hair and the hem are still where the impact left them.
    (0.00, lie(), (0.0, 0.145, 0.0)),

    # 0.18 — the head comes up first. That is what makes it a decision.
    (0.167, {
        **lie(spine=30, legs=10, arms=50, head=-6, pitch=-76),
        "legLU": (18, 16, 0), "legLF": (-30, 0, 0),
        "legRU": (-4, -14, 0), "legRF": (-46, 0, 0),
    }, (0.0, 0.155, 0.0)),

    # 0.40 — sat up, weight on one hand, one knee coming under.
    (0.417, {
        "root": (-58, 0, 0),
        "spine": (52, 0, 0), "chest": (22, 0, 0), "neck": (-10, 0, 0), "head": (6, 0, 0),
        "armLU": (-34, 46, -14), "armLF": (20, 0, 0), "handL": (22, 0, 0),
        "armRU": (-20, -34, 12), "armRF": (44, 0, 0), "handR": (10, 0, 0),
        "legLU": (-58, 12, 0), "legLF": (-96, 0, 0), "footL": (26, 0, 0),
        "legRU": (-30, -10, 0), "legRF": (-46, 0, 0), "footR": (10, 0, 0),
        "hairA": (-30, 0, 0), "hairB": (-12, 0, 0), "coatTail": (-24, 0, 0),
    }, (0.0, 0.150, 0.0)),

    # 0.62 — a crouch, both feet under him, hands off the floor.
    (0.625, {
        "root": (-24, 0, 0),
        "spine": (34, 0, 0), "chest": (14, 0, 0), "neck": (-18, 0, 0), "head": (-4, 0, 0),
        "armLU": (26, 24, -10), "armLF": (52, 0, 0), "handL": (10, 0, 0),
        "armRU": (20, -22, 10), "armRF": (48, 0, 0), "handR": (10, 0, 0),
        "legLU": (62, 6, 0), "legLF": (-96, 0, 0), "footL": (40, 0, 0),
        "legRU": (58, -6, 0), "legRF": (-92, 0, 0), "footR": (38, 0, 0),
        "hairA": (-14, 0, 0), "hairB": (-8, 0, 0), "coatTail": (-8, 0, 0),
    }, (0.0, 0.030, 0.0)),

    # 0.78 — the rise. Overshoots the vertical by a degree and a half, because
    # a body that stops exactly at standing reads as a pose held by a machine.
    (0.792, {
        "root": (-6, 0, 0),
        "spine": (-4, 0, 0), "chest": (-2, 0, 0), "neck": (4, 0, 0), "head": (2, 0, 0),
        "armLU": (8, 10, -8), "armLF": (16, 0, 0), "handL": (4, 0, 0),
        "armRU": (8, -10, 8), "armRF": (14, 0, 0), "handR": (4, 0, 0),
        "legLU": (8, 3, 0), "legLF": (-12, 0, 0), "footL": (4, 0, 0),
        "legRU": (6, -3, 0), "legRF": (-10, 0, 0), "footR": (4, 0, 0),
        "hairA": (8, 0, 0), "hairB": (5, 0, 0), "coatTail": (10, 0, 0),
    }, (0.0, 0.004, 0.0)),

    (0.917, _UP, (0.0, 0.0, 0.0)),
]
