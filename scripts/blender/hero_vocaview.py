"""Hero 2 — VOCAVIEW, 300 m. The media tower.

A slender spine wearing five wraparound screen drums. Each drum is its own mass:
a screen field on all four sides, held by a heavy frame — a rail over the top,
a projecting floor plate under it, corner posts, mullions, louvre slats in the
shade of a tipped visor hood, and two diagonal mountings under the cantilever.
Between drums the spine steps in to a dark-glass neck half the drum's width, so
the silhouette corrugates: wide screens, narrow structure, wide screens again.

Above the last drum the mass flares once into a broadcast gallery, steps back
twice, and ends in a dish ring and a latticed antenna mast. Microwave dishes
hang off the +X flank at two heights. A transmission spine runs the front
corner as one vertical line.

Authored in metres; kit.finish() exports at the site's unit on the way out.
Screen faces are tagged on the accumulator (`Solid.screens`) rather than given
a fifth material slot: the GLB keeps the contract's L3/L4/LIT/RED, and the
render pass uses the tags to put screen content in for the stills.
"""

from __future__ import annotations

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402
from mathutils import Matrix  # noqa: E402

SLUG = "hero-vocaview"
NAME = "VOCAVIEW"

# Hue each drum's screens take in a render. The GLB carries no colour: the
# site's own screen pass decides content later.
HUES = ("cyan", "magenta", "acid", "cyan", "magenta")

SPEC = {
    "height": 300,
    "podium_h": 22,
    "base_neck_h": 9,
    "gallery_h": 16,
    "transition_h": 12,
    "service_h": 16,
    "deck_h": 6,
    "mast_h": 32,
    "drums": 5,
    "neck_h": 11,
    "drum_w": 46.0,
    "drum_depth": 0.86,
    "neck": 0.50,
    "taper": 0.66,
    "hood": 5.6,
    "family": "L3",
    "seed": 8,
}

SCREEN_MAT = "L4"


def screen(s, center, size, hue, mat=SCREEN_MAT) -> None:
    """One screen field, tagged so the render pass can light it."""
    i = len(s.faces)
    s.box(center, size, mat)
    s.screens.append((i, len(s.faces), hue))



def lattice_mast(s, x, y, z0, z1, base, fam) -> None:
    """A two-stage lattice mast: four legs, rings, one X per stage, red tip."""
    stages = 2
    z = z0
    for i in range(stages):
        zt = z0 + (z1 - z0) * (i + 1) / stages
        w = base * (1 - 0.58 * (i + 1) / stages)
        for sx in (-1, 1):
            for sy in (-1, 1):
                s.box((x + sx * w / 2, y + sy * w / 2, (z + zt) / 2), (0.85, 0.85, zt - z), fam)
        s.box((x, y, zt), (w + 1.0, 0.55, 0.55), fam)
        s.box((x, y, zt), (0.55, w + 1.0, 0.55), fam)
        if i == 0:
            for sy in (-1, 1):
                s.beam((x - w / 2, y + sy * w / 2, z + 1.0), (x + w / 2, y + sy * w / 2, zt - 1.0), 0.5, 0.5, fam)
        z = zt
    s.box((x, y, z + 0.6), (0.8, 0.8, 0.9), "RED")


def dish(s, x, y, z, size, fam, tilt=26.0, axis="x") -> None:
    """A microwave dish on a stem: plate, backing, feed horn."""
    s.box((x, y, z), (1.0, 1.0, size * 0.7), fam)
    if axis == "x":
        axes = Matrix.Rotation(math.radians(tilt), 3, "Y")
        s.box((x + size * 0.42, y, z + size * 0.2), (0.7, size, size), fam, axes)
        s.box((x + size * 0.72, y, z + size * 0.2), (0.35, 0.35, size * 0.7), "LIT", axes)
    else:
        axes = Matrix.Rotation(math.radians(tilt), 3, "X")
        s.box((x, y + size * 0.42, z + size * 0.2), (size, 0.7, size), fam, axes)
        s.box((x, y + size * 0.72, z + size * 0.2), (0.35, 0.35, size * 0.7), "LIT", axes)


def drum(s, z0, h, w, d, fam, hood, hue, neck_w, neck_d, fins=3, lit=True) -> None:
    s.box((0, 0, z0 + h / 2), (w, d, h), fam)

    fw, fh = w - 12.0, h - 9.0
    zc = z0 + h / 2
    screen(s, (0, -d / 2 - 0.25, zc), (fw, 0.7, fh), hue)
    screen(s, (0, d / 2 + 0.25, zc), (fw, 0.7, fh), hue)
    screen(s, (-w / 2 - 0.25, 0, zc), (0.7, d - 12.0, fh), hue)
    screen(s, (w / 2 + 0.25, 0, zc), (0.7, d - 12.0, fh), hue)

    # Frame: rail over the crown, floor plate under the drum, front posts.
    s.ring(-w / 2, w / 2, -d / 2, d / 2, z0 + h - 3.2, 3.2, 1.5, fam)
    s.box((0, 0, z0 + 1.1), (w + 3.0, d + 3.0, 2.2), fam)
    s.box((0, 0, z0 + 2.55), (w + 0.7, d + 0.7, 0.42), "LIT")
    for sx in (-1, 1):
        s.box((sx * (w / 2 - 1.3), -(d / 2 - 1.3), zc), (3.4, 3.4, h), fam)

    # The visor: a plate over each visible face, tipped down over the screen.
    s.box((0, -d / 2 - hood / 2 - 0.5, z0 + h - 0.9), (w - 1.4, hood, 0.7), fam,
          Matrix.Rotation(math.radians(12), 3, "X"))
    s.box((w / 2 + hood * 0.7, 0, z0 + h - 0.9), (hood * 1.4, d - 1.4, 0.7), fam,
          Matrix.Rotation(math.radians(12), 3, "Y"))

    # Louvre slats in the visor's shade.
    for k in range(fins):
        s.box((0, -d / 2 - 1.35, z0 + h - 4.4 - k * 1.9), (w - 6.2, 0.4, 0.55), fam)

    # Mullion splitting the front screen into two panels.
    s.box((0, -d / 2 - 0.8, zc), (1.5, 0.8, fh), fam)

    if lit:
        s.box((0, -d / 2 - 1.6, z0 + h - 3.9), (w - 6.6, 0.3, 0.4), "LIT")

    # Blade signs off the visible flank, one per drum: the media ladder.
    s.box((w / 2 + 2.1, -(d / 2 - 2.6), zc), (4.2, 5.2, 6.6), fam)
    s.box((w / 2 + 0.15, -(d / 2 - 2.6), zc), (0.5, 1.6, 1.6), fam)

    # Mountings: the cantilever is carried by two struts back to the neck.
    for sx in (-1, 1):
        s.beam((sx * (w / 2 - 3.0), -(d / 2 - 1.6), z0 + 1.6),
               (sx * (neck_w / 2 + 0.6), -(neck_d / 2 - 0.6), z0 - 3.6), 1.1, 1.1, fam)


def neck(s, z0, h, w, d, fam, dark, lit=True) -> None:
    zc = z0 + h / 2
    s.box((0, 0, zc), (w, d, h), dark)
    for side in ("-y", "+x"):
        s.band(side, -w / 2 + 0.5, w / 2 - 0.5, -d / 2, d / 2, zc - 1.1, 2.2, 0.8, fam)
    if lit:
        # A lit storey in the neck: the line that separates two drums.
        s.box((0, -d / 2 - 0.6, zc), (w * 0.86, 0.3, 0.45), "LIT")
        s.box((w / 2 + 0.6, 0, zc), (0.3, d * 0.86, 0.45), "LIT")


def plinth(s, h, fam, dark, rng) -> None:
    """The base: a fortified podium with a lit hall, canopy and street screens."""
    s.box((0, 0, h / 2), (52, 46, h), fam)
    s.box((0, 0, 2.6), (58, 52, 5.2), dark)
    s.box((0, 0, 0.8), (62, 56, 1.6), dark)

    s.piers("-y", -22, 22, -23, 23, 5.6, h - 3.0, 5, 2.4, 1.2, fam)
    s.piers("+x", -18, 18, -23, 23, 5.6, h - 3.0, 3, 2.4, 1.2, fam)

    s.box((0, -23.5, 6.2), (18.0, 1.0, 11.0), dark)
    s.box((0, -24.0, 4.0), (11.0, 0.6, 4.6), "LIT")
    s.box((0, -27.6, 12.6), (24.0, 7.6, 1.4), fam)
    for sx in (-1, 1):
        s.box((sx * 9.0, -26.4, 7.6), (1.0, 1.0, 7.6), dark)

    for side, span in (("-y", 30.0), ("+x", 26.0)):
        screen(s, (0, -24.1, h * 0.66) if side == "-y" else (26.2, 0, h * 0.66),
               (span, 0.6, 5.8) if side == "-y" else (0.6, span, 5.8), "cyan")

    s.ring(-26, 26, -23, 23, h - 2.2, 2.2, 0.9, dark)
    s.box((0, -24.2, h - 1.1), (44.0, 0.3, 0.45), "LIT")
    s.box((26.4, 0, h - 1.1), (0.3, 40.0, 0.45), "LIT")

    kit.cladding(s, -26, 26, -23, 23, 5.8, h - 2.4, dark, floors=3, lit_every=3, faces=("-y", "+x"))
    kit.service_kit(s, rng, 6, 24, -23, 23, 6.0, h - 5.0, sides=("+x",), duct=False)


def gallery(s, z0, h, fam, dark) -> None:
    zc = z0 + h / 2
    s.box((0, 0, zc), (46, 40, h), dark)
    s.ring(-23, 23, -20, 20, z0 + h - 2.6, 2.6, 1.3, fam)
    for side in ("-y", "+x"):
        s.band(side, -20, 20, -19, 19, z0 + 1.0, 1.0, 0.6, "LIT")
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((sx * 21.6, sy * 18.6, z0 + 7.0), (3.0, 3.0, 7.4), fam)
    s.box((0, -20.6, z0 + h + 0.6), (43.0, 0.35, 0.35), fam)
    s.box((23.6, 0, z0 + h + 0.6), (0.35, 37.0, 0.35), fam)


def crown(s, z0_trans, h_trans, z0_serv, h_serv, z0_deck, h_deck, top, fam, dark) -> None:
    zc = z0_trans + h_trans / 2
    s.box((0, 0, zc), (30, 26, h_trans), fam)
    for k in range(3):
        s.box((0, -13.5, z0_trans + 3.4 + k * 3.2), (16.0, 1.0, 1.2), dark)
    s.box((15.7, 0, zc), (1.0, 12.0, h_trans - 2.0), dark)
    s.box((0, -14.0, z0_trans + h_trans - 2.2), (20.0, 0.3, 0.4), "LIT")

    # Open cage: four columns and two plates, sky through the middle. The
    # transmitter floor reads as structure, not as one more box.
    s.box((0, 0, z0_serv + 1.4), (24, 21, 2.8), fam)
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((sx * 10.6, sy * 9.2, z0_serv + h_serv / 2), (1.8, 1.8, h_serv), fam)
    s.box((0, 0, z0_serv + h_serv + 1.2), (21, 18, 2.4), dark)
    for k in range(3):
        s.box((0, -9.4, z0_serv + 3.6 + k * 4.2), (8.0, 1.0, 1.2), fam)
    s.box((0, -9.9, z0_serv + h_serv - 2.6), (17.0, 0.3, 0.45), "LIT")
    s.box((11.2, 0, z0_serv + h_serv - 2.6), (0.3, 15.0, 0.45), "LIT")

    # Dish deck: the plates a media tower has to wear.
    zc = z0_deck + h_deck / 2
    s.box((0, 0, zc), (20.0, 17.0, h_deck), fam)
    s.box((0, 0, z0_deck + h_deck + 0.3), (21.0, 18.0, 0.6), dark)
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((sx * 9.0, sy * 7.4, z0_deck + h_deck + 1.6), (0.6, 0.6, 2.8), fam)
    s.box((0, -7.6, z0_deck + h_deck + 2.9), (17.0, 0.35, 0.35), fam)
    s.box((9.4, 0, z0_deck + h_deck + 2.9), (0.35, 14.0, 0.35), fam)
    dish(s, -5.0, -5.6, z0_deck + h_deck + 5.4, 6.4, fam, tilt=36.0)
    dish(s, 5.4, 4.4, z0_deck + h_deck + 4.8, 4.2, fam, tilt=36.0)

    base = z0_deck + h_deck + 2.2
    lattice_mast(s, 0, 0, base, top - 3.4, 10.0, fam)
    for k, z in enumerate((base + 8.0, base + 17.5)):
        span = 22.0 - k * 5.0
        s.box((0, 0, z), (span, 1.3, 0.9), fam)
        for sx in (-1, 1):
            s.box((sx * span * 0.46, 0, z + 2.6), (0.45, 0.45, 5.2), fam)
            s.box((sx * span * 0.46, 0, z + 5.3), (0.75, 0.75, 0.75), "RED")
    dish(s, 3.4, 0.0, base + 13.0, 3.2, fam, tilt=30.0)


def build(spec: dict):
    s = kit.Solid()
    s.screens = []
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L4" if fam == "L3" else "L3"

    podium_h = float(spec["podium_h"])
    plinth(s, podium_h, fam, dark, rng)

    drum_top = h - (float(spec["mast_h"]) + float(spec["deck_h"]) + float(spec["service_h"])
                    + float(spec["transition_h"]) + float(spec["gallery_h"]))
    drum_z0 = podium_h + float(spec["base_neck_h"])

    n = max(1, int(spec["drums"]))
    neck_h = float(spec["neck_h"])
    zone = drum_top - drum_z0 - neck_h * n
    weights = [1.30 - 0.12 * i for i in range(n)]
    scale = zone / sum(weights)
    w0 = float(spec["drum_w"])
    depth = float(spec["drum_depth"])
    taper = float(spec["taper"])
    hood = float(spec["hood"])
    neck_frac = float(spec["neck"])

    widths = [w0 * taper ** (i / max(1, n - 1)) for i in range(n)]

    neck(s, podium_h, float(spec["base_neck_h"]), 26.0, 22.0, fam, dark)

    z = drum_z0
    for i in range(n):
        dh = weights[i] * scale
        w, d = widths[i], widths[i] * depth
        nw, nd = max(20.0, w * neck_frac), max(17.0, w * neck_frac * depth)
        drum(s, z, dh, w, d, fam, hood, HUES[i % len(HUES)], nw, nd,
             fins=3 if i < 3 else 2, lit=i < 4)
        z += dh
        neck(s, z, neck_h, nw, nd, fam, dark, lit=i < 3)
        z += neck_h

    gallery_z0 = drum_top
    gallery(s, gallery_z0, float(spec["gallery_h"]), fam, dark)

    trans_z0 = gallery_z0 + float(spec["gallery_h"])
    serv_z0 = trans_z0 + float(spec["transition_h"])
    deck_z0 = serv_z0 + float(spec["service_h"])
    crown(s, trans_z0, float(spec["transition_h"]), serv_z0, float(spec["service_h"]),
          deck_z0, float(spec["deck_h"]), h, fam, dark)

    return s


def main() -> None:
    root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
    spec = kit.resolve(SPEC, kit.options())
    solid = build(spec)
    out = os.path.join(root, "public", "models", f"{SLUG}.glb")
    print("hero", NAME, spec, solid.counts())
    print("screens", len(solid.screens), "faces")
    print("built", kit.finish(solid, out, SLUG))


if __name__ == "__main__":
    main()
