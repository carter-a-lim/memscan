"""Register Night City Zoning's instance cloud onto our map's own frame.

Their _data.dds carries one box per building in CET world metres. Our frame is the
one Memorial Park's centroid fixes, in metres east/south of it. Nothing documents a
link between the two, so it is fitted here against the footprints the map itself
draws: a similarity (scale, rotation, translation) that puts their buildings on
ours. The fit is then tested against the 28 footprints the SVG export draws, which
took no part in it.

Output: ref/nczoning/registration.json (git-ignored, local only)
"""
import json
import os

import numpy as np
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
API = os.path.join(ROOT, "ref", "ncn-cache", "map.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "registration.json")

MPD, COSL = 111320.0, np.cos(np.radians(-0.00078))
LAT0, LON0 = -0.00078, -0.01335


def to_m(lon, lat):
    return ((lon - LON0) * MPD * COSL, -(lat - LAT0) * MPD)


doc = json.load(open(INST, encoding="utf-8"))
api = json.load(open(API, encoding="utf-8"))
nodes = {e["id"]: (e["lon"], e["lat"]) for e in api["elements"] if e["type"] == "node"}

src = []
for name, d in doc.items():
    for b in d["instances"]:
        src.append((b["x"], b["y"]))
src = np.array(src)
print("decoded instances: %d over %d districts" % (len(src), len(doc)))

tgt = []
for w in api["elements"]:
    if w["type"] != "way" or not w.get("tags", {}).get("building"):
        continue
    p = np.array([to_m(*nodes[n]) for n in w.get("nodes", []) if n in nodes])
    if len(p) >= 4:
        tgt.append(p.mean(axis=0))
tgt = np.array(tgt)
print("map footprints: %d" % len(tgt))

# coarse pass: rotation about each set's own centroid, scale from bbox extent
cs, ct = src.mean(axis=0), tgt.mean(axis=0)
ss, st = src - cs, tgt - ct
scale0 = float(np.hypot(*np.percentile(st, 90, axis=0)) / np.hypot(*np.percentile(ss, 90, axis=0)))
tree_t = cKDTree(tgt)
best = None
for deg in np.arange(0, 360, 1.0):
    a = np.radians(deg)
    rot = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    p = (ss @ rot.T) * scale0 + ct
    d, _ = tree_t.query(p)
    score = float(np.median(d))
    if best is None or score < best[0]:
        best = (score, deg, scale0)
print("coarse: rotation %.0f deg, scale %.4f, median offset %.1f m" % (best[1], best[2], best[0]))

# refine: scale, rotation and translation against the nearest target, three passes
deg, scale = best[1], best[2]
for it in range(6):
    a = np.radians(deg)
    rot = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    p = (ss @ rot.T) * scale + ct
    d, idx = tree_t.query(p)
    keep = d < np.percentile(d, 25)
    # similarity from matched pairs (Umeyama without reflection)
    A, B = ss[keep], tgt[idx[keep]] - ct
    num = float(np.sum(A[:, 0] * B[:, 1] - A[:, 1] * B[:, 0]))
    den = float(np.sum(A[:, 0] * B[:, 0] + A[:, 1] * B[:, 1]))
    deg = float(np.degrees(np.arctan2(num, den)))
    a = np.radians(deg)
    rot = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    A2 = A @ rot.T
    scale = float(np.sum(A2 * B) / np.sum(A2 * A2))
    p = (ss @ rot.T) * scale + ct
    d, _ = tree_t.query(p)
    ct = ct + np.median(tgt[tree_t.query(p)[1]] - p, axis=0)
    print("  refine %d: rotation %.2f deg scale %.4f  median %.2f m  p90 %.2f m"
          % (it + 1, deg, scale, np.median(d), np.percentile(d, 90)))

a = np.radians(deg)
rot = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
# world = (src - cs) @ rot.T * scale + ct
out = {"rotation_deg": deg, "scale": scale, "centre_src": cs.tolist(), "centre_tgt": ct.tolist(),
       "note": "world_xy = (cet_xy - centre_src) @ R(rotation).T * scale + centre_tgt"}
json.dump(out, open(OUT, "w", encoding="utf-8"), indent=1)
print("\nwrote %s" % OUT)


def place(xy):
    return (np.asarray(xy) - cs) @ rot.T * scale + ct


# ---- their cloud against our map, inside the window -------------------------
m = json.load(open(os.path.join(ROOT, "public", "trace", "ncn-map.json"), encoding="utf-8"))
blocks = m["blocks"]
allp = np.array([p for b in blocks for p in b["poly"]])
x0, z0, x1, z1 = allp.min(axis=0), allp.max(axis=0), None, None
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)
placed = place(src)
inwin = placed[(placed[:, 0] >= x0) & (placed[:, 0] <= x1) & (placed[:, 1] >= z0) & (placed[:, 1] <= z1)]
print("\ninstances inside the block extent (%.0f x %.0f m): %d" % (x1 - x0, z1 - z0, len(inwin)))

# which of our cells now hold one
from matplotlib.path import Path

paths = [(b["id"], Path(b["poly"])) for b in blocks]
counts = {bid: 0 for bid, _ in paths}
for x, z in inwin:
    for bid, pa in paths:
        if pa.contains_point((x, z)):
            counts[bid] += 1
            break
have = sum(1 for c in counts.values() if c)
print("cells with at least one decoded instance: %d of %d (%.0f %%)" % (have, len(blocks), 100 * have / len(blocks)))

# footprints and heights
foot = np.array([(b["w"], b["d"]) for b in doc["city_center"]["instances"]])
print("instance footprint (city_center): median %.1f x %.1f m, p90 %.1f x %.1f, max %.0f x %.0f"
      % (np.median(foot[:, 0]), np.median(foot[:, 1]), np.percentile(foot[:, 0], 90),
         np.percentile(foot[:, 1], 90), foot[:, 0].max(), foot[:, 1].max()))
hs = np.array([b["h"] for d in doc.values() for b in d["instances"]])
print("instance height: median %.1f m, p90 %.1f, max %.1f" % (np.median(hs), np.percentile(hs, 90), hs.max()))

# ---- the cross-check: our drawn footprints against their nearest instance --
drawn = json.load(open(os.path.join(ROOT, "public", "trace", "ncn-buildings.json"), encoding="utf-8"))
tree_all = cKDTree(placed)
offs = []
for b in drawn["buildings"]:
    c = np.array(b["c"])
    d, _ = tree_all.query(c)
    offs.append(d)
offs = np.array(offs)
print("\ndrawn footprint -> nearest decoded instance: median %.1f m, p90 %.1f m (n %d)"
      % (np.median(offs), np.percentile(offs, 90), len(offs)))
