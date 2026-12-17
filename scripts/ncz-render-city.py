"""Two images of the city from the shipped table, drawn by the pipeline, not a browser.

  topdown   the box set from above, north up, at a scale with a bar and the park
            marked: legible as an object, no browser involved.
  planpose  the same boxes under the plan camera (r 1270 units, tilt 46 off
            vertical, fov 50, aim [0, 0, -900]) projected in this script with a
            painter's sort, so this one also needs no WebGL.

Both read `src/islands/plan/parcels.json`, which is the island-culled, envelope-cut
table the renderer ships; the island boundary is the same ring, from Night City
Navigator's `natural=land` way (ODbL).

    python scripts/ncz-render-city.py --out renders/mems-31
"""
import argparse
import json
import math
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.collections import PolyCollection  # noqa: E402
from matplotlib.patches import Polygon as MplPoly  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TABLE = os.path.join(ROOT, "src", "islands", "plan", "parcels.json")
M_PER_UNIT = 1.18
PARK_Z = -900.0
AIM = np.array([0.0, 0.0, -900.0])
POS = np.array([163.3, 882.2, -1.2])
FOV = math.radians(50.0)

INK = "#05060F"
MASS = "#1A1F3C"
PLUM = "#241733"
SODIUM = "#FFC24A"
CYAN = "#35E0E0"
PAPER = "#FFF4DC"


def table():
    doc = json.load(open(TABLE, encoding="utf-8"))
    rows = doc["parcels"]
    boxes = []
    for r in rows:
        pts = np.asarray(r[2], dtype=float)
        boxes.append({"id": r[0], "h": float(r[1]), "p": pts})
    island = np.asarray(doc["island"]["p"], dtype=float) if doc.get("island") else None
    if island is not None:
        island = island + np.array([0.0, PARK_Z])
    roads = [np.asarray(way["pts"], dtype=float) for way in doc.get("roads", []) if way.get("pts")]
    return doc, boxes, island, roads


def topdown(boxes, island, roads, out):
    fig, ax = plt.subplots(figsize=(15, 15), dpi=140)
    fig.patch.set_facecolor(INK)
    ax.set_facecolor(INK)
    for way in roads:
        ax.plot(way[:, 0], way[:, 1], color="#2A2F52", lw=0.35, solid_capstyle="round")
    heights = np.array([b["h"] for b in boxes])
    polys = [b["p"] for b in boxes]
    lo, hi = np.percentile(heights, 5), np.percentile(heights, 99)
    norm = plt.Normalize(lo, hi)
    cmap = matplotlib.colors.LinearSegmentedColormap.from_list("m", [MASS, "#6E4BC0", SODIUM, "#FF2A5A"])
    coll = PolyCollection(polys, array=heights, cmap=cmap, norm=norm, edgecolors="none")
    ax.add_collection(coll)
    if island is not None:
        ax.add_patch(MplPoly(island, closed=True, fill=False, edgecolor=CYAN, lw=1.6,
                             linestyle=(0, (7, 5)), zorder=5))
    ax.plot([0], [PARK_Z], marker="s", ms=9, mfc="none", mec=PAPER, mew=1.4, zorder=6)
    ax.annotate("Memorial Park", (0, PARK_Z), (12, -12), textcoords="offset points",
                color=PAPER, fontsize=11, family="DejaVu Sans")
    # scale bar: 1000 m
    u = 1000.0 / M_PER_UNIT
    x0, z0 = -1180.0, 1560.0
    ax.plot([x0, x0 + u], [z0, z0], color=PAPER, lw=3, solid_capstyle="butt", zorder=6)
    ax.annotate("1 km", (x0 + u / 2, z0), (0, 8), textcoords="offset points", ha="center",
                color=PAPER, fontsize=11)
    ax.annotate("N", (x0, z0 - 90), (0, 0), textcoords="offset points", ha="center",
                color=PAPER, fontsize=13, weight="bold")
    ax.annotate("", xy=(x0, z0 - 260), xytext=(x0, z0 - 80),
                arrowprops=dict(arrowstyle="-|>", color=PAPER, lw=1.4))
    ax.set_aspect("equal")
    ax.set_xlim(-1300, 1300)
    ax.set_ylim(1700, -1900)
    ax.tick_params(colors="#5A6080", labelsize=9)
    for s in ax.spines.values():
        s.set_color("#232845")
    ax.set_xlabel("east, site units", color="#5A6080")
    ax.set_ylabel("south, site units", color="#5A6080")
    ax.set_title("%d boxes on the island, heights theirs (metres), transform -177.40 / 1181 / -124 / 0.8200, flip x"
                 % len(boxes), color=PAPER, fontsize=12, loc="left")
    plt.tight_layout()
    fig.savefig(out, facecolor=INK)
    plt.close(fig)
    return out


def planpose(boxes, island, out, w=1920, h=1080):
    fwd = AIM - POS
    fwd = fwd / np.linalg.norm(fwd)
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0]))
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    ty = math.tan(FOV / 2.0)
    tx = ty * w / h
    light = np.array([-0.45, 0.78, 0.44])
    light /= np.linalg.norm(light)

    faces = []

    def project(p):
        v = p - POS
        z = float(v @ fwd)
        if z <= 1.0:
            return None
        x = float(v @ right) / z
        y = float(v @ up) / z
        return (w / 2 * (1 + x / tx), h / 2 * (1 - y / ty), z)

    for b in boxes:
        p = b["p"]
        base = [[x, 0.0, z] for x, z in p]
        top = [[x, b["h"], z] for x, z in p]
        n = len(p)
        for i in range(n):
            j = (i + 1) % n
            quad = [base[i], base[j], top[j], top[i]]
            e1 = np.array(base[j]) - np.array(base[i])
            e2 = np.array(top[i]) - np.array(base[i])
            nrm = np.cross(e1, e2)
            ln = np.linalg.norm(nrm)
            if ln == 0:
                continue
            nrm /= ln
            ctr = np.mean(np.array(quad), axis=0)
            if nrm @ (POS - ctr) <= 0:
                continue
            shade = 0.35 + 0.65 * max(0.0, float(nrm @ light))
            pts = [project(np.array(q)) for q in quad]
            if any(q is None for q in pts):
                continue
            faces.append((float(np.mean([q[2] for q in pts])), [(q[0], q[1]) for q in pts], shade, b["h"]))
        roof = [project(np.array(q)) for q in top]
        if all(q is not None for q in roof):
            faces.append((float(np.mean([q[2] for q in roof])), [(q[0], q[1]) for q in roof], 1.0, b["h"]))

    faces.sort(key=lambda f: -f[0])
    fig = plt.figure(figsize=(w / 100, h / 100), dpi=100)
    fig.patch.set_facecolor(INK)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_facecolor(INK)
    ax.set_xlim(0, w)
    ax.set_ylim(h, 0)
    ax.axis("off")
    ax.add_patch(matplotlib.patches.Rectangle((0, 0), w, h * 0.55, color="#0A0C1A", zorder=0))
    hi = 170.0
    for _, pts, shade, height in faces:
        t = min(1.0, (height / hi) ** 1.6)
        base = np.array(matplotlib.colors.to_rgb(MASS))
        plum = np.array(matplotlib.colors.to_rgb(PLUM))
        sodium = np.array(matplotlib.colors.to_rgb(SODIUM))
        col = base * (1 - t) + plum * t
        if t > 0.55:
            col = col * (1 - (t - 0.55) / 0.45) + sodium * ((t - 0.55) / 0.45)
        col = np.clip(col * (0.35 + 0.5 * shade) * (1.0 + 0.35 * (shade - 0.7)), 0, 1)
        ax.add_patch(MplPoly(pts, closed=True, facecolor=col, edgecolor="none", zorder=2))
    if island is not None:
        ring = [project(np.array([x, 0.0, z])) for x, z in island]
        if all(r is not None for r in ring):
            ax.add_patch(MplPoly([(r[0], r[1]) for r in ring], closed=True, fill=False,
                                 edgecolor=CYAN, lw=1.2, linestyle=(0, (7, 5)), zorder=3))
    ax.text(40, 56, "plan pose, %d boxes, tilt 46, r 1270, fov 50, roll 0" % len(boxes),
            color=PAPER, fontsize=15, family="DejaVu Sans", zorder=4)
    ax.text(40, 92, "island-culled set  -  darker is lower, sodium is taller  -  dashed cyan is the landmass edge",
            color="#8A90B8", fontsize=12, family="DejaVu Sans", zorder=4)
    fig.savefig(out, facecolor=INK)
    plt.close(fig)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(ROOT, "renders", "mems-31"))
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    doc, boxes, island, roads = table()
    a = topdown(boxes, island, roads, os.path.join(args.out, "island-topdown.png"))
    b = planpose(boxes, island, os.path.join(args.out, "island-planpose.png"))
    print("wrote", a)
    print("wrote", b)
