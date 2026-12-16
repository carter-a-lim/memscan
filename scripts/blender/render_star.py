"""Render a star variant the way the film will show it, from the shots that
matter, without touching `render_character.py`.

  blender.exe -b --factory-startup --python render_star.py -- \
      --mode strip  --src <variant.py> --tag v1
  blender.exe -b --factory-startup --python render_star.py -- \
      --mode views  --src <variant.py> --tag v1 --t 6.0
  blender.exe -b --factory-startup --python render_star.py -- \
      --mode seq    --src <variant.py> --tag v1 --dir <frames dir>
  blender.exe -b --factory-startup --python render_star.py -- \
      --mode film   --src <variant.py> --tag v1

Why this exists beside `render_character.py` rather than inside it: that file's
camera is a single orbit at one height and its set has a floor and a scale bar,
both of which move the figure's size in frame. The question here is different --
whether a prone star still reads at 200 px against a flat wall -- so this one
fits the camera to the posed figure's own bounds, holds it fixed for every frame
of a sequence, and draws no set at all: the backdrop is one flat tone, so
nothing in the frame can flatter the pose and nothing differs between frames.
"""

from __future__ import annotations

import importlib.util
import math
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
WORK = os.path.join(os.path.expanduser("~"), ".capy", "work", "m19star")
RENDERS = os.path.join(REPO, "renders", "MEMS-19")
sys.path.insert(0, os.path.join(REPO, "scripts", "blender", "character"))
sys.path.insert(0, os.path.join(REPO, "scripts", "blender"))

import bpy  # noqa: E402
from bpy_extras.object_utils import world_to_camera_view  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import rig  # noqa: E402
import skin as skinmod  # noqa: E402
from build_character import bind, build_mesh, reset  # noqa: E402

BACKDROP = (0.32, 0.33, 0.35)
INK = "#c9ccd4"


def options() -> dict:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = {"mode": "strip", "src": "", "tag": "v1", "t": "6.0", "size": "480x620",
           "az": "135", "elev": "28", "frames": "14", "dir": "", "film": "0.14"}
    i = 0
    while i < len(argv):
        out[argv[i].lstrip("-")] = argv[i + 1]
        i += 2
    return out


def load(path: str):
    spec = importlib.util.spec_from_file_location("clipmod", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def magick() -> str:
    return shutil.which("magick") or shutil.which("montage") or ""


def build(clip):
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
    ob = build_mesh(m, "carter")
    arm = rig.build_armature("carter-rig")
    bind(m, ob, arm)
    return ob, arm


def play(arm, clip) -> None:
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = rig.bake_action(arm, clip)


def setup(size: str) -> None:
    w, h = (int(x) for x in size.lower().split("x"))
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "MATERIAL"
    sh.show_shadows = True
    sh.shadow_intensity = 0.5
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.curvature_ridge_factor = 1.6
    sh.curvature_valley_factor = 1.2
    sh.background_type = "VIEWPORT"
    sh.background_color = BACKDROP
    scene.display.render_aa = "8"


def bounds(ob, frames) -> tuple[Vector, Vector]:
    """Union of the deformed mesh's world bounds over the frames that matter, so
    one camera can hold the whole clip inside a fixed frame."""
    lo = Vector((9.0, 9.0, 9.0))
    hi = Vector((-9.0, -9.0, -9.0))
    for f in frames:
        bpy.context.scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            p = ob.matrix_world @ v.co
            for k in range(3):
                lo[k] = min(lo[k], p[k])
                hi[k] = max(hi[k], p[k])
        ev.to_mesh_clear()
    return lo, hi


def camera_distance(scene, cam, target: Vector, azimuth: float, elevation: float,
                    lo: Vector, hi: Vector, margin: float = 0.06) -> float:
    """Smallest orbit radius that puts all eight bounds corners inside `margin`."""
    corners = [Vector((x, y, z))
               for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]
    a, e = math.radians(azimuth), math.radians(elevation)
    unit = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))

    def place(d):
        cam.location = target + unit * d
        z = (cam.location - target).normalized()
        x = Vector((0.0, 0.0, 1.0)).cross(z).normalized()
        y = z.cross(x)
        cam.matrix_world = Matrix((
            (x.x, y.x, z.x, cam.location.x),
            (x.y, y.y, z.y, cam.location.y),
            (x.z, y.z, z.z, cam.location.z),
            (0.0, 0.0, 0.0, 1.0),
        ))
        bpy.context.view_layer.update()

    def inside(d):
        place(d)
        for c in corners:
            p = world_to_camera_view(scene, cam, c)
            if not (margin <= p.x <= 1.0 - margin and margin <= p.y <= 1.0 - margin):
                return False
        return True

    lo_d, hi_d = 0.4, 40.0
    for _ in range(40):
        mid = 0.5 * (lo_d + hi_d)
        if inside(mid):
            hi_d = mid
        else:
            lo_d = mid
    place(hi_d)
    return hi_d


def make_camera(scene) -> object:
    data = bpy.data.cameras.new("cam")
    data.lens = 60
    data.sensor_fit = "VERTICAL"
    data.sensor_height = 24
    cam = bpy.data.objects.new("cam", data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def render_to(path: str) -> str:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def montage(frames, labels, out: str, tile: str) -> str:
    exe = magick()
    if not exe:
        print("  no ImageMagick on PATH; frames left as they are")
        return ""
    os.makedirs(os.path.dirname(out), exist_ok=True)
    args = [exe] + (["montage"] if not exe.lower().endswith("montage.exe") else [])
    for f, lab in zip(frames, labels):
        args += ["-label", lab, f]
    args += ["-tile", tile, "-geometry", "+3+3", "-background", "#20232a",
             "-fill", INK, "-pointsize", "16", out]
    done = subprocess.run(args, capture_output=True, text=True)
    if done.returncode != 0:
        print("  montage failed:", done.stderr.strip()[:800])
        return ""
    print(f"  sheet: {out} {os.path.getsize(out)} bytes")
    return out


def frame_of(clip, t: float) -> int:
    return int(round(t * clip.FPS)) + 1


def main() -> None:
    opt = options()
    clip = load(opt["src"])
    tag = opt["tag"]
    ob, arm = build(clip)
    play(arm, clip)
    scene = bpy.context.scene
    setup(opt["size"])
    cam = make_camera(scene)

    total = int(round(clip.SECONDS * clip.FPS))
    union = range(1, total + 2, 2)
    lo, hi = bounds(ob, union)
    target = (lo + hi) * 0.5
    print(f"  bounds {tuple(round(v, 2) for v in lo)} .. {tuple(round(v, 2) for v in hi)}")

    if opt["mode"] in ("strip", "views"):
        az = float(opt["az"])
        elev = float(opt["elev"])
        d = camera_distance(scene, cam, target, az, elev, lo, hi)
        print(f"  camera {az} az / {elev} elev at {d:.2f} m")

    if opt["mode"] == "strip":
        setup("620x420")
        n = int(opt["frames"])
        tmp = os.path.join(WORK, f"tmp-{tag}")
        frames, labels = [], []
        for i in range(n):
            t = clip.SECONDS * i / (n - 1)
            scene.frame_set(frame_of(clip, t))
            path = render_to(os.path.join(tmp, f"{tag}-strip-{i:02d}.png"))
            frames.append(path)
            labels.append(f"t={t:4.1f}s")
        montage(frames, labels, os.path.join(RENDERS, f"star-13p5-{tag}-strip.png"), "7x")

    elif opt["mode"] == "views":
        setup("620x420")
        t = float(opt["t"])
        scene.frame_set(frame_of(clip, t))
        views = [
            ("behind-above 3/4", 143.0, 30.0),
            ("side", 90.0, 2.0),
            ("front", 4.0, 4.0),
            ("low 3/4", 42.0, -22.0),
        ]
        tmp = os.path.join(WORK, f"tmp-{tag}")
        frames, labels = [], []
        for name, az, elev in views:
            d = camera_distance(scene, cam, target, az, elev, lo, hi)
            path = render_to(os.path.join(tmp, f"{tag}-view-{name.replace(' ', '_').replace('/', '')}.png"))
            frames.append(path)
            labels.append(f"{name}  t={t:.1f}s")
            print(f"  view {name}: {d:.2f} m")
        montage(frames, labels, os.path.join(RENDERS, f"star-13p5-{tag}-views.png"), "4x1")

    elif opt["mode"] == "seq":
        # The film holds him from behind and near level; every sequence in the
        # set is shot from this one camera so the measurements compare.
        az, elev = 176.0, 4.0
        d = camera_distance(scene, cam, target, az, elev, lo, hi)
        print(f"  camera {az} az / {elev} elev at {d:.2f} m, {total} frames")
        out_dir = opt["dir"]
        os.makedirs(out_dir, exist_ok=True)
        for i in range(total):
            scene.frame_set(i + 1)
            render_to(os.path.join(out_dir, f"f{i:04d}.png"))
        print(f"  frames: {total} in {out_dir}")

    elif opt["mode"] == "film":
        # The film's own frame: 1440x900, camera level and behind him. The
        # reference frame has him 200 px across in 1440, which is 14 percent of
        # the frame width -- and a prone spread is wider than it is tall, so
        # width is the dimension that sets the read.
        setup("1440x900")
        frac = float(opt["film"])
        d = 4.0
        a, e = math.radians(178.0), 0.0
        unit = Vector((math.sin(a), -math.cos(a), 0.0))
        # Solve for the radius whose projected bounds height is `frac` of frame.
        for _ in range(60):
            cam.location = target + unit * d
            z = (cam.location - target).normalized()
            x = Vector((0.0, 0.0, 1.0)).cross(z).normalized()
            y = z.cross(x)
            cam.matrix_world = Matrix((
                (x.x, y.x, z.x, cam.location.x),
                (x.y, y.y, z.y, cam.location.y),
                (x.z, y.z, z.z, cam.location.z),
                (0.0, 0.0, 0.0, 1.0),
            ))
            bpy.context.view_layer.update()
            ps = [world_to_camera_view(scene, cam, Vector((cx, cy, cz)))
                  for cx in (lo.x, hi.x) for cy in (lo.y, hi.y) for cz in (lo.z, hi.z)]
            w = max(p.x for p in ps) - min(p.x for p in ps)
            h = max(p.y for p in ps) - min(p.y for p in ps)
            d *= (w / frac) ** 0.85
        print(f"  film camera at {d:.2f} m: figure {w * 1440:.0f} px wide "
              f"({w * 100:.1f}% of width), {h * 900:.0f} px tall")
        tmp = os.path.join(WORK, f"tmp-{tag}-film")
        n = int(opt["frames"])
        raw, crops, labels = [], [], []
        for i in range(n):
            t = clip.SECONDS * i / (n - 1)
            scene.frame_set(frame_of(clip, t))
            path = render_to(os.path.join(tmp, f"{tag}-film-{i:02d}.png"))
            raw.append(path)
            labels.append(f"t={t:4.1f}s")
        # One full frame kept, then a 1:1 crop around him for the strip: the
        # pixel size in the crop is the pixel size in the film.
        shutil.copyfile(raw[n // 2], os.path.join(RENDERS, f"star-13p5-{tag}-film-frame.png"))
        mid = world_to_camera_view(scene, cam, target)
        w, hpx = 1440, 900
        cx, cy = mid.x * w, (1.0 - mid.y) * hpx
        cw, ch = 300, 200
        x0 = int(max(0, min(w - cw, cx - cw / 2)))
        y0 = int(max(0, min(hpx - ch, cy - ch / 2)))
        exe = magick()
        for path in raw:
            out = path.replace(".png", "-crop.png")
            subprocess.run([exe, path, "-crop", f"{cw}x{ch}+{x0}+{y0}", "+repage", out],
                           check=True, capture_output=True)
            crops.append(out)
        montage(crops, labels, os.path.join(RENDERS, f"star-13p5-{tag}-film-scale.png"), "7x")


main()
