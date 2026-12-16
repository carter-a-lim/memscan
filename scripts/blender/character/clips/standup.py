"""The stand-up: flat on his back to his feet, 0.92 s, one shot.

The crash beat gives him 3.9 s to be flat and 4.6 s to be up, so this is the
work in between. It is a decision, not a lift: the head comes up first and the
rest of him follows it, because a body that rises evenly reads as an elevator.

The root bone carries the get-up, from −90° (flat, head away down −Z) through
the sit to 0°. Its pivot is the floor point he ends standing on, so the pitch
alone walks him a metre forward and up; the offset is the correction that keeps
the *contacts* honest — about 0.12 m of lift while he is horizontal, then back to
zero, with a forward term that lets the pelvis hang behind the feet through the
rock instead of pinwheeling over the ankles.

What each key is for, in order (frames of 24 fps):

    0.000  flat, crooked: left leg long, right knee up. The crash left him that
           way, and a level, symmetric figure would read as a diagram.
    0.083  the head lifts and the chin goes to the chest. Two frames where
           nothing else moves. That is what makes the rest of it a decision.
    0.208  the curl takes, the left arm folds in and the hand finds the floor
           behind the hip.
    0.292  weight on the left hand. Elbow high, shoulder over the wrist, hips
           0.19 up off the ground.
    0.375  the press off that hand, right knee swinging under him.
    0.458  three points, none of them his back: trailing knee, planted foot, and
           the hand that is only just still on the floor.
    0.542  the rock — hands off, hips sliding forward while the trunk pitches
           through vertical. The knee is still down.
    0.625  the lean. Chest over the planted foot, trailing leg dragging, nothing
           lifted yet. This is the frame the pose has to be named from.
    0.708  the drive, trailing knee lifting through under the counterweight arms.
    0.792  nearly up, arms straight, still a hand's width forward.
    0.917  standing, on `clips/stand`'s own opening bone table, so the two clips
           butt together without a pop.

Hair and hem open where the impact threw them — the hair fanned on the floor
past his head, the hem still spread — and catch up over the first third, so the
first two frames are the only ones that remember the crash.

Every contact in here is solved, not eyeballed: the ankles, the planted hand and
the trailing knee were each placed on the floor in the authored frame and then
checked against the deformed mesh. The hip heights are what a bent leg allows.
"""

NAME = "standup"
SECONDS = 0.917
FPS = 24
LOOP = False

# `clips/stand`, key 0, bone for bone: the last key here has to land on it.
_UP = {
    "spine": (-1, 0, 0), "chest": (1, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
    "armLU": (2, 7, -6), "armLF": (9, 0, 0), "handL": (4, 0, 0),
    "armRU": (2, -7, 6), "armRF": (7, 0, 0), "handR": (4, 0, 0),
    "legLU": (0, 2, 0), "legLF": (-2, 0, 0), "footL": (1, 0, 0),
    "legRU": (0, -2, 0), "legRF": (0, 0, 0), "footR": (1, 0, 0),
    "hairA": (0, 0, 0), "hairB": (0, 0, 0), "coatTail": (0, 0, 0),
}

KEYS = [
    # Flat. Crooked on purpose: one leg long, one knee up, arms thrown wide on
    # the floor. Hair still fanned out past his head from the impact.
    (0.0, {
        "root": (-90, 0, 0),
        "spine": (2, 0, 0), "chest": (1, 0, 0), "neck": (-6, 0, 0), "head": (-4, 0, 0),
        "armLU": (4, 56, -12), "armLF": (16, 10, 0), "handL": (-6, 0, 0),
        "armRU": (0, -62, 12), "armRF": (10, -10, 0), "handR": (-6, 0, 0),
        "legLU": (27, 16, 0), "legLF": (-57, 0, 0), "footL": (8, 0, 0),
        "legRU": (61, -20, 0), "legRF": (-119, 0, 0), "footR": (14, 0, 0),
        "hairA": (-55, 0, 0), "hairB": (-12, 0, 0), "coatTail": (22, 0, 0),
    }, (0.0, 0.115, 0.020)),

    # The head comes up. Everything else holds.
    (2 / 24, {
        "root": (-90, 0, 0),
        "spine": (5.4, 0, 0), "chest": (4.3, 0, 0), "neck": (26, 0, 0), "head": (14, 0, 0),
        "armLU": (-12, 46, -10), "armLF": (34, 8, 0), "handL": (-6, 0, 0),
        "armRU": (-8, -52, 10), "armRF": (28, -8, 0), "handR": (-6, 0, 0),
        "legLU": (27, 16, 0), "legLF": (-57, 0, 0), "footL": (8, 0, 0),
        "legRU": (61, -20, 0), "legRF": (-119, 0, 0), "footR": (14, 0, 0),
        "hairA": (-52, 0, 0), "hairB": (-11, 0, 0), "coatTail": (21, 0, 0),
    }, (0.0, 0.115, 0.020)),

    # The curl takes hold; the left arm folds in under him and the hand finds
    # the floor behind the hip.
    (5 / 24, {
        "root": (-89, 0, 0),
        "spine": (13.4, 0, 0), "chest": (10.7, 0, 0), "neck": (12, 0, 0), "head": (6, 0, 0),
        "armLU": (-71, 16, 0), "armLF": (120, 0, 0), "handL": (20, 0, 0),
        "armRU": (-34, -16, 0), "armRF": (83, 0, 0), "handR": (20, 0, 0),
        "legLU": (28, 11, 0), "legLF": (-60, 0, 0), "footL": (6, 0, 0),
        "legRU": (59, -14, 0), "legRF": (-118, 0, 0), "footR": (12, 0, 0),
        "hairA": (-45, 0, 0), "hairB": (-10, 0, 0), "coatTail": (18, 0, 0),
    }, (0.0, 0.114, 0.030)),

    # Weight on the left hand. Elbow high, shoulder over the wrist, hips 0.19
    # off the ground. Right forearm braced on the right thigh.
    (7 / 24, {
        "root": (-88.5, 0, 0),
        "spine": (20, 0, 0), "chest": (16, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
        "armLU": (-79, 16, 0), "armLF": (98, 0, 0), "handL": (55, 0, 0),
        "armRU": (-11, -16, 0), "armRF": (82, 0, 0), "handR": (30, 0, 0),
        "legLU": (30, 6, 0), "legLF": (-67, 0, 0), "footL": (-51, 0, 0),
        "legRU": (55, -8, 0), "legRF": (-117, 0, 0), "footR": (-26, 0, 0),
        "hairA": (-36, 0, 0), "hairB": (-9, 0, 0), "coatTail": (14, 0, 0),
    }, (0.0, 0.141, 0.050)),

    # The press. Still on the hand, right knee driving under him, left heel
    # coming down where the foot will stay for the rest of the clip.
    (9 / 24, {
        "root": (-84, 0, 0),
        "spine": (27.5, 0, 0), "chest": (22, 0, 0), "neck": (0, 0, 0), "head": (-2, 0, 0),
        "armLU": (-56, 16, 0), "armLF": (56, 0, 0), "handL": (40, 0, 0),
        "armRU": (15, -16, 0), "armRF": (68, 0, 0), "handR": (20, 0, 0),
        "legLU": (41, 0, 0), "legLF": (-90, 0, 0), "footL": (-34, 0, 0),
        "legRU": (73, 0, 0), "legRF": (-133, 0, 0), "footR": (40, 0, 0),
        "hairA": (-26, 0, 0), "hairB": (-8, 0, 0), "coatTail": (8, 0, 0),
    }, (0.0, 0.134, 0.135)),

    # Three points and none of them his back: trailing knee down, left foot
    # planted flat, hand leaving the floor.
    (11 / 24, {
        "root": (-74, 0, 0),
        "spine": (31.9, 0, 0), "chest": (25.5, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
        "armLU": (-45, 16, 0), "armLF": (45, 0, 0), "handL": (10, 0, 0),
        "armRU": (19, -16, 0), "armRF": (86, 0, 0), "handR": (10, 0, 0),
        "legLU": (27, 0, 0), "legLF": (-54, 0, 0), "footL": (-46, 0, 0),
        "legRU": (-21, 0, 0), "legRF": (-166, 0, 0), "footR": (32, 0, 0),
        "hairA": (-18, 0, 0), "hairB": (-8, 0, 0), "coatTail": (6, 0, 0),
    }, (0.0, 0.066, 0.284)),

    # The rock. Hands off, hips sliding forward 0.22 m and up 0.07 while the
    # trunk pitches through vertical. The trailing knee is still down.
    (13 / 24, {
        "root": (-62, 0, 0),
        "spine": (37.1, 0, 0), "chest": (29.7, 0, 0), "neck": (8, 0, 0), "head": (4, 0, 0),
        "armLU": (-26, 16, 0), "armLF": (52, 0, 0), "handL": (0, 0, 0),
        "armRU": (26, -16, 0), "armRF": (83, 0, 0), "handR": (0, 0, 0),
        "legLU": (45, 0, 0), "legLF": (-89, 0, 0), "footL": (-18, 0, 0),
        "legRU": (-34, 0, 0), "legRF": (-145, 0, 0), "footR": (35, 0, 0),
        "hairA": (-16, 0, 0), "hairB": (-8, 0, 0), "coatTail": (10, 0, 0),
    }, (0.0, -0.042, 0.392)),

    # The lean: chest over the planted foot, trailing leg dragging behind,
    # everything still low. Nothing has been lifted yet — this frame is weight.
    (15 / 24, {
        "root": (-48, 0, 0),
        "spine": (54.1, 0, 0), "chest": (43.3, 0, 0), "neck": (18, 0, 0), "head": (10, 0, 0),
        "armLU": (38, 16, 0), "armLF": (82, 0, 0), "handL": (0, 0, 0),
        "armRU": (38, -16, 0), "armRF": (67, 0, 0), "handR": (0, 0, 0),
        "legLU": (47, 0, 0), "legLF": (-110, 0, 0), "footL": (15, 0, 0),
        "legRU": (-57, 0, 0), "legRF": (-104, 0, 0), "footR": (31, 0, 0),
        "hairA": (-18, 0, 0), "hairB": (-12, 0, 0), "coatTail": (14, 0, 0),
    }, (0.0, -0.136, 0.484)),

    # The drive. Trailing foot sweeping in under the counterweight arms, trunk
    # still carrying forward over the foot.
    (17 / 24, {
        "root": (-30, 0, 0),
        "spine": (40.6, 0, 0), "chest": (32.5, 0, 0), "neck": (4, 0, 0), "head": (0, 0, 0),
        "armLU": (19, 16, 0), "armLF": (75, 0, 0), "handL": (0, 0, 0),
        "armRU": (8, -16, 0), "armRF": (97, 0, 0), "handR": (0, 0, 0),
        "legLU": (36, 0, 0), "legLF": (-98, 0, 0), "footL": (32, 0, 0),
        "legRU": (19, 0, 0), "legRF": (-128, 0, 0), "footR": (30, 0, 0),
        "hairA": (-20, 0, 0), "hairB": (-12, 0, 0), "coatTail": (16, 0, 0),
    }, (0.0, -0.177, 0.400)),

    # Nearly up: arms straight, still a hand's width forward of the vertical.
    (19 / 24, {
        "root": (-12, 0, 0),
        "spine": (14.3, 0, 0), "chest": (11.4, 0, 0), "neck": (2, 0, 0), "head": (0, 0, 0),
        "armLU": (15, 16, 0), "armLF": (11, 0, 0), "handL": (0, 0, 0),
        "armRU": (15, -16, 0), "armRF": (4, 0, 0), "handR": (0, 0, 0),
        "legLU": (27, 0, 0), "legLF": (-61, 0, 0), "footL": (22, 0, 0),
        "legRU": (10, 0, 0), "legRF": (-61, 0, 0), "footR": (39, 0, 0),
        "hairA": (-8, 0, 0), "hairB": (-6, 0, 0), "coatTail": (8, 0, 0),
    }, (0.0, -0.100, 0.181)),

    (22 / 24, _UP, None),
]
