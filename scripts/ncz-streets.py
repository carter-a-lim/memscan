"""Derive the street network from the gaps the buildings leave.

The two datasets will not register: a 6 m centreline certificate still fails at
every transform we can derive, so the streets cannot be taken from the reference
drawing. They can be taken from the buildings, which are placed by the one shared
transform in scripts/ncz_transform.py. Whatever the buildings leave uncovered is a
street, by construction -- so no box can straddle a derived centreline, and the
widths come out of the same measurement rather than out of a table.

Pipeline, all in map units (1 unit = 1.18 m, the SVG frame of public/trace/ncn-map.json):

  1. building boxes from ref/nczoning/instances.json, placed with ncz_transform,
     clipped to the block extent of the map, footprint >= 120 m2, height >= 6 m
  2. rasterised at 1.5 units/cell, dilated by 3 units so touching buildings merge,
     inverted -> corridors. Open land beyond the last building is not a street, so
     corridor further than 24 units from any building is trimmed; of what remains,
     only components at least 5 % of the largest are kept (one city, not flecks)
  3. skeletonised (skimage), walked as a pixel graph, short leaf branches pruned
     (< 20 units), junction pixels 8 units apart contracted, then chains joined
     through each junction by straightest continuation
  4. polylines emitted with their own measured half-width: distance transform of the
     corridor mask at the skeleton, plus the dilation that was taken out of it

Output: public/trace/streets-derived.json (git-ignored, local only -- the boxes are
CDPR-derived and nothing here is committed or shipped).

Gates printed at the end: boxes straddling a derived street, the width
distribution, and the distance from every reference road way to the nearest
derived centreline.
"""
import datetime
import itertools
import json
import math
import os

import numpy as np
from scipy.ndimage import binary_dilation, distance_transform_edt, label
from scipy.spatial import cKDTree
from skimage.morphology import disk, skeletonize

import ncz_transform as X

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
INST = os.path.join(ROOT, "ref", "nczoning", "instances.json")
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
OUT = os.path.join(ROOT, "public", "trace", "streets-derived.json")

CELL = 1.5             # units per raster cell
DILATE_UNITS = 3.0     # merge touching buildings, seal the gaps between them
OPEN_CAP = 24.0        # units: corridor further than this from any building is land
KEEP_SHARE = 0.05      # drop corridor components smaller than this share of the largest
STUB_UNITS = 20.0      # drop dead-end branches shorter than this
CONTRACT_UNITS = 8.0   # junction pixels this close are one junction
MIN_LINE_UNITS = 20.0  # drop a finished polyline shorter than this
RDP_EPS = 0.75         # simplify tolerance, units
MIN_AREA, MIN_HEIGHT = 120.0, 6.0
M_PER_UNIT = 1.18
OFF = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]

doc = json.load(open(MAP, encoding="utf-8"))
inst = json.load(open(INST, encoding="utf-8"))

allp = np.array([p for b in doc["blocks"] for p in b["poly"]], dtype=float)
x0, z0 = allp.min(axis=0)
x1, z1 = allp.max(axis=0)
NX = int(math.ceil((x1 - x0) / CELL)) + 1
NZ = int(math.ceil((z1 - z0) / CELL)) + 1
cx = x0 + np.arange(NX) * CELL
cz = z0 + np.arange(NZ) * CELL

# ---- 1. the boxes ----------------------------------------------------------
box = np.zeros((NZ, NX), dtype=bool)
boxes = []           # (x, z, w, d, yaw_rad) in map units, for the straddle gate
for name, d in inst.items():
    for b in d["instances"]:
        if b["w"] * b["d"] < MIN_AREA or b["h"] < MIN_HEIGHT:
            continue
        px, pz = X.place(b["x"], b["y"])
        if not (x0 <= px <= x1 and z0 <= pz <= z1):
            continue
        w, dd = b["w"] * X.SCALE, b["d"] * X.SCALE
        ry = math.radians(X.yaw(b["yaw"]))
        ca, sa = math.cos(ry), math.sin(ry)
        hw, hd = w / 2.0, dd / 2.0
        r = math.hypot(hw, hd)
        i0 = max(0, int((px - r - x0) / CELL))
        i1 = min(NX, int((px + r - x0) / CELL) + 2)
        j0 = max(0, int((pz - r - z0) / CELL))
        j1 = min(NZ, int((pz + r - z0) / CELL) + 2)
        if i1 <= i0 or j1 <= j0:
            continue
        Xg, Zg = np.meshgrid(cx[i0:i1], cz[j0:j1])
        u = (Xg - px) * ca + (Zg - pz) * sa
        v = -(Xg - px) * sa + (Zg - pz) * ca
        box[j0:j1, i0:i1] |= (np.abs(u) <= hw) & (np.abs(v) <= hd)
        boxes.append((px, pz, w, dd, ry))
print("boxes in the extent: %d, %.1f %% of the raster is building"
      % (len(boxes), 100.0 * box.mean()))

# ---- 2. corridors ----------------------------------------------------------
sealed = binary_dilation(box, disk(int(round(DILATE_UNITS / CELL))))
corridor = ~sealed
near_building = distance_transform_edt(~box) * CELL
corridor &= near_building <= OPEN_CAP
lab, ncomp = label(corridor)
sizes = np.bincount(lab.ravel())
order = np.argsort(sizes[1:])[::-1] + 1
main = sizes[order[0]]
keep = np.zeros_like(corridor)
kept = 0
for li in order:
    if sizes[li] < KEEP_SHARE * main:
        break
    keep |= lab == li
    kept += 1
print("corridor: %d components, %d kept (>= %.0f %% of the largest), %.1f %% of the extent"
      % (ncomp, kept, 100 * KEEP_SHARE, 100.0 * keep.sum() / keep.size))

# ---- 3. skeleton -> graph -> polylines -------------------------------------
skel = skeletonize(keep)


def neighbours(pix, nb):
    nb.clear()
    for p in pix:
        r, c = p
        out = []
        for dr, dc in OFF:
            q = (r + dr, c + dc)
            if q not in pix:
                continue
            # a diagonal step an orthogonal step already reaches is not a second edge
            if dr and dc and ((r + dr, c) in pix or (r, c + dc) in pix):
                continue
            out.append(q)
        nb[p] = out


def trace(pix, nb):
    """Walk the skeleton into edges between nodes (degree != 2), plus any free loops."""
    nodes = {p for p in pix if len(nb[p]) != 2}
    seen = set()
    edges = []
    for p in nodes:
        for q in nb[p]:
            if (p, q) in seen:
                continue
            path = [p, q]
            seen.add((p, q))
            seen.add((q, p))
            prev, cur = p, q
            while cur not in nodes:
                nxt = [t for t in nb[cur] if t != prev]
                if not nxt:
                    break
                step = nxt[0]
                seen.add((cur, step))
                seen.add((step, cur))
                path.append(step)
                prev, cur = cur, step
            edges.append(path)
    covered = set()
    for path in edges:
        covered |= set(path)
    left = pix - covered
    while left:
        p = next(iter(left))
        if not nb[p]:
            left.discard(p)
            continue
        path = [p]
        prev, cur = p, nb[p][0]
        while cur != p:
            path.append(cur)
            nxt = [t for t in nb[cur] if t != prev]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
        path.append(p)
        edges.append(path)
        left -= set(path)
    return nodes, edges


def plen(pts):
    a = np.asarray(pts, dtype=float)
    if len(a) < 2:
        return 0.0
    return float(np.hypot(*np.diff(a, axis=0).T).sum())


def prune_stubs(sk, pix, rounds=30):
    """Drop dead-end branches shorter than STUB_UNITS, until nothing more gives."""
    nb = {}
    dropped = 0
    for _ in range(rounds):
        neighbours(pix, nb)
        deg = {p: len(nb[p]) for p in pix}
        _, edges = trace(pix, nb)
        gone = set()
        for path in edges:
            if path[0] == path[-1] and len(path) > 2:
                continue                      # a loop has no leaf
            if (deg.get(path[0]) == 1 or deg.get(path[-1]) == 1) and plen(path) < STUB_UNITS / CELL:
                gone |= set(path)
        if not gone:
            break
        sk[np.array([p[0] for p in gone]), np.array([p[1] for p in gone])] = False
        pix -= gone
        dropped += len(gone)
    return sk, dropped


pix = {(int(r), int(c)) for r, c in zip(*np.nonzero(skel))}
skel, dropped = prune_stubs(skel, pix)
nb = {}
neighbours(pix, nb)
nodes, edges = trace(pix, nb)
print("skeleton: %d cells, %d pruned as stubs, %d edges between %d nodes"
      % (len(pix), dropped, len(edges), len(nodes)))

# junction pixels within CONTRACT_UNITS of one another are one junction
par = {}


def find(a):
    par.setdefault(a, a)
    while par[a] != a:
        par[a] = par[par[a]]
        a = par[a]
    return a


for path in edges:
    a, b = path[0], path[-1]
    if len(nb[a]) >= 3 and len(nb[b]) >= 3 and plen(path) < CONTRACT_UNITS:
        ra, rb = find(a), find(b)
        if ra != rb:
            par[ra] = rb


def node_of(p):
    return find(p) if len(nb[p]) >= 3 else p


def end_dir(path, at_start, k=14):
    pts = path if at_start else path[::-1]
    j = pts[0]
    far = pts[min(k, len(pts) - 1)]
    v = (far[0] - j[0], far[1] - j[1])
    n = math.hypot(*v)
    return (v[0] / n, v[1] / n) if n > 1e-9 else (0.0, 0.0)


# straightest continuation through each junction
by_node = {}
for i, path in enumerate(edges):
    for w in (0, 1):
        p = path[0] if w == 0 else path[-1]
        if len(nb[p]) >= 3:
            by_node.setdefault(node_of(p), []).append(((i, w), end_dir(path, w == 0)))
pair = {}
for lst in by_node.values():
    cand = []
    for a, b in itertools.combinations(lst, 2):
        if a[0][0] == b[0][0]:
            continue
        dot = a[1][0] * b[1][0] + a[1][1] * b[1][1]
        if dot < -0.3:
            cand.append((dot, a[0], b[0]))
    cand.sort()
    taken = set()
    for _, ka, kb in cand:
        if ka in taken or kb in taken:
            continue
        pair[ka] = kb
        pair[kb] = ka
        taken.add(ka)
        taken.add(kb)


def oriented(i, w):
    return edges[i] if w == 0 else edges[i][::-1]


used = set()
lines = []
for i in range(len(edges)):
    if i in used:
        continue
    used.add(i)
    path = list(oriented(i, 0))
    cur = (i, 1)
    while cur in pair:
        j, w = pair[cur]
        if j in used:
            break
        used.add(j)
        path += oriented(j, w)[1:]
        cur = (j, 1 - w)
    cur = (i, 0)
    while cur in pair:
        j, w = pair[cur]
        if j in used:
            break
        used.add(j)
        path = oriented(j, w)[1:] + path
        cur = (j, 1 - w)
    lines.append(path)


def rdp(pts, eps):
    """Douglas-Peucker, in cells."""
    if len(pts) < 3:
        return pts
    a = np.asarray(pts, dtype=float)
    keepm = np.zeros(len(a), dtype=bool)
    keepm[0] = keepm[-1] = True
    stack = [(0, len(a) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        seg = a[j] - a[i]
        L = math.hypot(*seg)
        if L < 1e-9:
            d = np.hypot(*(a[i + 1:j] - a[i]).T)
        else:
            t = np.clip(((a[i + 1:j] - a[i]) @ seg) / (L * L), 0.0, 1.0)
            d = np.hypot(*(a[i + 1:j] - (a[i] + np.outer(t, seg))).T)
        k = int(np.argmax(d))
        if d[k] > eps:
            m = i + 1 + k
            keepm[m] = True
            stack.append((i, m))
            stack.append((m, j))
    return [pts[k] for k in range(len(a)) if keepm[k]]


# ---- 4. measured half-widths ----------------------------------------------
# distance from the centreline to the corridor edge, with the 3 units of dilation
# put back on, so the width is the width of the gap between the buildings
halfw = distance_transform_edt(corridor) * CELL + DILATE_UNITS

out = []
for path in lines:
    if plen(path) < MIN_LINE_UNITS:
        continue
    hw = float(np.median([halfw[r, c] for r, c in path]))
    pts = rdp(path, RDP_EPS)
    out.append({"hw": round(hw, 2),
                "len": round(plen(path), 1),
                "p": [[round(float(x0 + c * CELL), 1), round(float(z0 + r * CELL), 1)] for r, c in pts]})

total = sum(o["len"] for o in out)
hw_all = np.array([o["hw"] for o in out])
lw = np.array([o["len"] for o in out])
print("network: %d polylines, %.0f units (%.1f km) of centreline"
      % (len(out), total, total * M_PER_UNIT / 1000.0))

json.dump({"source": "derived from the gaps between the decoded building instances, placed with scripts/ncz_transform.py",
           "derived": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
           "note": "local only: CDPR-derived geometry, never committed and never shipped",
           "units": {"map": "SVG map units of public/trace/ncn-map.json", "metres_per_unit": M_PER_UNIT},
           "fields": {"p": "polyline points [x, z] in map units",
                      "hw": "measured half-width, map units: perpendicular distance from the centreline"
                            " to the corridor edge, with the 3 units of dilation put back on",
                      "len": "centreline length, map units"},
           "extent": [round(float(x0), 1), round(float(z0), 1), round(float(x1), 1), round(float(z1), 1)],
           "cell": CELL,
           "count": len(out),
           "polylines": out},
          open(OUT, "w", encoding="utf-8"), separators=(",", ":"))

# ---- gates -----------------------------------------------------------------
print("\n-- gate 1: building boxes straddling a derived street")
M = 6  # samples per axis over each footprint
off = (np.arange(M) + 0.5) / M - 0.5
straddle = 0
share = 0.0
area_all = 0.0
for px, pz, w, dd, ry in boxes:
    ca, sa = math.cos(ry), math.sin(ry)
    gu, gv = np.meshgrid(off * w, off * dd)
    sx = px + gu * ca - gv * sa
    sz = pz + gu * sa + gv * ca
    # a box clipped by the extent has no mask outside it: only its inside counts
    inside = (sx >= x0) & (sx <= x1) & (sz >= z0) & (sz <= z1)
    if not inside.any():
        continue
    i = np.clip(np.round((sx - x0) / CELL).astype(int), 0, NX - 1)
    j = np.clip(np.round((sz - z0) / CELL).astype(int), 0, NZ - 1)
    frac = float(corridor[j, i][inside].mean())
    area = w * dd * float(inside.mean())
    area_all += area
    share += area * frac
    if frac > 0:
        straddle += 1
print("   boxes straddling a corridor: %d of %d, area share %.2f %%"
      % (straddle, len(boxes), 100.0 * share / max(area_all, 1e-9)))

print("\n-- gate 2: derived street width, 2 x the measured half-width")
w_m = 2.0 * hw_all * M_PER_UNIT
rep = np.repeat(w_m, np.maximum((lw / 5.0).astype(int), 1))   # length-weighted
print("   per polyline (%d): median %.1f  p10 %.1f  p90 %.1f  m"
      % (len(w_m), np.median(w_m), np.percentile(w_m, 10), np.percentile(w_m, 90)))
print("   length-weighted:    median %.1f  p10 %.1f  p90 %.1f  m"
      % (np.median(rep), np.percentile(rep, 10), np.percentile(rep, 90)))

print("\n-- gate 3: reference road ways against the derived centrelines")
samples = []
for o in out:
    a = np.asarray(o["p"], dtype=float)
    for u, v in zip(a[:-1], a[1:]):
        n = max(int(math.hypot(*(v - u)) / 0.5), 1)
        samples.append(u + np.outer(np.arange(n + 1) / n, v - u))
tree = cKDTree(np.vstack(samples))
dall = []
per_kind = {}
for r in doc["roads"]:
    p = np.asarray(r["p"], dtype=float)
    if len(p) == 0:
        continue
    d, _ = tree.query(p)
    dall.append(d)
    per_kind.setdefault(r["k"], []).extend(d.tolist())
dall = np.concatenate(dall) * M_PER_UNIT
print("   every way (%d ways, %d vertices): median %.1f m  p90 %.1f m"
      % (len(doc["roads"]), len(dall), np.median(dall), np.percentile(dall, 90)))
for k in sorted(per_kind, key=lambda k: -len(per_kind[k])):
    d = np.asarray(per_kind[k]) * M_PER_UNIT
    print("     %-15s %5d vertices  median %5.1f m  p90 %5.1f m"
          % (k, len(d), np.median(d), np.percentile(d, 90)))
print("   (centreline sampled every 0.5 units, so distances are good to about 0.4 m)")

print("\nwrote %s (%d polylines, %.1f KB)"
      % (os.path.relpath(OUT, ROOT), len(out), os.path.getsize(OUT) / 1024.0))
