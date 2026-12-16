"""The wrist panel, and the hologram it throws.

The panel is the only thing on him that is lit at rest: a sodium face proud of
the left wrist on the outside, so it reads in profile before any clip moves. The
band round the forearm is five flats of the arm's own hexagon — a strap, with
the sixth side left open for the housing.

The projection is flat plates in cyan, hung off the `holo` bone: a hairline
frame, a row of ruled cells and three solid bars under them. Nothing is painted
on a plane. Each cell is its own solid with a gap round it, because the gaps are
the lines, and at 380 px the gaps are the only part of a grid that survives.

The content the panel will eventually carry is Carter's and stays TODO(carter);
what is here is a placeholder rule, not a readout.

Authored in the figure's frame — metres, Y up, +Z his front, +X his left — and
weighted rigid: a watch does not bend with the wrist, and a projection is one
solid object hinged at the bone that emits it.
"""

from __future__ import annotations

import math

from mathutils import Vector

from skin import Skin

# Rigid, one bone each: the band and its face ride the wrist, the projection
# rides the `holo` bone so a clip can move it without moving the arm.
WRIST = {"watch": 1.0}
PROJECTED = {"holo": 1.0}

# The forearm's axis at the wrist (rig.py calls the bone armLF), and the cuff
# that wraps it. The arm is 0.028 across here, so a 0.035 circumradius band with
# a 7 mm wall sits inside the skin at the corners and proud of it on the flats.
ARM_X = 0.202
BAND_R = 0.035
BAND_Y = 0.901
BAND_HALF = 0.018

# The panel face: a sodium slab standing 10 mm proud of the band, outboard of
# the wrist where a side view sees it whole. It is shorter than the band, so the
# strap shows above and below it and the panel reads as a face, not a brick.
FACE_X = 0.2395
FACE_SIZE = (0.012, 0.030, 0.044)

# The projection's own frame. `across` runs out and back over the wrist,
# `up` rises and rakes away from him, so the plane's normal — their cross — ends
# up pointing forward and outboard: square to a three-quarter camera and 47°
# off a profile, which is the pose the panel is seen from most in the cutscene.
HOLO_ORIGIN = Vector((0.240, 0.9375, 0.014))
HOLO_ACROSS = Vector((1.0, 0.0, -1.0)).normalized()
HOLO_UP = Vector((0.2, 0.94, 0.2)).normalized()
HOLO_NORMAL = HOLO_ACROSS.cross(HOLO_UP)

HOLO_HALF_WIDTH = 0.066   # 132 mm across
HOLO_HEIGHT = 0.092
RULE = 0.005              # frame bar width
GAP = 0.004               # every gap, so the ink pass has an edge to find

SLAB = 0.004              # thickness of every plate in the projection


def build(m: Skin) -> None:
    _cuff(m)
    _face(m)
    _lens(m)
    _hologram(m)


def _cuff(m: Skin) -> None:
    """Five flats round the forearm, meeting at the hexagon's corners.

    body.py builds the forearm as a six-sided tube phased a quarter turn, so
    the flat faces sit at 0°, 60°, 120°, 180°, 240° and 300°. The 0° face is
    where the housing is; the other five become the band, so the strap has a
    seam under the panel and nowhere else.
    """
    apothem = BAND_R * math.cos(math.pi / 6)
    half_face = BAND_R * 0.5
    for deg in (60.0, 120.0, 180.0, 240.0, 300.0):
        a = math.radians(deg)
        out = Vector((math.cos(a), 0.0, math.sin(a)))
        across = Vector((-math.sin(a), 0.0, math.cos(a)))
        centre = Vector((ARM_X, BAND_Y, 0.0)) + out * apothem
        low = centre - across * half_face
        high = centre + across * half_face
        up = Vector((0.0, BAND_HALF, 0.0))
        # Wound so the outward face looks along `out`; `plate` extrudes back.
        m.plate([low + up, high + up, high - up, low - up], out, 0.007, WRIST, "L4")


def _face(m: Skin) -> None:
    """The panel: the one lit thing on him at rest, on the outside of the wrist."""
    m.box((FACE_X, BAND_Y, 0.0), FACE_SIZE, WRIST, "LIT")


def _lens(m: Skin) -> None:
    """The projector: a small point at the panel's top edge, leaning out and up
    at the sill of the projection. Its tip stops four millimetres short of it,
    which is the gap a beam needs to read as a gap."""
    m.pyramid((FACE_X, 0.9175, 0.012), (0.011, 0.014), (0.2455, 0.9325, 0.0185), WRIST, "LIT")


def _hologram(m: Skin) -> None:
    origin, across, up = HOLO_ORIGIN, HOLO_ACROSS, HOLO_UP

    def slab(a0: float, a1: float, u0: float, u1: float) -> None:
        """One solid of the projection, a rectangle in the panel's own frame.

        Points run anticlockwise seen from the normal's side, which is `plate`'s
        convention: across first, then up, so the quad's own winding is
        `across × up` and the front face looks out at the camera.
        """
        corners = [
            origin + across * a + up * u
            for a, u in ((a0, u0), (a1, u0), (a1, u1), (a0, u1))
        ]
        m.plate(corners, HOLO_NORMAL, SLAB, PROJECTED, "HOLO")

    w, h = HOLO_HALF_WIDTH, HOLO_HEIGHT

    # Frame: a hairline stile either side and a sill and head that run the full
    # width, so the projection has one closed outline at any distance.
    slab(-w, w, 0.0, RULE)
    slab(-w, w, h - RULE, h)
    slab(-w, -w + RULE, RULE, h - RULE)
    slab(w - RULE, w, RULE, h - RULE)

    # The ruled cells: three across the top, 35 mm each, 4 mm apart, and set
    # the same 4 mm in from the stiles, so the frame stands off its content.
    for a0, a1 in ((-0.057, -0.022), (-0.018, 0.018), (0.022, 0.057)):
        slab(a0, a1, 0.049, h - RULE - GAP)

    # Three solid bars under them, stepping in, which is what an empty panel
    # looks like before Carter's content goes in. Not a readout: a placeholder.
    for a0, a1 in ((-0.057, -0.014), (-0.010, 0.020), (0.024, 0.046)):
        slab(a0, a1, 0.013, 0.028)
