/**
 * The hero-model preview: the site's frame, its light and its post pass,
 * pointed at the GLBs in public/models.
 *
 * This is deliberately NOT the site. It imports the site's own mass shader and
 * pulls the post-pass and sky GLSL out of Post.tsx / SkyDome.tsx as raw text,
 * so the register here cannot drift from the register there without failing
 * loudly (a missing shader throws at boot). What it adds is a camera rig that
 * can hold a landmark still, and a filler field standing in for the procedural
 * city so a hero has its scale hierarchy around it.
 *
 * Shots (query string):
 *   ?shot=orbit                 the whole set at the orbit station, 2000 m
 *   ?shot=district              the whole set at the 380 m station
 *   ?shot=read&slug=hero-mems   one hero at the 380 station's lens and pitch,
 *                               far enough back to read as a building
 *   ?shot=detail&slug=hero-mems the same camera, closer, to inspect the model
 *
 * Everything is deterministic: fixed seeds, fixed camera, one rendered frame.
 */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { LIGHT_WORLD, isMassMaterial, massMaterial } from "../src/islands/world/toon.ts";
import { RAMP, NEON, VALUES, ALT_SCALE, pitchAt } from "../src/islands/world/manifest.ts";
import postSrc from "../src/islands/world/Post.tsx?raw";
import skySrc from "../src/islands/world/SkyDome.tsx?raw";

const W = 1440;
const H = 900;

const glslOf = (src: string, pattern: RegExp): string => {
  const m = pattern.exec(src);
  if (!m) throw new Error("preview: shader source moved — cannot extract GLSL");
  return m[1];
};

// The post pass and the night sky, taken from the site verbatim.
const POST_VERTEX = glslOf(postSrc, /const VERTEX = \/\* glsl \*\/ `([\s\S]*?)`;/);
const POST_FRAGMENT = glslOf(postSrc, /const FRAGMENT = \/\* glsl \*\/ `([\s\S]*?)`;/);
const SKY_FRAGMENT = glslOf(skySrc, /fragmentShader: \/\* glsl \*\/ `([\s\S]*?)`/);

interface Hero {
  slug: string;
  name: string;
  h: number;
  /** Where it stands in the district shot, metres. */
  at: [number, number];
}

const HEROES: Hero[] = [
  { slug: "hero-mems", name: "MEMS", h: 600, at: [10, -660] },
  { slug: "hero-vocaview", name: "VOCAVIEW", h: 420, at: [-310, -700] },
  { slug: "hero-vora", name: "VORA", h: 380, at: [340, -690] },
  { slug: "hero-offmenu", name: "OFFMENU", h: 300, at: [-540, -770] },
  { slug: "hero-campuscompass", name: "CAMPUSCOMPASS", h: 240, at: [540, -780] }
];

const params = new URLSearchParams(location.search);
const SHOT = params.get("shot") ?? "district";
const WITH_HEROES = params.get("heroes") !== "0";
const SHARED_MASS = params.get("shared") === "1";
const SLUG = params.get("slug") ?? "hero-mems";
const hero = HEROES.find((h) => h.slug === SLUG) ?? HEROES[0];

const hud = document.getElementById("hud")!;

/** The frame's own arithmetic, read off the site rather than retyped. */
const stationAlt = SHOT === "orbit" ? 2000 : SHOT === "near" ? 47 : 380;
const lateral = (alt: number) => 9 * Math.min(1, Math.max(0, (alt - 60) / 340));
const pitch = pitchAt(stationAlt);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, stencil: false, depth: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.setClearColor(0x000000, 1);
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 16000);

// -- sky --------------------------------------------------------------------
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(6000, 48, 32),
  new THREE.ShaderMaterial({
    uniforms: {
      uS0: { value: new THREE.Color(RAMP.S0.base) },
      uS1: { value: new THREE.Color(RAMP.S1.base) },
      uS2: { value: new THREE.Color(RAMP.S2.base) },
      uSodium: { value: new THREE.Color(NEON.sodium) }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false
  })
);
sky.renderOrder = -10;
sky.frustumCulled = false;
scene.add(sky);

// -- ground -----------------------------------------------------------------
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(18000, 18000),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(RAMP.K0.base), toneMapped: false, side: THREE.DoubleSide, fog: true })
);
ground.rotation.x = -Math.PI / 2;
ground.position.set(0, 0, -1800);
// A station shot renders the ground the way the site does — hidden from the
// normal/depth pass, so "sky above" means what it means there. A landmark shot
// cannot: the ground is the backdrop, and a haze threshold draws a neon band of
// it across the frame. See the uHaze note in the post setup.
ground.userData.ndKeep = SHOT !== "orbit" && SHOT !== "district" && SHOT !== "compare";
scene.add(ground);

// -- mass slots --------------------------------------------------------------
const MASS = {
  L3: massMaterial("rust"),
  L4: massMaterial("violet")
} as const;
const LIT = new THREE.MeshBasicMaterial({ color: new THREE.Color(NEON.sodium), toneMapped: false });
const RED = new THREE.MeshBasicMaterial({ color: new THREE.Color(NEON.magenta), toneMapped: false });

// -- filler city ------------------------------------------------------------
/** The site's own plan, reduced: 56 m rows, blocks 34-62 deep, no hero inside. */
function seedRnd(n: number) {
  let s = n;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const FILLER_MAX = 74; // the field the heroes are meant to tower over

function addFiller(root: THREE.Group, skip: Array<[number, number]>, clearFrom = 0) {
  const rnd = seedRnd(4242);
  const geom = new THREE.BoxGeometry(1, 1, 1);
  // Blocks.tsx culls a mass at fog.near + 0.8 * (fog.far - fog.near), so the
  // station frames have a far edge at 704 units. The preview has to cull there
  // too, or it shows blocks the site would have hidden — and, worse, shows them
  // to the post pass as "haze above", which rims a whole field of them cyan.
  const siteCull = (alt: number) => (alt === 2000 ? 400 + 0.8 * 500 : 320 + 0.8 * 480);
  const near = stationAlt === 2000 ? siteCull(2000) : SHOT === "orbit" || SHOT === "district" || SHOT === "compare" ? siteCull(380) : 1500;
  for (let cz = 0; cz < 34; cz += 1) {
    for (let cx = 0; cx < 17; cx += 1) {
      const bx = (cx - 8) * 56 + (rnd() - 0.5) * 10;
      const bz = 40 - cz * 56 + (rnd() - 0.5) * 8;
      if (-bz > near) continue;
      if (clearFrom > 0 && Math.hypot(bx, bz) < clearFrom) continue;
      let blocked = false;
      for (const [sx, sz] of skip) {
        if (Math.hypot(bx - sx, bz - sz) < 78) blocked = true;
      }
      if (blocked) continue;
        const fam = rnd() < 0.5 ? "rust" : "violet";
      const parts = 2 + Math.floor(rnd() * 2);
      const total = 20 + rnd() * (FILLER_MAX - 20);
      let yTop = 0;
      let wPrev = 0;
      for (let p = 0; p < parts; p += 1) {
        const w = p === 0 ? 32 + rnd() * 20 : Math.max(6, wPrev * (0.55 + rnd() * 0.3));
        const d = p === 0 ? 34 + rnd() * 26 : Math.max(w * 0.8, wPrev * 0.8);
        const hh = Math.max(4, (total / parts) * (0.7 + rnd() * 0.6));
        const mesh = new THREE.Mesh(geom, SHARED_MASS ? (fam === "rust" ? MASS.L3 : MASS.L4) : massMaterial(fam));
        mesh.position.set(bx + (p ? (rnd() - 0.5) * 6 : 0), yTop + hh / 2, bz + (p ? (rnd() - 0.5) * 6 : 0));
        mesh.scale.set(w, hh, d);
        root.add(mesh);
        yTop += hh;
        wPrev = w;
      }
    }
  }
}

// -- the scene per shot ------------------------------------------------------
const heroRoot = new THREE.Group();
scene.add(heroRoot);

const loader = new GLTFLoader();
const load = (url: string) =>
  new Promise<THREE.Group>((resolve, reject) => {
    loader.load(url, (g) => resolve(g.scene), undefined, reject);
  });

/**
 * A diagnostic material: the same mass shader with its two lattice thresholds
 * written to the frame instead of a colour (R = bayPxY/9, G = bayPxX/9,
 * B = world normal Y). Used to answer "why has that face no windows" with a
 * measurement rather than a theory.
 */
function latticeProbe(base: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const probe = base.clone();
  const marker = "      if (bayPxY >= 3.0) {";
  if (!probe.fragmentShader.includes(marker)) throw new Error("preview: lattice probe marker moved");
  probe.fragmentShader = probe.fragmentShader.replace(
    marker,
    "      if (true) { gl_FragColor = vec4(fract(bayPxY / 9.0), fract(bayPxX / 9.0), abs(vWorldN.y), 1.0); return; }\n" + marker
  );
  return probe;
}

function dressMaterials(root: THREE.Object3D) {
  const dbgOn = params.get("dbg") === "lattice";
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material)?.name ?? "";
    // One mass material PER MESH, not the shared pair. massMaterial's
    // per-object uniforms (the contact AO band and the parapet cap) are read
    // off the object's own bounding box in onBeforeRender; share one instance
    // across many objects and the last draw wins for all of them, which paints
    // a whole tower as one parapet cap. The filler city keeps the shared pair
    // on purpose, because that is what the site itself does.
    // Hero slots mount with the procedural lattice OFF (the integration
    // contract): the model carries its own wall. ?facade=1 shows the lattice
    // version, which is how a filler mass is dressed.
    const noLattice = params.get("facade") !== "1";
    if (name.startsWith("L3")) mesh.material = dbgOn ? latticeProbe(MASS.L3) : massMaterial("rust", { facade: !noLattice });
    else if (name.startsWith("L4")) mesh.material = dbgOn ? latticeProbe(MASS.L4) : massMaterial("violet", { facade: !noLattice });
    else if (name.startsWith("LIT")) mesh.material = LIT;
    else if (name.startsWith("RED")) mesh.material = RED;
    else mesh.material = massMaterial("violet");
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  });
}

/**
 * A landmark still: the 380 m station's lens and pitch, backed off until the
 * slice of tower in question reads. `frac` is the share of the frame height
 * the slice takes; the camera sits just above the slice's top so the crown is
 * never cut and the roofline is still seen from above, as the station sees it.
 */
function frameSpan(topZ: number, bottomZ: number, frac: number) {
  const c = topZ + 0.30 * (topZ - bottomZ);
  const target = frac * 50;
  const span = (d: number) => ((Math.atan(c / d) - Math.atan((c - topZ) / d)) * 180) / Math.PI;
  let lo = (topZ - bottomZ) * 0.35;
  let hi = (topZ - bottomZ) * 14;
  for (let i = 0; i < 70; i += 1) {
    const mid = (lo + hi) / 2;
    if (span(mid) > target) lo = mid;
    else hi = mid;
  }
  const dist = (lo + hi) / 2;
  camera.position.set(0.32 * dist, c, 0);
  camera.rotation.set(-pitch, 0, 0);
  return dist;
}

async function boot() {
  const fillerGroup = new THREE.Group();
  scene.add(fillerGroup);

  if (SHOT === "probe") {
    const geom = new THREE.BoxGeometry(1, 1, 1);
    const specs: Array<[number, number, number, string]> = [
      [120, 40, 100, "rust"],
      [260, 40, 100, "violet"],
      [420, 40, 100, "rust"],
      [760, 40, 100, "violet"]
    ];
    for (const [d, w, h, fam] of specs) {
      const mesh = new THREE.Mesh(geom, fam === "rust" ? MASS.L3 : MASS.L4);
      mesh.scale.set(w, h, w);
      mesh.position.set(d * 0.32, h / 2, -d);
      fillerGroup.add(mesh);
    }
    scene.fog = new THREE.Fog(RAMP.S1.light, 320, 800);
    camera.position.set(0, 119, 0);
    camera.rotation.set(-pitch, 0, 0);
    hud.textContent = "probe: boxes at 120 / 260 / 420 / 760";
  } else if (SHOT === "compare" || SHOT === "orbit" || SHOT === "district") {
    addFiller(fillerGroup, WITH_HEROES ? HEROES.map((h) => h.at) : []);
    for (const spec of WITH_HEROES ? HEROES : []) {
      const glb = await load(`/models/${spec.slug}.glb`);
      dressMaterials(glb);
      glb.position.set(spec.at[0], 0, spec.at[1]);
      heroRoot.add(glb);
    }
    scene.fog = new THREE.Fog(
      RAMP.S1.light,
      stationAlt === 2000 ? 400 : 320,
      stationAlt === 2000 ? 900 : 800
    );
    camera.position.set(lateral(stationAlt), stationAlt * ALT_SCALE, 0);
    camera.rotation.set(-pitch, 0, 0);
    hud.innerHTML = `${SHOT} — alt <b>${stationAlt} m</b> · pitch <b>${(pitch * 180 / Math.PI).toFixed(0)}°</b> · fov <b>50</b>`;
  } else if (SHOT === "near") {
    // The 47 m station: a standoff of 22 units from the tower's own face, so the
    // camera is outside the podium and the 1-2 m kit is at the size a person
    // walking past would see it. MEMS's podium is 250 units deep; a fixed
    // distance would put the lens inside it.
    const glb = await load(`/models/${hero.slug}.glb`);
    dressMaterials(glb);
    const box = new THREE.Box3().setFromObject(glb);
    const halfDepth = -(box.min.z) + 0.0;
    const dist = halfDepth + 22.0;
    camera.position.set(lateral(47), 47 * ALT_SCALE, 0);
    camera.rotation.set(-pitchAt(47), 0, 0);
    glb.position.set(0.26 * dist, 0, -dist);
    heroRoot.add(glb);
    addFiller(fillerGroup, [[0.26 * dist, -dist]], 0.8 * dist);
    scene.fog = new THREE.Fog(RAMP.S1.light, 320, 800);
    hud.innerHTML = `${hero.name} · <b>${hero.h} m</b> · near · the 47 m station · pitch <b>${(pitchAt(47) * 180 / Math.PI).toFixed(0)}°</b> · dist <b>${dist}</b>`;
  } else if (SHOT === "crown") {
    // The crown and the top two setbacks, at the station's lens and pitch: the
    // slice where the modelling either holds up or does not.
    const dist = frameSpan(hero.h * ALT_SCALE, hero.h * 0.6 * ALT_SCALE, 0.92);
    const glb = await load(`/models/${hero.slug}.glb`);
    dressMaterials(glb);
    glb.position.set(0.32 * dist, 0, -dist);
    heroRoot.add(glb);
    addFiller(fillerGroup, [[0.32 * dist, -dist]], 0.95 * dist);
    // The haze scales with the subject, or a crown 700 m away is one flat
    // sheet of fog: the station's own near:far ratio, carried to the distance.
    scene.fog = new THREE.Fog(RAMP.S1.light, 0.7 * dist, 2.1 * dist);
    hud.innerHTML = `${hero.name} · <b>${hero.h} m</b> · crown · pitch <b>${(pitch * 180 / Math.PI).toFixed(0)}°</b> · dist <b>${dist.toFixed(0)}</b>`;
  } else if (SHOT === "whole") {
    // The landmark at reading distance: lens and pitch of the station, backed
    // off until the whole tower is in the frame. This is the silhouette test.
    const dist = frameSpan(hero.h * ALT_SCALE, 0, 0.66);
    const glb = await load(`/models/${hero.slug}.glb`);
    dressMaterials(glb);
    glb.position.set(0.32 * dist, 0, -dist);
    heroRoot.add(glb);
    addFiller(fillerGroup, [[0.32 * dist, -dist]], 0.95 * dist);
    scene.fog = new THREE.Fog(RAMP.S1.light, 0.7 * dist, 2.1 * dist);
    hud.innerHTML = `${hero.name} · <b>${hero.h} m</b> · whole · pitch <b>${(pitch * 180 / Math.PI).toFixed(0)}°</b> · dist <b>${dist.toFixed(0)}</b>`;
  } else {
    // read: the 380 m station's own camera height and pitch, standing off
    // close enough that the base, the podium and the first setbacks are
    // legible at the size they are seen. Above ~119 m the frame's top edge
    // cuts the tower, which is what the station does to any hero.
    const dist = Math.max(120, hero.h * ALT_SCALE * 1.6);
    camera.position.set(0.35 * dist, 380 * ALT_SCALE, 0);
    camera.rotation.set(-pitch, 0, 0);
    const glb = await load(`/models/${hero.slug}.glb`);
    dressMaterials(glb);
    glb.position.set(0.35 * dist, 0, -dist);
    heroRoot.add(glb);
    addFiller(fillerGroup, [[0.35 * dist, -dist]], 0.5 * dist);
    scene.fog = new THREE.Fog(RAMP.S1.light, 320, 800);
    hud.innerHTML = `${hero.name} · <b>${hero.h} m</b> · read at the 380 station · pitch <b>${(pitch * 180 / Math.PI).toFixed(0)}°</b> · dist <b>${dist.toFixed(0)}</b>`;
  }

  // -- post pass, mirrored from Post.tsx ------------------------------------
  const rtND = new THREE.WebGLRenderTarget(W, H, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false
  });
  rtND.depthTexture = new THREE.DepthTexture(W, H);
  rtND.depthTexture.minFilter = THREE.NearestFilter;
  rtND.depthTexture.magFilter = THREE.NearestFilter;

  const rtBeauty = new THREE.WebGLRenderTarget(W, H, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false
  });

  const normalMat = new THREE.MeshNormalMaterial();
  normalMat.toneMapped = false;

  const srgb = (hex: string) => [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255
  ];
  const ink = srgb(RAMP.INK.base);

  const post = new THREE.ShaderMaterial({
    uniforms: {
      tBeauty: { value: rtBeauty.texture },
      tNormal: { value: rtND.texture },
      tDepth: { value: rtND.depthTexture },
      uRes: { value: new THREE.Vector2(W, H) },
      uInvProj: { value: new THREE.Matrix4() },
      uLightView: { value: new THREE.Vector3() },
      uDNear: { value: 1 },
      uDFar: { value: 100 },
      uHaze: { value: 1400 },
      uInk: { value: new THREE.Vector3(...ink) },
      uInkBase: { value: 2.0 },
      uChromaPx: { value: 2.0 },
      uGrain: { value: 3 / 255 },
      uRim: { value: new THREE.Vector3(...srgb(NEON.cyan)) }
    },
    vertexShader: POST_VERTEX,
    fragmentShader: POST_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    toneMapped: false
  });
  const quadScene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const masses: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && isMassMaterial(m.material as THREE.Material)) masses.push(m);
  });

  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const v = new THREE.Vector3();
  let dMin = Infinity;
  let dMax = -Infinity;
  for (const mesh of masses) {
    v.setFromMatrixPosition(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const d = -v.z;
    if (d > 0) {
      dMin = Math.min(dMin, d);
      dMax = Math.max(dMax, d);
    }
  }
  if (!Number.isFinite(dMin)) {
    dMin = camera.near;
    dMax = camera.far;
  }
  if (dMax - dMin < 1e-3) dMax = dMin + 1e-3;

  const u = post.uniforms;
  u.uInvProj.value.copy(camera.projectionMatrixInverse);
  u.uLightView.value.copy(LIGHT_WORLD).transformDirection(camera.matrixWorldInverse);
  u.uDNear.value = dMin;
  u.uDFar.value = dMax;
  // "Sky above" means empty above. The site sets this just inside its fog far
  // because its own frame is wall-to-wall city; here the ground plane is
  // visible, and a haze threshold paints a band of it neon cyan across the
  // frame. Empty depth still triggers, so silhouettes still get their rim.
  u.uHaze.value = SHOT === "orbit" || SHOT === "district" || SHOT === "compare"
    ? (scene.fog as THREE.Fog).far * 0.88
    : 1e9;

  sky.position.copy(camera.position);

  // Normal/depth pass carries mass meshes only, exactly as the site does.
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (!isMassMaterial(m.material as THREE.Material) && !m.userData.ndKeep) {
      hidden.push(m);
      m.visible = false;
    }
  });
  scene.overrideMaterial = normalMat;
  renderer.setRenderTarget(rtND);
  renderer.clear();
  renderer.render(scene, camera);
  scene.overrideMaterial = null;
  for (const m of hidden) m.visible = true;

  renderer.setRenderTarget(rtBeauty);
  renderer.clear();
  renderer.render(scene, camera);

  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.autoClear = false;
  renderer.render(quadScene, quadCam);
  renderer.autoClear = true;

  const win = window as unknown as Record<string, unknown>;
  // Uniforms actually bound at draw time, for "why does that face look like
  // that" questions — the shader's lattice is in world units, not metres.
  const dbg: Record<string, unknown> = {};
  for (const m of masses.slice(0, 3)) {
    const mat = m.material as THREE.ShaderMaterial;
    dbg[m.uuid.slice(0, 6)] = {
      box: [new THREE.Vector3(), new THREE.Vector3()],
      uFacadeOn: mat.uniforms?.uFacadeOn?.value,
      uPxScale: mat.uniforms?.uPxScale?.value,
      uBay: (mat.uniforms?.uBay?.value as THREE.Vector2)?.toArray?.(),
      uPlinth: mat.uniforms?.uPlinth?.value,
      uObjHeight: mat.uniforms?.uObjHeight?.value,
      uObjMinY: mat.uniforms?.uObjMinY?.value,
      uToLinear: mat.uniforms?.uToLinear?.value
    };
  }
  const heroMeshes: unknown[] = [];
  heroRoot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.ShaderMaterial;
    heroMeshes.push({
      name: m.name,
      mat: mat.name,
      matType: mat.type,
      register: (mat.userData as { registerMass?: boolean })?.registerMass === true,
      facade: mat.uniforms?.uFacadeOn?.value,
      objHeight: mat.uniforms?.uObjHeight?.value,
      px: mat.uniforms?.uPxScale?.value,
      count: m.geometry?.attributes?.position?.count
    });
  });
  win.__dbg = { heroMeshes, masses: dbg };
  win.__ready = true;
  win.__shot = {
    shot: SHOT,
    slug: SHOT === "detail" || SHOT === "read" ? hero.slug : "all",
    hero: SHOT === "detail" || SHOT === "read" ? hero.name : "all",
    height: SHOT === "detail" || SHOT === "read" ? hero.h : 0,
    pitchDeg: Number(((pitch * 180) / Math.PI).toFixed(2)),
    stationAlt,
    masses: masses.length
  };
}

boot().catch((err) => {
  const win = window as unknown as Record<string, unknown>;
  win.__error = String(err?.stack ?? err);
  hud.textContent = "error: " + String(err?.message ?? err);
  console.error(err);
});
