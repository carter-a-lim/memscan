"""Export the district from Night City Navigator's own data.

Inputs, all local and git-ignored:
  ref/ncn-map.svg        Carter's export of the live map (rendered classes, fills)
  ref/ncn-cache/map.json the API's element set for the box around the park

Output, also git-ignored and served only by /trace:
  public/trace/ncn-map.json

Stages: register the export's pixel space to the API's lat/lon in metres (scale and
rotation from Memorial Park's own shape, translation from its centroid), measure the
residual on shared geometry, extract blocks as the complement of the road casings,
and write everything in site units with north up.
"""
import json
import os
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import ConvexHull, cKDTree
from scipy.optimize import minimize
from skimage import measure

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REF = os.path.join(ROOT, "ref")
CACHE = os.path.join(REF, "ncn-cache")
WORK = os.path.join(os.environ.get("TEMP", "/tmp"), "ncn-export")
os.makedirs(CACHE, exist_ok=True)
os.makedirs(WORK, exist_ok=True)
os.makedirs(os.path.join(ROOT, "public", "trace"), exist_ok=True)

LAT0, LON0 = -0.00078, -0.01335  # Carter's map centre, Memorial Park
# The district's bounds, in metres relative to the park: 3.4 x 4.0 km, 400 m north,
# so the whole set of buildings his export draws falls inside it. The camera is not
# tied to this: the shot keeps its own framing.
WIN_X = (-1700.0, 1700.0)
WIN_Z = (-2400.0, 1600.0)
M_PER_UNIT = 1.18
MPD = 111320.0
COSL = np.cos(np.radians(LAT0))
HALF = 0.020
NS = "{http://www.w3.org/2000/svg}"


def to_m(lon, lat):
    return ((lon - LON0) * MPD * COSL, -(lat - LAT0) * MPD)


def clean(o):
    """numpy scalars are not JSON; convert the payload to plain Python."""
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, np.bool_):
        return bool(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    return o


def to_unit(x, z, origin):
    return ((x - origin[0]) / M_PER_UNIT, (z - origin[1]) / M_PER_UNIT)


# ---------------------------------------------------------------- fetch ----
def api():
    path = os.path.join(CACHE, "map.json")
    if os.path.exists(path):
        return json.load(open(path))
    url = ("https://nightcitynavigator.com/api/0.6/map.json?bbox=%f,%f,%f,%f"
           % (LON0 - HALF, LAT0 - HALF, LON0 + HALF, LAT0 + HALF))
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "Accept": "application/json", "Referer": "https://nightcitynavigator.com/"})
    raw = urllib.request.urlopen(req, timeout=180).read()
    open(path, "wb").write(raw)
    return json.loads(raw)


# ---------------------------------------------------------------- svg ------
TOK = __import__("re").compile(r"[MmLlHhVvCcSsQqTtAaZz]|-?\d*\.?\d+(?:[eE][-+]?\d+)?")


def parse_d(d):
    toks = TOK.findall(d)
    subs, cur = [], []
    i, x, y, sx, sy, cmd = 0, 0.0, 0.0, 0.0, 0.0, None

    def num():
        nonlocal i
        v = float(toks[i])
        i += 1
        return v

    while i < len(toks):
        t = toks[i]
        if t[0].isalpha():
            cmd = t
            i += 1
            if cmd in "Zz":
                if cur:
                    cur.append((sx, sy))
                    subs.append(cur)
                    cur = []
                x, y = sx, sy
                continue
        if cmd is None:
            break
        rel, c = cmd.islower(), cmd.upper()
        if c == "M":
            nx, ny = num(), num()
            if rel:
                nx, ny = x + nx, y + ny
            if cur:
                subs.append(cur)
            cur = [(nx, ny)]
            x, y, sx, sy = nx, ny, nx, ny
            cmd = "l" if rel else "L"
        elif c == "L":
            nx, ny = num(), num()
            if rel:
                nx, ny = x + nx, y + ny
            cur.append((nx, ny))
            x, y = nx, ny
        elif c == "H":
            nx = num()
            if rel:
                nx = x + nx
            cur.append((nx, y))
            x = nx
        elif c == "V":
            ny = num()
            if rel:
                ny = y + ny
            cur.append((x, ny))
            y = ny
        elif c in "CS":
            pts = [num() for _ in range(6 if c == "C" else 4)]
            if rel:
                pts = [pts[k] + (x if k % 2 == 0 else y) for k in range(len(pts))]
            p1, p2, p3 = (pts[0:2], pts[2:4], pts[4:6]) if c == "C" else ((x, y), pts[0:2], pts[2:4])
            for s in range(1, 9):
                u = s / 8
                cur.append(((1 - u) ** 3 * x + 3 * (1 - u) ** 2 * u * p1[0] + 3 * (1 - u) * u * u * p2[0] + u**3 * p3[0],
                            (1 - u) ** 3 * y + 3 * (1 - u) ** 2 * u * p1[1] + 3 * (1 - u) * u * u * p2[1] + u**3 * p3[1]))
            x, y = p3
        elif c == "Q":
            q = [num() for _ in range(4)]
            if rel:
                q = [q[k] + (x if k % 2 == 0 else y) for k in range(4)]
            for s in range(1, 9):
                u = s / 8
                cur.append(((1 - u) ** 2 * x + 2 * (1 - u) * u * q[0] + u * u * q[2],
                            (1 - u) ** 2 * y + 2 * (1 - u) * u * q[1] + u * u * q[3]))
            x, y = q[2], q[3]
        else:
            i += 1
    if cur:
        subs.append(cur)
    return subs


def rgb(s):
    m = __import__("re").findall(r"[-\d.]+%?", s or "")
    if len(m) < 3:
        return None
    return tuple(round(float(v[:-1]) * 2.55 if v.endswith("%") else float(v)) for v in m[:3])


def svg_geometry():
    root = ET.parse(os.path.join(REF, "ncn-map.svg")).getroot()
    strokes, fills = [], []

    def walk(node, glyph, in_defs=False):
        for ch in node:
            tag = ch.tag.replace(NS, "")
            a = ch.attrib
            gid = a.get("id", "")
            g = glyph or gid.startswith("glyph")
            painted = gid.startswith("source-") or gid.startswith("compositing-group-")
            if tag == "defs":
                walk(ch, glyph, True)
            elif tag == "g" and (not in_defs or painted):
                walk(ch, g, in_defs)
            elif tag == "path" and not g and "d" in a:
                subs = parse_d(a["d"])
                if not subs:
                    continue
                item = {"subs": subs, "stroke": rgb(a.get("stroke")), "fill": rgb(a.get("fill")),
                        "w": float(a["stroke-width"]) if "stroke-width" in a else 0.0}
                if item["stroke"] and a.get("fill") in (None, "none"):
                    strokes.append(item)
                elif item["fill"] and a.get("stroke") in (None, "none"):
                    fills.append(item)

    walk(root, False)
    return strokes, fills


def min_rect(p):
    q = p[ConvexHull(p).vertices]
    best = None
    for i in range(len(q)):
        e = q[(i + 1) % len(q)] - q[i]
        if not np.any(e):
            continue
        ang = np.arctan2(e[1], e[0])
        c, s = np.cos(-ang), np.sin(-ang)
        r = np.column_stack([q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c])
        w, h = np.ptp(r[:, 0]), np.ptp(r[:, 1])
        if best is None or w * h < best[0]:
            best = (w * h, w, h, ang)
    a, w, h, ang = best
    if w < h:
        w, h, ang = h, w, ang + np.pi / 2
    return w, h, ((np.degrees(ang) + 180) % 180) - 90, a


def main():
    doc = api()
    elems = doc["elements"]
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in elems if e["type"] == "node"}
    ways = [e for e in elems if e["type"] == "way"]
    rels = [e for e in elems if e["type"] == "relation"]

    DRIVE = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
             "secondary", "secondary_link", "tertiary", "tertiary_link", "residential",
             "unclassified", "service", "living_street", "pedestrian", "construction"}

    def way_m(w):
        return np.array([to_m(*nodes[n]) for n in w.get("nodes", []) if n in nodes])

    # ---- registration: Memorial Park's shape, measured twice ---------------
    mem = [w for w in ways if w.get("tags", {}).get("name") == "Memorial Park"][0]
    pa = way_m(mem)
    origin = pa.mean(axis=0)
    pa_w, pa_h, pa_ang, pa_a = min_rect(pa)

    strokes, fills = svg_geometry()
    pf = min((f for f in fills if f["fill"]),
             key=lambda f: abs(f["fill"][0] - 200) + abs(f["fill"][1] - 250) + abs(f["fill"][2] - 204))
    pp = np.array(max(pf["subs"], key=len))
    pp_w, pp_h, pp_ang, pp_a = min_rect(pp)
    S = 0.5 * (pa_w / pp_w + pa_h / pp_h)
    TH = np.radians(pa_ang - pp_ang)
    c, si = np.cos(TH), np.sin(TH)
    pc = pp.mean(axis=0)
    TX, TZ = origin[0] - S * (pc[0] * c - pc[1] * si), origin[1] - S * (pc[0] * si + pc[1] * c)

    def svg_to_m(a):
        a = np.asarray(a, float)
        return np.column_stack([S * (a[:, 0] * c - a[:, 1] * si) + TX, S * (a[:, 0] * si + a[:, 1] * c) + TZ])

    road_pts, owner = [], []
    for w in ways:
        hw = w.get("tags", {}).get("highway")
        if hw in DRIVE:
            for p in way_m(w):
                road_pts.append(p)
                owner.append((w["id"], hw, w.get("tags", {}).get("name", "")))
    road_pts = np.array(road_pts)
    tree = cKDTree(road_pts)

    samples = []
    for st in strokes:
        if st["w"] < 6:  # road bodies carry the casings; the thin strokes are arrows and labels
            continue
        for sub in st["subs"]:
            a = np.array(sub)
            if len(a) >= 2:
                samples.append(a[:: max(1, len(a) // 40)])
    svg_pts = np.vstack(samples)
    mp = svg_to_m(svg_pts)
    d, _ = tree.query(mp)
    road_resid = {"median": float(np.median(d)), "p90": float(np.percentile(d, 90))}

    park_m = svg_to_m(pp)
    dd = cKDTree(pa).query(park_m)[0]
    park_resid = {"median": float(np.median(dd)), "p90": float(np.percentile(dd, 90))}

    ring = [w for w in ways if "Night Ring" in (w.get("tags", {}).get("name") or "")]
    ring_pts = np.vstack([way_m(w) for w in ring])
    rst = np.vstack([np.array(s[0]) for s in
                     [[np.array(sub)] for st in strokes for sub in st["subs"] if len(sub) >= 2]])
    d2, _ = cKDTree(svg_to_m(rst)).query(ring_pts)
    ring_resid = {"median": float(np.median(d2)), "p90": float(np.percentile(d2, 90)), "ways": len(ring)}

    print("registration: %.4f m per svg unit, %.2f deg, origin m (%.1f, %.1f)" % (S, np.degrees(TH), origin[0], origin[1]))
    print("svg road samples -> api centrelines: median %.2f m p90 %.2f m" % (road_resid["median"], road_resid["p90"]))
    print("park outline -> api park: median %.2f m p90 %.2f m" % (park_resid["median"], park_resid["p90"]))
    print("night ring -> svg strokes: median %.2f m p90 %.2f m (%d ways)" % (ring_resid["median"], ring_resid["p90"], len(ring)))

    # ---- class table: colour and width per highway class -------------------
    tally = {}
    for st in strokes:
        if st["w"] < 6:
            continue  # road bodies only: casings and their fills
        cls = (tuple(st["stroke"]), round(st["w"], 1))
        for sub in st["subs"]:
            a = np.array(sub)
            if len(a) < 2:
                continue
            take = a[:: max(1, len(a) // 6)]
            x = S * (take[:, 0] * c - take[:, 1] * si) + TX
            z = S * (take[:, 0] * si + take[:, 1] * c) + TZ
            dd2, ii = tree.query(np.column_stack([x, z]))
            for k in range(len(dd2)):
                if dd2[k] < 6:
                    tally.setdefault(cls, {}).setdefault(owner[ii[k]][1], 0)
                    tally[cls][owner[ii[k]][1]] += 1
    class_table = {}
    for cls, cnt in tally.items():
        top = max(cnt.items(), key=lambda kv: kv[1])
        row = class_table.setdefault(top[0], {"colours": [], "w_svg": []})
        row["colours"].append(cls[0])
        row["w_svg"].append(cls[1])
    print("\nclass table (svg colour, width in viewBox units, metres):")
    for k, v in sorted(class_table.items()):
        wm = [round(w * S, 1) for w in sorted(set(v["w_svg"]))]
        print("  %-14s %s  widths %s svg = %s m" % (k, v["colours"], sorted(set(v["w_svg"])), wm))

    # ---- blocks: the cells of the API's own street network -------------------
    # The SVG export only carries the wide classes; the API carries the whole
    # grid in the same site units, so the cells are rasterised from its ways at
    # the width the export measures for each class.
    U = M_PER_UNIT
    PPM = 2.0  # raster pixels per site unit (~0.59 m)
    CLASS_W_M = {"motorway": 24.2, "trunk": 24.2, "primary": 20.6, "secondary": 20.6,
                 "tertiary": 20.6, "unclassified": 14.5, "residential": 12.0}
    LINK_W_M = 15.3
    DRIVE = set(CLASS_W_M) | {"motorway_link", "trunk_link", "primary_link",
                              "secondary_link", "tertiary_link"}
    sx0, sz0 = WIN_X[0] / U, WIN_Z[0] / U
    sx1, sz1 = WIN_X[1] / U, WIN_Z[1] / U
    MW, MH = int(round((sx1 - sx0) * PPM)), int(round((sz1 - sz0) * PPM))

    def px(q):
        return (((q[0] - origin[0]) / U - sx0) * PPM, ((q[1] - origin[1]) / U - sz0) * PPM)

    img = Image.new("L", (MW, MH), 255)
    dr = ImageDraw.Draw(img)
    for w in ways:
        if w.get("tags", {}).get("highway") not in DRIVE:
            continue
        p = way_m(w)
        if len(p) < 2:
            continue
        wm = CLASS_W_M.get(w["tags"]["highway"], LINK_W_M)
        dr.line([px(q) for q in p], fill=0, width=max(3, int(round(wm / U * PPM))), joint="curve")
    mask = np.array(img) == 0
    mpp = U / PPM
    wet = Image.new("L", (MW, MH), 0)
    wd = ImageDraw.Draw(wet)
    for w in ways:
        t = w.get("tags", {})
        if not (t.get("natural") in ("water", "sand") or "water" in t
                or t.get("leisure") == "park" or t.get("landuse") in ("grass", "forest", "park")):
            continue
        p = way_m(w)
        if len(p) >= 3:
            wd.polygon([px(q) for q in p], fill=255)
    wet = np.array(wet) > 0
    np.savez_compressed(os.path.join(CACHE, "roads-mask.npz"), mask=mask, K=PPM, S=S,
                        th=float(TH), tx=TX, tz=TZ, ox=origin[0], oz=origin[1])
    lab, n = ndimage.label(~mask, structure=np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]]))
    edge = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1])
    objs = ndimage.find_objects(lab)
    blocks = []
    for i, sl in enumerate(objs, start=1):
        if sl is None or i in edge:
            continue
        m = lab[sl] == i
        area_m2 = int(m.sum()) * mpp ** 2
        if area_m2 < 600 or area_m2 > 400000:
            continue
        if wet[sl][m].mean() > 0.5:
            continue
        pad = np.pad(ndimage.binary_closing(m, np.ones((3, 3))), 1)
        cnt = max(measure.find_contours(pad.astype(float), 0.5), key=len)
        cnt = cnt - 1 + np.array([sl[0].start, sl[1].start])
        xy = np.column_stack([sx0 + cnt[:, 1] / PPM, sz0 + cnt[:, 0] / PPM])
        simp = measure.approximate_polygon(xy, tolerance=0.5)
        if len(simp) > 3 and np.allclose(simp[0], simp[-1]):
            simp = simp[:-1]
        w, h, ang, rect_a = min_rect(simp)
        cx, cz = simp[:, 0].mean(), simp[:, 1].mean()
        blocks.append({"id": "b%d" % i, "c": [cx, cz], "w": w, "d": h, "ry": ang,
                       "area_m2": area_m2, "fill": area_m2 / rect_a, "poly": simp})
    blocks.sort(key=lambda b: -b["area_m2"])
    areas = np.array([b["area_m2"] for b in blocks])
    road_m2 = float(mask.sum()) * mpp ** 2
    block_m2 = float(areas.sum())
    view_m2 = (WIN_X[1] - WIN_X[0]) * (WIN_Z[1] - WIN_Z[0])
    print("\nblocks %d: median %.0f m2, p10 %.0f, p90 %.0f, max %.0f" % (
        len(blocks), np.median(areas), np.percentile(areas, 10), np.percentile(areas, 90), areas.max()))
    print("road %.0f m2 (%.1f%% of view), block %.0f m2 (%.1f%%), road:block %.3f" % (
        road_m2, 100 * road_m2 / view_m2, block_m2, 100 * block_m2 / view_m2, road_m2 / block_m2))
    print("rect fill median %.3f" % float(np.median([b["fill"] for b in blocks])))

    # ---- the old frame-traced table, fitted into the map -------------------
    # Scale is fixed at 1 (both spaces are site units); only rotation and shift
    # are free, so this is a like-for-like check of the frame against their data.
    traced = None
    tp = os.path.join(ROOT, "src", "islands", "plan", "parcels.json")
    if os.path.exists(tp):
        tt = json.load(open(tp))
        pts_w = []
        for r in tt.get("roads", []):
            a = np.array(r["pts"], float)
            if len(a) >= 2:
                pts_w.append(a[:: max(1, len(a) // 12)])
        for pc2 in tt.get("parcels", []):
            pts_w.append(np.array(pc2["pts"], float))
        if pts_w:
            W = np.vstack(pts_w)
            W = W[np.random.default_rng(5).choice(len(W), min(4000, len(W)), replace=False)]

            # The frame's park centre is the map's park centre (world plaza centre
            # is (0, -900)); rotation is the only free term, and the shift only
            # slackens by a kerb's width, so the fit cannot slide to another grid.
            PLAZA = np.array([0.0, -900.0])

            def place(t):
                th, sx, sz = t
                cc, ss = np.cos(th), np.sin(th)
                return cc * W[:, 0] - ss * W[:, 1] + sx, ss * W[:, 0] + cc * W[:, 1] + sz

            def lz(t):
                x, z = place(t)
                dd, _ = tree.query(np.column_stack([x, z]))
                return float(np.mean(np.minimum(dd, 60.0) ** 2))

            best = None
            for th0 in np.radians(np.arange(-60, 60.1, 1.5)):
                cc, ss = np.cos(th0), np.sin(th0)
                t0 = [th0, -(cc * PLAZA[0] - ss * PLAZA[1]), -(ss * PLAZA[0] + cc * PLAZA[1])]
                r = minimize(lz, t0, method="Powell",
                             bounds=[(t0[0] - 0.03, t0[0] + 0.03), (t0[1] - 90, t0[1] + 90), (t0[2] - 90, t0[2] + 90)],
                             options={"xtol": 1e-4, "ftol": 1e-7, "maxiter": 2000})
                if best is None or r.fun < best.fun:
                    best = r
            th, dx, dz = best.x
            x, z = place(best.x)
            dd, _ = tree.query(np.column_stack([x, z]))
            # Display anchor: the frame's own centre on the park, no rotation, so the
            # old table is shown as it was drawn rather than slid to look better. The
            # numbers beside it are what the best possible fit still leaves over.
            traced = {"rot_deg": 0.0, "tx": 0.0, "tz": 900.0,
                      "fit": {"rot_deg": float(np.degrees(th)), "tx": float(dx), "tz": float(dz),
                              "residual_median_m": float(np.median(dd)),
                              "residual_p10_m": float(np.percentile(dd, 10))}}
            print("frame table fitted to the map: rotation %.2f deg, shift (%.1f, %.1f) u, median residual %.1f m"
                  % (np.degrees(th), dx, dz, np.median(dd)))

    # ---- payload in site units, north up, origin at the park --------------
    R = {"metres_per_unit": M_PER_UNIT, "scale_m_per_svg_unit": S, "rotation_deg": float(np.degrees(TH)),
         "north_up": bool(abs(np.degrees(TH)) < 0.1), "centre_lat": LAT0, "centre_lon": LON0,
         "park_rect_m": [pa_w, pa_h, pa_ang], "residual_m": {"roads": road_resid, "park": park_resid, "night_ring": ring_resid}}

    def pack(pts):
        a = svg_to_m(pts) if np.asarray(pts).max() > 50 or np.asarray(pts).shape[0] > 0 else np.asarray(pts)
        return None

    roads = []
    for w in ways:
        hw = w.get("tags", {}).get("highway")
        if hw not in DRIVE:
            continue
        p = way_m(w)
        if len(p) < 2:
            continue
        u = [(round((x - origin[0]) / M_PER_UNIT, 1), round((z - origin[1]) / M_PER_UNIT, 1)) for x, z in p]
        roads.append({"k": hw, "n": w.get("tags", {}).get("name", ""), "p": u})
    areas_out = []
    KINDS = {(170, 211, 223): "water", (200, 250, 204): "park", (144, 193, 123): "green", (200, 215, 171): "green"}
    for f in fills:
        kind = KINDS.get(tuple(f["fill"]))
        if kind is None:
            continue
        for sub in f["subs"]:
            if len(sub) < 4:
                continue
            a = svg_to_m(np.array(sub))
            simp = measure.approximate_polygon(a, tolerance=1.0)
            if len(simp) < 4:
                continue
            areas_out.append({"k": kind, "p": [[round((x - origin[0]) / M_PER_UNIT, 1), round((z - origin[1]) / M_PER_UNIT, 1)] for x, z in simp]})
    districts = []
    for r in rels:
        nm = r.get("tags", {}).get("name")
        if r.get("tags", {}).get("type") != "boundary" or not nm:
            continue
        for m in r.get("members", []):
            if m["type"] == "way" and m["ref"] in {w["id"] for w in ways}:
                w = next(w for w in ways if w["id"] == m["ref"])
                p = way_m(w)
                if len(p) >= 2:
                    districts.append({"n": nm, "p": [[round((x - origin[0]) / M_PER_UNIT, 1), round((z - origin[1]) / M_PER_UNIT, 1)] for x, z in p]})
    extent = [round(WIN_X[0] / M_PER_UNIT, 1), round(WIN_Z[0] / M_PER_UNIT, 1),
              round(WIN_X[1] / M_PER_UNIT, 1), round(WIN_Z[1] / M_PER_UNIT, 1)]
    out = {
        "source": "Night City Navigator's own map, via Carter's SVG export and the API's tags",
        "generated": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(timespec="seconds"),
        "units": {"metresPerUnit": M_PER_UNIT, "note": "x east, z south, north up; park centre at (0, 0)"},
        "registration": R,
        "extent": extent,
        "classTable": {k: {"colours": [list(x) for x in v["colours"]], "widths_svg": sorted(v["w_svg"]),
                           "widths_m": [round(x * S, 1) for x in sorted(set(v["w_svg"]))]}
                       for k, v in class_table.items()},
        "areas": areas_out,
        "districts": districts,
        "roads": roads,
        "traced": traced,
        "ratio": float(road_m2 / block_m2),
        "blocks": [{"id": b["id"], "c": [round(b["c"][0], 1), round(b["c"][1], 1)],
                    "w": round(b["w"], 1), "d": round(b["d"], 1), "ry": round(b["ry"], 2),
                    "area": round(b["area_m2"]), "fill": round(b["fill"], 3),
                    "poly": [[round((x - origin[0]) / M_PER_UNIT, 1), round((z - origin[1]) / M_PER_UNIT, 1)] for x, z in b["poly"]]}
                   for b in blocks],
    }
    dst = os.path.join(ROOT, "public", "trace", "ncn-map.json")
    json.dump(clean(out), open(dst, "w", encoding="utf-8"), separators=(",", ":"))
    print("\nwrote %s (%.0f KB): %d roads, %d blocks, %d area fills, %d district edges" % (
        dst, os.path.getsize(dst) / 1024, len(roads), len(blocks), len(areas_out), len(districts)))
    json.dump({"origin_m": list(origin), "scale": S, "rot_deg": float(np.degrees(TH)),
               "residual": R["residual_m"]}, open(os.path.join(WORK, "registration.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
