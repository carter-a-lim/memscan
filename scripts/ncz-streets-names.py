"""Carry the SVG map's street class and name onto the derived street network.

`public/trace/streets-derived.json` is a set of polylines traced from the gaps
between decoded building instances; it knows geometry and nothing else.
`public/trace/ncn-map.json` is the SVG extraction, 1040 ways each with a class `k`
and a name `n` that is usually empty. This script pairs the two, copies `k` and `n`
across, and prints four gates so the pairing can be judged rather than trusted.

Pairing. A derived street takes the class and name of the way it lies on: the way
whose median point-to-polyline distance, measured from the derived street's own
vertices, is smallest. One side only, because the two tables' objects differ in
length by a factor of three (derived streets median 66 m, ways 215 m) and a median
over both polylines' vertices would fail every short street lying on a long way for
the way's excess length, which is a fact about the way, not about the pair. The
way-side median is still computed and reported, and the accepted pairs are counted
against it, so nothing hidden is average over. Both polylines are resampled at 3 m
first, so length rather than vertex density sets the median; `--raw-vertices` turns
that off. A pair is accepted at `--match-m` (12 m), wide next to the SVG
registration's 2.8 m residual and narrow next to a 20 m street.

Very large frame errors want a different tool rather than a wider threshold: the
frame choice at the head of the output is scored over four candidate placements,
and a poor best is reported as poor.

Gates printed: the share of the SVG's classed ways that a derived street landed on,
the share of derived streets that got a class, the class histogram side by side, and
how many of the SVG's names survived. A threshold table and an ambiguity count
follow, because a match that is merely close is not a match.

Output: `public/trace/streets-named.json` beside the derived table, never over it
(another task owns that file). `--in-place` merges the same block into
`streets-derived.json` under "names" for a caller that owns the file.
"""
import argparse
import datetime
import json
import os
import sys
import time
from collections import Counter

import numpy as np
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAP = os.path.join(ROOT, "public", "trace", "ncn-map.json")
SRC = os.path.join(ROOT, "public", "trace", "streets-derived.json")
OUT = os.path.join(ROOT, "public", "trace", "streets-named.json")

STEP = 3.0          # m, resample step for both polylines
CANDIDATES = 20     # nearest sampled points consulted for a candidate list
TRY = 12            # candidate ways scored per street, so a second best exists
FRAME_N = 4000      # derived vertices the frame choice is scored on
THRESHOLDS = (6, 12, 18, 24, 30)

ap = argparse.ArgumentParser()
ap.add_argument("--match-m", type=float, default=12.0)
ap.add_argument("--in-place", action="store_true")
ap.add_argument("--raw-vertices", action="store_true")
ap.add_argument("--wait", type=float, default=0.0,
                help="seconds to wait for the derived table to appear")
ap.add_argument("--src", default=SRC)
ap.add_argument("--out", default=OUT)
ARGS = ap.parse_args()


def load(path):
    return json.load(open(path, encoding="latin-1"))


def resample(poly, step):
    if len(poly) < 2:
        return poly.copy()
    out = [poly[0]]
    for i in range(len(poly) - 1):
        a, b = poly[i], poly[i + 1]
        seg = b - a
        L = float(np.hypot(seg[0], seg[1]))
        if L <= 1e-9:
            continue
        n = max(1, int(round(L / step)))
        for t in np.arange(1, n + 1) / n:
            out.append(a + seg * t)
    return np.array(out)


def seg_dist(p, a, b):
    ab = b - a
    L2 = float(ab @ ab)
    if L2 <= 1e-12:
        return np.linalg.norm(p - a, axis=1)
    t = np.clip(((p - a) @ ab) / L2, 0.0, 1.0)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


def poly_dist(points, poly):
    """Distance from each point to the nearest segment of the polyline."""
    if len(poly) == 1:
        return np.linalg.norm(points - poly[0], axis=1)
    d = np.full(len(points), np.inf)
    for i in range(len(poly) - 1):
        d = np.minimum(d, seg_dist(points, poly[i], poly[i + 1]))
    return d


def median_to(points, poly):
    return float(np.median(poly_dist(points, poly)))


def length_of(poly):
    return float(np.sum(np.linalg.norm(np.diff(poly, axis=0), axis=1)))


# ---------------------------------------------------------------- the SVG ways
doc = load(MAP)
M_PER_UNIT = float(doc["units"]["metres_per_unit"] if "metres_per_unit" in doc["units"]
                   else doc["units"]["metresPerUnit"])
WAYS = []
for i, w in enumerate(doc["roads"]):
    pts = np.array(w["p"], dtype=float)
    if len(pts) < 2:
        continue
    WAYS.append({"id": i, "k": w.get("k") or "", "n": (w.get("n") or "").strip(),
                 "raw": pts, "poly": pts if ARGS.raw_vertices else resample(pts, STEP)})
WAY_PTS = np.array([p for w in WAYS for p in w["poly"]])
WAY_OWNER = np.repeat(np.arange(len(WAYS)), [len(w["poly"]) for w in WAYS])
WAY_TREE = cKDTree(WAY_PTS)


# ------------------------------------------------------------ the derived table
def wait_for(path, seconds):
    t0 = time.time()
    while not os.path.exists(path):
        if time.time() - t0 > seconds:
            return False
        print("waiting for %s (%ds in)" % (os.path.basename(path), int(time.time() - t0)))
        sys.stdout.flush()
        time.sleep(10)
    return True


if not wait_for(ARGS.src, ARGS.wait):
    sys.exit("missing input: %s" % ARGS.src)

derived = load(ARGS.src)
shape_note = []
if isinstance(derived, dict):
    # Any list of point-carrying objects will do: the producer's key name is its own.
    rows, key = None, None
    for name, value in derived.items():
        if isinstance(value, list) and value and isinstance(value[0], dict) and (
                {"pts", "p", "points"} & set(value[0].keys())):
            rows, key = value, name
            break
    if rows is None:
        sys.exit("no list of point-carrying rows in %s; keys were %s"
                 % (os.path.basename(ARGS.src), ",".join(derived.keys())))
    shape_note.append('rows under "%s"; top-level keys %s' % (key, ",".join(derived.keys())))
else:
    rows = derived

STREETS = []
for i, s in enumerate(rows):
    pts = s.get("pts") or s.get("p") or s.get("points")
    if pts is None:
        sys.exit("street %d has no points; keys were %s" % (i, ",".join(s.keys())))
    pts = np.array(pts, dtype=float)
    if len(pts) < 2:
        continue
    STREETS.append({"id": s.get("id", i + 1), "raw": pts,
                    "poly": pts if ARGS.raw_vertices else resample(pts, STEP)})
if not STREETS:
    sys.exit("derived table holds no usable streets")
missing = {"id", "pts", "half_width_units"} - set(rows[0].keys())
if missing or set(rows[0].keys()) - {"id", "pts", "half_width_units"}:
    shape_note.append("row keys %s (the brief's row is id, pts, half_width_units)"
                      % ",".join(rows[0].keys()))

DER_PTS = np.array([p for s in STREETS for p in s["poly"]])
DER_OWNER = np.repeat(np.arange(len(STREETS)), [len(s["poly"]) for s in STREETS])


# ------------------------------------------------------------------- the frame
def transform(P, sc, tx, tz):
    return P * sc + np.array([tx, tz])


wb0, wb1 = WAY_PTS.min(axis=0), WAY_PTS.max(axis=0)
db0, db1 = DER_PTS.min(axis=0), DER_PTS.max(axis=0)
wc, dc = (wb0 + wb1) / 2.0, (db0 + db1) / 2.0
extent = float(np.mean((wb1 - wb0) / np.maximum(db1 - db0, 1e-9)))
probe = DER_PTS[:: max(1, len(DER_PTS) // FRAME_N)][:FRAME_N]

FRAMES = [
    ("identity", 1.0, 0.0, 0.0),
    ("shift", 1.0, wc[0] - dc[0], wc[1] - dc[1]),
    ("unit x%.4f" % M_PER_UNIT, M_PER_UNIT,
     wc[0] - M_PER_UNIT * dc[0], wc[1] - M_PER_UNIT * dc[1]),
    ("extent x%.4f" % extent, extent, wc[0] - extent * dc[0], wc[1] - extent * dc[1]),
]
scores = []
for label, sc, tx, tz in FRAMES:
    d, _ = WAY_TREE.query(transform(probe, sc, tx, tz), k=1)
    scores.append((float(np.median(d)), label, sc, tx, tz))
print("=== frame candidates (median distance from a derived vertex to a way) ===")
for med, label, sc, tx, tz in sorted(scores):
    print("  %-16s s=%.5f t=(%.1f, %.1f)  median %.2f m" % (label, sc, tx, tz, med))
_, frame_label, SC, TX, TZ = min(scores)
print("frame taken: %s" % frame_label)

for s in STREETS:
    s["poly"] = transform(s["poly"], SC, TX, TZ)
    s["raw"] = transform(s["raw"], SC, TX, TZ)
DER_PTS = np.array([p for s in STREETS for p in s["poly"]])
DER_TREE = cKDTree(DER_PTS)


# -------------------------------------------------------------- the matching
def candidates(tree, pts, owner):
    """Source indices for a target polyline, nearest sampled point first."""
    d, idx = tree.query(pts, k=min(CANDIDATES, len(tree.data)))
    d, idx = np.atleast_1d(d), np.atleast_1d(idx)
    near = {}
    for dd, ii in zip(d.ravel(), idx.ravel()):
        j = int(owner[ii])
        if j not in near or dd < near[j]:
            near[j] = float(dd)
    return sorted(near, key=near.get)[:TRY]


def pair_scores(targets, sources, tree, owner):
    """For each target, its candidate sources as (street-side, way-side) medians."""
    out = []
    for t in targets:
        ranked = []
        for j in candidates(tree, t["poly"], owner):
            d_self = median_to(t["poly"], sources[j]["poly"])
            d_other = median_to(sources[j]["poly"], t["poly"])
            ranked.append((d_self, d_other, j))
        ranked.sort()
        out.append(ranked)
    return out


RANKED = pair_scores(STREETS, WAYS, WAY_TREE, WAY_OWNER)
for s, ranked in zip(STREETS, RANKED):
    s["ranked"] = ranked
    s["match_m"] = ranked[0][0] if ranked else float("inf")
    s["way_side_m"] = ranked[0][1] if ranked else float("inf")
    s["way"] = None
    if ranked and ranked[0][0] <= ARGS.match_m:
        w = WAYS[ranked[0][2]]
        s["way"] = w["id"]
        s["k"], s["n"] = w["k"], w["n"]
    else:
        s["k"], s["n"] = None, ""
    # the nearest competing way, for the ambiguity count
    s["second"] = None
    for d_self, d_other, j in ranked[1:]:
        if d_self <= ARGS.match_m and WAYS[j]["n"] != s["n"]:
            s["second"] = (d_self, WAYS[j]["id"], WAYS[j]["n"])
            break

matched = [s for s in STREETS if s["way"] is not None]
way_hit = {s["way"] for s in matched}

# Coverage seen from the ways: the share of a way's own length sitting within
# --match-m of the accepted network. Kept apart from the gate, which asks only
# whether a way found a street at all.
covered = 0
for w in WAYS:
    d, _ = DER_TREE.query(w["poly"], k=1)
    covered += 1 if float(np.mean(d <= ARGS.match_m)) >= 0.5 else 0


# --------------------------------------------------------------------- gates
named = [w for w in WAYS if w["n"]]
way_hit_named = [w for w in WAYS if w["n"] and w["id"] in way_hit]
names_svg = sorted({w["n"] for w in named})
kept = sorted({s["n"] for s in STREETS if s["n"]})
md = np.array([s["match_m"] for s in STREETS])
km_streets = sum(length_of(s["raw"]) for s in STREETS) / 1e3
km_ways = sum(length_of(w["raw"]) for w in WAYS) / 1e3

print()
print("derived streets %d (%.1f km of polyline), SVG ways %d (%.1f km)"
      % (len(STREETS), km_streets, len(WAYS), km_ways))
if shape_note:
    print("producer schema: " + "; ".join(shape_note))

print()
print("=== gate 1: SVG classed ways a derived street landed on (<= %.0f m) ===" % ARGS.match_m)
print("  %d / %d = %.1f %% of the SVG's classed ways"
      % (len(way_hit), len(WAYS), 100.0 * len(way_hit) / len(WAYS)))
print("  for context: %d / %d = %.1f %% of ways have half their length or more within %.0f m"
      % (int(round(covered)), len(WAYS), 100.0 * covered / len(WAYS), ARGS.match_m))

print()
print("=== gate 2: derived streets that got a class ===")
print("  %d / %d = %.1f %%" % (len(matched), len(STREETS), 100.0 * len(matched) / len(STREETS)))
print("  accepted: street-side median %.2f m, p90 %.2f m; way-side median %.2f m, over %.0f m on %d pairs"
      % (np.median([s["match_m"] for s in matched]) if matched else float("nan"),
         np.percentile([s["match_m"] for s in matched], 90) if matched else float("nan"),
         np.median([s["way_side_m"] for s in matched]) if matched else float("nan"),
         ARGS.match_m,
         sum(1 for s in matched if s["way_side_m"] > ARGS.match_m)))
gaps = md[md > ARGS.match_m]
print("  unmatched %d: nearest way median %.2f m, p25 %.2f m"
      % (len(gaps), np.median(gaps) if len(gaps) else float("nan"),
         np.percentile(gaps, 25) if len(gaps) else float("nan")))

print()
print("=== gate 3: class histogram, derived against the SVG ===")
h_svg = Counter(w["k"] for w in WAYS)
h_der = Counter(s["k"] for s in STREETS)
print("  %-16s %6s %8s   %7s %8s" % ("class", "ways", "km", "streets", "km"))
for k in sorted(h_svg, key=lambda k: -h_svg[k]):
    kw = sum(length_of(w["raw"]) for w in WAYS if w["k"] == k) / 1e3
    ks = [s for s in STREETS if s["k"] == k]
    print("  %-16s %6d %8.1f   %7d %8.1f"
          % (k, h_svg[k], kw, len(ks), sum(length_of(s["raw"]) for s in ks) / 1e3))
gap = [s for s in STREETS if not s["k"]]
print("  %-16s %6s %8s   %7d %8.1f"
      % ("(none)", "-", "-", len(gap), sum(length_of(s["raw"]) for s in gap) / 1e3))

print()
print("=== gate 4: names ===")
print("  SVG ways carrying a name: %d of %d, %d distinct names"
      % (len(named), len(WAYS), len(names_svg)))
print("  named ways a derived street landed on: %d / %d = %.1f %%"
      % (len(way_hit_named), len(named), 100.0 * len(way_hit_named) / max(1, len(named))))
print("  distinct names surviving: %d / %d = %.1f %%"
      % (len(kept), len(names_svg), 100.0 * len(kept) / max(1, len(names_svg))))
print("  derived streets carrying a name: %d / %d = %.1f %%"
      % (len([s for s in STREETS if s["n"]]), len(STREETS),
         100.0 * len([s for s in STREETS if s["n"]]) / len(STREETS)))
lost = [n for n in names_svg if n not in kept]
if lost:
    print("  first names lost: " + ", ".join(lost[:10]) + (" ..." if len(lost) > 10 else ""))

print()
print("=== how a wider threshold would behave ===")
print("  %-6s %5s %4s   %6s %4s   %5s %5s" % ("at", "streets", "of all", "ways", "of all", "names", "ambig"))
for T in THRESHOLDS:
    hit = [s for s in STREETS if s["match_m"] <= T]
    ways = {s["ranked"][0][2] for s in hit}
    names = {WAYS[s["ranked"][0][2]]["n"] for s in hit} - {""}
    amb = 0
    for s in hit:
        top = s["ranked"][0][2]
        for d_self, d_other, j in s["ranked"][1:]:
            if d_self <= T and WAYS[j]["n"] != WAYS[top]["n"]:
                amb += 1
                break
    print("  %-6s %5d %4.0f%%   %6d %4.0f%%   %5d %5.0f%% of hits"
          % ("%g m" % T, len(hit), 100.0 * len(hit) / len(STREETS),
             len(ways), 100.0 * len(ways) / len(WAYS),
             len(names), 100.0 * amb / max(1, len(hit))))
print("  a hit is ambiguous when another way with a different name is also within the threshold")
print("  (" + str(sum(1 for s in matched if s["second"])) + " of the "
      + str(len(matched)) + " accepted at %.0f m)" % ARGS.match_m)


# ---------------------------------------------------------------------- write
block = {
    "match_m": ARGS.match_m,
    "match_rule": "median distance from the derived street's vertices to the way",
    "frame": {"label": frame_label, "scale": SC, "tx": TX, "tz": TZ},
    "gates": {
        "ways_classed": len(WAYS),
        "ways_with_a_street": len(way_hit),
        "ways_with_a_street_share": round(len(way_hit) / len(WAYS), 4),
        "ways_half_covered": int(round(covered)),
        "streets": len(STREETS),
        "streets_classed": len(matched),
        "streets_classed_share": round(len(matched) / len(STREETS), 4),
        "named_ways": len(named),
        "named_ways_with_a_street": len(way_hit_named),
        "names_total": len(names_svg),
        "names_kept": len(kept),
        "ambiguous_matches": sum(1 for s in matched if s["second"]),
        "streets_match_m": {"median": round(float(np.median(md)), 2),
                            "p25": round(float(np.percentile(md, 25)), 2),
                            "p90": round(float(np.percentile(md, 90)), 2)},
    },
    "class_histogram": {"svg": dict(h_svg),
                        "derived": {k: v for k, v in h_der.items() if k},
                        "derived_none": h_der.get(None, 0)},
    "streets": [{"id": s["id"], "k": s["k"], "n": s["n"], "way": s["way"],
                 "match_m": round(float(s["match_m"]), 2),
                 "way_side_m": round(float(s["way_side_m"]), 2)} for s in STREETS],
    "ways": [{"id": w["id"], "k": w["k"], "n": w["n"],
              "street": next((s["id"] for s in matched if s["way"] == w["id"]), None)}
             for w in WAYS],
}

target = ARGS.src if ARGS.in_place else ARGS.out
if ARGS.in_place:
    if not isinstance(derived, dict):
        sys.exit("--in-place needs the derived table to be an object")
    derived["names"] = block
else:
    derived = {"source": "class and name carried from ncn-map.json onto streets-derived.json",
               "generated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
               "note": "local only: derived from CDPR-derived geometry, never committed",
               "input": os.path.basename(ARGS.src),
               **block}
json.dump(derived, open(target, "w", encoding="latin-1", newline="\n"), ensure_ascii=True)
print()
print("wrote %s (%d bytes)" % (os.path.relpath(target, ROOT), os.path.getsize(target)))
