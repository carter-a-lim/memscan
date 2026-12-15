import { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  Points,
  Vector3,
  type ShaderMaterial
} from "three";
import {
  BLOCKS,
  CARS_DESKTOP,
  CARS_MOBILE,
  CITY_HALF,
  HERO_STREET_LINE,
  isMobile,
  mulberry32,
  roadCenter
} from "./config";
import { onCreek } from "./city";
import { createShaderMaterial, setUniform } from "./uniforms";
import { TRAFFIC_FRAGMENT, TRAFFIC_VERTEX } from "./shaders";

const LIMIT = CITY_HALF + 16;

interface Car {
  axis: 0 | 1;
  line: number;
  lane: number;
  dir: 1 | -1;
  pos: number;
  speed: number;
}

function buildCars(count: number): Car[] {
  const rnd = mulberry32(0x7a11c);
  const lines: number[] = [];
  for (let i = -BLOCKS; i <= BLOCKS; i += 1) lines.push(roadCenter(i));
  const cars: Car[] = [];

  let guard = 0;
  while (cars.length < count && guard < count * 8) {
    guard += 1;
    const axis: 0 | 1 = rnd() < 0.5 ? 0 : 1;
    const line = lines[Math.floor(rnd() * lines.length)] ?? 3.5;
    if (axis === 1 && onCreek(line)) continue;
    if (axis === 0 && Math.abs(line - HERO_STREET_LINE) < 0.5) continue;
    const dir: 1 | -1 = rnd() < 0.5 ? 1 : -1;
    cars.push({
      axis,
      line,
      lane: dir * (axis === 0 ? 1.62 : -1.62),
      dir,
      pos: (rnd() - 0.5) * 2 * LIMIT,
      speed: 7 + rnd() * 13
    });
  }
  return cars;
}

export function Traffic() {
  const gl = useThree((state) => state.gl);

  const rig = useMemo(() => {
    const cars = buildCars(isMobile() ? CARS_MOBILE : CARS_DESKTOP);

    const body = new InstancedMesh(
      new BoxGeometry(1.05, 0.42, 2.3),
      new MeshStandardMaterial({
        color: 0x0b0712,
        roughness: 0.42,
        metalness: 0.6,
        emissive: 0x140613,
        emissiveIntensity: 1
      }),
      cars.length
    );
    body.name = "traffic-bodies";
    body.instanceMatrix.setUsage(DynamicDrawUsage);
    body.frustumCulled = false;

    const lightsGeometry = new BufferGeometry();
    const positions = new Float32Array(cars.length * 2 * 3);
    const colors = new Float32Array(cars.length * 2 * 3);

    for (let i = 0; i < cars.length; i += 1) {
      colors[i * 6 + 0] = 1;
      colors[i * 6 + 1] = 0.95;
      colors[i * 6 + 2] = 0.82;
      colors[i * 6 + 3] = 1;
      colors[i * 6 + 4] = 0.06;
      colors[i * 6 + 5] = 0.08;
    }

    lightsGeometry.setAttribute("position", new BufferAttribute(positions, 3));
    lightsGeometry.setAttribute("aColor", new BufferAttribute(colors, 3));

    const material = createShaderMaterial({
      name: "traffic-lights",
      vertexShader: TRAFFIC_VERTEX,
      fragmentShader: TRAFFIC_FRAGMENT,
      uniforms: {
        uDpr: { value: gl.getPixelRatio() }
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending
    });

    const lights = new Points(lightsGeometry, material);
    lights.name = "traffic-lights";
    lights.frustumCulled = false;

    return { cars, body, lights, lightsGeometry, material, dummy: new Object3D() };
  }, [gl]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const { cars, body, lightsGeometry, dummy } = rig;
    const positions = lightsGeometry.getAttribute("position") as BufferAttribute;
    const array = positions.array as Float32Array;

    for (let i = 0; i < cars.length; i += 1) {
      const car = cars[i];
      car.pos += car.dir * car.speed * dt;
      if (car.pos > LIMIT) car.pos -= LIMIT * 2;
      else if (car.pos < -LIMIT) car.pos += LIMIT * 2;

      const across = car.line + car.lane;
      const x = car.axis === 0 ? across : car.pos;
      const z = car.axis === 0 ? car.pos : across;

      dummy.position.set(x, 0.62, z);
      dummy.rotation.set(0, car.axis === 0 ? 0 : Math.PI / 2, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      body.setMatrixAt(i, dummy.matrix);

      const front = car.pos + car.dir * 1.32;
      const rear = car.pos - car.dir * 1.2;
      const fx = car.axis === 0 ? across : front;
      const fz = car.axis === 0 ? front : across;
      const rx = car.axis === 0 ? across : rear;
      const rz = car.axis === 0 ? rear : across;

      array[i * 6 + 0] = fx;
      array[i * 6 + 1] = 0.6;
      array[i * 6 + 2] = fz;
      array[i * 6 + 3] = rx;
      array[i * 6 + 4] = 0.6;
      array[i * 6 + 5] = rz;
    }

    body.instanceMatrix.needsUpdate = true;
    positions.needsUpdate = true;
    setUniform(rig.material, "uDpr", gl.getPixelRatio());
  });

  return (
    <>
      <primitive object={rig.body} />
      <primitive object={rig.lights} />
    </>
  );
}

void Vector3;
export type TrafficMaterial = ShaderMaterial;
