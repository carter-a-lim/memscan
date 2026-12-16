"""The figure's skeleton, and the pose convention every clip is authored in.

Units are metres with Y up and +Z forward, the frame
`src/islands/world/cutscene/figure/rig.ts` already uses. The joint names are
that file's names, unchanged, because the motion pass has already tuned its
timing against them: `root, hips, spine, chest, neck, head, armLU/LF/handL,
armRU/RF/handR, legLU/LF/footL, legRU/RF/footR, hairA, hairB, coatTail`. Two
bones are new for the wrist panel: `watch` and `holo`.

A clip is a table of degrees. Every pose angle is given in three named terms,
and the sign convention is the same for every bone, which is the whole point of
writing it down:

    fwd   > 0  the bone's tail travels toward +Z (he leans or swings forward)
    out   > 0  the bone's tail travels toward +X (his left; mirror it for right)
    twist > 0  the bone rolls about its own axis, right-hand rule along it

A bone that points up and one that points down would take opposite signs for
the same visual result in raw world angles, so `quat_for` removes the sign from
the author's hands: it decomposes the requested swing into the world axes at
rest and converts once. A clip never has to know which way its bone points.
"""

from __future__ import annotations

import math

import bpy
from mathutils import Matrix, Quaternion, Vector

# -- proportions ------------------------------------------------------------
# One table, so the blockout and every later detail measure from the same
# numbers. 1.72 m tall, 7.2 heads, which is the anime read: the head is a
# seventh of the figure, not a fifth (chibi) and not a ninth (heroic).
HEIGHT = 1.72
EYE = 1.60
SHOULDER = 1.42
CHEST_Y = 1.22
WAIST = 1.02
HIP = 0.92
KNEE = 0.50
ANKLE = 0.09
ELBOW = 1.13
WRIST = 0.86
HIP_X = 0.09
SHOULDER_X = 0.19

# name, parent, head, tail. The heads are rig.ts's REST table; the tails are
# chosen to point down the limb so a bone's own axis is the limb's axis.
BONES: list[tuple[str, str | None, tuple[float, float, float], tuple[float, float, float]]] = [
    ("root", None, (0.0, 0.0, 0.0), (0.0, 0.16, 0.0)),
    ("hips", "root", (0.0, HIP, 0.0), (0.0, WAIST, 0.0)),
    ("spine", "hips", (0.0, WAIST, 0.0), (0.0, CHEST_Y, 0.0)),
    ("chest", "spine", (0.0, CHEST_Y, 0.0), (0.0, 1.41, 0.0)),
    ("neck", "chest", (0.0, 1.41, 0.0), (0.0, 1.50, 0.0)),
    ("head", "neck", (0.0, 1.50, 0.0), (0.0, 1.70, 0.0)),
    ("armLU", "chest", (SHOULDER_X, SHOULDER, 0.0), (0.202, ELBOW, 0.0)),
    ("armLF", "armLU", (0.202, ELBOW, 0.0), (0.208, WRIST, 0.0)),
    ("handL", "armLF", (0.208, WRIST, 0.0), (0.208, 0.74, 0.0)),
    ("armRU", "chest", (-SHOULDER_X, SHOULDER, 0.0), (-0.202, ELBOW, 0.0)),
    ("armRF", "armRU", (-0.202, ELBOW, 0.0), (-0.208, WRIST, 0.0)),
    ("handR", "armRF", (-0.208, WRIST, 0.0), (-0.208, 0.74, 0.0)),
    ("legLU", "hips", (HIP_X, 0.90, 0.0), (0.096, KNEE, 0.0)),
    ("legLF", "legLU", (0.096, KNEE, 0.0), (0.096, ANKLE, 0.0)),
    ("footL", "legLF", (0.096, ANKLE, 0.0), (0.096, 0.02, 0.16)),
    ("legRU", "hips", (-HIP_X, 0.90, 0.0), (-0.096, KNEE, 0.0)),
    ("legRF", "legRU", (-0.096, KNEE, 0.0), (-0.096, ANKLE, 0.0)),
    ("footR", "legRF", (-0.096, ANKLE, 0.0), (-0.096, 0.02, 0.16)),
    ("hairA", "head", (0.0, 1.62, -0.06), (0.0, 1.70, -0.14)),
    ("hairB", "hairA", (0.0, 1.70, -0.14), (0.0, 1.74, -0.22)),
    ("coatTail", "hips", (0.0, 0.96, -0.09), (0.0, 0.62, -0.13)),
    # The wrist panel sits on the left forearm, just above the wrist, and the
    # holo bone is the projection's own origin so the panel's content can be
    # driven without touching the arm.
    ("watch", "armLF", (0.205, 0.90, 0.03), (0.205, 0.88, 0.05)),
    ("holo", "watch", (0.215, 0.93, 0.07), (0.215, 1.00, 0.10)),
]

BONE_NAMES = [b[0] for b in BONES]

# The rig is authored Y-up because that is the frame the cutscene stages in;
# Blender is Z-up. One conversion, here, so the body and the clips read in the
# frame they were written for and nothing downstream has to remember.
def to_blender(p) -> tuple[float, float, float]:
    x, y, z = p
    return (x, -z, y)


REST_DIR = {
    name: (Vector(to_blender(tail)) - Vector(to_blender(head))).normalized()
    for name, _, head, tail in BONES
}
FRONT = Vector((0.0, -1.0, 0.0))   # his front, in Blender's frame
OUT = Vector((1.0, 0.0, 0.0))      # his left


# -- the pose convention -----------------------------------------------------

def _swing(aim: Vector, direction: Vector, degrees: float) -> Quaternion:
    """A rotation about `direction × aim` sends the tail of a bone pointing
    `direction` toward `aim` — the perpendicular part of `aim`, which is all a
    hinge can do. Degenerate only for a bone already lying along the aim, which
    no bone in this rig does."""
    axis = direction.cross(aim)
    if axis.length < 1e-6:
        return Quaternion((1.0, 0.0, 0.0, 0.0))
    return Quaternion(axis.normalized(), math.radians(degrees))


def quat_for(bone: str, fwd: float = 0.0, out: float = 0.0, twist: float = 0.0) -> Quaternion:
    """The bone-local rotation for a swing given in the clip convention.

    (fwd, out, twist) in degrees: forward toward his front, out toward his left,
    and a roll about the bone's own axis. Composed forward, then out, then roll,
    and converted out of the world axes into the bone's own — so a clip never has
    to know which way its bone points.
    """
    d = REST_DIR[bone]
    world = Quaternion((1.0, 0.0, 0.0, 0.0))
    if fwd:
        world = _swing(FRONT, d, fwd) @ world
    if out:
        world = _swing(OUT, d, out) @ world
    if twist:
        world = Quaternion(d, math.radians(twist)) @ world
    rest = _REST_MATRIX[bone].to_quaternion()
    return rest.inverted() @ world @ rest


_REST_MATRIX: dict[str, Matrix] = {}


def build_armature(name: str = "carter"):
    """One armature, every bone at its rest position, roll zero throughout."""
    arm_data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    made = {}
    for bone_name, parent, head, tail in BONES:
        eb = arm_data.edit_bones.new(bone_name)
        eb.head = Vector(to_blender(head))
        eb.tail = Vector(to_blender(tail))
        eb.roll = 0.0
        if parent:
            eb.parent = made[parent]
            eb.use_connect = False
        made[bone_name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    for bone_name, _, _, _ in BONES:
        _REST_MATRIX[bone_name] = arm_data.bones[bone_name].matrix_local.copy()
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return arm


# -- clips -------------------------------------------------------------------
# A clip module exposes NAME, SECONDS, FPS, LOOP and KEYS. KEYS is a list of
# (t, pose, root) where pose maps a bone to (fwd, out, twist) degrees and root
# is an optional (x, y, z) offset in metres applied to the root bone.

def apply_pose(arm, pose: dict, root_offset=None) -> None:
    for pb in arm.pose.bones:
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
    for bone, angles in pose.items():
        if bone not in arm.pose.bones:
            raise KeyError(f"clip poses a bone that does not exist: {bone}")
        fwd, out, twist = (list(angles) + [0.0, 0.0, 0.0])[:3]
        arm.pose.bones[bone].rotation_quaternion = quat_for(bone, fwd, out, twist)
    root = arm.pose.bones["root"]
    if root_offset:
        rest = _REST_MATRIX["root"].to_quaternion()
        root.location = rest.inverted() @ Vector(to_blender(root_offset))
    else:
        root.location = Vector((0.0, 0.0, 0.0))


def bake_action(arm, clip, interpolate: str = "BEZIER"):
    """Turn one clip module's table into a Blender action, keyed on the pose."""
    if arm.animation_data is None:
        arm.animation_data_create()
    action = bpy.data.actions.new(clip.NAME)
    action.use_fake_user = True
    arm.animation_data.action = action

    times = [float(k[0]) for k in clip.KEYS]
    for t, pose, root in clip.KEYS:
        bpy.context.scene.frame_set(int(round(t * clip.FPS)) + 1)
        apply_pose(arm, pose, root)
        for pb in arm.pose.bones:
            pb.keyframe_insert("rotation_quaternion", frame=int(round(t * clip.FPS)) + 1, group=pb.name)
        arm.pose.bones["root"].keyframe_insert("location", frame=int(round(t * clip.FPS)) + 1, group="root")

    for fcurve in action.fcurves:
        for kp in fcurve.keyframe_points:
            kp.interpolation = interpolate
        fcurve.update()
    action.frame_range  # touch, so Blender caches the range
    action["seconds"] = max(times) - min(times)
    arm.animation_data.action = None
    return action


def rest_heights() -> dict:
    """Bone head heights, for the handoff table and for check-character."""
    return {name: head for name, _, head, _ in BONES}
