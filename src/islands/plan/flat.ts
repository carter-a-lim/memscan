/**
 * The plan pose painted on a 2D canvas, for machines with no usable GPU.
 *
 * The plan camera is near-orthographic (tilt 46 off vertical, roll 0), so a
 * painter's-order projection onto a flat canvas is the same picture without a
 * rasteriser: each box contributes its top face and the sides facing the lens,
 * sorted back-to-front and filled by height. Streets go down first, so the stage
 * is never empty while the boxes are sorted.
 *
 * A radius around the park is the performance control, not a feature: everything
 * outside it is never projected or drawn, and the page prints the surviving count.
 * There is no ink or halftone pass here, so `?ink=0` is inert on this path.
 */
import doc from "./parcels.json";

type Row = [string, number, Array<[number, number]>];

const POS = [163.3, 882.2, -1.2];
const AIM = [0, 0, -900];
const FOV = (50 * Math.PI) / 180;
const PARK = [0, -900];
const M_PER_UNIT = 1.18;

const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: number[]) => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

const FWD = norm(sub(AIM, POS));
const RIGHT = norm(cross(FWD, [0, 1, 0]));
const UP = cross(RIGHT, FWD);
const LIGHT = norm([-0.45, 0.78, 0.44]);

export interface FlatStats {
  radiusM: number;
  boxes: number;
  faces: number;
  first: number;
  done: number;
  w: number;
  h: number;
  dpr: number;
}

const ROADS = (doc as unknown as { roads?: Array<{ pts: Array<[number, number]> }> }).roads ?? [];
const ALL = (doc as unknown as { parcels: Row[] }).parcels;

const centreOf = (row: Row) => {
  const p = row[2];
  let x = 0;
  let z = 0;
  for (const q of p) {
    x += q[0];
    z += q[1];
  }
  return [x / p.length, z / p.length] as [number, number];
};

const within = (row: Row, radiusM: number) => {
  const [x, z] = centreOf(row);
  return Math.hypot(x - PARK[0], z - PARK[1]) * M_PER_UNIT <= radiusM;
};

const tone = (height: number, shade: number) => {
  const t = Math.min(1, Math.max(0, height / 170) ** 1.4);
  const lo = [26, 31, 60];
  const hi = [122, 92, 208];
  const lit = [255, 194, 74];
  let c = lo.map((v, i) => v + (hi[i] - v) * t);
  if (t > 0.6) c = c.map((v, i) => v + (lit[i] - v) * ((t - 0.6) / 0.4));
  const k = 0.42 + 0.58 * shade;
  return `rgb(${Math.min(255, Math.round(c[0] * k))},${Math.min(255, Math.round(c[1] * k))},${Math.min(255, Math.round(c[2] * k))})`;
};

export interface FlatHandle {
  setRadius: (m: number) => void;
  stop: () => void;
}

/** Paints the plan pose into `canvas`, filtered to `radiusM` of the park. */
export function mountFlat(
  canvas: HTMLCanvasElement,
  opts: { radiusM?: number; onDone?: (s: FlatStats) => void } = {}
): FlatHandle {
  const ctx = canvas.getContext("2d", { alpha: false });
  const state = { w: 0, h: 0, dpr: 1, tx: 1, ty: 1 };
  const faces: Array<{ d: number; pts: Array<[number, number]>; shade: number; h: number }> = [];
  let radiusM = opts.radiusM ?? 400;
  let rows: Row[] = [];
  let stopped = false;
  const started = performance.now();
  let first = 0;

  const measure = () => {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === state.w && h === state.h && dpr === state.dpr) return false;
    state.w = w;
    state.h = h;
    state.dpr = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    state.tx = Math.tan(FOV / 2) * (w / h);
    state.ty = Math.tan(FOV / 2);
    return true;
  };

  const project = (p: number[]): [number, number, number] | null => {
    const v = sub(p, POS);
    const z = dot(v, FWD);
    if (z <= 1) return null;
    const x = dot(v, RIGHT) / z;
    const y = dot(v, UP) / z;
    return [((x / state.tx) * 0.5 + 0.5) * canvas.width, (0.5 - (y / state.ty) * 0.5) * canvas.height, z];
  };

  const paintGround = () => {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#05060F";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const far = project([0, -2600, 2600]);
    if (far) {
      ctx.fillStyle = "#0A0C1A";
      ctx.fillRect(0, far[1], canvas.width, canvas.height - far[1]);
    }
    const width = Math.max(1, canvas.height / 900);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const r = radiusM / M_PER_UNIT;
    for (const way of ROADS) {
      const pts = way.pts
        .filter(([x, z]) => Math.hypot(x - PARK[0], z - PARK[1]) <= r * 1.05)
        .map(([x, z]) => project([x, 0, z]))
        .filter(Boolean) as Array<[number, number, number]>;
      if (pts.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.strokeStyle = "rgba(232,146,162,0.35)";
      ctx.lineWidth = width * 2.6;
      ctx.stroke();
      ctx.strokeStyle = "rgba(247,250,191,0.5)";
      ctx.lineWidth = width * 1.2;
      ctx.stroke();
    }
  };

  const build = () => {
    faces.length = 0;
    rows = ALL.filter((row) => within(row, radiusM));
    for (const row of rows) {
      const h = row[1];
      const poly = row[2];
      const n = poly.length;
      for (let i = 0; i < n; i += 1) {
        const j = (i + 1) % n;
        const a = [poly[i][0], 0, poly[i][1]];
        const b = [poly[j][0], 0, poly[j][1]];
        const c = [poly[j][0], h, poly[j][1]];
        const nrm = norm(cross(sub(b, a), sub(c, a)));
        const ctr = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
        if (dot(nrm, sub(POS, ctr)) <= 0) continue;
        const pts = [a, b, c, [poly[i][0], h, poly[i][1]]].map(project);
        if (pts.some((q) => q === null)) continue;
        const proj = pts as Array<[number, number, number]>;
        faces.push({
          d: proj.reduce((s, q) => s + q[2], 0) / 4,
          pts: proj.map((q) => [q[0], q[1]] as [number, number]),
          shade: 0.35 + 0.65 * Math.max(0, dot(nrm, LIGHT)),
          h
        });
      }
      const roof = poly.map(([x, z]) => project([x, h, z]));
      if (!roof.some((q) => q === null)) {
        const proj = roof as Array<[number, number, number]>;
        faces.push({
          d: proj.reduce((s, q) => s + q[2], 0) / 4,
          pts: proj.map((q) => [q[0], q[1]] as [number, number]),
          shade: 1,
          h
        });
      }
    }
    faces.sort((a, b) => b.d - a.d);
  };

  const drawRange = (from: number, to: number) => {
    if (!ctx) return;
    for (let i = from; i < to && i < faces.length; i += 1) {
      const f = faces[i];
      ctx.beginPath();
      ctx.moveTo(f.pts[0][0], f.pts[0][1]);
      for (let k = 1; k < f.pts.length; k += 1) ctx.lineTo(f.pts[k][0], f.pts[k][1]);
      ctx.closePath();
      ctx.fillStyle = tone(f.h, f.shade);
      ctx.fill();
    }
  };

  const frame = () => {
    if (stopped) return;
    build();
    const CHUNK = 4000;
    let at = 0;
    const step = () => {
      if (stopped) return;
      const next = Math.min(faces.length, at + CHUNK);
      drawRange(at, next);
      at = next;
      if (at < faces.length) {
        requestAnimationFrame(step);
        return;
      }
      opts.onDone?.({
        radiusM,
        boxes: rows.length,
        faces: faces.length,
        first,
        done: performance.now() - started,
        w: state.w,
        h: state.h,
        dpr: state.dpr
      });
    };
    step();
  };

  measure();
  paintGround();
  first = performance.now() - started;
  requestAnimationFrame(frame);

  const observer = new ResizeObserver(() => {
    if (measure()) {
      paintGround();
      frame();
    }
  });
  if (canvas.parentElement) observer.observe(canvas.parentElement);

  return {
    setRadius: (m: number) => {
      radiusM = m;
      paintGround();
      frame();
    },
    stop: () => {
      stopped = true;
      observer.disconnect();
    }
  };
}

/** The radius the route starts at: small enough that it cannot fail. */
export const DEFAULT_RADIUS_M = 400;
