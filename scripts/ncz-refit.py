"""Fit the decoded instance cloud onto the map, over the whole handedness space.

Two objectives, three chiralities, one table:

  road overlap     minimise the area of decoded building footprint that lands on
                   a road. No correspondences; it is what the eye judges.
  plate procrustes rigid fit over the correspondences between the map's 28 drawn
                   plates and their nearest decoded boxes, under the same placement.

A mirrored cloud cannot be rotated onto its mirror image, so the wrong chirality
shows up as a residual floor far above the right one. Whatever wins is written to
ref/nczoning/registration.json as an explicit matrix with --write, with the fit
that produced it in the note.
"""
import json
import os
import sys

import numpy as np
from scipy.optimize import differential_evolution, minimize

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
BASE = os.path.join(ROOT, "ref", "nczoning", "registration-base.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "registration.json")
DRAWN = os.path.join(ROOT, "public", "trace", "ncn-buildings.json")

CELL = 3.0
MIN_AREA, MIN_HEIGHT = 120.0, 6.0
CHIRAL = [("as-is", 1.0, 1.0), ("flip X", -1.0, 1.0), ("flip Z", 1.0, -1.0)]

doc = json.load(open(MAP, encoding="utf-8"))
inst = json.load(open(INST, encoding="utf-8"))
base = json.load(open(BASE, encoding="utf-8"))
drawn = json.load(open(DRAWN, encoding="utf-8"))
widths = {k: float(np.median(v["widths_m"])) for k, v in doc["classTable"].items()}

CS = np.array(base["centre_src"], dtype=float)
CT = np.array(base["centre_tgt"], dtype=float)
TH0, S0 = base["rotation_deg"], base["scale"]


def rad(deg):
    a = np.radians(deg)
    return np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])


# shipped placement, frozen: this is the frame the dials on /trace operate in
SHIP = np.column_stack([
    np.array([b["x"] for d in inst.values() for b in d["instances"]]),
    np.array([b["y"] for d in inst.values() for b in d["instances"]]),
])
BOXW = np.array([b["w"] * S0 for d in inst.values() for b in d["instances"]])
BOXD = np.array([b["d"] * S0 for d in inst.values() for b in d["instances"]])
BOXH = np.array([b["h"] * S0 for d in inst.values() for b in d["instances"]])
BYAW = np.array([b["yaw"] for d in inst.values() for b in d["instances"]])
SHIPPED = (SHIP - CS) @ rad(TH0).T * S0 + CT

keep = (BOXW * BOXD >= MIN_AREA) & (BOXH >= MIN_HEIGHT)
allp = np.array([p for b in doc["blocks"] for p in b["poly"]])
x0, z0 = allp.min(axis=0) - 500
x1, z1 = allp.max(axis=0) + 500
inside_win = (SHIPPED[:, 0] >= x0) & (SHIPPED[:, 0] <= x1) & (SHIPPED[:, 1] >= z0) & (SHIPPED[:, 1] <= z1)
use = keep & inside_win
PX, PZ = SHIPPED[use, 0], SHIPPED[use, 1]
PW, PD, PY = BOXW[use], BOXD[use], BYAW[use]
AREA = PW * PD
print("boxes for the fit: %d (%.0f m2), window %.0f x %.0f m at %.0f m"
      % (use.sum(), AREA.sum(), x1 - x0, z1 - z0, CELL))

# ---- road mask -------------------------------------------------------------
NX = int((x1 - x0) / CELL) + 1
NZ = int((z1 - z0) / CELL) + 1
road = np.zeros((NZ, NX), dtype=bool)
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
        X, Z = np.meshgrid(cx[i0:i1], cz[j0:j1])
        dx, dz = b[0] - a[0], b[1] - a[1]
        L2 = dx * dx + dz * dz
        if L2 <= 0:
            continue
        u = np.clip(((X - a[0]) * dx + (Z - a[1]) * dz) / L2, 0.0, 1.0)
        d2 = (X - (a[0] + u * dx)) ** 2 + (Z - (a[1] + u * dz)) ** 2
        road[j0:j1, i0:i1] |= d2 <= half * half
print("road mask %d x %d, %.1f %% of the window is road" % (NX, NZ, 100 * road.mean()))

FR = np.array([-0.375, -0.125, 0.125, 0.375])
OX, OZ = np.meshgrid(FR, FR)
OX, OZ = (OX.ravel()[:, None] * PW[None, :]).T, (OZ.ravel()[:, None] * PD[None, :]).T
WSAMP = np.repeat(AREA, 16) / 16
TOT = AREA.sum()


def points(theta, t, fx, fz, scale=1.0):
    """Placement as the /trace dials do it: rotate, then mirror, then translate."""
    a = np.radians(theta + PY)
    ca, sa = np.cos(a)[:, None], np.sin(a)[:, None]
    a0 = np.radians(theta)
    c0, s0 = np.cos(a0), np.sin(a0)
    bx = (PX * c0 - PZ * s0) * scale
    bz = (PX * s0 + PZ * c0) * scale
    X = fx * (bx[:, None] + OX * ca - OZ * sa) + t[0]
    Z = fz * (bz[:, None] + OX * sa + OZ * ca) + t[1]
    return np.column_stack([X.ravel(), Z.ravel()])


def score(theta, t, fx, fz, scale=1.0):
    P = points(theta, t, fx, fz, scale)
    i = np.round((P[:, 0] - x0) / CELL).astype(int)
    j = np.round((P[:, 1] - z0) / CELL).astype(int)
    ok = (i >= 0) & (i < NX) & (j >= 0) & (j < NZ)
    ins = (WSAMP * ok).sum()
    np.clip(i, 0, NX - 1, out=i)
    np.clip(j, 0, NZ - 1, out=j)
    on = (road[j, i] * ok * WSAMP).sum()
    return float(on / ins + 1.2 * (1.0 - ins / TOT))


def solve(fx, fz, scale=1.0, seed=7):
    glob = differential_evolution(lambda v: score(v[0], v[1:3], fx, fz, scale),
                                 [(-45, 45), (-3000, 3000), (-3000, 3000)],
                                 seed=seed, popsize=18, maxiter=140, tol=1e-8,
                                 polish=False, init="sobol")
    best = [glob.fun, float(glob.x[0]), float(glob.x[1]), float(glob.x[2])]
    for start in ([best[1], best[2], best[3]], [0.0, 0.0, 2400.0], [best[1] - 5, *best[2:]]):
        r = minimize(lambda v: score(v[0], v[1:3], fx, fz, scale), start, method="Nelder-Mead",
                     options={"xatol": 0.002, "fatol": 1e-9, "maxiter": 8000})
        if r.fun < best[0]:
            best = [r.fun, float(r.x[0]), float(r.x[1]), float(r.x[2])]
    return best


def proc(placed, plates, with_scale):
    a = placed - placed.mean(axis=0)
    b = plates - plates.mean(axis=0)
    U, S, Vt = np.linalg.svd(a.T @ b)
    d = np.sign(np.linalg.det(U @ Vt))
    Rm = (U @ np.diag([1.0, d]) @ Vt).T
    s = float((S * np.array([1.0, d])).sum() / (a ** 2).sum()) if with_scale else 1.0
    t = plates.mean(axis=0) - s * (Rm @ placed.mean(axis=0))
    moved = (placed * s) @ Rm.T + t
    return Rm, s, np.hypot(*(moved - plates).T)


plates = np.array([b["c"] for b in drawn["buildings"]], dtype=float)
rows = []
for name, fx, fz in CHIRAL:
    best = solve(fx, fz)
    P = points(best[1], (best[2], best[3]), fx, fz)
    cxz = P.reshape(len(PX), 16, 2).mean(axis=1)
    d2 = ((plates[:, None, :] - cxz[None, :, :]) ** 2).sum(axis=2)
    idx = d2.argmin(axis=1)
    near = np.sqrt(d2[np.arange(len(plates)), idx])
    Rm, sc, res = proc(cxz[idx], plates, False)
    Rm2, sc2, res2 = proc(cxz[idx], plates, True)
    rows.append({"chirality": name, "fx": fx, "fz": fz, "overlap_pct": 100 * best[0] - 0.0,
                 "rotation_deg": best[1], "dx": best[2], "dz": best[3],
                 "plate_median": float(np.median(res)), "plate_p90": float(np.percentile(res, 90)),
                 "plate_update_deg": float(np.degrees(np.arctan2(Rm[1, 0], Rm[0, 0]))),
                 "plate_scale": float(sc2), "plate_scale_median": float(np.median(res2)),
                 "nearest_median": float(np.median(near))})
    print("  %-7s solved: rotation %8.2f deg  dx %+8.1f  dz %+8.1f  overlap %6.2f %%"
          % (name, best[1], best[2], best[3], 100 * best[0]))

print("\n=== chirality table (three flavours) ===")
print("%-8s %10s %9s %8s %8s %9s %9s %9s %9s"
      % ("chirality", "rotation", "dx", "dz", "overlap", "plate med", "plate p90", "update", "scale"))
for r in rows:
    print("%-8s %10.2f %9.1f %8.1f %7.2f%% %9.1f %9.1f %9.2f %9.4f"
          % (r["chirality"], r["rotation_deg"], r["dx"], r["dz"], r["overlap_pct"],
             r["plate_median"], r["plate_p90"], r["plate_update_deg"], r["plate_scale"]))

win = min(rows, key=lambda r: r["overlap_pct"])
print("\nwinner: %s at rotation %.2f deg, dx %+.1f, dz %+.1f, overlap %.2f %%;"
      " plate residual %.1f m median (%.1f m p90)"
      % (win["chirality"], win["rotation_deg"], win["dx"], win["dz"], win["overlap_pct"],
         win["plate_median"], win["plate_p90"]))
best = solve(win["fx"], win["fz"], 1.0)
r4 = minimize(lambda v: score(best[1], (best[2], best[3]), win["fx"], win["fz"], 1.0 + v[0]),
              [0.0], method="Nelder-Mead", options={"xatol": 1e-5, "fatol": 1e-9})
print("scale: free term wants %.5f x the shipped %.5f (%+.2f %%), overlap %.2f %% -> reported, not applied"
      % (S0 * (1 + r4.x[0]), S0, 100 * r4.x[0], 100 * r4.fun))

if "--write" in sys.argv:
    a = rad(win["rotation_deg"])
    M = np.array([[win["fx"], 0.0], [0.0, win["fz"]]]) @ a @ rad(TH0) * S0
    T = np.array([[win["fx"], 0.0], [0.0, win["fz"]]]) @ a @ CT + np.array([win["dx"], win["dz"]])
    out = {"matrix": M.tolist(), "centre_src": CS.tolist(), "centre_tgt": T.tolist(),
           "rotation_deg": win["rotation_deg"], "base_rotation_deg": TH0, "scale": S0,
           "flip_x": win["fx"] < 0, "flip_z": win["fz"] < 0,
           "overlap_pct": win["overlap_pct"], "plate_residual_m": win["plate_median"],
           "note": ("world_xy = M @ (inst_xy - centre_src) + centre_tgt, where M is a similarity with a "
                    "mirror: fit by scripts/ncz-refit.py, minimising the area of decoded footprint landing "
                    "on a road, over all three chiralities. The mirror is the y-down map frame against the "
                    "game world's right-handed (x, z).")}
    json.dump(out, open(OUT, "w", encoding="utf-8"), indent=1)
    print("\nwrote %s" % OUT)
