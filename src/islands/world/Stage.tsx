import { Component, useLayoutEffect, useMemo, useRef, type ErrorInfo, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  DepthTexture,
  Group,
  Mesh,
  MeshNormalMaterial,
  Fog,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget
} from "three";
import { stackFallback } from "../../lib/mode";
import { isMobile } from "./descent";
import { ORBIT_ALT } from "./descent";
import { Layers } from "./Layers";
import { Blocks } from "./Blocks";
import { Ground } from "./Ground";
import { SkyDome } from "./SkyDome";
import { RAMP } from "./manifest";
import { Heroes, hullWidth } from "./Heroes";
import { Rain } from "./Rain";
import { Descent } from "../city/Descent";
import { LOOK } from "./look";
import { world } from "./state";

class StageGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    stackFallback(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The world is a multiplane: an orthographic lens, cards measured in screens. */
function OrthoLens() {
  const aspect = useThree((state) => state.size.width / state.size.height);
  const get = useThree((state) => state.get);

  useLayoutEffect(() => {
    // The renderer own camera, configured by the canvas camera prop, so the
    // descent drives the lens the frame is actually drawn with.
    world.camera = get().camera;
    (window as unknown as { __world: unknown }).__world = world;
    hullWidth.value = 1.5 * (2 / window.innerHeight);
  }, [aspect, get]);

  return null;
}

/**
 * The alternative outline: a depth + normal edge detect, run as its own pass.
 * It has to take over rendering (priority 1), so it renders the beauty pass
 * itself and then lays the detected edges over the top.
 */
function PostEdge({ dpr }: { dpr: number }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

  const { target, quad, quadScene, quadCam } = useMemo(() => {
    const w = Math.max(1, Math.round(size.width * dpr));
    const h = Math.max(1, Math.round(size.height * dpr));
    const rt = new WebGLRenderTarget(w, h);
    rt.depthTexture = new DepthTexture(w, h);
    const material = new ShaderMaterial({
      uniforms: {
        tNormal: { value: rt.texture },
        tDepth: { value: rt.depthTexture },
        uTexel: { value: [1 / w, 1 / h] },
        uScale: { value: 900 }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tNormal;
        uniform sampler2D tDepth;
        uniform vec2 uTexel;
        uniform float uScale;
        varying vec2 vUv;
        float d(vec2 uv) { return texture2D(tDepth, uv).x; }
        vec3 n(vec2 uv) { return texture2D(tNormal, uv).rgb; }
        void main() {
          vec2 t = uTexel;
          float dc = d(vUv);
          float depthEdge = max(
            max(abs(dc - d(vUv + vec2(t.x, 0.0))), abs(dc - d(vUv - vec2(t.x, 0.0)))),
            max(abs(dc - d(vUv + vec2(0.0, t.y))), abs(dc - d(vUv - vec2(0.0, t.y))))
          );
          vec3 nc = n(vUv);
          float normalEdge = max(
            max(distance(nc, n(vUv + vec2(t.x, 0.0))), distance(nc, n(vUv - vec2(t.x, 0.0)))),
            max(distance(nc, n(vUv + vec2(0.0, t.y))), distance(nc, n(vUv - vec2(0.0, t.y))))
          );
          float e = smoothstep(0.8 / uScale, 3.0 / uScale, depthEdge) + smoothstep(0.3, 0.7, normalEdge);
          if (dc > 0.999) e = 0.0;
          gl_FragColor = vec4(0.0196, 0.0078, 0.0392, clamp(e, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });
    const mesh = new Mesh(new PlaneGeometry(2, 2), material);
    mesh.frustumCulled = false;
    const sceneQ = new Scene();
    return {
      target: rt,
      quad: mesh,
      quadScene: sceneQ,
      quadCam: new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    };
  }, [size.width, size.height, dpr]);

  const normal = useMemo(() => new MeshNormalMaterial(), []);

  useFrame(() => {
    const override = normal;
    const layerRoot = world.layerRoot;
    const visible = layerRoot?.visible ?? true;
    if (layerRoot) layerRoot.visible = false;
    scene.overrideMaterial = override;
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    scene.overrideMaterial = null;
    if (layerRoot) layerRoot.visible = visible;

    gl.setRenderTarget(null);
    gl.clear();
    gl.render(scene, camera);

    if (!quad.parent) {
      quadScene.add(quad);
      quadScene.add(quadCam);
    }
    gl.autoClear = false;
    gl.render(quadScene, quadCam);
    gl.autoClear = true;
  }, 1);

  return null;
}

function World() {
  const aspect = useThree((state) => state.size.width / state.size.height);
  const layerHost = useRef<Group | null>(null);
  const heroHost = useRef<Group | null>(null);

  return (
    <>
      <OrthoLens />
      {LOOK.toon === "toon" ? <directionalLight position={[0.3, 0.55, 0.78]} intensity={Math.PI} /> : null}
      <group
        ref={(node) => {
          world.rig = node;
        }}
      >
        <Layers aspect={aspect} host={layerHost} />
        <Blocks />
        <Heroes host={heroHost} />
        <Rain aspect={aspect} />
      </group>
      <Ground />
      <SkyDome />
      <Descent />
    </>
  );
}

export default function WorldStage() {
  const [dpr] = useMemo(() => [isMobile() ? 1.25 : Math.min(2, window.devicePixelRatio || 1)], []);

  return (
    <StageGuard>
      <Canvas
        dpr={dpr}
        camera={{ fov: 75, near: 0.1, far: 16000 }}
        style={{ pointerEvents: "none", touchAction: "auto" }}
        gl={{ antialias: true, alpha: true, stencil: false, depth: true, powerPreference: "high-performance" }}
        onCreated={({ gl, scene, camera }) => {
          gl.setClearColor(0x000000, 0);
          // Magenta aerial perspective from the palette's own mid rung: it is
          // what closes the gap between the city's far edge and the top of a
          // downward-pitched frame, where nothing in view is sky.
          scene.fog = new Fog(RAMP.S1.base, 400, 1700);
          if (gl.extensions.has("KHR_parallel_shader_compile")) {
            void gl.compileAsync(scene, camera).catch(() => undefined);
          }
          gl.domElement.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            stackFallback(new Error("WebGL context lost"));
          });
        }}
      >
        <World />
        {LOOK.edge === "post" ? <PostEdge dpr={dpr} /> : null}
      </Canvas>
    </StageGuard>
  );
}
