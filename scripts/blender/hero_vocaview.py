"""Hero 2 — VOCAVIEW, 420 m. Podium, braced shaft, setback, crown slab, mast.

The braced shaft is the point: three bays of exposed diagonal steel down the
front face, each bay a pair of members wide enough to read as a drawing at
380 m, and a crown slab that overhangs the setback below it so the top of the
tower is a silhouette and not a box.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-vocaview"
NAME = "VOCAVIEW"

SPEC = {
    "height": 420,
    "podium_h": 34,
    "tiers": 2,
    "setbacks": 2,
    "crown": "mast",
    "family": "L3",
    "seed": 21,
}


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L4" if fam == "L3" else "L3"

    # -- podium -------------------------------------------------------------
    pw, pd, ph = 44.0, 34.0, float(spec["podium_h"])
    s.box((0, 0, ph / 2), (pw * 2, pd * 2, ph), fam)
    s.box((-pw * 0.34, -pd, ph * 0.26), (pw * 0.4, 3.0, ph * 0.52), dark)
    s.box((pw * 0.34, -pd, ph * 0.26), (pw * 0.4, 3.0, ph * 0.52), dark)
    s.box((0, -pd, ph * 0.68), (pw * 1.0, 3.0, ph * 0.18), dark)
    s.ring(-pw, pw, -pd, pd, ph - 2.0, 2.0, 1.4, dark)
    s.box((0, -pd - 0.3, ph * 0.34), (pw * 1.7, 0.6, 2.2), "LIT")
    s.box((pw + 0.3, 0, ph * 0.34), (0.6, pd * 1.5, 2.2), "LIT")

    # -- shafts -------------------------------------------------------------
    crown_h = 68.0
    body_top = h - crown_h
    lower_top = ph + (body_top - ph) * 0.62
    lw, ld = pw * 1.55, pd * 1.45        # 46.5 x 34.8 half-extents
    uw, ud = lw * 0.78, ld * 0.80

    for (w, d, z0, z1, mat) in (
        (lw, ld, ph, lower_top, fam),
        (uw, ud, lower_top, body_top, dark),
    ):
        s.box((0, 0, (z0 + z1) / 2), (w * 2, d * 2, z1 - z0), mat)
        for sx in (-1, 1):
            for sy in (-1, 1):
                s.box((sx * (w - 1.2), sy * (d - 1.2), (z0 + z1) / 2), (2.6, 2.6, z1 - z0), fam)
        n = max(2, int(round((z1 - z0) / (kit.FLOOR * 8))))
        for k in range(n):
            z = z0 + (z1 - z0) * (k + 0.5) / n
            s.band("-y", -w - 1.0, w + 1.0, -d, d, z, 1.0, 1.0, dark)
            s.band("+x", -w, w, -d - 1.0, d + 1.0, z, 1.0, 1.0, dark)
        s.piers("-y", -w + 2.0, w - 2.0, -d, d, z0 + 2, z1 - 2, max(3, int(round(w / (kit.BAY * 6)))), 1.0, 0.9, mat)
        s.ring(-w, w, -d, d, z1 - 1.8, 1.8, 1.6, dark)
        kit.cladding(s, -w, w, -d, d, z0 + 3, z1 - 3, dark, floors=3, lit_every=5, faces=("-y", "+x"))

    # -- the bracing: three bays of X, proud of the front face ---------------
    brace_z0, brace_z1 = ph + 6.0, lower_top - 6.0
    bays = 3
    for b in range(bays):
        za = brace_z0 + (brace_z1 - brace_z0) * b / bays
        zb = brace_z0 + (brace_z1 - brace_z0) * (b + 1) / bays
        for sgn in (-1, 1):
            s.beam((-lw + 1.0, -ld - 1.0, za if sgn > 0 else zb),
                   (lw - 1.0, -ld - 1.0, zb if sgn > 0 else za), 1.5, 1.5, dark)
        # A spandrel band across each bay's head, so the X sits in a frame.
        s.box((0, -ld - 0.9, zb), (lw * 2 - 2, 1.2, 2.0), dark)

    # -- a cantilevered crown slab, wider than the shaft below --------------
    s.box((0, 0, (body_top + 7.0)), (lw * 1.02, ld * 1.06, 14.0), fam)
    s.ring(-lw * 0.51, lw * 0.51, -ld * 0.53, ld * 0.53, body_top + 12.4, 1.6, 1.2, dark)
    s.box((0, -ld * 0.2, body_top + 12.0), (lw * 0.9, 0.7, 1.1), "LIT")

    # -- crown: mast, with a lit ring deck and a marker ---------------------
    deck = body_top + 14.0
    s.box((0, 0, deck + 1.4), (lw * 0.4, ld * 0.4, 2.8), dark)
    s.ring(-lw * 0.2, lw * 0.2, -ld * 0.2, ld * 0.2, deck + 2.4, 0.9, 0.8, "LIT")
    kit.mast(s, 0, 0, deck + 2.8, h - 1.0, 6.4, fam)
    for i in range(3):
        z = deck + 6.0 + i * 18.0
        w = 6.4 * (1 - 0.24 * i)
        s.ring(-w, w, -w, w, z, 0.7, 0.9, dark)

    # -- service and signs --------------------------------------------------
    kit.service_kit(s, rng, -lw + 3, lw - 3, -ld, ld, ph + 10, lower_top - 10, sides=("-y", "+x"))
    s.gantry("-y", -lw * 0.6, lw * 0.6, -ld, lower_top - 12.0, 2.2)
    s.gantry("+x", -ld * 0.5, ld * 0.5, lw, body_top - 26.0, 2.0)
    kit.exposed_core(s, lw + 4.0, -ld * 0.3, ph, body_top - 30.0, 7.0, 10.0, dark, step=54.0)
    kit.sign_frame(s, "-y", -lw * 0.55, -ld, 4.4, 30.0, ph + 26.0, fam, light=True)
    kit.stair(s, "-y", lw * 0.35, lw * 0.75, -ld, ph + 20, lower_top - 24, dark)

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
