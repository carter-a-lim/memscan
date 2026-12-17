#!/usr/bin/env python3

"""Segment the Corpo Plaza reference frame into building masses, and the roads

between them, and write the parcel table the district is built from.



Nothing here is generated. A mass is a distance-transform peak in the dark field

plus everything that grows to it before it reaches a seam; the roads are the

seams -- the bright complement -- skeletonised. The parcels are rectangles fitted

to each mass's own plateau, so every lot in the table is a building in his frame.



Usage

  python trace-from-frame.py --ref=<frame.jpg> --annot=<annotated.png> \

      --out-table=<parcels.json> --out-served=<district-parcels.json> [--overlay=<png>]



Requires numpy, scipy and pillow. It reads the reference locally and never ships

any pixel of it: the outputs are numbers (polygons, centres, sizes) and a

schematic drawn from those numbers alone.

"""

import argparse

import datetime

import json

import math

import os



import numpy as np

from PIL import Image, ImageDraw

from scipy.ndimage import (binary_dilation, binary_erosion, binary_opening,

                           distance_transform_edt, label, maximum_filter)

from scipy.spatial import cKDTree



BRIGHT = 110          # luma at or above this is a seam or a light, never a roof

SHAPE_FRAC = 0.18     # a mass's own shape: pixels this deep relative to its peak

SHAPE_RADIUS = 2.4    # ... within this many peak-depths of it

OPEN_PX = 1           # a lit rim narrower than this is roof detail, not a seam

MIN_DEPTH = 18        # px of clear roof a mass must hold: below this it is a

                      # gap between panels or a shadow, not a building

MIN_SEP = 26          # px between two mass peaks

MIN_AREA = 3000       # px^2; smaller catchments are merged into their neighbour

PLATEAU_FRAC = 0.5    # a peak's deep core, which is the lot the rectangle fits

RIM_FRAC = 1.30       # no lot may sit inside this many deck radii (the ring road)





# ---------------------------------------------------------------- measurement



def luma(rgb):

    a = rgb.astype(np.float32)

    return 0.2126 * a[:, :, 0] + 0.7152 * a[:, :, 1] + 0.0722 * a[:, :, 2]





def fit_ellipse(pts):

    x = pts[:, 0].astype(float)

    y = pts[:, 1].astype(float)

    xm, ym = x.mean(), y.mean()

    s = max(x.std(), y.std())

    u = (x - xm) / s

    v = (y - ym) / s

    D = np.c_[u * u, u * v, v * v, u, v, np.ones_like(u)]

    S = D.T @ D

    C = np.zeros((6, 6))

    C[0, 2] = C[2, 0] = 2

    C[1, 1] = -1

    w, vec = np.linalg.eig(np.linalg.solve(S, C))

    idx = np.where(w > 0)[0]

    c = np.real(vec[:, idx[np.argmax(w[idx])]])

    A, B, Cc, Dd, E, F = c / c[0]

    cen = np.linalg.solve(np.array([[2 * A, B], [B, 2 * Cc]]), [-Dd, -E])

    F = A * cen[0] ** 2 + B * cen[0] * cen[1] + Cc * cen[1] ** 2 + Dd * cen[0] + E * cen[1] + F

    ev, evec = np.linalg.eigh(np.array([[A, B / 2], [B / 2, Cc]]))

    axes = np.sqrt(-F / ev)

    order = np.argsort(-axes)

    ang = math.degrees(math.atan2(evec[1, order[0]], evec[0, order[0]]))

    return np.array([cen[0] * s + xm, cen[1] * s + ym]), axes[order] * s, ang





def measure_plaza(rgb):

    r, g, b = rgb[:, :, 0].astype(np.int16), rgb[:, :, 1].astype(np.int16), rgb[:, :, 2].astype(np.int16)

    red = (r > 130) & (r - g > 55) & (r - b > 55) & (b < 110)

    cxy, squash = np.array([955.0, 540.0]), 1.0

    ys, xs = np.nonzero(red)

    axes = None

    for _ in range(8):

        er = np.hypot(xs - cxy[0], (ys - cxy[1]) / squash)

        m = (er >= 90) & (er <= 150)

        cxy, axes, ang = fit_ellipse(np.c_[xs[m], ys[m]].astype(float))

        squash = axes[1] / axes[0]

    L = luma(rgb)

    yy, xx = np.mgrid[0:L.shape[0], 0:L.shape[1]]

    er = np.hypot(xx - cxy[0], (yy - cxy[1]) / squash)

    rs = np.arange(0, 300, 2.0)

    frac = np.array([float((L[(er >= q) & (er < q + 2)] >= 100).mean()) for q in rs])

    win = (rs > 80) & (rs < 140)

    deck = float(rs[win][np.argmin(frac[win])])

    tail = rs[(rs > 140) & (frac < 0.45)]

    outer = float(tail.min()) if len(tail) else 200.0

    return {"centre": cxy, "axes": axes, "angle": float(ang), "squash": float(squash),

            "deck": deck, "outer": outer, "profile": np.c_[rs, frac].tolist(), "dots": int(m.sum())}





def measure_billboard(L, W, H):

    """The frame's largest flat lit plane: a wall of screens, not a roof.



    Found by opening the bright mask hard, so only a large continuous lit area

    survives, then keeping the widest one left of the plaza. Its rectangle is the

    only thing carried out — the wall is rebuilt as geometry, not copied.

    """

    bright = L >= 100

    big = binary_opening(bright, np.ones((17, 17)))

    lab, n = label(big)

    if n == 0:

        return None

    best = None

    for k in range(1, n + 1):

        ys, xs = np.nonzero(lab == k)

        if len(ys) < 20000:

            continue

        w = xs.max() - xs.min()

        h = ys.max() - ys.min()

        if w > 400 and h > 140 and xs.mean() < W * 0.45:

            score = w * h

            if best is None or score > best[0]:

                best = (score, float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max()), int(len(ys)))

    if not best:

        return None

    _, x0, y0, x1, y1, px = best

    return {"bbox_px": [x0, y0, x1, y1], "w_px": x1 - x0, "h_px": y1 - y0,

            "centre_px": [(x0 + x1) / 2, (y0 + y1) / 2], "px": px}





def measure_stroke(annot_path, frame_scale):

    an = np.asarray(Image.open(annot_path).convert("RGB")).astype(np.int16)

    r, g, b = an[:, :, 0], an[:, :, 1], an[:, :, 2]

    m = (r > 185) & (g > 70) & (g < 195) & (b < 115) & (r - b > 95) & (r - g > 45)

    keep = np.zeros_like(m)

    keep[140:480, 780:1120] = True

    from scipy.ndimage import binary_closing

    m = binary_closing(m & keep, np.ones((9, 9)))

    lab, n = label(m)

    sizes = np.bincount(lab.ravel())

    sizes[0] = 0

    ys, xs = np.nonzero(lab == sizes.argmax())

    bb = np.array([xs.min(), ys.min(), xs.max(), ys.max()], float) * frame_scale

    return {"bbox": bb.tolist(), "w": float(bb[2] - bb[0]), "h": float(bb[3] - bb[1]),

            "centre": [float((bb[0] + bb[2]) / 2), float((bb[1] + bb[3]) / 2)]}





# ------------------------------------------------------------------- register



def solve(K, A, cxy, model, meas, iters=60):

    """Gauss-Newton over [K, A, cx, cy]; two constraint sets, residuals per set."""

    def rows(p):

        K, A, cx, cy = p

        out = []

        bc, axes, ang = meas["centre"], meas["axes"], meas["angle"]

        for tag, r_u, scale in (("beacon", model["beacon"], 1.0),

                                ("outer", model["outer"], meas["outer"] / axes[0])):

            a, b = axes[0] * scale, axes[1] * scale

            th = math.radians(ang)

            for t in np.linspace(0, 2 * np.pi, 48, endpoint=False):

                qx = bc[0] + a * math.cos(t) * math.cos(th) - b * math.sin(t) * math.sin(th)

                qy = bc[1] + a * math.cos(t) * math.sin(th) + b * math.sin(t) * math.cos(th)

                phase = math.atan2((qy - cy) / A, qx - cx)

                mx = cx + r_u * K * math.cos(phase)

                my = cy + r_u * K * A * math.sin(phase)

                out.append((tag, math.hypot(mx - qx, my - qy)))

        ca = math.radians(model["anchor_bearing"])

        ax = cx + math.sin(ca) * model["anchor_radius"] * K

        ay = cy - math.cos(ca) * model["anchor_radius"] * K * A

        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):

            mx = ax + sx * model["anchor_w"] * K / 2

            my = ay + sy * model["anchor_d"] * K * A / 2

            qx = meas["stroke"]["centre"][0] + sx * meas["stroke"]["w"] / 2

            qy = meas["stroke"]["centre"][1] + sy * meas["stroke"]["h"] / 2

            out.append(("anchor", math.hypot(mx - qx, my - qy)))

        return out



    p = np.array([K, A, cxy[0], cxy[1]], float)

    for _ in range(iters):

        r0 = np.array([v for _, v in rows(p)])

        J = np.zeros((len(r0), 4))

        for j in range(4):

            d = np.zeros(4)

            d[j] = 1e-4 * max(1.0, abs(p[j]))

            J[:, j] = (np.array([v for _, v in rows(p + d)]) - r0) / d[j]

        step, *_ = np.linalg.lstsq(J, -r0, rcond=None)

        p += step

        if np.abs(step).max() < 1e-10:

            break

    return p, rows(p)





# ---------------------------------------------------------------- segmenting



def peaks_of(score, threshold, min_sep):

    mx = maximum_filter(score, size=2 * min_sep + 1)

    cand = (score == mx) & (score >= threshold)

    ys, xs = np.nonzero(cand)

    order = np.argsort(-score[ys, xs])

    tree = cKDTree(np.c_[ys, xs])

    taken = np.zeros(len(ys), bool)

    out = []

    for i in order:

        if taken[i]:

            continue

        out.append((int(ys[i]), int(xs[i])))

        for j in tree.query_ball_point([ys[i], xs[i]], min_sep):

            taken[j] = True

    return np.array(out, int)





def convex_hull(pts):

    """Monotone chain. The hull of a mass's plateau is the lot's outline."""

    p = sorted(map(tuple, pts))

    if len(p) < 3:

        return np.array(p)



    def cross(o, a, b):

        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])



    low, up = [], []

    for q in p:

        while len(low) >= 2 and cross(low[-2], low[-1], q) <= 0:

            low.pop()

        low.append(q)

    for q in reversed(p):

        while len(up) >= 2 and cross(up[-2], up[-1], q) <= 0:

            up.pop()

        up.append(q)

    return np.array(low[:-1] + up[:-1])





def min_area_rect(pts):

    best = None

    for t in np.radians(np.arange(0, 90, 0.5)):

        c, s = math.cos(-t), math.sin(-t)

        x = pts[:, 0] * c - pts[:, 1] * s

        y = pts[:, 0] * s + pts[:, 1] * c

        w, h = x.max() - x.min(), y.max() - y.min()

        if best is None or w * h < best[0]:

            best = (w * h, w, h, math.degrees(t), (x.max() + x.min()) / 2, (y.max() + y.min()) / 2)

    area, w, h, ang, mx, my = best

    c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))

    return w, h, ang, mx * c - my * s, mx * s + my * c





def lattice_angle(masses):

    """The district's own grid, from the masses' own rectangles.



    His blocks fall into two orthogonal families, so every angle is folded into

    [0, 90) and the median of the folded angles, weighted by plateau area, is the

    lattice. Reported, then used for every lot, so no edge chases a diagonal.

    """

    ang, wt = [], []

    for m in masses:

        a = m["angle"] % 90.0

        ang.append(a)

        wt.append(max(1.0, m["plateau"]))

    ang = np.array(ang)

    wt = np.array(wt)

    best, bestw = 17.9, -1

    for cand in np.arange(0, 90, 0.25):

        d = np.abs(((ang - cand + 45) % 90) - 45)

        w = float(wt[d < 4.0].sum())

        if w > bestw:

            best, bestw = float(cand), w

    d = np.abs(((ang - best + 45) % 90) - 45) < 4.0

    if d.any():

        v = ang[d]

        best = float(np.median(v))

    return best





def fit_boxes(pts, theta_deg, min_part=260):

    """One rectangle on the lattice; two if one cannot hold the mass.



    The split is along the mass's longer side, at the coordinate that leaves the

    larger of the two halves' short sides — an L or a T is two rectangles, never a

    diagonal.

    """

    th = math.radians(theta_deg)

    c, s_ = math.cos(-th), math.sin(-th)

    u = pts[:, 0] * c - pts[:, 1] * s_

    v = pts[:, 0] * s_ + pts[:, 1] * c

    boxes = []

    u0, u1, v0, v1 = u.min(), u.max(), v.min(), v.max()

    boxes.append((u0, u1, v0, v1))

    area1 = (u1 - u0) * (v1 - v0)

    cover = len(pts) / max(area1, 1.0)



    if cover < 0.86 and len(pts) > 2 * min_part:

        # split on whichever axis gives two populated halves

        best = None

        for axis, (lo, hi, oth) in (("u", (u0, u1, v)), ("v", (v0, v1, u))):

            cut = (lo + hi) / 2

            a = pts[(u if axis == "u" else v) <= cut]

            b = pts[(u if axis == "u" else v) > cut]

            if len(a) < min_part or len(b) < min_part:

                continue

            boxes2 = []

            tot = 0.0

            for part, sel in (("a", a), ("b", b)):

                uu = sel[:, 0] * c - sel[:, 1] * s_

                vv = sel[:, 0] * s_ + sel[:, 1] * c

                boxes2.append((uu.min(), uu.max(), vv.min(), vv.max()))

                tot += (uu.max() - uu.min()) * (vv.max() - vv.min())

            gain = len(pts) / max(tot, 1.0)

            if best is None or gain > best[0]:

                best = (gain, boxes2)

        if best and best[0] > cover * 1.06:

            boxes = best[1]

        return boxes, area1



    return boxes, area1





def segment(L, plaza, billboard=None):

    H, W = L.shape

    bright = L >= BRIGHT

    bright_o = binary_opening(bright, np.ones((OPEN_PX, OPEN_PX)))

    inside = ~bright_o

    inside[:10] = False

    inside[-10:] = False

    inside[:, :10] = False

    inside[:, -10:] = False

    yy, xx = np.mgrid[0:H, 0:W]

    inside &= np.hypot(xx - plaza["centre"][0], (yy - plaza["centre"][1]) / plaza["squash"]) > plaza["deck"] + 6

    if billboard:

        bx0, by0, bx1, by1 = billboard["bbox_px"]

        inside[int(max(0, by0 - 4)):int(min(H, by1 + 5)), int(max(0, bx0 - 4)):int(min(W, bx1 + 5))] = False

    near_bright = binary_dilation(bright, np.ones((9, 9)))

    depth = distance_transform_edt(inside)

    pk = peaks_of(depth, MIN_DEPTH, MIN_SEP)

    pk = pk[(pk[:, 0] > MIN_DEPTH) & (pk[:, 0] < H - MIN_DEPTH) &

            (pk[:, 1] > MIN_DEPTH) & (pk[:, 1] < W - MIN_DEPTH)]



    labels = np.full((H, W), -1, np.int32)

    for k, (y, x) in enumerate(pk):

        labels[y, x] = k

    for _ in range(500):

        nb = maximum_filter(labels, size=3)

        grow = (labels < 0) & inside & (nb >= 0)

        if not grow.any():

            break

        labels[grow] = nb[grow]



    # slivers are roof plant, not blocks: they join the nearest real mass

    area = np.bincount(labels[labels >= 0].ravel(), minlength=len(pk))

    big = np.where(area >= MIN_AREA)[0]

    small = np.where(area < MIN_AREA)[0]

    if len(small) and len(big):

        tb = cKDTree(pk[big])

        for k in small:

            m = labels == k

            if not m.any():

                continue

            ys, xs = np.nonzero(m)

            _, j = tb.query(np.c_[ys, xs])

            for jj in np.unique(j):

                pass

            # assign the sliver's pixels to the nearest big peak in one step

            d, j = tb.query(pk[k][None, :])

            labels[m] = big[j[0]]



    peak_depth = depth[pk[:, 0], pk[:, 1]]

    masses = []

    for k in big:

        m = labels == k

        if m.sum() < MIN_AREA:

            continue

        ys, xs = np.nonzero(m)

        plateau = depth[ys, xs] >= PLATEAU_FRAC * peak_depth[k]

        if plateau.sum() < 250:

            continue

        shape = (depth[ys, xs] >= max(1.5, SHAPE_FRAC * peak_depth[k])) &                 (np.hypot(ys - pk[k, 0], xs - pk[k, 1]) <= SHAPE_RADIUS * peak_depth[k])

        if shape.sum() < 200:

            shape = np.hypot(ys - pk[k, 0], xs - pk[k, 1]) <= SHAPE_RADIUS * peak_depth[k]

        px, py = xs[shape].astype(float), ys[shape].astype(float)

        hull = convex_hull(np.c_[px, py])

        closed = np.vstack([hull, hull[:1]])

        outline = dp(closed, 1.6)[:-1] if len(hull) > 3 else hull

        if len(outline) < 3:

            outline = hull

        w, h, ang, mx, my = min_area_rect(np.c_[px, py])

        near = near_bright[py.astype(int), px.astype(int)]

        masses.append({

            "rim": float(near.mean()),

            "shape_pts": np.c_[px, py][::3],

            "peak": [int(pk[k, 1]), int(pk[k, 0])],

            "cx": float(px.mean()), "cy": float(py.mean()),

            "w": float(w), "h": float(h), "angle": float(ang),

            "plateau": int(plateau.sum()),

            "catchment": int(m.sum()),

            "depth": float(peak_depth[k]),

            "area_px": float(w * h),

            "outline": outline,

        })

    for m in masses:

        m["area_px"] = float(m["w"] * m["h"] * (m["plateau"] / (m["w"] * m["h"])))

    masses.sort(key=lambda m: -m["plateau"])

    for i, m in enumerate(masses):

        m["id"] = f"m{i:03d}"

        m["rank"] = i

    # two lots must not hold the same ground: largest first, shrink any lot that

    # lands more than a tenth of itself on ground an earlier lot already claimed

    taken = np.zeros((H, W), bool)

    for m in masses:

        for _ in range(8):

            mask = Image.new("L", (W, H), 0)

            d = ImageDraw.Draw(mask)

            c, s_ = math.cos(math.radians(m["angle"])), math.sin(math.radians(m["angle"]))

            pts = [(m["cx"] + sx * m["w"] / 2 * c - sy * m["h"] / 2 * s_,

                    m["cy"] + sx * m["w"] / 2 * s_ + sy * m["h"] / 2 * c)

                   for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

            d.polygon(pts, fill=255)

            own = np.asarray(mask) > 0

            if own.sum() == 0:

                break

            if (own & taken).sum() / own.sum() <= 0.10:

                break

            m["w"] *= 0.94

            m["h"] *= 0.94

            m["area_px"] *= 0.94 * 0.94

        taken |= own

    return masses, inside, bright, depth





def skeleton_roads(L, masses, plaza, K, frame):

    H, W = L.shape

    bright = L >= BRIGHT

    yy, xx = np.mgrid[0:H, 0:W]

    keep = np.hypot(xx - plaza["centre"][0], (yy - plaza["centre"][1]) / plaza["squash"]) > plaza["deck"] - 2

    # a roof's own lit core is not a road; a kerb or a lit rim on its edge is

    core = Image.new("L", (W, H), 0)

    d = ImageDraw.Draw(core)

    for m in masses:

        c, s = math.cos(math.radians(m["angle"])), math.sin(math.radians(m["angle"]))

        w = max(m["w"] * 0.55, 4)

        h = max(m["h"] * 0.55, 4)

        pts = []

        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):

            dx, dy = sx * w / 2, sy * h / 2

            pts.append((m["cx"] + dx * c - dy * s, m["cy"] + dx * s + dy * c))

        d.polygon(pts, fill=255)

    core = np.asarray(core) > 0

    from scipy.ndimage import binary_closing

    road = binary_closing(bright & keep, np.ones((9, 9))) & ~core

    road = binary_erosion(binary_dilation(road, np.ones((3, 3))), np.ones((3, 3)))

    road &= ~core

    skel = thin(road)

    return trace_skeleton(skel)





def thin(mask):

    img = mask.copy()

    for _ in range(200):

        changed = False

        for step in (0, 1):

            P = np.pad(img, 1, constant_values=False)

            p2, p3, p4, p5 = P[:-2, 1:-1], P[:-2, 2:], P[1:-1, 2:], P[2:, 2:]

            p6, p7, p8, p9 = P[2:, 1:-1], P[2:, :-2], P[1:-1, :-2], P[:-2, :-2]

            B = sum(q.astype(np.uint8) for q in (p2, p3, p4, p5, p6, p7, p8, p9))

            seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2]

            A = sum(((seq[k].astype(np.uint8) == 0) & (seq[k + 1].astype(np.uint8) == 1)).astype(np.uint8)

                    for k in range(8))

            cond = img & (B >= 2) & (B <= 6) & (A == 1)

            if step == 0:

                cond &= ~(p2 & p4 & p6) & ~(p4 & p6 & p8)

            else:

                cond &= ~(p2 & p4 & p8) & ~(p2 & p6 & p8)

            if cond.any():

                img &= ~cond

                changed = True

        if not changed:

            break

    return img





def dp(pts, eps):

    if len(pts) < 3:

        return pts

    a, b = pts[0], pts[-1]

    ab = b - a

    n = math.hypot(*ab)

    d = np.abs(np.cross(ab, pts - a)) / n if n else np.hypot(*(pts - a).T)

    i = int(np.argmax(d))

    if d[i] <= eps:

        return np.array([a, b])

    return np.vstack([dp(pts[: i + 1], eps)[:-1], dp(pts[i:], eps)])





def trace_skeleton(skel, min_len=30):

    ys, xs = np.nonzero(skel)

    S = set(zip(ys.tolist(), xs.tolist()))

    nb = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]

    deg = {p: sum((p[0] + a, p[1] + b) in S for a, b in nb) for p in S}

    nodes = {p for p in S if deg[p] != 2} or ({next(iter(S))} if S else set())

    seen, chains = set(), []

    for n in nodes:

        for a, b in nb:

            q = (n[0] + a, n[1] + b)

            if q not in S or (n, q) in seen:

                continue

            chain, prev, cur = [n, q], n, q

            seen.add((n, q))

            while cur not in nodes:

                nxt = [(cur[0] + da, cur[1] + db) for da, db in nb

                       if (cur[0] + da, cur[1] + db) in S and (cur[0] + da, cur[1] + db) != prev]

                if not nxt:

                    break

                seen.add((cur, nxt[0]))

                chain.append(nxt[0])

                prev, cur = cur, nxt[0]

            seen.add((chain[-1], chain[-2]))

            chains.append(chain)

    out = []

    for ch in chains:

        if len(ch) < min_len:

            continue

        pts = np.array([(x, y) for y, x in ch], float)

        simp = dp(pts, 1.6)

        if len(simp) >= 2:

            out.append(simp)

    return out





def main():

    ap = argparse.ArgumentParser()

    ap.add_argument("--ref", default="ref/city-plan-target.jpg")

    ap.add_argument("--annot", default="ref/city-plan-annotated.png")

    ap.add_argument("--annot-width", type=float, default=1870.0)

    ap.add_argument("--out-table", default="src/islands/plan/parcels.json")

    ap.add_argument("--out-served", default="public/trace/district-parcels.json")

    ap.add_argument("--overlay", default="")

    a = ap.parse_args()



    rgb = np.asarray(Image.open(a.ref).convert("RGB"))

    H, W, _ = rgb.shape

    L = luma(rgb)

    plaza = measure_plaza(rgb)

    stroke = measure_stroke(a.annot, W / a.annot_width)

    print(f"frame {W}x{H}   plaza centre ({plaza['centre'][0]:.2f},{plaza['centre'][1]:.2f}) "

          f"squash {plaza['squash']:.4f}  deck {plaza['deck']:.0f} px  ring outer {plaza['outer']:.0f} px")

    print(f"stroke {stroke['w']:.1f} x {stroke['h']:.1f} px at ({stroke['centre'][0]:.1f},{stroke['centre'][1]:.1f})")



    # pass 1: the inherited model's proportions, which is where the disagreement shows

    inherited = dict(beacon=104.0, outer=210.0, anchor_w=2.05 * 104, anchor_d=2.32 * 104,

                     anchor_bearing=349.7, anchor_radius=2.39 * 104)

    p1, rows1 = solve(1.0, plaza["squash"], plaza["centre"], inherited, plaza | {"stroke": stroke})

    for tag in ("beacon", "outer", "anchor"):

        v = np.array([v for t, v in rows1 if t == tag])

        print(f"  pass1 {tag:7s} rms {np.sqrt((v ** 2).mean()):6.2f} px  max {v.max():6.2f}")

    print(f"  pass1 K {p1[0]:.5f}  A {p1[1]:.5f}  centre ({p1[2]:.2f},{p1[3]:.2f})")



    # the frame's own proportions at that scale become the model

    K, A, cx, cy = p1

    deck_u = plaza["deck"] / K

    beacon_u = deck_u * plaza["axes"][0] / plaza["deck"]

    outer_u = plaza["outer"] / K

    anchor_w_u = stroke["w"] / K

    anchor_d_u = stroke["h"] / (K * A)

    ax_u = (stroke["centre"][0] - cx) / K

    ay_u = (stroke["centre"][1] - cy) / (K * A)

    anchor_r_u = math.hypot(ax_u, ay_u)

    bearing_u = math.degrees(math.atan2(ax_u, -ay_u)) % 360

    fixed = dict(beacon=beacon_u, outer=outer_u, anchor_w=anchor_w_u, anchor_d=anchor_d_u,

                 anchor_bearing=bearing_u, anchor_radius=anchor_r_u)

    p2, rows2 = solve(K, A, (cx, cy), fixed, plaza | {"stroke": stroke})

    # the anchor's own placement is measured too, so it is re-derived once the

    # transform has settled: otherwise its residual carries the first pass's offset

    K2, A2, cx2, cy2 = p2

    ax_u = (stroke["centre"][0] - cx2) / K2

    ay_u = (stroke["centre"][1] - cy2) / (K2 * A2)

    fixed["anchor_radius"] = math.hypot(ax_u, ay_u)

    fixed["anchor_bearing"] = math.degrees(math.atan2(ax_u, -ay_u)) % 360

    bearing_u, anchor_r_u = fixed["anchor_bearing"], fixed["anchor_radius"]

    p2, rows2 = solve(K2, A2, (cx2, cy2), fixed, plaza | {"stroke": stroke})

    print("\npass 2, model corrected to the frame's own proportions")

    for tag in ("beacon", "outer", "anchor"):

        v = np.array([v for t, v in rows2 if t == tag])

        print(f"  pass2 {tag:7s} n {len(v):3d} rms {np.sqrt((v ** 2).mean()):6.2f} px  "

              f"max {v.max():6.2f}  bias {v.mean():6.2f}")

    K, A, cx, cy = p2

    print(f"  pass2 K {K:.5f} px/unit   A {A:.5f} (tilt {math.degrees(math.acos(min(1, A))):.1f} deg)   "

          f"centre ({cx:.2f},{cy:.2f})")

    print(f"  plaza in units: deck {deck_u:.1f}  beacon {beacon_u:.1f}  ring outer {outer_u:.1f}")

    print(f"  anchor in units: {anchor_w_u:.1f} x {anchor_d_u:.1f} at {bearing_u:.2f} deg, "

          f"{anchor_r_u:.1f} u = {anchor_r_u / deck_u:.2f} deck radii")



    billboard = measure_billboard(L, W, H)

    if billboard:

        bcw = world(*billboard["centre_px"])

        print(f"billboard {billboard['w_px']:.0f} x {billboard['h_px']:.0f} px "

              f"({100 * billboard['w_px'] * billboard['h_px'] / (W * H):.2f} % of frame) at "

              f"({bcw[0]:.0f},{bcw[1]:.0f}) u")

    masses, inside, bright, depth = segment(L, plaza, billboard)

    print(f"\nmasses {len(masses)}")

    pl = np.array([m["plateau"] for m in masses], float)

    print(f"plateau area px^2  median {np.median(pl):.0f}  q25 {np.percentile(pl, 25):.0f} "

          f"q75 {np.percentile(pl, 75):.0f}   (eq-square {math.sqrt(np.median(pl)):.1f} px)")

    c = np.array([[m["cx"], m["cy"]] for m in masses])

    d, idx = cKDTree(c).query(c, k=4)

    pitch = np.array([min(row[1:]) for row in d])

    print(f"pitch px median {np.median(pitch):.1f} = {np.median(pitch) / K:.1f} u = "

          f"{np.median(pitch) / K * 3.19:.0f} m")

    print(f"rect median {np.median([m['w'] for m in masses]) / K:.1f} x "

          f"{np.median([m['h'] for m in masses]) / K:.1f} u")



    # Heights are an inference, not a reading: the frame carries no vertical axis.

    # Two signals, both measured here. The plateau's own size says how much roof

    # the building holds; the lit band along its south flank says how much wall it

    # shows, which in a tilted aerial is what a tall mass does and a low one cannot.

    for m in masses:

        c, s_ = math.cos(math.radians(m["angle"])), math.sin(math.radians(m["angle"]))

        y_lo = m["cy"] + m["h"] / 2 * c

        strip = []

        for t in range(1, 11):

            yy_ = int(round(y_lo + t * s_))

            if 0 <= yy_ < H:

                xs_ = np.linspace(m["cx"] - m["w"] / 2 * s_, m["cx"] + m["w"] / 2 * s_, 24)

                strip.append(float(np.mean([L[yy_, int(np.clip(q, 0, W - 1))] for q in xs_])))

        flank = float(np.mean(strip)) if strip else 0.0

        base = 24.0 + 1.7 * math.sqrt(m["plateau"] / (K * K * A) or 1.0)

        m["height_m"] = round(min(320.0, base * (0.75 + 0.55 * min(1.6, flank / 90.0))), 0)

        m["flank"] = round(flank, 1)



    def world(px, py):

        return [(px - cx) / K, (py - cy) / (K * A) - 900.0]



    # The lattice: his blocks fall into two orthogonal families, so every lot is

    # a rectangle on that grid. A mass one rectangle cannot hold becomes two, on

    # the same grid — an L is two rectangles, never a diagonal.

    theta = lattice_angle(masses)

    print(f"lattice angle {theta:.2f} deg (two families)")

    parcels = []

    single = 0

    compound = 0

    kept = 0

    coverage = []

    for m in masses:

        if m["rim"] < 0.16 and m["plateau"] < 4500:

            continue  # a dark patch with no light on its edge is shadow, not a roof

        kept += 1

        boxes, _ = fit_boxes(m["shape_pts"], theta)

        if len(boxes) == 1:

            single += 1

        else:

            compound += 1

        th = math.radians(-theta)

        cth, sth = math.cos(th), math.sin(th)

        for bi, (u0, u1, v0, v1) in enumerate(boxes):

            uc, vc = (u0 + u1) / 2, (v0 + v1) / 2

            wpx, hpx = u1 - u0, v1 - v0

            # back to frame pixels: u along -theta, v along -theta + 90

            px_c = uc * cth - vc * sth

            py_c = uc * sth + vc * cth

            cw = world(px_c, py_c)

            area_u = (wpx / K) * (hpx / (K * A))

            coverage.append(m["plateau"] / max(1.0, wpx * hpx))

            corners = [world(px_c + dx, py_c + dy)

                       for dx, dy in ((-wpx / 2, -hpx / 2), (wpx / 2, -hpx / 2),

                                      (wpx / 2, hpx / 2), (-wpx / 2, hpx / 2))]

            parcels.append({

                "id": m["id"] if len(boxes) == 1 else f"{m['id']}{'ab'[bi]}",

                "pts": [[round(a, 1), round(b, 1)] for a, b in corners],

                "c": [round(cw[0], 2), round(cw[1], 2)],

                "w": round(wpx / K, 1),

                "d": round(hpx / (K * A), 1),

                "ry": round(-theta, 2),

                "area": round(area_u, 1),

                "plateau": round(m["plateau"] / (K * K * A), 1),

                "height": float(m["height_m"]),

                "flank": m["flank"],

                "rank": m["rank"],

            })

    parcels.sort(key=lambda q: -q["plateau"])

    for i, q in enumerate(parcels):

        q["rank"] = i

    print(f"lots {len(parcels)} from {kept} masses: {single} one-rectangle, {compound} compound; "

          f"plateau:rect coverage median {np.median(coverage):.2f}")



    chains = skeleton_roads(L, masses, plaza, K, (W, H))
    roads = [{"pts": [[round(v, 1) for v in world(x, y)] for x, y in ch]} for ch in chains]
    print(f"roads {len(roads)} polylines, {sum(len(r['pts']) for r in roads)} vertices")

    # The compound Carter circled is one of the masses; it is named rather than

    # special-cased, so the trace can draw his own mark over the lot it landed on.

    stroke_w = world(stroke["centre"][0], stroke["centre"][1])

    anchor_row = min(parcels, key=lambda q: math.hypot(q["c"][0] - stroke_w[0], q["c"][1] - stroke_w[1]))

    anchor_row["anchor"] = True

    anchor_pts = anchor_row["pts"]

    print(f"anchor lot {anchor_row['id']}: {anchor_row['w']:.0f} x {anchor_row['d']:.0f} u, "

          f"centre ({anchor_row['c'][0]:.0f},{anchor_row['c'][1]:.0f})")



    doc = {

        "anchor": {"id": anchor_row["id"], "pts": anchor_pts},

        "generated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),

        "source": "segmented from the reference frame by scripts/trace-from-frame.py",

        "units": {"metresPerUnit": 3.19, "note": "x east, z south; north is -z; plaza centre at (0,-900)"},

        "frame": {"w": W, "h": H, "cx": round(cx, 3), "cy": round(cy, 3), "k": round(K, 6),

                  "squash": round(A, 6), "x0": 0.0, "z0": -900.0},

        "registration": {

            "residuals_rms_px": {t: round(float(np.sqrt((np.array([v for k, v in rows2 if k == t]) ** 2).mean())), 3)

                                 for t in ("beacon", "outer", "anchor")},

            "inherited": {"beacon": inherited["beacon"], "outer": inherited["outer"],

                          "anchor_w": inherited["anchor_w"], "anchor_d": inherited["anchor_d"]},

            "corrected": {"beacon_u": round(beacon_u, 1), "outer_u": round(outer_u, 1),

                          "deck_u": round(deck_u, 1), "anchor_w_u": round(anchor_w_u, 1),

                          "anchor_d_u": round(anchor_d_u, 1), "anchor_bearing": round(bearing_u, 2),

                          "anchor_radius_u": round(anchor_r_u, 1)},

            "pass1_residuals_rms_px": {t: round(float(np.sqrt((np.array([v for k, v in rows1 if k == t]) ** 2).mean())), 3)

                                       for t in ("beacon", "outer", "anchor")},

        },

        "plaza": {"deck": round(deck_u, 1), "beacon": round(beacon_u, 1), "outer": round(outer_u, 1)},

        "billboard": None if not billboard else {

            "c": [round(v, 1) for v in world(*billboard["centre_px"])],

            "w": round(billboard["w_px"] / K, 1),

            "d": round(billboard["h_px"] / (K * A), 1),

            "ry": 0.0,

            "px": int(billboard["px"]),

            "share_of_frame": round(billboard["w_px"] * billboard["h_px"] / (W * H), 4),

        },

        "parcels": parcels,

        "roads": roads,

        "stats": {

            "count": len(parcels),

            "plateau_median_u2": round(float(np.median(pl) / (K * K * A)), 1),

            "pitch_median_u": round(float(np.median(pitch) / K), 1),

            "pitch_median_m": round(float(np.median(pitch) / K * 3.19), 0),

            "rect_median_u": [round(float(np.median([m["w"] for m in masses]) / K), 1),

                              round(float(np.median([m["h"] for m in masses]) / (K * A)), 1)],

            "road_lines": len(roads),

        },

    }

    for path in (a.out_table, a.out_served):

        os.makedirs(os.path.dirname(path), exist_ok=True)

        with open(path, "w") as f:

            json.dump(doc, f, separators=(",", ":"))

    print(f"wrote {a.out_table} and {a.out_served}")



    if a.overlay:

        im = Image.open(a.ref).convert("RGB")

        im = Image.eval(im, lambda v: int(v * 0.5))

        dr = ImageDraw.Draw(im)

        for r in roads:

            dr.line([(cx + q[0] * K, cy + (q[1] + 900) * K * A) for q in r["pts"]], fill=(255, 194, 74), width=2)

        for p in parcels:

            c, s = math.cos(math.radians(p["ry"])), math.sin(math.radians(p["ry"]))

            pts = []

            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):

                dx, dy = sx * p["w"] / 2, sy * p["d"] / 2 * A

                pts.append((cx + (p["c"][0] + dx * c - dy * s) * K, cy + (p["c"][1] + 900 + dx * s + dy * c) * K * A))

            dr.polygon(pts, outline=(0, 255, 255))

        im.save(a.overlay)

        print(f"overlay {a.overlay}")





if __name__ == "__main__":

    main()

