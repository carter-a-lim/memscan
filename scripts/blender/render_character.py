"""Render the figure against a grey set: contact sheets per clip, one recording.

  blender.exe -b --factory-startup --python scripts/blender/render_character.py \
      -- --clip run --frames 8 --view side
  blender.exe -b --factory-startup --python scripts/blender/render_character.py \
      -- --clip star --record --view three-quarter

A grey set is the point of this harness. Nothing here is judging the register —
the ink, the halftone and the RAMP are the site material's job and are judged in
the browser. What this measures is the thing that has to be right first: whether
the *motion* reads, against a background that cannot flatter it.
"""

from __future__ import annotations

import importlib
import math
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHAR = os.path.join(HERE, "character")
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, CHAR)
sys.path.insert(0, HERE)

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import rig  # noqa: E402
import skin as skinmod  # noqa: E402
from build_character import build_mesh, bind, material, CLIPS, reset  # noqa: E402

OUT_DIR = os.path.join(ROOT, "renders", "MEMS-19")
FRAME_DIR = os.path.join(os.path.expanduser("~"), ".capy", "work", "m19", "frames")


def options() -> dict:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = {"clip": "run", "frames": "8", "view": "side", "record": False, "size": "480x620", "dist": "5.0", "target": "0.88"}
    i = 0
    while i < len(argv):
        key = argv[i].lstrip("-")
        if key == "record":
            out["record"] = True
            i += 1
            continue
        out[key] = argv[i + 1]
        i += 2
    return out


def grey_set() -> None:
    """A floor, a wall and a tone card. Deliberately dull: a figure that only
    reads against a dramatic light does not read."""
    mat = bpy.data.materials.new("set-grey")
    mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.20, 0.21, 0.23, 1)
    dark = bpy.data.materials.new("set-floor")
    dark.use_nodes = True
    dark.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.13, 0.14, 0.16, 1)

    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0))
    bpy.context.active_object.data.materials.append(dark)
    # Behind him, not through him. A vertical plane rotated into the XZ plane
    # sits at whatever Y it is placed at, so at (0, 0, -3) it stands in the
    # figure's own coronal plane and hides everything behind his mid-depth. The
    # camera looks along +Y, so the wall belongs at +Y.
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 3.4, 0), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(mat)

    # A one-metre scale bar on the floor, so a frame can be measured by eye.
    for i in range(4):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-1.4, 0.02, 0))
        ob = bpy.context.active_object
        ob.scale = (0.5 if i % 2 == 0 else 0.02, 0.06, 0.004)
        ob.location = (-1.4 + i * 0.25 - 0.375, 0.0, 0.002)
        ob.data.materials.append(mat)


def camera(view: str, target=None, dist: float = 5.0) -> None:
    """Blender world, so Z is up: he stands 1.72 m on the floor at z = 0 and his
    front faces -Y. `side` is his profile, `front` is his face, `three-quarter`
    is the angle a camera in the cutscene will most often hold on him."""
    target = target or Vector((0.0, 0.0, 0.88))
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 60
    cam_data.sensor_fit = "VERTICAL"
    cam_data.sensor_height = 24
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    if view == "side":
        angle = math.pi / 2
    elif view == "front":
        angle = 0.0
    elif view == "three-quarter":
        angle = math.pi / 4
    else:
        angle = math.radians(float(view))
    cam.location = (math.sin(angle) * dist, -math.cos(angle) * dist, target.z + 0.06)
    direction = target - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam


def setup_render(size: str) -> None:
    w, h = (int(x) for x in size.lower().split("x"))
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "MATERIAL"
    shading.show_shadows = True
    shading.shadow_intensity = 0.55
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    shading.curvature_ridge_factor = 1.6
    shading.curvature_valley_factor = 1.2
    shading.background_type = "VIEWPORT"
    shading.background_color = (0.30, 0.31, 0.33)
    scene.display.render_aa = "8"


def play(arm, clip_name: str, seconds: float) -> None:
    mod = importlib.import_module(f"clips.{clip_name}")
    if arm.animation_data is None:
        arm.animation_data_create()
    action = rig.bake_action(arm, mod)
    arm.animation_data.action = action
    bpy.context.scene.frame_set(int(round(seconds * mod.FPS)) + 1)


def main() -> None:
    opt = options()
    reset()
    m = skinmod.Skin()
    import body
    body.build(m)
    for optional in ("detail", "watch"):
        try:
            importlib.import_module(optional).build(m)
            print(f"  module: {optional}")
        except ModuleNotFoundError:
            pass
    print(f"  mesh: {m.counts()}")

    ob = build_mesh(m, "carter")
    arm = rig.build_armature("carter-rig")
    bind(m, ob, arm)

    grey_set()
    setup_render(opt["size"])
    camera(opt["view"], target=Vector((0.0, 0.0, float(opt["target"]))), dist=float(opt["dist"]))

    mod = importlib.import_module(f"clips.{opt['clip']}")
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(FRAME_DIR, exist_ok=True)

    if opt["record"]:
        total = int(round(mod.SECONDS * mod.FPS))
        tag = f"{opt['clip']}-{opt['view']}"
        frames = []
        play(arm, opt["clip"], 0.0)
        action = arm.animation_data.action
        for i in range(total + 1):
            bpy.context.scene.frame_set(i + 1)
            path = os.path.join(FRAME_DIR, f"{tag}-{i:03d}.png")
            bpy.context.scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            frames.append(path)
        strip(opt["clip"], opt["view"], frames, record=True)
    else:
        count = int(opt["frames"])
        frames = []
        play(arm, opt["clip"], 0.0)
        for i in range(count):
            t = mod.SECONDS * i / max(count - 1, 1) if not mod.LOOP else mod.SECONDS * i / count
            bpy.context.scene.frame_set(int(round(t * mod.FPS)) + 1)
            path = os.path.join(FRAME_DIR, f"{opt['clip']}-{opt['view']}-{i:02d}.png")
            bpy.context.scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            frames.append(path)
        strip(opt["clip"], opt["view"], frames)

    print(f"  frames: {len(frames)}")


def strip(clip: str, view: str, frames: list, record: bool = False) -> None:
    """Montage a contact sheet, or encode the recording. Both through ImageMagick
    and ffmpeg, and both verified: a contact sheet that did not write is not a
    deliverable."""
    montage = shutil.which("magick") or shutil.which("montage")
    sheet = os.path.join(OUT_DIR, f"{clip}-{view}-sheet.png")
    if montage:
        cols = min(len(frames), 8)
        args = [montage] if montage.endswith("montage") else [montage, "montage"]
        subprocess.run(
            args + frames + ["-tile", f"{cols}x", "-geometry", "+2+2",
                             "-background", "#20232a", sheet],
            check=True
        )
        print(f"  sheet: {sheet} {os.path.getsize(sheet)} bytes")
    if record:
        ffmpeg = shutil.which("ffmpeg")
        if not ffmpeg:
            print("  no ffmpeg on PATH; frames are in", FRAME_DIR)
            return
        out = os.path.join(OUT_DIR, f"{clip}-{view}.mp4")
        tmp = out + ".tmp.mp4"
        subprocess.run([
            ffmpeg, "-y", "-framerate", "24", "-i", os.path.join(FRAME_DIR, f"{clip}-{view}-%03d.png"),
            "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-crf", "18", tmp
        ], check=True, capture_output=True)
        probe = subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
                                "-show_entries", "stream=nb_read_frames,duration", "-of", "csv=p=0", tmp],
                               capture_output=True, text=True)
        print(f"  mp4: {probe.stdout.strip()}")
        shutil.move(tmp, out)
        print(f"  {out} {os.path.getsize(out)} bytes")


main()
