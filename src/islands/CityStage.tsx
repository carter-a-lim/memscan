import { Component, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { ACESFilmicToneMapping } from "three";
import { Buildings } from "./city/Buildings";
import { Beacons } from "./city/Beacons";
import { Descent } from "./city/Descent";
import { Ground } from "./city/Ground";
import { Rain } from "./city/Rain";
import { Atmosphere } from "./city/Atmosphere";
import { sceneState } from "./city/state";
import { StreetProps } from "./city/StreetProps";
import { Steam } from "./city/Steam";
import { Rooftops } from "./city/Rooftops";
import { Signs } from "./city/Signs";
import { Landmarks } from "./city/Landmarks";
import { Sky } from "./city/Sky";
import { Traffic } from "./city/Traffic";
import { FOG_COLOR, FOG_FAR, isMobile } from "./city/config";
import { stackFallback } from "../lib/mode";
import { FrameBudget } from "./city/FrameBudget";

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

type PostComponent = React.ComponentType | null;

/** Sky, ground, lamps and the lit window paint on frame one; the dense city and
 *  then the composer arrive after it, so nothing heavy sits before content. */
function Stage() {
  const [full, setFull] = useState(false);
  // The street dressing mounts when the descent actually starts. It is only
  // visible from mid-descent anyway, and building ninety meshes during the
  // first paint is time the visitor pays for and never sees.
  const [dressed, setDressed] = useState(false);
  const [Post, setPost] = useState<PostComponent>(null);

  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setFull(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  useEffect(() => {
    // Phones keep the straight-to-canvas path: bloom and the grade are an
    // enhancement, and on a small screen they cost more than they show.
    if (isMobile()) return;
    let cancelled = false;
    let timer = 0;
    const load = () => {
      void import("./city/Post").then((module) => {
        if (!cancelled) setPost(() => module.Post);
      });
    };
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(load, { timeout: 2600 });
    } else {
      timer = window.setTimeout(load, 1200);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (dressed) return;
    let raf = 0;
    const tick = () => {
      if (sceneState.k > 0.02) {
        setDressed(true);
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [dressed]);

  return (
    <>
      <Sky />
      <Ground />
      <Landmarks />
      {full && (
        <>
          <Buildings />
          <Traffic />
          <Rain />
          {dressed && (
            <>
              <Rooftops />
              <Atmosphere />
              <StreetProps />
              <Steam />
            </>
          )}
          <Beacons />
          <Signs />
        </>
      )}
      <Descent />
      {Post ? <Post /> : null}
    </>
  );
}

export default function CityStage() {
  const [dpr, setDpr] = useState(() => (isMobile() ? 1.25 : 1.65));

  return (
    <StageGuard>
      <Canvas
        dpr={dpr}
        style={{ pointerEvents: "none", touchAction: "auto" }}
        gl={{
          antialias: false,
          alpha: true,
          stencil: false,
          depth: true,
          powerPreference: "high-performance"
        }}
        camera={{ fov: 47, near: 0.4, far: 2600, position: [260, 260, 219] }}
        onCreated={({ gl, scene, camera }) => {
          gl.toneMapping = ACESFilmicToneMapping;
          gl.toneMappingExposure = 0.94;
          gl.setClearColor(0x000000, 0);
          // Compile shader programs off the critical path where the browser
          // can do it in parallel, so the first painted frame is not the
          // moment six programs compile.
          if (gl.extensions.has("KHR_parallel_shader_compile")) {
            void gl.compileAsync(scene, camera).catch(() => undefined);
          }
          gl.domElement.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            stackFallback(new Error("WebGL context lost"));
          });
        }}
      >
        <fogExp2 attach="fog" args={[FOG_COLOR, FOG_FAR]} />
        <hemisphereLight args={[0x061018, 0x1d0710, 0.7]} />
        <ambientLight intensity={0.12} color={0x1c0e26} />
        <directionalLight position={[140, 220, 80]} intensity={0.18} color={0xff5e8a} />
        <pointLight
          position={[1.5, 6, 4]}
          intensity={26}
          distance={26}
          decay={2}
          color={0xff9a3d}
        />
        <pointLight
          position={[7.4, 2.7, -20]}
          intensity={22}
          distance={22}
          decay={2}
          color={0xffb066}
        />

        <Stage />

        <FrameBudget dpr={dpr} onDecline={() => setDpr(1)} />
      </Canvas>
    </StageGuard>
  );
}
