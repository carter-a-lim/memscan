"""Render the roof sign: letterform sheet, the roof reading, and the pixels.

  blender.exe -b --factory-startup --python scripts/blender/render_sign.py -- --view letters
  blender.exe -b --factory-startup --python scripts/blender/render_sign.py -- --view roof
  blender.exe -b --factory-startup --python scripts/blender/render_sign.py -- --view altitude

Two different questions, two different frames:

  letters   straight on at 34 m, fov 50 vertical. Not the site's camera — this is
            the sheet that answers "does each glyph read as its letter", which is
            the one thing a triangle count cannot tell you.
  alphabet  all 39 characters on a grid. The subtitle is Carter's text and will
            be written after this ships, so the sheet is the proof that the set
            is a set and not just the eight letters of his name.
  roof      the site's own arithmetic: 149 m, fov 50 vertical, 1440x900. What the
            sign is worth in the shot it was sized for.
  altitude  400 m at the same fov. What survives from the mid descent.

Background stays a flat dark: the ink, the halftone and the RAMP are the site
material's job and a dramatic set would flatter letterforms that do not read. If
it reads here it reads there.
"""

from __future__ import annotations

import math
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import build_sign as sign  # noqa: E402
import kit  # noqa: E402

OUT_DIR = os.path.join(ROOT, "renders", "MEMS-19")

DISTANCES = {"letters": 34.0, "roof": 149.0, "altitude": 400.0, "alphabet": 62.0}


def options() -> dict:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = {"view": "letters", "size": "1440x900"}
    i = 0
    while i < len(argv):
        out[argv[i].lstrip("-")] = argv[i + 1]
        i += 2
    return out


def mesh() -> None:
    s = kit.Solid()
    view = options()["view"]
    if view == "alphabet":
        sign.emit_alphabet(s)
    else:
        name_width, _bar = sign.build_name(s)
        sign.build_holder(s, name_width)
    m = bpy.data.meshes.new("sign")
    m.from_pydata([tuple(v) for v in s.verts], [], s.faces)
    for slot in kit.SLOTS:
        mat = bpy.data.materials.new(slot)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        r, g, b, a = kit.HEX[slot]
        # Base colour only: workbench draws the base, and the point of the sheet
        # is the silhouette, not the emission the shader adds in the browser.
        bsdf.inputs["Base Color"].default_value = (r, g, b, a)
        m.materials.append(mat)
    m.polygons.foreach_set("material_index", s.mats)
    for poly in m.polygons:
        poly.use_smooth = False
    m.update()
    ob = bpy.data.objects.new("sign", m)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob


def camera(view: str) -> None:
    """The site's own lens: fov 50 vertical, which on Blender's 24 mm sensor is
    24 / (2 tan 25) = 25.74 mm, vertical fit."""
    distance = DISTANCES.get(view, 34.0)
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 24.0 / (2 * math.tan(math.radians(25.0)))
    cam_data.sensor_fit = "VERTICAL"
    cam_data.sensor_height = 24
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    target = Vector((0.0, 0.0, -1.5 if view == "alphabet" else 2.2))
    cam.location = (0.0, -distance, target.z)
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam


def setup(size: str) -> None:
    w, h = (int(x) for x in size.lower().split("x"))
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "MATERIAL"
    shading.show_shadows = False
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    shading.curvature_ridge_factor = 1.2
    shading.curvature_valley_factor = 1.6
    shading.background_type = "VIEWPORT"
    shading.background_color = (0.043, 0.047, 0.075)
    scene.display.render_aa = "16"


def crop(view: str, path: str) -> None:
    """A roof frame is 1440 px of city with a 295 px sign in it, which is the
    truth but not a picture you can judge a letterform in. The crop is taken at
    1:1 and enlarged with nearest-neighbour, so what is on the sheet is the
    actual delivered pixels and not a resample of them."""
    magick = shutil.which("magick")
    if not magick:
        print("  no ImageMagick on PATH; the crop is left out")
        return
    out = os.path.join(OUT_DIR, f"sign-{view}-crop.png")
    subprocess.run(
        [magick, path, "-crop", "420x120+510+390", "+repage", "-filter", "point", "-resize", "300%", out],
        check=True,
    )
    print(f"  crop: {out} {os.path.getsize(out)} bytes")


def main() -> None:
    opt = options()
    sign.reset()
    mesh()
    setup(opt["size"])
    camera(opt["view"])
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, f"sign-{opt['view']}.png")
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f"  {path} {os.path.getsize(path)} bytes")
    if opt["view"] in ("roof", "altitude"):
        crop(opt["view"], path)


main()
