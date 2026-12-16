"""The letterforms for CARTER LIM, as extruded geometry.

Not a font, and deliberately not: the site must carry no typeface it does not
own, and a webfont painted into a texture draws the *fallback* face inside the
worker renderer — on the one asset that carries his name. So the alphabet here is
our own, drawn as strokes on a unit grid and extruded into prisms. It is inside
the ink pass because it is geometry, which a bitmap never is.

Geometry, in units of cap height. x runs right from the glyph's origin, y up from
the baseline, and both are multiplied by `CAP` in the builder. Each glyph is a
list of polylines; a polyline of two points is one stroke.

The set is the one `CARTER LIM` needs, plus the digits and the punctuation a
subtitle will want when Carter writes one. Adding a glyph is adding a list.
"""

from __future__ import annotations

import math

# A geometric sans with one idea: every terminal is square, every curve is a
# polyline of eight segments, and the counter of an R or a C is drawn rather than
# suggested. Stroke weight 0.16 of cap makes a 6 m letter a 0.75 m bar, which at
# 39 px of cap on screen is 5 px — a bar that survives the ink pass and still
# looks like sodium signage rather than hairline type.
CAP = 6.0
STROKE = 0.16
DEPTH = 0.72
# Space between two glyphs, measured ink to ink, in cap units. Not a side
# bearing: the letters are placed by their own ink bounds, so a wide A and a
# narrow I keep the same gap between them and the line stops drifting apart
# wherever a thin letter lands.
GAP = 0.16
SPACE = 0.46
WIDTH = 0.72

_ARC = 12


def _arc(cx, cy, rx, ry, a0, a1, n=_ARC):
    return [
        (cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
         cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n)))
        for i in range(n + 1)
    ]


GLYPHS: dict[str, list[list[tuple[float, float]]]] = {
    # The apex sits at 0.80, not on the cap line: the two legs meet at a 40 degree
    # point and a mitre there reaches three half-bars past the vertex, so a vertex
    # on the cap line would put a spike 0.7 m above every other letter's top. At
    # 0.80 the mitre lands on the cap line, which is how the letter is drawn.
    "A": [
        [(0.00, 0.0), (0.36, 0.80), (0.72, 0.0)],
        [(0.13, 0.33), (0.59, 0.33)],
    ],
    "C": [
        _arc(0.36, 0.5, 0.34, 0.5, 52, 308),
    ],
    "E": [
        [(0.66, 0.0), (0.09, 0.0), (0.09, 1.0), (0.68, 1.0)],
        [(0.09, 0.50), (0.58, 0.50)],
    ],
    "I": [
        [(0.36, 0.0), (0.36, 1.0)],
    ],
    "L": [
        [(0.09, 1.0), (0.09, 0.0)],
        [(0.09, 0.0), (0.66, 0.0)],
    ],
    "M": [
        [(0.08, 0.0), (0.08, 1.0)],
        [(0.08, 1.0), (0.36, 0.44)],
        [(0.36, 0.44), (0.64, 1.0)],
        [(0.64, 1.0), (0.64, 0.0)],
    ],
    # One run draws the stem and the bowl together, so the counter is a mitred
    # corner and not two square ends crossing. The leg starts on the bowl's
    # bottom edge, which is what makes its first cap disappear into the stroke.
    "R": [
        [(0.09, 0.0), (0.09, 1.0), (0.46, 1.0), (0.64, 0.86), (0.64, 0.63), (0.46, 0.50), (0.09, 0.50)],
        [(0.38, 0.50), (0.66, 0.0)],
    ],
    "T": [
        [(0.00, 1.0), (0.72, 1.0)],
        [(0.36, 1.0), (0.36, 0.0)],
    ],
    "S": [
        [
            (0.63, 0.84), (0.48, 1.00), (0.26, 1.00), (0.11, 0.87),
            (0.11, 0.70), (0.26, 0.58), (0.46, 0.50), (0.61, 0.38),
            (0.63, 0.20), (0.50, 0.05), (0.28, 0.00), (0.09, 0.14),
        ],
    ],
    "N": [
        [(0.09, 0.0), (0.09, 1.0)],
        [(0.63, 0.0), (0.63, 1.0)],
        [(0.09, 1.0), (0.63, 0.0)],
    ],
    "O": [_arc(0.36, 0.5, 0.33, 0.5, 0, 360)],
    "U": [
        [
            (0.09, 1.00), (0.09, 0.30), (0.14, 0.12), (0.27, 0.01),
            (0.45, 0.01), (0.58, 0.12), (0.63, 0.30), (0.63, 1.00),
        ],
    ],
    " ": [],
    ".": [
        [(0.30, 0.0), (0.42, 0.0)],
    ],
    "-": [
        [(0.14, 0.42), (0.58, 0.42)],
    ],
    "0": [_arc(0.36, 0.5, 0.30, 0.5, 0, 360)],
    "1": [
        [(0.18, 0.82), (0.38, 1.0), (0.38, 0.0)],
    ],
    # The bowl hands over to a diagonal that reaches the baseline at the right,
    # then the foot runs back left. Dropping straight down instead reads as a C
    # with a rule under it, which is what the first full-set sheet showed.
    "2": [
        _arc(0.36, 0.70, 0.27, 0.30, -18, 198) + [(0.64, 0.0), (0.09, 0.0)],
    ],
    # The rest of the set, drawn to the same rules: a run turns a corner by being
    # one polyline, and where two runs meet, the one that ends starts *on* the
    # other's centre line so its cap disappears inside that stroke instead of
    # crossing it. Two bars sharing a plane is the defect that draws a seam.
    "B": [
        [(0.09, 0.0), (0.09, 1.0)],
        [(0.09, 1.0), (0.44, 1.0), (0.58, 0.90), (0.58, 0.55)],
        [(0.09, 0.55), (0.60, 0.55), (0.64, 0.44), (0.64, 0.18), (0.48, 0.0), (0.09, 0.0)],
    ],
    "D": [
        [(0.09, 0.0), (0.09, 1.0), (0.40, 1.0), (0.62, 0.80), (0.62, 0.20), (0.40, 0.0), (0.09, 0.0)],
    ],
    # F is a stem, a top arm and a middle arm. It was the E's definition with the
    # middle arm moved, which drew an E — the sheet caught it at 93 px, no check
    # would have.
    "F": [
        [(0.66, 1.0), (0.09, 1.0), (0.09, 0.0)],
        [(0.09, 0.52), (0.58, 0.52)],
    ],
    "G": [
        _arc(0.36, 0.5, 0.30, 0.5, 45, 330) + [(0.64, 0.50), (0.44, 0.50)],
    ],
    "H": [
        [(0.09, 0.0), (0.09, 1.0)],
        [(0.63, 0.0), (0.63, 1.0)],
        [(0.09, 0.50), (0.63, 0.50)],
    ],
    "J": [
        [(0.55, 1.0), (0.55, 0.26), (0.47, 0.07), (0.32, 0.0), (0.16, 0.06)],
    ],
    "K": [
        [(0.09, 0.0), (0.09, 1.0)],
        [(0.62, 1.0), (0.12, 0.44)],
        [(0.26, 0.58), (0.64, 0.0)],
    ],
    "P": [
        [(0.09, 0.0), (0.09, 1.0), (0.46, 1.0), (0.63, 0.87), (0.63, 0.60), (0.46, 0.47), (0.09, 0.47)],
    ],
    "Q": [
        _arc(0.36, 0.5, 0.33, 0.5, 0, 360),
        [(0.56, 0.30), (0.70, 0.0)],
    ],
    "V": [
        [(0.02, 1.0), (0.36, 0.0), (0.70, 1.0)],
    ],
    "W": [
        [(0.02, 1.0), (0.20, 0.0), (0.36, 0.60), (0.52, 0.0), (0.70, 1.0)],
    ],
    # X crosses itself, which no hidden cap can solve: the two diagonals would
    # share a plane over the whole middle of the letter. So the second diagonal
    # is drawn as two stubs that stop on the first one's centre line, one at a
    # fifth above the crossing and one below, and the crossing stays one bar deep.
    "X": [
        [(0.05, 1.0), (0.67, 0.0)],
        [(0.67, 1.0), (0.310, 0.58)],
        [(0.391, 0.45), (0.05, 0.0)],
    ],
    "Y": [
        [(0.05, 1.0), (0.36, 0.52), (0.67, 1.0)],
        [(0.36, 0.52), (0.36, 0.0)],
    ],
    "Z": [
        [(0.09, 1.0), (0.66, 1.0), (0.09, 0.0), (0.66, 0.0)],
    ],
    "3": [
        [
            (0.14, 0.90), (0.30, 1.00), (0.48, 0.98), (0.60, 0.85),
            (0.58, 0.68), (0.42, 0.55), (0.58, 0.42), (0.62, 0.24),
            (0.52, 0.06), (0.32, 0.00), (0.12, 0.10),
        ],
    ],
    "4": [
        [(0.50, 1.0), (0.50, 0.0)],
        [(0.50, 0.86), (0.06, 0.28), (0.68, 0.28)],
    ],
    "5": [
        [
            (0.62, 1.00), (0.16, 1.00), (0.16, 0.58), (0.40, 0.58),
            (0.58, 0.46), (0.62, 0.26), (0.50, 0.06), (0.30, 0.00), (0.12, 0.10),
        ],
    ],
    "6": [
        [(0.56, 1.0), (0.38, 0.70), (0.24, 0.48), (0.20, 0.30)],
        _arc(0.40, 0.26, 0.24, 0.26, 0, 360),
    ],
    "7": [
        [(0.10, 1.0), (0.66, 1.0), (0.28, 0.0)],
    ],
    "8": [
        _arc(0.36, 0.76, 0.20, 0.24, 0, 360),
        _arc(0.36, 0.26, 0.24, 0.26, 0, 360),
    ],
    "9": [
        _arc(0.36, 0.74, 0.24, 0.24, 0, 360),
        [(0.60, 0.74), (0.56, 0.52), (0.44, 0.30), (0.34, 0.10), (0.30, 0.0)],
    ],
}

# The letters and digits every sign in the city has to be able to set. This is the
# contract: `build_sign.py` refuses to build without it and `check-sign.mjs`
# refuses to accept the GLB without it, so a subtitle Carter writes next month
# cannot land on an alphabet that quietly stops at LIM.
REQUIRED = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .-"

# What the board actually says. One string, so changing the name is one edit.
NAME = "CARTER LIM"


def missing(text: str) -> list[str]:
    """The characters in `text` this set cannot draw, in the order they appear."""
    seen = []
    for char in text:
        if char not in GLYPHS and char not in seen:
            seen.append(char)
    return seen


def coverage() -> dict:
    """What the set can set, per character, in cap units — the manifest the
    build writes and the check reads, so neither has to parse the other's
    language."""
    out = {}
    for char, glyph in GLYPHS.items():
        if not glyph:
            out[char] = {"polylines": 0, "points": 0, "width": 0.0}
            continue
        lo, hi = _ink(char)
        out[char] = {
            "polylines": len(glyph),
            "points": sum(len(p) for p in glyph),
            "width": round(hi - lo, 4),
        }
    return out


def _ink(char: str) -> tuple[float, float]:
    """A glyph's horizontal ink bounds in cap units, including the half bar that
    hangs past each centre line — the bounds that decide spacing are the drawn
    ones, not the centre lines."""
    glyph = GLYPHS[char]
    xs = [p[0] for polyline in glyph for p in polyline]
    if not xs:
        return (0.0, 0.0)
    return (min(xs) - STROKE / 2, max(xs) + STROKE / 2)


def width_of(text: str) -> float:
    """Ink width of a line, in cap units: glyph inks plus the gaps between."""
    total = 0.0
    for i, char in enumerate(text):
        lo, hi = _ink(char)
        total += hi - lo
        if i < len(text) - 1:
            total += SPACE if (char == " " or text[i + 1] == " ") else GAP
    return total


def strokes(text: str):
    """(x, z) point pairs in metres, packed ink to ink and laid out left to right."""
    out = []
    x = 0.0
    for i, char in enumerate(text):
        glyph = GLYPHS.get(char)
        if glyph is None:
            raise KeyError(f"no glyph for {char!r} — add it to GLYPHS, never fake it")
        lo, hi = _ink(char)
        for polyline in glyph:
            out.append([((x + px - lo) * CAP, pz * CAP) for px, pz in polyline])
        x += hi - lo
        if i < len(text) - 1:
            x += SPACE if (char == " " or text[i + 1] == " ") else GAP
    return out
