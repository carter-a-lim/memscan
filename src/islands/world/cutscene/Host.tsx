/**
 * The figure in the set: where he stands, which clip is on him, and the second
 * inside it — nothing else.
 *
 * MEMS-17 locked the motion and MEMS-19 put a rig under it. This file is the
 * join between them, and it is deliberately thin:
 *
 *   - the staging carries **position and yaw only**. The blockout needed a root
 *     tilt and a quarter-height squash because it had no pose of its own; a
 *     skinned rig carries the pose in its clips, and those two transforms rotate
 *     him flat into the deck and take him out of the frame at contact.
 *   - every clip is looked up by **name** and pinned to a **local second** off
 *     the sequence clock. Nothing here reads a wall clock or a delta: the pose
 *     at `t` is a pure function of `t`, so a stepped capture and a live run put
 *     the same bones in the same place.
 *   - the run is first person until he is in the picture, so `hide` is a real
 *     state and not a scale of zero.
 *
 * He is mounted inside the cutscene set group, which is authored in metres and
 * scaled once by `ALT_SCALE`, so `live.body` is already in this file's units.
 */

import { Suspense, useCallback, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Mesh } from "three";
import { Character, type CharacterApi, type ClipName } from "../../character/Character";
import { live, type Pose } from "./live";

/** Where the crash rig's own key table starts: frame 1393, t 23.200. */
export const CRASH_T = 23.2;

/** The lock's hide window: the descent, and the run before he is in shot. */
const SEEN = 7.55;

/**
 * The clip table, in exported units. The lengths are the clips' own; the only
 * rate here is the run's 0.9667, which is what matches the camera's 2.9 Hz bob.
 * None of these numbers is this file's to change.
 */
const RUN = { start: 2.6, rate: 0.9667, length: 0.6667 };
const JUMP = { start: 8.95 + 0.12, length: 0.6666 };
/**
 * `star` is a one-shot of exactly the fall beat: the cut at frame 583 lets him go
 * and the cut at 1393 lands him, which is 13.5 s. Its length is the clip's own,
 * read off the exported file, and the driver holds the last frame rather than
 * wrapping — an 11.6× loop of the entry pose is what made him read as standing in
 * mid-air.
 */
const STAR = { start: 583 / 60, length: 13.5 };
const SPLAT = { start: 2.4, length: 0.3332 };
const STANDUP = { start: 3.6, length: 0.9166 };
const STAND = { length: 2.4167 };

export interface ClipCue {
  clip: ClipName;
  /** Seconds into that clip. */
  local: number;
  /** Run and stand are cycles; jump, star, splat and standup are one-shots. */
  loop: boolean;
}

/** A cycle: always lands inside `0 .. length`. */
const wrap = (v: number, length: number) => ((v % length) + length) % length;

/** A one-shot: held at its first or its last frame, never looped. */
const hold = (v: number, length: number) => Math.min(length, Math.max(0, v));

/**
 * pose → clip → local second. Pure in `(pose, t)`.
 *
 * `jump`, `splat` and `standup` clamp rather than wrap — a one-shot that looped
 * would have him pushing off the parapet a second time while he is on the floor.
 */
export function clipFor(pose: Pose, t: number): ClipCue | null {
  const crashT = t - CRASH_T;
  switch (pose) {
    case "hide":
      return null;
    case "run":
      return { clip: "run", local: wrap((t - RUN.start) * RUN.rate, RUN.length), loop: true };
    case "leap":
      return { clip: "jump", local: hold(t - JUMP.start, JUMP.length), loop: false };
    case "fall":
      return { clip: "star", local: hold(t - STAR.start, STAR.length), loop: false };
    case "splat":
      return { clip: "splat", local: hold(crashT - SPLAT.start, SPLAT.length), loop: false };
    case "keel":
    case "sit":
    case "up":
      return { clip: "standup", local: hold(crashT - STANDUP.start, STANDUP.length), loop: false };
    case "stand":
      return { clip: "stand", local: wrap(t, STAND.length), loop: true };
  }
}

/**
 * The pose the locked beat table asks for at `t`, transcribed from the beat
 * rows so the clip clock can be asserted without a browser or a driver.
 *
 * The film reads `live.pose` — the driver owns what he is doing. This is the
 * reference the assertion is made against, not a second source of truth.
 */
function poseAt(t: number): Pose {
  if (t < SEEN) return "hide"; // the descent, and the run while the lens is his eyes
  if (t < 8.2) return "run"; // he runs on into a frame the camera has stopped in
  if (t < 8.22) return "stand"; // the watch position, its first frame at rest
  if (t < 8.4) return "run"; // the last stride
  if (t < 9.33) return "leap"; // crouch, push, over the lip
  if (t < CRASH_T) return "fall"; // the held fall
  const crashT = t - CRASH_T;
  if (crashT < 2.4) return "fall"; // he arrives into the composed shot
  if (crashT < 3.3) return "splat";
  if (crashT < 3.9) return "keel";
  if (crashT < 4.3) return "sit";
  return "up"; // the get-up, and the walk toward the alley
}

/** `clipFor(poseAt(t), t)`, for asserting the clock without rendering a frame. */
export function clipAt(t: number): { clip: ClipName; local: number } | null {
  const cue = clipFor(poseAt(t), t);
  return cue ? { clip: cue.clip, local: cue.local } : null;
}

export function Host() {
  const host = useRef<Group | null>(null);
  const figure = useRef<CharacterApi | null>(null);

  const onReady = useCallback((api: CharacterApi) => {
    figure.current = api;
    // A skinned mesh carries the bounding sphere it was bound with, and the fall
    // takes him hundreds of metres outside it. Culled on the authored bound he
    // pops out of the frame mid-drop, which is the one thing the shot cannot do.
    api.root.traverse((object) => {
      if ((object as Mesh).isMesh) object.frustumCulled = false;
    });
  }, []);

  useFrame(() => {
    const group = host.current;
    if (!group) return;
    const pose = live.pose;

    // Position and yaw, and nothing that animates scale or lean.
    group.visible = pose !== "hide";
    group.position.set(live.body[0], live.body[1], live.body[2]);
    group.rotation.set(0, pose === "fall" ? 0 : Math.PI, 0);

    const cue = clipFor(pose, live.t);
    const api = figure.current;
    if (!cue || !api) return;
    // Speed 0 because the time is written here every frame, not advanced by the
    // mixer: the action is pinned to `cue.local` and the clip's own timeScale
    // stays out of it, so no delta can ever reach the pose.
    api.play(cue.clip, { at: cue.local, speed: 0, loop: cue.loop });
  });

  return (
    <group ref={host} name="host">
      <Suspense fallback={null}>
        <Character onReady={onReady} />
      </Suspense>
    </group>
  );
}
