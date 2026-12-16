"""Hero 4 — OFFMENU, 300 m. Rotated stacked slabs, one cantilever, a tank.

Three slabs, each turned eight degrees off the one below and set back, so the
tower is a stack of offset plates rather than a prism: from any angle one
corner of every slab sticks out into the sky. The top plate cantilevers past
its support, and the crown is a water tank on legs — the cheap, old, human
silhouette in a district of megastructures.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-offmenu"
NAME = "OFFMENU"

SPEC = {
    "height": 300,
    "podium_h": 26,
    "tiers": 3,
    "setbacks": 3,
    "crown": "tank",
    "family": "L3",
    "seed": 12,
}

# Each plate: half-width, half-depth, height, and the extra turn in degrees.
PLATES = (
    (44.0, 34.0, 84.0, 0.0),
    (41.0, 31.0, 78.0, 9.0),
    (38.0, 28.0, 66.0, 18.0),
)


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L4" if fam == "L3" else "L3"

    # -- podium -------------------------------------------------------------
    pw, pd, ph = 52.0, 40.0, float(spec["podium_h"])
    s.box((0, 0, ph / 2), (pw * 2, pd * 2, ph), fam)
    s.ring(-pw, pw, -pd, pd, ph - 1.6, 1.6, 1.5, dark)
    s.box((0, -pd - 0.3, ph * 0.34), (pw * 1.5, 0.5, 1.8), "LIT")
    s.box((pw + 0.3, 0, ph * 0.34), (0.5, pd * 1.2, 1.8), "LIT")
    kit.service_kit(s, rng, -pw + 3, pw - 3, -pd, pd, 4, ph - 4, sides=("+x",))

    # -- the stack: each plate turned, each one carrying its own brim -------
    z = ph
    for i, (w, d, hh, turn) in enumerate(PLATES):
        mat = fam if i % 2 == 0 else dark
        # A brim a plate's own thickness: the turn reads because the brim
        # catches the key light on one corner and falls dark on the other.
        s.box_rot((0, 0, z + hh / 2), (w * 2, d * 2, hh), turn, mat)
        s.box_rot((0, 0, z + 1.2), (w * 2 + 2.4, d * 2 + 2.4, 2.4), turn, dark)
        s.box_rot((0, 0, z + hh - 1.2), (w * 2 + 2.2, d * 2 + 2.2, 2.4), turn, dark)
        # A parapet around the plate's roof, so the stack reads as three roofs
        # and not as one extruded box.
        s.box_rot((0, 0, z + hh + 0.6), (w * 2 - 1.6, d * 2 - 1.6, 1.2), turn, dark)
        s.box_rot((0, -d + 0.9, z + hh + 1.4), (w * 1.5, 0.8, 0.8), turn, "LIT")
        # Corner columns: they break the plate's face into bays.
        for sx in (-1, 1):
            for sy in (-1, 1):
                s.box_rot((sx * (w - 1.2), sy * (d - 1.2), z + hh / 2), (2.4, 2.4, hh - 4.8), turn, fam)
        # Banded curtain wall on the face nearest the camera, unrotated so the
        # bands stay horizontal (a band is a floor; a floor is level).
        kit.cladding(s, -w * 0.82, w * 0.82, -d * 0.92, d * 0.55, z + 4, z + hh - 4, fam, floors=3, lit_every=4, faces=("-y", "+x"))
        # Vertical mullion piers on the turned face, and the plate's own
        # service risers: at 380 m the turn is a silhouette, the piers are the
        # texture that says the plate is a building.
        for k in range(-3, 4):
            px = k * (w * 0.26)
            s.box_rot((px, -d * 0.9, z + hh / 2), (1.1, 0.9, hh - 8), turn, fam)
        s.box_rot((w * 0.66, d * 0.5, z + hh / 2), (2.6, 2.0, hh - 8), turn, dark)
        s.box_rot((-w * 0.7, d * 0.2, z + hh / 2), (1.6, 1.6, hh - 8), turn, dark)
        z += hh

    # -- the cantilever off the top plate ----------------------------------
    s.box((28.0, -6.0, z + 3.0), (34.0, 22.0, 6.0), fam)
    s.beam((10.0, -8.0, z - 6.0), (40.0, -8.0, z + 0.5), 1.2, 1.6, dark)
    s.beam((10.0, 6.0, z - 6.0), (40.0, 6.0, z + 0.5), 1.2, 1.6, dark)
    s.box((40.0, -6.0, z + 6.6), (3.0, 21.0, 1.2), "LIT")

    # -- crown: water tank on legs, a ladder, a pylon ----------------------
    kit.water_tank(s, -6.0, 2.0, z + 6.0, 15.0, fam)
    s.box((22.0, 16.0, z + 12.0), (2.2, 2.2, 24.0), dark)
    s.box((22.0, 16.0, z + 24.4), (1.6, 1.6, 1.6), "RED")

    # -- plant on the plate roofs: chillers, a vent stack, cable trays ------
    for (px, py, pz, w2, d2, h2) in (
        (-14.0, 8.0, ph + 84.0, 10.0, 7.0, 6.0),
        (12.0, 10.0, ph + 84.0, 7.0, 6.0, 5.0),
        (-12.0, -8.0, ph + 162.0, 9.0, 6.0, 5.0),
        (9.0, 7.0, ph + 162.0, 6.0, 5.0, 4.0),
    ):
        s.box((px, py, pz + h2 / 2), (w2, d2, h2), dark)
    s.box((18.0, -12.0, ph + 84.0 + 7.0), (1.6, 1.6, 14.0), dark)
    for k in range(2):
        s.box((-34.0 + k * 4.0, -30.0, ph + 40.0 + k * 0.5), (2.4, 30.0, 1.2), dark)

    # -- roof plant on the cantilever, a billboard frame, service ----------
    s.box((34.0, -10.0, z + 10.0), (7.0, 6.0, 7.0), dark)
    s.box((30.0, 2.0, z + 9.0), (5.0, 4.0, 5.0), dark)
    s.box((36.0, -2.0, z + 12.6), (1.4, 1.4, 1.4), "RED")
    kit.sign_frame(s, "-y", -4.0, -PLATES[1][1], 9.0, 16.0, ph + 120.0, fam, light=True)

    # -- service, stair, sign ----------------------------------------------
    s.gantry("-y", -22.0, 16.0, -PLATES[0][1], ph + 60.0, 2.0)
    s.gantry("+x", -14.0, 12.0, PLATES[1][0], ph + 150.0, 2.0)
    kit.stair(s, "+x", 20.0, 28.0, PLATES[0][0], ph + 10, ph + 78.0, dark)
    kit.stair(s, "-y", -30.0, -22.0, -PLATES[1][1], ph + 92.0, ph + 158.0, dark)
    kit.sign_frame(s, "-y", 14.0, -PLATES[0][1], 4.0, 22.0, ph + 34.0, fam, light=True)

    return s


def main() -> None:
    root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
    spec = kit.resolve(SPEC, kit.options())
    solid = build(spec)
    out = os.path.join(root, "public", "models", f"{SLUG}.glb")
    print("hero", NAME, spec, solid.counts())
    print("built", kit.finish(solid, out, SLUG))


if __name__ == "__main__":
    main()
