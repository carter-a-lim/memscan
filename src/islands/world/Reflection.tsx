import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  LinearFilter,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget
} from "three";
import { PLAZA } from "./manifest";
import { world } from "./state";

/**
 * The plaza's stone is wet, and wet stone is a mirror.
 *
 * One low-resolution pass of the scene from a camera reflected through the
 * deck plane, sampled back onto the stone through the same projection that
 * produced it, so the monolith and its screens stand in the ground instead of
 * being painted onto it. The smear is vertical only: rain on polished stone
 * stretches light down the frame, never across it.
 *
 * The pass only runs where the stone is in shot — under seventy metres — and it
 * draws at a quarter of the frame, because a reflection is read as a smear and
 * a smear does not need pixels.
 */

const DECK = 0.42;
const RADIUS = 47;
const RT_SIZE = 384;

const VERT = `
  uniform mat4 uTexMatrix;
  varying vec4 vUv;
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vUv = uTexMatrix * world;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAG = `
  uniform sampler2D uTex;
  uniform float uOpacity;
  uniform vec3 uTint;
  varying vec4 vUv;
  varying vec3 vWorld;

  // Five taps down the frame: light smeared on wet stone.
  void main() {
    vec2 uv = vUv.xy / max(vUv.w, 1e-4);
    vec3 sum = vec3(0.0);
    float weights[5];
    weights[0] = 0.30; weights[1] = 0.24; weights[2] = 0.18; weights[3] = 0.16; weights[4] = 0.12;
    float offs[5];
    offs[0] = 0.0; offs[1] = 0.010; offs[2] = 0.021; offs[3] = 0.033; offs[4] = 0.046;
    for (int i = 0; i < 5; i++) {
      vec2 o = vec2(0.0, -offs[i]);
      sum += texture2D(uTex, clamp(uv + o, vec2(0.001), vec2(0.999))).rgb * weights[i];
      sum += texture2D(uTex, clamp(uv - o, vec2(0.001), vec2(0.999))).rgb * weights[i] * 0.5;
    }
    sum *= uTint;
    // The stone is dark: the reflection sits on it, it does not replace it.
    gl_FragColor = vec4(sum, uOpacity);
  }
`;

export function Reflection() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const plane = useRef<Mesh | null>(null);

  const target = useMemo(() => {
    const rt = new WebGLRenderTarget(RT_SIZE, RT_SIZE, { depthBuffer: true });
    rt.texture.minFilter = LinearFilter;
    rt.texture.magFilter = LinearFilter;
    rt.texture.generateMipmaps = false;
    return rt;
  }, []);

  const mirror = useMemo(() => new PerspectiveCamera(), []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uTex: { value: target.texture },
          uTexMatrix: { value: new Matrix4() },
          uOpacity: { value: 0.62 },
          uTint: { value: new Vector3(0.78, 0.82, 0.95) }
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false
      }),
    [target]
  );

  // The mirror covers the avenue and the plaza both: the wet stone a person
  // actually stands in front of is the road that leads to the ring, not the
  // ring alone.
  const geo = useMemo(() => new PlaneGeometry(RADIUS * 3, RADIUS * 7), []);
  const tick = useRef(0);
  const tmp = useMemo(
    () => ({
      eye: new Vector3(),
      dir: new Vector3(),
      up: new Vector3(),
      look: new Vector3(),
      bias: new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    }),
    []
  );

  useFrame(() => {
    const mesh = plane.current;
    if (!mesh) return;
    if (world.alt > 70) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;

    // Reflect the camera through the deck plane.
    const cam = camera as PerspectiveCamera;
    tmp.eye.copy(cam.position);
    tmp.dir.set(0, 0, -1).applyQuaternion(cam.quaternion).multiplyScalar(10).add(tmp.eye);
    tmp.up.set(0, 1, 0).applyQuaternion(cam.quaternion);

    mirror.fov = cam.fov;
    mirror.aspect = cam.aspect;
    mirror.near = cam.near;
    mirror.far = cam.far;
    mirror.position.set(tmp.eye.x, 2 * DECK - tmp.eye.y, tmp.eye.z);
    mirror.up.set(0, -1, 0);
    mirror.lookAt(tmp.dir.x, 2 * DECK - tmp.dir.y, tmp.dir.z);
    mirror.updateMatrixWorld();
    mirror.updateProjectionMatrix();

    const tex = new Matrix4().multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    tex.multiply(tmp.bias);
    material.uniforms.uTexMatrix.value.copy(tex);

    // Half rate: a reflection is a smear, and a one-frame-old smear of wet stone
    // is indistinguishable from a fresh one at two frames a second of camera
    // motion. It halves the pass's cost, which is the only cost that matters.
    tick.current += 1;
    if (tick.current % 2 === 0) return;

    mesh.visible = false;
    const clear = gl.getClearAlpha();
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, mirror);
    gl.setRenderTarget(null);
    gl.setClearAlpha(clear);
    mesh.visible = true;
    void tmp.up;
  });

  return (
    <mesh
      ref={plane}
      geometry={geo}
      material={material}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[PLAZA.x, DECK + 0.09, PLAZA.z + RADIUS * 1.4]}
      renderOrder={1}
    />
  );
}
