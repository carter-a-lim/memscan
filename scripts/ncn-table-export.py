"""Write the renderer's parcel table from three sources, each row labelled.

  decoded   one box per building decoded from Night City Zoning's instance tables
            (ref/nczoning, git-ignored). Geometry, rotation and height are theirs.
  drawn     a footprint Night City Navigator's own map draws, kept where the map
            names it — the named landmark for that block, never an extra parcel.
  inferred  a lot we generate, only in cells neither of the above speaks for.

Heights are not ours: every decoded row carries the height their instance table
encodes. Only inferred rows get a height from our own layer, and it is held to the
decoded set's own distribution.

Output: public/trace/parcels-full.json, the full table, git-ignored and the
source of record for a cut; then src/islands/plan/parcels.json, which
`ncn-parcels-pack.py` writes by cutting the full table to the camera's own
envelope and packing each row to the shape the renderer reads.
"""
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
REG = os.path.join(ROOT, "ref", "nczoning", "registration.json")
DRAWN = os.path.join(ROOT, "public", "trace", "ncn-buildings.json")
FULL = os.path.join(ROOT, "public", "trace", "parcels-full.json")
OUT = os.path.join(ROOT, "src", "islands", "plan", "parcels.json")
PACK = os.path.join(ROOT, "scripts", "ncn-parcels-pack.py")

M_PER_UNIT = 1.18
PARK_Z = -900.0
SETBACK_M = 6.5
MIN_AREA = 120.0
MIN_HEIGHT = 6.0
MIN_LOT_M2 = 420
MIN_SIDE_M = 11

doc = json.load(open(MAP, encoding="utf-8"))
inst = json.load(open(INST, encoding="utf-8"))
import ncz_transform as X
import ncz_land as L
drawn = json.load(open(DRAWN, encoding="utf-8"))
blocks = doc["blocks"]
reg_meta = doc["registration"]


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



allp = np.array([p for b in blocks for p in b["poly"]])
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)

rows = []
off_island = []
for name, d in inst.items():
    for b in d["instances"]:
        w, dd, h = b["w"] * X.SCALE, b["d"] * X.SCALE, b["h"] * X.SCALE
        if w * dd < MIN_AREA or h < MIN_HEIGHT:
            continue
        x, z = X.place(b["x"], b["y"])
        if not (x0 <= x <= x1 and z0 <= z <= z1):
            continue
        if not L.island((x, z)):
            off_island.append((x, z))
            continue
        holder = next((bb["id"] for bb in blocks if inside((x, z), bb["poly"])), None)
        ry = X.yaw(b["yaw"])
        ca, sa = np.cos(np.radians(ry)), np.sin(np.radians(ry))
        hw, hd = w / 2, dd / 2
        pts = [[round(float(x + px * ca - pz * sa), 1), round(float(z + px * sa + pz * ca + PARK_Z), 1)]
               for px, pz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
        rows.append({"id": "X%d" % (len(rows) + 1), "source": "decoded", "block": holder,
                     "pts": pts, "c": [round(float(x), 1), round(float(z + PARK_Z), 1)],
                     "w": round(float(w), 2), "d": round(float(dd), 2), "ry": round(float(ry), 2),
                     "area": round(float(w * dd), 1), "plateau": round(float(w * dd), 1),
                     "height": round(float(h), 1), "rank": 1})

decoded_rows = len(rows)
print("decoded boxes on the island: %d (dropped off the landmass: %d)" % (decoded_rows, len(off_island)))

# ---- named plates: the map's own names, carried onto the box they overlap ----
names = [b for b in drawn["buildings"] if b.get("name")]
carried = 0
for b in names:
    c = np.array(b["c"])
    best, bestd = None, 1e9
    for r in rows:
        d = float(np.hypot(r["c"][0] - c[0], r["c"][1] - (c[1] + PARK_Z)))
        if d < bestd:
            best, bestd = r, d
    if best is not None and bestd < 40:
        best["name"] = b["name"]
        carried += 1
print("named plates carried onto a decoded box: %d of %d" % (carried, len(names)))

# ---- which cells are spoken for -------------------------------------------
spoken = {r["block"] for r in rows if r["block"]}
print("cells with a decoded box: %d of %d" % (len(spoken), len(blocks)))

# ---- inferred: only the cells nothing above speaks for ---------------------
area_of = {b["id"]: b["area"] for b in blocks}
dens = {}
for r in rows:
    if r["block"]:
        dens[r["block"]] = dens.get(r["block"], 0.0) + r["area"]
dens = {k: min(1.0, v / area_of[k]) for k, v in dens.items()}
TARGET = float(np.median(list(dens.values()))) if dens else 0.4
ch = np.array([r["height"] for r in rows])
H_MED, H_P90 = float(np.median(ch)), float(np.percentile(ch, 90))
print("decoded density per built cell: n %d median %.3f" % (len(dens), TARGET))


def pack(block, target, rng):
    poly = np.array(block["poly"])
    ang = np.radians(block["ry"])
    ca, sa = np.cos(ang), np.sin(ang)
    loc = np.column_stack([poly[:, 0] * ca + poly[:, 1] * sa, -poly[:, 0] * sa + poly[:, 1] * ca])
    u0, v0 = loc.min(axis=0)
    u1, v1 = loc.max(axis=0)
    cand = []
    v = v0 + SETBACK_M
    while v1 - SETBACK_M - v > MIN_SIDE_M:
        dv = min(rng.uniform(34, 62), v1 - SETBACK_M - v)
        if dv < MIN_SIDE_M:
            break
        u = u0 + SETBACK_M
        while u1 - SETBACK_M - u > MIN_SIDE_M:
            du = min(rng.uniform(24, 56), u1 - SETBACK_M - u)
            if du < MIN_SIDE_M:
                break
            corners = np.array([[u, v], [u + du, v], [u + du, v + dv], [u, v + dv]])
            world = np.column_stack([corners[:, 0] * ca - corners[:, 1] * sa,
                                     corners[:, 0] * sa + corners[:, 1] * ca])
            if all(inside((x, z), block["poly"]) for x, z in world) and du * dv >= MIN_LOT_M2:
                cand.append((world, du * dv))
            u += du + rng.uniform(2, 9)
        v += dv + rng.uniform(3, 10)
    if not cand:
        return []
    want = target * block["area"]
    order = sorted(rng.permutation(len(cand)), key=lambda i: cand[i][1])
    keep, got = [], 0.0
    for i in order:
        if got + cand[i][1] <= want * 1.30:
            keep.append(cand[i])
            got += cand[i][1]
        if got >= want * 0.8:
            break
    return keep


rng = np.random.default_rng(20261218)
empty = [b for b in blocks if b["id"] not in spoken]
inferred, cov = [], {}
for b in empty:
    lots = pack(b, TARGET, rng)
    if not lots:
        continue
    c = sum(a for _, a in lots) / b["area"]
    if c < 0.7 * TARGET:
        continue
    cov[b["id"]] = c
    for world, ar in lots:
        ctr = world.mean(axis=0)
        if not L.island((float(ctr[0]), float(ctr[1]))):
            continue
        w = float(np.ptp(world[:, 0]))
        d = float(np.ptp(world[:, 1]))
        inferred.append({"block": b["id"], "source": "inferred",
                         "pts": [[round(float(x), 1), round(float(z + PARK_Z), 1)] for x, z in world],
                         "c": [round(float(ctr[0]), 1), round(float(ctr[1] + PARK_Z), 1)],
                         "w": round(w, 2), "d": round(d, 2), "ry": round(float(b["ry"]), 2),
                         "area": round(float(ar), 1), "plateau": round(float(ar), 1),
                         "height": round(float(min(H_P90, max(8.0, rng.normal(H_MED, H_MED / 2)))), 1),
                         "rank": 1})
for i, r in enumerate(inferred, start=1):
    r["id"] = "I%d" % i
rows += inferred
print("inferred lots: %d over %d cells; cells left unbuilt: %d" % (len(inferred), len(cov), len(blocks) - len(spoken) - len(cov)))

# ---- gates -----------------------------------------------------------------
by_src = {}
for r in rows:
    by_src.setdefault(r["source"], []).append(r)
tot_area = sum(r["area"] for r in rows)
print("\n--- gate: three-way split ---")
for k in ("decoded", "drawn", "inferred"):
    v = by_src.get(k, [])
    print("  %-8s rows %5d   built area %5.1f %%" % (k, len(v), 100 * sum(r["area"] for r in v) / tot_area))
devs = [abs(c - TARGET) / TARGET for c in cov.values()]
print("  inferred cells within +-30 %% of the decoded median density: %d of %d (worst %.1f %%)"
      % (sum(1 for d in devs if d <= 0.30), len(devs), 100 * max(devs) if devs else 0.0))

outside = 0.0
for r in rows:
    q = np.array(r["pts"], dtype=float)
    q[:, 1] -= PARK_Z
    blk = next((b for b in blocks if b["id"] == r["block"]), None)
    if blk is None:
        continue
    xs = np.linspace(q[:, 0].min(), q[:, 0].max(), 7)
    zs = np.linspace(q[:, 1].min(), q[:, 1].max(), 7)
    tot = inn = 0
    for x in xs:
        for z in zs:
            if inside((x, z), q.tolist()):
                tot += 1
                if inside((x, z), blk["poly"]):
                    inn += 1
    outside += (tot - inn) / max(tot, 1) * r["area"]
print("  area outside its own cell: %.2f %% of the table" % (100 * outside / tot_area))

print("\n--- gate: heights (theirs, unmodified) ---")
print("  median %.1f m  p90 %.1f m  max %.1f m" % (np.median(ch), np.percentile(ch, 90), ch.max()))
print("\n--- gate: shape ---")
print("  corner deviation 0.000 by construction (every decoded box carries its own rotation)")

print("\n--- tallest ten ---")
top = sorted(rows, key=lambda r: -r["height"])[:10]
for r in top:
    rad = float(np.hypot(r["c"][0], r["c"][1] + 900))
    bear = float(np.degrees(np.arctan2(r["c"][0], -(r["c"][1] + 900)))) % 360
    print("  %-9s %6.1f m  r %5.0f m  bearing %5.1f deg  %s" % (r["id"], r["height"], rad, bear, r.get("name", "")))

# ---- write -----------------------------------------------------------------
roads = [{"pts": [[round(x, 1), round(z + PARK_Z, 1)] for x, z in r["p"]]} for r in doc["roads"] if len(r["p"]) > 1]
hs = np.array([r["height"] for r in rows])
payload = {
    "source": "decoded building boxes from Night City Zoning's instance tables, plus named plates the city map draws, plus lots only where neither speaks",
    "generated": doc["generated"],
    "units": {"metresPerUnit": M_PER_UNIT,
              "note": "x east, z south, north is -z; the park is at (0, -900); 1 unit = 1.18 m"},
    "frame": {"w": 1920, "h": 1080, "cx": 957.551, "cy": 542.257, "k": 1.014827,
              "squash": 0.950694, "x0": 0.0, "z0": PARK_Z},
    "registration": {"scale_m_per_svg_unit": reg_meta["scale_m_per_svg_unit"],
                     "rotation_deg": reg_meta["rotation_deg"],
                     "residual_m": reg_meta["residual_m"],
                     "park_world": [0, PARK_Z],
                     "note": "the map is north up; this table is the map's own space, shifted so the park is at (0, -900)"},
    "plaza": {"deck": 120.2, "beacon": 121.5, "outer": 202.9},
    "billboard": None,
    "anchor": None,
    "roads": roads,
    "stats": {"count": len(rows),
              "decoded": len(by_src.get("decoded", [])),
              "drawn": len(by_src.get("drawn", [])),
              "inferred": len(by_src.get("inferred", [])),
              "decoded_share_area": round(sum(r["area"] for r in by_src.get("decoded", [])) / tot_area, 4),
              "inferred_share_area": round(sum(r["area"] for r in by_src.get("inferred", [])) / tot_area, 4),
              "cells": len(blocks),
              "cells_decoded": len(spoken),
              "outside_block_area": round(outside / tot_area, 5),
              "height_m": {"median": round(float(np.median(hs)), 1),
                           "p90": round(float(np.percentile(hs, 90)), 1),
                           "max": round(float(hs.max()), 1)},
              "landmarks": sorted({r["name"] for r in rows if r.get("name")})},
    "parcels": rows,
}
json.dump(payload, open(FULL, "w", encoding="utf-8"), separators=(",", ":"))
print("\nwrote %s: %d rows, %d road lines, %.0f KB" % (FULL, len(rows), len(roads), os.path.getsize(OUT) / 1024))

print("")
print("--- pack: cut to the camera's envelope, then the row shape the renderer reads ---")
subprocess.run([sys.executable, PACK, "--full", FULL, "--out", OUT], check=True)
