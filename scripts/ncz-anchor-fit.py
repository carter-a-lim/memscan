"""Register the decoded buildings to the map by anchors, not by an objective.

The overlap fit has no certificate: a wrong transform and a right one both show up
as "some buildings on roads". This uses two anchors that can be checked by hand:

  1. the park is a circular hole in the building field. Its centre gives the
     translation outright and the ratio of radii gives the scale outright.
  2. rotation comes from the angular signature: the bearing histogram of decoded
     building edges near the park against the same histogram of our road
     centrelines. The shift that peaks is the rotation, and the peak is printed
     against its value 90 degrees away so a real peak is distinguishable.
  3. the certificate: with that transform, how many boxes straddle a 6 m
     centreline buffer. Tens means right; thousands means wrong, and we say so.

Output: printed arithmetic and the certificate; with --write, ref/nczoning/anchor.json
"""
import json
import os
import sys

import numpy as np
from scipy.ndimage import distance_transform_edt, maximum_filter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "anchor.json")

M_PER_UNIT = 1.18
G = 2.0
MIN_AREA, MIN_HEIGHT = 120.0, 6.0

doc = json.load(open(MAP, encoding="utf-8"))
inst = json.load(open(INST, encoding="utf-8"))

# ---- 1. the park in our frame, in metres ----------------------------------
park = next(a for a in doc["areas"] if a["k"] == "park")
pp = np.array(park["p"], dtype=float)
pax, paz = pp.mean(axis=0)
MU = np.array([pax, paz])
r_unit = float(np.hypot(*(pp - MU).T).mean())
R_MAP = r_unit * M_PER_UNIT
print("park in our frame: centre (%.2f, %.2f) units = (%.1f, %.1f) m, radius %.2f units = %.1f m"
      % (pax, paz, pax * M_PER_UNIT, paz * M_PER_UNIT, r_unit, R_MAP))

# ---- 2. the same hole in the instance cloud --------------------------------
boxes = []
for name, d in inst.items():
    for b in d["instances"]:
        if b["w"] * b["d"] < MIN_AREA or b["h"] < MIN_HEIGHT:
            continue
        boxes.append((b["x"], b["y"], b["w"], b["d"], b["yaw"]))
B = np.array(boxes)
print("boxes: %d in %.0f m of city" % (len(B), 0))
bx0, bz0 = B[:, 0].min() - 50, B[:, 1].min() - 50
NX = int((B[:, 0].max() + 50 - bx0) / G) + 1
NZ = int((B[:, 1].max() + 50 - bz0) / G) + 1
cov = np.zeros((NZ, NX), dtype=bool)
ii = ((B[:, 0] - bx0) / G).astype(int)
jj = ((B[:, 1] - bz0) / G).astype(int)
# a box covers its own cell; enough to make the building field and its holes
cov[jj, ii] = True
# thicken to a solid field: a 25 m square per box, so the holes are the real voids
for dy in range(-12, 13):
    for dx in range(-12, 13):
        if dx * dx + dy * dy <= 144:
            jj2 = np.clip(jj + dy, 0, NZ - 1)
            ii2 = np.clip(ii + dx, 0, NX - 1)
            cov[jj2, ii2] = True
dist = distance_transform_edt(~cov) * G
print("largest building-free radii in instance space: %.0f m" % dist.max())

# candidate holes: local maxima, radius near the park's, ringed by buildings
peaks = (dist == maximum_filter(dist, size=25)) & (dist > 80) & (dist < 260)
cy, cx = np.nonzero(peaks)
best = None
for j, i in zip(cy, cx):
    r = dist[j, i]
    cxx, czz = bx0 + i * G, bz0 + j * G
    # how much of a ring at 1.35 r is building?
    ring = 0
    n = 0
    for a in np.linspace(0, 2 * np.pi, 72, endpoint=False):
        px, pz = cxx + np.cos(a) * r * 1.35, czz + np.sin(a) * r * 1.35
        ii3 = int((px - bx0) / G)
        jj3 = int((pz - bz0) / G)
        if 0 <= ii3 < NX and 0 <= jj3 < NZ:
            n += 1
            ring += cov[jj3, ii3]
    frac = ring / max(n, 1)
    score = frac * min(r, R_MAP / 0.9) if r > 60 else 0
    if best is None or score > best[0]:
        best = (score, cxx, czz, r, frac)
score, hx, hz, r_inst, frac = best
print("park hole in instance space: centre (%.1f, %.1f) m, radius %.1f m, %.0f %% of its ring is building"
      % (hx, hz, r_inst, 100 * frac))

# ---- 3. scale and translation from the two circles -------------------------
scale = R_MAP / r_inst
print("\nscale from the two radii: %.1f / %.1f = %.4f m per instance metre" % (R_MAP, r_inst, scale))
tx, tz = pax * M_PER_UNIT - scale * hx, paz * M_PER_UNIT - scale * hz
print("translation before rotation: dx %+.1f m, dz %+.1f m (about the instance origin)" % (tx, tz))

# ---- 4. rotation from the angular signature -------------------------------
near = B[np.hypot(B[:, 0] - hx, B[:, 1] - hz) < 500]


def hist(angles_deg, weights=None, bins=180):
    a = np.mod(np.asarray(angles_deg, dtype=float), 180.0)
    w = np.ones_like(a) if weights is None else np.asarray(weights, dtype=float)
    h, _ = np.histogram(a, bins=bins, range=(0, 180), weights=w)
    return h / max(h.sum(), 1e-9)


box_h = hist(np.concatenate([near[:, 4], near[:, 4] + 90.0]),
             np.concatenate([near[:, 2], near[:, 2]]))
segs = []
for r in doc["roads"]:
    p = np.array(r["p"], dtype=float) * M_PER_UNIT
    for k in range(len(p) - 1):
        a, b = p[k], p[k + 1]
        if np.hypot(*(b - a)) < 5:
            continue
        mid = (a + b) / 2
        if np.hypot(*(mid - MU * M_PER_UNIT)) < 500:
            segs.append((np.degrees(np.arctan2(b[1] - a[1], b[0] - a[0])), np.hypot(*(b - a))))
segs = np.array(segs)
road_h = hist(segs[:, 0], segs[:, 1])
# box holes widened: pad the road histogram by 500 m half-width so it is smooth

def pad(h, k=5):
    ker = np.ones(k) / k
    return np.convolve(np.r_[h[-(k // 2):], h, h[:k // 2]], ker, "same")[k // 2:-(k // 2)]

bh, rh = pad(box_h), pad(road_h)
scores = np.array([float((rh * np.roll(bh, s)).sum()) for s in range(180)])
rot = int(np.argmax(scores))
peak90 = float(scores[(rot + 90) % 180])
rnd = float(scores.mean())
print("rotation cross-correlation: peak %+.0f deg (score %.4f), 90 deg away %.4f, chance %.4f"
      % (rot, scores[rot], peak90, rnd))
print("  ratio peak/chance %.2f, peak/90deg %.2f" % (scores[rot] / rnd, scores[rot] / max(peak90, 1e-9)))

# ---- 5. the certificate ----------------------------------------------------
road_pts = []
for r in doc["roads"]:
    p = np.array(r["p"], dtype=float) * M_PER_UNIT
    for k in range(len(p) - 1):
        a, b = p[k], p[k + 1]
        n = max(1, int(np.hypot(*(b - a)) / 4.0))
        for t in np.linspace(0, 1, n, endpoint=False):
            road_pts.append(a + (b - a) * t)
road_pts = np.array(road_pts)
RM = np.array([[np.cos(np.radians(rot)), -np.sin(np.radians(rot))],
               [np.sin(np.radians(rot)), np.cos(np.radians(rot))]])


def place(theta_deg, s, tt, flip_x, flip_z):
    a = np.radians(theta_deg)
    R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    q = (B[:, :2] - [hx, hz]) @ R.T * s
    q[:, 0] = (q[:, 0] + hx * 0) * (1 if flip_x else 1)
    q[:, 0] = np.where(flip_x, -(q[:, 0]), q[:, 0])
    q[:, 1] = np.where(flip_z, -(q[:, 1]), q[:, 1])
    return q + [pax * M_PER_UNIT + tt[0], paz * M_PER_UNIT + tt[1]]


from scipy.spatial import cKDTree

for label, (th, fx, fz) in (("as-is", (rot, False, False)), ("flip X", (rot, True, False)),
                            ("flip Z", (rot, False, True))):
    q = place(th, scale, (0.0, 0.0), fx, fz)
    d, _ = cKDTree(road_pts).query(q)
    on_centre = d < 3.0
    area = (B[:, 2] * B[:, 3])
    print("  certificate %-7s: %d boxes (%.1f %% of %d) have their centre on a road centreline, median clearance %.1f m"
          % (label, on_centre.sum(), 100 * on_centre.mean(), len(B), np.median(d)))

if "--write" in sys.argv:
    json.dump({"rotation_deg": int(rot), "scale": float(scale),
               "park_map_units": [pax, paz], "park_instance_m": [hx, hz],
               "park_radius_map_m": R_MAP, "park_radius_instance_m": r_inst,
               "park_ring_building_share": float(frac),
               "correlation_peak": float(scores[rot]), "correlation_chance": rnd,
               "note": "anchor fit by scripts/ncz-anchor-fit.py: park circle for centre and scale, "
                       "bearing histogram for rotation"},
              open(OUT, "w", encoding="utf-8"), indent=1)
    print("wrote %s" % OUT)
