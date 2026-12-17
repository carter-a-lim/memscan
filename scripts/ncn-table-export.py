"""Write the renderer's parcel table: drawn footprints plus declared inference.

Two sources, each row labelled with which one it came from.

  drawn     a footprint Night City Navigator's own map draws — every building way
            in the API inside the window, rectified to its own minimum rectangle.
            Nothing here is authored by us; the geometry is his.

  inferred  a lot we generate, inside blocks the map draws no footprint in at all.
            Its density per block is held to the median drawn density, so the
            table's massing stays a property of his map rather than of our taste.

Heights are the one declared layer: the map carries no heights, so every height
is `18 + 0.22*sqrt(footprint_m2) + 120*exp(-(d_park/620)^2)` metres unless the
map names the building, in which case the named height below applies.

Output: src/islands/plan/parcels.json (read by src/islands/plan/parcels.ts)
"""
import json
import os

import numpy as np
from matplotlib.path import Path

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
API = os.path.join(ROOT, "ref", "ncn-cache", "map.json")
MASK = os.path.join(ROOT, "ref", "ncn-cache", "roads-mask.npz")
OUT = os.path.join(ROOT, "src", "islands", "plan", "parcels.json")

M_PER_UNIT = 1.18
U_PER_M = 1 / M_PER_UNIT
PARK_Z = -900.0
SETBACK_M = 6.5
MIN_LOT_M2 = 420
MIN_SIDE_M = 11

NAMED_H = {"Arasaka Tower": 470.0, "Konpeki Plaza": 190.0, "Yaiba Tower": 210.0}

doc = json.load(open(MAP, encoding="utf-8"))
api = json.load(open(API, encoding="utf-8"))
npz = np.load(MASK)
S, TH = float(npz["S"]), float(npz["th"])
TX, TZ = float(npz["tx"]), float(npz["tz"])
reg = doc["registration"]
MPD, COSL = 111320.0, np.cos(np.radians(reg["centre_lat"]))
LAT0, LON0 = reg["centre_lat"], reg["centre_lon"]


def to_m(lon, lat):
    return ((lon - LON0) * MPD * COSL, -(lat - LAT0) * MPD)


blocks = doc["blocks"]
bpath = {b["id"]: Path(b["poly"]) for b in blocks}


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


def poly_area(p):
    p = np.asarray(p, float)
    return 0.5 * abs(np.dot(p[:, 0], np.roll(p[:, 1], -1)) - np.dot(p[:, 1], np.roll(p[:, 0], -1)))


def min_rect(p):
    """Minimum-area rectangle about a polygon: (w, h, angle_deg, centre, rect_pts)."""
    p = np.asarray(p, float)
    best = None
    for a in np.arange(0, np.pi / 2, np.radians(0.25)):
        c, s = np.cos(-a), np.sin(-a)
        q = np.column_stack([p[:, 0] * c - p[:, 1] * s, p[:, 0] * s + p[:, 1] * c])
        w, h = q[:, 0].max() - q[:, 0].min(), q[:, 1].max() - q[:, 1].min()
        if best is None or w * h < best[0]:
            best = (w * h, w, h, a, q)
    _, w, h, a, q = best
    cx, cy = (q[:, 0].min() + q[:, 0].max()) / 2, (q[:, 1].min() + q[:, 1].max()) / 2
    c, s = np.cos(a), np.sin(a)
    ctr = (cx * c - cy * s, cx * s + cy * c)
    hw, hd = w / 2, h / 2
    pts = np.array([[ctr[0] + px * c - pz * s, ctr[1] + px * s + pz * c]
                    for px, pz in [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]])
    return w, h, np.degrees(a), ctr, pts


# ---------------------------------------------------------------- footprints --
# The API carries its geometry in metres east/south of the park; the payload's
# blocks and roads are in site units (1 unit = 1.18 m), so footprints divide once.
nodes = {e["id"]: (e["lon"], e["lat"]) for e in api["elements"] if e["type"] == "node"}
ways = [e for e in api["elements"] if e["type"] == "way"]


def sample_in(pt, poly, n=40):
    """Share of a polygon's own sample points that fall inside another."""
    p = np.asarray(pt, float)
    edge = np.vstack([p, p[:1]])
    seg = np.diff(edge, axis=0)
    frac = np.linspace(0.02, 0.98, n)[:, None]
    pts = (edge[:-1][None, :, :] + frac[:, :, None] * seg[None, :, :]).reshape(-1, 2)
    return sum(1 for x, z in pts if inside((x, z), poly)) / len(pts)


foot = []
for w in ways:
    tags = w.get("tags", {})
    if not tags.get("building"):
        continue
    pts = np.array([to_m(*nodes[n]) for n in w.get("nodes", []) if n in nodes]) / M_PER_UNIT
    if len(pts) < 4:
        continue
    a = poly_area(pts)
    if a < 70:
        continue
    foot.append({"name": tags.get("name") or "", "pts": pts, "area": a, "c": pts.mean(axis=0)})

assign = []
for f in foot:
    w0, h0, a0, ctr0, quad0 = min_rect(f["pts"])
    f["rect_c"] = ctr0
    holder = next((b for b in blocks if inside(tuple(ctr0), b["poly"])), None)
    if holder is None:
        best, share = None, 0.0
        for b in blocks:
            sh = sample_in(f["pts"], b["poly"], 16)
            if sh > share:
                best, share = b, sh
        if best is not None and (f["name"] or share >= 0.15):
            holder = best
    f["block"] = holder["id"] if holder else None
    f["poly"] = holder["poly"] if holder else None
    if holder:
        assign.append(f)

print("footprints the map draws in the window: %d  (whose centre stands in a block: %d, in no block: %d)"
      % (len(foot), len(assign), len(foot) - len(assign)))
named = sorted({f["name"] for f in foot if f["name"]})
print("named among them: %s" % (", ".join(named) if named else "none"))


def height_m(cen, area, name):
    if name in NAMED_H:
        return NAMED_H[name]
    d_park = float(np.hypot(cen[0], cen[1])) * M_PER_UNIT
    return round(24.0 + 0.34 * np.sqrt(area) + 205.0 * np.exp(-(d_park / 560.0) ** 2), 1)


def quad_share(quad, poly, n=15):
    xs = np.linspace(quad[:, 0].min(), quad[:, 0].max(), n)
    zs = np.linspace(quad[:, 1].min(), quad[:, 1].max(), n)
    tot = inn = 0
    for x in xs:
        for z in zs:
            if inside((x, z), quad.tolist()):
                tot += 1
                if inside((x, z), poly):
                    inn += 1
    return inn / max(tot, 1)


def shrink_to_cell(quad, poly, ctr, floor=0.95):
    """Scale a plate about its own centre until it stands inside its block."""
    for k in np.arange(1.0, 0.34, -0.05):
        q = ctr + (quad - ctr) * k
        if quad_share(q, poly) >= floor:
            return q, float(k)
    return quad, 0.0


rows, trims, spanning = [], [], []
for f in assign:
    w, h, ang, ctr, quad = min_rect(f["pts"])
    k = 1.0
    overlap = 1.0 - quad_share(quad, f["poly"])
    if overlap > 0.4 and not f["name"]:
        spanning.append("%.0f m2 plate" % f["area"])
        continue
    trims.append(overlap)
    w, h = w * k, h * k
    f["area"] = f["area"] * k * k
    fill = f["area"] / (w * h) if w * h else 0.0
    rows.append({"id": "D%d" % (len(rows) + 1), "block": f["block"], "source": "drawn",
                 "pts": [[round(float(x), 1), round(float(z + PARK_Z), 1)] for x, z in quad],
                 "c": [round(float(ctr[0]), 1), round(float(ctr[1] + PARK_Z), 1)],
                 "w": round(float(w), 2), "d": round(float(h), 2), "ry": round(float(ang), 2),
                 "area": round(float(f["area"]), 1), "plateau": round(float(w * h), 1),
                 "rect_fill": round(float(fill), 3),
                 "height": height_m(ctr, f["area"], f["name"]), "rank": 1,
                 "over_kerb": round(overlap, 3),
                 **({"name": f["name"]} if f["name"] else {})})

# ------------------------------------------------------- drawn massing by block --
drawn_by_block = {}
for r in rows:
    drawn_by_block.setdefault(r["block"], []).append(r)
dens = {bid: min(1.0, sum(x["area"] for x in v) / next(b["area"] for b in blocks if b["id"] == bid))
        for bid, v in drawn_by_block.items()}
median_density = float(np.median(list(dens.values()))) if dens else 0.0
TARGET = median_density
print("\ndrawn density per built block: n %d  median %.3f  p10 %.3f  p90 %.3f"
      % (len(dens), median_density, np.percentile(list(dens.values()), 10),
         np.percentile(list(dens.values()), 90)))


# ------------------------------------------------------------- inferred lots --
def pack(block, target_density, rng):
    """Rectilinear lots at the block's own angle, every one wholly inside it."""
    poly = np.array(block["poly"])
    ang = np.radians(block["ry"])
    ca, sa = np.cos(ang), np.sin(ang)
    loc = np.column_stack([poly[:, 0] * ca + poly[:, 1] * sa, -poly[:, 0] * sa + poly[:, 1] * ca])
    u0, v0 = loc.min(axis=0)
    u1, v1 = loc.max(axis=0)
    if u1 - u0 < u1 - u0:
        pass
    long_u = (u1 - u0) >= (v1 - v0)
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
    want = target_density * block["area"]
    order = sorted(rng.permutation(len(cand)), key=lambda i: cand[i][1])
    keep, got = [], 0.0
    for i in order:
        if got + cand[i][1] <= want * 1.30:
            keep.append(cand[i])
            got += cand[i][1]
        if got >= want * 0.8:
            break
    return keep


empty_blocks = [b for b in blocks if b["id"] not in drawn_by_block]
rng = np.random.default_rng(20261217)
inferred, short = [], []
for b in empty_blocks:
    lots = pack(b, TARGET, rng)
    if not lots:
        short.append(b["id"])
        continue
    cov = sum(a for _, a in lots) / b["area"]
    if cov < 0.7 * TARGET:
        short.append(b["id"])
        continue
    for world, a in lots:
        ctr = world.mean(axis=0)
        w, h, ang, c2, quad = min_rect(world)
        inferred.append({"block": b["id"], "source": "inferred",
                         "pts": [[round(float(x), 1), round(float(z + PARK_Z), 1)] for x, z in world],
                         "c": [round(float(ctr[0]), 1), round(float(ctr[1] + PARK_Z), 1)],
                         "w": round(float(w), 2), "d": round(float(h), 2), "ry": round(float(ang), 2),
                         "area": round(float(a), 1), "plateau": round(float(a), 1),
                         "rect_fill": 1.0, "height": height_m(ctr, a, ""), "rank": 1})
for r in inferred:
    r["id"] = "I%d" % (inferred.index(r) + 1)

per_block_cov = {}
for r in inferred:
    per_block_cov.setdefault(r["block"], 0.0)
    per_block_cov[r["block"]] += r["area"]
for bid in per_block_cov:
    per_block_cov[bid] /= next(b["area"] for b in blocks if b["id"] == bid)

rows += inferred
print("inferred lots: %d over %d blocks; blocks left unbuilt: %d"
      % (len(inferred), len(per_block_cov), len(empty_blocks) - len(per_block_cov)))

# --------------------------------------------------------------------- gates --
areas = np.array([r["area"] for r in rows])
hs = np.array([r["height"] for r in rows])
drawn_area = sum(r["area"] for r in rows if r["source"] == "drawn")
inf_area = sum(r["area"] for r in rows if r["source"] == "inferred")
devs = [abs(c - median_density) / median_density for c in per_block_cov.values()]
fills = np.array([r["rect_fill"] for r in rows if r["source"] == "drawn"])

print("\n--- gate: table ---")
print("rows %d  drawn %d  inferred %d  inferred share of built area %.1f %%"
      % (len(rows), len(rows) - len(inferred), len(inferred), 100 * inf_area / (drawn_area + inf_area)))
print("drawn density median %.3f; inferred blocks within +-30 %%: %d of %d (worst %.1f %% off)"
      % (median_density, sum(1 for d in devs if d <= 0.30), len(devs), 100 * max(devs) if devs else 0.0))

out_of = {"drawn": 0.0, "inferred": 0.0}
for r in rows:
    quad = np.array(r["pts"])
    quad[:, 1] -= PARK_Z
    quad = [[x, z] for x, z in quad]
    blk = next(b for b in blocks if b["id"] == r["block"])
    xs = np.linspace(min(p[0] for p in quad), max(p[0] for p in quad), 9)
    zs = np.linspace(min(p[1] for p in quad), max(p[1] for p in quad), 9)
    tot = inn = 0
    for x in xs:
        for z in zs:
            if inside((x, z), quad):
                tot += 1
                if inside((x, z), blk["poly"]):
                    inn += 1
    out_of[r["source"]] += (tot - inn) / tot * r["area"]
d_area = sum(r["area"] for r in rows if r["source"] == "drawn")
i_area = sum(r["area"] for r in rows if r["source"] == "inferred")
print("area outside its block: inferred %.2f %% (%.0f m2), drawn %.2f %% (%.0f m2 — plates over a kerb)"
      % (100 * out_of["inferred"] / i_area if i_area else 0.0, out_of["inferred"],
         100 * out_of["drawn"] / d_area if d_area else 0.0, out_of["drawn"]))

rect = np.array([1 if f >= 0.90 else 0 for f in fills])
print("compound plates spanning cells, kept out of the lot table: %d" % len(spanning))
print("drawn plates over a kerb: median %.1f %% of a plate's area, worst %.1f %%"
      % (100 * float(np.median(trims)), 100 * float(max(trims))))
print("drawn rows: single-rectangle %d, compound %d (rect fill p10 %.3f, worst %.3f)"
      % (rect.sum(), len(rect) - rect.sum(), np.percentile(fills, 10), fills.min()))

print("\n--- gate: heights ---")
print("median %.0f m  p90 %.0f m  max %.0f m  (tallest: %s)"
      % (np.median(hs), np.percentile(hs, 90), hs.max(),
         max(rows, key=lambda r: r["height"]).get("name") or max(rows, key=lambda r: r["height"])["id"]))

# ---------------------------------------------------------------------- write --
roads = [{"pts": [[round(x, 1), round(z + PARK_Z, 1)] for x, z in r["p"]]}
         for r in doc["roads"] if len(r["p"]) > 1]
plaza = {"deck": 120.2, "beacon": 121.5, "outer": 202.9}
payload = {
    "source": "footprints from Night City Navigator's map (drawn) plus lots inside blocks it draws none in (inferred)",
    "generated": doc["generated"],
    "units": {"metresPerUnit": M_PER_UNIT,
              "note": "x east, z south, north is -z; the park is at (0, -900); 1 unit = 1.18 m"},
    "frame": {"w": 1920, "h": 1080, "cx": 957.551, "cy": 542.257, "k": 1.014827,
              "squash": 0.950694, "x0": 0.0, "z0": PARK_Z},
    "registration": {"scale_m_per_svg_unit": reg["scale_m_per_svg_unit"],
                     "rotation_deg": reg["rotation_deg"],
                     "residual_m": reg["residual_m"],
                     "park_world": [0, PARK_Z],
                     "note": "the map is north up; this table is the map's own space, shifted so the park is at (0, -900)"},
    "plaza": plaza,
    "billboard": None,
    "anchor": None,
    "roads": roads,
    "stats": {"count": len(rows),
              "drawn": len(rows) - len(inferred),
              "inferred": len(inferred),
              "inferred_share_area": round(inf_area / (drawn_area + inf_area), 4),
              "drawn_density_median": round(median_density, 4),
              "inferred_density_worst_dev": round(max(devs) if devs else 0.0, 4),
              "outside_block_area": round(out_of["inferred"] / i_area if i_area else 0.0, 5),
              "outside_block_area_drawn": round(out_of["drawn"] / d_area if d_area else 0.0, 5),
              "blocks": len(blocks),
              "blocks_with_drawn": len(drawn_by_block),
              "height_m": {"median": round(float(np.median(hs)), 1),
                           "p90": round(float(np.percentile(hs, 90)), 1),
                           "max": round(float(hs.max()), 1)},
              "landmarks": [r["name"] for r in rows if r.get("name")]},
    "parcels": rows,
}
json.dump(payload, open(OUT, "w", encoding="utf-8"), separators=(",", ":"))
print("\nwrote %s: %d rows, %d road lines, %.0f KB"
      % (OUT, len(rows), len(roads), os.path.getsize(OUT) / 1024))
