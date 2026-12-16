/**
 * The left wrist: a 45 mm bezelled watch, and the hologram quad it throws.
 *
 * Both live on the `handL` bone, so the watch stays on the wrist through every
 * pose without a second skeleton. The quad's plane is registered into `holo.node`
 * once, and the panel that draws the type projects it with `projectPoint` — the
 * type sits on the plane the light is drawn on, and the quad turns with the arm.
 *
 * The quad carries no type of its own: a very dark plane, a sodium hairline
 * border and two emitted rules at the head. The middle stays clean.
 */

import { useEffect, useMemo, useRef } from "react";
import { BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, Object3D, PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ALT_SCALE } from "../beats";
import { holo, emitter, mass } from "../kit";
import { NEON, RAMP } from "../../manifest";

/** Quad size in metres, as the brief sets it. */
const QUAD = { w: 0.62, h: 1.0 };

function bezelGeometry() {
  const cases = new CylinderGeometry(0.026, 0.026, 0.011, 12, 1, true);
  cases.rotateZ(Math.PI / 2);
  const face = new CylinderGeometry(0.022, 0.022, 0.005, 12);
  face.rotateZ(Math.PI / 2);
  face.translate(0.004, 0, 0);
  const strap = new BoxGeometry(0.012, 0.058, 0.05);
  strap.translate(-0.004, 0, 0);
  const crown = new CylinderGeometry(0.004, 0.004, 0.012, 6);
  crown.rotateX(Math.PI / 2);
  crown.translate(0.004, 0, 0.026);
  const merged = mergeGeometries([cases.toNonIndexed(), face.toNonIndexed(), strap.toNonIndexed(), crown.toNonIndexed()], false);
  cases.dispose();
  face.dispose();
  strap.dispose();
  crown.dispose();
  return merged!;
}

/** The bezel's hairline border and the two rules at the head of the panel. */
function chromeGeometry() {
  const w = QUAD.w / 2;
  const h = QUAD.h / 2;
  const t = 0.008;
  const bars: BoxGeometry[] = [
    new BoxGeometry(QUAD.w, t, t).translate(0, h - t / 2, 0),
    new BoxGeometry(QUAD.w, t, t).translate(0, -h + t / 2, 0),
    new BoxGeometry(t, QUAD.h, t).translate(-w + t / 2, 0, 0),
    new BoxGeometry(t, QUAD.h, t).translate(w - t / 2, 0, 0)
  ];
  const merged = mergeGeometries(bars.map((b) => b.toNonIndexed()), false);
  bars.forEach((b) => b.dispose());
  return merged!;
}

function ruleGeometry() {
  const bars: BoxGeometry[] = [
    new BoxGeometry(0.3, 0.007, 0.004).translate(-0.13, QUAD.h / 2 - 0.055, 0),
    new BoxGeometry(0.2, 0.007, 0.004).translate(-0.18, QUAD.h / 2 - 0.082, 0)
  ];
  const merged = mergeGeometries(bars.map((b) => b.toNonIndexed()), false);
  bars.forEach((b) => b.dispose());
  return merged!;
}

export interface WatchHandles {
  /** Sits on the forearm; everything below moves with the watch. */
  root: Group;
  /** The quad's own node, registered as `holo.node`. */
  quad: Object3D;
  /** Scales with `holo.open` so the light and the type agree. */
  light: Group;
}

export function buildWatch(): WatchHandles {
  const root = new Group();
  root.name = "figure-watch";

  const bezel = new Mesh(bezelGeometry(), mass("L4"));
  bezel.frustumCulled = false;
  root.add(bezel);

  const dial = new Mesh(new CylinderGeometry(0.018, 0.018, 0.002, 12), emitter(NEON.sodium));
  dial.rotation.z = Math.PI / 2;
  dial.position.x = 0.0075;
  dial.frustumCulled = false;
  root.add(dial);

  // The stalk: a hairline mast the panel hangs from, out of the bezel.
  const stalk = new Mesh(new BoxGeometry(0.006, 0.075, 0.006), mass("L4"));
  stalk.position.set(0.006, 0.0, 0.0);
  stalk.frustumCulled = false;
  root.add(stalk);

  const light = new Group();
  light.name = "figure-holo-light";
  light.position.set(0.006, 0.0, 0.0);
  root.add(light);

  const quad = new Group();
  quad.name = "figure-holo-quad";
  // The panel stands on the wrist and faces away from the knuckles, so a lens
  // beside him reads it flat instead of edge-on.
  quad.position.set(0.0, 0.42, 0.34);
  quad.rotation.set(0, 0, 0);
  light.add(quad);

  const plate = new Mesh(new PlaneGeometry(QUAD.w, QUAD.h), emitter(RAMP.K0.base));
  plate.material.side = DoubleSide;
  plate.frustumCulled = false;
  quad.add(plate);

  const chrome = new Mesh(chromeGeometry(), emitter(NEON.sodium));
  chrome.frustumCulled = false;
  quad.add(chrome);

  const rules = new Mesh(ruleGeometry(), emitter(NEON.sodium));
  rules.frustumCulled = false;
  quad.add(rules);

  return { root, quad, light };
}

/** Register the quad once and keep the panel's world size truthful. */
export function useHoloRegistration(handles: WatchHandles | null) {
  useEffect(() => {
    if (!handles) return;
    holo.node = handles.quad;
    holo.width = QUAD.w * ALT_SCALE;
    holo.height = QUAD.h * ALT_SCALE;
    return () => {
      holo.node = null;
      holo.open = 0;
    };
  }, [handles]);
}

export function useStalk(handles: WatchHandles | null) {
  const open = useRef(0);
  return useMemo(
    () => ({
      /** Drive the panel out of the bezel; `want` is 0 or 1, 0.25 s each way. */
      step(dt: number, want: number) {
        const target = want > 0.5 ? 1 : 0;
        const rate = dt / 0.25;
        open.current = open.current < target ? Math.min(target, open.current + rate) : Math.max(target, open.current - rate);
        const e = open.current * open.current * (3 - 2 * open.current);
        holo.open = e;
        if (handles) {
          handles.light.visible = e > 0.004;
          handles.light.scale.setScalar(0.02 + 0.98 * e);
        }
        return e;
      }
    }),
    [handles]
  );
}
