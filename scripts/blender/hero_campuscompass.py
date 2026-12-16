"""Hero 5 — CAMPUSCOMPASS, 240 m. Stepped setback pyramid on an L podium.

The grammar's pyramid, but on a plan that is not a square: an L podium with a
long street arm and a short arm, and five volumes stepping in on the long arm
only, so the setbacks stagger instead of nesting. A helipad on the third
terrace and a tower crane on the crown, which is the safest way to say "still
being built" without a costume.

The shortest hero, and the one that reads best at 47 m: it is the only one the
street station ever gets close to.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-campuscompass"
NAME = "CAMPUSCOMPASS"

SPEC = {
    "height": 240,
    "podium_h": 24,
    "tiers": 5,
    "setbacks": 5,
    "crown": "crane",
    "family": "L4",
    "seed": 5,
}


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"

    # -- L podium: a long arm down the street, a short arm behind ----------
    ph = float(spec["podium_h"])
    s.box((0, 0, ph / 2), (58.0, 21.0, ph), fam)             # long arm
    s.box((58.0 / 2 - 16.0, 17.0, ph / 2), (26.0, 14.0, ph), fam)  # short arm, set back
    s.ring(-29, 29, -21, 21, ph - 1.6, 1.6, 1.5, dark)
    s.box((0, -21.3, ph * 0.34), (52.0, 0.5, 1.8), "LIT")
    s.box((29.3, 0, ph * 0.34), (0.5, 34.0, 1.8), "LIT")
    for sx in (-1, 1):
        s.box((sx * 12.0, -21.6, ph * 0.22), (3.0, 2.6, ph * 0.44), dark)

    # -- five volumes stepping in on the long arm --------------------------
    z = ph
    w, d = 44.0, 18.0
    span = h - ph - 56.0
    for i in range(5):
        step = span / 5.0
        z1 = z + step
        mat = fam if i % 2 == 0 else dark
        s.box((0, 0, (z + z1) / 2), (w * 2, d * 2, z1 - z), mat)
        s.ring(-w, w, -d, d, z1 - 1.8, 1.8, 1.4, dark)
        kit.cladding(s, -w, w, -d, d, z + 2, z1 - 2, mat, floors=3, lit_every=3, faces=("-y", "+x"))
        s.piers("-y", -w + 2, w - 2, -d, d, z + 1, z1 - 1, max(3, int(round(w / 14.0))), 0.9, 0.9, mat)
        # A terrace rail on every setback, and a gantry on the second.
        s.ring(-w, w, -d, d, z1, 0.9, 0.7, dark)
        if i == 1:
            s.gantry("-y", -w * 0.7, w * 0.7, -d, z1 + 5.0, 2.0)
        if i == 2:
            kit.helipad(s, w * 0.42, 0, z1, 15.0, dark)
        z = z1
        w -= 5.0
        d -= 2.2

    # -- crown: a crane over the top terrace -------------------------------
    kit.crane(s, -4.0, 0, z, h - z - 4.0, fam)
    s.box((8.0, 0, z + 3.0), (12.0, 10.0, 6.0), dark)
    s.box((8.0, -5.2, z + 3.4), (9.0, 0.4, 1.0), "LIT")

    # -- service, stair, sign ----------------------------------------------
    kit.service_kit(s, rng, -24, 24, -18, 18, ph + 6, h - 40, sides=("-y",))
    kit.stair(s, "-y", -20.0, -12.0, -20.0, ph + 8, h - 52, dark)
    kit.exposed_core(s, -27.0, 12.0, ph, h - 46.0, 6.0, 9.0, dark, step=44.0)
    kit.sign_frame(s, "-y", 18.0, -21.0, 3.6, 18.0, ph + 22.0, fam, light=True)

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
