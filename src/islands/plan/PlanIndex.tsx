/**
 * The medallion index — five keys ringing the core, one per project.
 *
 * The plaza's medallion is not a picture of a place any more: it is the
 * station's index. Five equal arcs in the ladder's five accents, each a key that
 * kindles when its project is the one on the wall. The words are the wall's, not
 * this file's — a key here is a colour, a light level and a hit region, and a
 * click goes out as an index. No text, no texture, no light in this file.
 *
 * The band sits in the plaza gap the still leaves round its core: the web's last
 * ring is at r 36.2 and the nearest block's footprint starts at 46.9, so
 * 38.9 .. 45.3 is the one annulus on the plan that belongs to the core and
 * nothing else. At the still's pose (2.412 px per unit) that is a 15.4 px plate,
 * a 124.8 px arc per key and a 3 px cut between two of them; the bezel that ties
 * them into one medallion runs 46.0 .. 46.4.
 *
 * One mesh, one draw call. Five band quads plus a continuous bezel, drawn by one
 * fragment shader off two packed state uniforms, so kindling five keys at once
 * never costs more than the one call they were already in.
 */

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type PerspectiveCamera
} from "three";
import { NEON, RAMP } from "../world/manifest";
import { PLAN } from "./plan";

/** Five keys, five accents, in the ladder's order. */
const ACCENTS = [NEON.sodium, NEON.cyan, NEON.magenta, NEON.acid, NEON.paper] as const;

export const COUNT = ACCENTS.length;
/** One segment's share of the circle. */
export const STEP = (Math.PI * 2) / COUNT;
/** Half the cut between two keys, radians: 0.02 at r 42 is 2 px. */
export const HALF_GAP = 0.020;
/** The plate: outside the core web, inside the nearest block's footprint. */
/** The annulus sits on the plaza's own rim, so it follows `PLAN.core`: the disc
 *  measured 293 px across at the plan pose against the still's 160, and the core
 *  came down to 21 units to match that measurement. */
export const R0 = 21.5;
export const R1 = 25.1;
/** The bezel, one hairline round all five. */
const RIM0 = 46.0;
const RIM1 = 46.6;
/** Above the core's gates (0.14) and the deck's light (0.15), under any block. */
const Y = 0.17;
/** Radii the plate's geometry actually spans, so the shader's feather has room. */
const PAD = 0.5;

export const INDEX = {
  count: COUNT,
  /** The plate's inner and outer radius, site units. */
  r0: R0,
  r1: R1,
  /** The paying-in radius: where a pointer is read as a key. */
  hit: [R0 - 1.2, R1 + 1.2] as const,
  /** Half the cut between two keys, radians. */
  gap: HALF_GAP,
  /** Bearing of segment 0's leading edge: the first avenue's own bearing. */
  spin: PLAN.spin,
  /** Bearing of each key's centre, radians, 0 = the first avenue. */
  centre: ACCENTS.map((_, i) => PLAN.spin + (i + 0.5) * STEP),
  accents: ACCENTS,
  /** The plane the index lies in, site units. */
  y: Y
} as const;

/**
 * Which key a world point lands on, or null off the plate.
 *
 * This is the whole of the hit-testing, and it is the same arithmetic the
 * shader draws with: an annulus in radius and five equal sectors in bearing,
 * 0 at the first avenue, clockwise. The wall can call it with a pointer's world
 * point from anywhere in the scene.
 */
export function planIndexHit(x: number, z: number, pad = 1.2): number | null {
  const dx = x - PLAN.cx;
  const dz = z - PLAN.cz;
  const r = Math.hypot(dx, dz);
  if (r < R0 - pad || r > R1 + pad) return null;
  const turn = Math.PI * 2;
  const a = (Math.atan2(dx, -dz) - PLAN.spin + turn * 2) % turn;
  const i = Math.floor(a / STEP);
  return i >= 0 && i < COUNT ? i : null;
}

export interface PlanIndexProps {
  /** Per-key light, 0..1, in the accent order. Short or missing reads as cold. */
  lit?: readonly number[];
  /** A key was clicked by a pointer, not by an orbit drag across it. */
  onPick?: (index: number) => void;
  /** Which key the pointer is over, or null. The wall's word goes on this. */
  onHover?: (index: number | null) => void;
}

const VERT = /* glsl */ `
  attribute float aT;
  attribute float aS;
  attribute float aR;
  attribute vec3 aC;
  varying vec2 vP;
  varying float vT;
  varying float vS;
  varying float vR;
  varying vec3 vC;
  void main() {
    vP = position.xz;
    vT = aT;
    vS = aS;
    vR = aR;
    vC = aC;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * A plate, not a gradient: the face is one value, the hairlines that hold it are
 * one step brighter, the scale row is a chain of flat ticks. `lit` moves every
 * one of those up a rung together, which is what reads as a key catching — and
 * every width is `uPx` world units per pixel, so the stroke is 1.5–2 px whether
 * the lens is at the plan pose or down on a roof.
 */
const FRAG = /* glsl */ `
  uniform vec2 uBand;
  uniform vec2 uRim;
  uniform float uSpan;
  uniform float uPx;
  uniform vec4 uLitA;
  uniform float uLit5;
  uniform vec4 uHotA;
  uniform float uHot5;
  uniform vec3 uDim;
  uniform vec3 uPaper;

  varying vec2 vP;
  varying float vT;
  varying float vS;
  varying float vR;
  varying vec3 vC;

  float slot(vec4 a, float e, float s) {
    return s < 0.5 ? a.x : s < 1.5 ? a.y : s < 2.5 ? a.z : s < 3.5 ? a.w : e;
  }

  float stroke(float v, float centre, float w, float px) {
    return 1.0 - smoothstep(w * 0.5 - px * 0.5, w * 0.5 + px * 0.5, abs(v - centre));
  }

  void main() {
    float r = length(vP);
    float px = uPx;

    if (vR > 0.5) {
      float a = stroke(r, (uRim.x + uRim.y) * 0.5, uRim.y - uRim.x, px);
      gl_FragColor = vec4(uPaper * 0.16, a);
      return;
    }

    float lit = slot(uLitA, uLit5, vS);
    float hot = slot(uHotA, uHot5, vS);
    float span = uBand.y - uBand.x;
    float across = abs(vT - 0.5) * max(r * uSpan, 1.0);

    // The plate is dark on purpose. A key is drawn by its lines, the way the
    // medallion inside it is; light lifts the plate, it never floods it.
    vec3 c = vC * (0.016 + 0.300 * lit + 0.090 * hot) + uDim * 1.2;

    float rowC = uBand.x + span * 0.70;
    float inRow = stroke(r, rowC, px * 2.0, px * 0.5);
    float cell = fract(vT * 9.0);
    float dash = step(0.14, cell) * step(cell, 0.70);
    c = mix(c, mix(vC, uPaper, 0.50 * lit), inRow * dash * (0.25 + 0.60 * lit));

    c = mix(c, mix(vC, uPaper, 0.25 * hot), stroke(r, uBand.x + px * 1.7, px * 1.6, px * 0.55) * (0.42 + 0.45 * lit));
    c = mix(c, mix(vC, uPaper, 0.25 + 0.60 * lit + 0.15 * hot), stroke(r, uBand.y - px * 2.2, px * 2.6, px * 0.55) * (0.58 + 0.42 * lit));
    c = mix(c, mix(vC, uPaper, 0.20 + 0.75 * lit), stroke(across, 0.0, px * 2.0, px * 0.7) * (0.25 + 0.75 * lit));

    float a = smoothstep(uBand.x - px * 0.8, uBand.x + px * 0.8, r) * (1.0 - smoothstep(uBand.y - px * 0.8, uBand.y + px * 0.8, r));
    gl_FragColor = vec4(c, a);
  }
`;

/** The five plates and the bezel, in one geometry. */
function build(): BufferGeometry {
  const pos: number[] = [];
  const arc: number[] = [];
  const seg: number[] = [];
  const rim: number[] = [];
  const col: number[] = [];
  const ink = new Color();

  const ring = (i: number, a0: number, a1: number, r0: number, r1: number, steps: number, hex: string, bezel: number) => {
    ink.set(hex);
    const put = (a: number, r: number, t: number) => {
      pos.push(Math.sin(a) * r, 0, -Math.cos(a) * r);
      arc.push(t);
      seg.push(i);
      rim.push(bezel);
      col.push(ink.r, ink.g, ink.b);
    };
    for (let k = 0; k < steps; k += 1) {
      const t0 = k / steps;
      const t1 = (k + 1) / steps;
      const b0 = a0 + (a1 - a0) * t0;
      const b1 = a0 + (a1 - a0) * t1;
      put(b0, r0, t0);
      put(b1, r0, t1);
      put(b0, r1, t0);
      put(b0, r0, t0);
      put(b1, r1, t1);
      put(b1, r0, t1);
      put(b1, r0, t1);
      put(b0, r1, t0);
      put(b1, r1, t1);
    }
  };

  for (let i = 0; i < COUNT; i += 1) {
    const from = PLAN.spin + i * STEP;
    const to = from + STEP;
    ring(i, from + HALF_GAP, to - HALF_GAP, R0 - PAD, R1 + PAD, 40, ACCENTS[i], 0);
    // The bezel runs through the cut, so five keys close into one circle.
    ring(i, from - 0.004, to + 0.004, RIM0, RIM1, 24, RAMP.K0.light, 1);
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("aT", new BufferAttribute(new Float32Array(arc), 1));
  g.setAttribute("aS", new BufferAttribute(new Float32Array(seg), 1));
  g.setAttribute("aR", new BufferAttribute(new Float32Array(rim), 1));
  g.setAttribute("aC", new BufferAttribute(new Float32Array(col), 3));
  g.computeBoundingSphere();
  return g;
}

const fade = (dt: number, tau: number) => 1 - Math.exp(-Math.min(dt, 0.1) / tau);

export function PlanIndex({ lit, onPick, onHover }: PlanIndexProps) {
  const geometry = useMemo(build, []);

  const core = useMemo(() => new Vector3(PLAN.cx, Y, PLAN.cz), []);

  const material = useMemo(() => {
    const dim = new Color(RAMP.K0.light);
    const paper = new Color(NEON.paper);
    return new ShaderMaterial({
      uniforms: {
        uBand: { value: new Vector2(R0, R1) },
        uRim: { value: new Vector2(RIM0, RIM1) },
        uSpan: { value: STEP - HALF_GAP * 2 },
        /** World units per pixel, set from the lens every frame. */
        uPx: { value: 0.415 },
        uLitA: { value: new Vector4() },
        uLit5: { value: 0 },
        uHotA: { value: new Vector4() },
        uHot5: { value: 0 },
        uDim: { value: new Vector3(dim.r, dim.g, dim.b) },
        uPaper: { value: new Vector3(paper.r, paper.g, paper.b) }
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false
    });
  }, []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  const target = useRef<number[]>(new Array(COUNT).fill(0));
  const level = useRef<number[]>(new Array(COUNT).fill(0));
  const hot = useRef<number[]>(new Array(COUNT).fill(0));
  const over = useRef(-1);
  const clear = useRef(0);
  /** The press that opens a pick, so an orbit across the ring is not one. */
  const down = useRef<{ x: number; y: number; i: number | null } | null>(null);

  const sink = useRef({ onPick, onHover });
  sink.current = { onPick, onHover };

  useEffect(() => {
    const next = new Array(COUNT).fill(0);
    for (let i = 0; i < COUNT; i += 1) next[i] = Math.min(1, Math.max(0, lit?.[i] ?? 0));
    target.current = next;
  }, [lit]);

  const enter = (i: number | null) => {
    if (i === over.current) return;
    over.current = i === null ? -1 : i;
    sink.current.onHover?.(i);
  };

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (clear.current) {
      window.clearTimeout(clear.current);
      clear.current = 0;
    }
    enter(planIndexHit(e.point.x, e.point.z));
  };

  const onOut = () => {
    if (clear.current) return;
    clear.current = window.setTimeout(() => {
      clear.current = 0;
      enter(null);
    }, 90);
  };

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    down.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY, i: planIndexHit(e.point.x, e.point.z) };
  };

  /**
   * The press is read here and the release on the window, not on the mesh: the
   * view's own hand takes a pointer capture on the stage at `pointerdown` to
   * orbit, and a capture retargets the release to the stage, so a mesh never
   * sees the end of a press it began.
   */
  useEffect(() => {
    const up = (e: PointerEvent) => {
      const from = down.current;
      down.current = null;
      if (!from) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (dx * dx + dy * dy > 36) {
        enter(null);
        return;
      }
      if (from.i !== null) sink.current.onPick?.(from.i);
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);

  useFrame((state, dt) => {
    const k = fade(dt, 0.065);
    const kh = fade(dt, 0.045);
    const u = material.uniforms;
    const lit4 = u.uLitA.value as Vector4;
    const hot4 = u.uHotA.value as Vector4;
    for (let i = 0; i < COUNT; i += 1) {
      level.current[i] += (target.current[i] - level.current[i]) * k;
      hot.current[i] += ((over.current === i ? 1 : 0) - hot.current[i]) * kh;
    }
    const L = level.current;
    const H = hot.current;
    lit4.set(L[0], L[1], L[2], L[3]);
    u.uLit5.value = L[4];
    hot4.set(H[0], H[1], H[2], H[3]);
    u.uHot5.value = H[4];

    // A stroke that is one pixel whatever the lens is doing: the frame's own
    // vertical extent at the medallion, over the frame's height.
    const cam = state.camera as PerspectiveCamera;
    const d = cam.position.distanceTo(core);
    u.uPx.value = (2 * d * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, state.size.height);
  });

  return (
    <mesh
      geometry={geometry}
      material={material}
      position={[PLAN.cx, Y, PLAN.cz]}
      onPointerMove={onMove}
      onPointerOut={onOut}
      onPointerDown={onDown}
    />
  );
}
