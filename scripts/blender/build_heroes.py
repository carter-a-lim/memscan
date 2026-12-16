"""Build every hero tower, in one Blender run.

  "…/blender.exe" -b --factory-startup --python scripts/blender/build_heroes.py

Each archetype module owns its parameters and its geometry; this driver exists
so a regeneration is one command, and so the sizes land in one table. Pass
`-- --only vora` to rebuild one, or `-- --set height=520` to try a taller tower
against every archetype that accepts the key.
"""

import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
MODULES = ["hero_mems", "hero_vocaview", "hero_vora", "hero_offmenu", "hero_campuscompass"]


def main() -> None:
    opts = kit.options()
    only = opts.pop("only", None)
    overrides = {}
    for key in ("height", "podium_h", "tiers", "family", "seed"):
        if key in opts:
            overrides[key] = opts[key]

    rows = []
    for name in MODULES:
        if only and only not in name:
            continue
        mod = importlib.import_module(name)
        spec = kit.resolve(mod.SPEC, overrides)
        solid = mod.build(spec)
        out = os.path.join(ROOT, "public", "models", f"{mod.SLUG}.glb")
        res = kit.finish(solid, out, mod.SLUG)
        rows.append((mod.SLUG, spec["height"], res["boxes"], res["bytes"]))

    print("slug, height_m, boxes, bytes, KiB")
    total = 0
    for slug, height, boxes, size in rows:
        total += size
        print(f"{slug}, {height}, {boxes}, {size}, {size / 1024:.1f}")
    print(f"total, , , {total}, {total / 1024:.1f}")


main()
