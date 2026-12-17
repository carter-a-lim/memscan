"""The decoded instance cloud on /trace, in the frame it was decoded in.

Two layers used to be wrong for the same reason: `ncz-layer.py` placed the boxes
with one transform and the page then applied a second one on top of the result, so
no dial on /trace could express the placement, and the excerpt it read was clipped
to a rectangle measured under whichever constants happened to be in the file.

This script emits the other shape entirely: every box that lands inside the map's
own block extent, in **their** coordinates — metres, x/y, the box's own yaw — with
the placement constants travelling beside it as data. The page does the placing,
once, with whichever transform the A/B switch selects. One transform, one place.

The instance tables are CDPR-derived: the output lives in git-ignored
`public/trace/`, is never committed and never ships.
"""
import json
import os
import sys

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import ncz_transform as X  # noqa: E402

INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
OUT = os.path.join(ROOT, "public", "trace", "ncz-decoded.json")

MIN_AREA = 120.0   # m2: below this they are street furniture, not buildings
MIN_HEIGHT = 6.0   # m

doc = json.load(open(INST, encoding="utf-8"))
mp = json.load(open(MAP, encoding="utf-8"))

allp = np.array([p for b in mp["blocks"] for p in b["poly"]])
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)
pad = 0.05 * max(x1 - x0, z1 - z0)
x0, z0, x1, z1 = x0 - pad, z0 - pad, x1 + pad, z1 + pad

park = None
for a in mp["areas"]:
    if a["k"] == "park":
        p = np.array(a["p"])
        park = (float(p[:, 0].mean()), float(p[:, 1].mean()))
if park is None:
    park = (0.0, 0.0)

rows = []
names = []
kept_names = {}
for name, d in doc.items():
    if name not in names:
        names.append(name)
    for b in d["instances"]:
        w, dd, h = b["w"], b["d"], b["h"]
        if w * dd < MIN_AREA or h < MIN_HEIGHT:
            continue
        px, pz = X.place(b["x"], b["y"])
        if not (x0 <= px <= x1 and z0 <= pz <= z1):
            continue
        kept_names[name] = kept_names.get(name, 0) + 1
        rows.append([round(float(b["x"]), 1), round(float(b["y"]), 1),
                     round(float(w), 1), round(float(dd), 1), round(float(h), 1),
                     round(float(b["yaw"]), 1), names.index(name)])

# Radial count around the park, computed the same way the page does: place the
# centre, then measure in metres. This is the check the ring cannot survive.
def radial(rows_, cx, cz):
    out = {}
    for ring_m in (200, 400, 600):
        r = ring_m / X.SCALE if False else None  # metres of instance space == map metres / SCALE
        n = 0
        for x, y, _, _, _, _, _ in rows_:
            px, pz = X.place(x, y)
            if np.hypot(px - cx, pz - cz) * 1.18 <= ring_m:
                n += 1
        out[ring_m] = n
    return out


full = []
for name, d in doc.items():
    for b in d["instances"]:
        if b["w"] * b["d"] < MIN_AREA or b["h"] < MIN_HEIGHT:
            continue
        full.append([b["x"], b["y"], b["w"], b["d"], b["h"], b["yaw"], 0])

rad_all = radial(full, park[0], park[1])

payload = {
    "source": "decoded building boxes from Night City Zoning's per-district instance tables, kept in their own frame",
    "generated": mp["generated"],
    "count": len(rows),
    "count_all": len(full),
    "keep_rule": "area >= %.0f m2 and height >= %.0f m, and the box's placed centre inside the map's block extent plus %.0f units"
                 % (MIN_AREA, MIN_HEIGHT, pad),
    "districts": names,
    "frame": {"rot": X.ROTATION_DEG, "scale": X.SCALE, "dx": X.DX, "dz": X.DZ,
              "flip_x": bool(X.FLIP_X), "flip_z": bool(X.FLIP_Z),
              "units_per_metre": 1.18},
    "park": [round(park[0], 2), round(park[1], 2)],
    "radial_full": rad_all,
    "radial_kept": radial(rows, park[0], park[1]),
    "note": "x and y are their metres, yaw their degrees; the page places them once, with the selected transform",
    "instances": rows,
}


# ---- the district's own outline -------------------------------------------------
# The map's district polygons are the navigator's names (Charter Hill, Japantown),
# which are not the instance table's district keys, so the boundary drawn on the
# page is derived from the boxes themselves: a 250 m grid over City Center's box
# centres, and every grid edge where an occupied cell meets an empty one. It is an
# outline of what is actually drawn, which is what a boundary is for here.
CELL_M = 250.0
CITY_CENTER = names.index("city_center") if "city_center" in names else 0
cells = set()
for x, y, w, d, h, yaw, di in rows:
    if di == CITY_CENTER:
        cells.add((int(np.floor(x / CELL_M)), int(np.floor(y / CELL_M))))
edges = []
for cx, cy in cells:
    x0c, y0c = cx * CELL_M, cy * CELL_M
    x1c, y1c = x0c + CELL_M, y0c + CELL_M
    if (cx, cy + 1) not in cells:
        edges.append([[x0c, y0c], [x1c, y0c]])
    if (cx, cy - 1) not in cells:
        edges.append([[x0c, y1c], [x1c, y1c]])
    if (cx + 1, cy) not in cells:
        edges.append([[x1c, y0c], [x1c, y1c]])
    if (cx - 1, cy) not in cells:
        edges.append([[x0c, y0c], [x0c, y1c]])

payload["district_outline"] = edges
payload["district_outline_note"] = ("union outline of %s, derived from its own box centres on a %.0f m grid"
                                   % (names[CITY_CENTER], CELL_M))
print("  district outline: %s, %d cells, %d edges" % (names[CITY_CENTER], len(cells), len(edges)))

with open(OUT, "w", encoding="utf-8") as fh:
    json.dump(payload, fh, separators=(",", ":"))

print("decoded boxes in their frame: %d written, %d before the window" % (len(rows), len(full)))
print("  per district: %s" % ", ".join("%s %d" % (k, v) for k, v in kept_names.items()))
print("  file %.0f KB" % (os.path.getsize(OUT) / 1024))
print("  radial, full set around the park (%.1f, %.1f): %s" % (park[0], park[1],
      ", ".join("%d m %d" % (k, v) for k, v in rad_all.items())))
print("  radial, kept set: %s" % ", ".join("%d m %d" % (k, v) for k, v in payload["radial_kept"].items()))
