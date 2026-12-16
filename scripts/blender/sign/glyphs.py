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
    "2": [
        _arc(0.36, 0.70, 0.27, 0.30, -18, 198) + [(0.09, 0.0), (0.66, 0.0)],
    ],
}

# What the board actually says. One string, so changing the name is one edit.
NAME = "CARTER LIM"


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
