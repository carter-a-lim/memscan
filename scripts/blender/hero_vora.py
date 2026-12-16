"""Hero 3 — VORA, 380 m. Twin shafts, a lit core in the gap, a cantilevered crown.

The grammar's split tower, rebuilt to the v2 kit: a west shaft that stops low
under a sloping roof and an east shaft that carries on to a cantilevered crown,
tied at three heights by skybridges and separated by an exposed lift core, so
the silhouette has a hole in it that a single prism can never have.

What changed in the v2 pass, in the order it pays:

  * every mass is a `kit.bevel()` chamfered prism, never a box, so no silhouette
    edge is a razor line and every corner catches a facet of the ramp;
  * the podium is seven masses with a real 8 m recess for the lobby, a 4 m
    overhanging cornice and steps, not one block;
  * each shaft is five or six nested volumes with 4–6 m setbacks, offsets and a
    cantilevered crown base, so mass is hierarchical instead of stacked;
  * `panel_lines()` cuts a panel rhythm into every large face, `floor_bands`
    runs a floor lip with broken window strips over it, and fins carry the
    vertical;
  * service kit is scattered on a seed: AC banks, louvres, trays, pods, dishes,
    antennas, ducts, plates, a braced truss bay, catwalks, an exterior lift,
    cable runs, cove lights under every overhang and signage as geometry.

Contract unchanged: four slots L3/L4/LIT/RED, facade: false (the tower carries
its own wall), pivot at the base centre with min Y = 0, and the height in real
metres.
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
    "podium_h": 38,
    "podium_w": 76,
    "podium_d": 34,
    "gap": 18,
    "density": 1.0,
    "crown": "dish",
    "family": "L4",
    "seed": 33,
}

# Storey rhythm the wall is cut on. 7.6 m is two floors, which is the band the
# shader's own 3.8 m floor can land on without a modelling drift.
BAND = 7.6


def floors(s, side, x0, x1, y0, y1, z0, z1, mat, every=BAND, lit_every=4,
           lip=0.5, thick=0.42, lit="LIT"):
    """A floor lip on one face, with broken window strips every `lit_every`.

    Broken on purpose: a continuous lit line at 380 m is a neon tube, not
    windows. Three segments per band read as a lit floor.
    """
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


def fins(s, side, x0, x1, y0, y1, z0, z1, pitch, w=1.6, d=0.8, mat="L3"):
    """Full-height vertical fins: the corporate spire's blade, in the wall."""
    u0, u1 = kit.face_span(side, x0, x1, y0, y1)
    n = int((u1 - u0) // pitch)
    for i in range(1, n + 1):
        u = u0 + i * pitch
        s.box(kit.face_point(side, x0, x1, y0, y1, u, (z0 + z1) / 2, d / 2),
              kit.face_size(side, w, d, z1 - z0), mat)


def ring_parapet(s, x0, x1, y0, y1, z, t=0.55, h=1.5, mat="L3"):
    """A parapet round a roof or a setback terrace: four lips, no floor."""
    s.ring(x0 + t / 2, x1 - t / 2, y0 + t / 2, y1 - t / 2, z, h, t, mat)


def shaft(s, rng, cx, cy, hx, hy, z0, z1, mat, faces=("-y", "+x"),
          panel=True, dens=1.0, greebles=6, fins_on=True):
    """One shaft volume: the beveled mass plus its wall, panels and service kit.

    Returns nothing; the volume is a mass in the hierarchy, so its own wall is
    cut on the two faces the camera reads and left plain on the flanks.
    """
    kit.bevel(s, (cx, cy, (z0 + z1) / 2), (hx * 2, hy * 2, z1 - z0),
              chamfer=min(2.4, max(1.2, hx * 0.075)),
              top=0.9, bottom=0.8, mat=mat)
    x0, x1, y0, y1 = cx - hx, cx + hx, cy - hy, cy + hy
    if panel:
        for side in faces:
            floors(s, side, x0, x1, y0, y1, z0 + 2.0, z1 - 2.0, mat)
            # boxes where the eye can stand next to the wall, plates above:
            # the same rhythm, at a fifth of the triangles.
            kit.panel_lines(s, side, x0, x1, y0, y1, z0 + 2.2, min(z1 - 2.2, 92.0),
                            mat, pitch_u=4.2, pitch_z=BAND, w=0.3, d=0.14)
            if z1 > 96.0:
                kit.panel_lines(s, side, x0, x1, y0, y1, 94.0, z1 - 2.2, mat,
                                pitch_u=4.2, pitch_z=11.4, w=0.3, d=0.09, plate=True)
        # the band the wall turns: a reveal at the setback
        s.ring(x0, x1, y0, y1, z1 - 1.2, 1.2, 0.6, mat)
    if fins_on and "-y" in faces:
        fins(s, "-y", x0 + 2.4, x1 - 2.4, y0, y1, z0 + 3.0, z1 - 3.4,
             pitch=max(8.4, hx * 0.42), w=1.4, d=0.7, mat=mat)
    count = int(round(greebles * dens))
    for side in faces:
        kit.greeble_scatter(s, rng, side, x0, x1, y0, y1, z0 + 4.0, z1 - 5.0,
                            count, mat=mat, lit="LIT")


def build(spec: dict):
    s = kit.Solid()
    rng = random.Random(spec["seed"])
    h = float(spec["height"])
    fam = spec["family"]
    dark = "L3" if fam == "L4" else "L4"
    dens = float(spec["density"])
    ph = float(spec["podium_h"])
    pw, pd = float(spec["podium_w"]), float(spec["podium_d"])
    gap = float(spec["gap"])

    # -- podium: seven masses, a real recess, a 4 m cornice -----------------
    # Plinth, body blocks, recessed lobby block, gate lintel, cornice, steps.
    kit.bevel(s, (0, 0, 4.0), (pw * 2 + 8, pd * 2 + 6, 8.0),
              chamfer=1.8, top=0.5, bottom=0.0, mat=fam)
    kit.cove_light(s, "-y", -pw - 4, pw + 4, -pd - 3, pd + 3, 8.0, depth=1.1)
    kit.cove_light(s, "+x", -pw - 4, pw + 4, -pd - 3, pd + 3, 8.0, depth=1.1)
    for i in range(3):
        w = pw + 4 - i * 2.2
        hh = 3.6 - i * 1.2
        s.box((0, -pd - 3 - 1.1 - i * 1.5, hh / 2),
              (w * 2, 2.8, hh), fam)
    kit.bevel(s, (-(pw + 22.0) / 2 - 0.5, 0, (8 + ph - 4) / 2),
              (pw - 22.0, pd * 2, ph - 12.0), chamfer=1.6, top=0.5, mat=dark)
    kit.bevel(s, ((pw + 22.0) / 2 + 0.5, 0, (8 + ph - 4) / 2),
              (pw - 22.0, pd * 2, ph - 12.0), chamfer=1.6, top=0.5, mat=dark)
    # lobby block, recessed 8 m behind the front face
    kit.bevel(s, (0, 8.0, (8 + ph - 4) / 2), (44.0, pd * 2 - 16.0, ph - 12.0),
              chamfer=1.0, top=0.3, mat=fam)
    # the lintel that closes the notch: 20 m deep, 8 m tall, reaching the lobby
    kit.bevel(s, (0, -pd + 6.0, ph - 8.0), (44.0, 20.0, 8.0),
              chamfer=0.8, top=0.4, mat=dark)
    kit.bevel(s, (0, 0, ph - 1.6), (pw * 2 - 8, pd * 2 + 4, 4.4),
              chamfer=1.2, top=0.4, mat=fam)
    kit.cove_light(s, "-y", -pw + 4, pw - 4, -pd - 2, pd + 2, ph - 3.8, depth=0.9)
    kit.cove_light(s, "+x", -pw + 4, pw - 4, -pd - 2, pd + 2, ph - 3.8, depth=0.9)

    # lobby: lit entrance, two boards, columns and bollards on the apron
    s.box((0, -pd + 8.0 - 0.3, 11.4), (22.0, 0.6, 5.2), "LIT")
    for bx in (-15.5, 15.5):
        kit.decal(s, "-y", 0, 0, -pd + 8.0, -pd + 8.0, bx, 17.5, 9.0, 10.0, dark, bars=True)
        s.box((bx, -pd + 4.0, ph - 8.2), (0.8, 8.2, 0.5), "LIT")
    for cx in (-21.0, -10.5, 10.5, 21.0):
        s.box((cx, -pd - 6.5, 6.0), (1.3, 1.3, 12.0), dark)
        s.box((cx, -pd - 6.5, 11.7), (1.6, 1.6, 0.5), "LIT")
    for bx in (-26.0, -18.0, 14.0, 22.0):
        s.box((bx, -pd - 12.0, 0.9), (1.0, 1.0, 1.8), dark)

    # gate hood, apron stripe, and the podium's own panel rhythm
    kit.decal(s, "-y", -22.0, 22.0, -pd - 4.0, -pd - 4.0, 0, ph - 8.0, 32.0, 5.4, fam, bars=True)
    s.box((0, -pd - 8.6, 0.4), (pw * 1.4, 0.35, 0.4), "LIT")
    kit.panel_lines(s, "-y", -pw, pw, -pd, pd, 10.0, ph - 8.0, dark,
                    pitch_u=4.2, pitch_z=BAND, w=0.3, d=0.15, skip_u=((-30.0, 30.0),))
    kit.panel_lines(s, "+x", pw, pw, -pd, pd, 10.0, ph - 8.0, dark,
                    pitch_u=4.2, pitch_z=BAND, w=0.3, d=0.15)
    # the recessed lobby wall carries the panel grid at double pitch
    kit.panel_lines(s, "-y", -21.0, 21.0, -pd + 8.0, -pd + 8.0, 9.0, 26.0, dark,
                    pitch_u=6.3, pitch_z=8.6, w=0.28, d=0.13)

    # -- shafts -------------------------------------------------------------
    west_in, east_in = -gap / 2, gap / 2
    aw, ad = 31.0, 26.0
    bw, bd = 30.0, 27.0
    ax = west_in - aw
    bx = east_in + bw
    a_top, b_top = 248.0, 326.0

    shaft(s, rng, ax, 0.0, aw, ad, ph - 2.0, 150.0, fam, greebles=6 * dens)
    shaft(s, rng, ax - 2.0, 0.5, 26.0, 22.0, 150.0, 214.0, dark, greebles=4 * dens)
    shaft(s, rng, ax - 5.0, -1.0, 21.0, 18.0, 214.0, a_top, fam, greebles=3 * dens,
          panel=False, fins_on=False)
    # west roof: three stepped, shrinking masses under a slope
    for i in range(3):
        kit.bevel(s, (ax - 6.0 - i * 1.6, -1.0, a_top + 3.6 + i * 5.6),
                  ((17.0 - i * 4.2) * 2, (15.0 - i * 3.6) * 2, 6.2),
                  chamfer=1.0, top=0.5, mat=fam if i % 2 == 0 else dark)
    ring_parapet(s, ax - 5.0 - 21.0, ax - 5.0 + 21.0, -19.0, 17.0, a_top, mat=dark)
    kit.cove_light(s, "-y", ax - 5.0 - 21.0, ax - 5.0 + 21.0, -19.0, 17.0, a_top - 0.2, depth=0.9)
    kit.greeble_scatter(s, rng, "-y", ax - 5.0 - 21.0, ax - 5.0 + 21.0, -19.0, 17.0,
                        a_top + 1.0, a_top + 16.0, int(3 * dens), mat=dark)
    kit.antenna_cluster(s, ax - 8.0, 3.0, a_top + 16.4, dark, 3)

    shaft(s, rng, bx, 0.0, bw, bd, ph - 2.0, 176.0, dark, greebles=6 * dens)
    shaft(s, rng, bx + 2.0, 0.5, 25.0, 23.0, 176.0, 268.0, fam, greebles=5 * dens)
    shaft(s, rng, bx - 1.0, -1.0, 21.0, 19.0, 268.0, b_top, dark, greebles=4 * dens,
          panel=False, fins_on=False)
    # the crown base cantilevers 4 m over the neck below it
    kit.bevel(s, (bx + 1.0, 0.0, (b_top + 344.0) / 2), (50.0, 44.0, 344.0 - b_top),
              chamfer=1.5, top=0.6, mat=fam)
    kit.cove_light(s, "-y", bx + 1.0 - 25.0, bx + 1.0 + 25.0, -22.0, 22.0, b_top - 0.2, depth=1.0)
    kit.cove_light(s, "+x", bx + 1.0 - 25.0, bx + 1.0 + 25.0, -22.0, 22.0, b_top - 0.2, depth=1.0)
    kit.bevel(s, (bx + 1.0, 0.0, (344.0 + 356.0) / 2), (32.0, 30.0, 12.0),
              chamfer=1.2, top=0.5, mat=dark)
    ring_parapet(s, bx - 24.0, bx + 26.0, -22.0, 22.0, 344.0, mat=fam)

    # -- the core in the gap, and three skybridges --------------------------
    core_z0, core_z1 = ph - 2.0, a_top - 4.0
    kit.bevel(s, (0, 0, (core_z0 + core_z1) / 2), (11.0, 14.0, core_z1 - core_z0),
              chamfer=0.7, top=0.4, mat=dark)
    n_slot = max(1, int((core_z1 - core_z0) / 38.0))
    for i in range(n_slot):
        z = core_z0 + (core_z1 - core_z0) * (i + 0.5) / n_slot
        for sy in (-1, 1):
            s.box((0, sy * 7.15, z), (5.0, 0.5, 2.2), "LIT")
        s.box((0, 0, z + 3.6), (12.6, 15.6, 0.4), dark)
    kit.cables(s, (-3.4, -7.6, core_z0 + 6.0), (-3.4, -7.6, core_z1 - 6.0),
               sag=0.0, segments=9, w=0.16, mat=dark, count=3, spread=0.3)
    kit.cables(s, (3.4, -7.6, core_z0 + 6.0), (3.4, -7.6, core_z1 - 6.0),
               sag=0.0, segments=9, w=0.16, mat=dark, count=2, spread=0.3)
    kit.greeble_scatter(s, rng, "-y", -5.5, 5.5, -7.0, 7.0, core_z0 + 6.0, core_z1 - 8.0,
                        int(3 * dens), mat=dark)

    bridges = ((100.0, -14.0, 14.0), (162.0, -21.0, 21.0), (220.0, -28.0, 17.0))
    for zb, b0, b1 in bridges:
        w = b1 - b0
        kit.bevel(s, ((b0 + b1) / 2, 0, zb), (w, 14.0, 9.0), chamfer=0.8, top=0.4, mat=fam)
        s.box(((b0 + b1) / 2, 0, zb + 5.2), (w + 2.0, 16.0, 0.5), dark)
        s.box(((b0 + b1) / 2, 0, zb + 5.7), (w * 0.7, 0.5, 0.5), "LIT")
        for sy in (-1, 1):
            s.box(((b0 + b1) / 2, sy * 6.8, zb + 3.4), (w * 0.94, 0.4, 0.5), "LIT")
            kit.cove_light(s, "-y", b0, b1, sy * 7.0, sy * 5.0, zb - 4.6, depth=0.8)
        kit.truss(s, "-y", b0, b1, -7.0, 7.0, zb - 5.4, zb - 4.4, bays=5, depth=0.5,
                  chord=0.4, mat=dark)
        kit.catwalk(s, "-y", b0, b1, -7.0, 7.0, zb + 5.4, a0=b0 + 1.4, a1=b1 - 1.4,
                    width=2.0, mat=dark)

    # -- the lit core's flank, the lifts and the truss ----------------------
    kit.truss(s, "-y", ax - aw + 3.0, ax + aw - 3.0, -ad, ad, 44.0, 140.0,
              bays=5, depth=1.8, chord=0.8, mat=dark)
    kit.catwalk(s, "-y", ax - aw, ax + aw, -ad, ad, 74.0, a0=ax - aw + 1.5,
                a1=ax + aw - 1.5, width=2.6, mat=dark)
    kit.catwalk(s, "+x", ax - aw, ax + aw, -ad, ad, 198.0, a0=-16.0, a1=14.0,
                width=2.2, mat=fam)
    kit.catwalk(s, "-y", bx - bw, bx + bw, -bd, bd, 128.0, a0=bx - bw + 1.5,
                a1=bx + bw - 1.5, width=2.4, mat=fam)
    kit.catwalk(s, "-y", bx - 25.0, bx + 25.0, -23.0, 23.0, 250.0, a0=bx - 20.0,
                a1=bx + 20.0, width=2.2, mat=dark)
    kit.lift(s, "+x", bx - bw, bx + bw, -bd, bd, -14.0, 50.0, 300.0, dark, landings=6)
    kit.lift(s, "-y", ax - aw, ax + aw, -ad, ad, ax + 12.0, 46.0, 196.0, fam, landings=5)

    # -- signage as architecture -------------------------------------------
    kit.blade_sign(s, "-y", -pw, pw, -pd, pd, pw - 10.0, 20.0, 22.0, 2.0, dark)
    kit.blade_sign(s, "-y", ax - aw, ax + aw, -ad, ad, ax - 24.0, 120.0, 34.0, 2.4, fam)
    kit.decal(s, "+x", bx - bw, bx + bw, -bd, bd, 0.0, 96.0, 26.0, 16.0, dark, bars=True)
    # the cool half of the register: magenta rails on the screen frame, so the
    # plaza sees a hot/cold duel and not another amber lamp
    for du in (-12.2, 12.2):
        s.box(kit.face_point("+x", bx - bw, bx + bw, -bd, bd, du, 96.0, 0.5),
              kit.face_size("+x", 0.35, 0.4, 14.0), "RED")
    kit.decal(s, "-y", bx - 25.0, bx + 25.0, -23.0, 23.0, bx, 205.0, 20.0, 12.0,
              fam, bars=True)

    # -- the visor: one asymmetric overhang, braced from below -------------
    # The crown needs a shape the orbit reads at 120 px; a stepped top is not
    # one. A single unbraced slab off the +X flank, with three struts under it
    # and a magenta reveal, breaks the symmetry of the whole tower.
    kit.bevel(s, (bx + 30.0, -2.0, 339.0), (12.0, 30.0, 4.4), chamfer=0.7, top=0.3, mat=fam)
    for sy in (-10.0, 0.0, 10.0):
        s.beam((bx + 22.0, sy, 330.0), (bx + 33.0, sy, 337.0), 0.7, 0.7, dark)
    s.box((bx + 34.5, -2.0, 336.6), (7.0, 27.0, 0.35), "RED")
    s.box((bx + 34.9, -2.0, 341.4), (0.4, 27.0, 0.4), "RED")

    # -- the ring platform: a second, brighter crown line beneath the deck --
    ring_parapet(s, bx + 1.0 - 20.0, bx + 1.0 + 20.0, -19.0, 19.0, 349.0,
                 t=0.9, h=2.4, mat=fam)
    kit.cove_light(s, "-y", bx + 1.0 - 20.0, bx + 1.0 + 20.0, -19.0, 19.0, 349.4,
                   depth=0.9, mat="RED")
    kit.cove_light(s, "+x", bx + 1.0 - 20.0, bx + 1.0 + 20.0, -19.0, 19.0, 349.4,
                   depth=0.9, mat="RED")
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((bx + 1.0 + sx * 18.0, sy * 17.0, 351.2), (1.3, 1.3, 1.8), "LIT")

    # -- crown: deck, dishes, mast, marker ---------------------------------
    kit.bevel(s, (bx + 1.0, 0.0, 358.5), (48.0, 44.0, 5.0), chamfer=1.0, top=0.4, mat=dark)
    kit.cove_light(s, "-y", bx - 23.0, bx + 25.0, -22.0, 22.0, 356.0, depth=1.0)
    kit.dish_cluster(s, bx - 6.0, 4.0, 361.0, dark, 3)
    kit.dish_cluster(s, bx + 10.0, -6.0, 361.0, fam, 2)
    s.box((bx + 1.0, 0, 361.4), (18.0, 16.0, 0.6), dark)
    kit.mast(s, bx + 1.0, 0, 361.0, 378.6, 4.6, fam)
    s.ring(bx + 1.0 - 3.2, bx + 1.0 + 3.2, -3.2, 3.2, 372.0, 0.5, 0.7, "LIT")
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box((bx + 1.0 + sx * 20.0, sy * 19.0, 361.6), (1.4, 1.4, 1.4), "RED")
    s.box((bx + 1.0, 0, 379.2), (1.6, 1.6, 1.6), "RED")

    # -- a last greeble pass on the crown, at the scale the orbit sees ------
    kit.greeble_scatter(s, rng, "-y", bx - 23.0, bx + 25.0, -22.0, 22.0, 336.0, 346.0,
                        int(2 * dens), mat=fam)
    kit.greeble_scatter(s, rng, "+x", bx - 23.0, bx + 25.0, -22.0, 22.0, 280.0, 322.0,
                        int(2 * dens), mat=dark)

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
