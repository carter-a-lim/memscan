import { useEffect, useMemo, useRef } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { AnimationMixer, Mesh, Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { withBase } from "../../lib/url";
import { NEON } from "../world/manifest";
import { characterEmit, characterMass, type CharacterSlot } from "./material";

/**
 * Carter's figure, mounted. One skinned mesh, five slots, six named clips.
 *
 * The motion pass drives this by **clip name** and by **bone name** and nothing
 * else: `run`, `jump`, `star`, `splat`, `standup`, `stand` in
 * `public/models/character-carter.glb`, and the joint table in
 * `handoffs/MEMS-19/joints.md`. Nothing here reads the camera or the clock of
 * the beat — pass `time` and the clip holds the exact second you asked for,
 * which is what makes a capture of one frame reproducible.
 *
 * The figure is authored in metres and exported at 1 unit = 1 metre, like the
 * cutscene stages him. He is not an `ALT_SCALE` model; do not scale him.
 */

export const CLIPS = ["stand", "run", "jump", "star", "splat", "standup"] as const;
export type ClipName = (typeof CLIPS)[number];

export const CHARACTER_URL = withBase("/models/character-carter.glb");

/** Slots that emit rather than shade, and what they are. */
const EMISSIVE: Partial<Record<CharacterSlot, { hex: string; scan?: boolean }>> = {
  LIT: { hex: NEON.sodium },
  RED: { hex: NEON.magenta },
  HOLO: { hex: NEON.cyan, scan: true }
};

function dress(root: Object3D): Object3D {
  const mass = {
    L3: characterMass("L3"),
    L4: characterMass("L4")
  };
  root.traverse((object) => {
    if (!(object as Mesh).isMesh) return;
    const mesh = object as Mesh;
    const slot = (mesh.material as { name?: string })?.name as CharacterSlot | undefined;
    if (slot && slot in mass) {
      mesh.material = mass[slot as "L3" | "L4"];
      return;
    }
    const emit = slot ? EMISSIVE[slot] : undefined;
    if (emit) mesh.material = characterEmit(emit.hex, { scan: emit.scan });
  });
  return root;
}

export interface CharacterApi {
  root: Object3D;
  play: (clip: ClipName, opts?: { at?: number; speed?: number; loop?: boolean }) => void;
  /** Seconds into the clip the mixer is holding, for a capture to assert. */
  time: () => number;
}

export interface CharacterProps {
  /** A clip to hold. Omit and nothing plays; the bind pose stands. */
  clip?: ClipName | null;
  /** Seconds into that clip. When given, the clip is pinned to it. */
  time?: number;
  /** Playback speed for a clip left running. */
  speed?: number;
  loop?: boolean;
  /** Yaw of the whole figure, radians. The staging owns this, not the model. */
  yaw?: number;
  onReady?: (api: CharacterApi) => void;
}

export function Character({ clip = null, time, speed = 1, loop = true, yaw = 0, onReady }: CharacterProps) {
  const gltf = useLoader(GLTFLoader, CHARACTER_URL, (loader) => {
    loader.setMeshoptDecoder(MeshoptDecoder);
  }) as GLTF;

  const { root, mixer, clips } = useMemo(() => {
    const scene = cloneSkinned(gltf.scene);
    dress(scene);
    const built = new AnimationMixer(scene);
    const byName = new Map(gltf.animations.map((entry) => [entry.name, entry]));
    return { root: scene, mixer: built, clips: byName };
  }, [gltf]);

  const action = useRef<ReturnType<AnimationMixer["clipAction"]> | null>(null);

  const play = useMemo(
    () => (name: ClipName, opts: { at?: number; speed?: number; loop?: boolean } = {}) => {
      const source = clips.get(name);
      if (!source) return;
      action.current?.stop();
      const next = mixer.clipAction(source);
      next.setLoop(opts.loop === false ? 2200 : 2201, opts.loop === false ? 1 : Infinity);
      next.reset();
      next.play();
      next.time = opts.at ?? 0;
      next.timeScale = opts.speed ?? 1;
      action.current = next;
      mixer.update(0);
    },
    [clips, mixer]
  );

  const api = useMemo<CharacterApi>(
    () => ({ root, play, time: () => action.current?.time ?? 0 }),
    [root, play]
  );

  useEffect(() => {
    onReady?.(api);
  }, [api, onReady]);

  useEffect(() => {
    if (!clip) return;
    play(clip, { at: time ?? 0, speed: loop ? speed : 1, loop });
    // `time` is pinned after the action exists, so a capture can ask for an
    // exact second of a clip without the mixer having already advanced.
    if (typeof time === "number") mixer.update(0);
  }, [clip, time, speed, loop, play, mixer]);

  useFrame((_state, delta) => {
    if (typeof time === "number" && action.current) {
      action.current.time = time;
      mixer.update(0);
      return;
    }
    mixer.update(delta);
  });

  useEffect(() => () => {
    mixer.stopAllAction();
  }, [mixer]);

  return <primitive object={root} rotation-y={yaw} />;
}
