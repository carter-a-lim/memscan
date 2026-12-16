"""Build Carter's figure: mesh, skeleton, six clips, one GLB.

  blender.exe -b --factory-startup --python scripts/blender/build_character.py
  blender.exe -b --factory-startup --python scripts/blender/build_character.py -- --skip-clips

The character is not a hero and does not go through `kit.finish`. A hero is
static geometry baked into merged meshes; this is one skinned mesh with an
armature and named clips, exported at 1 unit = 1 metre so it drops into the
cutscene at the scale `rig.ts` already stages.

Every optional module is imported if it is present, so the blockout builds on
its own and a detail or watch pass only adds a file:

    body.py     the blockout, always built
    detail.py   silhouette, folds and the halftone bands (optional)
    watch.py    wrist panel and hologram (optional)
    clips/*.py  one file per clip, each with NAME/SECONDS/FPS/LOOP/KEYS
"""

from __future__ import annotations

import importlib
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHAR = os.path.join(HERE, "character")
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, CHAR)

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import rig  # noqa: E402
import skin as skinmod  # noqa: E402

OUT = os.path.join(ROOT, "public", "models", "character-carter.glb")

# The clip set the motion pass drives by name. Order is the order in the file.
CLIPS = ["stand", "run", "jump", "star", "splat", "standup"]


def reset() -> None:
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.armatures, bpy.data.actions, bpy.data.materials):
        for item in list(block):
            block.remove(item)


def material(slot: str):
    if slot in bpy.data.materials:
        return bpy.data.materials[slot]
    mat = bpy.data.materials.new(slot)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    r, g, b, a = skinmod.HEX[slot]
    bsdf.inputs["Base Color"].default_value = (r, g, b, a)
    bsdf.inputs["Roughness"].default_value = 0.9
    bsdf.inputs["Metallic"].default_value = 0.0
    if slot in skinmod.EMISSIVE:
        bsdf.inputs["Emission Color"].default_value = (r, g, b, a)
        bsdf.inputs["Emission Strength"].default_value = 4.0
    return mat


def build_mesh(m: skinmod.Skin, name: str):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([rig.to_blender(v) for v in m.verts], [], [list(f) for f in m.faces])
    for slot in skinmod.SLOTS:
        mesh.materials.append(material(slot))
    mesh.polygons.foreach_set("material_index", [skinmod.SLOTS.index(s) for s in m.face_mat])
    for poly in mesh.polygons:
        poly.use_smooth = False
    mesh.update()
    mesh.validate()

    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    orient_outward(ob)
    return ob


def orient_outward(ob) -> None:
    """Wind every island so its faces point out.

    Four primitives in `skin.py` and one in `detail.py` each decided their own
    winding, and they did not agree: a third of the delivered mesh faced inward.
    Nothing errors — three culls back faces, so those surfaces simply vanish and
    you see the inside of the far side of the body instead, which at a glance
    looks like a solid figure with odd shading.

    One pass at assembly settles it for every primitive that exists now and any
    added later, which is cheaper than five winding conventions that have to stay
    in agreement forever.
    """
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def bind(m, ob, arm) -> None:
    """One vertex group per bone, weights from the accumulator, then the modifier."""
    groups = {}
    for bone in rig.BONE_NAMES:
        groups[bone] = ob.vertex_groups.new(name=bone)
    for index, weights in enumerate(m.weights):
        for bone, value in weights.items():
            if bone not in groups:
                raise KeyError(f"vertex {index} is weighted to unknown bone {bone}")
            groups[bone].add([index], value, "REPLACE")
    ob.parent = arm
    mod = ob.modifiers.new("skin", "ARMATURE")
    mod.object = arm
    mod.use_vertex_groups = True


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    reset()

    m = skinmod.Skin()
    body = importlib.import_module("body")
    body.build(m)
    for optional in ("detail", "watch"):
        try:
            importlib.import_module(optional).build(m)
            print(f"  module: {optional}")
        except ModuleNotFoundError:
            pass

    counts = m.counts()
    print(f"mesh: {counts['verts']} verts, {counts['tris']} tris")

    ob = build_mesh(m, "carter")
    arm = rig.build_armature("carter-rig")
    bind(m, ob, arm)

    clips = []
    if "--skip-clips" not in argv:
        for name in CLIPS:
            mod = importlib.import_module(f"clips.{name}")
            rig.bake_action(arm, mod)
            clips.append((mod.NAME, mod.SECONDS, len(mod.KEYS)))

    arm.animation_data.action = None
    bpy.context.scene.frame_set(1)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    export(OUT)

    size = os.path.getsize(OUT)
    print(f"clips: {', '.join(f'{n} {s:.2f}s/{k}k' for n, s, k in clips)}")
    print(f"glb: {size} bytes ({size / 1024:.1f} KiB), {counts['tris']} tris, "
          f"{size / max(counts['tris'], 1):.1f} B/tri")


def export(path: str) -> None:
    """Export through whichever keyword set this Blender's exporter accepts."""
    wanted = dict(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=False,
        export_normals=True,
        export_tangents=False,
        export_texcoords=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_skins=True,
        export_yup=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_anim_slide_to_zero=True,
        export_bake_animation=False,
        export_frame_range=False,
        export_nla_strips=False,
        export_current_frame=False,
    )
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kwargs = {k: v for k, v in wanted.items() if k in props}
    dropped = sorted(set(wanted) - set(kwargs))
    if dropped:
        print(f"  exporter has no {dropped}")
    bpy.ops.export_scene.gltf(**kwargs)


if __name__ == "__main__":
    main()
