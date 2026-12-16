"""Hero 2 — VOCAVIEW, 300 m. A glass observation tower, read as structure.

The register's only transparent tower: the mass cannot come from a solid slab,
so it comes from the frame. A perimeter of mullions and transoms stands 4 m off
a stack of floor plates; between them you see the floor edges, the lit ceilings,
the lift running up the slab edge and the braced core. At 47 m — the station this
tower sits at — the frame is the detail; at 2 km the lit observation deck and the
lit core are what survive.

Built at 300 m to the Captain's correction; `heroes.json` still carries 420 and is
site code this thread does not touch.

Contract unchanged: four slots L3/L4/LIT/RED, facade: false, pivot at the base
centre with min Y = 0, height in real metres.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-vocaview"
NAME = "VOCAVIEW"

SPEC = {
    "height": 300,
    "podium_h": 30,
    "podium_w": 44,
    "podium_d": 34,
    "density": 1.0,
    "crown": "deck",
    "family": "L3",
    "seed": 21,
}

BAND = 7.6
FRAME = (34.0, 28.0)   # half-extents of the mullion frame
SLAB = (30.0, 24.0)    # half-extents of the floor plates, 4 m inside the frame


def floors(s, side, x0, x1, y0, y1, z0, z1, mat, every=BAND, lit_every=3,
           lip=0.5, thick=0.42, lit="LIT"):
    """A floor lip on one face with broken window strips."""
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


def mullions(s, z0, z1, pitch=3.4, w=0.5, mat="L3", faces=("-y", "+y", "-x", "+x")):
    """The glass frame: vertical mullions round the perimeter of the shaft."""
    hx, hy = FRAME
    for side in faces:
        if side in ("-y", "+y"):
            span = (2 * hx) - pitch
            n = int(span // pitch)
            for i in range(1, n + 1):
                u = -hx + i * pitch
                s.box(kit.face_point(side, -hx, hx, -hy, hy, u, (z0 + z1) / 2, 0.0),
                      kit.face_size(side, w, w, z1 - z0), mat)
        else:
            span = (2 * hy) - pitch
            n = int(span // pitch)
            for i in range(1, n + 1):
                u = -hy + i * pitch
                s.box(kit.face_point(side, -hx, hx, -hy, hy, u, (z0 + z1) / 2, 0.0),
                      kit.face_size(side, w, w, z1 - z0), mat)


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"
    dens = float(spec["density"])
    ph = float(spec["podium_h"])
    pw, pd = float(spec["podium_w"]), float(spec["podium_d"])

    # -- podium -------------------------------------------------------------
    kit.bevel(s, (0, 0, 3.0), (pw * 2 + 8, pd * 2 + 8, 6.0), chamfer=1.6, top=0.5,
              bottom=0.0, mat=fam)
    kit.cove_light(s, "-y", -pw - 4, pw + 4, -pd - 4, pd + 4, 6.0, depth=1.0, mat="RED")
    kit.bevel(s, (0, 0, 16.0), (pw * 2 - 6, pd * 2 - 6, 20.0), chamfer=1.8, top=0.6, mat=fam)
    kit.bevel(s, (0, 0, 27.0), (pw * 2, pd * 2, 6.0), chamfer=1.4, top=0.5, mat=dark)
    kit.cove_light(s, "-y", -pw, pw, -pd, pd, 24.0, depth=1.0)
    for i in range(3):
        w = pw + 4 - i * 2.2
        hh = 3.4 - i * 1.1
        s.box((0, -pd - 4 - 1.1 - i * 1.5, hh / 2), (w * 2, 3.0, hh), fam)

    # gate: two legs and a lintel, a recessed lit lobby
    for cx in (-18.0, 18.0):
        s.box((cx, -pd + 2.0, 12.0), (7.0, 8.0, 24.0), dark)
        s.box((cx, -pd + 2.0, 24.2), (8.2, 9.0, 0.6), "LIT")
    kit.bevel(s, (0, -pd + 5.0, 26.0), (43.0, 10.0, 8.0), chamfer=0.7, top=0.4, mat=fam)
    s.box((0, -pd + 6.0, 5.2), (20.0, 0.6, 6.4), "LIT")
    kit.decal(s, "-y", -19.0, 19.0, -pd + 6.0, -pd + 6.0, 0.0, 17.0, 22.0, 8.0, dark)
    for bx in (-26.0, 26.0):
        s.box((bx, -pd - 7.0, 0.9), (1.1, 1.1, 1.8), dark)
    s.box((0, -pd - 5.6, 0.35), (pw * 1.2, 0.4, 0.35), "LIT")

    kit.panel_lines(s, "-y", -pw + 3, pw - 3, -pd + 3, pd - 3, 8.0, ph - 3.0, dark,
                    pitch_u=3.6, pitch_z=BAND, w=0.28, d=0.13, skip_u=((-24.0, 24.0),))
    kit.panel_lines(s, "+x", pw - 3, pw - 3, -pd + 3, pd - 3, 8.0, ph - 3.0, dark,
                    pitch_u=3.6, pitch_z=BAND, w=0.28, d=0.13)
    kit.greeble_scatter(s, rng, "-y", -pw + 3, -26.0, -pd + 3, pd - 3, 10.0, ph - 4.0,
                        int(3 * dens), mat=fam)
    kit.greeble_scatter(s, rng, "+x", -pd + 3, pd - 3, pw - 3, pw - 3, 10.0, ph - 4.0,
                        int(3 * dens), mat=fam)
    kit.blade_sign(s, "-y", -pw, pw, -pd, pd, pw - 8.0, 18.0, 18.0, 1.8, dark)

    # -- the glass shaft ----------------------------------------------------
    z0, z1 = ph - 2.0, 246.0
    hx, hy = FRAME
    sx, sy = SLAB
    n_floor = int((z1 - z0) // BAND)

    # the core: a solid spine with lit slots, visible through the glass
    kit.bevel(s, (0, 0, (z0 + z1) / 2), (20.0, 16.0, z1 - z0), chamfer=1.0, top=0.5,
              mat=dark)
    for i in range(n_floor):
        z = z0 + BAND * (i + 0.5)
        s.box((0, -8.6, z), (12.0, 0.5, 1.8), "LIT")
        s.box((0, 8.6, z), (12.0, 0.5, 1.8), "LIT")
        s.ring(-10.0, 10.0, -8.0, 8.0, z + 2.6, 0.6, 0.5, dark)

    # floor plates and their lit edges
    for i in range(n_floor + 1):
        z = z0 + i * BAND
        s.box((0, 0, z), (sx * 2, sy * 2, 0.7), fam)
        # a lit floor edge, broken in two: a continuous line on every floor is a
        # lightbox, a broken one is a lit storey
        if i % 2 == 0:
            for side, span in (("-y", sx), ("+x", sy)):
                seg = span * 0.86
                for k in (-1, 1):
                    u = k * span * 0.5
                    s.box(kit.face_point(side, -sx, sx, -sy, sy, u, z + 0.5, 0.15),
                          kit.face_size(side, seg, 0.28, 0.42), "LIT")

    # the frame: mullions, transoms, corner columns
    mullions(s, z0, z1, pitch=3.4, w=0.5, mat=dark)
    for i in range(n_floor + 1):
        z = z0 + i * BAND
        s.ring(-hx, hx, -hy, hy, z - 0.2, 0.4, 0.55, dark)
        # a second, thinner rail per floor: the glazing bar
        s.ring(-hx + 1.4, hx - 1.4, -hy + 1.4, hy - 1.4, z + 3.6, 0.18, 0.3, fam)
    for cx in (-hx, hx):
        for cy in (-hy, hy):
            s.box((cx, cy, (z0 + z1) / 2), (1.2, 1.2, z1 - z0), dark)

    # lifts running up the slab edge, in plain sight
    kit.lift(s, "-y", -sx, sx, -sy, sy, 6.0, z0 + 6.0, z1 - 6.0, dark, landings=6)
    kit.lift(s, "+x", -sx, sx, -sy, sy, 4.0, z0 + 10.0, z1 - 10.0, fam, landings=5)

    # the interior structure: escalator flights and a braced bay
    for i in range(6):
        za = 70.0 + i * 26.0
        s.beam((-16.0, -18.0, za), (12.0, -10.0, za + 7.0), 1.0, 1.0, dark)
        s.beam((12.0, -18.0, za), (-16.0, -10.0, za + 7.0), 1.0, 1.0, dark)
    kit.truss(s, "-y", -8.0, 8.0, -8.0, 8.0, z0 + 20.0, z1 - 30.0, bays=4, depth=0.0,
              chord=0.5, mat=dark)

    kit.catwalk(s, "-y", -hx, hx, -hy, hy, 118.0, a0=-24.0, a1=24.0, width=2.4, mat=dark)
    kit.catwalk(s, "-y", -hx, hx, -hy, hy, 196.0, a0=-24.0, a1=24.0, width=2.4, mat=fam)
    kit.greeble_scatter(s, rng, "-y", -hx, hx, -hy, hy, 60.0, 232.0, int(6 * dens),
                        mat=dark)
    kit.greeble_scatter(s, rng, "+x", -hx, hx, -hy, hy, 60.0, 232.0, int(5 * dens),
                        mat=fam)

    # -- the observation deck ----------------------------------------------
    kit.bevel(s, (0, 0, 256.0), (88.0, 72.0, 20.0), chamfer=1.2, top=0.6, mat=fam)
    s.ring(-44.0, 44.0, -36.0, 36.0, 246.8, 4.0, 0.9, "LIT")
    s.box((0, 0, 246.4), (80.0, 64.0, 0.8), dark)
    # glazing round the deck, and a lit handrail behind it
    for side in ("-y", "+x"):
        span_u = 88.0 if side == "-y" else 72.0
        n = int(span_u // 2.6)
        for i in range(1, n):
            u = -span_u / 2 + i * 2.6
            s.box(kit.face_point(side, -44.0, 44.0, -36.0, 36.0, u, 258.0, 0.0),
                  kit.face_size(side, 0.45, 0.45, 16.0), dark)
    s.ring(-42.0, 42.0, -34.0, 34.0, 253.0, 0.4, 0.45, "LIT")
    s.ring(-41.0, 41.0, -33.0, 33.0, 261.4, 1.0, 0.5, "LIT")

    # -- roof and crown -----------------------------------------------------
    kit.bevel(s, (0, 0, 272.0), (66.0, 54.0, 12.0), chamfer=1.0, top=0.5, mat=dark)
    kit.bevel(s, (0, -4.0, 283.0), (54.0, 44.0, 10.0), chamfer=0.9, top=0.4, mat=fam)
    s.ring(-27.0, 27.0, -26.0, 18.0, 279.4, 0.8, 0.5, "LIT")
    # the roof canopy cantilevers over the plaza face
    kit.bevel(s, (0, -20.0, 290.0), (58.0, 30.0, 4.0), chamfer=0.8, top=0.3, mat=fam)
    for sx2 in (-20.0, 0.0, 20.0):
        s.beam((sx2, -6.0, 285.0), (sx2, -30.0, 289.0), 0.6, 0.6, dark)
    s.box((0, -33.4, 289.0), (44.0, 1.0, 0.4), "RED")
    kit.dish_cluster(s, -14.0, 4.0, 288.0, dark, 2)
    kit.mast(s, 0.0, 0.0, 288.0, h - 1.0, 4.4, fam)
    s.ring(-3.0, 3.0, -3.0, 3.0, 294.0, 0.5, 0.7, "LIT")
    for sx2 in (-1, 1):
        for sy2 in (-1, 1):
            s.box((sx2 * 24.0, sy2 * 18.0, 288.6), (1.2, 1.2, 1.2), "RED")
    kit.antenna_cluster(s, 12.0, 10.0, 288.4, dark, 3, spread=2.4, height=8.0)
    s.box((0, 0, h - 0.7), (1.6, 1.6, 1.6), "RED")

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
