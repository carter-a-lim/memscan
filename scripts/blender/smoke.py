"""Smoke test: does this Blender emit a GLB we can load?

Run from the repo root:
  "C:/Users/carte/.capy/work/blender/blender-4.5.9-windows-x64/blender.exe" \
    -b --factory-startup --python scripts/blender/smoke.py

Writes a cube to ~/.capy/work/blender/smoke.glb and prints its bytes, so the
toolchain is proven before a single tower is authored.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

OUT = os.path.join(os.path.expanduser("~"), ".capy", "work", "blender", "smoke.glb")


def main() -> None:
    solid = kit.Solid()
    solid.box((0.0, 0.0, 1.0), (2.0, 2.0, 2.0), "L4")
    solid.box((0.0, 0.0, 2.6), (0.6, 0.6, 1.2), "LIT")
    print("kit", kit.FLOOR, kit.BAY, "blender", __import__("bpy").app.version_string)
    print("counts", solid.counts())
    print("built", kit.finish(solid, OUT, "smoke"))


main()
