"""The character's mesh accumulator: planar geometry with skin weights.

The hero kit accumulates boxes for towers. A figure needs three things the hero
kit does not have: a tube whose rings can bend, flat plates for hair and coat
that are thin enough to lose to a fold, and a weight per vertex so the armature
can move one part of it without moving the rest.

Everything here is authored in **metres, Y up, facing +Z**, which is the frame
`src/islands/world/cutscene/figure/rig.ts` already uses, so a joint can be
copied from that file into this one without a conversion. Unlike a hero, the
character exports at 1 unit = 1 metre: the cutscene stages him in metres.

Register rules, the same ones the mass materials obey:

  * every face is planar and hard. No smooth shading, no bevels, no UVs. The
    site's material reads light/base/shade off the face normal and the ink pass
    draws the crease, so a soft edge is a face the shader cannot land on.
  * five slots, named for the ramp family and nothing else: L3 (plum body),
    L4 (indigo outerwear and hair), LIT (sodium, the wrist panel and the seam
    lights), RED (magenta, the one accent) and HOLO (cyan, the projection).
  * a vertex carries at most two weights. Two is what a stylised joint needs:
    one bone on each side of the crease, 50/50 at the crease itself.
"""

from __future__ import annotations

import math

from mathutils import Vector

SLOTS = ("L3", "L4", "LIT", "RED", "HOLO")

# Base colours, so the GLB is sane in any viewer. The look in the site comes
# from the material, not from these — same rule as the heroes.
HEX = {
    "L3": (0.141, 0.090, 0.200, 1.0),
    "L4": (0.102, 0.122, 0.235, 1.0),
    "LIT": (1.000, 0.760, 0.290, 1.0),
    "RED": (1.000, 0.165, 0.353, 1.0),
    "HOLO": (0.208, 0.878, 0.878, 1.0),
}

# The emitter slots burn in the exporter's viewport, the way the heroes' do.
EMISSIVE = ("LIT", "RED", "HOLO")


def mix(a: dict, b: dict, t: float) -> dict:
    """Blend two weight dicts by t, renormalised and capped at two influences."""
    out: dict = {}
    for key, value in a.items():
        out[key] = out.get(key, 0.0) + value * (1.0 - t)
    for key, value in b.items():
        out[key] = out.get(key, 0.0) + value * t
    return top2(out)


def top2(weights: dict) -> dict:
    """Keep the two heaviest influences and renormalise. A third one would be
    dropped by the four-band skin attribute anyway; doing it here means the byte
    budget is decided at authoring time, not by the exporter."""
    items = [(k, v) for k, v in weights.items() if v > 1e-4]
    items.sort(key=lambda kv: kv[1], reverse=True)
    items = items[:2]
    total = sum(v for _, v in items)
    if total <= 0:
        return {}
    return {k: v / total for k, v in items}


class Skin:
    """Verts, quads, a slot per face and a weight per vert."""

    def __init__(self) -> None:
        self.verts: list[Vector] = []
        self.faces: list[tuple[int, ...]] = []
        self.face_mat: list[str] = []
        self.weights: list[dict] = []

    # -- raw ----------------------------------------------------------------

    def add(self, point, weights: dict) -> int:
        self.verts.append(Vector(point))
        self.weights.append(top2(weights))
        return len(self.verts) - 1

    def face(self, idx, mat: str) -> None:
        if len(set(idx)) < 3:
            return
        self.faces.append(tuple(idx))
        self.face_mat.append(mat)

    def quad(self, a, b, c, d, mat: str) -> None:
        self.face((a, b, c, d), mat)

    def counts(self) -> dict:
        tris = sum(len(f) - 2 for f in self.faces)
        return {"verts": len(self.verts), "faces": len(self.faces), "tris": tris}

    # -- shapes -------------------------------------------------------------

    def box(self, center, size, weights: dict, mat: str = "L3", taper: float = 1.0) -> None:
        """A box that may narrow on its top face — a wedge, a boot, a plate.

        `taper` scales the top face in x and z about the box centre, which is
        the one shape the body needs constantly: a thigh wider at the hip than
        the knee, a jaw narrower than the cranium.
        """
        cx, cy, cz = center
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        tx, tz = hx * taper, hz * taper
        bottom = [
            self.add((cx - hx, cy - hy, cz - hz), weights),
            self.add((cx + hx, cy - hy, cz - hz), weights),
            self.add((cx + hx, cy - hy, cz + hz), weights),
            self.add((cx - hx, cy - hy, cz + hz), weights),
        ]
        top = [
            self.add((cx - tx, cy + hy, cz - tz), weights),
            self.add((cx + tx, cy + hy, cz - tz), weights),
            self.add((cx + tx, cy + hy, cz + tz), weights),
            self.add((cx - tx, cy + hy, cz + tz), weights),
        ]
        for i in range(4):
            j = (i + 1) % 4
            self.quad(bottom[i], bottom[j], top[j], top[i], mat)
        self.face((bottom[3], bottom[2], bottom[1], bottom[0]), mat)
        self.face((top[0], top[1], top[2], top[3]), mat)

    def ring(self, cx: float, cz: float, y: float, rx: float, rz: float, sides: int, weights: dict, phase: float = 0.0):
        """One horizontal ring of a tube. Octagonal by default, flat face to +Z."""
        out = []
        for i in range(sides):
            a = 2.0 * math.pi * (i + 0.5) / sides + phase
            out.append(self.add((cx + rx * math.cos(a), y, cz + rz * math.sin(a)), weights))
        return out

    def tube(self, cx: float, cz: float, rings, mat: str, sides: int = 8, phase: float = 0.0,
             bottom: bool = True, top: bool = True) -> None:
        """A vertical tube from a list of rings.

        `rings` is [(y, rx, rz, weights, [dx, dz])] — dx/dz nudge one ring off
        the axis, which is how a calf or a chest gets its asymmetry without a
        second tube.
        """
        built = []
        for entry in rings:
            y, rx, rz, w = entry[0], entry[1], entry[2], entry[3]
            dx, dz = (entry[4] if len(entry) > 4 else (0.0, 0.0))
            built.append(self.ring(cx + dx, cz + dz, y, rx, rz, sides, w, phase))
        for a, b in zip(built, built[1:]):
            for i in range(sides):
                j = (i + 1) % sides
                self.quad(a[i], a[j], b[j], b[i], mat)
        if bottom:
            self.face(tuple(reversed(built[0])), mat)
        if top:
            self.face(tuple(built[-1]), mat)

    def plate(self, points, normal_hint, thickness: float, weights: dict, mat: str) -> None:
        """A flat panel with thickness — a coat tail, a hair lock, a screen.

        Wound so the panel's face points along `normal_hint`, and extruded
        backwards along it. Panels are the shape the anime read is made of: a
        flat plane catches one tone and its edge draws one line.
        """
        n = Vector(normal_hint).normalized()
        front = [self.add(Vector(p) + n * (thickness * 0.5), weights) for p in points]
        back = [self.add(Vector(p) - n * (thickness * 0.5), weights) for p in points]
        self.face(tuple(front), mat)
        self.face(tuple(reversed(back)), mat)
        count = len(points)
        for i in range(count):
            j = (i + 1) % count
            self.quad(front[i], back[i], back[j], front[j], mat)

    def strip(self, points_a, points_b, weights: dict, mat: str) -> None:
        """Two rails joined by quads — the cheap way to make a fin or a lock of
        hair that tapers to a point."""
        a = [self.add(p, weights) for p in points_a]
        b = [self.add(p, weights) for p in points_b]
        for i in range(len(a) - 1):
            self.quad(a[i], a[i + 1], b[i + 1], b[i], mat)

    def pyramid(self, base_center, base_size, apex, weights: dict, mat: str) -> None:
        """A four-sided point — a hair spike, a boot toe, a shoulder fin."""
        cx, cy, cz = base_center
        hx, hz = base_size[0] * 0.5, base_size[1] * 0.5
        base = [
            self.add((cx - hx, cy, cz - hz), weights),
            self.add((cx + hx, cy, cz - hz), weights),
            self.add((cx + hx, cy, cz + hz), weights),
            self.add((cx - hx, cy, cz + hz), weights),
        ]
        tip = self.add(apex, weights)
        for i in range(4):
            j = (i + 1) % 4
            self.face((base[i], base[j], tip), mat)
        self.face(tuple(reversed(base)), mat)
