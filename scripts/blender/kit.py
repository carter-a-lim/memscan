"""The hero building kit.

Every hero tower is authored as planar geometry in metres, Z up, and exported
as one GLB per archetype. Nothing here is clicked: the archetype scripts in
this folder call these primitives with a parameter set, so a tower can be
regenerated (or another storey count tried) by running the script again.

Register rules the geometry obeys, from CREW.md and the building grammar:

  * faces are planar and edges are hard. No smooting, no bevels, no UVs, no
    baked colour. The site's mass shader reads light/base/shade off the face
    normal, so a soft edge would fight the ramp; a hard edge is the whole job.
  * four material slots, named for the ramp family, never for an object:
    L3 (plum mass), L4 (indigo mass), LIT (the city's own sodium light),
    RED (aviation marker red). Integration maps a slot to a material, then the
    shader draws the window lattice and the floor slabs itself.
  * front is -Y (a face that lands on the shader's "base" band after the GLB's
    Y-up conversion), right is +X. The camera at 380 m sits on +X, so +X and
    -Y are the faces that are looked at; -X is the face the key light rakes.
"""

from __future__ import annotations

import math
import os

import bpy
from mathutils import Matrix, Vector

# Storey and bay, the two numbers the site's shader also lattices on. Kept at
# the shader's own values so a modelled floor and a shader floor cannot drift.
FLOOR = 3.8
BAY = 4.2

# The site's world unit, from ALT_SCALE in manifest.ts: a 70-unit block
# yardstick read at 380 m puts 1 read metre at 0.3132 world units. Every hero
# is authored in metres (a 600 m tower is 600 in the scripts, which is what a
# human can check) and exported at this factor, so a GLB lands in the site at
# the site's own scale and the shader's 4.2 / 3.8 metre lattice lands exactly
# on the modelled bays and floors.
UNIT = (1.7 * 70.0) / 380.0

SLOTS = ("L3", "L4", "LIT", "RED")

# Base colours so the GLB is sane in any viewer. The look in the site comes
# from the shader, not from these.
HEX = {
    "L3": (0.141, 0.090, 0.200, 1.0),
    "L4": (0.102, 0.122, 0.235, 1.0),
    "LIT": (1.000, 0.760, 0.290, 1.0),
    "RED": (1.000, 0.165, 0.353, 1.0),
}

_CORNERS = (
    (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
    (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
)
# Outward counter-clockwise winding, one quad per side, in the corner order
# above: -Z, +Z, -X, +X, -Y, +Y.
_QUADS = (
    (0, 3, 2, 1), (4, 5, 6, 7), (0, 4, 7, 3), (1, 2, 6, 5), (0, 1, 5, 4), (3, 7, 6, 2),
)


class Solid:
    """An accumulator of planar quads, split into the four ramp slots."""

    def __init__(self) -> None:
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, int, int, int]] = []
        self.mats: list[int] = []
        self.boxes = 0

    def box_rot(self, center, size, deg, mat="L3") -> None:
        """One box turned about the vertical axis — a stacked, offset slab."""
        self.box(center, size, mat, Matrix.Rotation(math.radians(deg), 3, "Z"))

    # -- primitives -------------------------------------------------------

    def box(self, center, size, mat="L3", axes: Matrix | None = None) -> None:
        """One box: center and full size in metres, optional 3x3 axis frame."""
        cx, cy, cz = center
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        base = len(self.verts)
        slot = SLOTS.index(mat)
        for c in _CORNERS:
            v = Vector((c[0] * hx, c[1] * hy, c[2] * hz))
            if axes is not None:
                v = axes @ v
            self.verts.append((cx + v.x, cy + v.y, cz + v.z))
        for q in _QUADS:
            self.faces.append((base + q[0], base + q[1], base + q[2], base + q[3]))
            self.mats.append(slot)
        self.boxes += 1

    def beam(self, a, b, w, h, mat="L3") -> None:
        """A straight member from a to b, w wide and h thick across it."""
        va, vb = Vector(a), Vector(b)
        d = vb - va
        length = d.length
        if length < 1e-6:
            return
        x = d / length
        up = Vector((0, 0, 1)) if abs(x.z) < 0.94 else Vector((0, 1, 0))
        y = x.cross(up)
        if y.length < 1e-6:
            y = Vector((0, 1, 0))
        y.normalize()
        z = x.cross(y).normalized()
        axes = Matrix(((x.x, y.x, z.x), (x.y, y.y, z.y), (x.z, y.z, z.z)))
        self.box(((va.x + vb.x) / 2, (va.y + vb.y) / 2, (va.z + vb.z) / 2), (length, w, h), mat, axes)

    def ring(self, x0, x1, y0, y1, z, h, t, mat="L3") -> None:
        """A band wrapping a rectangular volume: an expressed slab or cornice."""
        self.box(((x0 + x1) / 2, y0 - t / 2, z + h / 2), (x1 - x0 + 2 * t, t, h), mat)
        self.box(((x0 + x1) / 2, y1 + t / 2, z + h / 2), (x1 - x0 + 2 * t, t, h), mat)
        self.box((x0 - t / 2, (y0 + y1) / 2, z + h / 2), (t, y1 - y0, h), mat)
        self.box((x1 + t / 2, (y0 + y1) / 2, z + h / 2), (t, y1 - y0, h), mat)

    def band(self, side, x0, x1, y0, y1, z, h, t, mat="L3") -> None:
        """A band on one face only — the cheap half of a ring, for a rhythm."""
        if side == "-y":
            self.box(((x0 + x1) / 2, y0 - t / 2, z + h / 2), (x1 - x0, t, h), mat)
        elif side == "+y":
            self.box(((x0 + x1) / 2, y1 + t / 2, z + h / 2), (x1 - x0, t, h), mat)
        elif side == "-x":
            self.box((x0 - t / 2, (y0 + y1) / 2, z + h / 2), (t, y1 - y0, h), mat)
        else:
            self.box((x1 + t / 2, (y0 + y1) / 2, z + h / 2), (t, y1 - y0, h), mat)

    def piers(self, side, x0, x1, y0, y1, z0, z1, count, w, d, mat="L3") -> None:
        """Vertical ribs proud of a face: piers, mullion columns, a cage."""
        if count <= 0:
            return
        span = (x1 - x0) if side in ("-y", "+y") else (y1 - y0)
        step = span / (count + 1)
        for i in range(count):
            off = step * (i + 1)
            if side == "-y":
                self.box((x0 + off, y0 - d / 2, (z0 + z1) / 2), (w, d, z1 - z0), mat)
            elif side == "+y":
                self.box((x0 + off, y1 + d / 2, (z0 + z1) / 2), (w, d, z1 - z0), mat)
            elif side == "-x":
                self.box((x0 - d / 2, y0 + off, (z0 + z1) / 2), (d, w, z1 - z0), mat)
            else:
                self.box((x1 + d / 2, y0 + off, (z0 + z1) / 2), (d, w, z1 - z0), mat)

    def gantry(self, side, a0, a1, face, z, width=1.6, mat="L3", rail=True) -> None:
        """A maintenance gantry on a face: platform, rail, two brackets.

        `a0`/`a1` run along the face and `face` is the plane it hangs off, so a
        -y gantry takes an x range and a y face, and a +x gantry takes a y range
        and an x face. Service kit that reads as a line at 380 m.
        """
        span = abs(a1 - a0)
        mid = (a0 + a1) / 2
        if side in ("-y", "+y"):
            out = -1.0 if side == "-y" else 1.0
            self.box((mid, face + out * (width / 2), z), (span, width, 0.45), mat)
            if rail:
                self.box((mid, face + out * (width - 0.15), z + 1.2), (span, 0.18, 0.18), mat)
                for k in (0.12, 0.88):
                    self.box((a0 + (a1 - a0) * k, face + out * (width - 0.15), z + 0.6), (0.18, 0.18, 1.2), mat)
        else:
            out = -1.0 if side == "-x" else 1.0
            self.box((face + out * (width / 2), mid, z), (width, span, 0.45), mat)
            if rail:
                self.box((face + out * (width - 0.15), mid, z + 1.2), (0.18, span, 0.18), mat)
                for k in (0.12, 0.88):
                    self.box((face + out * (width - 0.15), a0 + (a1 - a0) * k, z + 0.6), (0.18, 0.18, 1.2), mat)

    # -- output -----------------------------------------------------------

    def counts(self) -> dict:
        return {"boxes": self.boxes, "verts": len(self.verts), "quads": len(self.faces)}


def _material(slot: str):
    name = slot
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    r, g, b, a = HEX[slot]
    bsdf.inputs["Base Color"].default_value = (r, g, b, a)
    bsdf.inputs["Roughness"].default_value = 0.9
    bsdf.inputs["Metallic"].default_value = 0.0
    if slot in ("LIT", "RED"):
        bsdf.inputs["Emission Color"].default_value = (r, g, b, a)
        bsdf.inputs["Emission Strength"].default_value = 4.0
    return m

# -- crowns and service kit -------------------------------------------------
# Each crown is a different silhouette, because a skyline is a set of
# different crowns. These are the grammar's kit, built from boxes only.


def mast(s: Solid, x, y, z0, z1, base, mat="L3", mark=True) -> None:
    """A tapering antenna mast, in steps, with a red marker light on top."""
    steps = 5
    for i in range(steps):
        t0 = z0 + (z1 - z0) * i / steps
        t1 = z0 + (z1 - z0) * (i + 1) / steps
        w0 = base * (1 - 0.72 * i / steps)
        s.box((x, y, (t0 + t1) / 2), (w0, w0, t1 - t0), mat)
    if mark:
        s.box((x, y, z1 + 0.6), (base * 0.9, base * 0.9, 1.2), "RED")


def dish_cluster(s: Solid, x, y, z, mat="L3", count=3) -> None:
    """Radio dishes on a deck: a plate, a stem, a tilted bowl each."""
    s.box((x, y, z + 0.4), (14.0, 10.0, 0.8), mat)
    for i in range(count):
        ox = x + (i - (count - 1) / 2) * 4.4
        s.box((ox, y, z + 2.4), (0.7, 0.7, 4.0), mat)
        axes = Matrix.Rotation(math.radians(28 + i * 6), 3, "X")
        s.box((ox, y - 0.4, z + 5.0), (2.9, 2.9, 0.5), mat, axes)
        s.box((ox, y - 1.1, z + 4.5), (0.3, 1.6, 0.3), "LIT")


def water_tank(s: Solid, x, y, z, w=9.0, mat="L3") -> None:
    """A tank on legs with a ladder: the crown that reads as a silhouette."""
    for dx in (-1, 1):
        for dy in (-1, 1):
            s.box((x + dx * (w / 2 - 0.7), y + dy * (w / 2 - 0.7), z + 2.2), (0.8, 0.8, 4.4), mat)
    s.box((x, y, z + 4.4 + w * 0.3), (w, w * 0.8, w * 0.6), mat)
    s.box((x, y, z + 4.4 + w * 0.6 + 0.2), (w * 0.6, w * 0.5, 0.6), mat)
    s.box((x + w / 2 + 0.3, y, z + 5.6), (0.3, 0.3, 7.0), mat)


def crane(s: Solid, x, y, z, h=44.0, mat="L3") -> None:
    """A tower crane: mast, jib, counter-jib, hook line, warning light."""
    s.box((x, y, z + h / 2), (1.8, 1.8, h), mat)
    s.box((x + 9.5, y, z + h + 0.6), (34.0, 1.5, 1.5), mat)
    s.box((x - 6.0, y, z + h + 0.6), (11.0, 1.7, 1.7), mat)
    s.box((x - 11.0, y, z + h - 1.6), (2.6, 2.6, 3.0), mat)
    s.box((x + 1.2, y, z + h + 3.4), (1.0, 1.0, 3.4), mat)
    s.beam((x, y, z + h + 5.6), (x + 24.0, y, z + h + 1.4), 0.35, 0.35, mat)
    s.box((x + 24.0, y, z + h - 8.0), (0.25, 0.25, 18.0), "RED")
    s.box((x, y, z + h + 5.2), (1.4, 1.4, 1.4), "RED")


def helipad(s: Solid, x, y, z, w=20.0, mat="L3") -> None:
    """A pad on a roof: slab, kerb, four corner lights, a gantry rail."""
    s.box((x, y, z + 0.6), (w, w, 1.2), mat)
    s.box((x, y, z + 1.3), (w * 0.62, w * 0.16, 0.35), "LIT")
    s.box((x, y, z + 1.3), (w * 0.16, w * 0.62, 0.35), "LIT")
    for dx in (-1, 1):
        for dy in (-1, 1):
            s.box((x + dx * (w / 2 - 0.5), y + dy * (w / 2 - 0.5), z + 1.5), (0.7, 0.7, 0.7), "LIT")


def stair(s: Solid, side, x0, x1, y_face, z0, z1, mat="L3") -> None:
    """An external fire stair: one sloped flight per eight metres, landings
    between, so the wall carries a real diagonal instead of a decal."""
    out = -1.0 if side == "-y" else 1.0
    n = max(1, int((z1 - z0) / 8.0))
    dz = (z1 - z0) / n
    s.box(((x0 + x1) / 2, y_face + out * 1.1, (z0 + z1) / 2), (2.2, 2.2, z1 - z0), mat)
    for i in range(n):
        za = z0 + dz * i
        s.beam((x0 - 0.4, y_face + out * 1.2, za), (x1 + 0.4, y_face + out * 1.2, za + dz * 0.86), 0.35, 1.0, mat)
        s.box(((x0 + x1) / 2, y_face + out * 1.3, za + dz), (abs(x1 - x0) + 0.8, 2.4, 0.35), mat)


def exposed_core(s: Solid, x, y, z0, z1, w, d, mat="L3", step=60.0) -> None:
    """The lift core on the outside: a spine with a lit slot per few floors
    and a gantry ring between, so it reads as machinery."""
    s.box((x, y, (z0 + z1) / 2), (w, d, z1 - z0), mat)
    n = max(1, int((z1 - z0) / step))
    for i in range(n):
        z = z0 + (z1 - z0) * (i + 0.5) / n
        s.box((x, y - d / 2 - 0.15, z), (w * 0.52, 0.5, 2.1), "LIT")
        s.box((x, y + d / 2 + 0.15, z), (w * 0.52, 0.5, 2.1), "LIT")
        s.box((x, y, z + 3.4), (w + 1.6, d + 1.6, 0.4), mat)


def service_kit(s: Solid, rng, x0, x1, y0, y1, z0, z1, sides=("-y",), duct=True) -> None:
    """Pipes, ducts and louvres on a fifth of a face — the inhabited scale."""
    for side in sides:
        if side == "-y":
            yf = y0
        elif side == "+y":
            yf = y1
        elif side == "-x":
            yf = x0
        else:
            yf = x1
        out = -1.0 if side in ("-y", "-x") else 1.0
        n = max(2, int((z1 - z0) / 20.0))
        for i in range(n):
            z = z0 + (z1 - z0) * (i + 0.5) / n
            if rng.random() < 0.5:
                s.box(((x0 + x1) / 2, yf + out * 0.35, z), (0.5, 0.7, 2.4), "L3")
        if duct and (x1 - x0) > 12.0:
            dx = x0 + (x1 - x0) * (0.24 + 0.2 * rng.random())
            s.box((dx, yf + out * 0.75, (z0 + z1) / 2), (2.2, 1.5, z1 - z0), "L3")
            s.box((dx, yf + out * 0.75, z1 - 3.0), (3.0, 2.1, 1.2), "L3")


def cladding(s: Solid, x0, x1, y0, y1, z0, z1, mat="L3", floors=2, lit_every=4, faces=("-y", "+x")) -> None:
    """The curtain wall, in geometry: a floor band every `floors` storeys on the
    faces the camera sees, with a lit sign band every `lit_every` of them.

    This is the model's own read. The site's procedural lattice is off on hero
    slots (integration contract: facade: false), so a hero has to carry its own
    wall: a band every two storeys is 7.6 m, which is 8-16 px at the distances
    the descent actually sees a hero from, and 60 px where the street station
    stands next to one.
    """
    every = max(FLOOR * floors, 6.0)
    n = max(1, int(round((z1 - z0) / every)))
    for i in range(n):
        z = z0 + (z1 - z0) * (i + 0.5) / n
        if "-y" in faces:
            s.band("-y", x0 + 0.3, x1 - 0.3, y0, y1, z - 0.55, 1.1, 0.7, mat)
        if "+x" in faces:
            s.band("+x", x0, x1, y0 + 0.3, y1 - 0.3, z - 0.55, 1.1, 0.7, mat)
        if "-x" in faces:
            s.band("-x", x0, x1, y0 + 0.3, y1 - 0.3, z - 0.55, 1.1, 0.7, mat)
        if i % lit_every == 0:
            s.box(((x0 + x1) / 2, y0 - 0.9, z), ((x1 - x0) * 0.62, 0.45, 0.85), "LIT")


def sign_frame(s: Solid, side, x, y, w, h, z=0.0, mat="L3", light=False) -> None:
    """A sign blade or board: the bracket and the frame. The copy itself is
    HTML in the site, so the model carries the structure, never lettering."""
    out = -1.0 if side in ("-y", "-x") else 1.0
    s.box((x, y + out * 0.5, z), (0.5, 1.0, 0.5), mat)
    s.box((x, y + out * 1.0, z), (w, 0.35, 0.5), mat)
    s.ring(x - w / 2, x + w / 2, y + out * 1.05, y + out * 1.35, z - h / 2, h, 0.25, mat)
    if light:
        s.box((x, y + out * 1.32, z), (w * 0.8, 0.14, h * 0.08), "LIT")


def finish(s: Solid, path: str, name: str) -> dict:
    """Turn the accumulator into one mesh, four slots, one GLB."""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)

    mesh = bpy.data.meshes.new(name)
    verts = [(x * UNIT, y * UNIT, z * UNIT) for (x, y, z) in s.verts]
    mesh.from_pydata(verts, [], s.faces)
    for slot in SLOTS:
        mesh.materials.append(_material(slot))
    mesh.polygons.foreach_set("material_index", s.mats)
    for poly in mesh.polygons:
        poly.use_smooth = False
    mesh.update()
    mesh.validate()

    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)

    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_normals=True,
        export_tangents=False,
        export_texcoords=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_yup=True,
    )
    out = s.counts()
    out["bytes"] = os.path.getsize(path)
    out["path"] = path
    return out


# -- parameters -------------------------------------------------------------


def options(argv=None) -> dict:
    """`-- key value` pairs after the script path, as strings, with the value
    parsed by the archetype. Runs headless: blender -b --python hero_x.py -- --height 420"""
    import sys

    argv = list(sys.argv if argv is None else argv)
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    out = {}
    i = 0
    while i < len(args):
        key = args[i].lstrip("-").replace("-", "_")
        val = args[i + 1] if i + 1 < len(args) else "1"
        out[key] = val
        i += 2
    return out


def resolve(spec: dict, overrides: dict) -> dict:
    """Apply CLI overrides onto an archetype's parameter dict, coerced to the
    type the spec already holds so `--height 520` stays a number."""
    out = dict(spec)
    for key, raw in overrides.items():
        if key not in out:
            continue
        ref = out[key]
        if isinstance(ref, bool):
            out[key] = raw not in ("0", "false", "False", "no")
        elif isinstance(ref, int):
            out[key] = int(float(raw))
        elif isinstance(ref, float):
            out[key] = float(raw)
        else:
            out[key] = raw
    return out

