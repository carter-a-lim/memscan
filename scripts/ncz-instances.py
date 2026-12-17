"""Decode Night City Zoning's per-district building instance tables.

`assets/dds/fixed/<district>_data.dds` is not a picture: their client decodes it on
the CPU into one InstancedMesh matrix per texel (assets/js/three-scene.js, the loop
that reads `pixels[pi+3] < NCZ.DDS_ALPHA_THRESH`). The texture is three 204-wide
blocks side by side per row — position, rotation, scale — each texel 4 x uint16.
The decoder below follows that loop exactly; nothing about the packing is invented
here.

Output: ref/nczoning/instances.json (git-ignored, local only)

The data is CDPR-derived. It never leaves this machine: no payload, no commit, no
`dist`. What we keep out of it is our own table of rectangles and heights.
"""
import json
import os
import struct

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DDS_DIR = os.path.join(ROOT, "ref", "nczoning")
OUT = os.path.join(DDS_DIR, "instances.json")

PIXEL_OFFSET = 148  # 128-byte header + 20-byte DX10 extension
U16 = 65535.0
DDS_ALPHA_THRESH = 0.01

# from their DISTRICT_META: cubeSize, transMin, transMax, offset (metres, CET space)
DISTRICTS = {
    "city_center": {"cube": 168.289993,
                    "transMin": [-770.609192, -530.549133, -40.6581497],
                    "transMax": [1316.82483, 649.75531, 642.893127],
                    "offset": [-2116.637, 106.508]},
    "westbrook": {"cube": 197.0,
                  "transMin": [-1078.94739, -1148.69434, -18.4205875],
                  "transMax": [1155.12, 1562.87903, 507.894714],
                  "offset": [-97.209, 590.849]},
    "heywood": {"cube": 197.236832,
                "transMin": [-1080.35107, -418.153046, -38.4002304],
                "transMax": [1136.94556, 1372.15979, 374.181305],
                "offset": [-1576.732, -1002.811]},
    "pacifica": {"cube": 305.600006,
                 "transMin": [-4008.396, -4575.14941, -51.9539986],
                 "transMax": [8258.31641, 7254.10059, 264.306946],
                 "offset": [-2422.441, -2368.156]},
    "santo_domingo": {"cube": 139.342102,
                      "transMin": [-1328.95288, -1880.02502, -37.5960007],
                      "transMax": [1555.26318, 1369.01294, 332.348328],
                      "offset": [-16, -1615]},
    "watson": {"cube": 237.175003,
               "transMin": [-1254.46997, -1258.68469, -24.7028503],
               "transMax": [1988.5448, 2032.52405, 475.268005],
               "offset": [-1979.372, 1873.951]},
}


def decode(path, meta):
    buf = open(path, "rb").read()
    if buf[:4] != b"DDS ":
        raise SystemExit("%s is not a DDS" % path)
    height, width = struct.unpack_from("<II", buf, 12)
    pixels = np.frombuffer(buf, dtype="<u2", offset=PIXEL_OFFSET)
    expected = width * height * 4
    if pixels.size != expected:
        raise SystemExit("%s: expected %d u16 values, read %d" % (path, expected, pixels.size))
    pixels = pixels.reshape(height, width, 4)

    block_w = width // 3
    block_h = min(height, block_w)
    out = []
    cube = meta["cube"]
    tmin, tmax, off = meta["transMin"], meta["transMax"], meta["offset"]
    for y in range(block_h):
        for x in range(block_w):
            pos = pixels[y, x]
            rot = pixels[y, x + block_w]
            scl = pixels[y, x + 2 * block_w]
            if pos[3] / U16 < DDS_ALPHA_THRESH:
                continue
            if scl[0] == 0 and scl[1] == 0 and scl[2] == 0:
                continue
            pr, pg, pb = pos[0] / U16, pos[1] / U16, pos[2] / U16
            cet_x = tmin[0] + (tmax[0] - tmin[0]) * pr + off[0]
            cet_y = tmin[1] + (tmax[1] - tmin[1]) * pg + off[1]
            cet_z = tmin[2] + (tmax[2] - tmin[2]) * pb
            qr, qg, qb, qa = (rot / U16) * 2 - 1
            ql = float(np.hypot(np.hypot(qr, qg), np.hypot(qb, qa))) or 1.0
            qx, qy, qz, qw = qr / ql, qb / ql, -qg / ql, qa / ql  # CET -> Three.js
            yaw = float(np.degrees(np.arctan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz))))
            hx = scl[0] / U16 * cube
            hy = scl[1] / U16 * cube
            hz = scl[2] / U16 * cube
            out.append({
                "x": cet_x, "y": cet_y, "z": cet_z,          # CET ground plane (x, y), z up
                "w": hx * 2, "d": hy * 2, "h": hz * 2,       # full extents in metres
                "yaw": yaw,
            })
    return out, width, height


def main():
    allinst = {}
    for name, meta in DISTRICTS.items():
        path = os.path.join(DDS_DIR, "%s_data.dds" % name)
        if not os.path.exists(path):
            print("missing %s — skipped" % os.path.basename(path))
            continue
        inst, w, h = decode(path, meta)
        allinst[name] = {"meta": meta, "texels": w * h, "instances": inst}
        print("%-14s %4d x %-4d texels  %6d instances" % (name, w, h, len(inst)))
    json.dump(allinst, open(OUT, "w", encoding="utf-8"), separators=(",", ":"))
    print("\nwrote %s (%.0f KB)" % (OUT, os.path.getsize(OUT) / 1024))


if __name__ == "__main__":
    main()
