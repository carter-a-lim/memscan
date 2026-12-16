"""Hero 5 — CAMPUSCOMPASS, 220 m. A hillside campus in setbacks.

The read is terraced and legible from the side: six setback volumes climb the
tower like a campus on a slope, each one a roof terrace with a parapet, planting
and a lit edge, and external circulation — a zig-zag of stair flights with lit
nosings — climbs the front face in plain sight. A lift tower stands off the +X
flank with a landing at every terrace, and the top is a waypoint: a beacon deck
with a railed ring and a marker light, which is what a navigation tower is for.

Contract unchanged: four slots L3/L4/LIT/RED, facade: false, pivot at the base
centre with min Y = 0, height in real metres.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

SLUG = "hero-campuscompass"
NAME = "CAMPUSCOMPASS"

SPEC = {
    "height": 220,
    "base_h": 26,
    "base_w": 46,
    "base_d": 36,
    "setback_x": 3.0,
    "setback_y": 7.0,
    "terraces": 6,
    "step": 26,
    "density": 1.0,
    "crown": "beacon",
    "family": "L4",
    "seed": 5,
}

BAND = 7.6


def floors(s, side, x0, x1, y0, y1, z0, z1, mat, every=BAND, lit_every=2,
           lip=0.45, thick=0.4, lit="LIT"):
    u0, u1 = kit.face_span(side, x0, x1, y0, y1)
    n = int((z1 - z0) // every)
    for i in range(1, n + 1):
        z = z0 + i * every
        s.box(kit.face_point(side, x0, x1, y0, y1, (u0 + u1) / 2, z, thick / 2),
              kit.face_size(side, u1 - u0 - 0.4, thick, lip), mat)
        if i % lit_every == 0 and u1 - u0 > 8.0:
            seg = (u1 - u0 - 2.2) / 3
            for k in range(3):
                u = u0 + 1.1 + seg * (k + 0.5)
                s.box(kit.face_point(side, x0, x1, y0, y1, u, z + lip * 0.5, thick + 0.2),
                      kit.face_size(side, seg * 0.68, 0.16, 0.44), lit)


def planter(s, x, y, w, d, z, mat):
    """A terrace planter with a low hedge: the campus green, in mass."""
    s.box((x, y, z + 0.5), (w, d, 1.0), mat)
    s.box((x, y, z + 1.5), (w * 0.86, d * 0.8, 0.8), "L3")


def tree(s, x, y, z, mat):
    s.box((x, y, z + 1.2), (0.5, 0.5, 2.4), mat)
    s.box((x, y, z + 3.9), (3.4, 3.0, 2.0), "L3")


def flight(s, x0, x1, y, z0, z1, mat):
    """A stair flight from z0 to z1 along x: treads, lit nosings, two handrails."""
    s.beam((x0, y, z0), (x1, y, z1), 0.45, 3.0, mat)
    span = abs(x1 - x0) / 8.0
    for i in range(8):
        t = (i + 0.5) / 8.0
        x = x0 + (x1 - x0) * t
        z = z0 + (z1 - z0) * t
        s.box((x, y, z + 0.3), (span * 0.9, 3.0, 0.36), mat)
    s.box((x0 + (x1 - x0) * 0.08, y - 1.52, z0 + (z1 - z0) * 0.08 + 0.44),
          (abs(x1 - x0) * 0.12, 0.12, 0.16), "LIT")
    s.beam((x0, y - 1.3, z0 + 0.9), (x1, y - 1.3, z1 + 0.9), 0.11, 0.11, "LIT")
    s.beam((x0, y + 1.3, z0 + 0.9), (x1, y + 1.3, z1 + 0.9), 0.18, 0.18, mat)
    for t in (0.0, 0.35, 0.7, 1.0):
        x = x0 + (x1 - x0) * t
        z = z0 + (z1 - z0) * t
        s.box((x, y - 1.3, (z + 0.9 + z) / 2), (0.14, 0.14, 0.9), mat)


def roof_kit(s, rng, hx, hy, cy, z, mat, dens):
    """What stands on a terrace roof: railings, planting, plant, a head house."""
    for k in range(7):
        x = -hx + 2.0 + (2 * hx - 4.0) * k / 6
        s.box((x, cy - hy + 0.8, z + 0.85), (0.16, 0.16, 1.7), mat)
        s.box((x, cy - hy + 0.8, z + 1.62), (0.2, 1.4, 0.12), mat)
    for k in range(5):
        y = cy - hy + 3.0 + (2 * hy - 6.0) * k / 4
        s.box((hx - 0.8, y, z + 0.85), (0.16, 0.16, 1.7), mat)
    for k in (-1, 0, 1):
        planter(s, k * hx * 0.45, cy - hy + 3.0, hx * 0.32, 3.0, z, mat)
        if k:
            tree(s, k * hx * 0.45, cy - hy + 3.0, z + 1.9, mat)
    for _ in range(int(2 * dens)):
        px = -hx * 0.5 + rng.uniform(0, hx)
        py = cy + hy * 0.3 + rng.uniform(-2.0, 4.0)
        w = rng.uniform(2.0, 4.4)
        s.box((px, py, z + 1.1), (w, w * 0.8, 2.2), mat)
        s.box((px, py, z + 2.3), (w * 0.7, w * 0.5, 0.3), "LIT")
    s.box((hx - 6.0, cy + hy - 6.0, z + 1.9), (7.0, 6.0, 3.8), mat)
    s.box((hx - 6.0, cy + hy - 9.55, z + 2.4), (4.0, 0.3, 2.2), "LIT")


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"
    dens = float(spec["density"])
    base_h = float(spec["base_h"])
    bw, bd = float(spec["base_w"]), float(spec["base_d"])
    n_ter = int(spec["terraces"])
    step = float(spec["step"])

    # -- base ---------------------------------------------------------------
    kit.bevel(s, (0, 0, 3.0), (bw * 2 + 12, bd * 2 + 12, 6.0), chamfer=1.8, top=0.5,
              bottom=0.0, mat=fam)
    kit.bevel(s, (0, 0, base_h / 2 + 3.0), (bw * 2, bd * 2, base_h - 6.0), chamfer=2.2,
              top=0.8, mat=fam)
    kit.cove_light(s, "-y", -bw - 6, bw + 6, -bd - 6, bd + 6, 6.0, depth=1.2)
    for cx in (-20.0, 20.0):
        s.box((cx, -bd + 1.0, 9.0), (8.0, 8.0, 14.0), dark)
        s.box((cx, -bd + 1.0, 16.4), (9.2, 9.0, 0.6), "LIT")
    kit.bevel(s, (0, -bd + 4.0, 20.0), (46.0, 10.0, 6.0), chamfer=0.6, top=0.3, mat=fam)
    s.box((0, -bd + 5.0, 4.0), (24.0, 0.6, 5.0), "LIT")
    kit.decal(s, "-y", -22.0, 22.0, -bd + 5.0, -bd + 5.0, 0.0, 12.0, 25.0, 6.0, dark)
    for i in range(3):
        w = bw + 6 - i * 2.4
        s.box((0, -bd - 6 - 1.2 - i * 1.6, (3.6 - i * 1.2) / 2), (w * 2, 3.2, 3.6 - i * 1.2), fam)
    kit.panel_lines(s, "-y", -bw + 3, bw - 3, -bd + 3, bd - 3, 8.0, base_h - 2.0, dark,
                    pitch_u=3.8, pitch_z=BAND, w=0.3, d=0.14)
    kit.panel_lines(s, "+x", bw - 3, bw - 3, -bd + 3, bd - 3, 8.0, base_h - 2.0, dark,
                    pitch_u=3.8, pitch_z=BAND, w=0.3, d=0.14)
    kit.greeble_scatter(s, rng, "-y", -bw + 3, -24.0, -bd + 3, bd - 3, 10.0, base_h - 3.0,
                        int(3 * dens), mat=fam)
    kit.greeble_scatter(s, rng, "+x", -bd + 3, bd - 3, bw - 3, bw - 3, 10.0, base_h - 3.0,
                        int(3 * dens), mat=fam)
    kit.blade_sign(s, "-y", -bw, bw, -bd, bd, bw - 8.0, 16.0, 16.0, 1.8, dark)
    kit.blade_sign(s, "-y", -bw, bw, -bd, bd, -28.0, 15.0, 12.0, 1.6, dark)
    # the street level, cut into the plinth face: an arcade at eye height,
    # because a shopfront behind the apron is a shopfront nobody sees
    plinth_y = -(bd + 6.0)
    for k in range(7):
        x = -bw - 1.0 + k * (2 * bw + 2.0) / 6
        s.box((x, plinth_y + 1.2, 3.2), (7.0, 2.4, 6.4), dark)
        s.box((x, plinth_y - 0.5, 3.4), (5.8, 0.4, 4.2), "LIT")
        s.box((x, plinth_y - 1.0, 6.5), (7.6, 2.2, 0.5), fam)
        s.box((x, plinth_y - 0.9, 0.4), (7.0, 1.6, 0.8), dark)
    s.box((0, plinth_y - 1.4, 5.9), (2 * bw + 6.0, 0.3, 0.3), "LIT")
    # and a mezzanine row on the base itself, above the arcade roof
    for k in range(6):
        x = -bw + 8.0 + k * (2 * bw - 16.0) / 5
        s.box((x, -bd - 0.4, 9.4), (6.0, 0.8, 4.6), dark)
        s.box((x, -bd - 1.3, 9.9), (5.2, 0.4, 2.4), "LIT")
    s.box((0, -bd - 2.2, 12.6), (2 * bw - 14, 5.0, 0.5), fam)
    for k in range(5):
        s.box((-bw + 9.0 + k * (2 * bw - 18.0) / 4, -bd - 2.2, 12.0),
              (0.3, 0.3, 1.2), dark)

    # -- terraces: a hillside, cut into the slope ---------------------------
    sx, sy = float(spec["setback_x"]), float(spec["setback_y"])
    z = base_h
    ter = []
    for i in range(n_ter):
        hx = bw - sx * (i + 1)
        front = -(bd - sy * (i + 1))
        cy = (bd + front) / 2
        hy = (bd - front) / 2
        z1 = z + step
        kit.bevel(s, (0, cy, (z + z1) / 2), (hx * 2, hy * 2, step), chamfer=1.8,
                  top=1.0, bottom=0.9, mat=fam if i % 2 == 0 else dark)
        s.ring(-hx, hx, cy - hy, cy + hy, z1 - 1.4, 1.4, 0.6, dark)
        s.ring(-hx - 0.6, hx + 0.6, cy - hy - 0.6, cy + hy + 0.6, z1, 0.8, 0.5, "LIT")
        roof_kit(s, rng, hx, hy, cy, z1, dark, dens)
        for side in ("-y", "+x", "-x"):
            floors(s, side, -hx, hx, cy - hy, cy + hy, z + 2.0, z1 - 2.0,
                   dark if i % 2 == 0 else fam)
            kit.panel_lines(s, side, -hx, hx, cy - hy, cy + hy, z + 2.2, z1 - 2.2, dark,
                            pitch_u=3.8, pitch_z=BAND, w=0.28, d=0.13)
        # a balcony bay hung off each setback edge, so the face is not a wall
        for k, bx in enumerate((-hx * 0.55, hx * 0.55)):
            s.box((bx, cy - hy - 1.8, z + 5.0), (hx * 0.5, 3.6, 0.5), dark)
            s.box((bx, cy - hy - 3.5, z + 5.8), (hx * 0.5, 0.18, 0.18), "LIT")
            for px in (-1, 1):
                s.box((bx + px * hx * 0.22, cy - hy - 3.5, z + 7.0),
                      (0.16, 0.16, 2.6), dark)
            s.box((bx, cy - hy - 0.2, z + 7.4), (hx * 0.4, 0.3, 1.6), "LIT" if not k else dark)
        kit.greeble_scatter(s, rng, "-y", -hx, hx, cy - hy, cy + hy, z + 4.0, z1 - 5.0,
                            int(4 * dens), mat=fam)
        kit.cove_light(s, "-y", -hx, hx, cy - hy, cy + hy, z1 - 0.2, depth=0.8)
        ter.append((hx, hy, cy, z, z1))
        z = z1

    # -- circulation: one climbing run per terrace, on the receding face -----
    for i in range(1, n_ter):
        hx, hy, cy, z0, z1 = ter[i]
        y = cy - hy - 1.5
        flight(s, -hx + 5.0, hx - 5.0, y, z0 + 1.4, z1 - 1.4, dark if i % 2 else fam)
        s.box((0, y - 1.7, z1 - 0.2), (hx * 1.6, 3.2, 0.4), dark)
    # the lift spine steps in with the terraces, with a landing at every roof
    for i, (hx, hy, cy, z0, z1) in enumerate(ter):
        px = hx + 5.0
        s.box((px, cy, (z0 + z1) / 2), (6.0, 8.0, z1 - z0), dark)
        s.box((px - 3.2, cy, (z0 + z1) / 2), (0.4, 4.0, z1 - z0), "LIT")
        s.box((px - 4.6, cy, z1 - 0.9), (hx * 0.5, 6.0, 0.5), dark)
        s.box((px - 3.0, cy + 4.4, z1 - 1.6), (0.5, 0.4, 1.2), "LIT")

    # -- crown: the waypoint -------------------------------------------------
    # A navigation tower's top is a dial, not a lid: a wide head, a viewing deck
    # that overhangs on every side, and a lit compass ring on it that still reads
    # from the orbit camera, where the deck is seen almost square on.
    zt = ter[-1][4]
    chx, chy, ccy = 15.0, 10.0, 20.0
    kit.bevel(s, (0, ccy, (zt + zt + 18.0) / 2), (chx * 2, chy * 2, 18.0),
              chamfer=1.4, top=0.6, bottom=0.8, mat=fam)
    for side in ("-y", "+x", "-x"):
        floors(s, side, -chx, chx, ccy - chy, ccy + chy, zt + 2.5, zt + 16.0, dark,
               every=5.5, lit_every=1)
    kit.cove_light(s, "-y", -chx, chx, ccy - chy, ccy + chy, zt + 18.0, depth=1.1)
    # the viewing deck, 4 m proud all round, lit along its soffit
    dz = zt + 19.4
    kit.bevel(s, (0, ccy, dz), (chx * 2 + 8.0, chy * 2 + 8.0, 2.2), chamfer=0.5,
              top=0.2, mat=dark)
    s.ring(-chx - 3.6, chx + 3.6, ccy - chy - 3.6, ccy + chy + 3.6, dz + 2.2, 0.5, 0.4, "LIT")
    for k in range(5):
        s.box((-chx - 3.2 + (chx * 2 + 6.4) * k / 4, ccy - chy - 3.2, dz + 1.0),
              (0.3, 0.4, 0.5), "LIT")
    for k in range(9):
        s.box((-chx - 3.4 + (chx * 2 + 6.8) * k / 8, ccy - chy - 3.4, dz + 3.1),
              (0.2, 0.2, 1.8), dark)
    # the dial: a compass ring in the deck, four cardinal marks, spokes
    ring_z = dz + 2.3
    s.ring(-11.0, 11.0, ccy - 11.0, ccy + 11.0, ring_z, 0.45, 0.35, "LIT")
    s.ring(-6.4, 6.4, ccy - 6.4, ccy + 6.4, ring_z, 0.35, 0.3, dark)
    for k in range(4):
        cx, cy2 = (11.0, 0.0) if k == 0 else ((-11.0, 0.0) if k == 1 else ((0.0, 11.0) if k == 2 else (0.0, -11.0)))
        s.box((cx, ccy + cy2, ring_z + 0.1), (1.6 if abs(cx) > 0 else 0.5, 0.5 if abs(cx) > 0 else 1.6, 0.5),
              "LIT" if k in (0, 2) else "RED")
    for k in range(8):
        a = k * math.pi / 4
        s.box((math.cos(a) * 8.7, ccy + math.sin(a) * 8.7, ring_z + 0.05),
              (0.28, 0.9, 0.3) if abs(math.cos(a)) > 0.5 else (0.9, 0.28, 0.3), dark)
    # the light itself
    kit.bevel(s, (0, ccy, dz + 4.3), (9.0, 9.0, 3.6), chamfer=0.6, top=0.3, mat=dark)
    s.ring(-4.6, 4.6, ccy - 4.6, ccy + 4.6, dz + 6.2, 0.5, 0.4, "LIT")
    kit.mast(s, 0.0, ccy, dz + 6.0, h - 1.2, 3.0, dark)
    s.ring(-2.6, 2.6, ccy - 2.6, ccy + 2.6, h - 6.2, 0.6, 0.6, "LIT")
    s.box((0, ccy, h - 0.9), (1.4, 1.4, 1.8), "RED")
    kit.dish_cluster(s, -12.0, ccy - 6.0, dz + 2.3, dark, 2)
    kit.antenna_cluster(s, 12.0, ccy + 5.0, dz + 2.3, dark, 2, height=9.0)
    kit.catwalk(s, "-y", -chx, chx, ccy - chy, ccy + chy, zt + 15.0, a0=-chx + 3,
                a1=chx - 3, width=2.2, mat=dark)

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
