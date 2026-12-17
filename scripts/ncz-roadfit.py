"""Fit their road mesh to our street network, and carry that transform to the buildings.

`3dmap_roads.glb` is their own road mesh. `ref/nczoning/roads-points.json` holds its
ground-plane vertices with the glb node's scale and translation already applied, so the
numbers are metres and the solved scale should land near 1.0.

Objective: the distance from our street centre lines to their nearest road vertex — our
window is the domain (it is the streets we hold), their cloud is what we move. The
distance saturates at half a road's width (their vertices sit on ribbon edges, not on
centrelines), so a median over it is close to flat in rotation and cannot be optimised
directly. The solve therefore runs on a coverage kernel, exp(-(d/12 m)^2), which only
pays where a vertex is actually near a street, and the table reports the plain metrics.

Search: chirality (as-is, flip X, flip Z) x rotation over all 360 deg x translation over
the whole of their mesh x scale. Translation and rotation are seeded globally by FFT
cross-correlation of the two point sets at 12 m cells (a local search lands in the flat
basin and reports 10 m for any angle), then refined by Nelder-Mead on the kernel and by
ICP on the correspondences.

The winner is then scored against the buildings: the area-weighted share of their box
footprints landing on a road raster (3 m cells, widths per kind from the map's
classTable), and the plate residual against the map's 28 drawn footprints. The share is
normalised by the footprint area that stays inside the map and penalised by the area that
leaves it — boxes sliding off the sheet count as off-road, so the city cannot be shrunk
or slid out of the window to buy a clean zero.

Note on the last stage: same transform, applied to the instance tables' ground plane
(x, y) read as the glb plane's (x, -y), which is the axis swap their own exporter makes
(see ncz-instances.py, CET -> Three.js). If the mesh and the instance tables do not share
a frame, the plate residual is what shows it, and it is printed next to the rotation the
plates themselves ask for.

Output: printed table; with --write, ref/nczoning/registration.json.
"""
import json
import os
import sys

import numpy as np
from numpy.fft import irfft2, rfft2
from scipy.optimize import minimize
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
PTS = os.path.join(ROOT, "ref", "nczoning", "roads-points.json")
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
DRAWN = os.path.join(ROOT, "public", "trace", "ncn-buildings.json")
OUT = os.path.join(ROOT, "ref", "nczoning", "registration.json")

STEP = 12.0        # m, our streets sampled this often along each way
NEAR = 15.0        # m, "our sample is on their road"
KERNEL = 12.0      # m, width of the coverage kernel the solve maximises
COARSE = 12.0      # m, cell of the FFT cross-correlation
ROT_STEP = 15.0    # deg, rotation step of the correlation sweep
CELL = 3.0         # m, road raster cell for the building stage
MIN_AREA = 120.0   # m2, below this they are street furniture, not buildings
MIN_HEIGHT = 6.0   # m

doc = json.load(open(MAP, encoding="utf-8"))
mesh = json.load(open(PTS, encoding="utf-8"))

allp = np.array([p for b in doc["blocks"] for p in b["poly"]])
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)

WIDTH = {k: float(np.median(v["widths_m"])) for k, v in doc["classTable"].items()}
# kinds the roads table uses that the class table does not name: take the width of the
# class they are a variant of
WIDTH.update({"residential": WIDTH["unclassified"], "tertiary_link": WIDTH["tertiary"],
              "trunk_link": WIDTH["trunk"]})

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
FIT = OURS[::4]   # the optimiser sees a stride of it; the table is computed on all
print("our street samples in the window: %d, window %.0f x %.0f m at (%.0f, %.0f)"
      % (len(OURS), x1 - x0, z1 - z0, x0, z0))

MP = np.array([[p[0], p[2]] for p in mesh["points"]], dtype=float)  # ground plane, y up
print("their road vertices: %d, x %.0f..%.0f, z %.0f..%.0f"
      % (len(MP), MP[:, 0].min(), MP[:, 0].max(), MP[:, 1].min(), MP[:, 1].max()))
TREE = cKDTree(MP)


def place(P, theta, s, t, fx, fz):
    a = np.radians(theta)
    c, sn = np.cos(a), np.sin(a)
    X = (P[:, 0] * c - P[:, 1] * sn) * s
    Z = (P[:, 0] * sn + P[:, 1] * c) * s
    return np.column_stack([fx * X + t[0], fz * Z + t[1]])


def unplace(Q, theta, s, t, fx, fz):
    """Inverse of place(). The similarity is orthogonal, so distances in the two frames
    differ by exactly `s`."""
    u = (Q[:, 0] - t[0]) / fx / s
    v = (Q[:, 1] - t[1]) / fz / s
    a = np.radians(theta)
    c, sn = np.cos(a), np.sin(a)
    return np.column_stack([u * c + v * sn, -u * sn + v * c])


def distances(Q, theta, s, t, fx, fz):
    d, _ = TREE.query(unplace(Q, theta, s, t, fx, fz), workers=-1)
    return d * abs(s)


def coverage(theta, s, t, fx, fz, pts=None):
    d = distances(FIT if pts is None else pts, theta, s, t, fx, fz)
    return float(np.mean(np.exp(-(d / KERNEL) ** 2)))


# ---- stage 1: global seed by FFT cross-correlation -------------------------
# One grid, both point sets rasterised into it, correlation over every translation at
# once. The kernel is blunt on purpose: it only has to hand stage 2 a basin.
_FR = COARSE
_ORIGIN = (min(MP[:, 0].min(), x0) - 3000.0, min(MP[:, 1].min(), z0) - 3000.0)
_SPAN = 2048   # cells of 12 m: 24.6 km, wider than the whole mesh plus any shift


def _splat(P, r=1):
    i = np.round((P[:, 1] - _ORIGIN[1]) / _FR).astype(int)
    j = np.round((P[:, 0] - _ORIGIN[0]) / _FR).astype(int)
    G = np.zeros((_SPAN, _SPAN), np.float32)
    for di in range(-r, r + 1):
        for dj in range(-r, r + 1):
            np.add.at(G, (np.clip(i + di, 0, _SPAN - 1), np.clip(j + dj, 0, _SPAN - 1)), 1.0)
    return G


_OURS_FFT = rfft2(_splat(OURS))


def seeds(fx, fz, keep=3):
    """Best translations for every rotation step, then the `keep` strongest peaks that
    are far apart from each other."""
    peaks = []
    for th in np.arange(0.0, 360.0, ROT_STEP):
        Q = place(MP, th, 1.0, (0.0, 0.0), fx, fz)
        C = irfft2(_OURS_FFT * np.conj(rfft2(_splat(Q))), s=(_SPAN, _SPAN))
        flat = np.argpartition(C.ravel(), -400)[-400:]
        for k in flat:
            i, j = np.unravel_index(k, C.shape)
            di = (i if i < _SPAN // 2 else i - _SPAN) * _FR
            dj = (j if j < _SPAN // 2 else j - _SPAN) * _FR
            peaks.append((float(C[i, j]), float(th), float(dj), float(di)))
    peaks.sort(reverse=True)
    out = []
    for v, th, dx, dz in peaks:
        if all(abs(((th - o[1] + 180) % 360) - 180) > ROT_STEP / 2 or
               np.hypot(dx - o[2], dz - o[3]) > 400 for o in out):
            out.append((v, th, dx, dz))
        if len(out) >= keep:
            break
    return out


def refine(th, s, t, fx, fz):
    """Nelder-Mead on the coverage kernel, then ICP on the correspondences."""
    r = minimize(lambda v: -coverage(v[0], v[3], (v[1], v[2]), fx, fz),
                 [th, t[0], t[1], s], method="Nelder-Mead",
                 options={"xatol": 1e-3, "fatol": 1e-9, "maxiter": 4000})
    th, s, t = float(r.x[0]), float(r.x[3]), (float(r.x[1]), float(r.x[2]))
    for thresh in (20.0, 16.0, 13.0, 11.0, 9.0):
        Q = place(MP, th, s, t, fx, fz)
        d, idx = cKDTree(Q).query(FIT)
        m = d < thresh
        if m.sum() < 30:
            break
        src, dst = MP[idx[m]], FIT[m]
        dst = np.column_stack([fx * dst[:, 0], fz * dst[:, 1]])
        mu_s, mu_d = src.mean(0), dst.mean(0)
        a, b = src - mu_s, dst - mu_d
        U, S, Vt = np.linalg.svd(a.T @ b)
        dch = np.sign(np.linalg.det(U @ Vt))
        R = (U @ np.diag([1.0, dch]) @ Vt).T
        s_new = float((S * np.array([1.0, dch])).sum() / (a ** 2).sum())
        tt = mu_d - s_new * (R @ mu_s)
        th = float(np.degrees(np.arctan2(R[1, 0], R[0, 0])))
        s, t = s_new, (float(fx * tt[0]), float(fz * tt[1]))
    return th, s, t


# ---- stage 2: one fit per chirality ---------------------------------------
CHIRAL = [("as-is", 1.0, 1.0), ("flip X", -1.0, 1.0), ("flip Z", 1.0, -1.0)]
rows = []
for name, fx, fz in CHIRAL:
    best = None
    for _, th, dx, dz in seeds(fx, fz, keep=3):
        cand = refine(th, 1.0, (dx, dz), fx, fz)
        if best is None or coverage(*cand, fx, fz) > coverage(*best, fx, fz):
            best = cand
    th, s, t = best
    d = distances(OURS, th, s, (t[0], t[1]), fx, fz)
    rows.append({"chirality": name, "fx": fx, "fz": fz, "rotation_deg": th,
                 "dx": t[0], "dz": t[1], "scale": s, "median_m": float(np.median(d)),
                 "p90_m": float(np.percentile(d, 90)),
                 "share_within_15m": float((d < NEAR).mean())})
    print("  %-7s solved rotation %8.2f deg  scale %.5f  t (%+9.1f, %+9.1f)"
          % (name, th, s, t[0], t[1]))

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
print("scale against 1.0 (their vertices are already metres): %+.2f %%"
      % (100 * (win["scale"] - 1.0)))

# ---- stage 3: the buildings, under that same transform ----------------------
NX = int((x1 - x0) / CELL) + 1
NZ = int((z1 - z0) / CELL) + 1
cx = x0 + np.arange(NX) * CELL
cz = z0 + np.arange(NZ) * CELL
road = np.zeros((NZ, NX), dtype=bool)
for r in doc["roads"]:
    p = np.array(r["p"], dtype=float)
    half = WIDTH.get(r["k"], 12.0) / 2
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
        road[j0:j1, i0:i1] |= (X - (a[0] + u * dx)) ** 2 + (Z - (a[1] + u * dz)) ** 2 <= half * half
print("\nroad raster: %d x %d cells of %.0f m over the window, %.1f %% of it is road"
      % (NX, NZ, CELL, 100 * road.mean()))

inst = json.load(open(INST, encoding="utf-8"))
BX = np.array([b["x"] for d in inst.values() for b in d["instances"]])
BY = np.array([b["y"] for d in inst.values() for b in d["instances"]])
BW = np.array([b["w"] for d in inst.values() for b in d["instances"]])
BD = np.array([b["d"] for d in inst.values() for b in d["instances"]])
BH = np.array([b["h"] for d in inst.values() for b in d["instances"]])
BYAW = np.array([b["yaw"] for d in inst.values() for b in d["instances"]])

# 16 samples per footprint, area-weighted: the box is their box, the area is its own
FR = np.array([-0.375, -0.125, 0.125, 0.375])
OX, OZ = np.meshgrid(FR, FR)
OX, OZ = OX.ravel(), OZ.ravel()

TOT = 0.0     # footprint area, all boxes
INS = 0.0     # footprint area that stays on the map
ON = 0.0      # footprint area that lands on a road, inside the map only
for k in range(0, len(BX), 20000):
    bx, by, bw, bd = BX[k:k + 20000], -BY[k:k + 20000], BW[k:k + 20000], BD[k:k + 20000]
    ca, sa = np.cos(np.radians(BYAW[k:k + 20000])), np.sin(np.radians(BYAW[k:k + 20000]))
    PX = bx[:, None] + (OX[None, :] * bw[:, None]) * ca[:, None] - (OZ[None, :] * bd[:, None]) * sa[:, None]
    PZ = by[:, None] + (OX[None, :] * bw[:, None]) * sa[:, None] + (OZ[None, :] * bd[:, None]) * ca[:, None]
    Q = place(np.column_stack([PX.ravel(), PZ.ravel()]), win["rotation_deg"], win["scale"],
              (win["dx"], win["dz"]), win["fx"], win["fz"])
    wgt = np.repeat(bw * bd, 16) / 16
    i = np.round((Q[:, 0] - x0) / CELL).astype(int)
    j = np.round((Q[:, 1] - z0) / CELL).astype(int)
    ok = (i >= 0) & (i < NX) & (j >= 0) & (j < NZ)
    TOT += wgt.sum()
    INS += (wgt * ok).sum()
    ON += (wgt * ok * road[np.clip(j, 0, NZ - 1), np.clip(i, 0, NX - 1)]).sum()

print("their boxes: %d, footprint %.2f km2" % (len(BX), TOT / 1e6))
print("footprint inside the map: %.1f %%" % (100 * INS / TOT))
print("on road / area inside the map: %.1f %%" % (100 * ON / INS))
print("on road / total footprint area (what leaves the map counts against): %.2f %%" % (100 * ON / TOT))

# the plates: their drawn footprints are ours, so the distance from a plate centre to the
# nearest placed box is a check on whether the mesh's frame is the instance frame's
drawn = json.load(open(DRAWN, encoding="utf-8"))
PLATES = np.array([b["c"] for b in drawn["buildings"]], dtype=float)
keep = (BW * BD >= MIN_AREA) & (BH >= MIN_HEIGHT)
PB = place(np.column_stack([BX[keep], -BY[keep]]), win["rotation_deg"], win["scale"],
           (win["dx"], win["dz"]), win["fx"], win["fz"])
near_win = (PB[:, 0] >= x0 - 500) & (PB[:, 0] <= x1 + 500) & (PB[:, 1] >= z0 - 500) & (PB[:, 1] <= z1 + 500)
PB = PB[near_win]
d = np.hypot(PLATES[:, None, 0] - PB[None, :, 0], PLATES[:, None, 1] - PB[None, :, 1])
idx = d.argmin(axis=1)
res = d[np.arange(len(PLATES)), idx]
print("plate residual, %d drawn footprints against %d boxes: median %.1f m, p90 %.1f m"
      % (len(PLATES), len(PB), np.median(res), np.percentile(res, 90)))

try:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import ncz_transform as X
    ref = X.place_many(np.column_stack([BX[BW * BD >= 400], -BY[BW * BD >= 400]]))
    dd = np.hypot(PLATES[:, None, 0] - ref[None, :, 0], PLATES[:, None, 1] - ref[None, :, 1])
    ridx = dd.argmin(axis=1)
    a, b = np.column_stack([BX[BW * BD >= 400], -BY[BW * BD >= 400]])[ridx], PLATES
    a, b = a - a.mean(0), b - b.mean(0)
    U, S, Vt = np.linalg.svd(a.T @ b)
    dch = np.sign(np.linalg.det(U @ Vt))
    R = (U @ np.diag([1.0, dch]) @ Vt).T
    gap = ((win["rotation_deg"] - np.degrees(np.arctan2(R[1, 0], R[0, 0]) )) + 180.0) % 360.0 - 180.0
    print("plates ask for rotation %+.2f deg in the same frame (scale %.4f); the mesh wants %+.2f deg"
          % (np.degrees(np.arctan2(R[1, 0], R[0, 0])), 1.0, win["rotation_deg"]))
    print("frame gap between the mesh and the instance tables: %+.1f deg" % gap)
except Exception as exc:   # ncz_transform changed or moved; the numbers above stand alone
    print("(frame comparison skipped: %s)" % exc)

if "--write" in sys.argv:
    a = np.radians(win["rotation_deg"])
    Rm = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    M = np.array([[win["fx"], 0.0], [0.0, win["fz"]]]) @ Rm * win["scale"]
    out = {"matrix": M.tolist(), "centre_src": [0.0, 0.0],
           "centre_tgt": [win["dx"], win["dz"]],
           "flip_x": win["fx"] < 0, "flip_z": win["fz"] < 0,
           "rotation_deg": win["rotation_deg"], "scale": win["scale"],
           "road_median_m": win["median_m"], "road_p90_m": win["p90_m"],
           "road_share_within_15m": win["share_within_15m"],
           "note": ("world_xz = M @ glb_xz + centre_tgt, fitted by scripts/ncz-roadfit.py: their own "
                    "3dmap_roads.glb ground-plane vertices, placed by FFT-seeded ICP over all three "
                    "chiralities. glb plane is (x, z); the instance tables' ground plane is (x, -y) "
                    "in the same axes.")}
    json.dump(out, open(OUT, "w", encoding="utf-8"), indent=1)
    print("\nwrote %s" % OUT)
