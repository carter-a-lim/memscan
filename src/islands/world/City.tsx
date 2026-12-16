import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  Vector3
} from "three";
import type { Building, Piece } from "./massing";
import type { CityData } from "./city-worker";
import { massMaterial } from "./toon";
import { hazeFade } from "./hazeFade";
import { NEON } from "./manifest";
import { world } from "./state";

/**
 * The city, rendered from the building grammar.
 *
 * Blocks are batched into square chunks of the plan and each chunk is one merged
 * geometry per mass family. A chunk is the unit of culling: the fog hides whole
 * chunks, the way it would hide the buildings in them, and the draw call stays
 * one for four by four blocks instead of one per block.
 *
 * The build itself is not here any more. Generating the plan and merging five
 * thousand boxes held the main thread for most of a second, which is the largest
 * single item in the page's total blocking time, so it moved to
 * `city-worker.ts` and arrives as transferable buffers. What is left on this
 * thread is a BufferGeometry around each buffer.
 *
 * This sits beside `Blocks.tsx`, which is the earlier single-prism city and is
 * left intact: the swap is a mount in `Stage`, so it reverts by file.
 */

function Instanced({
  pieces,
  color,
  fog = true
}: {
  pieces: Piece[];
  color: string;
  /** A crown marker light is read through the haze, not dissolved into it. */
  fog?: boolean;
}) {
  const geometry = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const material = useMemo(() => {
    const m = new MeshBasicMaterial({ color: new Color(color), toneMapped: false, fog });
    // An unfogged marker light is the frame's life at the plaza and its noise
    // from orbit; the fade steps it into the haze with distance and leaves it
    // alone inside six hundred metres.
    return fog ? m : hazeFade(m, 0.9);
  }, [color, fog]);
  const tint = useMemo(() => new Color(), []);
  const place = (node: InstancedMesh | null) => {
    if (!node) return;
    const dummy = new Object3D();
    pieces.forEach((p, i) => {
      if (p.color) node.setColorAt(i, tint.set(p.color));
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx ?? 0, p.ry ?? 0, 0);
      dummy.scale.set(p.w, p.h, p.d);
      dummy.updateMatrix();
      node.setMatrixAt(i, dummy.matrix);
    });
    node.instanceMatrix.needsUpdate = true;
    if (node.instanceColor) node.instanceColor.needsUpdate = true;
    node.computeBoundingSphere();
  };
  if (!pieces.length) return null;
  return <instancedMesh ref={place} args={[geometry, material, pieces.length]} frustumCulled={false} />;
}

export function City() {
  const group = useRef<Group | null>(null);
  const emissive = useRef<Group | null>(null);
  const [data, setData] = useState<CityData | null>(null);

  useEffect(() => {
    const worker = new Worker(new URL("./city-worker.ts", import.meta.url), { type: "module" });
    let live = true;
    worker.onmessage = (event: MessageEvent<CityData>) => {
      if (live) setData(event.data);
      worker.terminate();
    };
    worker.postMessage(0);
    return () => {
      live = false;
      worker.terminate();
    };
  }, []);

  const chunks = data?.chunks;
  const buildings: Building[] = data?.buildings ?? [];

  // One material per chunk, never shared. `massMaterial` carries per-object
  // uniforms - contact AO and the parapet cap read each mesh's bbox in
  // onBeforeRender - so a shared instance keeps the last draw's height and
  // paints every mass with the wrong band.
  const materials = useMemo(
    () => (chunks ?? []).map((c) => massMaterial(c.tone === "L3" ? "rust" : "violet")),
    [chunks]
  );

  const geometries = useMemo(() => {
    if (!chunks) return [];
    return chunks.map((c) => {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(c.position, 3));
      g.setAttribute("normal", new BufferAttribute(c.normal, 3));
      g.setAttribute("aCap", new BufferAttribute(c.cap, 3));
      g.computeBoundingSphere();
      return g;
    });
  }, [chunks]);

  // Forty-two chunk meshes in one commit is a long task on a throttled main
  // thread, so they arrive one at a time: a chunk that is not mounted yet is a
  // chunk that was not there a frame ago. A time-boxed loop was still putting
  // six or seven of them on the same frame, and the frame that first draws a
  // chunk pays for its vertex array and its buffers — the largest single task
  // left on the page.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!chunks) return;
    setShown(0);
    let index = 0;
    let raf = 0;
    const step = () => {
      index = Math.min(chunks.length, index + 1);
      setShown(index);
      if (index < chunks.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [chunks]);

  // The review script reads the generated city from here: a screenshot can see
  // a floating crown, this can name it.
  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as unknown as { __city: unknown }).__city = buildings;
  }, [buildings]);

  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);

  const frames = useRef(0);
  const cullVec = useMemo(() => new Vector3(), []);

  useFrame(() => {
    if (frames.current > 2) {
      world.calls = gl.info.render.calls;
      if (typeof window !== "undefined") {
        (window as unknown as { __calls: number }).__calls = gl.info.render.calls;
      }
      gl.info.reset();
    }
    if (group.current) group.current.position.y = -world.alt;
    if (emissive.current) emissive.current.position.y = -world.alt;
    // A mass at the fog's far is exactly the fog colour, surface and all; only
    // its ink outline would still read. Hiding it leaves the same fogged ground
    // behind it.
    const fog = scene.fog as { near?: number; far?: number } | null;
    const cull =
      typeof fog?.near === "number" && typeof fog?.far === "number"
        ? fog.near + 0.8 * (fog.far - fog.near)
        : Infinity;
    const host = group.current;
    if (host && chunks && Number.isFinite(cull)) {
      host.updateWorldMatrix(true, false);
      const e = host.matrixWorld.elements;
      const cam = camera.position;
      for (let i = 0; i < chunks.length; i += 1) {
        const child = host.children[i];
        if (!child) continue;
        const c = chunks[i];
        cullVec.set(e[12] + c.x - cam.x, e[13] + c.h * 0.5 - cam.y, e[14] + c.z - cam.z);
        child.visible = cullVec.length() <= cull + 400 * 0.75;
      }
    }
    frames.current += 1;
  });

  if (!data) return null;

  return (
    <>
      <group ref={group}>
        {data.chunks.slice(0, shown).map((c, i) => (
          <mesh key={i} geometry={geometries[i]} material={materials[i]} />
        ))}
      </group>
      <group ref={emissive}>
        <Instanced pieces={data.shop} color={NEON.sodium} />
        {/* Marker lights and crown strips, one call, each with its own colour:
            magenta aerials, sodium crown lines. Unfogged, because a light on a
            mast is the one thing in the frame that is still visible through the
            haze — that is what makes the heroes read from orbit. */}
        <Instanced pieces={data.lights} color={NEON.magenta} fog={false} />
        {/* Signage is fogged: a board on a wall four hundred units out sits in
            the same haze as the wall, and reads as architecture instead of as
            a coloured rectangle floating in the dark. */}
        <Instanced pieces={data.signs} color={NEON.magenta} />
      </group>
    </>
  );
}
