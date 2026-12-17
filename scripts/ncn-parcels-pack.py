#!/usr/bin/env python3
"""ncn-parcels-pack.py - the shipped table, cut to what the camera can see and packed.

    python scripts/ncn-parcels-pack.py [--full PATH] [--out PATH] [--dry]

Two stages, both measured rather than assumed:

  envelope  the union of the ground-plane footprints of the plan camera's own
            poses (r 1270 / 1054 / 793 on the aim [0, 0, -900], tilt 46 deg off
            vertical, fov 50 vertical), each at 16:9 and 21:9, grown by MARGIN_M.
            A row survives when any of its corners lands inside any footprint.

  pack      one row is `[id, height, [[x, z], ...]]` at 0.1 unit, and the whole
            document is written with no spaces. The row's placed rectangle is
            derived by `parcels.ts` from the outline, so nothing else has to
            travel: dropping `w`, `d`, `ry`, `area`, `plateau`, `rank`, `block`
            and `source` is lossless for the renderer and costs 55 % of the bytes.

The full table stays on disk as the build-time source, git-ignored, and is what
`--full` reads. What the renderer imports is the packed file this writes.
"""
import argparse
import json
import math
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FULL = os.path.join(ROOT, "public", "trace", "parcels-full.json")
OUT = os.path.join(ROOT, "src", "islands", "plan", "parcels.json")

AIM = (0.0, 0.0, -900.0)
FOV_Y = math.radians(50.0)
TILT_OFF_VERTICAL = math.radians(46.0)
POSES = [("plan", (163.3, 882.2, -1.2)), ("lower", (135.6, 732.2, -154.0)), ("near", (225.6, 550.9, -376.1))]
ASPECTS = [16.0 / 9.0, 21.0 / 9.0]
MARGIN_M = 400.0
M_PER_UNIT = 1.18


def footprint(pos, aspect):
    """The frustum's ground quad from `pos`, grown by MARGIN_M about its centre."""
    fwd = [AIM[0] - pos[0], AIM[1] - pos[1], AIM[2] - pos[2]]
    n = math.sqrt(sum(v * v for v in fwd))
    fwd = [v / n for v in fwd]
    right = [fwd[2], 0.0, -fwd[0]]
    n = math.sqrt(sum(v * v for v in right))
    right = [v / n for v in right]
    up = [right[1] * fwd[2] - right[2] * fwd[1],
          right[2] * fwd[0] - right[0] * fwd[2],
          right[0] * fwd[1] - right[1] * fwd[0]]
    ty = math.tan(FOV_Y / 2.0)
    tx = ty * aspect
    quad = []
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        d = [fwd[i] + sx * tx * right[i] + (-sy) * ty * up[i] for i in range(3)]
        if d[1] >= 0:
            raise SystemExit("ray leaves the ground: this pose is not looking down")
        t = -pos[1] / d[1]
        quad.append((pos[0] + t * d[0], pos[2] + t * d[2]))
    cx = sum(p[0] for p in quad) / 4.0
    cz = sum(p[1] for p in quad) / 4.0
    grow = MARGIN_M / M_PER_UNIT
    out = []
    for x, z in quad:
        vx, vz = x - cx, z - cz
        d = math.hypot(vx, vz) or 1.0
        out.append((x + vx / d * grow, z + vz / d * grow))
    return ccw(out)


def _island():
    """The landmass outline, from Night City Navigator's own `natural=land` way (ODbL)."""
    try:
        import ncz_land as L
    except ImportError:  # run from elsewhere: the script's own folder is on the path when it is executed
        return None
    land = L.landmass()
    return {"name": land["name"], "source": "Night City Navigator, natural=land (ODbL)",
            "p": [[round(x, 1), round(z, 1)] for x, z in land["p"]]}


def ccw(pts):
    a = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
            for i in range(len(pts)))
    return pts if a > 0 else pts[::-1]


def inside(poly, x, z):
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        if (x2 - x1) * (z - z1) - (z2 - z1) * (x - x1) < 0:
            return False
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", default=FULL)
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--dry", action="store_true", help="print the gates, write nothing")
    args = ap.parse_args()

    full_bytes = os.path.getsize(args.full)
    table = json.load(open(args.full, encoding="utf-8"))
    rows = table["parcels"]

    quads = [footprint(pos, aspect) for _, pos in POSES for aspect in ASPECTS]
    xs = [p[0] for q in quads for p in q]
    zs = [p[1] for q in quads for p in q]
    print("envelope  the union's box  x %.0f..%.0f  z %.0f..%.0f  (%.0f x %.0f m, margin %.0f m)"
          % (min(xs), max(xs), min(zs), max(zs),
             (max(xs) - min(xs)) * M_PER_UNIT, (max(zs) - min(zs)) * M_PER_UNIT, MARGIN_M))

    kept = []
    for r in rows:
        for x, z in r["pts"]:
            if any(inside(q, x, z) for q in quads):
                kept.append(r)
                break
    dropped = len(rows) - len(kept)
    print("rows      %d in, %d kept, %d dropped (%.1f %%)"
          % (len(rows), len(kept), dropped, 100.0 * dropped / max(len(rows), 1)))

    packed = {
        "v": 2,
        "frame": table.get("frame"),
        "units": table.get("units"),
        "registration": table.get("registration"),
        "plaza": table.get("plaza"),
        "anchor": table.get("anchor"),
        "roads": table.get("roads", []),
        "island": _island(),
        "stats": dict(table.get("stats", {}), count=len(kept), envelope_dropped=dropped),
        "parcels": [[r["id"], round(r["height"], 1),
                     [[round(x, 1), round(z, 1)] for x, z in r["pts"]]] for r in kept],
    }
    body = json.dumps(packed, separators=(",", ":"), ensure_ascii=False)
    print("bytes     full %d B -> packed %d B (%.0f %% of the full table, %.2f MB)"
          % (full_bytes, len(body.encode("utf-8")), 100.0 * len(body.encode("utf-8")) / full_bytes,
             len(body.encode("utf-8")) / 1048576.0))
    if args.dry:
        print("dry run: nothing written")
        return
    with open(args.out, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(body + "\n")
    print("wrote %s" % args.out)


if __name__ == "__main__":
    main()
