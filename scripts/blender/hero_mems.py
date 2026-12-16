"""Hero 1 — MEMS, 600 m. The megatower that breaks the horizon.

Massing: a wide podium, three set-in shafts, an exposed lit lift core down the
key-lit flank, a stepped crown and a mast. Every setback is a real terrace:
the volumes are the grammar's "stepped setback" stack, and the terraces carry
the service kit and a helipad so the scale of them can be read.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-mems"
NAME = "MEMS"

SPEC = {
    "height": 600,          # metres, crown tip included
    "podium_h": 46,
    "tiers": 3,
    "setbacks": 3,
    "crown": "mast",
    "family": "L4",
    "seed": 7,
}

# The three shafts, widest to narrowest, as half-extents. Derived from the
# height so a taller tower stays slender instead of turning into a slab.
TIER_W = (0.50, 0.38, 0.28)
TIER_D = (0.36, 0.28, 0.21)


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    family = spec["family"]
    dark = "L3" if family == "L4" else "L4"

    # Podium: 30% wider than the base shaft, with a porch cut into the front.
    pw = h * 0.56
    pd = h * 0.42
    ph = float(spec["podium_h"])
    s.box((0, 0, ph / 2), (pw, pd, ph), family)
    # A portal: two legs and a lintel, so the entrance is a void not a decal.
    s.box((-pw * 0.20, -pd / 2 + 2.0, ph * 0.24), (pw * 0.24, 4.0, ph * 0.48), dark)
    s.box((pw * 0.20, -pd / 2 + 2.0, ph * 0.24), (pw * 0.24, 4.0, ph * 0.48), dark)
    s.box((0, -pd / 2 + 2.0, ph * 0.62), (pw * 0.64, 4.0, ph * 0.2), dark)
    # Podium cornice and its lit shopfront band.
    s.ring(-pw / 2, pw / 2, -pd / 2, pd / 2, ph - 2.4, 2.4, 1.6, family)
    s.box((0, -pd / 2 - 0.28, ph * 0.30), (pw * 0.86, 0.5, 3.2), "LIT")
    s.box((pw / 2 + 0.28, 0, ph * 0.30), (0.5, pd * 0.7, 3.2), "LIT")

    # Shaft stack. Crown eats the top slice; the shafts divide what is left.
    crown_h = 34.0
    body_top = h - crown_h
    tier_h = (body_top - ph) / 3.0
    tops = [ph + tier_h, ph + tier_h * 2, body_top]
    shapes = []
    for i in range(3):
        w = h * TIER_W[i]
        d = h * TIER_D[i]
        shapes.append((w, d))

    z0 = ph
    for i, (w, d) in enumerate(shapes):
        z1 = tops[i]
        s.box((0, 0, (z0 + z1) / 2), (w, d, z1 - z0), family)
        # Four corner blades: the silhouette's notches, and the ink breaks.
        for sx in (-1, 1):
            for sy in (-1, 1):
                s.box((sx * (w / 2 - 0.6), sy * (d / 2 - 0.6), (z0 + z1) / 2),
                      (3.0, 3.0, z1 - z0), dark)
        # Megabands every eight floors on the two faces the 380 m camera sees.
        n = max(2, int(round((z1 - z0) / (kit.FLOOR * 8))))
        for k in range(n):
            z = z0 + (z1 - z0) * (k + 0.5) / n
            s.band("-y", -w / 2 - 1.0, w / 2 + 1.0, -d / 2, d / 2, z, 1.1, 0.9, dark)
            s.band("+x", -w / 2, w / 2, -d / 2 - 1.0, d / 2 + 1.0, z, 1.1, 0.9, dark)
        # Piers on the front, every bay-and-a-half.
        s.piers("-y", -w / 2 + 3.0, w / 2 - 3.0, -d / 2, d / 2, z0 + 2, z1 - 2,
                max(2, int(round(w / (kit.BAY * 6)))), 1.2, 0.8, family)
        # Cornice at the top of the volume.
        s.ring(-w / 2, w / 2, -d / 2, d / 2, z1 - 2.2, 2.2, 1.4, dark)
        # The model's own banded curtain wall, on the two faces the camera sees.
        kit.cladding(s, -w / 2, w / 2, -d / 2, d / 2, z0 + 3, z1 - 3, family, every=31.2)
        # A gantry on the front terrace edge, and the wall's service kit.
        if i < 2:
            s.gantry("-y", -w * 0.34, w * 0.34, -d / 2, z1 - 8.0, 2.0)
        kit.service_kit(s, rng, -w / 2 + 2, w / 2 - 2, -d / 2, d / 2, z0 + 6, z1 - 6,
                        sides=("-y", "+x"))
        z0 = z1

    # The exposed core: a lit spine proud of the +X flank. +X is the flank the
    # descent's camera looks at (it flies 8.5 units off centre), so a core on
    # the key-lit -X side would never be seen.
    kit.exposed_core(s, shapes[0][0] / 2 + 4.5, 0, ph, tops[1] + 20.0, 9.0, 16.0, dark, step=52.0)

    # Helipad on the second terrace.
    w2, d2 = shapes[1]
    kit.helipad(s, w2 / 2 + 12.0, 0, tops[1], 22.0, dark)

    # Terracing and dish cluster on the top terrace.
    w3, d3 = shapes[2]
    s.ring(-w3 / 2 - 3.0, w3 / 2 + 3.0, -d3 / 2 - 3.0, d3 / 2 + 3.0, body_top - 1.6, 1.6, 1.2, dark)
    kit.dish_cluster(s, -w3 * 0.22, 0, body_top, family)

    # Crown: three stepped decks, then the mast with its marker light.
    s.box((0, 0, body_top + 5.0), (w3 * 0.94, d3 * 0.94, 10.0), dark)
    s.box((0, 0, body_top + 13.0), (w3 * 0.72, d3 * 0.72, 8.0), family)
    s.box((0, 0, body_top + 20.0), (w3 * 0.48, d3 * 0.48, 6.0), dark)
    kit.mast(s, 0, 0, body_top + 23.0, h - 1.0, 8.0, family)

    # A blade sign down the shaft's front corner, and its bracket structure.
    kit.sign_frame(s, "-y", shapes[0][0] * 0.30, -shapes[0][1] / 2, 5.0, ph * 2.4, ph + ph * 0.6, family, light=True)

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
