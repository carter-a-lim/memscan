"""Decode a Night City Zoning district _data.dds into building instances.

The texture is three square blocks laid side by side inside one RGBA16 UNORM
image: block 0 is position, block 1 is a quaternion, block 2 is a half-extent
scale. Block width is a third of the texture width, block height is the shorter
of the block width and the texture height; everything outside the blocks is
padding.

Decoding, per the reference implementation:
  position  pxyz / 65535 -> lerp(transMin, transMax) per axis, plus offset on X/Y
  rotation  pxyzw / 65535 * 2 - 1 -> normalise
  scale     pxyz / 65535 * cubeSize -> half extents, so full extent is x2
  empty     alpha below threshold, or a scale block that is exactly zero

Usage: python scripts/ncz-dds-instances.py ref/nczoning/westbrook_data.dds
Writes a JSON of instances beside the file if --out is given.
"""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

UINT16_MAX = 65535
PIXEL_OFFSET = 148
ALPHA_THRESH = 0.25


def read_header(path: Path) -> tuple[int, int, bytes]:
    raw = path.read_bytes()
    height, width = struct.unpack("<II", raw[12:20])
    return width, height, raw[PIXEL_OFFSET:]


def decode(path: Path, meta: dict) -> list[dict]:
    width, height, body = read_header(path)
    pixels = struct.unpack(f"<{width * height * 4}H", body[: width * height * 8])
    block_w = width // 3
    block_h = min(height, block_w)

    def at(tx: int, ty: int, c: int) -> int:
        return pixels[(ty * width + tx) * 4 + c]

    trans_min = meta["transMin"]
    trans_max = meta["transMax"]
    offset = meta["offset"]
    cube = meta["cubeSize"]

    out = []
    for ty in range(block_h):
        for tx in range(block_w):
            if at(tx, ty, 3) / UINT16_MAX < ALPHA_THRESH:
                continue
            sx = at(tx + block_w, ty, 0)
            sy = at(tx + block_w, ty, 1)
            sz = at(tx + block_w, ty, 2)
            if sx == 0 and sy == 0 and sz == 0:
                continue
            px, py, pz = (at(tx, ty, c) / UINT16_MAX for c in range(3))
            q = [(at(tx + block_w, ty, c) / UINT16_MAX) * 2 - 1 for c in range(4)]
            n = sum(v * v for v in q) ** 0.5 or 1.0
            hx = sx / UINT16_MAX * cube
            hy = sy / UINT16_MAX * cube
            hz = sz / UINT16_MAX * cube
            out.append(
                {
                    "x": trans_min[0] + (trans_max[0] - trans_min[0]) * px + offset[0],
                    "z": trans_min[1] + (trans_max[1] - trans_min[1]) * py + offset[1],
                    "y": trans_min[2] + (trans_max[2] - trans_min[2]) * pz,
                    "w": hx * 2,
                    "d": hy * 2,
                    "h": hz * 2,
                    "qa": q[3] / n,
                    "qb": q[0] / n,
                    "qc": q[2] / n,
                    "qd": -q[1] / n,
                }
            )
    return out


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: ncz-dds-instances.py <district>_data.dds [--out file.json]")
    path = Path(sys.argv[1])
    meta_path = path.parent / "instance-meta.json"
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else None
    if meta is None:
        raise SystemExit(f"need {meta_path} with cubeSize/transMin/transMax/offset")
    instances = decode(path, meta)
    heights = sorted(i["h"] for i in instances)
    widths = sorted(i["w"] for i in instances)
    print(f"{path.name}: {len(instances)} instances")
    print(f"  height  p50 {heights[len(heights) // 2]:.1f} m  p90 {heights[int(len(heights) * 0.9)]:.1f} m")
    print(f"  width   p50 {widths[len(widths) // 2]:.1f} m  p90 {widths[int(len(widths) * 0.9)]:.1f} m")
    if "--out" in sys.argv:
        dest = Path(sys.argv[sys.argv.index("--out") + 1])
        dest.write_text(json.dumps(instances))
        print(f"  wrote {dest}")


if __name__ == "__main__":
    main()
