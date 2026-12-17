"""Put Night City Zoning's decoded building instances in our frame, and draw them.

Two outputs, both local only:

  public/trace/ncz-decoded.json   what the `Decoded` layer on /trace reads
  renders/MEMS-31/decoded-topdown.png  a flat top-down of the same set, for the eye

The instance tables are CDPR-derived and stay in `ref/`, git-ignored. Everything
written here is our own rectangle table: placement, footprint and height per box.
"""
import json
import os

import numpy as np
from PIL import Image, ImageDraw
from matplotlib.path import Path

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
REG = os.path.join(ROOT, "ref", "nczoning", "registration.json")
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
OUT = os.path.join(ROOT, "public", "trace", "ncz-decoded.json")
PNG = os.path.join(ROOT, "renders", "MEMS-31", "decoded-topdown.png")

MIN_AREA = 120.0   # m2: below this they are street furniture, not buildings
MIN_HEIGHT = 6.0   # m

doc = json.load(open(INST, encoding="utf-8"))
reg = json.load(open(REG, encoding="utf-8"))
mp = json.load(open(MAP, encoding="utf-8"))

cs = np.array(reg["centre_src"])
ct = np.array(reg["centre_tgt"])
a = np.radians(reg["rotation_deg"])
R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
s = reg["scale"]

blocks = mp["blocks"]
paths = [(b["id"], Path(b["poly"])) for b in blocks]
allp = np.array([p for b in blocks for p in b["poly"]])
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)

rows = []
for name, d in doc.items():
    for b in d["instances"]:
        w, dd, h = b["w"], b["d"], b["h"]
        if w * dd < MIN_AREA or h < MIN_HEIGHT:
            continue
        x, z = (np.array([b["x"], b["y"]]) - cs) @ R.T * s + ct
        if not (x0 <= x <= x1 and z0 <= z <= z1):
            continue
        holder = None
        for bid, pa in paths:
            if pa.contains_point((x, z)):
                holder = bid
                break
        rows.append({"x": round(float(x), 1), "z": round(float(z), 1),
                     "w": round(float(w * s), 2), "d": round(float(dd * s), 2),
                     "h": round(float(h * s), 1), "ry": round(float(b["yaw"] + reg["rotation_deg"]), 1),
                     "src": name, "block": holder})

hs = np.array([r["h"] for r in rows])
areas = np.array([r["w"] * r["d"] for r in rows])
in_block = sum(1 for r in rows if r["block"])
covered = len({r["block"] for r in rows if r["block"]})

print("decoded boxes in the window: %d" % len(rows))
print("  in a street-bounded cell: %d (%.0f %%), across %d of %d cells (%.0f %%)"
      % (in_block, 100 * in_block / max(len(rows), 1), covered, len(blocks), 100 * covered / len(blocks)))
print("  footprint m2: median %.0f  p90 %.0f  max %.0f" % (np.median(areas), np.percentile(areas, 90), areas.max()))
print("  height m:     median %.1f  p90 %.1f  max %.1f" % (np.median(hs), np.percentile(hs, 90), hs.max()))

json.dump({"source": "decoded from Night City Zoning's per-district instance tables, registered to this map's frame",
           "generated": mp["generated"],
           "count": len(rows),
           "cells": covered,
           "note": "local only: CDPR-derived, never committed and never shipped",
           "instances": rows},
          open(OUT, "w", encoding="utf-8"), separators=(",", ":"))

# ---- the flat top-down, for the eye ----------------------------------------
S = 0.42  # px per unit
W, H = int((x1 - x0) * S), int((z1 - z0) * S)
img = Image.new("RGB", (W, H), (10, 12, 20))
d = ImageDraw.Draw(img, "RGBA")
for r in rows:
    t = min(1.0, r["h"] / 200.0)
    col = (int(90 + 165 * t), int(140 - 60 * t), int(200 - 150 * t), 235)
    ca, sa = np.cos(np.radians(r["ry"])), np.sin(np.radians(r["ry"]))
    hw, hd = r["w"] / 2, r["d"] / 2
    pts = [((r["x"] + px * ca - pz * sa - x0) * S, (r["z"] + px * sa + pz * ca - z0) * S)
           for px, pz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
    d.polygon(pts, fill=col)
os.makedirs(os.path.dirname(PNG), exist_ok=True)
img.save(PNG)
print("\nwrote %s (%d boxes)" % (OUT, len(rows)))
print("wrote %s (%d x %d px)" % (PNG, W, H))
