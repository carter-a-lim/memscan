import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { MeshBasicMaterial, Vector3 } from "three";
import { Post } from "../world/Post";
import { Character, CLIPS, type ClipName } from "./Character";

/**
 * The character on a grey set, with the site's own post chain.
 *
 * This exists to judge one thing the grey Blender sheet cannot: whether the ink
 * and the halftone survive a *deforming* mesh in this renderer, at this dot
 * period, on a figure this size in frame. The set is deliberately dull and has
 * no mass registration, so every ink line on screen belongs to him.
 *
 * `?clip=<name>&t=<seconds>` pins a clip and a second, which is what makes a
 * capture reproducible: the same URL always renders the same frame.
 */

const SET_GREY = "#4a4d55";
const SET_FLOOR = "#3c3f46";

function GreySet() {
  const floor = useMemo(() => new MeshBasicMaterial({ color: SET_FLOOR }), []);
  const backdrop = useMemo(() => new MeshBasicMaterial({ color: SET_GREY }), []);
  return (
    <group name="grey-set">
      <mesh rotation-x={-Math.PI / 2} material={floor}>
        <planeGeometry args={[40, 40]} />
      </mesh>
      <mesh position={[0, 3, -6]} material={backdrop}>
        <planeGeometry args={[40, 14]} />
      </mesh>
    </group>
  );
}

function staging(distance: number) {
  const target = new Vector3(0, 0.86, 0);
  const camera = { position: [distance * 0.62, 1.28, distance * 0.78] as [number, number, number], fov: 50 };
  return { target, camera };
}

export interface PreviewProps {
  clip?: ClipName;
  time?: number;
  distance?: number;
  yaw?: number;
}

function fromUrl(): PreviewProps {
  if (typeof location === "undefined") return {};
  const q = new URLSearchParams(location.search);
  const clip = q.get("clip");
  const t = q.get("t");
  const dist = q.get("dist");
  const yaw = q.get("yaw");
  return {
    clip: CLIPS.includes(clip as ClipName) ? (clip as ClipName) : undefined,
    time: t !== null && Number.isFinite(Number(t)) ? Number(t) : undefined,
    distance: dist !== null ? Number(dist) : undefined,
    yaw: yaw !== null ? Number(yaw) : undefined
  };
}

export function Preview(props: PreviewProps) {
  const pinned = useMemo(fromUrl, []);
  const clip = props.clip ?? pinned.clip ?? "stand";
  const time = props.time ?? pinned.time;
  const distance = props.distance ?? pinned.distance ?? 3.6;
  // The camera sits at +x/+z, so this yaw is the one that turns him to face it.
  const yaw = props.yaw ?? pinned.yaw ?? 0.67;
  const [active, setActive] = useState<ClipName>(clip);
  const [held, setHeld] = useState<number | undefined>(time);
  const stage = useMemo(() => staging(distance), [distance]);

  return (
    <div className="character-preview">
      <Canvas
        dpr={1}
        gl={{ antialias: true, alpha: false }}
        camera={{ position: stage.camera.position, fov: stage.camera.fov, near: 0.05, far: 80 }}
        onCreated={({ camera }) => camera.lookAt(stage.target)}
      >
        <color attach="background" args={[SET_GREY]} />
        <GreySet />
        <Character clip={active} time={held} yaw={yaw} />
        <Post dpr={1} />
      </Canvas>

      <div className="character-hud">
        {CLIPS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === active}
            onClick={() => {
              setActive(name);
              setHeld(undefined);
            }}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

export default Preview;
