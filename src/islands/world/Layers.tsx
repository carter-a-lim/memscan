import { useMemo, useRef, type RefObject } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { Group, MeshBasicMaterial, Mesh, PlaneGeometry, SRGBColorSpace, TextureLoader } from "three";
import { withBase } from "../../lib/url";
import { LAYERS, pitchAt } from "./manifest";
import { CARDS, cardWidth, offsetAt, opacityAt } from "./cards";
import { world } from "./state";

export const artUrl = (plate: string) => `${withBase("/art")}/${plate}.webp`;

const URLS = [...new Set(LAYERS.flatMap((layer) => layer.parts.map((part) => artUrl(part.plate))))];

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
  const textures = useLoader(TextureLoader, URLS);
  const geometry = useMemo(() => new PlaneGeometry(1, 1), []);

  const built = useMemo<Built[]>(() => {
    const map = new Map(URLS.map((url, i) => [url, textures[i]]));
    for (const tex of map.values()) {
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 4;
    }

    return LAYERS.map((layer, layerIndex) => {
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
    });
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
