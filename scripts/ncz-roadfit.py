"""Fit their road mesh to our street network, and carry that transform to the buildings.

`3dmap_roads.glb` is the map's own road mesh, in the same space as the per-district
instance tables, so a transform solved on thousands of road vertices applies to the
building cloud for free — no 28-point plate fit, no guess.

Objective: the median distance from our street centre lines to the nearest vertex of
their road mesh. Our window is the domain (it is the streets we hold), their cloud is
the query set, so the answer is "put their roads on our roads".

Two chiralities, one rigid-plus-scale fit each, printed with both residuals.

Output: printed table; with --write, ref/nczoning/registration.json.
"""
import json
import os
import sys

import numpy as np
from scipy.optimize import differential_evolution, minimize
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
PTS = os.path.join(ROOT, "ref", "nczoning", "roads-points.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "registration.json")

doc = json.load(open(MAP, encoding="utf-8"))
mesh = json.load(open(PTS, encoding="utf-8"))
allp = np.array([p for b in doc["blocks"] for p in b["poly"]])
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)

# our streets, sampled every ~12 m along the way, inside the window
ours = []
for r in doc["roads"]:
    p = np.array(r["p"], dtype=float)
    for i in range(len(p) - 1):
        a, b = p[i], p[i + 1]
        n = max(1, int(np.hypot(*(b - a)) / 12.0))
        for t in np.linspace(0, 1, n, endpoint=False):
            q = a + (b - a) * t
            if x0 <= q[0] <= x1 and z0 <= q[1] <= z1:
                ours.append(q)
OURS = np.array(ours)
print("our street samples in the window: %d" % len(OURS))

MP = np.array([[p[0], p[2]] for p in mesh["points"]], dtype=float)  # ground plane, y up in their mesh
MP = MP[:: max(1, len(MP) // 60000)]
print("their road vertices: %d, x %.0f..%.0f, z %.0f..%.0f" % (len(MP), MP[:, 0].min(), MP[:, 0].max(), MP[:, 1].min(), MP[:, 1].max()))


def place(P, theta, s, t, fx, fz):
    a = np.radians(theta)
    c, sn = np.cos(a), np.sin(a)
    X = (P[:, 0] * c - P[:, 1] * sn) * s
    Z = (P[:, 0] * sn + P[:, 1] * c) * s
    return np.column_stack([fx * X + t[0], fz * Z + t[1]])


def score(theta, s, t, fx, fz):
    Q = place(MP, theta, s, t, fx, fz)
    tree = cKDTree(Q)
    d, _ = tree.query(OURS)
    return float(np.median(np.clip(d, 0, 200)) + 0.002 * np.mean(np.clip(d, 0, 200)))


CHIRAL = [("as-is", 1.0, 1.0), ("flip X", -1.0, 1.0), ("flip Z", 1.0, -1.0)]
rows = []
for name, fx, fz in CHIRAL:
    g = differential_evolution(lambda v: score(v[0], v[3], v[1:3], fx, fz),
                              [(-180, 180), (-3000, 3000), (-3000, 3000), (0.9, 1.1)],
                              seed=11, popsize=20, maxiter=180, tol=1e-9, polish=False, init="sobol")
    best = [g.fun, float(g.x[0]), float(g.x[1]), float(g.x[2]), float(g.x[3])]
    for start in ([best[1], best[2], best[3], best[4]], [0.0, 0.0, 0.0, 1.0]):
        r = minimize(lambda v: score(v[0], v[3], v[1:3], fx, fz), start, method="Nelder-Mead",
                     options={"xatol": 1e-4, "fatol": 1e-9, "maxiter": 6000})
        if r.fun < best[0]:
            best = [r.fun, float(r.x[0]), float(r.x[1]), float(r.x[2]), float(r.x[3])]
    Q = place(MP, best[1], best[4], (best[2], best[3]), fx, fz)
    d, _ = cKDTree(Q).query(OURS)
    converged = (d < 15).mean()
    rows.append({"chirality": name, "fx": fx, "fz": fz, "rotation_deg": best[1], "dx": best[2],
                 "dz": best[3], "scale": best[4], "median_m": float(np.median(d)),
                 "p90_m": float(np.percentile(d, 90)), "share_within_15m": float(converged)})
    print("  %-7s rotation %8.2f deg  scale %.5f  d (%+9.1f, %+9.1f)  median %6.2f m  p90 %6.2f m  %.0f %% within 15 m"
          % (name, best[1], best[4], best[2], best[3], np.median(d), np.percentile(d, 90), 100 * converged))

print("\n=== their road mesh against our streets ===")
print("%-8s %9s %8s %10s %10s %8s %8s %10s"
      % ("chirality", "rotation", "scale", "dx", "dz", "median", "p90", "within 15"))
for r in rows:
    print("%-8s %9.2f %8.5f %10.1f %10.1f %7.2fm %7.2fm %9.0f%%"
          % (r["chirality"], r["rotation_deg"], r["scale"], r["dx"], r["dz"],
             r["median_m"], r["p90_m"], 100 * r["share_within_15m"]))

win = min(rows, key=lambda r: r["median_m"])
print("\nwinner: %s, rotation %.2f deg, scale %.5f, d (%+.1f, %+.1f), median %.2f m"
      % (win["chirality"], win["rotation_deg"], win["scale"], win["dx"], win["dz"], win["median_m"]))
print("scale against the shipped 0.90393: %+.2f %%" % (100 * (win["scale"] - 1.0)))

if "--write" in sys.argv:
    a = np.radians(win["rotation_deg"])
    Rm = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    M = np.array([[win["fx"], 0.0], [0.0, win["fz"]]]) @ Rm * win["scale"]
    out = {"matrix": M.tolist(), "centre_src": [0.0, 0.0],
           "centre_tgt": [win["dx"], win["dz"]],
           "flip_x": win["fx"] < 0, "flip_z": win["fz"] < 0,
           "rotation_deg": win["rotation_deg"], "scale": win["scale"],
           "road_median_m": win["median_m"], "road_p90_m": win["p90_m"],
           "note": ("world_xy = M @ inst_xy + centre_tgt, fitted by scripts/ncz-roadfit.py: their own "
                    "3dmap_roads.glb mesh (same space as the instance tables) placed by minimising the "
                    "median distance from our street centre lines to their nearest road vertex, over all "
                    "three chiralities.")}
    json.dump(out, open(OUT, "w", encoding="utf-8"), indent=1)
    print("wrote %s" % OUT)
