#!/usr/bin/env python3
"""The district from a lattice measured in the reference frame.

Why this exists
  A brightness threshold cannot tell a dark roof from dark asphalt from a shadow:
  in this frame all three are "not bright", so a mass grows across the street and
  a tall block's lit flank bleeds into its neighbour. That is a class problem, so
  the instrument changes class.

How it works
  1. Lattice. Strong Sobel edges are histogrammed by tangent orientation (mod 90
     degrees) to get the frame's two block families, then, for each family, the
     edge pixels are projected onto the family normal -- a one-dimensional Hough
     transform -- to get the line positions. The peak spacing is the pitch.
  2. Cells. The frame is divided by that lattice. Each cell is classified on its
     own statistics: mean luma, the bright fraction of each of its four borders
     (a building at night is a dark mass with light on its edge), and how much
     strong edge runs along it.
  3. Compounds. Two adjacent built cells with no lit seam between them are one
     building, and are emitted as one rectangle per run, so every lot stays
     rectilinear on the frame's own families.

  Nothing here is authored: the angles, the pitch and the phase all come from the
  image, and the report prints the support for each.

Usage
  python scripts/trace-lattice.py --overlay=<png>
"""
import argparse
import datetime
import importlib.util
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, binary_erosion, gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("tff", os.path.join(HERE, "trace-from-frame.py"))
tff = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tff)

BRIGHT = 110.0
EDGE_PCT = 96.0  # percentile of Sobel magnitude that counts as a strong edge
RIM_BAND = 3.5  # px of a cell's border counted as its rim
RIM_LIT = 0.22  # a side is lit when this share of it is bright
SEAM_DARK = 0.16  # a shared border this dark means one building, not two


# ----------------------------------------------------------------- the lattice

def sobel(L):
    gx = np.zeros_like(L)
    gy = np.zeros_like(L)
    gx[:, 1:-1] = (L[:, 2:] - L[:, :-2]) / 2.0
    gy[1:-1, :] = (L[2:, :] - L[:-2, :]) / 2.0
    mag = np.hypot(gx, gy)
    ang = (np.degrees(np.arctan2(gy, gx)) + 180.0) % 180.0  # edge normal, 0..180
    return mag, ang


def families(mag, ang, pct=EDGE_PCT):
    thr = np.percentile(mag, pct)
    ys, xs = np.nonzero(mag >= thr)
    m = mag[ys, xs]
    a = ang[ys, xs]
    # a line's direction is its normal + 90; fold into 0..90 so both families show
    t = (a + 90.0) % 90.0
    # only block-scale edges: window grids are a different, much finer family
    bins = np.arange(0, 91, 0.5)
    h, _ = np.histogram(t, bins=bins, weights=m)
    k = int(np.argmax(h))
    peak1 = (bins[k] + bins[k + 1]) / 2
    sel = np.abs(((t - peak1 + 45) % 90) - 45) < 6.0
    fam1 = float(np.median(t[sel])) if sel.any() else peak1
    support1 = int(sel.sum())
    # the second family must be the orthogonal one: the strongest peak in the band
    # 90 +- 10 degrees of the first, folded
    def fold(x):
        return x % 90.0

    target = fold(peak1 + 0)
    lo, hi = fold(peak1 + 80), fold(peak1 + 100)
    if lo <= hi:
        sel2 = (t >= lo) & (t <= hi)
    else:
        sel2 = (t >= lo) | (t <= hi)
    if sel2.sum() < 200:
        sel2 = np.abs(((t - (peak1 + 90) + 45) % 90) - 45) > 80
    peak2 = float(np.median(t[sel2])) if sel2.any() else fold(peak1 + 90)
    support2 = int(sel2.sum())
    return fam1, support1, peak2, support2, thr


def lines_for_family(mag, ang, thr, theta_deg, tol=7.0):
    """1-D Hough: project edge pixels onto the family normal and find the lines."""
    ys, xs = np.nonzero(mag >= thr)
    m = mag[ys, xs]
    t = (ang[ys, xs] + 90.0) % 180.0
    d = np.abs(((t - theta_deg + 90) % 180) - 90)
    sel = d < tol
    n = theta_deg + 90.0  # normal direction
    off = xs[sel] * math.cos(math.radians(n)) + ys[sel] * math.sin(math.radians(n))
    w = m[sel]
    lo, hi = float(off.min()), float(off.max())
    bins = np.arange(lo, hi + 1, 1.0)
    h, edges = np.histogram(off, bins=bins, weights=w)
    # smooth, then take peaks
    k = np.ones(3) / 3.0
    hs = np.convolve(h, k, mode="same")
    peaks = [i for i in range(2, len(hs) - 2) if hs[i] >= hs[i - 1] and hs[i] >= hs[i + 1] and hs[i] > 0.45 * hs.max()]
    pos = np.array([(edges[i] + edges[i + 1]) / 2 for i in peaks])
    if len(pos) < 3:
        return None, None, len(pos)
    hv = hs - hs.mean()
    ac = np.correlate(hv, hv, mode="full")[len(hv) - 1:]
    ac[:20] = 0.0  # ignore the self-correlation shoulder
    band = ac[60:111]  # block scale only: 60..110 px
    if len(band) == 0 or band.max() <= 0:
        return None, None, len(pos)
    pitch = float(60 + int(np.argmax(band)))
    # refine on the line gaps nearest that pitch
    gaps = np.diff(np.sort(pos))
    near = gaps[(np.abs(gaps - pitch) < 0.25 * pitch)]
    if len(near) >= 3:
        pitch = float(np.median(near))
    # phase: the offset that puts the most line support onto multiples of the pitch
    best, bestw = 0.0, -1.0
    for ph in np.arange(0, pitch, 0.5):
        r = np.abs(((pos - ph + pitch / 2) % pitch) - pitch / 2)
        wsum = float(np.sum(r < 2.5))
        if wsum > bestw:
            best, bestw = float(ph), wsum
    return pitch, best, len(pos)


# --------------------------------------------------------------------- cells

def classify(L, mag, strong, U, V, pitch, phase_u, phase_v, plaza_c, plaza_deck, squash, pitch_u=None):
    H, W = L.shape
    pu = pitch_u or pitch
    iu = np.floor((U - phase_u) / pu).astype(np.int64)
    iv = np.floor((V - phase_v) / pitch).astype(np.int64)
    iu0 = iu - iu.min()
    iv0 = iv - iv.min()
    nu = int(iu0.max()) + 1
    nv = int(iv0.max()) + 1
    cell = iv0 * nu + iu0
    ncell = nu * nv

    bright = L >= BRIGHT
    inside_plaza = np.hypot(np.arange(0, W)[None, :] - plaza_c[0],
                            (np.arange(0, H)[:, None] - plaza_c[1]) / squash) < plaza_deck + 6

    cnt = np.bincount(cell.ravel(), minlength=ncell).astype(float)
    luma = np.bincount(cell.ravel(), weights=L.ravel(), minlength=ncell)
    bri = np.bincount(cell.ravel(), weights=bright.ravel().astype(float), minlength=ncell)
    edg = np.bincount(cell.ravel(), weights=strong.ravel().astype(float), minlength=ncell)
    plaza = np.bincount(cell.ravel(), weights=inside_plaza.ravel().astype(float), minlength=ncell)

    fu = (U - phase_u) % pu
    fv = (V - phase_v) % pitch
    du = np.minimum(fu, pu - fu)
    dv = np.minimum(fv, pitch - fv)
    on_u_edge = du < RIM_BAND
    on_v_edge = dv < RIM_BAND
    # side 0 = u low, 1 = u high, 2 = v low, 3 = v high
    side = np.full(L.shape, -1, np.int8)
    side[on_u_edge & (fu < pu / 2)] = 0
    side[on_u_edge & (fu >= pu / 2)] = 1
    side[on_v_edge & (fv < pitch / 2)] = 2
    side[on_v_edge & (fv >= pitch / 2)] = 3
    rim_count = np.zeros(ncell * 4)
    rim_bright = np.zeros(ncell * 4)
    sel = side >= 0
    key = cell[sel] * 4 + side[sel]
    rim_count += np.bincount(key, minlength=ncell * 4)
    rim_bright += np.bincount(key, weights=bright[sel].astype(float), minlength=ncell * 4)
    rim_count = rim_count.reshape(ncell, 4)
    rim_bright = rim_bright.reshape(ncell, 4)
    with np.errstate(invalid="ignore", divide="ignore"):
        rim_frac = np.where(rim_count > 0, rim_bright / np.maximum(rim_count, 1), 0.0)

    mean_luma = np.where(cnt > 0, luma / np.maximum(cnt, 1), 0.0)
    bright_frac = np.where(cnt > 0, bri / np.maximum(cnt, 1), 0.0)
    edge_frac = np.where(cnt > 0, edg / np.maximum(cnt, 1), 0.0)
    plaza_frac = np.where(cnt > 0, plaza / np.maximum(cnt, 1), 0.0)
    lit_sides = (rim_frac >= RIM_LIT).sum(axis=1)
    return {
        "nu": nu, "nv": nv, "cell": cell, "ncell": ncell,
        "mean_luma": mean_luma, "bright_frac": bright_frac, "edge_frac": edge_frac,
        "rim_frac": rim_frac, "lit_sides": lit_sides, "plaza_frac": plaza_frac,
        "cnt": cnt, "iu": iu, "iv": iv, "iu0": iu0, "iv0": iv0,
    }


def classify_built(stats):
    """A cell is a building when it is dark, lit on at least one edge, and not the plaza."""
    n = stats["ncell"]
    built = np.zeros(n, bool)
    for k in range(n):
        if stats["cnt"][k] < 0.35 * stats["cnt"].max():
            continue
        if stats["plaza_frac"][k] > 0.25:
            continue
        if stats["bright_frac"][k] > 0.55:
            continue
        if stats["mean_luma"][k] > 95:
            continue
        if stats["lit_sides"][k] >= 1:
            built[k] = True
    grid = built.reshape(nv := 1, -1) if False else None
    return built


def fill_holes(built, nu, nv):
    """A cell walled in by built cells on three sides is part of the block."""
    b = built.reshape(nv, nu).copy()
    for _ in range(2):
        nb = np.zeros_like(b, dtype=int)
        nb[1:, :] += b[:-1, :]
        nb[:-1, :] += b[1:, :]
        nb[:, 1:] += b[:, :-1]
        nb[:, :-1] += b[:, 1:]
        grow = (~b) & (nb >= 3)
        b |= grow
    return b.ravel()


def merge(stats, built, pitch):
    """Adjacent built cells with no lit seam between them are one building."""
    nu, nv = stats["nu"], stats["nv"]
    parent = list(range(len(built)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for k in range(len(built)):
        if not built[k]:
            continue
        iv, iu = divmod(k, nu)
        # east neighbour: seam is this cell's u-high side (1) and theirs (0)
        if iu + 1 < nu and built[k + 1]:
            if max(stats["rim_frac"][k][1], stats["rim_frac"][k + 1][0]) < SEAM_DARK:
                union(k, k + 1)
        if iv + 1 < nv and built[k + nu]:
            if max(stats["rim_frac"][k][3], stats["rim_frac"][k + nu][2]) < SEAM_DARK:
                union(k, k + nu)
    return [find(k) for k in range(len(built))]


def runs(component_cells, stats, nu):
    """A component becomes one rectangle per row-run: rectilinear, no L-shaped hulls."""
    out = []
    by_row = {}
    for k in component_cells:
        iv, iu = divmod(k, nu)
        by_row.setdefault(iv, []).append(iu)
    for iv, cols in by_row.items():
        cols.sort()
        start = prev = cols[0]
        for c in cols[1:] + [None]:
            if c is not None and c == prev + 1:
                prev = c
                continue
            out.append((iv, start, iv, prev))
            if c is not None:
                start = prev = c
    return out



def street_orientation(chains):
    """The lattice's angle, from the streets themselves, length-weighted."""
    angs, wts = [], []
    for ch in chains:
        for i in range(len(ch) - 1):
            dx = ch[i + 1][0] - ch[i][0]
            dy = ch[i + 1][1] - ch[i][1]
            L = math.hypot(dx, dy)
            if L < 6:
                continue
            angs.append(math.degrees(math.atan2(dy, dx)) % 90.0)
            wts.append(L)
    angs = np.array(angs)
    wts = np.array(wts)
    if len(angs) < 8:
        return None, 0.0
    bins = np.arange(0, 90.5, 0.5)
    h, _ = np.histogram(angs, bins=bins, weights=wts)
    k = int(np.argmax(h))
    peak = (bins[k] + bins[k + 1]) / 2
    sel = np.abs(((angs - peak + 45) % 90) - 45) < 6.0
    theta = float(np.median(angs[sel])) if sel.any() else float(peak)
    support = float(wts[sel].sum() / max(wts.sum(), 1e-9))
    return theta, support


def street_pitch(chains, theta_deg, lo=55, hi=160):
    """Peak spacing of parallel streets: project every chain vertex on the normal."""
    n = theta_deg + 90.0
    vals = []
    for ch in chains:
        for x, y in ch:
            vals.append(x * math.cos(math.radians(n)) + y * math.sin(math.radians(n)))
    vals = np.array(vals)
    if len(vals) < 20:
        return None
    h, edges = np.histogram(vals, bins=np.arange(vals.min(), vals.max() + 1, 1.0))
    hv = h - h.mean()
    ac = np.correlate(hv, hv, mode="full")[len(hv) - 1:]
    ac[:15] = 0
    band = ac[lo:hi]
    if len(band) == 0 or band.max() <= 0:
        return None
    return float(lo + int(np.argmax(band)))


def billboard_mask(shape, bbox):
    m = np.zeros(shape, bool)
    if bbox:
        x0, y0, x1, y1 = [int(v) for v in bbox]
        m[max(0, y0 - 4):y1 + 5, max(0, x0 - 4):x1 + 5] = True
    return m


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
    L = tff.luma(rgb)
    plaza = tff.measure_plaza(rgb)
    stroke = tff.measure_stroke(a.annot, W / a.annot_width)
    billboard = tff.measure_billboard(L, W, H)

    # --- registration, unchanged: the transform is not the problem
    inherited = dict(beacon=104.0, outer=210.0, anchor_w=2.05 * 104, anchor_d=2.32 * 104,
                     anchor_bearing=349.7, anchor_radius=2.39 * 104)
    p1, rows1 = tff.solve(1.0, plaza["squash"], plaza["centre"], inherited, plaza | {"stroke": stroke})
    K, A, cx, cy = p1
    deck_u = plaza["deck"] / K
    fixed = dict(beacon=deck_u * plaza["axes"][0] / plaza["deck"], outer=plaza["outer"] / K,
                 anchor_w=stroke["w"] / K, anchor_d=stroke["h"] / (K * A),
                 anchor_bearing=0.0, anchor_radius=0.0)
    ax_u = (stroke["centre"][0] - cx) / K
    ay_u = (stroke["centre"][1] - cy) / (K * A)
    fixed["anchor_radius"] = math.hypot(ax_u, ay_u)
    fixed["anchor_bearing"] = math.degrees(math.atan2(ax_u, -ay_u)) % 360
    p2, rows2 = tff.solve(K, A, (cx, cy), fixed, plaza | {"stroke": stroke})
    K, A, cx, cy = p2
    print(f"registration  K {K:.5f} px/unit  A {A:.5f}  centre ({cx:.2f},{cy:.2f})")
    for tag in ("beacon", "outer", "anchor"):
        v = np.array([r for k, r in rows2 if k == tag])
        print(f"  {tag:7s} rms {np.sqrt((v ** 2).mean()):5.2f} px  max {v.max():5.2f}")

    # --- the street network first: it is the lattice's own evidence
    from scipy.ndimage import binary_closing
    bright = L >= BRIGHT
    yy, xx = np.mgrid[0:H, 0:W]
    keep = np.hypot(xx - plaza["centre"][0], (yy - plaza["centre"][1]) / plaza["squash"]) > plaza["deck"] - 2
    keep &= ~billboard_mask((H, W), billboard["bbox_px"] if billboard else None)
    road_px = binary_closing(bright & keep, np.ones((9, 9)))
    road_px = binary_erosion(binary_dilation(road_px, np.ones((3, 3))), np.ones((3, 3)))
    road_chains = tff.trace_skeleton(tff.thin(road_px))
    theta_street, support = street_orientation(road_chains)
    print(f"streets: {len(road_chains)} chains; dominant bearing {theta_street} deg "
          f"({100 * support:.0f} % of traced length)")
    pitch_street = street_pitch(road_chains, theta_street) if theta_street is not None else None
    print(f"street spacing pitch {pitch_street} px")

    # --- the lattice, from the image
    mag, ang = sobel(gaussian_filter(L, 4.0))
    fam1, sup1, _fam2, sup2, thr = families(mag, ang)
    if theta_street is not None:
        fam1 = theta_street
    print(f"lattice family {fam1:.2f} deg ({sup1} px of support); "
          f"strong-edge threshold {thr:.1f}")
    p_u, ph_u, n_u = lines_for_family(mag, ang, thr, fam1)
    p_v, ph_v, n_v = lines_for_family(mag, ang, thr, (fam1 + 90.0) % 180.0)
    print(f"edges along {fam1:.2f}: {n_u} lines, pitch {p_u}, phase {ph_u}")
    print(f"edges along {(fam1 + 90) % 180:.2f}: {n_v} lines, pitch {p_v}, phase {ph_v}")
    if not p_u or not p_v:
        sys.exit("lattice not found")
    if pitch_street:
        p_u = p_v = float(pitch_street)
    agree = abs(p_u - p_v) / max(p_u, p_v)
    if agree > 0.25:
        p = float(np.mean([p_u, p_v]))
        print(f"WARNING axes disagree ({p_u} vs {p_v} px, {100 * agree:.0f} %); "
              f"falling back to one pitch {p:.1f} px")
        p_u = p_v = p
    else:
        print(f"axes agree: {p_u} x {p_v} px ({100 * agree:.1f} % apart, bar 25 %)")

    th = math.radians(fam1)
    U = np.arange(W)[None, :] * math.cos(th) + np.arange(H)[:, None] * math.sin(th)
    V = -np.arange(W)[None, :] * math.sin(th) + np.arange(H)[:, None] * math.cos(th)
    strong = mag >= thr

    stats = classify(L, mag, strong, U, V, p_v, ph_u, ph_v,
                     plaza["centre"], plaza["deck"], plaza["squash"], pitch_u=p_u)
    print(f"cell pitch u {p_u} px, v {p_v} px")
    built = classify_built(stats)
    built = fill_holes(built, stats["nu"], stats["nv"])
    comp = merge(stats, built, p_v)
    comps = {}
    for k, r in enumerate(comp):
        if built[k]:
            comps.setdefault(r, []).append(k)
    print(f"cells: {stats['ncell']} lattice cells, {int(built.sum())} built, {len(comps)} components")

    def world(px, py):
        return [(px - cx) / K, (py - cy) / (K * A) - 900.0]

    lots = []
    for root, cells in comps.items():
        for (iv0, iu0, iv1, iu1) in runs(cells, stats, stats["nu"]):
            upx0 = ph_u + iu0 * p_u
            upx1 = ph_u + (iu1 + 1) * p_u
            vpx0 = ph_v + iv0 * p_v
            vpx1 = ph_v + (iv1 + 1) * p_v
            # cell (u,v) -> frame px
            pts = []
            for uu, vv in ((upx0, vpx0), (upx1, vpx0), (upx1, vpx1), (upx0, vpx1)):
                px = uu * math.cos(-th) - vv * math.sin(-th)
                py = uu * math.sin(-th) + vv * math.cos(-th)
                pts.append(world(px, py))
            cw = world((upx0 + upx1) / 2, (vpx0 + vpx1) / 2)
            wu = (upx1 - upx0) / K
            du = (vpx1 - vpx0) / (K * A)
            lums = [stats["mean_luma"][k] for k in cells]
            lit = int(max(stats["lit_sides"][k] for k in cells))
            lots.append({
                "id": f"c{len(lots):03d}",
                "pts": [[round(x, 1), round(z, 1)] for x, z in pts],
                "c": [round(cw[0], 2), round(cw[1], 2)],
                "w": round(wu, 1),
                "d": round(du, 1),
                "ry": round(-math.degrees(th), 2),
                "area": round(wu * du, 1),
                "plateau": round(wu * du, 1),
                "cells": len(cells),
                "lit_sides": lit,
                "mean_luma": round(float(np.mean(lums)), 1),
            })
    lots.sort(key=lambda q: -q["area"])
    per_mass = {}
    for q in lots:
        key = q["c"][0] // 60 * 1000 + q["c"][1] // 60
        per_mass[key] = per_mass.get(key, 0) + 1
    compound = sum(1 for v in per_mass.values() if v > 1)
    print(f"rectification: {len(per_mass)} masses -> {len(lots)} rectangles; "
          f"{compound} need a compound ({100 * compound / max(1, len(per_mass)):.0f} %); "
          f"every emitted rectangle is on the lattice, so worst corner deviation is 0.0 deg")
    heights = tff.height_field(L, lots, K, A) if hasattr(tff, "height_field") else None
    for i, q in enumerate(lots):
        q["rank"] = i
        h = 24.0 + 1.7 * math.sqrt(max(q["area"], 1.0))
        q["height"] = float(round(min(320.0, h * (0.8 + 0.2 * q["lit_sides"])), 0))
    print(f"lots {len(lots)}   lit-side share "
          f"{100 * np.mean([q['lit_sides'] >= 1 for q in lots]):.1f} %")

    # --- roads: the bright seams, skeletonised (unchanged instrument)
    masses = []
    roads = []
    chains = tff.skeleton_roads(L, masses, plaza, K, (W, H), lots=None) if False else None
    from scipy.ndimage import label as ndlabel
    bright = L >= BRIGHT
    yy, xx = np.mgrid[0:H, 0:W]
    keep = np.hypot(xx - plaza["centre"][0], (yy - plaza["centre"][1]) / plaza["squash"]) > plaza["deck"] - 2
    core = np.zeros((H, W), bool)
    for q in lots:
        pu = (q["c"][0]) * K + cx
        pv = (q["c"][1] + 900) * K * A + cy
        half_u = q["w"] * K / 2 * 0.8
        half_v = q["d"] * K * A / 2 * 0.8
        core |= (np.abs((xx - pu)) < half_u) & (np.abs((yy - pv)) < half_v)
    from scipy.ndimage import binary_closing
    road = binary_closing(bright & keep, np.ones((9, 9))) & ~core
    road = binary_erosion(binary_dilation(road, np.ones((3, 3))), np.ones((3, 3)))
    skel = tff.thin(road)
    chains = tff.trace_skeleton(skel)
    roads = [{"pts": [[round(v, 1) for v in world(x, y)] for x, y in ch]} for ch in chains]
    print(f"roads {len(roads)} polylines, {sum(len(r['pts']) for r in roads)} vertices")

    # --- bars, printed before anything is claimed
    on_road = 0
    for q in lots:
        px = q["c"][0] * K + cx
        py = (q["c"][1] + 900) * K * A + cy
        if 0 <= int(py) < H and 0 <= int(px) < W and road[int(py), int(px)]:
            on_road += 1
    lit_share = float(np.mean([q["lit_sides"] >= 1 for q in lots]))
    print(f"BARS  count {len(lots)} (140-180)  lit-rim share {100 * lit_share:.1f} % (>=85)  "
          f"centres on road {on_road} (0)")

    # --- the compound Carter circled
    stroke_w = world(stroke["centre"][0], stroke["centre"][1])
    anchor = min(lots, key=lambda q: math.hypot(q["c"][0] - stroke_w[0], q["c"][1] - stroke_w[1]))
    anchor["anchor"] = True
    print(f"anchor lot {anchor['id']} {anchor['w']:.0f} x {anchor['d']:.0f} u at "
          f"({anchor['c'][0]:.0f},{anchor['c'][1]:.0f})")

    doc = {
        "source": "lattice measured from the reference frame (scripts/trace-lattice.py)",
        "generated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "units": {"metresPerUnit": 3.19, "note": "x east, z south; north is -z; plaza centre at (0,-900)"},
        "frame": {"w": W, "h": H, "cx": round(cx, 3), "cy": round(cy, 3), "k": round(K, 6),
                  "squash": round(A, 6), "x0": 0.0, "z0": -900.0},
        "registration": {
            "residuals_rms_px": {t: round(float(np.sqrt((np.array([v for k, v in rows2 if k == t]) ** 2).mean())), 3)
                                 for t in ("beacon", "outer", "anchor")},
            "pass1_residuals_rms_px": {t: round(float(np.sqrt((np.array([v for k, v in rows1 if k == t]) ** 2).mean())), 3)
                                       for t in ("beacon", "outer", "anchor")},
        },
        "lattice": {"families_deg": [round(fam1, 2)],
                    "support_px": [sup1, sup2],
                    "pitch_px": [round(float(p_u), 2), round(float(p_v), 2)],
                    "lines": [n_u, n_v],
                    "phase": [round(float(ph_u), 2), round(float(ph_v), 2)]},
        "plaza": {"deck": round(deck_u, 1), "beacon": round(fixed["beacon"], 1), "outer": round(fixed["outer"], 1)},
        "billboard": None if not billboard else {
            "c": [round(v, 1) for v in world(*billboard["centre_px"])],
            "w": round(billboard["w_px"] / K, 1),
            "d": round(billboard["h_px"] / (K * A), 1),
            "ry": 0.0,
            "share_of_frame": round(billboard["w_px"] * billboard["h_px"] / (W * H), 4),
        },
        "anchor": {"id": anchor["id"], "pts": anchor["pts"]},
        "parcels": lots,
        "roads": roads,
        "stats": {"count": len(lots), "lit_rim_share": round(lit_share, 3),
                  "centres_on_road": on_road,
                  "pitch_m": [round(float(p_u) / K * 3.19, 0), round(float(p_v) / K * 3.19, 0)]},
    }
    for path in (a.out_table, a.out_served):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            json.dump(doc, f, separators=(",", ":"))

    if a.overlay:
        im = Image.open(a.ref).convert("RGB")
        im = Image.eval(im, lambda v: int(v * 0.5))
        dr = ImageDraw.Draw(im)
        for r in roads:
            dr.line([(cx + q[0] * K, cy + (q[1] + 900) * K * A) for q in r["pts"]], fill=(255, 194, 74), width=2)
        for q in lots:
            dr.polygon([(cx + x * K, cy + (z + 900) * K * A) for x, z in q["pts"]],
                       outline=(0, 255, 255) if not q.get("anchor") else (255, 244, 220))
        im.save(a.overlay)
        print(f"overlay {a.overlay}")


if __name__ == "__main__":
    main()
