"""Fit their road mesh to our street network, and carry that transform to the buildings.

`3dmap_roads.glb` is the map's own road mesh, in the same space as the per-district
instance tables, so a transform solved on thousands of road vertices applies to the
building cloud for free — no 28-point plate fit, no guess.

Objective: the median distance from our street centre lines to the nearest vertex of
their road mesh. Our window is the domain (it is the streets we hold), their cloud is
the query set, so the answer is "put their roads on our roads".

Three chiralities (as-is, flip X, flip Z), one rigid-plus-scale fit each, printed with
median, p90 and the share of our street samples inside 15 m. The winner is then scored
against the buildings: the area-weighted share of their box footprints that lands on a
road raster (3 m cells, widths per kind from the map's classTable) and the plate
residual against the map's 28 drawn footprints.

The building score is normalised by footprint area that survives inside the map and is
penalised by the area that leaves it: boxes that slide off the sheet count as off-road,
so the city cannot be shrunk or slid out of the window to buy a clean zero.

Their vertices are already in metres (the glb node's scale and translation are applied
in ref/nczoning/roads-points.json), so the solved scale should sit near 1.0.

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
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
DRAWN = os.path.join(ROOT, "public", "trace", "ncn-buildings.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "registration.json")

CELL = 3.0            # m, road raster cell for the building stage
STEP = 12.0           # m, our street sampling for the road fit
MIN_AREA = 120.0      # m2, below this they are street furniture, not buildings
MIN_HEIGHT = 6.0      # m
NEAR = 15.0           # m, "our sample is on their road"

doc = json.load(open(MAP, encoding="utf-8"))
mesh = json.load(open(PTS, encoding="utf-8"))

allp = np.array([p for b in doc["blocks"] for p in b["poly"]])
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)
WIDTH = {k: float(np.median(v["widths_m"])) for k, v in doc["classTable"].items()}
# kinds in the roads table that the class table does not name: take the width of the
# class they are a variant of
WIDTH.update({"residential": WIDTH["unclassified"], "tertiary_link": WIDTH["tertiary"],
              "trunk_link": WIDTH["trunk"]})

# our streets, sampled every ~12 m along the way, inside the window
ours = []
for r in doc["roads"]:
    p = np.array(r["p"], dtype=float)
    for i in range(len(p) - 1):
        a, b = p[i], p[i + 1]
        n = max(1, int(np.hypot(*(b - a)) / STEP))
        for t in np.linspace(0, 1, n, endpoint=False):
            q = a + (b - a) * t
            if x0 <= q[0] <= x1 and z0 <= q[1] <= z1:
                ours.append(q)
OURS = np.array(ours)
print("our street samples in the window: %d, window %.0f x %.0f m at (%.0f, %.0f)"
      % (len(OURS), x1 - x0, z1 - z0, x0, z0))

MP = np.array([[p[0], p[2]] for p in mesh["points"]], dtype=float)  # ground plane, y up in their mesh
print("their road vertices: %d, x %.0f..%.0f, z %.0f..%.0f"
      % (len(MP), MP[:, 0].min(), MP[:, 0].max(), MP[:, 1].min(), MP[:, 1].max()))


def place(P, theta, s, t, fx, fz):
    a = np.radians(theta)
    c, sn = np.cos(a), np.sin(a)
    X = (P[:, 0] * c - P[:, 1] * sn) * s
    Z = (P[:, 0] * sn + P[:, 1] * c) * s
    return np.column_stack([fx * X + t[0], fz * Z + t[1]])


def unplace(Q, theta, s, t, fx, fz):
    """Inverse of place(): a map point back in their plane. The similarity is
    orthogonal, so distances in the two frames differ by exactly `s`."""
    u = (Q[:, 0] - t[0]) / fx / s
    v = (Q[:, 1] - t[1]) / fz / s
    a = np.radians(theta)
    c, sn = np.cos(a), np.sin(a)
    return np.column_stack([u * c + v * sn, -u * sn + v * c])


TREE = cKDTree(MP)


def distances(samples, theta, s, t, fx, fz):
    d, _ = TREE.query(unplace(samples, theta, s, t, fx, fz), workers=-1)
    return d * abs(s)


# the optimiser sees a strided subset; the printed numbers come from all of them
FIT = OURS[::4]


def score(theta, s, t, fx, fz):
    d = np.clip(distances(FIT, theta, s, t, fx, fz), 0.0, 400.0)
    return float(np.median(d) + 0.002 * np.mean(d))


CHIRAL = [("as-is", 1.0, 1.0), ("flip X", -1.0, 1.0), ("flip Z", 1.0, -1.0)]
rows = []
for name, fx, fz in CHIRAL:
    g = differential_evolution(lambda v: score(v[0], v[3], v[1:3], fx, fz),
                              [(-180, 180), (-9000, 9000), (-9000, 9000), (0.9, 1.1)],
                              seed=11, popsize=15, maxiter=160, tol=1e-9, polish=False,
                              init="sobol")
    best = [g.fun, float(g.x[0]), float(g.x[1]), float(g.x[2]), float(g.x[3])]
    for start in ([best[1], best[2], best[3], best[4]], [best[1] + 180.0, *best[2:]],
                  [0.0, 0.0, 0.0, 1.0]):
        r = minimize(lambda v: score(v[0], v[3], v[1:3], fx, fz), start, method="Nelder-Mead",
                     options={"xatol": 1e-4, "fatol": 1e-9, "maxiter": 6000})
        if r.fun < best[0]:
            best = [r.fun, float(r.x[0]), float(r.x[1]), float(r.x[2]), float(r.x[3])]
    d = distances(OURS, best[1], best[4], (best[2], best[3]), fx, fz)
    rows.append({"chirality": name, "fx": fx, "fz": fz, "rotation_deg": best[1], "dx": best[2],
                 "dz": best[3], "scale": best[4], "median_m": float(np.median(d)),
                 "p90_m": float(np.percentile(d, 90)), "share_within_15m": float((d < NEAR).mean())})

print("\n=== their road mesh against our streets ===")
print("%-8s %9s %8s %10s %10s %8s %8s %10s"
      % ("chirality", "rotation", "scale", "dx", "dz", "median", "p90", "within 15"))
for r in rows:
    print("%-8s %9.2f %8.5f %10.1f %10.1f %7.2fm %7.2fm %9.0f%%"
          % (r["chirality"], r["rotation_deg"], r["scale"], r["dx"], r["dz"],
             r["median_m"], r["p90_m"], 100 * r["share_within_15m"]))

win = min(rows, key=lambda r: r["median_m"])
print("\nwinner: %s, rotation %.2f deg, scale %.5f, d (%+.1f, %+.1f), median %.2f m, p90 %.2f m, %.0f %% within %d m"
      % (win["chirality"], win["rotation_deg"], win["scale"], win["dx"], win["dz"],
         win["median_m"], win["p90_m"], 100 * win["share_within_15m"], NEAR))
print("scale against 1.0 (their vertices are already metres): %+.2f %%" % (100 * (win["scale"] - 1.0)))
