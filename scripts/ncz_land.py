"""The landmass the city stands on, from the map's own `natural=land` ways.

Night City Navigator's API marks the ground with OSM ways tagged `natural=land`.
The one that carries the built districts is named "The Island" — 538 vertices
around City Center and Heywood — with Morro Rock to the west and two islets in
Memorial Park. Its water ways are not usable for this: their ring for The Island
is written with the island's own outline, so an even-odd test on it says the
district is water (measured: 111 of 352 block centres inside).

A point is on the landmass when it falls inside one of those land polygons. The
window edge is not a coastline, so a point outside every polygon is open ground
and the caller cuts to the street network separately.

    python scripts/ncz_land.py            # calibrate: blocks and roads inside the polygon
"""
import json
import os

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "ref", "ncn-cache", "map.json")

LAT0, LON0 = -0.00078, -0.01335
MPD = 111320.0
COSL = np.cos(np.radians(LAT0))
M_PER_UNIT = 1.18
ORIGIN = (60.52193911767946, -10.195387068493144)  # the park, metres, as ncn-map-export.py registers it

_cache = {}


def to_unit(lon, lat):
    x = (lon - LON0) * MPD * COSL
    z = -(lat - LAT0) * MPD
    return [(x - ORIGIN[0]) / M_PER_UNIT, (z - ORIGIN[1]) / M_PER_UNIT]


def polygons():
    """Every `natural=land` outline in site units, the park at the origin."""
    if "poly" in _cache:
        return _cache["poly"]
    doc = json.load(open(MAP, encoding="utf-8"))
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in doc["elements"] if e["type"] == "node"}
    out = []
    for e in doc["elements"]:
        if e.get("type") != "way" or (e.get("tags") or {}).get("natural") != "land":
            continue
        pts = [to_unit(*nodes[n]) for n in (e.get("nodes") or []) if n in nodes]
        if len(pts) >= 3:
            out.append({"name": (e.get("tags") or {}).get("name") or "islet",
                        "place": (e.get("tags") or {}).get("place") or "islet",
                        "p": pts})
    out.sort(key=lambda a: -len(a["p"]))
    _cache["poly"] = out
    return out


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


def landmass():
    """The polygon the built districts sit on: the largest named island."""
    named = [a for a in polygons() if a["place"] == "island"]
    return named[0] if named else polygons()[0]


def on_land(pt, polys=None):
    for a in polys if polys is not None else polygons():
        if inside(pt, a["p"]):
            return True
    return False


def island(pt):
    """Is the point on the main island, as opposed to an islet or Morro Rock?"""
    return inside(pt, landmass()["p"])


if __name__ == "__main__":
    for a in polygons():
        xs = [p[0] for p in a["p"]]
        zs = [p[1] for p in a["p"]]
        print("%-12s %-8s %4d vertices  x %.0f..%.0f  z %.0f..%.0f"
              % (a["name"], a["place"], len(a["p"]), min(xs), max(xs), min(zs), max(zs)))
    doc = json.load(open(os.path.join(ROOT, "public", "trace", "ncn-map.json"), encoding="utf-8"))
    blocks = [b["c"] for b in doc["blocks"]]
    on = sum(1 for p in blocks if island(p))
    print("block centres on the island: %d of %d" % (on, len(blocks)))
    road = [p for r in doc["roads"] for p in r["p"]]
    print("road vertices on the island: %d of %d (%.1f %%)"
          % (sum(1 for p in road if island(p)), len(road),
             100.0 * sum(1 for p in road if island(p)) / len(road)))
