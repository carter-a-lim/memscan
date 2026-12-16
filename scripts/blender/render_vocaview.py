"""Night stills for a hero tower, rendered in Blender's EEVEE.

Not a turntable. The tower is shaded with the site's own ladder: every face
takes one hard step of RAMP (light / base / shade) keyed on its normal, ink is
drawn on the silhouette and the creases, and the only bright things are the
emitters — sodium seams, marker red, and the screen fields, tagged by the
archetype on its Solid (`s.screens`) as a stand-in for the site's screen pass.
The GLB itself still carries only L3/L4/LIT/RED.

    blender -b --factory-startup --python scripts/blender/render_vocaview.py \
        -- --out renders/MEMS-8 --shot all --size 1440x900
"""

from __future__ import annotations

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import hero_vocaview  # noqa: E402
import kit  # noqa: E402


def mix(a: str, b: str, t: float) -> str:
    """Two ramp hexes mixed in sRGB, the site's own helper."""
    ca = [int(a.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]
    cb = [int(b.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(ca, cb))


def lin(hexstr: str):
    h = hexstr.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (out[0], out[1], out[2], 1.0)


# The site's ladder, verbatim from manifest.ts.
RAMP = {
    "K0": {"light": "#0C0E1C", "base": "#05060F", "shade": "#020308"},
    "K1": {"light": "#141327", "base": "#0B0A16", "shade": "#060510"},
    "L3": {"light": "#2A1E3B", "base": "#241733", "shade": "#140C1E"},
    "L4": {"light": "#202842", "base": "#1A1F3C", "shade": "#0E1124"},
    "S1": {"light": "#2A1D4C", "base": "#1A1233", "shade": "#100B20"},
    "S2": {"light": "#54275A", "base": "#3B1B3F", "shade": "#2A1230"},
}
NEON = {
    "cyan": "#35E0E0",
    "magenta": "#FF2A5A",
    "acid": "#F5E23A",
    "sodium": "#FFC24A",
    "paper": "#FFF4DC",
}
INK = lin("#06050C")

KEY = Vector((-0.50, -0.62, 0.60)).normalized()
FILL = Vector((0.80, 0.25, 0.25)).normalized()


def clear() -> None:
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for item in list(block):
            block.remove(item)


def step_material(name: str, family: str):
    """The cel ramp: one hard RAMP step per face, decided by its normal."""
    steps = RAMP[family]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Strength"].default_value = 1.0

    geo = nt.nodes.new("ShaderNodeNewGeometry")
    dk = nt.nodes.new("ShaderNodeVectorMath")
    dk.operation = "DOT_PRODUCT"
    dk.inputs[1].default_value = KEY
    df = nt.nodes.new("ShaderNodeVectorMath")
    df.operation = "DOT_PRODUCT"
    df.inputs[1].default_value = FILL
    ck = nt.nodes.new("ShaderNodeMath")
    ck.operation = "MULTIPLY"
    ck.inputs[1].default_value = 0.62
    cf = nt.nodes.new("ShaderNodeMath")
    cf.operation = "MULTIPLY"
    cf.inputs[1].default_value = 0.38
    mk = nt.nodes.new("ShaderNodeMath")
    mk.operation = "MAXIMUM"
    mk.inputs[1].default_value = 0.0
    mf = nt.nodes.new("ShaderNodeMath")
    mf.operation = "MAXIMUM"
    mf.inputs[1].default_value = 0.0
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = lin(steps["shade"])
    ramp.color_ramp.elements[1].position = 0.16
    ramp.color_ramp.elements[1].color = lin(steps["base"])
    e = ramp.color_ramp.elements.new(0.33)
    e.color = lin(steps["light"])

    nt.links.new(geo.outputs["Normal"], dk.inputs[0])
    nt.links.new(geo.outputs["Normal"], df.inputs[0])
    nt.links.new(dk.outputs["Value"], mk.inputs[0])
    nt.links.new(df.outputs["Value"], mf.inputs[0])
    nt.links.new(mk.outputs["Value"], ck.inputs[0])
    nt.links.new(mf.outputs["Value"], cf.inputs[0])
    nt.links.new(ck.outputs["Value"], add.inputs[0])
    nt.links.new(cf.outputs["Value"], add.inputs[1])
    nt.links.new(add.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], emit.inputs["Color"])

    # The rim: the site holds a silhouette with neon plus haze, so a face that
    # turns edge-on to the camera takes a thin allotrope of the palette.
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.35
    edge = nt.nodes.new("ShaderNodeValToRGB")
    edge.color_ramp.interpolation = "CONSTANT"
    edge.color_ramp.elements[0].position = 0.0
    edge.color_ramp.elements[0].color = lin("#4FA8B8" if family in ("L3", "K1") else "#B23A6A")
    edge.color_ramp.elements[1].position = 0.02
    edge.color_ramp.elements[1].color = (0, 0, 0, 1)
    rim = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(edge.outputs["Color"], rim.inputs["Color"])
    rim.inputs["Strength"].default_value = 0.0
    nt.links.new(lw.outputs["Facing"], edge.inputs["Fac"])
    add2 = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(emit.outputs["Emission"], add2.inputs[0])
    nt.links.new(rim.outputs["Emission"], add2.inputs[1])
    nt.links.new(add2.outputs["Shader"], out.inputs["Surface"])
    return m


def emitter_material(name: str, color, strength: float):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = 0.8
    bsdf.inputs["Emission Color"].default_value = color
    bsdf.inputs["Emission Strength"].default_value = strength
    return m


def screen_material(name: str, hue, alt):
    """A screen field: scanlines over a slow tone, no baked texture."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])

    def wave(freq, source, ramp_pos, low_color):
        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = freq
        sin = nt.nodes.new("ShaderNodeMath")
        sin.operation = "SINE"
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.interpolation = "CONSTANT"
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = low_color
        ramp.color_ramp.elements[1].position = ramp_pos
        ramp.color_ramp.elements[1].color = hue
        nt.links.new(source, mul.inputs[0])
        nt.links.new(mul.outputs["Value"], sin.inputs[0])
        nt.links.new(sin.outputs["Value"], ramp.inputs["Fac"])
        return ramp

    scan = wave(11.0, sep.outputs["Z"], 0.30, alt)
    tone = nt.nodes.new("ShaderNodeMath")
    tone.operation = "MULTIPLY"
    tone.inputs[1].default_value = 0.085
    sin2 = nt.nodes.new("ShaderNodeMath")
    sin2.operation = "SINE"
    scale = nt.nodes.new("ShaderNodeMath")
    scale.operation = "MULTIPLY_ADD"
    scale.inputs[1].default_value = 0.24
    scale.inputs[2].default_value = 0.72
    mul = nt.nodes.new("ShaderNodeMixRGB")
    mul.blend_type = "MULTIPLY"
    mul.inputs["Fac"].default_value = 1.0
    nt.links.new(scan.outputs["Color"], mul.inputs["Color1"])
    nt.links.new(sep.outputs["Z"], tone.inputs[0])
    nt.links.new(tone.outputs["Value"], sin2.inputs[0])
    nt.links.new(sin2.outputs["Value"], scale.inputs[0])
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(scale.outputs["Value"], comb.inputs["X"])
    nt.links.new(scale.outputs["Value"], comb.inputs["Y"])
    nt.links.new(scale.outputs["Value"], comb.inputs["Z"])
    nt.links.new(comb.outputs["Vector"], mul.inputs["Color2"])
    nt.links.new(mul.outputs["Color"], emit.inputs["Color"])
    emit.inputs["Strength"].default_value = 0.85
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return m


def world_sky():
    w = bpy.data.worlds.new("night")
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Generated"], sep.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -1.0
    mr.inputs["From Max"].default_value = 1.0
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = lin("#020308")
    cr.elements[1].position = 0.4935
    cr.elements[1].color = lin("#3B1B3F")
    e = cr.elements.new(0.4960)
    e.color = lin("#7A4A28")
    e = cr.elements.new(0.4990)
    e.color = lin("#54275A")
    e = cr.elements.new(0.512)
    e.color = lin("#2A1D4C")
    e = cr.elements.new(0.56)
    e.color = lin("#1A1233")
    e = cr.elements.new(0.72)
    e.color = lin("#141029")
    e = cr.elements.new(1.0)
    e.color = lin("#05060F")
    nt.links.new(mr.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def tower_mesh(solid):
    verts = solid.verts
    mesh = bpy.data.meshes.new(hero_vocaview.SLUG)
    mesh.from_pydata(verts, [], solid.faces)

    mats = {
        "L3": step_material("L3 plum", "L3"),
        "L4": step_material("L4 indigo", "L4"),
        "LIT": emitter_material("LIT sodium", lin(NEON["sodium"]), 2.6),
        "RED": emitter_material("RED marker", lin(NEON["magenta"]), 3.4),
        "cyan": screen_material("SC cyan", lin(mix(NEON["cyan"], NEON["paper"], 0.28)), (0.03, 0.10, 0.12, 1)),
        "magenta": screen_material("SC magenta", lin(mix(NEON["magenta"], NEON["paper"], 0.22)), (0.10, 0.02, 0.05, 1)),
        "acid": screen_material("SC acid", lin(mix(NEON["acid"], NEON["paper"], 0.28)), (0.10, 0.09, 0.02, 1)),
    }
    midx = {name: i for i, name in enumerate(mats)}
    for m in mats.values():
        mesh.materials.append(m)

    mat_index = [midx[kit.SLOTS[slot]] for slot in solid.mats]
    for start, end, hue in solid.screens:
        for i in range(start, end):
            mat_index[i] = midx[hue if hue in ("cyan", "magenta", "acid") else "cyan"]
    mesh.polygons.foreach_set("material_index", mat_index)
    for p in mesh.polygons:
        p.use_smooth = False
    mesh.update()
    ob = bpy.data.objects.new(hero_vocaview.SLUG, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def city(rng_seed=11):
    rng = random.Random(rng_seed)
    dark = step_material("ctx mass", "K1")
    dark2 = step_material("ctx mass 2", "L4")
    lit = emitter_material("ctx window", lin(NEON["sodium"]), 1.6)
    for i in range(26):
        ang = math.radians(8 + i * 13.8 + rng.uniform(-4, 4))
        r = rng.uniform(900, 2400)
        x, y = r * math.cos(ang), r * math.sin(ang)
        if (x - 490) ** 2 + (y + 740) ** 2 < 620 ** 2:
            continue
        w = rng.uniform(26, 74)
        h = rng.uniform(26, 128)
        bpy.ops.mesh.primitive_cube_add(size=1)
        ob = bpy.context.object
        ob.scale = (w, w * rng.uniform(0.55, 1.15), h)
        ob.location = (x, y, h / 2)
        ob.rotation_euler = (0, 0, rng.uniform(0, 3.14))
        ob.data.materials.append(dark if rng.random() < 0.6 else dark2)
        for _ in range(rng.randint(2, 5)):
            zz = rng.uniform(4, h - 3)
            off = rng.uniform(-0.44, 0.44)
            bpy.ops.mesh.primitive_cube_add(size=1)
            band = bpy.context.object
            band.scale = (w * rng.uniform(0.04, 0.13), 0.7, rng.uniform(0.7, 2.4))
            band.location = (x + off * w, y - 0.5 * w * rng.uniform(0.55, 1.1), zz)
            band.rotation_euler = (0, 0, ob.rotation_euler.z)
            band.data.materials.append(lit)


def ground():
    bpy.ops.mesh.primitive_plane_add(size=5200, location=(0, 0, 0))
    ob = bpy.context.object
    ob.data.materials.append(step_material("ground", "K1"))

    lamp = emitter_material("lamp head", lin(NEON["sodium"]), 3.0)
    pool = emitter_material("lamp pool", lin("#3A2A14"), 0.35)
    post = step_material("lamp post", "K1")
    for i in range(6):
        ang = math.radians(-52 + i * 21)
        r = 46 + (i % 2) * 12
        x, y = r * math.cos(ang), r * math.sin(ang)
        bpy.ops.mesh.primitive_cube_add(size=1)
        pole = bpy.context.object
        pole.scale = (0.5, 0.5, 9.0)
        pole.location = (x, y, 4.5)
        pole.data.materials.append(post)
        bpy.ops.mesh.primitive_cube_add(size=1)
        head = bpy.context.object
        head.scale = (2.6, 1.2, 0.6)
        head.location = (x, y, 9.2)
        head.data.materials.append(lamp)
        bpy.ops.mesh.primitive_circle_add(vertices=24, radius=4.6, fill_type="NGON", location=(x, y, 0.05))
        disc = bpy.context.object
        disc.scale = (1.0, 1.9, 1.0)
        disc.data.materials.append(pool)

    # A few sodium streaks on the wet floor, so the base sits on a street.
    lit = emitter_material("street light", lin(NEON["sodium"]), 2.0)
    rng = random.Random(5)
    for i in range(9):
        ang = math.radians(rng.uniform(0, 360))
        r = rng.uniform(45, 260)
        bpy.ops.mesh.primitive_cube_add(size=1)
        streak = bpy.context.object
        streak.scale = (rng.uniform(6, 18), rng.uniform(0.5, 1.1), 0.12)
        streak.location = (r * math.cos(ang), r * math.sin(ang), 0.06)
        streak.rotation_euler = (0, 0, ang + rng.uniform(-0.3, 0.3))
        streak.data.materials.append(lit)


def haze(density=0.00055):
    bpy.ops.mesh.primitive_cube_add(size=1)
    ob = bpy.context.object
    ob.scale = (5200, 5200, 1400)
    ob.location = (0, 0, 690)
    m = bpy.data.materials.new("haze")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    vol = nt.nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Color"].default_value = lin("#2A1D4C")
    vol.inputs["Density"].default_value = density
    vol.inputs["Anisotropy"].default_value = 0.4
    nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])
    ob.data.materials.append(m)


def camera(loc, target, lens):
    cam = bpy.data.cameras.new("cam")
    cam.lens = lens
    cam.sensor_width = 36
    cam.clip_start = 0.8
    cam.clip_end = 9000.0
    ob = bpy.data.objects.new("cam", cam)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.scene.camera = ob
    return ob


SHOTS = {
    "whole": ((470.0, -712.0, 132.0), (0.0, 0.0, 152.0), 60.0),
    "crown": ((250.0, -350.0, 276.0), (0.0, 0.0, 266.0), 80.0),
    "base": ((54.0, -116.0, 3.0), (0.0, 0.0, 40.0), 32.0),
}


def freestyle(ink_color, rim_color, scale=1.6):
    sc = bpy.context.scene
    sc.render.use_freestyle = True
    sc.render.line_thickness_mode = "ABSOLUTE"
    vl = bpy.context.view_layer
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    fs.crease_angle = math.radians(134)
    while len(fs.linesets):
        fs.linesets.remove(fs.linesets[0])

    quiet = bpy.data.collections.new("noline")
    sc.collection.children.link(quiet)
    for ob in bpy.data.objects:
        if ob.type == "MESH" and not ob.name.startswith(hero_vocaview.SLUG):
            for c in list(ob.users_collection):
                c.objects.unlink(ob)
            quiet.objects.link(ob)

    rim = fs.linesets.new("rim")
    rim.select_silhouette = False
    rim.select_border = False
    rim.select_contour = False
    rim.select_crease = False
    rim.select_external_contour = True
    rim.linestyle.color = rim_color[:3]
    rim.linestyle.thickness = 1.1 * scale
    rim.select_by_collection = True
    rim.collection = quiet
    rim.collection_negation = "EXCLUSIVE"

    edge = fs.linesets.new("edge")
    edge.select_silhouette = False
    edge.select_border = False
    edge.select_contour = False
    edge.select_crease = True
    edge.linestyle.color = ink_color[:3]
    edge.linestyle.thickness = 1.05 * scale
    edge.select_by_collection = True
    edge.collection = quiet
    edge.collection_negation = "EXCLUSIVE"


def main():
    opts = kit.options()
    out_dir = opts.get("out", "renders/MEMS-8")
    if not os.path.isabs(out_dir):
        out_dir = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", out_dir))
    shots = list(SHOTS) if opts.get("shot", "all") == "all" else [opts["shot"]]
    w, h = (int(v) for v in opts.get("size", "1440x900").split("x"))
    ink = opts.get("ink", "1") not in ("0", "false", "no")

    clear()
    solid = hero_vocaview.build(hero_vocaview.SPEC)
    tower_mesh(solid)
    ground()
    city()
    world_sky()

    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.render.resolution_x = w
    sc.render.resolution_y = h
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    try:
        sc.eevee.taa_render_samples = int(opts.get("samples", "32"))
        sc.eevee.use_raytracing = True
        sc.eevee.ray_tracing_options.resolution_scale = "2"
    except Exception as exc:  # noqa: BLE001
        print("eevee setting skipped:", exc)

    if ink:
        freestyle(INK, lin(mix(NEON["cyan"], "#0B2E33", 0.4)), max(1.0, w / 900.0))

    bpy.context.view_layer.use_pass_mist = True
    sc.world.mist_settings.start = 150.0
    sc.world.mist_settings.depth = 2800.0
    sc.world.mist_settings.falloff = 'LINEAR'

    sc.use_nodes = True
    nt = sc.node_tree
    nt.nodes.clear()
    rl = nt.nodes.new("CompositorNodeRLayers")
    glare = nt.nodes.new("CompositorNodeGlare")
    glare.glare_type = "FOG_GLOW"
    glare.quality = "HIGH"
    glare.size = 6
    try:
        glare.inputs["Threshold"].default_value = 0.95
        glare.inputs["Size"].default_value = 6
        glare.inputs["Strength"].default_value = 0.3
    except Exception as exc:  # noqa: BLE001
        print("glare setting skipped:", exc)
    mist = nt.nodes.new("CompositorNodeMapRange")
    mist.inputs["From Min"].default_value = 0.0
    mist.inputs["From Max"].default_value = 1.0
    mist.inputs["To Min"].default_value = 0.0
    mist.inputs["To Max"].default_value = 0.5
    haze = nt.nodes.new("CompositorNodeMixRGB")
    haze.blend_type = "MIX"
    haze.inputs[2].default_value = lin("#2A1D4C")
    nt.links.new(rl.outputs["Mist"], mist.inputs["Value"])
    nt.links.new(mist.outputs["Value"], haze.inputs["Fac"])
    nt.links.new(rl.outputs["Image"], haze.inputs[1])
    nt.links.new(haze.outputs[0], glare.inputs["Image"])
    comp = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(glare.outputs["Image"], comp.inputs["Image"])

    os.makedirs(out_dir, exist_ok=True)
    for name in shots:
        loc, target, lens = SHOTS[name]
        camera(loc, target, lens)
        sc.render.filepath = os.path.join(out_dir, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        print("SHOT", name, sc.render.filepath)


if __name__ == "__main__":
    main()
