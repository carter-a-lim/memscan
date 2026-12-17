"""The one transform every layer shares, and where it came from.

The decoded instance cloud and the map are in different handedness: our frame is
the SVG's (y down, north up), theirs is the game world's right-handed (x, z). A
similarity fit cannot cross that, so the placement carries a mirror.

These constants are Carter's own hand-set values, given on 2026-12-17 and adopted
verbatim: rotation -177.40 deg, dx 1181.0, dz -124.0, scale 0.8200, flip x on,
flip z off. They are an eye decision, not a residual: against the plate fit they
are +17.99 deg of rotation, dx +176.0, dz +358.5 and scale +0.0044. Nothing here
is re-fitted from them, and the plate fit is kept only as the other preset on the
panel. The panel is the scaffold that produced them, not a fixture: with them
baked here, no layer carries its own transform any more.

  world = T(dx, dz) . S(flip_x, flip_z) . R(rotation_deg) . point

Applied to the instance coordinates as they leave the decoder. Re-derive with
scripts/ncz-refit.py (road-overlap objective) if the source data is ever
re-imported; the panel prints that solve beside these numbers.
"""
import numpy as np

ROTATION_DEG = -177.40
FLIP_X = True
FLIP_Z = False
DX = 1181.0
DZ = -124.0
# Map units per instance metre. The instance tables are in metres; our map is in
# SVG units of 1.18 m, so scale 1 in this frame draws their city 18 % too big —
# which is the error Carter could see and could not reach, because the dial's
# floor was 0.90. Two anchors agree on the value and are kept here:
#   park circle   137.9 instance metres against 115.97 units -> 0.8410
#   plate fit     closed-form similarity over the 28 drawn plates -> 0.8156
# Carter's hand-set 0.8200 is what is taken. The two derived anchors are kept here
# because they are why the plate value was once chosen, not because they decide now.
SCALE = 0.8200

_A = np.radians(ROTATION_DEG)
_R = np.array([[np.cos(_A), -np.sin(_A)], [np.sin(_A), np.cos(_A)]])
_S = np.array([[-1.0 if FLIP_X else 1.0, 0.0], [0.0, -1.0 if FLIP_Z else 1.0]])
_M = _S @ _R * SCALE


def place(x, y):
    """One instance point (metres, their frame) -> one map point (metres)."""
    q = _M @ np.array([x, y], dtype=float)
    return float(q[0] + DX), float(q[1] + DZ)


def place_many(pts):
    q = np.asarray(pts, dtype=float) @ _M.T
    q[:, 0] += DX
    q[:, 1] += DZ
    return q


def yaw(deg):
    """A box's own rotation, carried through the same matrix as its corners."""
    r = np.radians(deg)
    v = _M @ np.array([np.cos(r), np.sin(r)])
    return float(np.degrees(np.arctan2(v[1], v[0])))
