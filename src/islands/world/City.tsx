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
import { mergePieces, type Building, type Piece } from "./massing";
import { massMaterial } from "./toon";
import { NEON } from "./manifest";
import { world } from "./state";

/**
 * The city, rendered from the building grammar.
 *
 * Blocks are batched into square chunks of the plan â€" four blocks on a side â€"
 * and each chunk is one merged geometry per mass family. A chunk is the unit of
 * culling: the fog hides whole chunks, the way it would hide the buildings in
 * them, and the draw call stays one for four by four blocks instead of one per
 * block. That is what keeps 321 buildings inside the budget; per-building
 * meshes cost 227 calls at 47 m alone.
 *
 * The two emissive passes â€" shopfront bands and crown marker lights â€" are
 * instanced, so the whole street's light is one call each.
 *
 * This sits beside `Blocks.tsx`, which is the earlier single-prism city and is
 * left intact: the swap is a mount in `Stage`, so it reverts by file.
 */

// The chunk is the draw call. 224 units put 53 chunks over the plan — three
// columns by eight rows, split by tone, plus the five hero sites — and two of
// those are drawn per frame because the ink pass renders the masses again into
// its own target. 400 units halves that: 30 chunks, 60 calls for the whole city,
// which is what the gate can pay for.
const CELL = 400;

const emitGeometry = (pieces: Piece[]) => {
  const { position, normal, cap } = mergePieces(pieces);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(position, 3));
  g.setAttribute("normal", new BufferAttribute(normal, 3));
  g.setAttribute("aCap", new BufferAttribute(cap, 3));
  g.computeBoundingSphere();
  return g;
};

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
  const material = useMemo(
    () => new MeshBasicMaterial({ color: new Color(color), toneMapped: false, fog }),
    [color, fog]
  );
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
  return <instancedMesh ref={place} args={[geometry, material, Math.max(1, pieces.length)]} frustumCulled={false} />;
}

interface Chunk {
  x: number;
  z: number;
  h: number;
  tone: "L3" | "L4";
  pieces: Piece[];
  buildings: number;
  hero: boolean;
}

export function City({ buildings }: { buildings: Building[] }) {
  const group = useRef<Group | null>(null);
  const emissive = useRef<Group | null>(null);

  const chunks = useMemo(() => {
    const cells = new Map<string, Building[]>();
    for (const b of buildings) {
      // A hero is its own chunk: its material opts out of the procedural
      // lattice, because the landmark models carry windows at their own scale.
      const key = b.tier === "hero" ? `hero:${b.x}:${b.z}` : `${Math.round(b.x / CELL)}:${Math.round(b.z / CELL)}`;
      const list = cells.get(key) ?? [];
      list.push(b);
      cells.set(key, list);
    }
    const out: Chunk[] = [];
    for (const list of cells.values()) {
      for (const tone of ["L3", "L4"] as const) {
        const mine = list.filter((b) => b.tone === tone);
        if (!mine.length) continue;
        const pieces = mine.flatMap((b) => b.pieces);
        out.push({
          x: mine.reduce((s, b) => s + b.x, 0) / mine.length,
          z: mine.reduce((s, b) => s + b.z, 0) / mine.length,
          h: Math.max(...mine.map((b) => b.h)),
          tone,
          pieces,
          buildings: mine.length,
          hero: mine.every((b) => b.tier === "hero")
        });
      }
    }
    return out;
  }, [buildings]);

  // One material per chunk, never shared. `massMaterial` carries per-object
  // uniforms - contact AO and the parapet cap read each mesh's bbox in
  // onBeforeRender - so a shared instance keeps the last draw's height and
  // paints every mass with the wrong band. Two shared instances across 321
  // buildings is what put a pale, windowless cap on every roof.
  // Every chunk gets its own material, hero or not. The hero *placeholders* are
  // plain procedural volumes, so they take the lattice like any other mass:
  // without it they were flat unarticulated slabs at 380 m — the two pale slabs
  // in the right foreground. The landmark models bring their own windows and
  // mount with `facade: false` (see HeroModels), which is why that stays a
  // decision inside their file and not one made here.
  const materials = useMemo(
    () => chunks.map((c) => massMaterial(c.tone === "L3" ? "rust" : "violet")),
    [chunks]
  );
  const shop = useMemo(() => buildings.flatMap((b) => b.shop), [buildings]);
  const lights = useMemo(() => buildings.flatMap((b) => b.lights), [buildings]);
  const signs = useMemo(() => buildings.flatMap((b) => b.signs ?? []), [buildings]);

  // Merging five thousand boxes is main-thread work, and doing all of it in one
  // synchronous pass put a 450 ms task in the middle of the page's first paint —
  // which the frame pays for as LCP. So the chunks are baked a few at a time,
  // inside a frame budget, and they appear as they finish. Nothing on screen
  // changes: a chunk that is not baked yet is a chunk that was not there.
  const [built, setBuilt] = useState(0);
  const geometries = useMemo<(BufferGeometry | null)[]>(() => chunks.map(() => null), [chunks]);
  useEffect(() => {
    let frame = 0;
    let index = 0;
    const step = () => {
      const started = performance.now();
      while (index < chunks.length && performance.now() - started < 5) {
        geometries[index] = emitGeometry(chunks[index].pieces);
        index += 1;
      }
      setBuilt(index);
      if (index < chunks.length) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [chunks, geometries]);

  // The review script reads the generated city from here: a screenshot can see
  // a floating crown, this can name it.
  useEffect(() => {
    (window as unknown as { __city: unknown }).__city = buildings;
  }, [buildings]);

  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const reported = useRef(false);
  const cullVec = useMemo(() => new Vector3(), []);

  useFrame(() => {
    if (frames.current > 2) {
      (window as unknown as { __calls: number }).__calls = gl.info.render.calls;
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
    if (host && Number.isFinite(cull)) {
      host.updateWorldMatrix(true, false);
      const e = host.matrixWorld.elements;
      const cam = camera.position;
      for (let i = 0; i < chunks.length; i += 1) {
        const child = host.children[i];
        if (!child) continue;
        const c = chunks[i];
        cullVec.set(e[12] + c.x - cam.x, e[13] + c.h * 0.5 - cam.y, e[14] + c.z - cam.z);
        child.visible = cullVec.length() <= cull + CELL * 0.75;
      }
    }
    frames.current += 1;
    if (frames.current < 30 || !group.current) return;
    if (reported.current && frames.current % 300 !== 0) return;
    reported.current = true;
    const g = group.current;
    g.updateWorldMatrix(true, false);
    const camPos = camera.getWorldPosition(new Vector3());
    const fwd = camera.getWorldDirection(new Vector3());
    let inFrame = 0;
    let visible = 0;
    const tiers: Record<string, number> = {};
    for (const b of buildings) {
      tiers[b.tier] = (tiers[b.tier] ?? 0) + 1;
      const p = new Vector3(b.x, b.h * 0.5, b.z);
      g.localToWorld(p);
      if (p.clone().sub(camPos).dot(fwd) > 0) {
        const clip = p.project(camera);
        if (clip.z > -1 && clip.z < 1 && Math.abs(clip.x) <= 1 && Math.abs(clip.y) <= 1) inFrame += 1;
      }
    }
    for (const child of g.children) if (child.visible) visible += 1;
    console.warn(
      `[city] alt=${world.alt?.toFixed?.(1)} vols=${buildings.length} chunks=${chunks.length} ` +
        `chunksVisible=${visible} inFrame=${inFrame} tiers=${JSON.stringify(tiers)}`
    );
  });

  return (
    <>
      <group ref={group}>
        {chunks.map((c, i) =>
          i < built ? <mesh key={i} geometry={geometries[i] ?? undefined} material={materials[i]} /> : null
        )}
      </group>
      <group ref={emissive}>
        <Instanced pieces={shop} color={NEON.sodium} />
        {/* Marker lights and crown strips, one call, each with its own colour:
            magenta aerials, sodium crown lines. Unfogged, because a light on a
            mast is the one thing in the frame that is still visible through
            the haze — that is what makes the heroes read from orbit. */}
        <Instanced pieces={lights} color={NEON.magenta} fog={false} />
        {/* Signage is fogged: a board on a wall four hundred units out sits in
            the same haze as the wall, and reads as architecture instead of as
            a coloured rectangle floating in the dark. */}
        <Instanced pieces={signs} color={NEON.magenta} />
      </group>
    </>
  );
}
