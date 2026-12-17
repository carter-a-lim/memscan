"""Refine Carter's dialled transform, locally, and print how far the solver moved him.

The primary statistic is the share of decoded footprint sitting on a *road
centreline* buffer (6 m wide). Buildings legitimately abut kerbs, verges and both
carriageways, so raw casing overlap is biased: minimising it drags the city off the
network instead of onto it. Nothing legitimate sits on a road centre.

His fit is nearly right, so this does not search the space: the mirror is fixed to
his choice, the rotation may move 4 degrees, each offset 60 m, and the scale is the
one term allowed to find its own value in 0.94..1.06. Objective is unchanged: the
area-weighted share of decoded building footprint that lands on a road, normalised
by the footprint that stays inside the map so sliding the city off the sheet cannot
win. The plate residual is printed as the secondary check.

Output: the deltas, and (with --write) ref/nczoning/refined.json. Nothing here
changes scripts/ncz_transform.py — a new transform is a decision, not a script
side effect.
"""
import json
import os
import sys

import numpy as np
from scipy.optimize import differential_evolution, minimize

import ncz_transform as X

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
DRAWN = os.path.join(ROOT, "public", "trace", "ncn-buildings.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "refined.json")

CELL = 3.0
CENTRE_M = 3.0  # half-width of the centreline buffer: 6 m of road centre
MIN_AREA, MIN_HEIGHT = 120.0, 6.0
B_ROT, B_T, B_S = 4.0, 60.0, (0.94, 1.06)

doc = json.load(open(MAP, encoding="utf-8"))
inst = json.load(open(INST, encoding="utf-8"))
drawn = json.load(open(DRAWN, encoding="utf-8"))
widths = {k: float(np.median(v["widths_m"])) for k, v in doc["classTable"].items()}

allp = np.array([p for b in doc["blocks"] for p in b["poly"]])
x0, z0 = allp.min(axis=0) - 300
x1, z1 = allp.max(axis=0) + 300

# ---- the boxes, out of the decoder, in Carter's frame ----------------------
P, W, D, YAW = [], [], [], []
for name, d in inst.items():
    for b in d["instances"]:
        if b["w"] * b["d"] < MIN_AREA or b["h"] < MIN_HEIGHT:
            continue
        x, z = X.place(b["x"], b["y"])
        if not (x0 <= x <= x1 and z0 <= z <= z1):
            continue
        P.append([x, z])
        W.append(b["w"])
        D.append(b["d"])
        YAW.append(X.yaw(b["yaw"]))
P = np.array(P)
W, D, YAW = np.array(W), np.array(D), np.array(YAW)
AREA = W * D
print("boxes in the window: %d, %.0f m2" % (len(P), AREA.sum()))

# ---- road raster -----------------------------------------------------------
NX = int((x1 - x0) / CELL) + 1
NZ = int((z1 - z0) / CELL) + 1
road = np.zeros((NZ, NX), dtype=bool)
centre = np.zeros((NZ, NX), dtype=bool)
cx = x0 + np.arange(NX) * CELL
cz = z0 + np.arange(NZ) * CELL
for r in doc["roads"]:
    p = np.array(r["p"], dtype=float)
    if len(p) < 2:
        continue
    half = widths.get(r["k"], 12.0) / 2
    for i in range(len(p) - 1):
        a, b = p[i], p[i + 1]
        i0, i1 = np.searchsorted(cx, (min(a[0], b[0]) - half, max(a[0], b[0]) + half))
        j0, j1 = np.searchsorted(cz, (min(a[1], b[1]) - half, max(a[1], b[1]) + half))
        if i1 <= i0 or j1 <= j0:
            continue
        Xg, Zg = np.meshgrid(cx[i0:i1], cz[j0:j1])
        dx, dz = b[0] - a[0], b[1] - a[1]
        L2 = dx * dx + dz * dz
        if L2 <= 0:
            continue
        u = np.clip(((Xg - a[0]) * dx + (Zg - a[1]) * dz) / L2, 0.0, 1.0)
        d2 = (Xg - (a[0] + u * dx)) ** 2 + (Zg - (a[1] + u * dz)) ** 2
        road[j0:j1, i0:i1] |= d2 <= half * half
        centre[j0:j1, i0:i1] |= d2 <= CENTRE_M * CENTRE_M
print("road raster %d x %d at %.0f m: %.1f %% is casing, %.1f %% is the 6 m centre buffer"
      % (NX, NZ, CELL, 100 * road.mean(), 100 * centre.mean()))

FR = np.array([-0.375, -0.125, 0.125, 0.375])
OX, OZ = np.meshgrid(FR, FR)
OX, OZ = (OX.ravel()[:, None] * W[None, :]).T, (OZ.ravel()[:, None] * D[None, :]).T
WS = np.repeat(AREA, 16) / 16
TOT = AREA.sum()
CX, CZ = P[:, 0], P[:, 1]


def score(drot, dtx, dtz, scale):
    a = np.radians(X.ROTATION_DEG + drot)
    ca, sa = np.cos(a), np.sin(a)
    bx = (CX * ca - CZ * sa) * scale
    bz = (CX * sa + CZ * ca) * scale
    ang = np.radians(X.ROTATION_DEG + drot + YAW)
    cb, sb = np.cos(ang)[:, None], np.sin(ang)[:, None]
    px = X.FLIP_X * (bx[:, None] + OX * cb - OZ * sb) + X.DX + dtx
    pz = X.FLIP_Z * (bz[:, None] + OX * sb + OZ * cb) + X.DZ + dtz
    i = np.round((px - x0) / CELL).astype(int).ravel()
    j = np.round((pz - z0) / CELL).astype(int).ravel()
    ok = (i >= 0) & (i < NX) & (j >= 0) & (j < NZ)
    inside = (WS * ok).sum()
    np.clip(i, 0, NX - 1, out=i)
    np.clip(j, 0, NZ - 1, out=j)
    onc = (centre[j, i] * ok * WS).sum() / inside
    onr = (road[j, i] * ok * WS).sum() / inside
    return float(onc + 1.2 * (1.0 - inside / TOT)), float(onr)


print("\nCarter's transform: rotation %.2f deg, dx %.1f, dz %.1f, flip_x %s, flip_z %s, scale 1.0"
      % (X.ROTATION_DEG, X.DX, X.DZ, X.FLIP_X, X.FLIP_Z))
base, base_road = score(0.0, 0.0, 0.0, 1.0)
print("  as he left it: %.2f %% of footprint on the road centre, %.2f %% on the casing"
      % (100 * base, 100 * base_road))

g = differential_evolution(lambda v: score(v[0], v[1], v[2], v[3])[0],
                           [(-B_ROT, B_ROT), (-B_T, B_T), (-B_T, B_T), B_S],
                           seed=5, popsize=24, maxiter=200, tol=1e-10, polish=False, init="sobol")
best = [float(g.fun), float(g.x[0]), float(g.x[1]), float(g.x[2]), float(g.x[3])]
for start in ([best[1], best[2], best[3], best[4]], [0.0, 0.0, 0.0, 1.0]):
    # Bounded: an unbounded Nelder-Mead wanders out of the window and finds the
    # shrink-the-city degenerate answer (it did, at scale 0.53), which puts
    # buildings inside empty land rather than on their streets.
    r = minimize(lambda v: score(*v)[0], start, method="Nelder-Mead",
                 bounds=[(-B_ROT, B_ROT), (-B_T, B_T), (-B_T, B_T), B_S],
                 options={"xatol": 1e-4, "fatol": 1e-10, "maxiter": 8000})
    if r.fun < best[0]:
        best = [float(r.fun), float(r.x[0]), float(r.x[1]), float(r.x[2]), float(r.x[3])]

print("\nsolver moved him: rotation %+0.2f deg, scale %.4f, dx %+0.1f m, dz %+0.1f m"
      % (best[1], best[4], best[2], best[3]))
print("  the fit it lands on: rotation %.2f deg, dx %.1f, dz %.1f, scale %.4f"
      % (X.ROTATION_DEG + best[1], X.DX + best[2], X.DZ + best[3], best[4]))
best_road = score(best[1], best[2], best[3], best[4])[1]
print("  footprint on the road centre: %.2f %% (was %.2f %%); on the casing: %.2f %% (was %.2f %%)"
      % (100 * best[0], 100 * base, 100 * best_road, 100 * base_road))
for name, val, lo, hi in (("rotation", best[1], -B_ROT, B_ROT), ("dx", best[2], -B_T, B_T),
                          ("dz", best[3], -B_T, B_T), ("scale", best[4], B_S[0], B_S[1])):
    edge = min(abs(val - lo), abs(hi - val)) <= 0.02 * (hi - lo)
print("" + chr(10) + "rotation sweep in his +-%.0f deg window, offsets and scale re-solved at each step:" % B_ROT)
sweep = []
for drot in np.arange(-B_ROT, B_ROT + 1e-9, B_ROT / 5):
    r = minimize(lambda v: score(drot, v[0], v[1], v[2])[0], [best[2], best[3], best[4]],
                 method="Nelder-Mead", bounds=[(-B_T, B_T), (-B_T, B_T), B_S],
                 options={"xatol": 1e-4, "fatol": 1e-10, "maxiter": 6000})
    prim, sec = score(drot, r.x[0], r.x[1], r.x[2])
    sweep.append((drot, prim, sec, r.x[0], r.x[1], r.x[2]))
    print("  rotation %+6.2f deg -> centre %.2f %%  casing %.2f %%  (scale %.4f, dx %+.1f, dz %+.1f)"
          % (X.ROTATION_DEG + drot, 100 * prim, 100 * sec, r.x[2], r.x[0], r.x[1]))
prim_sweep = np.array([s[1] for s in sweep])
arg = int(np.argmin(prim_sweep))
monotone = np.all(np.diff(prim_sweep) > 0) or np.all(np.diff(prim_sweep) < 0)
print("  minimum at %+0.2f deg (index %d of %d)" % (X.ROTATION_DEG + sweep[arg][0], arg, len(sweep)))
print("  %s" % ("MONOTONE ACROSS THE WINDOW: the objective is still biased and the argmin is not trustworthy"
                if monotone else "a clear interior minimum, so the objective is well posed here"))

print("" + chr(10) + "scale sweep, with rotation at the best fit and the offsets re-solved at each step:")
for sc in np.arange(0.85, 1.101, 0.025):
    r = minimize(lambda v: score(best[1], v[0], v[1], sc)[0], [best[2], best[3]],
                 method="Nelder-Mead", bounds=[(-B_T, B_T), (-B_T, B_T)],
                 options={"xatol": 1e-4, "fatol": 1e-10, "maxiter": 6000})
    prim, sec = score(best[1], r.x[0], r.x[1], sc)
    print("  scale %.3f -> centre %.2f %%  casing %.2f %%  (dx %+.1f, dz %+.1f)" % (sc, 100 * prim, 100 * sec, r.x[0], r.x[1]))

# secondary check: their drawn plates against the fitted boxes
plates = np.array([b["c"] for b in drawn["buildings"]], dtype=float)
from scipy.spatial import cKDTree
for label, (dr, tx, tz, sc) in (("his", (0.0, 0.0, 0.0, 1.0)), ("refined", (best[1], best[2], best[3], best[4]))):
    a = np.radians(X.ROTATION_DEG + dr)
    ca, sa = np.cos(a), np.sin(a)
    bx = (CX * ca - CZ * sa) * sc + X.DX + tx
    bz = (CX * sa + CZ * ca) * sc + X.DZ + tz
    q = np.column_stack([X.FLIP_X * (bx - X.DX - tx) + X.DX + tx, X.FLIP_Z * (bz - X.DZ - tz) + X.DZ + tz])
    d, _ = cKDTree(q).query(plates)
    print("  plate residual (%s): median %.1f m, p90 %.1f m" % (label, np.median(d), np.percentile(d, 90)))

if "--write" in sys.argv:
    json.dump({"rotation_deg": X.ROTATION_DEG + best[1], "dx": X.DX + best[2], "dz": X.DZ + best[3],
               "scale": best[4], "flip_x": X.FLIP_X, "flip_z": X.FLIP_Z,
               "road_overlap_pct": 100 * best[0], "base_overlap_pct": 100 * base,
               "bounds": {"rotation_deg": B_ROT, "metres": B_T, "scale": list(B_S)},
               "note": "local refinement of Carter's dialled transform by scripts/ncz-refit.py"},
              open(OUT, "w", encoding="utf-8"), indent=1)
    print("wrote %s" % OUT)
