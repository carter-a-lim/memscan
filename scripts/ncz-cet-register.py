"""Fit our parcel table to Night City Navigator's CET world and prove the landing.

Their `registration.json` states: world = (cet - centre_src) @ R.T * scale + centre_tgt,
so the inverse puts our map-world coordinates into the CET frame their terrain and
roads are drawn in. Both frames are similarities, so the composition is one too and
can be written down exactly — no nudging.

The proof is geometric, not visual: after the map is applied, how many box centres
land on a road centreline (want ~0), what is the median distance from a box centre
to the nearest road centreline (want a small positive number: inside the block), and
how many boxes fall inside the built area at all.
"""
import json
import math
import os
import sys

import numpy as np
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REG = os.path.join(ROOT, "ref", "nczoning", "registration.json")
ROADS = os.path.join(ROOT, "ref", "nczoning", "roads-points.json")
TABLE = os.path.join(ROOT, "src", "islands", "plan", "parcels.json")

sys.path.insert(0, os.path.join(ROOT, "scripts"))
import ncz_transform as X  # noqa: E402


def reg():
    return json.load(open(REG, encoding="utf-8"))


def world_to_cet(pts):
    """Their stated registration, inverted: map world -> CET."""
    r = reg()
    th = math.radians(r["rotation_deg"])
    c, s = math.cos(th), math.sin(th)
    # world = (cet - src) @ R.T * scale + tgt, so cet = ((world - tgt) / scale) @ R + src
    p = (np.asarray(pts, dtype=float) - np.array(r["centre_tgt"])) / r["scale"]
    x = p[:, 0] * c - p[:, 1] * s
    z = p[:, 0] * s + p[:, 1] * c
    return np.column_stack([x, z]) + np.array(r["centre_src"])


def cet_to_world(pts):
    r = reg()
    th = math.radians(r["rotation_deg"])
    c, s = math.cos(th), math.sin(th)
    p = np.asarray(pts, dtype=float) - np.array(r["centre_src"])
    x = p[:, 0] * c + p[:, 1] * s
    z = -p[:, 0] * s + p[:, 1] * c
    return np.column_stack([x, z]) * r["scale"] + np.array(r["centre_tgt"])


def boxes():
    doc = json.load(open(TABLE, encoding="utf-8"))
    centre = []
    size = []
    for row in doc["parcels"]:
        pts = np.asarray(row[2], dtype=float)
        centre.append(pts.mean(axis=0))
        size.append(float(np.hypot(np.ptp(pts[:, 0]), np.ptp(pts[:, 1]))))
    return np.asarray(centre), np.asarray(size)


def road_points():
    doc = json.load(open(ROADS, encoding="utf-8"))
    nodes = doc["nodes"][0]
    # glTF stores a node matrix column-major, so reshape with order="F".
    m = np.asarray(nodes["m"], dtype=float).reshape(4, 4, order="F")
    pts = np.asarray(doc["points"], dtype=float)
    hom = np.column_stack([pts[:, :3], np.ones(len(pts))])
    out = (m @ hom.T).T
    return out[:, [0, 2]]


def main():
    centre, size = boxes()
    roads = road_points()
    tree = cKDTree(roads)
    # The shipped table is already in map-world coordinates (place() then the park
    # shift), so it goes straight into the registration without a second placement.
    world = centre

    print("boxes: %d   road vertices: %d" % (len(centre), len(roads)))
    print("road bounds  x %.0f..%.0f  z %.0f..%.0f"
          % (roads[:, 0].min(), roads[:, 0].max(), roads[:, 1].min(), roads[:, 1].max()))

    for label, pts in (("map world (Carter's dial)", world),
                       ("CET (their registration inverted)", world_to_cet(world))):
        d, _ = tree.query(pts)
        on_road = (d < 8.0).mean() * 100.0
        inside = ((pts[:, 0] > roads[:, 0].min()) & (pts[:, 0] < roads[:, 0].max())
                  & (pts[:, 1] > roads[:, 1].min()) & (pts[:, 1] < roads[:, 1].max())).mean() * 100.0
        print("\n%-36s" % label)
        print("  x %.0f..%.0f  z %.0f..%.0f" % (pts[:, 0].min(), pts[:, 0].max(), pts[:, 1].min(), pts[:, 1].max()))
        print("  box centres within 8 m of a road centreline: %.2f %%" % on_road)
        print("  median distance centre -> nearest centreline: %.1f m" % np.median(d))
        print("  boxes inside the road bounds: %.1f %%" % inside)

    cet = world_to_cet(world)
    d, _ = tree.query(cet)
    keep = d < 60.0
    print("\nafter mapping: %d of %d boxes (%.1f %%) sit within 60 m of the road network"
          % (keep.sum(), len(cet), 100.0 * keep.mean()))
    print("residual: median %.1f m, p90 %.1f m for those boxes" % (np.median(d[keep]), np.percentile(d[keep], 90)))

    np.save(os.path.join(ROOT, "public", "trace", "boxes-cet.npy"), cet.astype(np.float32))
    json.dump({"registration": reg(), "boxes_cet_saved": "public/trace/boxes-cet.npy",
               "count": int(len(cet)), "median_to_road_m": float(np.median(d)),
               "within_60m_share": float(keep.mean())},
              open(os.path.join(ROOT, "public", "trace", "boxes-cet.json"), "w", encoding="utf-8"), indent=1)
    print("wrote public/trace/boxes-cet.npy and .json")


if __name__ == "__main__":
    main()
