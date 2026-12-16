"""Hero 4 — OFFMENU, 240 m. A market with a tower growing out of its roof.

Hospitality, not office. The base is a low, wide, open hall — columns, a deep
roof, two rows of stalls with lit counters and awnings, a mezzanine, hanging
lamps and a canopy of small signs — and the shaft grows out of that roof through
a flared collar instead of standing on a plinth. It is the squat tower in the
set: 240 m on a 160 m base, so the skyline gets a proportion the others do not
have.

The corner carries six blade signs climbing 150 m, alternating sodium and
magenta; the roof carries a billboard over the hall and a water tank behind it.

Contract unchanged: four slots L3/L4/LIT/RED, facade: false, pivot at the base
centre with min Y = 0, height in real metres.
"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-offmenu"
NAME = "OFFMENU"

SPEC = {
    "height": 240,
    "hall_h": 26,
    "hall_w": 80,
    "hall_d": 44,
    "density": 1.0,
    "crown": "board",
    "family": "L3",
    "seed": 12,
}

BAND = 7.6


def floors(s, side, x0, x1, y0, y1, z0, z1, mat, every=BAND, lit_every=2,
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
                      kit.face_size(side, seg * 0.7, 0.16, 0.46), lit)


def fins(s, side, x0, x1, y0, y1, z0, z1, pitch, w=1.4, d=0.9, mat="L3"):
    u0, u1 = kit.face_span(side, x0, x1, y0, y1)
    n = int((u1 - u0) // pitch)
    for i in range(1, n + 1):
        u = u0 + i * pitch
        s.box(kit.face_point(side, x0, x1, y0, y1, u, (z0 + z1) / 2, d / 2),
              kit.face_size(side, w, d, z1 - z0), mat)


def stall(s, x, y, w, d, face, mat, awn="LIT"):
    """One market stall: counter, back, awning, hood, sign, two crates."""
    counter = (w, d, 1.0)
    s.box((x, y, 2.0), counter, "LIT")
    s.box((x, y - d * 0.5, 2.7), (w, 0.3, 2.0), mat)
    # awning proud of the counter, with a lit underside
    if face == "-y":
        s.box((x, y - d * 0.5 - d, 4.4), (w + 0.8, d * 2.0, 0.35), mat)
        s.box((x, y - d * 0.5 - d, 4.15), (w + 0.4, d * 1.8, 0.16), awn)
    else:
        s.box((x + d * 0.5 + d, y, 4.4), (d * 2.0, w + 0.8, 0.35), mat)
        s.box((x + d * 0.5 + d, y, 4.15), (d * 1.8, w + 0.4, 0.16), awn)
    s.box((x, y, 5.6), (w * 0.6, 0.25, 1.1), "LIT")
    for k in (-1, 1):
        s.box((x + k * w * 0.32, y + d * 0.7, 1.4), (0.8, 0.8, 0.8), mat)


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"
    dens = float(spec["density"])
    hall_h = float(spec["hall_h"])
    hw, hd = float(spec["hall_w"]), float(spec["hall_d"])

    # -- the market hall ----------------------------------------------------
    kit.bevel(s, (0, 0, 0.8), (hw * 2 + 8, hd * 2 + 8, 1.6), chamfer=1.2, top=0.3,
              bottom=0.0, mat=fam)
    s.box((0, 0, 2.2), (hw * 2 - 6, hd * 2 - 6, 0.25), fam)
    # lit aisles, not a lit floor: the light is in the walkways and the counters
    for i in range(4):
        s.box((0, -30.0 + i * 20.0, 2.36), (hw * 2 - 14, 1.8, 0.08), "LIT")
    # columns: a grid that carries a deep roof, open on every side
    for cx in (-72.0, -48.0, -24.0, 0.0, 24.0, 48.0, 72.0):
        for cy in (-40.0, -18.0, 18.0, 40.0):
            s.box((cx, cy, 1.6 + (hall_h - 4.6) / 2), (1.6, 1.6, hall_h - 4.6), dark)
    kit.bevel(s, (0, 0, hall_h - 1.2), (hw * 2 + 4, hd * 2 + 4, 4.0), chamfer=1.4,
              top=0.5, mat=fam)
    s.box((0, 0, hall_h - 3.4), (hw * 2 - 4, hd * 2 - 4, 0.6), dark)
    kit.cove_light(s, "-y", -hw, hw, -hd, hd, hall_h - 3.9, depth=0.9, mat="LIT")
    kit.cove_light(s, "+x", -hw, hw, -hd, hd, hall_h - 3.9, depth=0.9, mat="LIT")
    # The roof edge: a lit fascia that holds the hall at 2 km. It is an edge, not
    # a bar — a thin line in a dark reveal, so it reads as the building's rim
    # rather than a strip light with a 2 m face behind it.
    s.ring(-hw - 2, hw + 2, -hd - 2, hd + 2, hall_h - 5.4, 0.8, 0.6, dark)
    s.ring(-hw - 2.4, hw + 2.4, -hd - 2.4, hd + 2.4, hall_h - 4.6, 0.6, 0.4, "LIT")
    s.ring(-hw - 2, hw + 2, -hd - 2, hd + 2, hall_h - 3.6, 0.7, 0.6, dark)

    # stalls, two rows, awnings facing the plaza
    for i in range(9):
        x = -64.0 + i * 16.0
        stall(s, x, -34.0, 7.0, 3.0, "-y", dark)
        if i % 2 == 0:
            stall(s, x, 34.0, 6.0, 3.0, "+y", dark)
    for i in range(4):
        x = -40.0 + i * 24.0
        stall(s, x, 6.0, 6.0, 3.0, "-y", dark)
    for i in range(3):
        y = -28.0 + i * 28.0
        stall(s, -70.0, y, 5.0, 2.6, "+x", dark)
        stall(s, 70.0, y, 5.0, 2.6, "+x", dark)
    # shelving and crates along the back of the hall
    for i in range(9):
        s.box((-64.0 + i * 16.0, 38.0, 2.8), (3.4, 1.2, 3.6), dark)
        s.box((-64.0 + i * 16.0, 38.0, 4.7), (3.0, 0.9, 0.3), "LIT" if i % 2 else "RED")
    # a mezzanine over the back third, with its own stalls and railings
    s.box((0, 26.0, 12.0), (hw * 2 - 8, 30.0, 0.6), fam)
    for k in range(6):
        s.box((-hw + 12 + k * 26.0, 10.0, 13.0), (2.0, 0.9, 1.6), "LIT")
    s.box((0, 10.6, 12.9), (hw * 2 - 10, 0.25, 1.0), dark)
    # The hall is all sodium except here. Four material slots give two emitters —
    # LIT is sodium in the shader and RED is magenta — so the cold source is RED:
    # a strip under the mezzanine soffit and the wash it throws on the deck below.
    s.box((-12.0, 11.2, 11.7), (15.0, 0.42, 0.22), "RED")
    s.box((-12.0, 12.6, 11.9), (16.0, 0.12, 1.4), "RED")
    # and the sign it is the light for, hung off the mezzanine edge over the aisle
    # so it is seen from the street: one object, in a dark frame, not a band
    s.box((-12.0, 10.3, 15.4), (12.0, 0.3, 3.6), "RED")
    s.box((-12.0, 10.1, 15.4), (13.2, 0.4, 4.8), dark)
    s.box((-12.0, 10.2, 12.2), (13.2, 0.4, 0.3), dark)
    s.box((-12.0, 10.4, 18.1), (10.0, 0.3, 0.25), dark)
    for i in range(5):
        stall(s, -48.0 + i * 24.0, 30.0, 6.0, 3.0, "-y", dark)
    # stairs up to the mezzanine, in plain sight
    for i in range(8):
        s.box((-hw + 6.0, 6.0 + i * 2.4, 1.5 + i * 1.5), (3.0, 2.4, 0.6), fam)
        s.box((-hw + 4.4, 6.0 + i * 2.4, 3.2 + i * 1.5), (0.2, 2.4, 0.9), "LIT")

    # hanging lamps and a canopy of small signs under the roof
    for i in range(9):
        for j in range(4):
            s.box((-60.0 + i * 20.0, -24.0 + j * 24.0, hall_h - 6.4),
                  (1.8, 1.8, 0.4), "LIT")
            s.box((-60.0 + i * 20.0, -24.0 + j * 24.0, hall_h - 7.4),
                  (0.2, 0.2, 2.0), dark)
    for i in range(12):
        s.box((-70.0 + i * 13.0, -20.0, 8.0), (5.0, 1.2, 2.2), dark)
        s.box((-70.0 + i * 13.0, -20.0, 8.0), (4.4, 0.2, 1.6), "LIT" if i % 3 else "RED")

    # -- the tower grows out of the roof ------------------------------------
    z0 = hall_h - 1.0
    kit.bevel(s, (0, 0, z0 + 6.0), (96.0, 82.0, 12.0), chamfer=2.0, top=0.5, mat=dark)
    kit.cove_light(s, "-y", -48.0, 48.0, -41.0, 41.0, z0 + 2.0, depth=1.6, mat="RED")
    s.ring(-48.0, 48.0, -41.0, 41.0, z0 + 2.4, 2.6, 0.8, "LIT")

    sx, sy = 40.0, 34.0
    tops = (120.0, 180.0, h - 26.0)
    halves = ((sx, sy), (34.0, 29.0), (28.0, 24.0))
    for idx, (top, (hx, hy)) in enumerate(zip(tops, halves)):
        start = z0 + 10.0 if idx == 0 else tops[idx - 1]
        kit.bevel(s, (0, 0, (start + top) / 2), (hx * 2, hy * 2, top - start),
                  chamfer=min(2.6, max(1.2, hx * 0.08)), top=1.0, bottom=0.9,
                  mat=fam if idx % 2 == 0 else dark)
        floors(s, "-y", -hx, hx, -hy, hy, start + 2.0, top - 2.0, dark if idx % 2 == 0 else fam)
        floors(s, "+x", -hx, hx, -hy, hy, start + 2.0, top - 2.0, dark if idx % 2 == 0 else fam)
        kit.panel_lines(s, "-y", -hx, hx, -hy, hy, start + 2.2, min(top - 2.2, 110.0),
                        dark, pitch_u=3.8, pitch_z=BAND, w=0.3, d=0.14)
        if top > 120.0:
            kit.panel_lines(s, "-y", -hx, hx, -hy, hy, 112.0, top - 2.2, dark,
                            pitch_u=4.2, pitch_z=11.4, w=0.3, d=0.09, plate=True)
        fins(s, "-y", -hx + 2.0, hx - 2.0, -hy, hy, start + 3.0, top - 3.0,
             pitch=max(7.0, hx * 0.4), w=1.3, d=0.8, mat=dark if idx % 2 == 0 else fam)
        kit.panel_lines(s, "+x", hx, hx, -hy, hy, start + 2.2, min(top - 2.2, 110.0),
                        dark, pitch_u=3.8, pitch_z=BAND, w=0.3, d=0.14)
        fins(s, "+x", -hx + 2.0, hx - 2.0, -hy, hy, start + 3.0, top - 3.0,
             pitch=max(7.0, hy * 0.42), w=1.3, d=0.8, mat=fam if idx % 2 == 0 else dark)
        kit.greeble_scatter(s, rng, "-y", -hx, hx, -hy, hy, start + 4.0, top - 5.0,
                            int(7 * dens), mat=fam)
        kit.greeble_scatter(s, rng, "+x", -hx, hx, -hy, hy, start + 4.0, top - 5.0,
                            int(4 * dens), mat=dark)
    # setbacks: a lit lip and a shadow reveal, no plate
    for top, (hx, hy) in zip(tops, halves):
        s.ring(-hx, hx, -hy, hy, top - 3.4, 3.0, 0.6, "LIT")
        kit.cove_light(s, "-y", -hx, hx, -hy, hy, top - 0.4, depth=0.9)
    s.ring(-48.0, 48.0, -41.0, 41.0, tops[0] - 3.4, 3.0, 0.7, "LIT")

    # the corner sign ladder, six blades climbing 150 m
    for i in range(6):
        z = 46.0 + i * 30.0
        kit.blade_sign(s, "-y", -40.0, 40.0, -34.0, 34.0, 33.0, z, 18.0 - i * 1.2,
                       2.2, dark, lit="LIT" if i % 2 == 0 else "RED")
        s.box((36.0, -36.0, z), (4.0, 1.0, 0.5), dark)
    kit.decal(s, "-y", -40.0, 40.0, -34.0, 34.0, 0.0, 88.0, 30.0, 16.0, dark)
    kit.lift(s, "+x", -40.0, 40.0, -34.0, 34.0, 20.0, z0 + 12.0, 200.0, dark, landings=6)
    kit.catwalk(s, "-y", -40.0, 40.0, -34.0, 34.0, 140.0, a0=-30.0, a1=30.0, width=2.6, mat=fam)
    kit.catwalk(s, "+x", -40.0, 40.0, -34.0, 34.0, 196.0, a0=-26.0, a1=26.0, width=2.2, mat=dark)
    kit.catwalk(s, "-y", -34.0, 34.0, -29.0, 29.0, 218.0, a0=-26.0, a1=26.0, width=2.2, mat=fam)

    # -- the roof crown: billboard, tank, plant ----------------------------
    top_hx, top_hy = halves[-1]
    kit.bevel(s, (0, 0, h - 24.0), (top_hx * 2 + 8, top_hy * 2 + 8, 4.0), chamfer=1.0,
              top=0.4, mat=dark)
    s.ring(-top_hx - 4, top_hx + 4, -top_hy - 4, top_hy + 4, h - 22.4, 2.2, 0.7, "LIT")
    for px in (-11.0, 11.0):
        s.box((px, -top_hy + 4.0, h - 12.0), (0.8, 0.8, 18.0), dark)
    s.box((0, -top_hy + 4.0, h - 4.4), (30.0, 0.7, 12.0), dark)
    s.box((0, -top_hy + 3.4, h - 4.4), (28.0, 0.2, 10.6), "LIT")
    for k in range(4):
        s.box((0, -top_hy + 3.2, h - 4.4), (28.0, 0.15, 0.3), dark)
    kit.water_tank(s, 14.0, 12.0, h - 20.0, 10.0, dark)
    kit.dish_cluster(s, -14.0, 10.0, h - 20.0, dark, 2)
    kit.greeble_scatter(s, rng, "-y", -top_hx, top_hx, -top_hy, top_hy, h - 22.0,
                        h - 6.0, int(4 * dens), mat=fam)
    kit.mast(s, -16.0, -8.0, h - 20.0, h - 1.0, 3.4, fam)
    s.box((0, 0, h - 0.7), (1.4, 1.4, 1.4), "RED")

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
