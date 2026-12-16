import { useMemo, useRef, type RefObject } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { Group, MeshBasicMaterial, Mesh, PlaneGeometry, SRGBColorSpace, Texture, TextureLoader } from "three";
import { withBase } from "../../lib/url";
import { LAYERS, NEON, RAMP, VALUES, pitchAt } from "./manifest";
import { CARDS, cardWidth, offsetAt, opacityAt } from "./cards";
import { world } from "./state";

// Painted plates are lossless PNG so a ramp step cannot drift into its base
// and get snapped back by the posterise. The sky is the art kit's plate and
// ships as lossless WebP to stay inside the per-asset budget.
export const artUrl = (plate: string) =>
  `${withBase("/art")}/${plate}.png`;

/** The spec's value ladder: eight fills plus the five accents. Nothing else. */
const LADDER = [
  ...Object.values(VALUES),
  ...Object.values(NEON),
  ...Object.values(RAMP).flatMap((step) => Object.values(step))
].map((hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16)
]);

/**
 * Snap every opaque pixel to the nearest rung of the ladder, once, on decode.
 *
 * A plate is painted flat but a magnified plate edge anti-aliases into as many
 * intermediate tones as the filter wants, and a frame that reports fourteen
 * levels is reporting fourteen fills. Posterising the texture means
 * magnification cannot invent a fill that is not in the spec.
 */
function posterise(texture: Texture) {
  const image = texture.image as CanvasImageSource & { width: number; height: number };
  const w = image.width;
  const h = image.height;
  if (!w || !h) return;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 8) continue;
    let best = 0;
    let bestD = Infinity;
    for (let k = 0; k < LADDER.length; k += 1) {
      const [r, g, b] = LADDER[k];
      const d = (px[i] - r) ** 2 + (px[i + 1] - g) ** 2 + (px[i + 2] - b) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    const [r, g, b] = LADDER[best];
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  }
  ctx.putImageData(data, 0, 0);
  texture.image = canvas;
  texture.needsUpdate = true;
}

const KEPT_PLATES = new Set<string>([]);
const BLANK =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
/** Only a kept layer's plates are fetched: an unmounted plate is bytes on
 *  first load and nothing else. */
const URLS = [
  ...new Set(
    LAYERS.filter((layer) => KEPT_PLATES.has(layer.id)).flatMap((layer) =>
      layer.parts.map((part) => artUrl(part.plate))
    )
  )
];
const LOAD = URLS.length ? URLS : [BLANK];

interface Built {
  layerIndex: number;
  group: Group;
  meshes: Mesh[];
  materials: MeshBasicMaterial[];
}

/**
 * The seven cards. Each layer is a group holding one plate per screen of its
 * strip; the group slides up by the layer's parallax offset, and the plates
 * only ever move as one, so a layer cannot tear against itself.
 */
export function Layers({ aspect, host }: { aspect: number; host: RefObject<Group | null> }) {
  const textures = useLoader(TextureLoader, LOAD);
  const geometry = useMemo(() => new PlaneGeometry(1, 1), []);

  const built = useMemo<Built[]>(() => {
    const map = new Map(URLS.map((url, i) => [url, textures[i]]));
    for (const tex of map.values()) {
      posterise(tex);
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 4;
    }

    // The painted plates were a sunset sky and a daylight skyline: the night
    // register is geometry, so no plate ships in front of it.
    const KEPT = new Set<string>([]);
    return LAYERS.map((layer, layerIndex): Built | null => {
      if (!KEPT.has(layer.id)) return null;
      const card = CARDS.get(layer.id)!;
      const group = new Group();
      group.position.set(0, 0, -0.1 * (LAYERS.length - layer.order));
      const meshes: Mesh[] = [];
      const materials: MeshBasicMaterial[] = [];

      for (const part of layer.parts) {
        const height = 2 * part.screens;
        const width = cardWidth(aspect, part.screens);
        const material = new MeshBasicMaterial({
          map: map.get(artUrl(part.plate))!,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false
        });
        const mesh = new Mesh(geometry, material);
        mesh.scale.set(width, height, 1);
        mesh.position.set(0, card.bottom + part.from * 2 + part.screens, 0);
        mesh.renderOrder = layer.order;
        group.add(mesh);
        meshes.push(mesh);
        materials.push(material);
      }

      return { layerIndex, group, meshes, materials };
    }).filter((item): item is Built => item !== null);
  }, [textures, geometry, aspect]);

  useFrame(() => {
    for (const item of built) {
      const layer = LAYERS[item.layerIndex];
      // Pitching the lens moves every card by its own depth. The sky is the
      // anchor and never moves, so the horizon stays put and the nearer planes
      // rise against it: that is the whole point of pitching a multiplane.
      const tan = Math.tan(pitchAt(world.lagAlt[item.layerIndex]));
      item.group.position.y =
        offsetAt(layer, world.lagAlt[item.layerIndex]) + (item.group.position.z + 0.7) * tan;
      const op = opacityAt(layer, world.alt);
      const visible = op > 0.004;
      item.group.visible = visible;
      if (!visible) continue;
      for (const material of item.materials) material.opacity = op;
    }
  });

  return (
    <group
      ref={(node) => {
        host.current = node;
        world.layerRoot = node;
      }}
    >
      {built.map((item) => (
        <primitive key={item.layerIndex} object={item.group} />
      ))}
    </group>
  );
}
