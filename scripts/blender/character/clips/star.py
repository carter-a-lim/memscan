"""The star fall, V2's spread with the strongest rock on it.

13.5 s, one shot, no loop. The pose is V2's -- pitch 102, legs to 68 and 62,
arms to 86 and 82 -- and the difference is the life: a 24 degree roll on the
slowest period in the clip, 3.4 s, and the widest drift of the three on every
limb that carries one. Elbows are held rather than drifting: that one term was
what pushed the delivered GLB past the 180 KiB cap, and a forearm wobble is the
cheapest thing to spend it on. This is the version that asks whether the most
movement is still legible at the size the film actually shows him, or whether it
turns the X into noise.

No two limbs share a period and none of them divides 13.5 s, so nothing inside
the clip repeats and the wrap at the end of the beat is on a fresh phase.
"""

from __future__ import annotations

import math

NAME = "star"
SECONDS = 13.500
FPS = 24
LOOP = False

# The pose. (fwd, out, twist) degrees in `rig.quat_for`'s convention, and the
# torso pitch is split hips/spine/chest so no single joint carries more than
# thirty-something of it: the mesh has two influences per vertex and one joint
# doing the whole ninety degree bend creases the waist into a fold.
_P = {
    "pitch": (22.0, 44.0, 36.0),
    "neck": -28.0,
    "head": -48.0,
    "head_out": 10.0,
    "head_twist": 6.0,
    "armL": (14.0, 86.0),
    "armR": (16.0, -82.0),
    "armLF": (8.0, -6.0),
    "handL": (6.0, -4.0),
    "armRF": (10.0, -4.0),
    "handR": (8.0, -4.0),
    "legL": (-32.0, 68.0),
    "legR": (-30.0, -62.0),
    "legLF": (10.0, 2.0),
    "legRF": (-2.0, -10.0),
    "footL": (-8.0, 10.0),
    "footR": (-2.0, 8.0),
    "roll": 24.0,
    "drift": 1.5,
    "hair": (-132.0, -52.0, -116.0),
}


# Every signal has its own period and none of them divides 13.5 s, so the clip
# does not repeat inside the beat and the wrap at the end lands on a fresh
# phase rather than a seam.
ROLL_S = 3.4
ARM_L_S = 2.3
ARM_R_S = 2.9
LEG_L_S = 5.1
LEG_R_S = 3.7
TRAIL_S = 2.9
TRAIL_LAG = 0.2


def _wave(t, period, lag=0.0):
    return math.sin(2.0 * math.pi * (t - lag) / period)


def pose_at(t):
    p = _P
    d = p["drift"]
    roll = p["roll"] * _wave(t, ROLL_S)
    aL = _wave(t, ARM_L_S) * d
    aR = _wave(t, ARM_R_S, 0.6) * d
    lgL = _wave(t, LEG_L_S) * d
    lgR = _wave(t, LEG_R_S, 1.7) * d
    trail = _wave(t, TRAIL_S, TRAIL_LAG) * d

    hips, spine, chest = p["pitch"]
    armL_f, armL_o = p["armL"]
    armR_f, armR_o = p["armR"]
    legL_f, legL_o = p["legL"]
    legR_f, legR_o = p["legR"]
    hairA, hairB, coat = p["hair"]

    return {
        # The pitch, spread so the waist bends like a back and not like a hinge.
        # The roll is the rock: it is most of the chest, some of the spine and a
        # little of the hips, so the whole spread leans rather than the
        # shoulders twisting inside a fixed pelvis.
        "hips": (hips, 0.0, roll * 0.15),
        "spine": (spine, 0.0, roll * 0.35),
        "chest": (chest, 0.0, roll * 0.50),
        # Head up off the floor: the neck and head extend back out of the chest
        # plane so he is looking up the wall, and the head counters a third of
        # the roll so the gaze does not swim with the rock.
        "neck": (p["neck"], 5.0, -roll * 0.12),
        "head": (p["head"] - roll * 0.18, p["head_out"], p["head_twist"]),
        # Arms out and a little forward of the chest plane, elbows soft.
        "armLU": (armL_f + aL * 3.0, armL_o + aL * 8.0, -10.0),
        "armLF": (p["armLF"][0] + aL * 0.0, p["armLF"][1], 0.0),
        "handL": (p["handL"][0], p["handL"][1], 0.0),
        "armRU": (armR_f + aR * 3.0, armR_o - aR * 7.0, 10.0),
        "armRF": (p["armRF"][0] + aR * 0.0, p["armRF"][1], 0.0),
        "handR": (p["handR"][0], p["handR"][1], 0.0),
        # Legs to the far corners, knees a little slack so the lines are not two
        # straight sticks.
        "legLU": (legL_f + lgL * 3.0, legL_o + lgL * 7.0, 0.0),
        "legLF": (p["legLF"][0], p["legLF"][1], 0.0),
        "footL": (p["footL"][0], p["footL"][1], 0.0),
        "legRU": (legR_f + lgR * 2.0, legR_o - lgR * 7.0, 0.0),
        "legRF": (p["legRF"][0], p["legRF"][1], 0.0),
        "footR": (p["footR"][0], p["footR"][1], 0.0),
        # Hair thrown up over his head and the hem behind it, both trailing the
        # arms by a fifth of a second. These are the register rules from the
        # previous clip and they do not move.
        "hairA": (hairA - trail * 8.0, 0.0, 6.0),
        "hairB": (hairB - trail * 6.0, 0.0, 0.0),
        "coatTail": (coat - trail * 9.0, 0.0, -4.0),
    }


def root_at(t):
    """A centimetre of drift on its own slow period: enough that the frame is
    never quite still, small enough that the fall's path is the film's."""
    return (0.010 * _wave(t, 4.3), 0.014 * _wave(t, 6.1), 0.0)


# A key every 0.25 s: fast enough that the bezier cannot invent a shape
# between two of them, slow enough that the table stays a table. -- and with
# nothing sharp in the curves the compressor's resample collapses most of them,
# so the spacing costs less than it looks like it should.
STEP = 0.25
KEYS = [
    (round(i * STEP, 3), pose_at(i * STEP), root_at(i * STEP))
    for i in range(int(round(SECONDS / STEP)) + 1)
]
