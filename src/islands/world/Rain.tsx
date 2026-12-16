import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Color, Mesh, PerspectiveCamera, PlaneGeometry, ShaderMaterial, Vector3, Vector4 } from "three";
import { ALT_SCALE, TIMING } from "./manifest";
import { travelAt } from "./descent";
import { LIT_SPOTS } from "./Halos";
import { world } from "./state";

/**
 * 2D anime rain: thin white streaks drawn in screen space, not volumetric
 * particles. Three bands of columns at different lengths, widths and speeds so
 * it reads as depth without a single extra draw call, and the whole thing is
 * stepped to 12 fps by quantising the time uniform — the strobe is the point.
 * Ground splashes are 4 px horizontal dashes on an 8 fps step, and they only
 * exist where there is a ground in frame.
 */
const vertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform float uT;
  uniform float uRain;
  uniform float uSplash;
  uniform vec4 uLight0;
  uniform vec4 uLight1;
  uniform vec4 uLight2;
  uniform vec4 uLight3;
  uniform vec3 uInk0;
  uniform vec3 uInk1;
  uniform vec3 uInk2;
  uniform vec3 uInk3;
  varying vec2 vUv;

  // How much light is falling through this bit of the sheet, from the four
  // brightest emitters in frame. x and y are the emitter's place on the sheet,
  // z is its reach; the falloff is squared so a streak lights as it crosses.
  vec3 lit(vec2 p) {
    vec3 sum = vec3(0.0);
    vec4 l[4];
    l[0] = uLight0; l[1] = uLight1; l[2] = uLight2; l[3] = uLight3;
    vec3 k[4];
    k[0] = uInk0; k[1] = uInk1; k[2] = uInk2; k[3] = uInk3;
    for (int i = 0; i < 4; i++) {
      if (l[i].z <= 0.0) continue;
      vec2 d = (p - l[i].xy) / l[i].z;
      float w = max(0.0, 1.0 - dot(d, d));
      sum += k[i] * w * w;
    }
    return sum;
  }

  float hash(float n) { return fract(sin(n * 78.233 + 12.9898) * 43758.5453); }

  void main() {
    float a = 0.0;
    for (int i = 0; i < 3; i++) {
      float bi = float(i);
      float cols = 44.0 + bi * 38.0;
      float cell = vUv.x * cols;
      float id = floor(cell);
      float f = fract(cell);
      float r1 = hash(id + bi * 17.0);
      float r2 = hash(id * 3.7 + bi * 41.0);
      float x = 0.4 + r1 * 0.2;
      float speed = (0.55 + r2 * 0.9) * (1.0 + bi * 0.55);
      float head = fract(uT * speed * 1.6 + r1 * 7.0);
      float len = 0.017 + r2 * 0.013;
      float dx = (vUv.y - head) * 0.14;
      float w = 0.0010 + bi * 0.0006;
      float inX = 1.0 - smoothstep(0.0, w, abs(f - x - dx));
      float inY = step(head - len, vUv.y) * step(vUv.y, head);
      a = max(a, inX * inY * (0.56 - bi * 0.12));
    }

    float splash = 0.0;
    if (uSplash > 0.5) {
      float step8 = floor(uT * 0.666);
      float c2 = floor(vUv.x * 26.0);
      float r3 = hash(c2 * 5.1 + step8 * 3.0);
      float sy = 0.02 + r3 * 0.11;
      float blink = step(0.35, fract(r3 * 3.0 + step8 * 0.13));
      float inX2 = 1.0 - step(0.034, abs(fract(vUv.x * 26.0) - 0.5));
      float inY2 = 1.0 - smoothstep(0.0, 0.0011, abs(vUv.y - sy));
      splash = inX2 * inY2 * blink * 0.4;
    }

    // Rain catches light: a streak that crosses an emitter is brighter than
    // the same streak in the dark, and it takes the emitter's colour. The
    // splash on the stone does the same, a step later.
    vec3 catch = lit(vUv);
    float caught = clamp(length(catch), 0.0, 1.0);
    float v = max(a * uRain * (0.72 + 2.4 * caught), splash * uRain * (1.0 + 1.6 * caught));
    vec3 ink = mix(vec3(0.937, 0.922, 0.894), normalize(catch + 1e-4), clamp(caught * 1.3, 0.0, 0.85));
    gl_FragColor = vec4(ink, v);
  }
`;

export function Rain({ aspect }: { aspect: number }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uT: { value: 0 },
          uRain: { value: 0 },
          uSplash: { value: 0 },
          uLight0: { value: new Vector4() },
          uLight1: { value: new Vector4() },
          uLight2: { value: new Vector4() },
          uLight3: { value: new Vector4() },
          uInk0: { value: new Vector3() },
          uInk1: { value: new Vector3() },
          uInk2: { value: new Vector3() },
          uInk3: { value: new Vector3() }
        },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false
      }),
    []
  );
  const geometry = useMemo(() => new PlaneGeometry(1, 1), []);
  const plane = useRef<Mesh | null>(null);
  const scene = useThree((s) => s.scene);

  // The sheet is added to the scene directly rather than through the renderer's
  // reconciler. As a managed `<mesh>` it carried the right material, position,
  // layers and visibility and drew no pixel at all — proven by cloning it
  // imperatively into the same scene, which painted the whole frame. A
  // screen-space device hung off the camera does not need to be part of the
  // tree, and this way it is certainly drawn.
  useEffect(() => {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 9;
    mesh.name = "rain";
    mesh.position.set(0, 0, -0.9);
    scene.add(mesh);
    plane.current = mesh;
    return () => {
      scene.remove(mesh);
      plane.current = null;
    };
  }, [geometry, material, scene]);

  const spot = useMemo(() => new Vector3(), []);
  const forward = useMemo(() => new Vector3(), []);
  const ink = useMemo(() => new Color(), []);
  useFrame((state) => {
    const t = Math.floor(state.clock.elapsedTime * TIMING.rainFps) / TIMING.rainFps;
    // Project the plaza's four brightest emitters onto the sheet: sky above the
    // horizon has no light in it, so a spot behind the camera or above the
    // frame is switched off rather than clamped to an edge.
    const cam = state.camera;
    ["uLight0", "uLight1", "uLight2", "uLight3"].forEach((key, i) => {
      const src = LIT_SPOTS[i];
      const u = material.uniforms[key] as { value: Vector4 };
      const inkKey = `uInk${i}`;
      const inkU = material.uniforms[inkKey] as { value: Vector3 };
      if (!src) {
        u.value.set(0, 0, 0, 0);
        return;
      }
      // In front of the lens, or not in the sheet at all. The projection's z is
      // useless for that test at a far plane of 16000, so the view-space depth
      // decides it before the projection is used.
      spot.set(src.x, src.y, src.z);
      var viewZ = spot.clone().applyMatrix4(cam.matrixWorldInverse).z;
      if (viewZ > -0.2) {
        u.value.set(0, 0, 0, 0);
        return;
      }
      spot.project(cam);
      u.value.set((spot.x * 0.5 + 0.5), (spot.y * 0.5 + 0.5), 0.30 * (src.size / 30), 0);
      ink.set(src.color);
      inkU.value.set(ink.r, ink.g, ink.b);
    });
    material.uniforms.uT.value = t;
    material.uniforms.uRain.value = world.rain;
    material.uniforms.uSplash.value = world.alt < 40 ? 1 : 0;
    // The quad is screen-space and it rides with the camera: the descent's
    // ground track runs 782 units down the avenue, and a rain pane parked at the
    // old landing is behind the camera for the whole finale.
    // The rig rides at the camera's altitude in metres; the camera sits at that
    // altitude in world units, so the pane has to be dropped the difference or
    // it hangs 1.6 units over the lens and never covers a frame.
    if (plane.current) {
      // The sheet is a screen-space device, so it is placed *in the camera's
      // frame*, not at a world z: hung off the camera's own axis at a fixed
      // distance and sized to that distance's frustum, it covers the lens at
      // every altitude and every pitch. Parked at a world z it sat below and
      // behind the lens the moment the camera tilted up, which is why the finale
      // had no rain in it at all.
      const cam = state.camera as PerspectiveCamera;
      const dist = 0.9;
      cam.getWorldDirection(forward);
      plane.current.position.copy(cam.position).addScaledVector(forward, dist);
      plane.current.quaternion.copy(cam.quaternion);
      const h = 2 * dist * Math.tan(((cam.fov || 50) * Math.PI) / 360) * 1.04;
      const w = h * (cam.aspect || aspect);
      plane.current.scale.set(w, h, 1);
      void travelAt;
      void ALT_SCALE;
    }
  });

  return null;
}
