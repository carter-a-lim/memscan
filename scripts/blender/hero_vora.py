"""Hero 3 — VORA, 380 m. Twin shafts, one crown, a skybridge, a lit core.

The grammar's split tower: a west shaft that stops low under a sloping roof and
an east shaft that carries on to the crown, tied at mid height by a skybridge
and separated by an exposed lift core, so the gap between them is lit and the
silhouette has a hole in it — the thing a single prism can never do.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-vora"
NAME = "VORA"

SPEC = {
    "height": 380,
    "podium_h": 30,
    "tiers": 2,
    "setbacks": 1,
    "crown": "dish",
    "family": "L4",
    "seed": 33,
}


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"

    # -- shared podium ------------------------------------------------------
    pw, pd, ph = 74.0, 34.0, float(spec["podium_h"])
    s.box((0, 0, ph / 2), (pw * 2, pd * 2, ph), fam)
    s.ring(-pw, pw, -pd, pd, ph - 1.8, 1.8, 1.4, dark)
    s.box((0, -pd - 0.3, ph * 0.36), (pw * 1.6, 0.55, 2.0), "LIT")
    s.box((pw + 0.3, 0, ph * 0.36), (0.55, pd * 1.4, 2.0), "LIT")
    for sx in (-1, 0, 1):
        s.box((sx * pw * 0.5, -pd - 1.2, ph * 0.2), (2.6, 2.4, ph * 0.4), dark)

    # -- the two shafts -----------------------------------------------------
    gap = 17.0
    aw, ad = 33.0, 30.0           # west half-extents
    bw, bd = 29.0, 28.0           # east
    ax = -(gap / 2 + aw)
    bx = gap / 2 + bw
    a_top = ph + (h - ph) * 0.70   # west stops low
    b_top = h - 26.0               # east carries the crown

    for (cx, w, d, z0, z1, mat) in ((ax, aw, ad, ph, a_top, fam), (bx, bw, bd, ph, b_top, dark)):
        s.box((cx, 0, (z0 + z1) / 2), (w * 2, d * 2, z1 - z0), mat)
        for sx in (-1, 1):
            for sy in (-1, 1):
                s.box((cx + sx * (w - 1.0), sy * (d - 1.0), (z0 + z1) / 2), (2.2, 2.2, z1 - z0), mat)
        s.ring(cx - w, cx + w, -d, d, z1 - 1.8, 1.8, 1.5, dark)
        kit.cladding(s, cx - w, cx + w, -d, d, z0 + 3, z1 - 3, dark, floors=3, lit_every=4, faces=("-y",))
        s.piers("-y", cx - w + 1.5, cx + w - 1.5, -d, d, z0 + 2, z1 - 2,
                max(3, int(round(w / 10.0))), 0.9, 0.9, mat)

    # -- the lit core in the gap, and the skybridges ------------------------
    core_x, core_w = 0.0, 9.0
    kit.exposed_core(s, core_x, 0, ph, a_top - 20.0, core_w, 11.0, dark, step=46.0)
    bridge_w = 2 * (gap / 2 + aw + bw) - 4.0
    for zb in (ph + (a_top - ph) * 0.42, a_top - 14.0):
        # Two storeys deep and 15 units thick: at station distance a 7-unit
        # bridge is one ink hairline, which is what it looked like.
        s.box((0, 0, zb), (bridge_w, 15.0, 12.0), fam)
        s.box((0, 0, zb + 7.4), (bridge_w - 4.0, 17.0, 2.2), dark)
        s.box((0, -8.0, zb - 1.4), (bridge_w * 0.72, 0.6, 1.6), "LIT")
        s.box((0, 8.0, zb - 1.4), (bridge_w * 0.72, 0.6, 1.6), "LIT")
        for sx in (-1, 1):
            s.beam((sx * (gap / 2 + 4), -6.0, zb - 6.0), (sx * (gap / 2 + 4), -6.0, zb + 1.0), 1.4, 2.0, dark)

    # -- west crown: a sloping roof, three steps ----------------------------
    for i in range(3):
        w = aw * (1 - 0.26 * i)
        d = ad * (1 - 0.26 * i)
        s.box((ax, 0, a_top + 2.4 + i * 4.0), (w * 1.9, d * 1.9, 4.2), dark if i % 2 else fam)
    s.box((ax, 0, a_top + 14.4), (aw * 0.5, ad * 0.5, 2.6), fam)

    # -- east crown: dish deck, mast, marker --------------------------------
    kit.dish_cluster(s, bx, 0, b_top, dark, 3)
    s.box((bx, 0, b_top + 8.0), (bw * 1.2, bd * 1.2, 4.0), fam)
    s.ring(bx - bw * 0.6, bx + bw * 0.6, -bd * 0.6, bd * 0.6, b_top + 10.0, 0.8, 0.9, "LIT")
    kit.mast(s, bx, 0, b_top + 10.0, h - 1.0, 5.2, fam)

    # -- service, stair, sign ----------------------------------------------
    kit.service_kit(s, rng, ax - aw + 3, ax + aw - 3, -ad, ad, ph + 8, a_top - 8, sides=("-y",))
    kit.service_kit(s, rng, bx - bw + 3, bx + bw - 3, -bd, bd, ph + 8, b_top - 8, sides=("+x",))
    kit.stair(s, "-y", bx - bw * 0.6, bx + bw * 0.2, -bd, ph + 16, b_top - 40, dark)
    s.gantry("-y", ax - aw * 0.8, ax + aw * 0.8, -ad, a_top - 18.0, 2.0)
    kit.sign_frame(s, "-y", ax + aw * 0.6, -ad, 4.0, 26.0, ph + 30.0, fam, light=True)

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
