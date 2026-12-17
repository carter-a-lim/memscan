"""Extract the buildings the export draws, instead of generating lots.

The export paints buildings in two fills — beige `217,208,201` and grey
`184,184,184` — and it uses the same beige for a handful of district-sized
land-use areas. They are separated by size and vertex count, and the split is
reported rather than assumed. Both exports are read (v1 at 2.4235 m per unit,
v2 at 4.0661) because they cover overlapping ground at different zooms; a
building drawn in both is kept once, matched by centroid.

Output: public/trace/ncn-buildings.json (git-ignored, served by /trace)
        ref/ncn-cache/buildings-overlay.png (the proof render)
"""
import json
import os
import subprocess
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import ConvexHull, cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REF = os.path.join(ROOT, "ref")
CACHE = os.path.join(REF, "ncn-cache")
WORK = os.path.join(os.environ.get("TEMP", "/tmp"), "ncn-buildings")
os.makedirs(WORK, exist_ok=True)
NS = "{http://www.w3.org/2000/svg}"
M_PER_UNIT = 1.18

src = open(os.path.join(ROOT, "scripts", "ncn-map-export.py")).read()
ns = {"__name__": "ncnmap"}
exec(compile(src.split("def main()")[0].replace(
    'ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))',
    'ROOT = %r' % ROOT), "ncnmap", "exec"), ns)
parse_d, rgb, min_rect = ns["parse_d"], ns["rgb"], ns["min_rect"]

BUILDING_FILLS = {(217, 208, 201), (184, 184, 184)}

# the two exports, each registered to the same park centre independently
EXPORTS = [
    {"file": "ncn-map.svg", "S": 2.4235, "view": (698, 961), "park": (497.1, 469.5)},
    {"file": "ncn-map-v2.svg", "S": 4.0661, "view": (416, 573), "park": (215.8, 315.8)},
]
PARK_M = (60.5, -10.2)  # the API's Memorial Park centroid, metres


def load(path):
    root = ET.parse(path).getroot()
    out = []

    def walk(node, glyph, in_defs=False):
        for ch in node:
            tag = ch.tag.replace(NS, "")
            a = ch.attrib
            gid = a.get("id", "")
            g = glyph or gid.startswith("glyph")
            painted = gid.startswith("source-") or gid.startswith("compositing-group-")
            if tag == "defs":
                walk(ch, glyph, True)
            elif tag == "g" and (not in_defs or painted):
                walk(ch, g, in_defs)
            elif tag == "path" and not g and "d" in a:
                fill = rgb(a.get("fill"))
                if fill in BUILDING_FILLS:
                    subs = parse_d(a["d"])
                    if subs:
                        out.append({"fill": fill, "subs": subs})

    walk(root, False)
    return out


def poly_area(p):
    p = np.asarray(p, float)
    x, y = p[:, 0], p[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


candidates = []
tally = []
for ex in EXPORTS:
    path = os.path.join(REF, ex["file"])
    if not os.path.exists(path):
        continue
    S = ex["S"]
    tx = PARK_M[0] - S * ex["park"][0]
    tz = PARK_M[1] - S * ex["park"][1]
    polys = [s for p in load(path) for s in p["subs"] if len(s) >= 3]
    areas = np.array([poly_area(p) * S * S for p in polys])
    kept = 0
    for p, a_m2 in zip(polys, areas):
        if a_m2 < 100 or a_m2 > 20000:
            continue
        q = np.asarray(p, float)
        x = S * q[:, 0] + tx
        z = S * q[:, 1] + tz
        candidates.append({"src": ex["file"], "m2": float(a_m2), "m": np.column_stack([x, z]),
                           "verts": len(p)})
        kept += 1
    tally.append({"export": ex["file"], "scale": S, "fill_polygons": len(polys),
                  "area_m2_median": float(np.median(areas)), "kept": kept,
                  "dropped_large": int(((areas > 20000)).sum()), "dropped_small": int((areas < 100).sum()),
                  "largest_m2": float(areas.max())})
print("per export:")
for t in tally:
    print("  %-16s scale %.4f  fill polys %3d  kept %3d  dropped %d large / %d small  largest %.0f m2"
          % (t["export"], t["scale"], t["fill_polygons"], t["kept"], t["dropped_large"], t["dropped_small"], t["largest_m2"]))

# ---- dedupe across exports: same building drawn at two zooms ----------------
cands = sorted(candidates, key=lambda c: -c["m2"])
kept = []
for c in cands:
    cen = c["m"].mean(axis=0)
    dup = False
    for k in kept:
        if k["src"] == c["src"]:
            continue
        if np.hypot(*(cen - k["cen"])) < 25 and abs(c["m2"] - k["m2"]) < 0.25 * max(c["m2"], k["m2"]):
            dup = True
            break
    if not dup:
        c["cen"] = cen
        kept.append(c)
print("\nbuildings after cross-export dedupe: %d (from %d candidates)" % (len(kept), len(candidates)))

# ---- rectify each footprint to itself --------------------------------------
rows = []
for c in kept:
    w, h, ang, rect_a = min_rect(c["m"])
    fill = c["m2"] / rect_a if rect_a else 0.0
    a = np.radians(ang)
    ca, sa = np.cos(a), np.sin(a)
    cen = c["m"].mean(axis=0)
    half_w, half_d = w / 2, h / 2
    corners = np.array([[cen[0] + px * ca - pz * sa, cen[1] + px * sa + pz * ca]
                        for px, pz in [(-half_w, -half_d), (half_w, -half_d), (half_w, half_d), (-half_w, half_d)]])
    cp = [[cen[0] + (px - cen[0]) * ca - (pz - cen[1]) * sa, cen[1] + (px - cen[0]) * sa + (pz - cen[1]) * ca] for px, pz in c["m"]]
    rows.append({"src": c["src"], "area_m2": round(c["m2"]), "verts": c["verts"],
                 "c": [round(float(cen[0]), 1), round(float(cen[1]), 1)],
                 "w": round(float(w), 1), "d": round(float(h), 1), "ry": round(float(ang), 2),
                 "rect_fill": round(float(fill), 3),
                 "corners": [[round(float(x), 1), round(float(z), 1)] for x, z in corners],
                 "poly": [[round(float(x), 1), round(float(z), 1)] for x, z in cp]})

fills = np.array([r["rect_fill"] for r in rows])
areas = np.array([r["area_m2"] for r in rows])
print("rect fill: median %.3f  p10 %.3f  share >= 0.90: %.0f %%  share < 0.80 (compound candidates): %.0f %%"
      % (np.median(fills), np.percentile(fills, 10), 100 * (fills >= 0.90).mean(), 100 * (fills < 0.80).mean()))
print("area m2: median %.0f  p10 %.0f  p90 %.0f  max %.0f  sum %.0f" % (
    np.median(areas), np.percentile(areas, 10), np.percentile(areas, 90), areas.max(), areas.sum()))

# ---- which block each building stands in -----------------------------------
mp = json.load(open(os.path.join(ROOT, "public", "trace", "ncn-map.json")))
blocks = mp["blocks"]


def inside(pt, poly):
    x, y = pt
    hit = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            if x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                hit = not hit
    return hit


per_block = {}
for r in rows:
    for b in blocks:
        if inside(r["c"], b["poly"]):
            r["block"] = b["id"]
            per_block.setdefault(b["id"], []).append(r)
            break
orphans = [r for r in rows if "block" not in r]
print("\nin blocks %d buildings across %d blocks; outside any block: %d" % (
    len(rows) - len(orphans), len(per_block), len(orphans)))
empty = [b["id"] for b in blocks if b["id"] not in per_block]
print("blocks the map gives no buildings at all: %d of %d (%.0f %% of block area) — these stay empty"
      % (len(empty), len(blocks), 100 * sum(b["area"] for b in blocks if b["id"] in empty) / sum(b["area"] for b in blocks)))
print("buildings per block: median %.1f  p90 %.1f  max %d" % (
    np.median([len(v) for v in per_block.values()]), np.percentile([len(v) for v in per_block.values()], 90),
    max(len(v) for v in per_block.values())))

# ---- heights: area and distance from the park -------------------------------
hs = []
for r in rows:
    d_park = float(np.hypot(r["c"][0], r["c"][1])) * M_PER_UNIT
    foot = r["area_m2"]
    h = 18.0 + 0.055 * np.sqrt(foot) * 4 + 120.0 * np.exp(-(d_park / 620.0) ** 2)
    hs.append(float(h))
hs = np.array(hs)
for r, h in zip(rows, hs):
    r["height"] = round(float(h), 1)
print("heights m: median %.0f  p90 %.0f  max %.0f" % (np.median(hs), np.percentile(hs, 90), hs.max()))

# ---- proof overlay: the extracted set in one colour over his export ---------
def overlay(name, S, park, out_png, k=2):
    img = Image.open(os.path.join(WORK, "full_%s.png" % name))
    d = ImageDraw.Draw(img, "RGBA")
    tx = PARK_M[0] - S * park[0]
    tz = PARK_M[1] - S * park[1]
    sel = [r for r in rows if r["src"] == name]
    for r in sel:
        pts = [((x - tx) / S * k, (z - tz) / S * k) for x, z in r["poly"]]
        d.polygon(pts, fill=(255, 0, 128, 90), outline=(255, 0, 128, 255))
    img.save(out_png)
    return len(sel)


for ex in EXPORTS:
    name = ex["file"]
    png = os.path.join(WORK, "full_%s.png" % name)
    if not os.path.exists(png):
        subprocess.run(["node", os.path.join(ROOT, "scripts", "ncn-raster.mjs"),
                        os.path.join(REF, name), png, "2", str(ex["view"][0]), str(ex["view"][1])],
                       check=True, cwd=ROOT)
    out = os.path.join(CACHE, "buildings-overlay-%s.png" % ("v1" if name.endswith("map.svg") else "v2"))
    n = overlay(name, ex["S"], ex["park"], out)
    print("overlay %s: %d buildings drawn -> %s" % (name, n, out))

json.dump({"source": "buildings extracted from the fills of the city-map export",
           "generated": mp["generated"],
           "units": {"metresPerUnit": M_PER_UNIT},
           "extent": mp["extent"],
           "tally": tally,
           "stats": {"count": len(rows), "empty_blocks": len(empty), "blocks": len(blocks),
                     "rect_fill_median": float(np.median(fills)),
                     "share_rect_090": float((fills >= 0.90).mean()),
                     "height_m": {"median": float(np.median(hs)), "p90": float(np.percentile(hs, 90)),
                                  "max": float(hs.max())}},
           "buildings": rows},
          open(os.path.join(ROOT, "public", "trace", "ncn-buildings.json"), "w", encoding="utf-8"),
          separators=(",", ":"))
print("\nwrote ncn-buildings.json: %d buildings" % len(rows))
