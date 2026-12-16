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

  * v2 adds the four levers that close the gap to the game's polish: every mass
    is `bevel()`ed so no silhouette is a razor line; `panel_lines()` cuts a
    rhythm into every large face; `greeble_scatter()`, `cables()`, `truss()`,
    `catwalk()`, `cove_light()`, `lift()`, `decal()` and `blade_sign()` build
    the service kit; and the archetypes nest five to seven masses with
    overhangs, reveals and cantilevers instead of stacking two to four boxes.
    Everything is planar, seeded, and re-runnable to the triangle.
"""

from __future__ import annotations

import math
import os
import shutil
import subprocess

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

    def poly(self, points, mat="L3") -> None:
        """One planar face from a list of points, wound so its normal points out."""
        base = len(self.verts)
        self.verts.extend(tuple(p) for p in points)
        self.faces.append(tuple(range(base, base + len(points))))
        self.mats.append(SLOTS.index(mat))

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
    compress(path)
    out["compressed_bytes"] = os.path.getsize(path)
    return out


def compress(path: str) -> None:
    """Compress the GLB this build just wrote, inside the build path.

    A plain export is ~54 bytes per triangle and a Meshopt one is ~9, so an
    uncompressed GLB is six times the first load for the same geometry. The
    compression lived only in a hand-run step, which is how four plain heroes
    reached the branch. Running it here means a hero cannot leave Blender
    uncompressed, and a failure stops the build instead of shipping the big file.
    """
    slug = os.path.splitext(os.path.basename(path))[0]
    root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(path)), "..", ".."))
    node = shutil.which("node")
    if node is None:
        raise RuntimeError(
            "node is not on PATH — the hero build must compress its GLB "
            "(scripts/blender/compress-heroes.mjs); a plain export is 6x the bytes"
        )
    args = [node, os.path.join("scripts", "blender", "compress-heroes.mjs"), "--", "--only", slug]
    res = subprocess.run(args, cwd=root, capture_output=True, text=True)
    if res.returncode != 0:
        detail = " | ".join(line for line in (res.stdout + res.stderr).splitlines() if line.strip())
        raise RuntimeError(f"compress-heroes failed for {slug} (exit {res.returncode}): {detail}")
    for line in res.stdout.splitlines():
        if "meshopt" in line or "already" in line or "hero" in line.lower():
            print("  compress:", line.strip())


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

# -- v2: edge catching, panel rhythm, the service kit ------------------------
# v1 built clean boxes, and Carter's verdict on the first five heroes was that
# they were "nowhere close to the polish of cyberpunk 2077": two to four masses
# each, one flat ramp colour per large face, razor edges, no small detail. v2
# closes that gap with geometry, because the site's mass shader has no textures
# to hide behind. Four levers, in the order they pay:
#
#   1. `bevel()`  — every mass gets a chamfered plan and beveled top and base, so
#      no silhouette is a razor line and the normal bands catch each facet.
#   2. `panel_lines()` — a panel rhythm cut into every large face: vertical
#      joints at bay pitch, horizontals at floor pitch, both proud enough to
#      cast a shade band rather than a hairline.
#   3. The service kit — `greeble_scatter()` (AC banks, louvres, trays, pods,
#      dishes, antennas, ducts, plates), `cables()`, `truss()`, `catwalk()`,
#      `cove_light()`, `lift()`, `decal()` and `blade_sign()`.
#   4. Massing, in the archetype: five to seven nested masses with overhangs,
#      reveals and cantilevers, never two to four stacked boxes.
#
# Everything below emits planar faces and takes a `random.Random` seeded by the
# archetype, so a tower is re-runnable to the triangle.
#
# The v1 helpers above are untouched: other hero scripts import this module and
# CI runs them, so `box`, `beam`, `ring`, `band`, `piers`, `gantry`, `mast`,
# `dish_cluster`, `water_tank`, `crane`, `helipad`, `stair`, `exposed_core`,
# `service_kit`, `cladding`, `sign_frame`, `finish`, `options` and `resolve` keep
# their signatures and their output.


def _chamfer_plan(hx, hy, c):
    """The eight-point plan of a chamfered rectangle, counter-clockwise."""
    c = max(0.02, min(c, hx * 0.85, hy * 0.85))
    return [
        (hx - c, -hy), (hx, -hy + c), (hx, hy - c), (hx - c, hy),
        (-hx + c, hy), (-hx, hy - c), (-hx, -hy + c), (-hx + c, -hy),
    ]


def bevel(s, center, size, chamfer=0.9, top=0.55, bottom=0.55, mat="L3", deg=0.0):
    """A mass, not a box: chamfered vertical corners, beveled roof and base.

    `center`/`size` describe the box it replaces, `chamfer` cuts each vertical
    corner, `top` and `bottom` bevel the roof and the ground edge, and `deg`
    turns the plan. Four rings and 60 triangles, and every facet is planar, so
    the shader's normal bands still split light from shade at the edge — that
    split on every edge is the bevel's whole job.
    """
    cx, cy, cz = center
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    if hx <= 0.05 or hy <= 0.05 or hz <= 0.05:
        return
    z0, z1 = cz - hz, cz + hz
    bt = min(max(top, 0.0), hz * 0.45, min(hx, hy) * 0.4)
    bb = min(max(bottom, 0.0), hz * 0.45, min(hx, hy) * 0.4)
    rings = []
    if bb > 0.03:
        rings.append((z0, _chamfer_plan(hx - bb, hy - bb, chamfer - bb * 0.4)))
        rings.append((z0 + bb, _chamfer_plan(hx, hy, chamfer)))
    else:
        rings.append((z0, _chamfer_plan(hx, hy, chamfer)))
    if bt > 0.03:
        rings.append((z1 - bt, _chamfer_plan(hx, hy, chamfer)))
        rings.append((z1, _chamfer_plan(hx - bt, hy - bt, chamfer - bt * 0.4)))
    else:
        rings.append((z1, _chamfer_plan(hx, hy, chamfer)))

    r = math.radians(deg)
    co, si = math.cos(r), math.sin(r)
    n = 8
    base = len(s.verts)
    for z, plan in rings:
        for px, py in plan:
            s.verts.append((cx + px * co - py * si, cy + px * si + py * co, z))
    slot = SLOTS.index(mat)
    s.faces.append(tuple(range(base + n - 1, base - 1, -1)))
    s.mats.append(slot)
    for band in range(len(rings) - 1):
        a = base + band * n
        b = base + (band + 1) * n
        for i in range(n):
            j = (i + 1) % n
            s.faces.append((a + i, a + j, b + j, b + i))
            s.mats.append(slot)
    last = base + (len(rings) - 1) * n
    s.faces.append(tuple(last + i for i in range(n)))
    s.mats.append(slot)
    s.boxes += 1


def face_point(side, x0, x1, y0, y1, u, z, out):
    """A point on a named face: `u` along the face, `out` metres proud of it.

    `side` is one of "-y", "+y", "-x", "+x" and `u` runs in x for the y faces,
    in y for the x faces, so a caller can stay in one coordinate for a whole
    face instead of branching on every box.
    """
    if side == "-y":
        return (u, y0 - out, z)
    if side == "+y":
        return (u, y1 + out, z)
    if side == "-x":
        return (x0 - out, u, z)
    return (x1 + out, u, z)


def face_size(side, along, across, height):
    """A box size on a named face: along the face, across it, up in z."""
    return (along, across, height) if side in ("-y", "+y") else (across, along, height)


def face_span(side, x0, x1, y0, y1):
    """The along-face extent of a face, as (u0, u1)."""
    return (x0, x1) if side in ("-y", "+y") else (y0, y1)


def panel_lines(s, side, x0, x1, y0, y1, z0, z1, mat="L3",
                pitch_u=4.2, pitch_z=7.6, w=0.34, d=0.17, skip_u=(), skip_z=(),
                plate=False):
    """A panel rhythm cut into one large face: vertical joints at bay pitch,
    horizontal joints at floor pitch, each a shallow proud strip.

    A strip is a box, not a plate, on purpose: its top face lands on the
    shader's shade step, so the joint draws a dark line *above* it in geometry
    instead of relying on the ink pass to find a 0.1 m ledge.
    """
    u0, u1 = face_span(side, x0, x1, y0, y1)
    if u1 - u0 < pitch_u or z1 - z0 < pitch_z:
        return
    mid_u = (u0 + u1) / 2
    mid_z = (z0 + z1) / 2
    n = int((u1 - u0) // pitch_u)
    for i in range(1, n + 1):
        u = u0 + i * pitch_u
        if any(a <= u <= b for a, b in skip_u):
            continue
        if plate:
            face_quad(s, side, x0, x1, y0, y1, u - w / 2, u + w / 2, z0, z1, d, mat)
        else:
            s.box(face_point(side, x0, x1, y0, y1, u, mid_z, d / 2),
                  face_size(side, w, d, z1 - z0), mat)
    n = int((z1 - z0) // pitch_z)
    for i in range(1, n + 1):
        z = z0 + i * pitch_z
        if any(a <= z <= b for a, b in skip_z):
            continue
        if plate:
            face_quad(s, side, x0, x1, y0, y1, u0, u1, z - w / 2, z + w / 2, d, mat)
        else:
            s.box(face_point(side, x0, x1, y0, y1, mid_u, z, d / 2),
                  face_size(side, u1 - u0, d, w), mat)


GREEBLES = ("ac", "vent", "tray", "pod", "dish", "antenna", "duct", "panel")


def _place_greeble(s, rng, kind, side, x0, x1, y0, y1, u, z, mat, lit):
    put = lambda du, dz, along, across, height, out, m: s.box(
        face_point(side, x0, x1, y0, y1, u + du, z + dz, out),
        face_size(side, along, across, height), m)
    if kind == "ac":
        w = 2.2 + rng.random() * 1.4
        h = 1.6 + rng.random() * 1.0
        put(0, 0, w, 0.9, h, 0.46, mat)
        for k in range(4):
            put(0, -h / 2 + h * (k + 0.55) / 4, w * 0.84, 0.2, 0.16, 0.95,
                lit if k == 1 else mat)
        put(w * 0.42, -h / 2 - 0.6, 0.3, 0.3, h + 1.2, 0.55, mat)
    elif kind == "vent":
        w = 1.8 + rng.random() * 1.2
        h = 2.4 + rng.random() * 1.2
        put(0, 0, w, 0.5, h, 0.26, mat)
        for k in range(5):
            put(0, -h / 2 + h * (k + 0.5) / 5, w * 0.9, 0.22, 0.14, 0.56, mat)
    elif kind == "tray":
        w = 2.6 + rng.random() * 1.6
        put(0, 0, w, 0.46, 0.16, 0.34, mat)
        for k in (-1, 0, 1):
            put(0, 0.2, w * 0.94, 0.14, 0.14, 0.52 + k * 0.1, mat)
        for du in (-w * 0.32, w * 0.32):
            put(du, -0.7, 0.16, 0.3, 1.3, 0.24, mat)
    elif kind == "pod":
        w = 2.8 + rng.random() * 1.6
        h = 2.2 + rng.random() * 1.0
        put(0, 0, w, 1.3, h, 0.68, mat)
        put(-w * 0.18, -0.2, w * 0.34, 0.14, h * 0.62, 1.36, lit)
        put(w * 0.36, h * 0.4, 0.36, 0.36, h + 1.6, 0.5, mat)
        put(0, -h * 0.5 - 0.35, w * 0.9, 0.5, 0.3, 0.72, mat)
    elif kind == "dish":
        put(0, 0, 0.34, 0.34, 3.0, 0.4, mat)
        axes = Matrix.Rotation(math.radians(24 + rng.random() * 18), 3, "X")
        s.box(face_point(side, x0, x1, y0, y1, u, z + 1.7, 0.8),
              (0.3, 2.2, 2.2) if side in ("-y", "+y") else (2.2, 0.3, 2.2), mat, axes)
        put(0, 1.7, 0.16, 0.16, 1.4, 1.05, lit)
    elif kind == "antenna":
        put(-0.6, 0, 0.16, 0.16, 4.6, 0.3, mat)
        put(0.6, 0, 0.16, 0.16, 3.4, 0.3, mat)
        put(0, 0.6, 2.2, 0.14, 0.14, 0.34, mat)
        put(-0.6, 2.4, 0.34, 0.34, 0.34, 0.3, "RED")
    elif kind == "duct":
        h = 4.4 + rng.random() * 2.4
        put(0, 0, 1.5, 1.0, h, 0.55, mat)
        put(0, h * 0.5 - 0.3, 1.9, 1.3, 0.35, 0.62, mat)
        put(0.9, -0.2, 0.3, 0.3, h * 0.8, 0.3, mat)
    else:
        w = 3.2 + rng.random() * 2.0
        h = 1.8 + rng.random() * 1.4
        put(0, 0, w, 0.22, h, 0.14, mat)
        put(-w * 0.5 + 0.2, 0, 0.18, 0.3, h + 0.2, 0.2, lit)


def greeble_scatter(s, rng, side, x0, x1, y0, y1, z0, z1, count,
                    mat="L3", lit="LIT", kinds=None, min_gap=2.8):
    """Scatter service kit on one face of a mass, deterministically.

    Kinds are AC banks, louvred vents, cable trays, service pods, dishes,
    antenna clusters, duct runs and offset plates. Sizes sit between 1.4 m and
    4 m: that is what a 2 m eye resolves, and it is coarse enough that the site's
    ink pass reads the shadows as structure instead of sandpaper.
    """
    if count <= 0:
        return
    kinds = kinds or GREEBLES
    u0, u1 = face_span(side, x0, x1, y0, y1)
    if u1 - u0 < 3.4 or z1 - z0 < 3.4:
        return
    used = []
    for _ in range(count):
        u = z = 0.0
        for _try in range(7):
            u = u0 + 1.7 + rng.random() * max(0.1, u1 - u0 - 3.4)
            z = z0 + 1.5 + rng.random() * max(0.1, z1 - z0 - 3.0)
            if all(abs(u - a) > min_gap or abs(z - b) > min_gap for a, b in used):
                break
        used.append((u, z))
        _place_greeble(s, rng, kinds[rng.randrange(len(kinds))],
                       side, x0, x1, y0, y1, u, z, mat, lit)


def cables(s, a, b, sag=0.6, segments=6, w=0.16, mat="L3", count=3, spread=0.24):
    """A cable bundle from a to b with real sag, as a chain of beams."""
    if segments < 1:
        return
    for k in range(count):
        off = (k - (count - 1) / 2) * spread
        prev = None
        for i in range(segments + 1):
            t = i / segments
            p = (a[0] + (b[0] - a[0]) * t + off,
                 a[1] + (b[1] - a[1]) * t + off,
                 a[2] + (b[2] - a[2]) * t - sag * 4 * t * (1 - t))
            if prev is not None:
                s.beam(prev, p, w, w, mat)
            prev = p


def truss(s, side, x0, x1, y0, y1, z0, z1, bays=4, depth=1.5, chord=0.7,
          mat="L3"):
    """An exposed braced frame standing `depth` proud of a face: two chords,
    verticals at every bay line, alternating diagonals. The grammar's truss
    tower, and the one thing that gives a tall wall a drawn structure."""
    u0, u1 = face_span(side, x0, x1, y0, y1)
    if bays < 1 or u1 - u0 < 3:
        return
    p = lambda u, z: face_point(side, x0, x1, y0, y1, u, z, depth)
    s.beam(p(u0, z0), p(u1, z0), chord, chord, mat)
    s.beam(p(u0, z1), p(u1, z1), chord, chord, mat)
    step = (u1 - u0) / bays
    for i in range(bays + 1):
        u = u0 + i * step
        s.beam(p(u, z0), p(u, z1), chord * 0.8, chord * 0.8, mat)
    for i in range(bays):
        ua, ub = u0 + i * step, u0 + (i + 1) * step
        if i % 2 == 0:
            s.beam(p(ua, z0), p(ub, z1), chord * 0.62, chord * 0.62, mat)
        else:
            s.beam(p(ua, z1), p(ub, z0), chord * 0.62, chord * 0.62, mat)


def catwalk(s, side, x0, x1, y0, y1, z, a0=None, a1=None, width=2.4,
            mat="L3", lit="LIT", brackets=True):
    """A maintenance catwalk: deck, toe board, posts, two rails and knee
    brackets. At 380 m it is one drawn line on the wall; at 2 m it is a place a
    person could stand."""
    u0, u1 = face_span(side, x0, x1, y0, y1)
    a0 = u0 + 1.2 if a0 is None else a0
    a1 = u1 - 1.2 if a1 is None else a1
    if a1 - a0 < 3.0:
        return
    mid = (a0 + a1) / 2
    s.box(face_point(side, x0, x1, y0, y1, mid, z, width * 0.5),
          face_size(side, a1 - a0, width, 0.24), mat)
    s.box(face_point(side, x0, x1, y0, y1, mid, z + 0.16, width - 0.12),
          face_size(side, a1 - a0, 0.12, 0.3), mat)
    s.box(face_point(side, x0, x1, y0, y1, mid, z + 1.28, width - 0.16),
          face_size(side, a1 - a0, 0.14, 0.14), mat)
    s.box(face_point(side, x0, x1, y0, y1, mid, z + 0.66, width - 0.16),
          face_size(side, a1 - a0, 0.11, 0.11), mat)
    n = max(2, int((a1 - a0) / 5.5))
    for i in range(n + 1):
        u = a0 + (a1 - a0) * i / n
        s.box(face_point(side, x0, x1, y0, y1, u, z + 0.7, width - 0.16),
              face_size(side, 0.15, 0.15, 1.32), mat)
        if brackets and i % 2 == 0:
            s.beam(face_point(side, x0, x1, y0, y1, u, z - 1.6, 0.1),
                   face_point(side, x0, x1, y0, y1, u, z - 0.12, width - 0.35),
                   0.16, 0.16, mat)
    s.box(face_point(side, x0, x1, y0, y1, mid, z - 0.3, width - 0.3),
          face_size(side, (a1 - a0) * 0.92, 0.2, 0.16), lit)


def cove_light(s, side, x0, x1, y0, y1, z, a0=None, a1=None, depth=0.8,
               h=0.26, mat="LIT"):
    """A lit strip in the reveal under an overhang, set `depth` inboard of the
    overhanging plane: the light is a line on the soffit, never a panel pasted
    on the facade."""
    u0, u1 = face_span(side, x0, x1, y0, y1)
    a0 = u0 + depth if a0 is None else a0
    a1 = u1 - depth if a1 is None else a1
    if a1 - a0 < 2.0:
        return
    s.box(face_point(side, x0, x1, y0, y1, (a0 + a1) / 2, z - h * 0.5, -depth),
          face_size(side, a1 - a0, 0.34, h), mat)


def decal(s, side, x0, x1, y0, y1, u, z, w, h, mat="L3", lit="LIT",
          face_out=0.0, frame=0.45, mullions=3, bars=True):
    """A screen or a board as structure: a dark panel proud of the wall, a frame
    round it, mullions across it and two lit bars. No lettering: the copy is
    HTML in the site, and a glyph baked into a GLB is a glyph nobody can edit."""
    o = face_out
    s.box(face_point(side, x0, x1, y0, y1, u, z, o + 0.14),
          face_size(side, w, 0.28, h), mat)
    s.box(face_point(side, x0, x1, y0, y1, u, z + h / 2 - frame / 2, o + 0.3),
          face_size(side, w, 0.4, frame), mat)
    s.box(face_point(side, x0, x1, y0, y1, u, z - h / 2 + frame / 2, o + 0.3),
          face_size(side, w, 0.4, frame), mat)
    for du in (-w / 2 + frame / 2, w / 2 - frame / 2):
        s.box(face_point(side, x0, x1, y0, y1, u + du, z, o + 0.3),
              face_size(side, frame, 0.4, h - 2 * frame), mat)
    for i in range(1, mullions + 1):
        s.box(face_point(side, x0, x1, y0, y1, u - w / 2 + w * i / (mullions + 1),
                         z, o + 0.3),
              face_size(side, 0.14, 0.36, h - 2 * frame), mat)
    if bars:
        s.box(face_point(side, x0, x1, y0, y1, u, z + h / 2 - frame - 0.34, o + 0.4),
              face_size(side, w - 1.4, 0.2, 0.17), lit)
        s.box(face_point(side, x0, x1, y0, y1, u, z - h / 2 + frame + 0.34, o + 0.4),
              face_size(side, w - 1.4, 0.2, 0.17), lit)


def blade_sign(s, side, x0, x1, y0, y1, u, z, h, w=1.4, mat="L3", lit="LIT"):
    """A vertical blade sign off a corner: two mounting arms, the blade box and
    an emissive leading edge. The box carries the structure; the copy is HTML."""
    mid = z
    for dz in (-h * 0.34, h * 0.34):
        s.box(face_point(side, x0, x1, y0, y1, u, mid + dz, 0.6),
              face_size(side, 0.28, 1.3, 0.28), mat)
    s.box(face_point(side, x0, x1, y0, y1, u, mid, 0.85 + w * 0.5),
          face_size(side, 0.5, w, h), mat)
    s.box(face_point(side, x0, x1, y0, y1, u, mid, 0.85 + w + 0.12),
          face_size(side, 0.72, 0.26, h * 0.9), lit)


def lift(s, side, x0, x1, y0, y1, a, z0, z1, mat="L3", lit="LIT", landings=4):
    """An exterior lift: two guide rails, landing frames up the run, a car with
    a lit glass face and a hoist cable. Reads as machinery from the street and as
    two vertical lines at distance."""
    s.box(face_point(side, x0, x1, y0, y1, a - 1.4, (z0 + z1) / 2, 0.3),
          face_size(side, 0.22, 0.5, z1 - z0), mat)
    s.box(face_point(side, x0, x1, y0, y1, a + 1.4, (z0 + z1) / 2, 0.3),
          face_size(side, 0.22, 0.5, z1 - z0), mat)
    for i in range(landings + 1):
        z = z0 + (z1 - z0) * i / landings
        s.box(face_point(side, x0, x1, y0, y1, a, z, 0.95),
              face_size(side, 3.6, 1.5, 0.26), mat)
    car_z = z0 + (z1 - z0) * 0.62
    s.box(face_point(side, x0, x1, y0, y1, a, car_z, 0.9),
          face_size(side, 2.6, 1.3, 3.4), mat)
    s.box(face_point(side, x0, x1, y0, y1, a, car_z, 1.6),
          face_size(side, 2.2, 0.12, 2.6), lit)
    s.box(face_point(side, x0, x1, y0, y1, a, (car_z + 1.7 + z1) / 2, 0.42),
          face_size(side, 0.12, 0.12, max(1.0, z1 - car_z - 1.7)), "L3")




def face_quad(s, side, x0, x1, y0, y1, ua, ub, za, zb, out, mat="L3"):
    """One flat plate on a face, wound outward. Two triangles where a box would
    be twelve: the detail that only has to draw a line is a plate."""
    pts = [
        face_point(side, x0, x1, y0, y1, ua, za, out),
        face_point(side, x0, x1, y0, y1, ub, za, out),
        face_point(side, x0, x1, y0, y1, ub, zb, out),
        face_point(side, x0, x1, y0, y1, ua, zb, out),
    ]
    if side in ("+y", "-x"):
        pts.reverse()
    s.poly(pts, mat)


def antenna_cluster(s, x, y, z, mat="L3", count=3, spread=2.6, height=9.0):
    """A roof cluster of masts of unequal height, with crossarms and red tips.

    Three masts of three heights read as one cluster at 380 m and as separate
    objects at 2 m; equal masts read as a fence.
    """
    for i in range(count):
        ox = (i - (count - 1) / 2) * spread
        hh = height * (0.62 + 0.19 * ((i * 7) % 3))
        s.box((x + ox, y, z + hh / 2), (0.34, 0.34, hh), mat)
        s.box((x + ox, y, z + hh * 0.72), (1.8, 0.18, 0.18), mat)
        s.box((x + ox, y, z + hh * 0.55), (1.2, 0.18, 0.18), mat)
        s.box((x + ox, y, z + hh + 0.2), (0.34, 0.34, 0.4), "RED")
