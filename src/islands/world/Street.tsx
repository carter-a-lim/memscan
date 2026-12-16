import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, Object3D } from "three";
import { Batched, type Box } from "./batch";
import { BOARDS } from "./Signs";
import { PLAZA, NEON, RAMP, VALUES, mixHex } from "./manifest";

/**
 * The district's streets, in world units.
 *
 * The descent's ground track runs down an avenue from the near blocks into the
 * plaza, so this is the road under the camera rather than a road at the origin.
 * The last station stands on it, and the ground within ten metres of a lens
 * pointed down at it has to carry as much structure as the wall beside it — so
 * the floor is built the way a street is: a carriageway with a crown and two
 * falls, joints, patches and tar seams, a raised pavement behind a kerb that has
 * a face and its own stones, crossings with their bars and a hatched hold box,
 * grates, a service hatch, and the shopfronts' light lying on the wet in hard
 * bands.
 *
 * Its second job is the plan. At two kilometres a district is read as a net of
 * light between dark blocks, so the street boundaries are drawn as broken sodium
 * runs, a line per kerb, with gaps where a crossing takes them. Two batches and
 * one instanced pass; the whole street plane is four draw calls.
 */

/** The avenue's half width, its run, and the pavement behind it. */
const HALF = 7.4;
const FAR = PLAZA.z + 46;
const NEAR = 44;
const ROAD_LEN = NEAR - FAR;
const MID = (NEAR + FAR) / 2;
/** Kerb width and height, and the pavement it holds up. */
const KERB = 0.36;
const KERB_H = 0.3;
const PAVE = 3.2;
/** Where the descent's two ground stations sit, so the fine grain lands there. */
const LENS = -812;
const LOOK = -700;

/** The plan's own pitch: rows at 56, blocks 34-46 deep, so the gaps sit here. */
const ROW = 56;
const COLS = 11;
const ROWS = 30;

interface Dash {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  colour: Color;
}

/** The reflection a board throws: thin streaks down the road, thinning as they go. */
function reflect(out: Dash[], x: number, z: number, height: number, ink: string, gain = 1) {
  const tone = new Color(ink);
  const base = new Color(VALUES.K0);
  const length = Math.min(150, Math.max(16, height * 3.2));
  const n = Math.max(5, Math.round(length / 3.2));
  for (let i = 0; i < n; i += 1) {
    const t = i / n;
    // the streak breaks and drifts as the road runs out from under the sign
    const drift = Math.sin(i * 1.7 + x * 0.3) * 0.22;
    const dim = new Color().lerpColors(tone, base, 0.22 + 0.74 * t * t);
    out.push({
      x: x + drift,
      y: 0.045,
      z: z + 1.6 + t * length,
      w: (0.13 - 0.07 * t) * gain,
      d: 1.5 + 1.5 * (1 - t),
      colour: dim
    });
  }
}

function dashes(): Dash[] {
  const out: Dash[] = [];
  // One reflection per board, from the same list the signs read.
  for (const b of BOARDS) {
    if (b.x > 12 || b.z < -300) continue;
    reflect(out, b.x, b.z, b.y, b.ink, b.w / 2.4);
  }
  return out;
}

/** A plate lying on the road, one step off the surface. */
const flat = (x: number, z: number, w: number, d: number, y: number, color: string, ry = 0): Box => ({
  x,
  y,
  z,
  w,
  h: 0.03,
  d,
  ry,
  color
});

/** A solid standing on the road, given the height of its base. */
const up = (x: number, z: number, w: number, h: number, d: number, base: number, color: string): Box => ({
  x,
  y: base + h / 2,
  z,
  w,
  h,
  d,
  color
});

/** Pavement, kerb and the stones in it: the street's own edge, both sides. */
function edges(out: Box[]) {
  const bed = RAMP.K1.base;
  const face = RAMP.L4.shade;
  const stone = RAMP.L4.light;
  const stoneAlt = mixHex(RAMP.L4.light, RAMP.L4.base, 0.55);
  const wear = mixHex(NEON.sodium, RAMP.L4.light, 0.55);
  const lit = NEON.sodium;
  const litDim = mixHex(NEON.sodium, RAMP.L4.light, 0.45);
  for (const side of [-1, 1]) {
    // The pavement is one solid: its inner face is the kerb face, and it stands
    // 0.3 above the carriageway, so the kerb has a height at 2 m and a shadow
    // line along its top at 47 m.
    out.push(up(side * (HALF + KERB + PAVE / 2), MID, PAVE, KERB_H, ROAD_LEN, 0, bed));
    // The kerb face as its own value, a hair proud of the pavement's side: a
    // kerb lit on top with the same value down its face is a stripe, not a kerb.
    out.push(up(side * (HALF + 0.01), MID, 0.03, KERB_H, ROAD_LEN, 0, face));
    // The stone top: a continuous narrow band, so the kerb reads as stone.
    out.push(flat(side * (HALF + KERB / 2), MID, KERB, ROAD_LEN, KERB_H, wear));
    // Stones are only cut where a person can see the joints: the last station's
    // lens, and the stretch the 47 m station looks down.
    for (let z = LENS + 44; z > LENS - 44; z -= 1.15) {
      const alt = Math.round((LENS + 44 - z) / 1.15) % 2 === 0;
      out.push(flat(side * (HALF + KERB / 2), z, KERB - 0.02, 0.06, KERB_H + 0.004, alt ? stone : stoneAlt));
    }
    for (let z = LOOK + 40; z > FAR; z -= 1.15) {
      const alt = Math.round((LOOK + 40 - z) / 1.15) % 2 === 0;
      out.push(flat(side * (HALF + KERB / 2), z, KERB - 0.02, 0.06, KERB_H + 0.004, alt ? stone : stoneAlt));
    }
    // Paving joints across the pavement and one down its middle: slabs, not a
    // plane. Only inside the last station's band, where they are not noise.
    for (let z = LENS + 40; z > LENS - 40; z -= 2.2) {
      out.push(flat(side * (HALF + KERB + PAVE / 2), z, PAVE - 0.04, 0.055, KERB_H + 0.006, RAMP.K0.shade));
      out.push(flat(side * (HALF + KERB + PAVE - 1.2), z + 1.1, 0.05, 2.2, KERB_H + 0.006, RAMP.K0.shade));
    }
    // The kerb is lit in runs, not as one stripe: a lamp standard every eleven
    // metres throws a pool, and between pools the stone is bare.
    let z = NEAR - 4;
    let i = 0;
    while (z > FAR + 3) {
      const len = 5 + (i % 3) * 1.6;
      const ink = i % 4 === 3 ? litDim : i % 3 === 0 ? lit : mixHex(lit, RAMP.L4.light, 0.3);
      out.push(flat(side * (HALF + KERB / 2), z - len / 2, KERB - 0.06, len, KERB_H + 0.02, ink));
      z -= len + 4.6;
      i += 1;
    }
  }
}

/** The carriageway: a crown, two falls, joints, patches and tar seams. */
function asphalt(out: Box[], rnd: () => number) {
  const top = RAMP.K0.light;
  const road = RAMP.K0.base;
  const gutter = RAMP.K0.shade;
  // Camber, as three hard bands: the road holds a crown, falls to each gutter,
  // and no band is a gradient.
  out.push(flat(0, MID, 4.6, ROAD_LEN, 0.016, top));
  out.push(flat(-3.9, MID, 2.8, ROAD_LEN, 0.014, road));
  out.push(flat(3.9, MID, 2.8, ROAD_LEN, 0.014, road));
  for (const side of [-1, 1]) out.push(flat(side * 6.1, MID, 2.6, ROAD_LEN, 0.012, gutter));
  // Transverse joints: the surface is laid in panels and the seams run across.
  for (let z = NEAR - 1.3, i = 0; z > FAR; z -= 4.4, i += 1) {
    out.push(flat(0, z, HALF * 2 - 0.3, 0.1, 0.03, i % 3 === 0 ? RAMP.K0.light : gutter));
  }
  // Within a person's own reach the surface is cut finer: a joint every slab,
  // and the slab edges catch the city's light on one side and not the other.
  // A joint is a filled seam: one rung up from the asphalt with a shadow line
  // along its edge, which is how it reads at two metres on a dark surface.
  for (let z = LENS + 6; z > LENS - 46; z -= 2.2) {
    out.push(flat(0, z, HALF * 2 - 0.3, 0.09, 0.033, mixHex(RAMP.K0.light, RAMP.K1.light, 0.55)));
    out.push(flat(0, z - 0.1, HALF * 2 - 0.5, 0.03, 0.034, RAMP.K0.shade));
  }
  // A cut and a backfill right under the lens, where a frame has the most to
  // look at: two rectangles of new asphalt on different pours.
  out.push(flat(-1.9, LENS - 6.5, 3.4, 2.6, 0.035, mixHex(RAMP.K0.light, RAMP.K1.light, 0.45)));
  out.push(flat(-1.9, LENS - 6.5, 0.09, 2.62, 0.036, gutter));
  out.push(flat(2.6, LENS - 12, 2.2, 4.4, 0.034, gutter));
  out.push(flat(2.6, LENS - 9.9, 2.24, 0.09, 0.036, top));
  // Patches: a repair meets sound asphalt on a straight line, one rung off it.
  for (let k = 0; k < 16; k += 1) {
    const w = 1.4 + rnd() * 3;
    const d = 2 + rnd() * 5;
    out.push(flat((rnd() - 0.5) * (HALF * 2 - w - 0.6), FAR + 12 + rnd() * (ROAD_LEN - 24), w, d, 0.032, rnd() < 0.5 ? gutter : top));
  }
  // Tar seams: where two pours met, and one long line with the road, which is
  // what the eye measures its length by.
  for (let k = 0; k < 5; k += 1) {
    const z = FAR + 20 + k * (ROAD_LEN - 60) * 0.22;
    out.push(flat((rnd() - 0.5) * 8, z, 0.1, 6 + rnd() * 10, 0.033, gutter));
  }
  out.push(flat(-5.1, MID, 0.09, ROAD_LEN * 0.92, 0.031, gutter));
  out.push(flat(5.1, MID, 0.09, ROAD_LEN * 0.92, 0.031, gutter));
}

/** A crossing: bars across the road, two edge lines, and a hatched hold box. */
function crossing(out: Box[], z: number, bars: number, hatched: boolean) {
  const bar = mixHex(NEON.paper, RAMP.K0.base, 0.4);
  const half = HALF - 0.5;
  for (let i = 0; i < bars; i += 1) out.push(flat(0, z - i * 2.1, half * 2, 0.8, 0.036, bar));
  const far = z - (bars - 1) * 2.1;
  out.push(flat(0, z + 1.35, half * 2, 0.34, 0.037, bar));
  out.push(flat(0, far - 1.35, half * 2, 0.34, 0.037, bar));
  if (!hatched) return;
  // The junction's hold box: diagonal hatching between two edge lines, which is
  // what a road does where a mouth opens off it.
  const z0 = far - 1.6;
  const z1 = z0 - 9;
  for (const side of [-1, 1]) out.push(flat(side * (half - 0.25), (z0 + z1) / 2, 0.28, z0 - z1, 0.036, bar));
  for (let i = 0; i < 7; i += 1) {
    out.push(flat(0, z0 - 1.4 - i * 1.15, half * 2 - 0.9, 0.3, 0.035, mixHex(NEON.paper, RAMP.K0.base, 0.62), 0.72));
  }
}

/** Manhole covers: two round-ish plates in the crown, each with its ring. */
function covers(out: Box[]) {
  for (const [x, z, r] of [
    [1.1, -830, 0.44],
    [-3.2, -742, 0.38],
    [0.4, -676, 0.4]
  ]) {
    out.push(flat(x, z, r * 2.1, r * 2.1, 0.033, RAMP.K0.shade));
    out.push(flat(x, z, r * 1.7, r * 1.7, 0.038, mixHex(RAMP.K1.light, RAMP.L4.base, 0.35)));
    out.push(flat(x, z + r * 0.34, 0.1, r * 0.9, 0.042, RAMP.K0.shade));
  }
}

/** Drains at the gutter, and a service hatch in the carriageway. */
function grates(out: Box[]) {
  const iron = RAMP.K1.light;
  const slot = RAMP.K0.shade;
  for (const [x, z] of [
    [-6.7, -822],
    [6.7, -818],
    [-6.7, -786],
    [6.7, -742],
    [-6.7, -708],
    [6.7, -664],
    [-6.7, -620]
  ]) {
    out.push(flat(x, z, 0.62, 1.3, 0.034, iron));
    for (let k = 0; k < 4; k += 1) out.push(flat(x, z + 0.42 - k * 0.28, 0.46, 0.1, 0.045, slot));
  }
  for (const [x, z, ry] of [
    [-2.4, -817, 0],
    [3.1, -748, 0.04]
  ]) {
    out.push(flat(x, z, 1.7, 2.3, 0.034, mixHex(RAMP.K1.light, RAMP.L4.base, 0.4), ry));
    for (const s2 of [-1, 1]) {
      out.push(flat(x, z + s2 * 1.12, 1.66, 0.07, 0.044, slot, ry));
      out.push(flat(x + s2 * 0.82, z, 0.07, 2.24, 0.044, slot, ry));
    }
    out.push(flat(x + 0.5, z + 0.5, 0.34, 0.34, 0.046, slot, ry));
  }
}

/**
 * The shopfronts' light on the wet: hard bands, not a gradient.
 *
 * A reflection on a wet road is the light broken into lengths. Each band here is
 * one flat value and they abut, so a run of three is three steps down from the
 * ink and nothing in between.
 */
function sheen(out: Box[], rnd: () => number) {
  const band = (x: number, z: number, w: number, d: number, ink: string, steps: number) => {
    for (let i = 0; i < steps; i += 1) {
      const t = i / steps;
      out.push(flat(x, z - t * d, w * (1 - t * 0.35), (d / steps) * 0.94, 0.04, mixHex(ink, RAMP.K0.base, 0.3 + 0.55 * t)));
    }
  };
  band(5.4, LENS - 1, 1.5, 24, NEON.sodium, 5);
  band(-5.6, LENS - 3, 1.1, 20, NEON.cyan, 4);
  band(0.6, LENS - 2, 2.4, 34, NEON.paper, 6);
  band(4.2, LOOK - 4, 1.2, 26, NEON.sodium, 4);
  band(-4.4, LOOK - 12, 1.0, 24, NEON.magenta, 5);
  band(2.2, LOOK - 34, 1.4, 20, NEON.cyan, 4);
  for (let k = 0; k < 9; k += 1) {
    const ink = k % 3 === 0 ? NEON.paper : k % 3 === 1 ? NEON.sodium : NEON.cyan;
    band((rnd() - 0.5) * 10, LENS - 4 - rnd() * 90, 0.5 + rnd() * 0.7, 8 + rnd() * 14, ink, 3);
  }
}

/** The road itself, in one batch: everything a street has a floor of. */
function paving(): Box[] {
  const out: Box[] = [];
  let state = 5309;
  const rnd = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
  // The cross streets: one bed per row gap, out to the district's own width.
  for (let cz = 0; cz < ROWS; cz += 1) {
    const z = 58 - cz * ROW;
    if (z > NEAR + 20 || z < FAR - 200) continue;
    out.push(flat(0, z, 660, 11, 0.011, RAMP.K0.base));
  }
  asphalt(out, rnd);
  edges(out);
  for (const side of [-1, 1]) {
    out.push(flat(side * (HALF + KERB + 0.5), LENS - 13.4, 1.4, 3.4, 0.02, RAMP.L4.shade));
    out.push(flat(side * (HALF + KERB + 0.5), LENS - 13.4, 1.4, 0.16, KERB_H + 0.01, mixHex(NEON.paper, RAMP.K0.base, 0.34)));
  }
  // A crossing eight units ahead of the last station's lens, and the junction at
  // the plaza's mouth, which is where the road stops being a wedge of dark.
  crossing(out, LENS - 13, 6, false);
  crossing(out, LOOK - 26, 6, false);
  crossing(out, FAR + 12, 5, true);
  grates(out);
  covers(out);
  sheen(out, rnd);
  // Cables across the canyon, high enough to hang against the sky at 2 m and
  // thin enough that they are a line at 405 m.
  for (const [y, z, t] of [
    [4.2, -18, 0.11],
    [6.4, -56, 0.1],
    [3.1, -92, 0.1],
    [7.6, -132, 0.11],
    [5.2, -176, 0.1],
    [9.0, -228, 0.1]
  ]) {
    for (let i = 0; i < 3; i += 1) {
      out.push({
        x: (i - 1) * 0.9,
        y: y - i * 0.35 - 0.4,
        z: z + i * 0.5,
        w: HALF * 2.1,
        h: t,
        d: t,
        ry: (i - 1) * 0.02,
        color: VALUES.K0
      });
    }
  }
  // Lane dashes: sparse, one in nine, so the road is marked and not striped.
  for (let i = 0, z = NEAR; z > FAR; z -= 4.4, i += 1) {
    if (i % 9 !== 4) continue;
    out.push(flat(0, z, 0.22, 1.4, 0.038, mixHex(NEON.paper, RAMP.K0.base, 0.25)));
  }
  return out;
}

/**
 * The plan's street grid: a kerb line along every gap between blocks.
 *
 * A district read from orbit is a net of sodium with dark blocks in it. Each run
 * is broken into segments with real gaps at the crossings, and a fifth of them
 * are left out, so the net reads as streets that were built and not as a lattice
 * drawn over the city.
 */
function grid(): Box[] {
  const out: Box[] = [];
  const ink = NEON.sodium;
  const dim = new Color(ink).lerp(new Color(RAMP.L3.base), 0.45).getStyle();
  const run = (alongX: boolean, at: number, from: number, to: number, span: number, salt: number) => {
    let i = 0;
    for (let t = from; t < to; t += span + 5, i += 1) {
      const hash = Math.abs(Math.sin((at + i * 7.3 + salt) * 12.9898)) % 1;
      if (hash < 0.18) continue;
      const len = Math.min(span, to - t);
      if (len < 4) break;
      const c = hash > 0.62 ? ink : dim;
      if (alongX) out.push(flat(at, t + len / 2, 0.55, len, 0.052, c));
      else out.push(flat(t + len / 2, at, len, 0.55, 0.052, c));
    }
  };
  const kerb = new Color(ink).lerp(new Color(RAMP.K0.base), 0.5).getStyle();
  for (let cz = 0; cz < ROWS; cz += 1) {
    const z = 58 - cz * ROW;
    if (z > NEAR + 10) continue;
    // The gutter runs the whole gap: it is the street's own edge, so it does
    // not break. The bright runs sit on it, one per kerb, with gaps at the
    // crossings.
    out.push(flat(0, z, 680, 1.0, 0.046, kerb));
    run(false, z + 1.3, -340, 340, 26, cz * 3.1);
    run(false, z - 1.3, -340, 340, 26, cz * 5.7 + 2);
  }
  for (let cx = 0; cx < COLS; cx += 1) {
    const x = (cx - 4) * ROW;
    if (Math.abs(x) < HALF + 2) continue;
    const z0 = 58 - (ROWS - 1) * ROW;
    out.push(flat(x, (NEAR + z0) / 2, 1.0, NEAR - z0, 0.046, kerb));
    run(true, x - 1.3, z0, NEAR, 26, cx * 4.3);
    run(true, x + 1.3, z0, NEAR, 26, cx * 6.9 + 5);
  }
  return out;
}

/** Traffic on the street itself: sodium one way, hot red the other. */
function StreetTraffic() {
  const mesh = useRef<InstancedMesh | null>(null);
  const built = useMemo(() => {
    const material = new MeshBasicMaterial({ toneMapped: false, fog: true });
    const m = new InstancedMesh(new BoxGeometry(1, 1, 1), material, 12);
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(35048);
    return m;
  }, []);
  const lanes = useMemo(
    () => [
      { x: 2.4, dir: -1, speed: 9, len: 1.6, ink: NEON.sodium },
      { x: 3.3, dir: -1, speed: 12, len: 2.2, ink: NEON.magenta },
      { x: -2.6, dir: 1, speed: 10, len: 1.8, ink: NEON.magenta },
      { x: -3.6, dir: 1, speed: 8, len: 1.4, ink: NEON.sodium }
    ],
    []
  );
  const dummy = useMemo(() => new Object3D(), []);
  const colour = useMemo(() => new Color(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    let n = 0;
    for (const lane of lanes) {
      for (let k = 0; k < 3; k += 1) {
        // The run is the avenue's, so a car is never seen to appear out of the
        // road's end inside the frame.
        const run = ROAD_LEN * 0.62;
        const phase = ((k / 3) * run + t * lane.speed * lane.dir) % run;
        const along = (phase < 0 ? phase + run : phase) + NEAR - run;
        dummy.position.set(lane.x, 0.06, along);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.34, 0.02, lane.len);
        dummy.updateMatrix();
        built.setMatrixAt(n, dummy.matrix);
        built.setColorAt(n, colour.set(lane.ink));
        n += 1;
      }
    }
    built.instanceMatrix.needsUpdate = true;
    if (built.instanceColor) built.instanceColor.needsUpdate = true;
  });

  return <primitive ref={mesh} object={built} />;
}

export function Street() {
  const list = useMemo(dashes, []);
  const road = useMemo(paving, []);
  const net = useMemo(grid, []);
  const mesh = useRef<InstancedMesh | null>(null);
  const geometry = useMemo(() => new BoxGeometry(1, 1, 1), []);

  const place = (node: InstancedMesh | null) => {
    mesh.current = node;
    if (!node) return;
    const dummy = new Object3D();
    list.forEach((d, i) => {
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(d.w, 0.02, d.d);
      dummy.updateMatrix();
      node.setMatrixAt(i, dummy.matrix);
      node.setColorAt(i, d.colour);
    });
    node.instanceMatrix.needsUpdate = true;
    if (node.instanceColor) node.instanceColor.needsUpdate = true;
  };

  return (
    <group>
      {false && <Batched items={road} />}
      <Batched items={net} fog={false} />
      <instancedMesh
        ref={place}
        args={[geometry, new MeshBasicMaterial({ toneMapped: false }), Math.max(1, list.length)]}
        frustumCulled={false}
      />
      <StreetTraffic />
    </group>
  );
}
