"""Build the CARTER LIM roof sign: extruded lettering plus an empty subtitle holder.

  blender.exe -b --factory-startup --python scripts/blender/build_sign.py

The name on the tower is geometry, not text in a texture. Two reasons, and the
second is the one that decides it: a bitmap painted inside the worker renderer
would resolve to the *fallback* face, so the one asset that carries his name
would be the one asset not in our alphabet; and a texture is the only thing in
the frame that cannot survive the ink pass, which carves from geometry.

Size. fov is 50 vertical at 1440x900, so the frame is 0.9326*d tall and
px/m = 900 / (0.9326 * d):

    400 m   2.41 px/m   6 m caps = 14.5 px   block 104 px of 1440
    149 m   6.48 px/m   6 m caps = 38.9 px   block 279 px of 1440

149 m is the roof settle reading: the greybox camera parks at z 114.5 on a board
at z -34.4, which is the shot the sign has to fill. At that distance 6 m caps
give a 39 px name — readable as a name, and the block holds a fifth of the frame.
8 m caps would give 52 px and cost a third more stroke; not worth it when the
block is already 279 px wide. At 400 m the same sign is 14.5 px, which is how a
tower sign reads from altitude, and both were rendered before this was called
done: renders/MEMS-19/sign-roof.png and sign-altitude.png.

Not a font. The alphabet is `sign/glyphs.py`, our own strokes on a unit grid;
nothing here is a typeface anyone owns.

Delivered: 552 triangles, 8.7 KiB after the meshopt pass, two slots (LIT for the
name, L3 for the empty holder), no texture and no blend — a sign that emits on
its own geometry and takes the ink pass like every other solid in the frame.

Scale is 1 unit = 1 metre, like the figure and unlike a hero: this is a cutscene
prop and the camera it has to survive is measured in metres. It does not go
through `kit.finish`, which multiplies by the site UNIT and would shrink a 43 m
board to 13.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "sign"))

import bpy  # noqa: E402
import glyphs  # noqa: E402
import kit  # noqa: E402

OUT = os.path.join(ROOT, "public", "models", "sign-carter-lim.glb")
# The manifest the check reads: what this set can set, per character. Written
# every build so it cannot describe an alphabet this file no longer carries.
MANIFEST = os.path.join(HERE, "sign", "alphabet.json")

CAP = glyphs.CAP            # 6.0 m cap height
STROKE = glyphs.STROKE      # 0.16 of cap; the delivered bar is 0.83 m
DEPTH = glyphs.DEPTH        # 0.72 m extrusion
# The subtitle holder: an empty frame under the name, sized for a line of
# subtitle at 0.62 of the name's width. It carries no copy — Carter writes it.
SUB_W = 0.62
SUB_H = 4.0
SUB_GAP = 1.6
SUB_BAR = 0.40
SUB_SET = 0.10              # the holder is recessed behind the letter faces

BUDGET_TRIS = 1400
BUDGET_BYTES = 32 * 1024


def reset() -> None:
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.materials):
        for item in list(block):
            block.remove(item)


def prism(s: kit.Solid, corners, front: float, back: float, mat="LIT") -> None:
    """One extruded quad: four corners in the XZ plane, swept from `front` to
    `back`. A segment of a stroke is a prism, not a box, because a box at a
    corner is right only where the joint is a right angle.

    Winding is derived, not guessed, because a wrong one does not error: it draws
    a twisted quad that sweeps through the letter's own front plane. Write the
    back cap as sl,sr,el,er instead of el,er,sr,sl and the whole alphabet comes
    out as broken ribbons — which is exactly what the first mitred build did.
    """
    sl, sr, er, el = corners
    base = len(s.verts)
    s.verts.extend(
        [
            (sl[0], front, sl[1]), (sr[0], front, sr[1]), (er[0], front, er[1]), (el[0], front, el[1]),
            (sl[0], back, sl[1]), (sr[0], back, sr[1]), (er[0], back, er[1]), (el[0], back, el[1]),
        ]
    )
    slot = kit.SLOTS.index(mat)
    for face in (
        (0, 1, 2, 3), (7, 6, 5, 4),        # front -Y, back +Y
        (0, 4, 5, 1), (3, 2, 6, 7),        # start cap, end cap
        (1, 5, 6, 2), (0, 3, 7, 4),        # right wall, left wall
    ):
        s.faces.append(tuple(base + i for i in face))
        s.mats.append(slot)
    s.boxes += 1


def _unit(a, b) -> tuple[float, float]:
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dz)
    return (dx / length, dz / length) if length > 1e-9 else (0.0, 0.0)


def _mitres(points, half: float, closed: bool):
    """Where the two sides of a stroke run at each vertex.

    The two offset lines around a vertex meet at one point per side, and taking
    that intersection is the difference between a letter and a pipe weld: project
    each segment out along its own direction instead and every corner of an arc
    pokes a spike out of the stroke, which is exactly what the first render of
    this alphabet showed on the C and the R bowl.
    """
    n = len(points)
    out = []
    for i in range(n):
        prev_i = (i - 1) % n if (closed or i > 0) else None
        next_i = (i + 1) % n if (closed or i < n - 1) else None
        v = points[i]
        if prev_i is None:
            d = _unit(v, points[next_i])
            out.append((v[0] - d[1] * half, v[1] + d[0] * half, v[0] + d[1] * half, v[1] - d[0] * half))
            continue
        if next_i is None:
            d = _unit(points[prev_i], v)
            out.append((v[0] - d[1] * half, v[1] + d[0] * half, v[0] + d[1] * half, v[1] - d[0] * half))
            continue
        d0 = _unit(points[prev_i], v)
        d1 = _unit(v, points[next_i])
        # perp of a direction (dx, dz) turned the same way for both segments
        p0, p1 = (-d0[1], d0[0]), (-d1[1], d1[0])
        bx, bz = p0[0] + p1[0], p0[1] + p1[1]
        blen = math.hypot(bx, bz)
        sides = []
        for sign in (1.0, -1.0):
            if blen < 1e-9:
                sides.append((v[0] + sign * p0[0] * half, v[1] + sign * p0[1] * half))
                continue
            mx, mz = sign * bx / blen, sign * bz / blen
            cos = mx * p0[0] + mz * p0[1]
            reach = half / cos if abs(cos) > 1e-3 else half * 3.0
            reach = min(max(reach, half), half * 3.0)
            sides.append((v[0] + mx * reach, v[1] + mz * reach))
        out.append((sides[0][0], sides[0][1], sides[1][0], sides[1][1]))
    return out


def polyline(s: kit.Solid, points, width, front, back, closed=False, mat="LIT") -> None:
    """A run of bars through `points`, mitred at every joint."""
    if len(points) < 2:
        return
    m = _mitres(points, width / 2, closed)
    n = len(points)
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        a, b = m[i], m[j]
        prism(s, ((a[0], a[1]), (a[2], a[3]), (b[2], b[3]), (b[0], b[1])), front, back, mat)


def emit_glyph(s: kit.Solid, char, at_x, at_z, scale, bar, front, back, mat="LIT") -> None:
    """One character at a place, for the alphabet sheet. Same polyline rules as
    the name, so the sheet is a picture of what a subtitle would actually be."""
    for path in glyphs.GLYPHS[char]:
        pts = [(at_x + x * scale, at_z + z * scale) for x, z in path]
        if len(pts) < 2:
            continue
        closed = len(pts) > 3 and math.dist(pts[0], pts[-1]) < 1e-6
        if closed:
            pts = pts[:-1]
        polyline(s, pts, bar, front, back, closed, mat)


def emit_alphabet(s: kit.Solid, columns: int = 8, pitch=(1.15, 1.55)) -> tuple[float, float]:
    """The whole set on a grid, centred on x 0, for the proof sheet."""
    text = glyphs.REQUIRED
    rows = [text[i:i + columns] for i in range(0, len(text), columns)]
    width = columns * pitch[0] * CAP
    height = len(rows) * pitch[1] * CAP
    bar = STROKE * CAP
    for r, row in enumerate(rows):
        for c, char in enumerate(row):
            if char == " ":
                continue
            emit_glyph(
                s, char,
                -width / 2 + (c + 0.5) * pitch[0] * CAP - 0.36 * CAP,
                height / 2 - (r + 1) * pitch[1] * CAP + 0.28 * CAP,
                CAP, bar, -DEPTH, 0.0,
            )
    return width, height


def emit_name(s: kit.Solid, scale: float = 1.0) -> float:
    """The name at `scale`, laid out from x 0, front face at -DEPTH."""
    width = glyphs.width_of(glyphs.NAME) * CAP * scale
    bar = STROKE * CAP * scale
    for path in glyphs.strokes(glyphs.NAME):
        pts = [(x * scale, z * scale) for x, z in path]
        closed = len(pts) > 3 and math.dist(pts[0], pts[-1]) < 1e-6
        if closed:
            pts = pts[:-1]
        polyline(s, pts, bar, -DEPTH, 0.0, closed)
    return width


def build_name(s: kit.Solid) -> tuple[float, float]:
    """The name, sized to a true `CAP` of ink, centred on x 0 with its ink box
    sitting on z 0.

    Every bar is a box on a centre line, so a horizontal bar hangs half a weight
    past the cap line and a pointed apex hangs further still: authored at a 6 m
    cap the ink measures 6.99 m, and a sign whose cap height is a fifth larger
    than the one in the brief is a sign that does not line up with anything.
    So the ink is measured first and the lettering scaled to it — which thins the
    bar from 0.84 m to 0.72 m, and 0.72 m is still 4.7 px across at the roof.
    """
    scratch = kit.Solid()
    emit_name(scratch)
    zs = [v[2] for v in scratch.verts]
    scale = CAP / (max(zs) - min(zs))

    start = len(s.verts)
    emit_name(s, scale)
    part = s.verts[start:]
    xs = [v[0] for v in part]
    zs = [v[2] for v in part]
    dx = -(min(xs) + max(xs)) / 2
    dz = -min(zs)
    for i in range(start, len(s.verts)):
        x, y, z = s.verts[i]
        s.verts[i] = (x + dx, y, z + dz)
    return max(xs) - min(xs), STROKE * CAP * scale


def build_holder(s: kit.Solid, name_width: float) -> tuple[float, float]:
    """The empty frame the subtitle will sit in: four bars, nothing inside.

    Rails are placed by their outer edges, not their centre lines, so the
    holder's box is exactly SUB_W x SUB_H and a stile meets a rail square.
    """
    w = name_width * SUB_W
    z_top = -SUB_GAP
    z_bot = z_top - SUB_H
    front = -DEPTH + SUB_SET
    inset_top = z_top - SUB_BAR / 2
    inset_bot = z_bot + SUB_BAR / 2
    for z in (inset_top, inset_bot):
        polyline(s, [(-w / 2 + SUB_BAR, z), (w / 2 - SUB_BAR, z)], SUB_BAR, front, 0.0, False, "L3")
    for x in (-w / 2 + SUB_BAR / 2, w / 2 - SUB_BAR / 2):
        polyline(s, [(x, z_top), (x, z_bot)], SUB_BAR, front, 0.0, False, "L3")
    # TODO(carter): the subtitle copy goes inside this frame. Empty on purpose.
    return w, z_bot


def orient_outward(ob) -> None:
    """Wind every closed prism so its faces point out.

    The register's rule from the figure, applied here for the same reason: a
    prism's own winding is right for the shape it was written for and wrong for
    the next one, nothing errors when it is wrong, and a culled back face on a
    sign reads as a letter with a piece missing.
    """
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def finish_sign(s: kit.Solid, path: str, name: str) -> dict:
    """One mesh, two slots, one GLB — metres in, metres out.

    `kit.finish` is the hero path: it scales by the site UNIT and then calls the
    hero compressor, which reads a slot table this asset is not in. The scale
    here has to stay 1:1, so the export is local and the only shared step is the
    meshopt chain, which the build calls itself.
    """
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in s.verts], [], s.faces)
    for slot in kit.SLOTS:
        mesh.materials.append(_slot_material(slot))
    mesh.polygons.foreach_set("material_index", s.mats)
    for poly in mesh.polygons:
        poly.use_smooth = False
    mesh.update()
    mesh.validate()

    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    orient_outward(ob)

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
    out["path"] = path
    out["bytes"] = os.path.getsize(path)
    return out


def _slot_material(slot: str):
    """The two slots this asset uses, from the kit's own table so the ramp
    cannot drift from the heroes'."""
    if slot in bpy.data.materials:
        return bpy.data.materials[slot]
    mat = bpy.data.materials.new(slot)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    r, g, b, a = kit.HEX[slot]
    bsdf.inputs["Base Color"].default_value = (r, g, b, a)
    bsdf.inputs["Roughness"].default_value = 0.9
    bsdf.inputs["Metallic"].default_value = 0.0
    if slot == "LIT":
        bsdf.inputs["Emission Color"].default_value = (r, g, b, a)
        bsdf.inputs["Emission Strength"].default_value = 6.0
    return mat


def compress() -> None:
    """The meshopt chain, run from the build. A plain export is ~54 B/tri and a
    compressed one ~9; leaving this to a hand-run step is how four heroes once
    shipped at six times their bytes."""
    node = shutil.which("node")
    if node is None:
        raise RuntimeError("node is not on PATH — the sign must not ship uncompressed")
    res = subprocess.run(
        [node, os.path.join("scripts", "blender", "compress-sign.mjs")],
        cwd=ROOT, capture_output=True, text=True,
    )
    if res.returncode != 0:
        detail = " | ".join(line for line in (res.stdout + res.stderr).splitlines() if line.strip())
        raise RuntimeError(f"compress-sign failed (exit {res.returncode}): {detail}")
    for line in res.stdout.splitlines():
        if line.strip():
            print("  compress:", line.strip())


def write_manifest() -> None:
    """The alphabet, as data, for the check that refuses to accept a sign whose
    subtitle could not be set."""
    missing = glyphs.missing(glyphs.REQUIRED)
    if missing:
        raise SystemExit(
            f"✗ the alphabet cannot set {''.join(missing)!r} — REQUIRED is "
            f"{glyphs.REQUIRED!r} and GLYPHS has {len(glyphs.GLYPHS)} characters"
        )
    payload = {
        "generated_by": "scripts/blender/build_sign.py",
        "required": glyphs.REQUIRED,
        "count": len(glyphs.GLYPHS),
        "glyphs": glyphs.coverage(),
    }
    with open(MANIFEST, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=1, sort_keys=True)
        handle.write(chr(10))
    print(f"alphabet: {len(glyphs.GLYPHS)} characters, all of {len(glyphs.REQUIRED)} required")


def main() -> None:
    reset()
    write_manifest()
    s = kit.Solid()
    name_width, bar = build_name(s)
    holder_w, holder_bottom = build_holder(s, name_width)
    counts = s.counts()
    tris = counts["quads"] * 2

    info = finish_sign(s, OUT, "sign-carter-lim")
    plain_bytes = info["bytes"]

    zs = [v[2] for v in s.verts]
    xs = [v[0] for v in s.verts]
    print(f"name ink {name_width:.2f} m wide, caps {CAP:.2f} m tall, bar {bar:.2f} m, "
          f"extrude {DEPTH:.2f} m")
    print(f"holder {holder_w:.2f} x {SUB_H:.2f} m, bottom at z {holder_bottom:.2f}, empty")
    print(f"bounds x {min(xs):.2f}..{max(xs):.2f}  z {min(zs):.2f}..{max(zs):.2f}")
    print(f"mesh: {counts['verts']} verts, {tris} tris, {len(s.faces)} quads, {counts['boxes']} bars")
    print(f"glb: {plain_bytes} bytes ({plain_bytes / 1024:.1f} KiB) before compression")
    if tris > BUDGET_TRIS:
        raise SystemExit(f"✗ {tris} triangles over the {BUDGET_TRIS} budget")

    compress()
    delivered = os.path.getsize(OUT)
    print(f"glb: {delivered} bytes ({delivered / 1024:.1f} KiB) delivered, "
          f"{delivered / max(tris, 1):.1f} B/tri")
    if delivered > BUDGET_BYTES:
        raise SystemExit(f"✗ {delivered / 1024:.1f} KiB over the {BUDGET_BYTES // 1024} KiB budget")


if __name__ == "__main__":
    main()
