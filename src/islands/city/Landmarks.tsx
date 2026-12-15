import { useMemo } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  BufferAttribute,
  Color,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  ConeGeometry,
  InstancedMesh,
  SphereGeometry
} from "three";
import {
  CREEK_Z,
  END_Z,
  WINDOW_X,
  WINDOW_Y,
  roadCenter
} from "./config";
import { glowTexture, windowInteriorTexture } from "./textures";
import { sharedLamps } from "./lamps";


const unit = new BoxGeometry(1, 1, 1);

const DARK = new MeshBasicMaterial({ color: 0x06040c });
const WALL = new MeshBasicMaterial({ color: 0x0b0713 });
const STONE = new MeshBasicMaterial({ color: 0x6d4b2e });
const STONE_LIGHT = new MeshBasicMaterial({ color: 0x8a6136 });
const METAL = new MeshBasicMaterial({ color: 0x1a1220 });
const LENS = new MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false, side: DoubleSide });
const CAR_BODY = new MeshBasicMaterial({ color: 0x120c16 });
const CAR_GLASS = new MeshBasicMaterial({ color: 0x0a1216 });
const CAR_LAMP = new MeshBasicMaterial({ color: 0xfff0d4, toneMapped: false });
const CAR_TAIL = new MeshBasicMaterial({ color: 0xff2a3d, toneMapped: false });
const BRIDGE = new MeshBasicMaterial({ color: 0x0d0912 });
const HILL = new MeshBasicMaterial({ color: 0x050309, fog: false });

function box(
  material: MeshBasicMaterial,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0
) {
  const mesh = new Mesh(unit, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  return mesh;
}

/** Mission San Luis Obispo: nave, porch, bell tower, a lit arch. */
function mission() {
  const group = new Group();
  group.name = "mission";
  const cx = 40;
  const cz = -78;

  group.add(box(STONE, 15, 8.6, 26, cx, 4.3, cz));
  group.add(box(STONE_LIGHT, 16, 0.7, 27, cx, 8.9, cz));

  for (let i = 0; i < 5; i += 1) {
    group.add(box(STONE_LIGHT, 0.8, 3.6, 0.8, cx - 6.4 + i * 3.2, 1.8, cz + 14.4));
  }
  group.add(box(STONE_LIGHT, 15.4, 0.6, 3.2, cx, 3.9, cz + 14.4));

  group.add(box(STONE_LIGHT, 5.2, 17, 5.2, cx - 8.2, 8.5, cz + 12.2));
  group.add(box(STONE, 6.2, 1.1, 6.2, cx - 8.2, 17.6, cz + 12.2));
  const roof = new Mesh(new ConeGeometry(4.4, 3.6, 4), STONE);
  roof.position.set(cx - 8.2, 19.9, cz + 12.2);
  roof.rotation.y = Math.PI / 4;
  group.add(roof);

  const arch = new Mesh(
    new PlaneGeometry(2.1, 3.6),
    new MeshBasicMaterial({ color: 0xff9a3d, toneMapped: true, side: DoubleSide })
  );
  arch.position.set(cx - 8.2, 12.4, cz + 14.8);
  group.add(arch);

  return group;
}

/** The railroad trestle, running along a street west of downtown. */
function trestle() {
  const group = new Group();
  group.name = "trestle";
  const x = -62.5;
  const deckY = 9.4;
  const segments: Array<[number, number]> = [];
  for (let z = -250; z <= 250; z += 26) segments.push([x, z]);

  const deck = new InstancedMesh(new BoxGeometry(5.4, 1.3, 26), METAL, segments.length);
  const pier = new InstancedMesh(new BoxGeometry(1.7, deckY, 1.7), METAL, segments.length);
  const dummy = new Object3D();

  segments.forEach(([px, pz], i) => {
    dummy.position.set(px, deckY, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    deck.setMatrixAt(i, dummy.matrix);

    dummy.position.set(px, deckY / 2, pz - 11);
    dummy.updateMatrix();
    pier.setMatrixAt(i, dummy.matrix);
  });
  deck.instanceMatrix.needsUpdate = true;
  pier.instanceMatrix.needsUpdate = true;
  deck.frustumCulled = false;
  pier.frustumCulled = false;
  group.add(deck, pier);

  const lights: number[] = [];
  for (let z = -250; z <= 250; z += 78) lights.push(x, deckY + 1, z);
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(lights), 3));
  const points = new Points(
    geo,
    new PointsMaterial({
      color: 0xff9a3d,
      size: 1.6,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false
    })
  );
  group.add(points);

  return group;
}

/** Low creek bridges on the cross streets. */
function creekBridges() {
  const spans: number[] = [];
  for (let i = -6; i <= 6; i += 1) spans.push(roadCenter(i));
  const group = new Group();
  const deck = new InstancedMesh(new BoxGeometry(8.6, 0.45, 9.2), BRIDGE, spans.length);
  const rail = new InstancedMesh(new BoxGeometry(0.12, 0.9, 9.2), METAL, spans.length * 2);
  const dummy = new Object3D();

  spans.forEach((x, i) => {
    dummy.position.set(x, 0.22, CREEK_Z);
    dummy.updateMatrix();
    deck.setMatrixAt(i, dummy.matrix);

    for (const side of [-1, 1]) {
      dummy.position.set(x + side * 4.2, 0.85, CREEK_Z);
      dummy.updateMatrix();
      rail.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), dummy.matrix);
    }
  });
  deck.instanceMatrix.needsUpdate = true;
  rail.instanceMatrix.needsUpdate = true;
  deck.frustumCulled = false;
  rail.frustumCulled = false;
  group.add(deck, rail);
  return group;
}

/** Hills at the edge of town: the negative space the skyline needs. */
function hills() {
  const group = new Group();
  const geo = new SphereGeometry(1, 20, 10);
  const ridges: Array<[number, number, number, number, number]> = [
    [0, 980, 520, 120, 180],
    [340, 900, 400, 104, 160],
    [-380, 920, 440, 110, 170],
    [900, 140, 380, 92, 260],
    [-900, 60, 420, 98, 250],
    [180, -960, 480, 112, 180],
    [-280, -900, 420, 100, 160]
  ];
  for (const [x, z, w, h, d] of ridges) {
    const ridge = new Mesh(geo, HILL);
    ridge.position.set(x, -h * 0.55, z);
    ridge.scale.set(w, h, d);
    group.add(ridge);
  }
  return group;
}

/** Street lamps: a tapered pole, an arm and a cone head so the pool has a source. */
function lamps() {
  const group = new Group();
  const spots = sharedLamps();

  const poleGeo = new CylinderGeometry(0.032, 0.075, 7.2, 7, 1, false);
  const armGeo = new BoxGeometry(0.85, 0.05, 0.05);
  const headGeo = new CylinderGeometry(0.27, 0.31, 0.16, 10);
  const lensGeo = new CircleGeometry(0.25, 12);

  const poles = new InstancedMesh(poleGeo, METAL, spots.length);
  const arms = new InstancedMesh(armGeo, METAL, spots.length);
  const heads = new InstancedMesh(headGeo, METAL, spots.length);
  const lenses = new InstancedMesh(lensGeo, LENS, spots.length);

  const dummy = new Object3D();
  const colors = new Float32Array(spots.length * 3);
  const positions = new Float32Array(spots.length * 3);

  spots.forEach((lamp, i) => {
    dummy.rotation.set(0, 0, 0);
    dummy.position.set(lamp.x, 3.6, lamp.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lamp.x, 7.16, lamp.z);
    dummy.updateMatrix();
    arms.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lamp.x, 7.0, lamp.z);
    dummy.updateMatrix();
    heads.setMatrixAt(i, dummy.matrix);

    // The lens faces down: a circle rotated to lie flat under the housing.
    dummy.position.set(lamp.x, 6.89, lamp.z);
    dummy.rotation.set(Math.PI / 2, 0, 0);
    dummy.updateMatrix();
    lenses.setMatrixAt(i, dummy.matrix);

    positions[i * 3 + 0] = lamp.x;
    positions[i * 3 + 1] = 6.78;
    positions[i * 3 + 2] = lamp.z;
    colors[i * 3 + 0] = lamp.color.r;
    colors[i * 3 + 1] = lamp.color.g;
    colors[i * 3 + 2] = lamp.color.b;
  });

  for (const mesh of [poles, arms, heads, lenses]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  const glowGeo = new BufferGeometry();
  glowGeo.setAttribute("position", new BufferAttribute(positions, 3));
  glowGeo.setAttribute("color", new BufferAttribute(colors, 3));
  const glow = new Points(
    glowGeo,
    new PointsMaterial({
      size: 0.62,
      map: glowTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
      sizeAttenuation: true
    })
  );
  glow.frustumCulled = false;
  group.add(glow);

  return group;
}

/** One car at the kerb by the landing, lights on, so the street is alive. */
function parkedCar() {
  const group = new Group();
  group.name = "parked-car";
  const x = 3.95;
  const z = -17.5;

  // 1.45 m tall, 1.8 m wide, tapered: a sill, a body and a roof.
  group.add(box(CAR_BODY, 1.8, 0.34, 4.1, x, 0.34, z));
  group.add(box(CAR_BODY, 1.86, 0.3, 4.2, x, 0.62, z));
  group.add(box(CAR_GLASS, 1.58, 0.46, 2.15, x, 0.98, z - 0.15));
  group.add(box(CAR_BODY, 1.5, 0.12, 2.0, x, 1.27, z - 0.15));
  group.add(box(CAR_BODY, 1.7, 0.16, 0.5, x, 0.72, z + 2.0));
  group.add(box(CAR_BODY, 1.7, 0.16, 0.5, x, 0.72, z - 2.0));

  // Head and tail lights as strips, each with a glow so it carries at street
  // level instead of disappearing into the body.
  const lamp = (px: number, py: number, pz: number, color: number, w: number) => {
    group.add(box(CAR_LAMP, w, 0.13, 0.07, px, py, pz));
    const halo = new Mesh(
      new PlaneGeometry(0.9, 0.5),
      new MeshBasicMaterial({
        map: glowTexture(),
        color,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false
      })
    );
    halo.position.set(px, py, pz + 0.06);
    group.add(halo);
  };
  lamp(x - 0.55, 0.74, z + 2.12, 0xfff0d4, 0.46);
  lamp(x + 0.55, 0.74, z + 2.12, 0xfff0d4, 0.46);
  lamp(x - 0.55, 0.76, z - 2.12, 0xff2233, 0.42);
  lamp(x + 0.55, 0.76, z - 2.12, 0xff2233, 0.42);

  // A short cone of light on the asphalt ahead of the car.
  const beam = new Mesh(
    new PlaneGeometry(2.6, 7.2),
    new MeshBasicMaterial({
      map: glowTexture(),
      color: 0xffd9a8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false
    })
  );
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(x, 0.035, z + 5.6);
  beam.scale.set(1, 1, 1.3);
  group.add(beam);

  const pool = new Mesh(
    new PlaneGeometry(2.4, 3.4),
    new MeshBasicMaterial({
      map: glowTexture(),
      color: 0xff4a5c,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false
    })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(x, 0.04, z - 2.9);
  group.add(pool);

  return group;
}

/** The lit window the descent lands on: wall, frame, room, spill. */
function litWindow() {
  const group = new Group();
  group.name = "window";

  const { texture } = windowInteriorTexture();
  // Pushed past 1.0 so the interior is the one hot thing in the frame and the
  // bloom and the rays both have an anchor to work from.
  const glass = new Mesh(
    new PlaneGeometry(7.2, 4.3),
    new MeshBasicMaterial({ map: texture, color: new Color(1.55, 1.42, 1.3), toneMapped: false })
  );
  glass.position.set(WINDOW_X, WINDOW_Y, END_Z + 0.06);
  group.add(glass);

  const frame = new Group();
  frame.add(box(WALL, 7.6, 0.18, 0.22, WINDOW_X, WINDOW_Y + 2.24, END_Z + 0.08));
  frame.add(box(WALL, 7.6, 0.18, 0.22, WINDOW_X, WINDOW_Y - 2.24, END_Z + 0.08));
  frame.add(box(WALL, 0.18, 4.6, 0.22, WINDOW_X - 3.7, WINDOW_Y, END_Z + 0.08));
  frame.add(box(WALL, 0.18, 4.6, 0.22, WINDOW_X + 3.7, WINDOW_Y, END_Z + 0.08));
  frame.add(box(WALL, 0.09, 4.3, 0.13, WINDOW_X, WINDOW_Y, END_Z + 0.09));
  frame.add(box(WALL, 7.2, 0.09, 0.13, WINDOW_X, WINDOW_Y, END_Z + 0.09));
  frame.add(box(WALL, 8, 0.24, 0.55, WINDOW_X, WINDOW_Y - 2.38, END_Z + 0.2));
  group.add(frame);

  const spill = new Mesh(
    new PlaneGeometry(4.5, 5.5),
    new MeshBasicMaterial({
      map: glowTexture(),
      color: 0xffb066,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false
    })
  );
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(WINDOW_X, 0.03, END_Z + 3.2);
  group.add(spill);

  const halo = new Mesh(
    new PlaneGeometry(16, 13),
    new MeshBasicMaterial({
      map: glowTexture(),
      color: 0xffa458,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false
    })
  );
  halo.position.set(WINDOW_X, WINDOW_Y + 0.4, END_Z + 0.05);
  group.add(halo);

  // A wide, very faint warm field behind the end of the block, so the god-ray
  // march has a source and the roofline silhouettes against it.
  const field = new Mesh(
    new PlaneGeometry(120, 70),
    new MeshBasicMaterial({
      map: glowTexture(),
      color: 0xff9a3d,
      transparent: true,
      opacity: 0.075,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false
    })
  );
  field.position.set(WINDOW_X + 4, 22, END_Z - 26);
  group.add(field);

  return group;
}

export function Landmarks() {
  const group = useMemo(() => {
    const root = new Group();
    root.name = "landmarks";
    root.add(mission(), trestle(), creekBridges(), hills(), lamps(), litWindow(), parkedCar());
    return root;
  }, []);

  return <primitive object={group} />;
}
