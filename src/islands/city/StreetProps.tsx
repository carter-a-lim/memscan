import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useMemo } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3
} from "three";
import { END_Z, STREET_X, WINDOW_X, WINDOW_Y, WINDOW_Z } from "./config";
import { sharedLamps } from "./lamps";
import { glowTexture, posterTexture } from "./textures";

const dummy = new Object3D();

/** One material per surface type: every extra material is a shader compile. */
const METAL = new MeshStandardMaterial({ color: 0x14121c, roughness: 0.7, metalness: 0.4 });
const SHELL = new MeshStandardMaterial({ color: 0x2b2634, roughness: 0.78, metalness: 0.32 });
const DARK = new MeshStandardMaterial({ color: 0x0d0b12, roughness: 0.9 });

/** Bake a list of transformed geometries into one mesh. */
function baked(geometries: BoxGeometry[], material: MeshStandardMaterial) {
  const merged = mergeGeometries(geometries, false);
  geometries.forEach((geometry) => geometry.dispose());
  return new Mesh(merged ?? geometries[0], material);
}

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number) {
  const geometry = new BoxGeometry(w, h, d);
  geometry.translate(x, y, z);
  return geometry;
}

/**
 * The descent lands the camera at about (1.2, 3.6, -4) looking down the block,
 * so the only visible pavement is from roughly six metres out. Everything here
 * is placed against that, not against the scroll origin.
 */
const LANDING_Z = -4;

function propZ(aheadOfCamera: number) {
  return LANDING_Z - aheadOfCamera;
}

/**
 * The landing block, dressed. Contacts so nothing floats, clutter so the
 * pavement is a place, and one silhouette between the camera and the light.
 */

function decal(x: number, z: number, size: number, color: number, opacity: number) {
  const mesh = new Mesh(
    new PlaneGeometry(size, size),
    new MeshBasicMaterial({
      map: glowTexture(),
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.012, z);
  return mesh;
}

function bollards() {
  const spots: Array<[number, number]> = [];
  for (let z = propZ(5.5); z > -24; z -= 3.4) {
    spots.push([3.15, z]);
    spots.push([-3.15, z]);
  }
  const metal = new MeshStandardMaterial({ color: 0x14121c, roughness: 0.7, metalness: 0.4 });
  const mesh = new InstancedMesh(new CylinderGeometry(0.055, 0.075, 0.92, 8), metal, spots.length);
  const caps = new InstancedMesh(
    new CircleGeometry(0.052, 8),
    new MeshBasicMaterial({ color: 0x6a5a3a, toneMapped: false }),
    spots.length
  );
  spots.forEach(([x, z], i) => {
    dummy.rotation.set(0, 0, 0);
    dummy.position.set(x, 0.46, z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 0.925, z);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.updateMatrix();
    caps.setMatrixAt(i, dummy.matrix);
  });
  return [mesh, caps] as const;
}

function cables() {
  const group = new Group();
  const material = new MeshBasicMaterial({ color: 0x0a0810 });
  for (let i = 0; i < 5; i += 1) {
    const z = propZ(6.5 + i * 4.4);
    const y = 7.6 - i * 0.15;
    const sag = 0.55 + (i % 3) * 0.18;
    const curve = new CatmullRomCurve3([
      new Vector3(-8.4, y + 0.5, z),
      new Vector3(-2.0, y - sag, z + 0.1),
      new Vector3(2.0, y - sag * 0.85, z - 0.1),
      new Vector3(8.4, y + 0.6, z)
    ]);
    group.add(new Mesh(new TubeGeometry(curve, 18, 0.022, 4, false), material));
  }
  return group;
}

function ducts() {
  const group = new Group();
  const shell = new MeshStandardMaterial({ color: 0x2b2634, roughness: 0.78, metalness: 0.32 });
  const grille = new MeshStandardMaterial({ color: 0x0d0b12, roughness: 0.9 });
  // On the end block's face, the one wall the landing actually looks at.
  const wall = END_Z + 0.14;
  const units: Array<[number, number, number]> = [
    [2.4, 6.6, 1.1],
    [4.6, 8.4, 0.8],
    [12.6, 5.6, 0.95]
  ];
  for (const [x, y, size] of units) {
    const body = new Mesh(new BoxGeometry(size, size * 0.66, 0.26), shell);
    body.position.set(x, y, wall);
    group.add(body);
    const face = new Mesh(new PlaneGeometry(size * 0.84, size * 0.5), grille);
    face.position.set(x, y, wall + 0.14);
    group.add(face);
    for (let i = 0; i < 4; i += 1) {
      const louvre = new Mesh(new BoxGeometry(size * 0.8, 0.03, 0.03), grille);
      louvre.position.set(x, y - size * 0.2 + i * size * 0.13, wall + 0.15);
      group.add(louvre);
    }
  }
  return group;
}

function shutter() {
  const group = new Group();
  const slat = new MeshStandardMaterial({ color: 0x191622, roughness: 0.72, metalness: 0.38 });
  const z = END_Z + 0.16;
  const x = 2.6;
  for (let i = 0; i < 6; i += 1) {
    const bar = new Mesh(new BoxGeometry(3.2, 0.19, 0.1), slat);
    bar.position.set(x, 2.5 + i * 0.2, z);
    group.add(bar);
  }
  const strip = new Mesh(
    new PlaneGeometry(3.1, 0.1),
    new MeshBasicMaterial({ color: 0x7a6a54, toneMapped: false })
  );
  strip.position.set(x, 1.58, z + 0.06);
  group.add(strip);
  group.add(decal(x, END_Z + 2.4, 4.6, 0xffc98a, 0.14));
  return group;
}

function posters() {
  const group = new Group();
  const { texture } = posterTexture();
  const z = END_Z + 0.12;
  const spots: Array<[number, number, number]> = [
    [0.4, 2.5, 0.85],
    [1.1, 3.4, 0.55],
    [14.6, 2.6, 0.75],
    [15.4, 3.3, 0.5]
  ];
  spots.forEach(([x, y, w], i) => {
    const plane = new Mesh(
      new PlaneGeometry(w, w * 1.35),
      // Paper reads by ambient only; a lit material here went black on a dark wall.
      new MeshBasicMaterial({ map: texture, color: 0x8d8472, transparent: true })
    );
    plane.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.035;
    plane.position.set(x, y, z);
    group.add(plane);
  });
  return group;
}

function litter() {
  const count = 26;
  const mesh = new InstancedMesh(
    new BoxGeometry(0.09, 0.035, 0.13),
    new MeshStandardMaterial({ color: 0x2a2630, roughness: 1 }),
    count
  );
  for (let i = 0; i < count; i += 1) {
    const side = i % 2 === 0 ? 1 : -1;
    dummy.position.set(side * (2.7 + ((i * 13) % 10) / 14), 0.02, propZ(5.2 + ((i * 37) % 200) / 10));
    dummy.rotation.set(0, ((i * 71) % 100) / 32, ((i * 29) % 10) / 50 - 0.1);
    dummy.scale.setScalar(0.6 + ((i * 17) % 10) / 10);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  return mesh;
}

/** The foreground silhouette: a bicycle parked against the kerb, 2.6 m out. */
function bicycle() {
  const group = new Group();
  const frame = new MeshStandardMaterial({ color: 0x0b0910, roughness: 0.52, metalness: 0.55 });
  const tyre = new MeshStandardMaterial({ color: 0x07060a, roughness: 0.9 });

  const wheel = (x: number) => {
    const rim = new Mesh(new TorusGeometry(0.33, 0.022, 6, 20), tyre);
    rim.position.set(x, 0.33, 0);
    const disc = new Mesh(
      new CircleGeometry(0.31, 14),
      new MeshBasicMaterial({ color: 0x131019, transparent: true, opacity: 0.55, side: DoubleSide })
    );
    disc.position.set(x, 0.33, 0);
    return [rim, disc] as const;
  };

  const [rear, rearFace] = wheel(-0.52);
  const [front, frontFace] = wheel(0.52);
  group.add(rear, rearFace, front, frontFace);

  const tube = (a: Vector3, b: Vector3, r = 0.022) => {
    const dir = new Vector3().subVectors(b, a);
    const mesh = new Mesh(new CylinderGeometry(r, r, dir.length(), 6), frame);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
    return mesh;
  };

  const bottom = new Vector3(-0.02, 0.28, 0);
  const seatTop = new Vector3(-0.2, 0.78, 0);
  const head = new Vector3(0.44, 0.76, 0);
  group.add(tube(bottom, seatTop));
  group.add(tube(bottom, head));
  group.add(tube(seatTop, head));
  group.add(tube(seatTop, new Vector3(-0.52, 0.33, 0)));
  group.add(tube(bottom, new Vector3(-0.52, 0.33, 0)));
  group.add(tube(head, new Vector3(0.52, 0.33, 0)));
  group.add(tube(head, new Vector3(0.42, 0.92, 0)));

  const bar = new Mesh(new CylinderGeometry(0.016, 0.016, 0.42, 6), frame);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0.42, 0.93, 0);
  group.add(bar);

  const saddle = new Mesh(new BoxGeometry(0.24, 0.045, 0.1), frame);
  saddle.position.set(-0.22, 0.82, 0);
  group.add(saddle);

  group.position.set(STREET_X + 1.6, 0, propZ(6.4));
  group.rotation.y = 0.22;
  group.rotation.z = 0.05;
  group.scale.setScalar(1.05);
  return group;
}

export function StreetProps() {
  const group = useMemo(() => {
    const root = new Group();
    root.name = "props";

    for (const lamp of sharedLamps()) {
      if (Math.abs(lamp.x) > 9 || lamp.z > LANDING_Z - 2 || lamp.z < -26) continue;
      root.add(decal(lamp.x, lamp.z, 7.5, 0xffa860, 0.13));
    }
    root.add(decal(STREET_X + 1.6, propZ(6.4), 3.2, 0x8a7a6a, 0.12));

    // The light the foreground silhouette stands against: a warm patch of
    // asphalt just beyond the bicycle, so it reads as a shape, not a smudge.
    root.add(decal(STREET_X + 1.9, propZ(9.6), 10.0, 0xffb066, 0.26));

    // A wash on the end block's face, so the shutter, the vents and the posters
    // have a wall to sit on instead of reading as shapes in the dark.
    const face = new Mesh(
      new PlaneGeometry(44, 15),
      new MeshBasicMaterial({
        map: glowTexture(),
        color: 0x6b4a63,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false
      })
    );
    face.position.set(WINDOW_X - 1.5, 5.4, END_Z + 0.05);
    root.add(face);
    root.add(decal(STREET_X + 4.2, propZ(13.2), 8.0, 0xffa860, 0.1));

    // A long warm reflection off the wet asphalt under the window: the light
    // has to land on the street, not stop at the glass.
    const streak = new Mesh(
      new PlaneGeometry(2.6, 17),
      new MeshBasicMaterial({
        map: glowTexture(),
        color: 0xffb066,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false
      })
    );
    streak.rotation.x = -Math.PI / 2;
    streak.rotation.z = 0.06;
    streak.position.set(WINDOW_X - 0.6, 0.014, WINDOW_Z + 8.4);
    root.add(streak);

    // Standing water: three puddles with a cool sheen, so the pavement breaks.
    const puddles: Array<[number, number, number, number]> = [
      [0.4, propZ(6.0), 3.4, 0xb9c8ff],
      [-1.6, propZ(9.4), 2.6, 0x9fb4ff],
      [2.4, propZ(12.6), 4.2, 0xffc8a0]
    ];
    for (const [x, z, size, tint] of puddles) {
      const puddle = new Mesh(
        new PlaneGeometry(size, size * 0.62),
        new MeshBasicMaterial({
          map: glowTexture(),
          color: tint,
          transparent: true,
          opacity: 0.1,
          depthWrite: false,
          blending: AdditiveBlending,
          toneMapped: false
        })
      );
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(x, 0.011, z);
      root.add(puddle);
    }

    // Street furniture the bottom third of the frame was missing: a drain at
    // the kerb, lane arrows, tyre polish and the wet joints between slabs.
    const grate = new Mesh(new BoxGeometry(0.62, 0.06, 0.42), DARK);
    grate.position.set(2.9, 0.04, propZ(7.6));
    root.add(grate);
    const bars: BoxGeometry[] = [];
    for (let i = 0; i < 6; i += 1) {
      bars.push(boxAt(0.6, 0.012, 0.03, 2.9, 0.075, propZ(7.6) - 0.17 + i * 0.068));
    }
    root.add(baked(bars, METAL));

    const paint = new MeshBasicMaterial({ color: 0xd8d2c4, transparent: true, opacity: 0.35, toneMapped: false });
    const arrow = (x: number, z: number) => {
      const group = new Group();
      const shaft = new Mesh(new PlaneGeometry(0.22, 1.9), paint);
      shaft.rotation.x = -Math.PI / 2;
      shaft.position.set(x, 0.016, z);
      group.add(shaft);
      const head = new Mesh(new PlaneGeometry(0.5, 0.5), paint);
      head.rotation.x = -Math.PI / 2;
      head.rotation.z = Math.PI / 4;
      head.position.set(x, 0.016, z - 1.1);
      group.add(head);
      return group;
    };
    root.add(arrow(0.6, propZ(9.4)));
    root.add(arrow(0.6, propZ(16.2)));

    // Tyre polish: two long, very faint specular bands where the wheels run.
    for (const offset of [-1.5, 1.5]) {
      const band = new Mesh(
        new PlaneGeometry(1.1, 26),
        new MeshBasicMaterial({
          map: glowTexture(),
          color: 0xa9b6d8,
          transparent: true,
          opacity: 0.05,
          depthWrite: false,
          blending: AdditiveBlending,
          toneMapped: false
        })
      );
      band.rotation.x = -Math.PI / 2;
      band.position.set(offset, 0.013, propZ(14));
      root.add(band);
    }

    const [bollardMesh, bollardCaps] = bollards();
    root.add(bollardMesh, bollardCaps);
    root.add(cables());
    root.add(ducts());
    root.add(shutter());
    root.add(posters());
    root.add(litter());
    root.add(bicycle());
    return root;
  }, []);

  return <primitive object={group} />;
}
