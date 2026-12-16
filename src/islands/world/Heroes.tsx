import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, SRGBColorSpace } from "three";
import { LANDING, LAYERS, NEON, TIMING, VALUES } from "./manifest";
import { CARDS, offsetAt } from "./cards";
import { world } from "./state";
import { LOOK } from "./look";
import { HERO_BANDS, RIM, bandedMaterial, hullMaterial, toonMaterial } from "./toon";
import { surface } from "./canvas2d";

const STREET = LAYERS.findIndex((layer) => layer.id === "street");
const U = 2 / LANDING.frameHeightM;
/** The hero set rides the street strip: the strip's bottom sits at the frame's
 *  bottom edge at the landing, so a hero is placed from that edge, not origin. */
const STRIP_BOTTOM = CARDS.get("street")!.bottom;

/** One outline thickness for the whole set, in view units (2 units = 1 frame). */
export const hullWidth = { value: 1.5 * (2 / 900) };

const m = (x: number) => x * U;

interface SolidProps {
  w: number;
  h: number;
  d: number;
  pos: [number, number, number];
  bands: [string, string, string];
  rim: string | null;
  order?: number;
}

/** A box with the chosen look and, if picked, an inverted-hull outline. */
function Solid({ w, h, d, pos, bands, rim, order = 5.6 }: SolidProps) {
  const geometry = useMemo(() => new BoxGeometry(m(w), m(h), m(d)), [w, h, d]);
  const material = useMemo(
    () => (LOOK.toon === "toon" ? toonMaterial(bands) : bandedMaterial(bands, rim)),
    [bands, rim]
  );
  const hull = useMemo(() => (LOOK.edge === "hull" ? hullMaterial(hullWidth) : null), []);

  return (
    <>
      {hull ? (
        <mesh
          geometry={geometry}
          material={hull}
          position={pos}
          renderOrder={order - 0.05}
        />
      ) : null}
      <mesh geometry={geometry} material={material} position={pos} renderOrder={order} />
    </>
  );
}

/** The lit window: frame, reveal, glass, mullion, sill. */
function Window() {
  const { x, sillY, w, h, recess } = LANDING.window;
  const cy = sillY + h / 2;
  const t = 0.09;

  return (
    <group position={[m(x), m(cy), 0]}>
      {/* the recess: a back panel and four reveals, so the opening has depth */}
      <Solid w={w} h={h} d={0.03} pos={[0, 0, m(-recess)]} bands={HERO_BANDS.window} rim={null} order={5.6} />
      <Solid w={w + t * 2} h={t} d={recess} pos={[0, m(h / 2 + t / 2), m(-recess / 2)]} bands={HERO_BANDS.frame} rim={RIM.frame} />
      <Solid w={w + t * 2} h={t} d={recess} pos={[0, m(-h / 2 - t / 2), m(-recess / 2)]} bands={HERO_BANDS.frame} rim={RIM.frame} />
      <Solid w={t} h={h + t * 2} d={recess} pos={[m(-w / 2 - t / 2), 0, m(-recess / 2)]} bands={HERO_BANDS.frame} rim={RIM.frame} />
      <Solid w={t} h={h + t * 2} d={recess} pos={[m(w / 2 + t / 2), 0, m(-recess / 2)]} bands={HERO_BANDS.frame} rim={RIM.frame} />
      {/* the glass: the one paper-white thing at eye level, and its sodium edge */}
      <mesh position={[0, 0, m(-recess + 0.02)]} renderOrder={6}>
        <planeGeometry args={[m(w), m(h)]} />
        <meshBasicMaterial color={NEON.paper} toneMapped={false} transparent />
      </mesh>
      {/* the warm core: the lamp is low and centre, so the window steps paper
          outside to sodium inside instead of being one flat card */}
      <mesh position={[0, m(-h * 0.16), m(-recess + 0.03)]} renderOrder={6.05}>
        <planeGeometry args={[m(w * 0.5), m(h * 0.42)]} />
        <meshBasicMaterial color={NEON.sodium} toneMapped={false} transparent />
      </mesh>
      {/* muntins: two bars so it is a window with panes, not a rectangle */}
      <Solid w={0.05} h={h} d={0.04} pos={[0, 0, m(-recess + 0.05)]} bands={HERO_BANDS.frame} rim={null} order={5.62} />
      <Solid w={w} h={0.05} d={0.04} pos={[0, m(-h * 0.34), m(-recess + 0.05)]} bands={HERO_BANDS.frame} rim={null} order={5.63} />
      {/* something in front of the lower edge: the window is behind the street,
          not pasted onto it */}
      <Solid w={w + 0.62} h={0.06} d={0.05} pos={[0, m(-h / 2 + 0.04), m(0.46)]} bands={HERO_BANDS.frame} rim={RIM.frame} order={6.4} />
      {/* the sill, with the sodium line that reads as the halo in flat terms */}
      <Solid w={w + 0.24} h={0.08} d={0.18} pos={[0, m(-h / 2 - 0.14), m(0.06)]} bands={HERO_BANDS.sill} rim={RIM.sill} order={5.64} />
      <mesh position={[0, m(-h / 2 - 0.18), m(0.16)]} renderOrder={6.3}>
        <planeGeometry args={[m(w + 0.24), m(0.03)]} />
        <meshBasicMaterial color={NEON.sodium} toneMapped={false} transparent />
      </mesh>
    </group>
  );
}

function Door() {
  const { x, y, w, h, recess } = LANDING.door;
  return (
    <group position={[m(x), m(y), 0]}>
      <Solid w={w} h={h} d={0.03} pos={[0, 0, m(-recess)]} bands={HERO_BANDS.door} rim={null} order={5.6} />
      <Solid w={w + 0.16} h={0.1} d={recess} pos={[0, m(h / 2 + 0.05), m(-recess / 2)]} bands={HERO_BANDS.door} rim={RIM.door} order={5.6} />
      <Solid w={0.1} h={h + 0.2} d={recess} pos={[m(-w / 2 - 0.05), 0, m(-recess / 2)]} bands={HERO_BANDS.door} rim={RIM.door} order={5.6} />
      <Solid w={0.1} h={h + 0.2} d={recess} pos={[m(w / 2 + 0.05), 0, m(-recess / 2)]} bands={HERO_BANDS.door} rim={RIM.door} order={5.6} />
      <mesh position={[m(w * 0.3), m(0), m(-recess + 0.03)]} renderOrder={5.7}>
        <planeGeometry args={[m(0.05), m(0.26)]} />
        <meshBasicMaterial color={NEON.cyan} toneMapped={false} transparent />
      </mesh>
    </group>
  );
}

/** A conduit crossing the wall: the 1 m anchor the composition needs. */
function Pipe() {
  return (
    <group>
      <Solid w={9} h={0.12} d={0.12} pos={[0, m(LANDING.pipe.y), m(0.06)]} bands={HERO_BANDS.frame} rim={NEON.cyan} order={5.8} />
      <Solid w={0.16} h={0.5} d={0.16} pos={[m(1.2), m(LANDING.pipe.y - 0.3), m(0.06)]} bands={HERO_BANDS.frame} rim={NEON.cyan} order={5.8} />
      <Solid w={0.7} h={0.5} d={0.3} pos={[m(LANDING.ac.x), m(LANDING.ac.y), m(0.15)]} bands={HERO_BANDS.frame} rim={NEON.cyan} order={5.8} />
    </group>
  );
}

function signTexture(type: string, fill: string): CanvasTexture {
  const buffer = surface(1024, 256);
  if (!buffer) throw new Error("no 2d surface for the hero sign");
  const { canvas, ctx } = buffer;
  ctx.fillStyle = VALUES.K0;
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 1024, 6);
  ctx.font = '700 156px "Chakra Petch", "Bahnschrift", sans-serif';
  ctx.textBaseline = "middle";
  ctx.fillText(type, 32, 140, 960);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/**
 * The sign. One sign in the world, flickering on a 4 fps step — the spec allows
 * exactly one, and it is the only thing besides the rain that moves at rest.
 * Two planes instead of a multiplier: both carry palette values, so a flicker
 * cannot push a frame off its value ladder.
 */
function Sign({ host }: { host: RefObject<Mesh[] | null> }) {
  const { x, y, w, h } = LANDING.sign;
  const lit = useMemo(() => signTexture("VOCAVIEW", NEON.acid), []);
  const dim = useMemo(() => signTexture("VOCAVIEW", VALUES.L3), []);
  const litRef = useRef<Mesh>(null);
  const dimRef = useRef<Mesh>(null);

  useEffect(() => {
    host.current = [litRef.current!, dimRef.current!];
  }, [host]);

  useFrame((state) => {
    const step = Math.floor(state.clock.elapsedTime * TIMING.signFps);
    const on = step % 9 !== 0;
    if (litRef.current) litRef.current.visible = on;
    if (dimRef.current) dimRef.current.visible = !on;
  });

  return (
    <group position={[m(x), m(y), 0]}>
      <mesh ref={litRef} position={[0, 0, m(0.16)]} renderOrder={5.8}>
        <planeGeometry args={[m(w), m(h)]} />
        <meshBasicMaterial map={lit} toneMapped={false} transparent />
      </mesh>
      <mesh ref={dimRef} position={[0, 0, m(0.16)]} renderOrder={5.8}>
        <planeGeometry args={[m(w), m(h)]} />
        <meshBasicMaterial map={dim} toneMapped={false} transparent />
      </mesh>
      <Solid w={w + 0.12} h={0.1} d={0.1} pos={[0, m(h / 2 + 0.05), m(0.11)]} bands={HERO_BANDS.sign} rim={null} order={5.9} />
      <Solid w={0.1} h={h + 0.2} d={0.1} pos={[m(-w / 2 - 0.05), 0, m(0.11)]} bands={HERO_BANDS.sign} rim={null} order={5.9} />
      <Solid w={0.1} h={h + 0.2} d={0.1} pos={[m(w / 2 + 0.05), 0, m(0.11)]} bands={HERO_BANDS.sign} rim={null} order={5.9} />
    </group>
  );
}

/**
 * The landing set, in metres above the kerb of the street strip. It rides the
 * street layer's offset, so it arrives with the wall it is cut into.
 */
export function Heroes({ host }: { host: RefObject<Group | null> }) {
  const signHost = useRef<Mesh[] | null>(null);

  useFrame(() => {
    if (!host.current) return;
    host.current.position.y = offsetAt(LAYERS[STREET], world.lagAlt[STREET]) + STRIP_BOTTOM + 1 + LANDING.kerbY;
    const op = world.alt > 200 ? 0 : 1;
    host.current.visible = op > 0;
  });

  return (
    <group
      ref={(node) => {
        host.current = node;
        world.heroRoot = node;
      }}
      position={[0, STRIP_BOTTOM + 1 + LANDING.kerbY, -0.25]}
    >
      <Window />
      <Door />
      <Pipe />
      <Sign host={signHost} />
    </group>
  );
}

/** Unused export kept for the frame-budget readout. */
export const heroCount = { value: 0 };
