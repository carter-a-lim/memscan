"""Refit the instance grid onto the map's road network, and say which objective wins.

Two fits, printed separately:

  road overlap   choose rotation, translation (and optionally scale) that minimises
                 the share of decoded building footprint landing on a road. No
                 correspondences: the objective is the thing the eye judges.
  plate procrustes  rigid fit over the correspondences between the map's 28 drawn
                 footprint plates and their nearest decoded boxes.

Writes ref/nczoning/registration.json only when asked with --write.
"""
import json
import os
import sys

import numpy as np
from scipy.optimize import minimize

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
REG = os.path.join(ROOT, "ref", "nczoning", "registration.json")
DRAWN = os.path.join(ROOT, "public", "trace", "ncn-buildings.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "registration.json")

CELL = 2.0
MIN_AREA, MIN_HEIGHT = 120.0, 6.0

doc = json.load(open(MAP, encoding="utf-8"))
inst = json.load(open(INST, encoding="utf-8"))
reg = json.load(open(REG, encoding="utf-8"))
drawn = json.load(open(DRAWN, encoding="utf-8"))

CS = np.array(reg["centre_src"])
CT = np.array(reg["centre_tgt"])
TH0, S0 = reg["rotation_deg"], reg["scale"]
widths = {k: float(np.median(v["widths_m"])) for k, v in doc["classTable"].items()}

# ---- the boxes, in instance coordinates -----------------------------------
bx, bz, bw, bd, byaw, barea = [], [], [], [], [], []
for name, d in inst.items():
    for b in d["instances"]:
        w, dd, h = b["w"] * S0, b["d"] * S0, b["h"] * S0
        if w * dd < MIN_AREA or h < MIN_HEIGHT:
            continue
        bx.append(b["x"]); bz.append(b["y"]); bw.append(w); bd.append(dd)
        byaw.append(b["yaw"]); barea.append(w * dd)
BX, BZ = np.array(bx), np.array(bz)
BW, BD = np.array(bw), np.array(bd)
BYAW, BAREA = np.array(byaw), np.array(barea)
print("boxes decoded: %d, area %.0f m2" % (len(BX), BAREA.sum()))

# sample grid inside each box: 4x4 interior points, equal area weight
FR = np.array([-0.375, -0.125, 0.125, 0.375])
OX, OZ = np.meshgrid(FR, FR)
OX, OZ = OX.ravel(), OZ.ravel()


def place(theta, s, t):
    a = np.radians(theta)
    R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    return (np.column_stack([BX, BZ]) * s) @ R.T + t, theta


def legacy(theta, s, t):
    """Only used to build the equivalent (theta, s, t) of the shipped transform."""
    a = np.radians(theta)
    R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    return R, t


R0, _ = legacy(TH0, S0, None)
T0 = CT - S0 * (R0 @ CS)

# the fit only speaks for boxes inside the window: a box outside it can never
# land on a road we hold, and counting its area would deflate every number
WIN = np.array([p for b in doc["blocks"] for p in b["poly"]])
WX0, WZ0 = WIN.min(axis=0)
WX1, WZ1 = WIN.max(axis=0)
_p = (np.column_stack([BX, BZ]) * S0) @ R0.T + T0
_in = (_p[:, 0] >= WX0 + 30) & (_p[:, 0] <= WX1 - 30) & (_p[:, 1] >= WZ0 + 30) & (_p[:, 1] <= WZ1 - 30)
BX, BZ, BW, BD, BYAW, BAREA = BX[_in], BZ[_in], BW[_in], BD[_in], BYAW[_in], BAREA[_in]
print("boxes inside the window: %d, area %.0f m2" % (len(BX), BAREA.sum()))
WSAMP = np.repeat(BAREA, len(OX)) / len(OX)
TX, TZ = BW / 2, BD / 2

# ---- road mask -------------------------------------------------------------
gx0, gz0 = np.floor(WIN.min(axis=0) / CELL) * CELL - 20
gx1, gz1 = np.ceil(WIN.max(axis=0) / CELL) * CELL + 20
NX = int((gx1 - gx0) / CELL) + 1
NZ = int((gz1 - gz0) / CELL) + 1
mask = np.zeros((NZ, NX), dtype=bool)
cx = gx0 + np.arange(NX) * CELL
cz = gz0 + np.arange(NZ) * CELL
seg = 0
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
        X, Z = np.meshgrid(cx[i0:i1], cz[j0:j1])
        dx, dz = b[0] - a[0], b[1] - a[1]
        L2 = dx * dx + dz * dz
        if L2 <= 0:
            continue
        u = np.clip(((X - a[0]) * dx + (Z - a[1]) * dz) / L2, 0.0, 1.0)
        d2 = (X - (a[0] + u * dx)) ** 2 + (Z - (a[1] + u * dz)) ** 2
        mask[j0:j1, i0:i1] |= d2 <= half * half
        seg += 1
print("road mask %d x %d at %.1f m over %.0f x %.0f m, %d segments, %.1f %% of the window is road"
      % (NX, NZ, CELL, NX * CELL, NZ * CELL, seg, 100 * mask.mean()))


def score(P):
    """Area-weighted share of the boxes' footprints that lands on road.

    Normalised by the area that stays inside the window, and with a penalty for
    area that leaves it: a transform that slides the whole city off the map has
    no roads to overlap, and without the penalty the optimiser finds exactly that
    degenerate answer (it did, at -197 deg).
    """
    i = np.round((P[:, 0] - gx0) / CELL).astype(int)
    j = np.round((P[:, 1] - gz0) / CELL).astype(int)
    ok = (i >= 0) & (i < NX) & (j >= 0) & (j < NZ)
    inside = (WSAMP * ok).sum()
    i = np.clip(i, 0, NX - 1)
    j = np.clip(j, 0, NZ - 1)
    road = (mask[j, i] * ok * WSAMP).sum()
    return float(road / inside + 1.2 * (1.0 - inside / WSAMP.sum()))


def samples(theta, s, t):
    a = np.radians(theta + BYAW)
    ca, sa = np.cos(a), np.sin(a)
    c, _ = place(theta, s, t)
    ox = OX[None, :] * TX[:, None]
    oz = OZ[None, :] * TZ[:, None]
    X = c[:, 0:1] + ox * ca[:, None] - oz * sa[:, None]
    Z = c[:, 1:2] + ox * sa[:, None] + oz * ca[:, None]
    return np.column_stack([X.ravel(), Z.ravel()])


def cost(theta, s, t):
    return score(samples(theta, s, t))


print("\n=== fit 1: road overlap, three parameters (rotation, tx, tz), scale held at %.5f ===" % S0)
base = cost(TH0, S0, T0)
print("  shipped transform: rotation %.3f deg, t (%+.1f, %+.1f) m -> %.2f %% of box area on road"
      % (TH0, T0[0], T0[1], 100 * base))

# translation only, from the shipped rotation: does a nudge explain what he sees?
best_t = None
for ddx in np.arange(-60, 61, 4.0):
    for ddz in np.arange(-60, 61, 4.0):
        c = cost(TH0, S0, T0 + [ddx, ddz])
        if best_t is None or c < best_t[0]:
            best_t = (c, ddx, ddz)
res = minimize(lambda v: cost(TH0, S0, T0 + v), [best_t[1], best_t[2]],
               method="Nelder-Mead", options={"xatol": 0.02, "fatol": 1e-6, "maxiter": 4000})
print("  translation only: best nudge (%+.1f, %+.1f) m -> %.2f %%"
      % (res.x[0], res.x[1], 100 * res.fun))

# rotation and translation together, bounded global search then a local polish
from scipy.optimize import differential_evolution
glob = differential_evolution(lambda v: cost(v[0], S0, T0 + v[1:3]),
                             [(TH0 - 30, TH0 + 30), (-110, 110), (-110, 110)],
                             seed=7, popsize=24, maxiter=120, tol=1e-7,
                             polish=False, init="sobol")
best = [glob.fun, float(glob.x[0]), float(glob.x[1]), float(glob.x[2])]
for start in ([best[1], best[2], best[3]], [TH0, res.x[0], res.x[1]], [best[1] - 1.0, best[2], best[3]]):
    r = minimize(lambda v: cost(v[0], S0, T0 + v[1:3]), start, method="Nelder-Mead",
                 options={"xatol": 0.002, "fatol": 1e-8, "maxiter": 8000})
    if r.fun < best[0]:
        best = [r.fun, float(r.x[0]), float(r.x[1]), float(r.x[2])]
print("  rotation and translation: rotation %.3f deg (was %.3f), t (%+.1f, %+.1f) m -> %.2f %%"
      % (best[1], TH0, best[2], best[3], 100 * best[0]))
print("  rotation moves %+.3f deg, city moves %.1f m" % (best[1] - TH0, float(np.hypot(best[2], best[3]))))

r4 = minimize(lambda v: cost(v[0], S0 * (1 + v[3]), T0 + v[1:3]),
              [best[1], best[2], best[3], 0.0], method="Nelder-Mead",
              options={"xatol": 0.01, "fatol": 1e-8, "maxiter": 12000})
print("  with a scale term free: rotation %.3f deg, scale %.5f (%+.2f %% of %.5f), t (%+.1f, %+.1f) -> %.2f %%"
      % (r4.x[0], S0 * (1 + r4.x[3]), 100 * r4.x[3], S0, r4.x[1], r4.x[2], 100 * r4.fun))

# ---- fit 2: plate procrustes ----------------------------------------------
print("\n=== fit 2: rigid procrustes over the 28 plate correspondences ===")


def procrustes(pts_src, pts_tgt, with_scale):
    a, b = pts_src - pts_src.mean(axis=0), pts_tgt - pts_tgt.mean(axis=0)
    U, S, Vt = np.linalg.svd(a.T @ b)
    d = np.sign(np.linalg.det(U @ Vt))
    D = np.diag([1.0, d])
    Rm = (U @ D @ Vt).T
    s = float((S * np.array([1.0, d])).sum() / (a ** 2).sum()) if with_scale else 1.0
    t = pts_tgt.mean(axis=0) - s * (Rm @ pts_src.mean(axis=0))
    moved = (pts_src * s) @ Rm.T + t
    resid = np.hypot(*(moved - pts_tgt).T)
    return Rm, s, t, resid


plates = np.array([b["c"] for b in drawn["buildings"]], dtype=float)
for label, th, s, t in (("shipped", TH0, S0, T0), ("road overlap", best[1], S0, T0 + [best[2], best[3]])):
    R, _ = legacy(th, s, None)
    placed = (np.column_stack([BX, BZ]) * s) @ R.T + t
    d2 = ((plates[:, None, :] - placed[None, :, :]) ** 2).sum(axis=2)
    idx = d2.argmin(axis=1)
    off0 = np.sqrt(d2[np.arange(len(plates)), idx])
    Rm, sc, tt, resid = procrustes(placed[idx], plates, False)
    Rm2, sc2, tt2, resid2 = procrustes(placed[idx], plates, True)
    print("  from %-13s: nearest offset median %.1f m p90 %.1f m | rigid update %+.2f deg, t (%+.1f, %+.1f),"
          " residual median %.1f m p90 %.1f m | with scale %.5f (%+.2f %%), residual median %.1f m"
          % (label, np.median(off0), np.percentile(off0, 90),
             np.degrees(np.arctan2(Rm[1, 0], Rm[0, 0])), tt[0], tt[1],
             np.median(resid), np.percentile(resid, 90), sc2, 100 * (sc2 - 1), np.median(resid2)))
    print("       absolute rotation from that fit: %.3f deg (scale %.5f)" % (th + np.degrees(np.arctan2(Rm[1, 0], Rm[0, 0])), s))

if "--write" in sys.argv:
    out = {"rotation_deg": best[1], "scale": S0, "centre_src": [0.0, 0.0],
           "centre_tgt": [float(T0[0] + best[2]), float(T0[1] + best[3])],
           "note": "world_xy = (inst_xy * scale) @ R(rotation).T + centre_tgt, fitted by minimising the "
                   "area of decoded building footprint that lands on a road"}
    json.dump(out, open(OUT, "w", encoding="utf-8"), indent=1)
    print("\nwrote %s" % OUT)
