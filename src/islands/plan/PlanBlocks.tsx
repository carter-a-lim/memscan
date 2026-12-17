/**
 * The blocks: one building at a time, out of the plan's wedges.
 *
 * Three files make a building here. `plan.ts` decides where it stands and how
 * tall the district wants it; `plan-shapes.ts` gives it a plan of its own - six to
 * ten sides, chamfers, an L or a T or an ellipse - and extrudes it with the
 * `aCap` attribute the mass material draws its lit parapet line from;
 * `plan-forms.ts` stacks its prisms (podium, shaft, crown) and names its crown.
 * This file is only the assembly: for every block, every prism, one merged
 * geometry per ladder family.
 *
 * Nothing is instanced. The reference's diversity is most of why it reads as a
 * city rather than a blockout, so a block is not a box scaled three ways: it is a
 * polygon, it has a profile, and the two of them are seeded from its own index, so
 * a rebuild reproduces the skyline exactly.
 */

import { useMemo } from "react";
import { BufferAttribute, BufferGeometry } from "three";
import { massMaterial, type TriBand } from "../world/toon";
import { NEON, RAMP, mixHex } from "../world/manifest";
import { EDGE_PASS } from "./edges";
import { blocks, type Block } from "./plan";
import { form } from "./plan-forms";
import { extrude, footprint } from "./plan-shapes";
import { heightOf, planOf, tower as tracedTower } from "./towers";

interface Buffers {
  position: number[];
  normal: number[];
  cap: number[];
}

function push(dst: Buffers, src: { position: Float32Array; normal: Float32Array; cap: Float32Array }): void {
  for (let i = 0; i < src.position.length; i += 1) dst.position.push(src.position[i]);
  for (let i = 0; i < src.normal.length; i += 1) dst.normal.push(src.normal[i]);
  for (let i = 0; i < src.cap.length; i += 1) dst.cap.push(src.cap[i]);
}

function bake(list: Array<{ block: Block; index: number }>): BufferGeometry {
  const buf: Buffers = { position: [], normal: [], cap: [] };
  for (const { block, index } of list) {
    // The corporate set is built from its trace (`towers.ts`): each rung of the
    // stack has its own traced outline, so a podium flares wider than its shaft
    // and no shape here was chosen by a hash. Everything else keeps the
    // generator, whose job is the district.
    const traced = block.tower ? tracedTower(block.tower) : null;
    if (traced) {
      for (const level of traced.stack) {
        const { y0, h } = heightOf(traced, level);
        const pts = planOf(traced, level);
        push(buf, extrude({ pts, sides: pts.length, area: 1, family: "chamfer" }, y0, h, block.x, block.z, block.ry, block.ring));
      }
      continue;
    }
    const foot = footprint(index, block);
    const built = form(index, block);
    for (const prism of built.prisms) {
      // The footprint is the building's plan; each prism is that plan cut back to
      // its own plate, which is what a setback is.
      const sx = prism.w / block.w;
      const sz = prism.d / block.d;
      const plate = {
        pts: foot.pts.map(([x, z]) => [x * sx, z * sz] as [number, number]),
        sides: foot.sides,
        area: foot.area * sx * sz,
        family: foot.family
      };
      push(buf, extrude(plate, prism.y0, prism.h, prism.x, prism.z, block.ry, block.ring));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(buf.position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(buf.normal), 3));
  g.setAttribute("aCap", new BufferAttribute(new Float32Array(buf.cap), 3));
  g.computeBoundingSphere();
  return g;
}

export function PlanBlocks() {
  const all = useMemo(() => blocks().map((block, index) => ({ block, index })), []);
  const corporate = useMemo(() => all.filter((b) => b.block.tower), [all]);
  const district = useMemo(() => all.filter((b) => !b.block.tower), [all]);
  const plum = useMemo(() => bake(district.filter((b) => b.block.tone === "L3")), [district]);
  const indigo = useMemo(() => bake(district.filter((b) => b.block.tone === "L4")), [district]);
  const traced = useMemo(() => bake(corporate), [corporate]);
  // The masses sit in the dark band. Seen from 400 units up, most of the frame is
  // roof: the still's roofs are 0-10/255 with a lit cell here and there, and our
  // ladder family (L3/L4 light step #2A1E3B) put them at 15-28. The halftone's
  // tone knobs (`toneBase`, `toneShadow`) do not reach this route - they only
  // size the Ben-Day dot, and the screen is off here - so the ramp itself is the
  // lever: each family keeps its hue but is walked down the ladder toward K1,
  // which is where a night roof lives. The light step stays above the faces so a
  // flank still turns, and the windows carry the light.
  const plumSteps: TriBand = [
    mixHex(RAMP.K1.shade, RAMP.L3.shade, 0.2),
    mixHex(RAMP.K1.base, RAMP.L3.base, 0.2),
    mixHex(RAMP.K1.light, RAMP.L3.light, 0.2)
  ];
  const indigoSteps: TriBand = [
    mixHex(RAMP.K1.shade, RAMP.L4.shade, 0.2),
    mixHex(RAMP.K1.base, RAMP.L4.base, 0.2),
    mixHex(RAMP.K1.light, RAMP.L4.light, 0.2)
  ];
  // No lit roof line and no rim on this route: the district's shape is carried by
  // its lit faces meeting a black void, the way the still's is.
  const plumMat = useMemo(() => massMaterial(plumSteps, { aoPx: 4, screen: false, edge: EDGE_PASS }), []);
  const indigoMat = useMemo(() => massMaterial(indigoSteps, { aoPx: 4, screen: false, edge: EDGE_PASS }), []);
  // The corporate set carries a rim: in the still these are the darkest masses in
  // the frame and they are held out of the district by an edge of light, which is
  // the register's own rule for a silhouette at night. Their body is the darkest
  // rung of the ladder too, so the six towers and the megabuilding read as one
  // family standing in a district that is lighter than they are.
  const corporateMat = useMemo(
    () =>
      massMaterial(
        [
          mixHex(RAMP.K1.shade, RAMP.K0.shade, 0.5),
          mixHex(RAMP.K1.base, RAMP.K0.base, 0.4),
          mixHex(RAMP.K1.light, RAMP.K1.base, 0.2)
        ],
        { aoPx: 4, screen: false, edge: EDGE_PASS }
      ),
    []
  );

  return (
    <>
      <mesh geometry={plum} material={plumMat} frustumCulled={false} />
      <mesh geometry={indigo} material={indigoMat} frustumCulled={false} />
      <mesh geometry={traced} material={corporateMat} frustumCulled={false} />
    </>
  );
}
