import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The building blocks of the 3D board games: the stage (renderer, camera, light),
 * a jointed person who is posed by joint angles and eases between poses, and
 * small helpers for textures, crowds and trees. Plain three.js, no models to load.
 */

export const damp = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0 → 1 smoothly over [a, b] seconds. */
export const phase = (t: number, a: number, b: number) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); };
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export const mat = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0, ...o });

export function shadowed<T extends THREE.Object3D>(o: T, cast = true, receive = false): T {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = cast; c.receiveShadow = receive; } });
  return o;
}

/** A canvas drawn once and used as a texture. */
export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

export const skyTexture = (top: string, bottom: string) => canvasTexture(4, 256, (g) => {
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, top); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
});

/** Mown grass: stripes of two greens with a little noise. */
export const grassTexture = (stripes: number, a = "#4c9a3c", b = "#57a845") => canvasTexture(512, 512, (g) => {
  for (let i = 0; i < stripes; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(0, (i * 512) / stripes, 512, 512 / stripes + 1); }
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? "0,40,0" : "255,255,200"},${Math.random() * 0.08})`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 3); }
});

export const checkerTexture = (cols: number, rows: number) => canvasTexture(cols * 16, rows * 16, (g) => {
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) { g.fillStyle = (x + y) % 2 ? "#111" : "#fff"; g.fillRect(x * 16, y * 16, 16, 16); }
});

// ---------------------------------------------------------------- the stage

export type Stage = {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight; dispose: () => void;
  /** 1 is full detail; lower draws fewer pixels. */
  setQuality: (q: number) => void;
};

const PIXEL_BUDGET = 1_600_000;

export function makeStage(host: HTMLElement, fov = 40): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 400);
  const hemi = new THREE.HemisphereLight("#dceeff", "#4d6b35", 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff4e0", 2.4);
  sun.position.set(8, 14, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  const s = sun.shadow.camera; s.left = -14; s.right = 14; s.top = 14; s.bottom = -14; s.near = 1; s.far = 60;
  scene.add(sun, sun.target);

  // Pixels drawn per frame are capped (a 4K panel would otherwise draw 3 million or more), and
  // `quality` lowers them further on a slow panel. The picture is scaled up to fill the space.
  let quality = 1;
  const size = () => {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75, Math.sqrt(PIXEL_BUDGET / (w * h))) * quality);
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  size();
  const setQuality = (q: number) => { quality = q; size(); };
  const ro = new ResizeObserver(size); ro.observe(host);

  const dispose = () => {
    ro.disconnect();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !isShared(m.geometry)) m.geometry.dispose();
      const ms = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const x of ms) { if (isShared(x)) continue; (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); }
    });
    (scene.background as THREE.Texture | null)?.dispose?.();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };
  return { renderer, scene, camera, sun, hemi, dispose, setQuality };
}

// ---------------------------------------------------------------- a person

export type Pose = {
  lean: number; side: number; twist: number; head: number;
  shLx: number; shLz: number; elL: number; shRx: number; shRz: number; elR: number;
  hipL: number; knL: number; hipR: number; knR: number; drop: number;
};
const KEYS: (keyof Pose)[] = ["lean", "side", "twist", "head", "shLx", "shLz", "elL", "shRx", "shRz", "elR", "hipL", "knL", "hipR", "knR", "drop"];
const zero = (): Pose => ({ lean: 0, side: 0, twist: 0, head: 0, shLx: 0, shLz: 0.08, elL: -0.15, shRx: 0, shRz: -0.08, elR: -0.15, hipL: 0, knL: 0.05, hipR: 0, knR: 0.05, drop: 0 });

const SKINS = ["#7a4a2a", "#8d5a34", "#5e3820", "#a16a3e", "#6b4026"];

/** Shapes shared by every person (built once, drawn many times). */
const capsules = new Map<string, THREE.CapsuleGeometry>();
const capsule = (r: number, len: number, m: THREE.Material, y: number) => {
  const key = `${r}:${len}`;
  if (!capsules.has(key)) capsules.set(key, new THREE.CapsuleGeometry(r, len, 4, 10));
  const mesh = new THREE.Mesh(capsules.get(key)!, m);
  mesh.position.y = y;
  return mesh;
};
const GEO = (() => {
  const skull = new THREE.SphereGeometry(0.115, 18, 14); skull.scale(0.95, 1.08, 1); skull.translate(0, 0.1, 0);
  const nose = new THREE.SphereGeometry(0.022, 8, 6); nose.translate(0, 0.09, 0.11);
  const eyeL = new THREE.SphereGeometry(0.014, 8, 6); eyeL.translate(0.04, 0.12, 0.1);
  const eyeR = new THREE.SphereGeometry(0.014, 8, 6); eyeR.translate(-0.04, 0.12, 0.1);
  return {
    face: mergeGeometries([skull, nose])!, eyes: mergeGeometries([eyeL, eyeR])!,
    cap: new THREE.SphereGeometry(0.118, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
    sleeve: new THREE.SphereGeometry(0.075, 12, 10), hand: new THREE.SphereGeometry(0.052, 10, 8),
    glove: new THREE.SphereGeometry(0.1, 16, 12), foot: new THREE.BoxGeometry(0.1, 0.07, 0.25)
  };
})();
const EYE = new THREE.MeshStandardMaterial({ color: "#0b0b0b", roughness: 0.5 });
/** One material for every person: the colours are in the vertices. */
const PERSON_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
const SHARED = new Set<object>([...Object.values(GEO), EYE, PERSON_MAT]);
/** Marks shapes and materials built once for every scene, so dispose leaves them. */
export const share = (...xs: object[]) => { for (const x of xs) SHARED.add(x); };
/** Shared shapes outlive a scene: dispose skips them. */
export const isShared = (x: object) => SHARED.has(x) || [...capsules.values()].includes(x as THREE.CapsuleGeometry);

/**
 * A person about 1.8 m tall, standing at the origin and facing +z. Angles follow
 * three.js: a negative x rotation swings a limb forwards, a positive lean tips the
 * body forwards, a positive knee bends the shin back. `tilt` is for falling over.
 */
export class Person {
  root = new THREE.Group();
  tilt = new THREE.Bone();
  hips = new THREE.Bone(); torso = new THREE.Bone(); head = new THREE.Bone();
  shL = new THREE.Bone(); elL = new THREE.Bone(); shR = new THREE.Bone(); elR = new THREE.Bone();
  hipL = new THREE.Bone(); knL = new THREE.Bone(); hipR = new THREE.Bone(); knR = new THREE.Bone();
  handL: THREE.Object3D; handR: THREE.Object3D;
  shirt: THREE.MeshStandardMaterial; shorts: THREE.MeshStandardMaterial; gloves: THREE.MeshStandardMaterial | null = null;
  cur: Pose = zero(); target: Pose = zero();

  constructor(o: { shirt: string; shorts?: string; skin?: string; bare?: boolean; gloves?: string; socks?: string; hair?: string }) {
    const skin = mat(o.skin ?? SKINS[Math.floor(Math.random() * SKINS.length)]!, { roughness: 0.6 });
    this.shirt = mat(o.shirt, { roughness: 0.7 });
    this.shorts = mat(o.shorts ?? "#1f2937");
    const top = o.bare ? skin : this.shirt;
    const sock = mat(o.socks ?? "#f1f5f9"), shoe = mat("#111827", { roughness: 0.5 }), hair = mat(o.hair ?? "#16110d", { roughness: 0.9 });

    this.root.add(this.tilt);
    this.tilt.add(this.hips);
    this.hips.position.y = 0.92;
    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.1, 4, 10), this.shorts);
    pelvis.scale.set(1.15, 1, 0.8); pelvis.position.y = -0.02;
    this.hips.add(pelvis, this.torso);

    const chest = capsule(0.19, 0.3, top, 0.33); chest.scale.set(1.12, 1, 0.72);
    const neck = capsule(0.055, 0.06, skin, 0.6);
    this.head.position.y = 0.66;
    // The head is three meshes (face with nose, hair, both eyes): fewer draws per frame.
    const face = new THREE.Mesh(GEO.face, skin);
    const cap = new THREE.Mesh(GEO.cap, hair); cap.position.y = 0.115; cap.rotation.x = -0.25;
    const eyes = new THREE.Mesh(GEO.eyes, EYE);
    this.head.add(face, cap, eyes);
    this.torso.add(chest, neck, this.head);

    const arm = (sh: THREE.Bone, el: THREE.Bone, x: number) => {
      sh.position.set(x, 0.53, 0);
      const sleeve = new THREE.Mesh(GEO.sleeve, top); sleeve.scale.set(1, 1.1, 1);
      sh.add(sleeve, capsule(0.052, 0.2, o.bare ? skin : this.shirt, -0.14), el);
      el.position.y = -0.29;
      el.add(capsule(0.046, 0.19, skin, -0.13));
      let hand: THREE.Mesh;
      if (o.gloves) { this.gloves ??= mat(o.gloves, { roughness: 0.35 }); hand = new THREE.Mesh(GEO.glove, this.gloves); hand.scale.set(0.9, 1, 1.15); hand.position.y = -0.3; }
      else { hand = new THREE.Mesh(GEO.hand, skin); hand.position.y = -0.28; }
      // The hand mesh is baked into the body; this point stays, for things held in the hand.
      const grip = new THREE.Object3D(); grip.position.copy(hand.position);
      el.add(hand, grip);
      return grip;
    };
    this.handL = arm(this.shL, this.elL, 0.25);
    this.handR = arm(this.shR, this.elR, -0.25);
    this.torso.add(this.shL, this.shR);

    const leg = (hip: THREE.Bone, kn: THREE.Bone, x: number) => {
      hip.position.set(x, -0.04, 0);
      hip.add(capsule(0.078, 0.28, o.bare ? this.shorts : skin, -0.2), kn);
      const short = capsule(0.088, 0.1, this.shorts, -0.08); hip.add(short);
      kn.position.y = -0.43;
      kn.add(capsule(0.062, 0.28, o.socks ? sock : skin, -0.2));
      const foot = new THREE.Mesh(GEO.foot, shoe); foot.position.set(0, -0.43, 0.05);
      kn.add(foot);
    };
    leg(this.hipL, this.knL, 0.1);
    leg(this.hipR, this.knR, -0.1);
    this.hips.add(this.hipL, this.hipR);
    this.apply();
    this.bake();
  }

  /**
   * Turns the 22 parts into one skinned mesh: every part follows the joint it hangs from,
   * and its colour is in the vertices. One draw (and one shadow draw) per person instead of
   * about 36 — what makes the games smooth on a slow panel.
   */
  private colors: { m: THREE.MeshStandardMaterial; from: number; to: number; hex: number }[] = [];
  private colorAttr!: THREE.BufferAttribute;
  private bake() {
    const bones: THREE.Object3D[] = [this.tilt, this.hips, this.torso, this.head, this.shL, this.elL, this.shR, this.elR, this.hipL, this.knL, this.hipR, this.knR];
    this.root.updateMatrixWorld(true);
    const parts: THREE.Mesh[] = [];
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
    const geos: THREE.BufferGeometry[] = [];
    const ranges: { m: THREE.MeshStandardMaterial; n: number }[] = [];
    for (const p of parts) {
      const g = p.geometry.clone().applyMatrix4(p.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (!["position", "normal"].includes(k)) g.deleteAttribute(k);
      const n = g.attributes.position!.count, bone = Math.max(0, bones.indexOf(p.parent!));
      const m = p.material as THREE.MeshStandardMaterial;
      const idx = new Uint16Array(n * 4), w = new Float32Array(n * 4), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { idx[i * 4] = bone; w[i * 4] = 1; col[i * 3] = m.color.r; col[i * 3 + 1] = m.color.g; col[i * 3 + 2] = m.color.b; }
      g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(idx, 4));
      g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(w, 4));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geos.push(g); ranges.push({ m, n });
      p.removeFromParent();
    }
    const geo = mergeGeometries(geos)!;
    geos.forEach((g) => g.dispose());
    // Vertex ranges of the colours a game changes (shirt, shorts, gloves), merged per material.
    let at = 0;
    for (const r of ranges) {
      if ([this.shirt, this.shorts, this.gloves].includes(r.m)) this.colors.push({ m: r.m, from: at, to: at + r.n, hex: r.m.color.getHex() });
      at += r.n;
    }
    this.colorAttr = geo.attributes.color as THREE.BufferAttribute;
    const skeleton = new THREE.Skeleton(bones as THREE.Bone[]);
    const mesh = new THREE.SkinnedMesh(geo, PERSON_MAT);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.root.updateMatrixWorld(true);
    mesh.bind(skeleton, mesh.matrixWorld);
  }

  /** Copies a changed shirt, shorts or gloves colour into the vertices. */
  private syncColors() {
    let dirty = false;
    for (const c of this.colors) {
      const hex = c.m.color.getHex();
      if (hex === c.hex) continue;
      c.hex = hex; dirty = true;
      const a = this.colorAttr.array as Float32Array;
      for (let i = c.from; i < c.to; i++) { a[i * 3] = c.m.color.r; a[i * 3 + 1] = c.m.color.g; a[i * 3 + 2] = c.m.color.b; }
    }
    if (dirty) this.colorAttr.needsUpdate = true;
  }

  /** The pose to move towards; joints not named go back to standing. */
  pose(p: Partial<Pose>) { this.target = { ...zero(), ...p }; return this; }
  /** Jump straight to the target pose. */
  snap() { this.cur = { ...this.target }; this.apply(); this.syncColors(); }

  update(dt: number, rate = 12) {
    for (const k of KEYS) this.cur[k] = damp(this.cur[k], this.target[k], rate, dt);
    this.apply();
    this.syncColors();
  }

  private apply() {
    const c = this.cur;
    this.hips.position.y = 0.92 - c.drop;
    this.torso.rotation.set(c.lean, c.twist, c.side);
    this.head.rotation.x = c.head;
    this.shL.rotation.set(c.shLx, 0, c.shLz); this.elL.rotation.x = c.elL;
    this.shR.rotation.set(c.shRx, 0, c.shRz); this.elR.rotation.x = c.elR;
    this.hipL.rotation.x = c.hipL; this.knL.rotation.x = c.knL;
    this.hipR.rotation.x = c.hipR; this.knR.rotation.x = c.knR;
  }
}

/** Running, at a phase that grows with the distance covered; amt 0 to 1. */
export function runPose(p: number, amt: number, extra: Partial<Pose> = {}): Partial<Pose> {
  const s = Math.sin(p);
  return {
    lean: 0.18 * amt, head: -0.1 * amt,
    hipL: -s * 0.85 * amt, knL: (0.25 + 1.1 * Math.max(0, s)) * amt,
    hipR: s * 0.85 * amt, knR: (0.25 + 1.1 * Math.max(0, -s)) * amt,
    shLx: s * 0.8 * amt, elL: -1.3 * amt, shRx: -s * 0.8 * amt, elR: -1.3 * amt,
    shLz: 0.1, shRz: -0.1, drop: 0.05 * amt, ...extra
  };
}

/** Both arms in the air. */
export const cheerPose = (t: number): Partial<Pose> => ({
  shLx: -2.9 + Math.sin(t * 9) * 0.15, shLz: 0.35, elL: -0.25, shRx: -2.9 - Math.sin(t * 9) * 0.15, shRz: -0.35, elR: -0.25, head: -0.25
});

// ---------------------------------------------------------------- scenery

/** Low trees: one instanced mesh for the leaves, one for the trunks. */
export function forest(spots: [number, number, number][]) {
  const g = new THREE.Group();
  const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2.4, 8), mat("#2f6b2a"), spots.length);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 1, 6), mat("#5b3a1e"), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  spots.forEach(([x, z, k], i) => {
    leaves.setMatrixAt(i, m.compose(v.set(x, 1 * k + 1.2 * k, z), q, s.set(k, k, k)));
    trunks.setMatrixAt(i, m.compose(v.set(x, 0.5 * k, z), q, s.set(k, k, k)));
    leaves.setColorAt(i, new THREE.Color().setHSL(0.28 + Math.random() * 0.06, 0.45, 0.22 + Math.random() * 0.1));
  });
  leaves.castShadow = true; trunks.castShadow = true;
  g.add(leaves, trunks);
  return g;
}

/** Rows of spectators as coloured blocks, rising away from the action. */
export function crowd(o: { x0: number; x1: number; z: number; rows: number; dir: 1 | -1; y0?: number; spacing?: number; seed?: number }) {
  const sp = o.spacing ?? 0.55;
  const cols = Math.floor((o.x1 - o.x0) / sp);
  const n = cols * o.rows;
  const g = new THREE.Group();
  const stand = new THREE.Mesh(new THREE.BoxGeometry(o.x1 - o.x0 + 1, 0.4, o.rows * 0.8 + 0.6), mat("#475569"));
  const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.55, 0.3), mat("#ffffff"), n);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), mat("#7a4a2a"), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const shirts = ["#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#a855f7", "#f8fafc", "#1e293b", "#eab308", "#ec4899", "#14b8a6"];
  let i = 0;
  for (let r = 0; r < o.rows; r++) {
    const steps = new THREE.Mesh(new THREE.BoxGeometry(o.x1 - o.x0 + 1, 0.45 * (r + 1), 0.8), mat(r % 2 ? "#64748b" : "#94a3b8"));
    steps.position.set((o.x0 + o.x1) / 2, (o.y0 ?? 0) + 0.225 * (r + 1), o.z + o.dir * r * 0.8);
    steps.receiveShadow = true;
    g.add(steps);
    for (let c = 0; c < cols; c++, i++) {
      const x = o.x0 + c * sp + (Math.random() - 0.5) * 0.12, y = (o.y0 ?? 0) + 0.45 * (r + 1) + 0.3, z = o.z + o.dir * r * 0.8;
      bodies.setMatrixAt(i, m.compose(v.set(x, y, z), q, one));
      bodies.setColorAt(i, new THREE.Color(shirts[Math.floor(Math.random() * shirts.length)]!));
      heads.setMatrixAt(i, m.compose(v.set(x, y + 0.42, z), q, one));
      heads.setColorAt(i, new THREE.Color(["#7a4a2a", "#5e3820", "#8d5a34", "#a16a3e"][Math.floor(Math.random() * 4)]!));
    }
  }
  stand.position.set((o.x0 + o.x1) / 2, (o.y0 ?? 0) - 0.2, o.z + o.dir * (o.rows - 1) * 0.4);
  g.add(stand, bodies, heads);
  return { group: g, bodies, heads, n, base: { x0: o.x0, sp, cols, rows: o.rows, z: o.z, dir: o.dir, y0: o.y0 ?? 0 } };
}

/** The crowd bobbing up and down; louder (higher) when `excite` is near 1. */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
export function bounceCrowd(c: ReturnType<typeof crowd>, t: number, excite: number) {
  const m = _m, q = _q, v = _v, one = _one;
  const { x0, sp, cols, rows, z, dir, y0 } = c.base;
  let i = 0;
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++, i++) {
    const jump = Math.max(0, Math.sin(t * (6 + (i % 5)) + i * 1.7)) * (0.04 + 0.22 * excite);
    const x = x0 + k * sp, y = y0 + 0.45 * (r + 1) + 0.3 + jump, zz = z + dir * r * 0.8;
    c.bodies.setMatrixAt(i, m.compose(v.set(x, y, zz), q, one));
    c.heads.setMatrixAt(i, m.compose(v.set(x, y + 0.42, zz), q, one));
  }
  c.bodies.instanceMatrix.needsUpdate = true;
  c.heads.instanceMatrix.needsUpdate = true;
}

/** A white line painted on the ground. */
export function paint(w: number, d: number, x: number, z: number, color = "#f8fafc") {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(color, { roughness: 0.9 }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z); m.receiveShadow = true;
  return m;
}
