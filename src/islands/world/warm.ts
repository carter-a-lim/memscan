import type { Camera, Material, Object3D, Scene, WebGLRenderer } from "three";

/**
 * Bring the scene up without one frame paying for all of it.
 *
 * The first frame a material is drawn is where three links its program and then
 * introspects it: `WebGLProgram` compiles and links, and the first
 * `getUniforms()` call walks every active uniform and every attribute to fill
 * the location tables. The first frame a geometry is drawn is where its vertex
 * array object and its buffers are made. Both are synchronous, both are main
 * thread, and on a throttled phone the two together are 1.5 s inside a single
 * animation frame — which is the whole of this page's total blocking time.
 *
 * None of it depends on the frame it lands in, so it is paid over a series of
 * frames instead: a couple of materials and a few objects at a time, drawn into
 * a one-pixel scissor so the pass costs nothing but the state it is asked to
 * create. Until that is finished the canvas is still behind the poster — the
 * stage only becomes visible at `data-city="ready"` — so the whole warm-up is
 * invisible, and the first frame anybody sees is a frame that only rasterises.
 *
 * Two things here are load-bearing and easy to lose:
 *
 *  - the warm runs inside the beauty target, because three builds a different
 *    program variant for a linear render target than for the screen: warming
 *    with no target bound compiles a program the pass never uses and every
 *    material is compiled twice;
 *  - the scene goes in as the third argument of `compile`, because three
 *    derives the program from the scene it is told about — fog above all.
 */
const warmed = new WeakSet<Material>();
let opened = 0;
let arrays = 0;
let finished = false;

/** How long the warm-up is allowed to run before the city is shown anyway. */
const DEADLINE = 4000;

const materialsOf = (object: Object3D): Material[] => {
  const material = (object as Object3D & { material?: Material | Material[] }).material;
  if (!material) return [];
  return Array.isArray(material) ? material : [material];
};

const programOf = (gl: WebGLRenderer, material: Material) => {
  const props = gl.properties.get(material) as {
    currentProgram?: { getUniforms: () => unknown };
  };
  return props?.currentProgram;
};

const born = typeof performance !== "undefined" ? performance.now() : 0;

/**
 * True once every material in the scene has a program, or once the warm-up has
 * run out of time. The second case matters twice: a page whose driver refuses
 * to build a program must still show its city, and a build without the post
 * pass (`?edge=hull`) never starts a warm-up at all.
 */
export function warmDone() {
  if (finished) return true;
  if (opened) return performance.now() - opened > DEADLINE;
  return performance.now() - born > 2000;
}

/**
 * One frame's share of the warm-up.
 *
 * Call it with the render target already set to the one the beauty pass draws
 * into, before the passes are drawn. Returns true while the scene is still
 * warming, so the caller knows to keep the passes at one pixel.
 */
export function warmStep(gl: WebGLRenderer, camera: Camera, scene: Scene, objects: Object3D[]) {
  if (!opened) opened = performance.now();
  if (finished) return false;
  if (warmDone()) {
    finished = true;
    return false;
  }

  // Phase one: one program a frame. A program is about forty milliseconds on a
  // throttled phone, and two of them in one task is the long task this exists
  // to avoid.
  for (const object of objects) {
    const materials = materialsOf(object);
    if (!materials.length) continue;
    const cold = materials.filter((m) => !warmed.has(m));
    if (!cold.length) continue;
    for (const m of cold) warmed.add(m);
    gl.compile(object, camera, scene);
    for (const m of cold) programOf(gl, m)?.getUniforms();
    return true;
  }

  // Phase two: one mesh a frame, drawn into a single pixel. The draw is what
  // makes three build the mesh's vertex array and upload its buffers, and a
  // scissored draw costs a pixel of rasterisation instead of a frame of it.
  if (!arrays) arrays = 0;
  if (arrays < objects.length) {
    gl.setScissorTest(true);
    gl.setScissor(0, 0, 1, 1);
    for (let i = 0; i < 4 && arrays < objects.length; i += 1, arrays += 1) {
      const object = objects[arrays];
      if (!materialsOf(object).length) continue;
      gl.render(object, camera);
    }
    gl.setScissorTest(false);
    return arrays < objects.length;
  }

  finished = true;
  return false;
}
