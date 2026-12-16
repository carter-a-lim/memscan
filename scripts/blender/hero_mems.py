"""Hero 1 — MEMS, 620 m. The plaza's monolith: a blade on a winged podium.

The grammar's megabuilding / corporate blade, rebuilt to the v2 kit. What makes
the silhouette is three things, in order:

  * the **podium wings** — a cross of two slabs that breaks past the shaft on
    all four sides, so the base is a place and not a plinth;
  * the **collar** at 250 m that cantilevers 6 m outward instead of setting in,
    with a shadow reveal underneath it;
  * an **asymmetric truss-held crown**: four braced columns carrying a deck that
    is shifted 6 m off axis, a cantilevered slab over the plaza face, and three
    masts of unequal height.

Wall: full-height fins on the two camera faces, a floor lip every 7.6 m with
broken window strips, panel joints, an exposed lit lift core down the +X flank,
the largest screen on the plaza (-Y) face, catwalks, two lifts, cove lights under
every overhang and the v2 service kit scattered on a seed.

Contract unchanged: four slots L3/L4/LIT/RED, facade: false, pivot at the base
centre with min Y = 0, height in real metres.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-mems"
NAME = "MEMS"

SPEC = {
    "height": 620,
    "podium_h": 64,
    "podium_w": 70,
    "podium_d": 56,
    "density": 1.0,
    "crown": "truss",
    "family": "L4",
    "seed": 7,
}

BAND = 7.6


def floors(s, side, x0, x1, y0, y1, z0, z1, mat, every=BAND, lit_every=3,
           lip=0.5, thick=0.42, lit="LIT"):
    """A floor lip on one face with broken window strips every `lit_every`."""
    u0, u1 = kit.face_span(side, x0, x1, y0, y1)
    n = int((z1 - z0) // every)
    for i in range(1, n + 1):
        z = z0 + i * every
        s.box(kit.face_point(side, x0, x1, y0, y1, (u0 + u1) / 2, z, thick / 2),
              kit.face_size(side, u1 - u0 - 0.5, thick, lip), mat)
        if i % lit_every == 0 and u1 - u0 > 8.0:
            seg = (u1 - u0 - 2.4) / 3
            for k in range(3):
                u = u0 + 1.2 + seg * (k + 0.5)
                s.box(kit.face_point(side, x0, x1, y0, y1, u, z + lip * 0.5, thick + 0.2),
                      kit.face_size(side, seg * 0.7, 0.16, 0.48), lit)


def fins(s, side, x0, x1, y0, y1, z0, z1, pitch, w=2.0, d=1.4, mat="L3"):
    """Full-height fins: the blade's vertical grain."""
    u0, u1 = kit.face_span(side, x0, x1, y0, y1)
    n = int((u1 - u0) // pitch)
    for i in range(1, n + 1):
        u = u0 + i * pitch
        s.box(kit.face_point(side, x0, x1, y0, y1, u, (z0 + z1) / 2, d / 2),
              kit.face_size(side, w, d, z1 - z0), mat)


def shaft(s, rng, cx, cy, hx, hy, z0, z1, mat, dark, dens=1.0, greebles=6,
          panel=True, fin_faces=("-y", "+x")):
    """One shaft volume: chamfered mass, its wall, fins, panels and service kit."""
    kit.bevel(s, (cx, cy, (z0 + z1) / 2), (hx * 2, hy * 2, z1 - z0),
              chamfer=min(3.0, max(1.4, hx * 0.075)), top=1.0, bottom=0.9, mat=mat)
    x0, x1, y0, y1 = cx - hx, cx + hx, cy - hy, cy + hy
    for side in fin_faces:
        fins(s, side, x0 + 2.0, x1 - 2.0, y0 + 2.0, y1 - 2.0, z0 + 3.0, z1 - 3.0,
             pitch=max(8.0, hx * 0.34), w=1.8, d=1.2, mat=dark if mat == "L4" else mat)
    if panel:
        for side in fin_faces:
            floors(s, side, x0, x1, y0, y1, z0 + 2.0, z1 - 2.0, mat)
            kit.panel_lines(s, side, x0, x1, y0, y1, z0 + 2.2, min(z1 - 2.2, 100.0),
                            dark, pitch_u=4.2, pitch_z=BAND, w=0.3, d=0.15)
            if z1 > 104.0:
                kit.panel_lines(s, side, x0, x1, y0, y1, 102.0, z1 - 2.2, dark,
                                pitch_u=4.2, pitch_z=11.4, w=0.3, d=0.09, plate=True)
        s.ring(x0, x1, y0, y1, z1 - 1.4, 1.4, 0.7, dark)
    for side in fin_faces:
        kit.greeble_scatter(s, rng, side, x0, x1, y0, y1, z0 + 4.0, z1 - 5.0,
                            int(round(greebles * dens)), mat=mat, lit="LIT")


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"
    dens = float(spec["density"])
    ph = float(spec["podium_h"])
    pw, pd = float(spec["podium_w"]), float(spec["podium_d"])

    # -- podium: plinth, wings, gate, cornice -------------------------------
    kit.bevel(s, (0, 0, 5.0), (pw * 2 + 10, pd * 2 + 10, 10.0),
              chamfer=2.2, top=0.6, bottom=0.0, mat=fam)
    for i in range(3):
        w = pw + 6 - i * 2.4
        hh = 4.2 - i * 1.4
        s.box((0, -pd - 6 - 1.2 - i * 1.6, hh / 2), (w * 2, 3.2, hh), fam)

    # the wings: a cross of two slabs that breaks past the shaft
    kit.bevel(s, (0, 0, 21.0), (pw * 2 + 10, 44.0, 14.0), chamfer=1.4, top=0.6, mat=dark)
    kit.bevel(s, (0, 0, 21.0), (44.0, pd * 2 + 8, 14.0), chamfer=1.4, top=0.6, mat=dark)
    kit.cove_light(s, "-y", -pw - 5, pw + 5, -22.0, 22.0, 14.0, depth=1.2, mat="RED")
    kit.cove_light(s, "-x", -pw - 5, pw + 5, -22.0, 22.0, 14.0, depth=1.2, mat="RED")

    # podium body, with a 34 m gate cut through its plaza face
    kit.bevel(s, (0, 0, (28 + ph - 4) / 2), (pw * 2 - 8, pd * 2 - 8, ph - 32),
              chamfer=2.4, top=0.8, mat=fam)
    kit.bevel(s, (0, -pd + 6, ph - 10.0), (60.0, 18.0, 12.0), chamfer=1.0, top=0.5, mat=dark)
    kit.bevel(s, (0, 0, ph - 1.8), (pw * 2 - 4, pd * 2 - 4, 3.6), chamfer=1.6, top=0.4, mat=fam)
    kit.cove_light(s, "-y", -pw + 2, pw - 2, -pd + 2, pd - 2, ph - 3.6, depth=1.0)
    kit.cove_light(s, "+x", -pw + 2, pw - 2, -pd + 2, pd - 2, ph - 3.6, depth=1.0)

    # gate: jamb columns, lit lobby, boards, bollards
    s.box((0, -pd + 2.0, 16.0), (26.0, 0.6, 12.0), "LIT")
    for cx in (-30.0, 30.0):
        s.box((cx, -pd + 4.0, 20.0), (3.0, 8.0, 32.0), dark)
        s.box((cx, -pd + 4.0, 36.4), (4.2, 9.2, 0.6), "LIT")
    kit.decal(s, "-y", -26.0, 26.0, -pd + 2.0, -pd + 2.0, 0.0, ph - 12.0, 30.0, 7.0, fam)
    for bx in (-22.0, -14.0, 14.0, 22.0):
        s.box((bx, -pd - 8.0, 0.9), (1.2, 1.2, 1.8), dark)
    s.box((0, -pd - 6.4, 0.4), (pw * 1.3, 0.4, 0.4), "LIT")

    # podium wall rhythm + the wings' panel grid
    kit.panel_lines(s, "-y", -pw + 4, pw - 4, -pd + 4, pd - 4, 12.0, ph - 6.0, dark,
                    pitch_u=4.2, pitch_z=BAND, w=0.3, d=0.15, skip_u=((-34.0, 34.0),))
    kit.panel_lines(s, "+x", pw - 4, pw - 4, -pd + 4, pd - 4, 12.0, ph - 6.0, dark,
                    pitch_u=4.2, pitch_z=BAND, w=0.3, d=0.15)
    kit.greeble_scatter(s, rng, "-y", -pw + 4, -34.0, -pd + 4, pd - 4, 14.0, ph - 8.0,
                        int(4 * dens), mat=fam)
    kit.greeble_scatter(s, rng, "-y", 34.0, pw - 4, -pd + 4, pd - 4, 14.0, ph - 8.0,
                        int(4 * dens), mat=fam)

    # -- shaft --------------------------------------------------------------
    a_top, b_top, c_top, d_top = 250.0, 392.0, 482.0, 548.0
    shaft(s, rng, 0.0, 0.0, 44.0, 36.0, ph - 2.0, a_top, fam, dark, dens, greebles=8)

    # the collar at 250 cantilevers 6 m out instead of setting in
    kit.bevel(s, (0, 0, 256.0), (100.0, 84.0, 12.0), chamfer=1.8, top=0.6, mat=fam)
    kit.cove_light(s, "-y", -50.0, 50.0, -42.0, 42.0, 250.4, depth=1.4, mat="RED")
    kit.cove_light(s, "+x", -50.0, 50.0, -42.0, 42.0, 250.4, depth=1.4, mat="RED")
    # At 120 px a 0.3 m cove is invisible. The band that carries the collar from
    # 2 km is 5 m tall, and it wraps the whole collar so the mid-tower reads as
    # a lit line from every angle.
    s.ring(-50.0, 50.0, -42.0, 42.0, 256.6, 3.4, 0.8, "LIT")
    s.box((0, 0, 262.6), (92.0, 76.0, 1.4), dark)
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((sx * 44.0, sy * 37.0, 262.6), (3.0, 3.0, 3.0), "LIT")

    shaft(s, rng, 2.0, 1.0, 37.0, 31.0, 262.0, b_top, fam, dark, dens, greebles=6)
    shaft(s, rng, -3.0, 0.0, 31.0, 27.0, b_top, c_top, dark, fam, dens, greebles=5)
    shaft(s, rng, 1.0, -2.0, 25.0, 22.0, c_top, d_top, dark, fam, dens, greebles=4)
    for (cx, hx, hy, z) in ((2.0, 37.0, 31.0, b_top), (-3.0, 31.0, 27.0, c_top),
                            (1.0, 25.0, 22.0, d_top)):
        kit.cove_light(s, "-y", cx - hx, cx + hx, -hy, hy, z - 0.3, depth=1.0)
        # a 4 m setback band, the other read that survives 2 km
        s.ring(cx - hx, cx + hx, -hy, hy, z - 3.4, 3.0, 0.6, "LIT")
    # the fin field ends in a lit rail, not a hairline
    s.box((0.0, -36.0, 540.0), (86.0, 0.9, 2.4), "LIT")
    s.box((44.0, 0.0, 540.0), (0.9, 66.0, 2.4), "LIT")

    # -- the exposed lift core on +X ---------------------------------------
    core_x = 44.0 - 2.0
    kit.bevel(s, (core_x + 6.0, 0.0, (70.0 + 530.0) / 2), (12.0, 30.0, 460.0),
              chamfer=0.8, top=0.4, mat=dark)
    n = 12
    for i in range(n):
        z = 88.0 + (520.0 - 88.0) * i / (n - 1)
        s.box((core_x + 6.0, 0.0, z + 4.2), (14.0, 32.0, 0.5), dark)
    # the +X face is what the camera sees from the plaza side: one 6 m lit spine
    s.box((core_x + 12.4, 0.0, 300.0), (0.6, 2.6, 424.0), "LIT")
    for i in range(6):
        z = 120.0 + (480.0 - 120.0) * i / 5
        s.box((core_x + 12.6, 0.0, z), (0.8, 8.0, 1.8), "LIT")
    kit.greeble_scatter(s, rng, "+x", core_x, core_x + 12.0, -15.0, 15.0, 96.0, 510.0,
                        int(4 * dens), mat=dark)

    # -- wall furniture -----------------------------------------------------
    kit.truss(s, "-y", -38.0, 38.0, -36.0, 36.0, 96.0, 210.0, bays=6, depth=2.4,
              chord=0.9, mat=dark)
    kit.catwalk(s, "-y", -44.0, 44.0, -36.0, 36.0, 150.0, a0=-38.0, a1=38.0, width=3.0, mat=dark)
    kit.catwalk(s, "+x", -36.0, 36.0, -36.0, 36.0, 322.0, a0=-30.0, a1=30.0, width=2.6, mat=fam)
    kit.catwalk(s, "-y", -37.0, 37.0, -31.0, 31.0, 420.0, a0=-30.0, a1=30.0, width=2.4, mat=dark)
    kit.catwalk(s, "-y", -31.0, 31.0, -27.0, 27.0, 512.0, a0=-24.0, a1=24.0, width=2.2, mat=fam)
    kit.lift(s, "-y", -44.0, 44.0, -36.0, 36.0, 24.0, 70.0, 470.0, dark, landings=8)

    # -- the biggest screen on the plaza face ------------------------------
    kit.decal(s, "-y", -37.0, 37.0, -31.0, 31.0, 2.0, 318.0, 44.0, 30.0, dark)
    for du in (-20.0, 20.0):
        s.box(kit.face_point("-y", -37.0, 37.0, -31.0, 31.0, 2.0 + du, 318.0, 0.62),
              kit.face_size("-y", 0.5, 0.5, 26.0), "RED")
    s.box((0.0, -32.2, 342.0), (48.0, 1.8, 0.6), dark)
    s.box((0.0, -32.4, 342.0), (44.0, 0.5, 0.3), "LIT")
    kit.blade_sign(s, "-y", -44.0, 44.0, -36.0, 36.0, 40.0, 150.0, 46.0, 3.0, fam)
    kit.decal(s, "-y", -30.0, 30.0, -40.0, 40.0, 0.0, 470.0, 24.0, 12.0, fam)

    # -- the crown: ring, truss frame, shifted deck, cantilever --------------
    kit.bevel(s, (1.0, -2.0, d_top + 2.0), (68.0, 60.0, 4.0), chamfer=1.2, top=0.4, mat=fam)
    kit.cove_light(s, "-y", -33.0, 35.0, -30.0, 30.0, d_top - 0.2, depth=1.2, mat="RED")
    kit.cove_light(s, "+x", -33.0, 35.0, -30.0, 30.0, d_top - 0.2, depth=1.2, mat="RED")
    s.ring(-33.0, 35.0, -30.0, 30.0, d_top + 0.7, 2.2, 0.7, "LIT")
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((1.0 + sx * 32.0, -2.0 + sy * 28.0, d_top + 4.4), (3.0, 3.0, 1.6), "LIT")
    # four braced columns, two bays of diagonals, holding the deck
    z0c, z1c = d_top + 4.0, 596.0
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((sx * 20.0, sy * 16.0, (z0c + z1c) / 2), (1.4, 1.4, z1c - z0c), fam)
    for sz in (0, 1):
        zz = z0c + (z1c - z0c) * (sz + 0.5) / 2
        for sy in (-1, 1):
            s.box((0, sy * 16.0, zz), (40.0, 1.0, 1.0), dark)
        for sx in (-1, 1):
            s.box((sx * 20.0, 0, zz), (1.0, 32.0, 1.0), dark)
    for sz in range(2):
        za = z0c + (z1c - z0c) * sz / 2
        zb = z0c + (z1c - z0c) * (sz + 1) / 2
        s.beam((-20.0, -16.0, za), (20.0, -16.0, zb), 0.8, 0.8, dark)
        s.beam((20.0, -16.0, za), (-20.0, -16.0, zb), 0.8, 0.8, dark)
        s.beam((-20.0, 16.0, za), (20.0, 16.0, zb), 0.8, 0.8, dark)
        s.beam((20.0, 16.0, za), (-20.0, 16.0, zb), 0.8, 0.8, dark)
    kit.bevel(s, (7.0, -2.0, 601.0), (56.0, 48.0, 10.0), chamfer=1.4, top=0.5, mat=dark)
    kit.cove_light(s, "-y", -21.0, 35.0, -26.0, 22.0, 596.0, depth=1.0)
    # the crown's shape has to survive pixel loss: a 6 m lit rim round the deck
    # edge, a lit soffit under the cantilever, and a lit band under the deck.
    s.ring(-21.0, 35.0, -26.0, 22.0, 600.4, 3.6, 0.9, "LIT")
    s.box((7.0, -26.0, 602.4), (30.0, 22.0, 1.4), "LIT")
    s.box((7.0, -2.0, 595.2), (46.0, 38.0, 1.2), "LIT")
    # the asymmetric slab over the plaza face
    kit.bevel(s, (7.0, -26.0, 606.0), (38.0, 30.0, 5.0), chamfer=1.0, top=0.4, mat=fam)
    for sx in (-14.0, 0.0, 14.0):
        s.beam((7.0 + sx, -2.0, 598.0), (7.0 + sx, -30.0, 604.0), 0.7, 0.7, dark)
    s.box((7.0, -40.5, 604.0), (30.0, 1.2, 0.5), "RED")
    kit.dish_cluster(s, -6.0, 10.0, 606.0, dark, 3)
    kit.dish_cluster(s, 18.0, -8.0, 606.0, fam, 2)
    kit.mast(s, 7.0, -2.0, 606.0, h - 1.2, 5.4, fam)
    s.ring(7.0 - 3.4, 7.0 + 3.4, -5.4, 1.4, 612.0, 0.6, 0.8, "LIT")
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((7.0 + sx * 24.0, -2.0 + sy * 20.0, 606.4), (1.4, 1.4, 1.4), "RED")
    kit.antenna_cluster(s, -8.0, 14.0, 606.5, dark, 3, spread=3.0, height=11.0)
    s.box((7.0, -2.0, h - 0.8), (1.8, 1.8, 1.8), "RED")

    # last service pass on the crown and the collar
    kit.greeble_scatter(s, rng, "-y", -21.0, 35.0, -26.0, 22.0, 586.0, 596.0,
                        int(3 * dens), mat=fam)
    kit.greeble_scatter(s, rng, "+x", -50.0, 50.0, -42.0, 42.0, 258.0, 264.0,
                        int(3 * dens), mat=dark)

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
