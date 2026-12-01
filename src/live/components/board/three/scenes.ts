import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  bounceCrowd, canvasTexture, checkerTexture, cheerPose, clamp01, crowd, damp, forest, grassTexture, lerp, makeStage, mat, paint, Person, phase,
  runPose, shadowed, share, skyTexture, type Stage
} from "./kit";

/**
 * The 3D scenes of the board games. Each reads the game's state every frame
 * (positions, the last answer and when it came) and animates towards it, so the
 * game logic stays in React and the scene only shows it.
 */

export type TugState = { pos: number; target: number; colors: string[]; pull: { team: number; at: number } | null; winner?: number | null };
export type CarState = { pos: number[]; target: number; colors: string[]; boost: (number | null)[]; winner?: number | null };
/** goal: the shooting team answered right. dir: which side the ball goes (−1 or 1); height 0 to 1. */
export type Kick = { at: number; goal: boolean; dir: number; height: number };
export type ShootState = { colors: string[]; kicker: number; kick: Kick | null };
export type BoxState = { colors: string[]; health: number[]; hit: { on: number; dmg: number; at: number } | null; ko: number | null };

export type SceneName = "tug" | "arm" | "car" | "shootout" | "boxing";
/** One step of the scene. `last` is the step just before drawing: work that only shows (the crowd) runs then. */
type Update = (dt: number, state: unknown, t: number, last: boolean) => void;

const since = (at: number) => (Date.now() - at) / 1000;

function ground(st: Stage, w: number, d: number, x = 0, z = 0, stripes = 16, repeat: [number, number] = [6, 6]) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat("#ffffff", { map: grassTexture(stripes), roughness: 0.95 }));
  (g.material.map as THREE.Texture).wrapS = (g.material.map as THREE.Texture).wrapT = THREE.RepeatWrapping;
  (g.material.map as THREE.Texture).repeat.set(repeat[0], repeat[1]);
  g.rotation.x = -Math.PI / 2; g.position.set(x, 0, z); g.receiveShadow = true;
  st.scene.add(g);
  return g;
}

// ---------------------------------------------------------------- tug of war

const LINE = 2.2;

function tug(st: Stage): Update {
  const { scene, camera } = st;
  scene.background = skyTexture("#6fb6f2", "#e4f3ff");
  scene.fog = new THREE.Fog("#dcecf8", 35, 90);
  ground(st, 140, 140, 0, 0, 18, [8, 8]);
  const mud = new THREE.Mesh(new THREE.CircleGeometry(1, 32), mat("#6b4423", { roughness: 1 }));
  mud.rotation.x = -Math.PI / 2; mud.scale.set(1.1, 2.1, 1); mud.position.y = 0.006; mud.receiveShadow = true;
  scene.add(mud, paint(0.07, 3.6, 0, 0));
  const lines = [paint(0.14, 3.6, -LINE, 0), paint(0.14, 3.6, LINE, 0)];
  scene.add(...lines);
  scene.add(forest(Array.from({ length: 40 }, (_, i) => [-40 + i * 2.1 + Math.random(), -18 - Math.random() * 10, 0.9 + Math.random() * 0.8] as [number, number, number])));
  const fans = crowd({ x0: -9, x1: 9, z: -5.5, rows: 4, dir: -1 });
  scene.add(fans.group);

  const contest = new THREE.Group();
  scene.add(contest);
  const ROPE_Y = 1.08;
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 11, 10), mat("#c9a26a", { roughness: 0.95 }));
  rope.rotation.z = Math.PI / 2; rope.position.y = ROPE_Y;
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.4, 0.07), mat("#dc2626"));
  ribbon.position.y = ROPE_Y - 0.18;
  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 4), mat("#dc2626"));
  bow.position.y = ROPE_Y - 0.42; bow.rotation.x = Math.PI;
  contest.add(shadowed(rope), shadowed(ribbon), shadowed(bow));

  const people: { p: Person; team: number; i: number; side: number }[] = [];
  for (const team of [0, 1]) for (let i = 0; i < 4; i++) {
    const p = new Person({ shirt: "#888", socks: "#f8fafc" });
    const side = i % 2 ? 1 : -1;
    const dir = team === 0 ? -1 : 1;
    p.root.position.set(dir * (1.25 + i * 0.78), 0, side * 0.22);
    p.root.rotation.y = team === 0 ? Math.PI / 2 : -Math.PI / 2;
    contest.add(p.root);
    people.push({ p, team, i, side });
  }

  let x = 0, v = 0, shuffle = 0;
  camera.position.set(0, 3.1, 9.6);
  const look = new THREE.Vector3(0, 1, 0);
  return (dt, raw, t, last) => {
    const s = raw as TugState;
    const tx = (s.pos * LINE) / Math.max(1, s.target);
    v += (45 * (tx - x) - 9 * v) * dt; x += v * dt;
    contest.position.x = x;
    shuffle += Math.abs(v) * dt * 11;
    lines.forEach((l, k) => (l.material as THREE.MeshStandardMaterial).color.set(s.colors[k] ?? "#fff"));
    const over = s.winner !== undefined;
    const pullAge = s.pull ? since(s.pull.at) : 99;
    for (const { p, team, i, side } of people) {
      p.shirt.color.set(s.colors[team] ?? "#888");
      // The arm nearer the rope reaches straight to it; the far one crosses the body.
      const near = side > 0 ? { shLz: 0.38, shRz: 0.3 } : { shLz: -0.3, shRz: -0.38 };
      const mine = team === 0 ? near : { shLz: -near.shRz, shRz: -near.shLz };
      if (over && s.winner === team) {
        p.pose({ ...cheerPose(t + i), drop: 0 });
        p.root.position.y = Math.abs(Math.sin(t * 7 + i * 1.3)) * 0.28;
        p.tilt.rotation.x = damp(p.tilt.rotation.x, 0, 6, dt);
      } else if (over && s.winner !== null) {
        p.pose({ lean: 0.3, shLx: -1.6, shRx: -1.6, elL: -0.4, elR: -0.4, hipL: -0.3, knL: 0.6, hipR: 0.2, knR: 0.4 });
        p.tilt.rotation.x = damp(p.tilt.rotation.x, 1.42, 3.2, dt);
        p.root.position.y = 0;
      } else {
        const heave = s.pull?.team === team && pullAge < 0.55;
        const dragged = s.pull && s.pull.team !== team && pullAge < 0.55;
        const lean = over ? -0.2 : heave ? -0.82 : dragged ? -0.28 : -0.58 + Math.sin(t * 5 + i) * 0.03;
        const stepping = Math.min(1, Math.abs(v) * 1.6);
        const sh = Math.sin(shuffle + i * 1.9) * 0.35 * stepping;
        p.pose({
          lean, head: -lean * 0.6, drop: heave ? 0.26 : 0.17,
          shLx: -1.0 - lean * 0.35, shRx: -1.05 - lean * 0.35, elL: -0.25, elR: -0.3, ...mine,
          hipL: -0.62 + sh, knL: 0.28 + Math.max(0, sh), hipR: 0.42 - sh, knR: 0.22 + Math.max(0, -sh)
        });
        p.root.position.y = 0;
        p.tilt.rotation.x = damp(p.tilt.rotation.x, 0, 6, dt);
      }
      p.update(dt, 10);
    }
    rope.rotation.x = Math.sin(t * 13) * (Math.abs(v) > 0.05 ? 0.01 : 0.002);
    if (last) bounceCrowd(fans, t, over ? 1 : pullAge < 1 ? 0.6 : 0.15);
    const camX = x * 0.45 + Math.sin(t * 0.25) * 0.4;
    // Far enough back that both teams fit, however narrow the view.
    const dist = Math.max(9.6, 4.6 / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect));
    camera.position.x = damp(camera.position.x, camX, 2, dt);
    camera.position.z = dist; camera.position.y = 1.9 + dist * 0.09;
    look.set(x * 0.6, 0.3 + dist * 0.115, 0);
    camera.lookAt(look);
  };
}

// ---------------------------------------------------------------- arm wrestle

const DOWN = new THREE.Vector3(0, -1, 0);
const _ik = { s: new THREE.Vector3(), e: new THREE.Vector3(), ax: new THREE.Vector3(), pd: new THREE.Vector3(), d: new THREE.Vector3() };
/**
 * Bends an arm so the hand is at `hand`, the elbow pointing towards `pole` (two-bone IK).
 * Call after the person's pose is applied; it overrides that arm's shoulder and elbow.
 */
function reach(sh: THREE.Object3D, el: THREE.Object3D, hand: THREE.Vector3, pole: THREE.Vector3) {
  const A = 0.29, B = 0.28; // upper arm, forearm to the hand
  const { s, e, ax, pd, d } = _ik;
  sh.parent!.updateWorldMatrix(true, false);
  sh.getWorldPosition(s);
  ax.subVectors(hand, s);
  const dist = Math.min(A + B - 0.002, Math.max(0.05, ax.length()));
  ax.normalize();
  const along = (A * A - B * B + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, A * A - along * along));
  pd.subVectors(pole, s); pd.addScaledVector(ax, -pd.dot(ax)).normalize();
  e.copy(s).addScaledVector(ax, along).addScaledVector(pd, h);
  // Upper arm: its rest direction (down) turned to the elbow, in the shoulder's parent space.
  d.copy(e); sh.parent!.worldToLocal(d); d.sub(sh.position).normalize();
  sh.quaternion.setFromUnitVectors(DOWN, d);
  sh.updateWorldMatrix(false, false);
  d.copy(s).addScaledVector(ax, dist); sh.worldToLocal(d); d.sub(el.position).normalize();
  el.quaternion.setFromUnitVectors(DOWN, d);
}

function arm(st: Stage): Update {
  const { scene, camera } = st;
  scene.background = new THREE.Color("#1e293b");
  scene.fog = new THREE.Fog("#1e293b", 9, 22);
  st.hemi.intensity = 0.9;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), mat("#ffffff", {
    map: canvasTexture(256, 256, (g) => {
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#a0703f" : "#ad7a46"; g.fillRect(0, i * 32, 256, 32); }
      for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(60,30,10,${Math.random() * 0.12})`; g.fillRect(Math.random() * 256, Math.random() * 256, 6, 1); }
    }, [10, 10]), roughness: 0.6
  }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 8), mat("#334155"));
  wall.position.set(0, 4, -6); scene.add(wall);
  const fans = crowd({ x0: -5, x1: 5, z: -3.2, rows: 4, dir: -1, spacing: 0.6 });
  scene.add(fans.group);
  for (const x of [-1.6, 1.6]) { const l = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.5), mat("#ffffff", { emissive: "#fff8e1", emissiveIntensity: 2 })); l.position.set(x, 4.2, 0); scene.add(l); }

  // A standing arm-wrestling table: elbow pads in the team colours and a grip peg for the free hand.
  const TOP = 1.0;
  const table = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.95), mat("#334155", { roughness: 0.5 }));
  top.position.y = TOP - 0.035;
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.18, TOP - 0.07, 0.5), mat("#1f2937")); stem.position.y = (TOP - 0.07) / 2;
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.9), mat("#1f2937")); base.position.y = 0.03;
  // The pin pads, either side, where a beaten hand is pressed down.
  const padM = [mat("#888", { roughness: 0.7 }), mat("#888", { roughness: 0.7 })];
  const pinPads = [0, 1].map((k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.16), padM[k]!); m.position.set(0, TOP + 0.02, k === 0 ? 0.33 : -0.33); return m; });
  const elbowPads = [0, 1].map((k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.2), padM[k]!); m.position.set(k === 0 ? -0.12 : 0.12, TOP + 0.015, 0); return m; });
  const pegs = [0, 1].map((k) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 10), mat("#cbd5e1", { metalness: 0.6, roughness: 0.3 })); m.position.set(k === 0 ? -0.12 : 0.12, TOP + 0.1, k === 0 ? -0.36 : 0.36); return m; });
  table.add(top, stem, base, ...pinPads, ...elbowPads, ...pegs);
  shadowed(table, true, true);
  scene.add(table);

  // Team 0 stands on the left (facing +x), team 1 on the right. Right hands grip in the middle;
  // a right-hander pins towards their own left: team 0 towards −z, team 1 towards +z.
  const people = [0, 1].map((k) => {
    const p = new Person({ shirt: "#888", socks: "#f8fafc" });
    p.root.position.set(k === 0 ? -0.6 : 0.6, 0, 0);
    p.root.rotation.y = k === 0 ? Math.PI / 2 : -Math.PI / 2;
    scene.add(p.root);
    return p;
  });
  const PIVOT = new THREE.Vector3(0, TOP + 0.04, 0);
  const hand = new THREE.Vector3(), pole = new THREE.Vector3(), free = new THREE.Vector3(), mine = new THREE.Vector3();
  let ang = 0, angV = 0;
  camera.position.set(0.5, 2.3, 2.6);
  const look = new THREE.Vector3(0, TOP + 0.2, 0);
  return (dt, raw, t, last) => {
    const s = raw as TugState;
    const over = s.winner !== undefined;
    const pullAge = s.pull ? since(s.pull.at) : 99;
    // The grip's angle from upright: −1.4 pins team 1's hand (team 0 wins), +1.4 the other way.
    const target = over && s.winner !== null ? (s.winner === 0 ? -1.42 : 1.42) : (s.pos / Math.max(1, s.target)) * 1.15;
    angV += (60 * (target - ang) - 11 * angV) * dt; ang += angV * dt;
    // Straining: a small tremble while it is close.
    const shake = over ? 0 : Math.sin(t * 31) * 0.012 + Math.sin(t * 17.3) * 0.01;
    const a = ang + shake;
    const R = 0.3;
    pinPads.forEach((_, k) => padM[k]!.color.set(s.colors[k === 0 ? 1 : 0] ?? "#888"));
    people.forEach((p, k) => {
      p.shirt.color.set(s.colors[k] ?? "#888");
      const winning = k === 0 ? a < 0 : a > 0;
      const heave = s.pull?.team === k && pullAge < 0.5 && !over;
      const won = over && s.winner === k, lost = over && s.winner !== null && s.winner !== k;
      const lean = won ? 0.25 : lost ? 0.75 : 0.5 + (heave ? 0.14 : 0) + (winning ? 0.05 : 0);
      p.pose({
        lean, twist: (k === 0 ? -1 : 1) * a * 0.35 + (heave ? -0.12 : 0), head: lost ? 0.5 : -0.35, drop: 0.06,
        hipL: -0.35, knL: 0.3, hipR: 0.28, knR: 0.18,
        ...(won ? { shLx: -2.9 + Math.sin(t * 9) * 0.15, shLz: 0.35, elL: -0.25 } : {})
      });
      p.update(dt, heave ? 18 : 10);
      p.root.position.y = won ? Math.abs(Math.sin(t * 7)) * 0.05 : 0;
      // The grip, swung sideways about the middle; each hand a little to its own side.
      hand.set(0, Math.cos(a) * R, Math.sin(a) * R).add(PIVOT);
      hand.x += k === 0 ? -0.035 : 0.035;
      pole.set(k === 0 ? -0.15 : 0.15, TOP - 0.3, k === 0 ? 0.25 : -0.25);
      p.root.updateMatrixWorld(true);
      reach(p.shR, p.elR, hand, pole);
      if (!won) {
        pegs[k]!.getWorldPosition(free); free.y += 0.02;
        mine.set(k === 0 ? -0.5 : 0.5, TOP - 0.4, k === 0 ? -0.45 : 0.45);
        reach(p.shL, p.elL, free, mine);
      }
    });
    if (last) bounceCrowd(fans, t, over ? 1 : pullAge < 1 ? 0.6 : 0.2);
    // A slow drift round the table, higher and further back in a narrow view.
    const narrow = camera.aspect < 1.2;
    // From above one corner, so the grip's push (across the table) shows as a clear sideways tilt.
    const sw = 0.62 + Math.sin(t * 0.2) * 0.12;
    const r = narrow ? 3.1 : 2.5;
    camera.position.set(Math.sin(sw) * r, narrow ? 3.0 : 2.7, Math.cos(sw) * r);
    look.set(0, TOP + 0.15, 0);
    camera.lookAt(look);
  };
}

// ---------------------------------------------------------------- car race

/** A box geometry moved into place, ready to merge. */
const boxAt = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** The car's shapes, built once and shared by every car: one mesh per material. */
let CAR: { paint: THREE.BufferGeometry; dark: THREE.BufferGeometry; glass: THREE.BufferGeometry; white: THREE.BufferGeometry; light: THREE.BufferGeometry; wheel: THREE.BufferGeometry; hub: THREE.BufferGeometry; flame: THREE.BufferGeometry; mats: Record<string, THREE.Material> } | null = null;
function carParts() {
  if (CAR) return CAR;
  const tyre = new THREE.CylinderGeometry(0.3, 0.3, 0.24, 18).rotateX(Math.PI / 2);
  const hub = mergeGeometries([new THREE.CylinderGeometry(0.15, 0.15, 0.25, 10).rotateX(Math.PI / 2), new THREE.BoxGeometry(0.26, 0.05, 0.26)])!;
  CAR = {
    paint: mergeGeometries([boxAt(2.3, 0.34, 1.02, 0, 0.42, 0), boxAt(0.6, 0.22, 0.96, 1.32, 0.36, 0), boxAt(0.85, 0.06, 0.82, -0.2, 0.95, 0)])!,
    dark: mergeGeometries([boxAt(0.28, 0.05, 1.12, -1.12, 0.86, 0), boxAt(0.08, 0.24, 0.6, -1.1, 0.7, 0)])!,
    glass: boxAt(1.05, 0.34, 0.86, -0.15, 0.76, 0),
    white: boxAt(2.32, 0.02, 0.22, 0, 0.6, 0),
    light: mergeGeometries([boxAt(0.05, 0.08, 0.2, 1.62, 0.4, 0.32), boxAt(0.05, 0.08, 0.2, 1.62, 0.4, -0.32)])!,
    wheel: tyre, hub,
    flame: new THREE.ConeGeometry(0.11, 0.7, 10).rotateZ(Math.PI / 2),
    mats: {
      dark: mat("#0f172a", { roughness: 0.4 }), glass: mat("#1e3a5f", { roughness: 0.1, metalness: 0.6 }), white: mat("#f8fafc"),
      light: mat("#fffbe6", { emissive: "#fff1a8", emissiveIntensity: 0.8 }), tyre: mat("#111111", { roughness: 0.9 }), hub: mat("#cbd5e1", { metalness: 0.7, roughness: 0.3 })
    }
  };
  share(...Object.values(CAR).filter((x) => x instanceof THREE.BufferGeometry), ...Object.values(CAR.mats));
  return CAR;
}

function car(color: string) {
  const P = carParts();
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const paintM = mat(color, { roughness: 0.28, metalness: 0.45 });
  // Only the painted shell casts a shadow: enough for the shape on the road, at a fraction of the draws.
  const shell = new THREE.Mesh(P.paint, paintM); shell.castShadow = true;
  body.add(shell, new THREE.Mesh(P.dark, P.mats.dark!), new THREE.Mesh(P.glass, P.mats.glass!), new THREE.Mesh(P.white, P.mats.white!), new THREE.Mesh(P.light, P.mats.light!));
  const wheels: THREE.Group[] = [];
  for (const [wx, wz] of [[0.78, 0.52], [0.78, -0.52], [-0.78, 0.52], [-0.78, -0.52]] as const) {
    const spin = new THREE.Group(); spin.position.set(wx, 0.3, wz);
    spin.add(new THREE.Mesh(P.wheel, P.mats.tyre!), new THREE.Mesh(P.hub, P.mats.hub!));
    g.add(spin); wheels.push(spin);
  }
  const flameM = new THREE.MeshBasicMaterial({ color: "#ff8a1f", transparent: true, opacity: 0.9 });
  const flames = [0.22, -0.22].map((z) => { const f = new THREE.Mesh(P.flame, flameM); f.position.set(-1.5, 0.38, z); f.visible = false; g.add(f); return f; });
  return { g, body, wheels, paint: paintM, flames, x: 0, v: 0 };
}

/**
 * The cars are always driving. The scene is drawn in the frame of the pack: the road,
 * kerbs and trees stream past at cruising speed, and each car sits STEP metres ahead
 * for every point its team has over the pack. A right answer is a burst of speed that
 * carries the car past the others; the finish line comes into view as the leader nears it.
 */
const STEP = 4.2, CRUISE = 21, PERIOD = 64, LANES = [3.6, 1.2, -1.2, -3.6];
/** Lane z for car i of n: two cars share the middle lanes. */
const laneZ = (i: number, n: number) => LANES[n <= 2 ? i + 1 : i] ?? 0;

function race(st: Stage): Update {
  const { scene, camera } = st;
  scene.background = skyTexture("#5aa9ec", "#e6f4ff");
  scene.fog = new THREE.Fog("#dcecf8", 45, 140);
  const grass = ground(st, 400, 200, 60, 0, 20, [15, 8]);
  const grassTex = grass.material.map as THREE.Texture;
  // Four lanes: edge lines and dashed lane lines are in the texture, so the road scrolls by its offset.
  const roadTex = canvasTexture(256, 256, (g) => {
    g.fillStyle = "#3a3f47"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
    g.fillStyle = "#f1f5f9";
    for (const v of [0.03, 0.97]) g.fillRect(0, v * 256 - 2, 256, 4);
    for (const v of [0.26, 0.5, 0.74]) g.fillRect(0, v * 256 - 1.5, 128, 3);
  }, [400 / 4, 1]);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(400, 10), mat("#ffffff", { map: roadTex, roughness: 0.92 }));
  road.rotation.x = -Math.PI / 2; road.position.set(60, 0.005, 0); road.receiveShadow = true;
  scene.add(road);

  // Scenery that repeats every PERIOD metres: kerbs and trees, moved back and wrapped.
  const scroll = new THREE.Group();
  const span = 5 * PERIOD, x0 = -PERIOD;
  const kerb = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.08, 0.5), mat("#ffffff"), 2 * span);
  const m4 = new THREE.Matrix4();
  let k = 0;
  for (const z of [5.25, -5.25]) for (let i = 0; i < span; i++, k++) {
    kerb.setMatrixAt(k, m4.makeTranslation(x0 + i + 0.5, 0.04, z));
    kerb.setColorAt(k, new THREE.Color(i % 2 ? "#dc2626" : "#f8fafc"));
  }
  kerb.receiveShadow = true;
  const one: [number, number, number][] = [];
  for (let x = 0; x < PERIOD; x += 3.2) { one.push([x + Math.random() * 2, 12 + Math.random() * 12, 0.8 + Math.random() * 0.9]); one.push([x + Math.random() * 2, -18 - Math.random() * 10, 0.9 + Math.random() * 0.9]); }
  const spots: [number, number, number][] = [];
  for (let p = 0; p < 5; p++) for (const [x, z, s] of one) spots.push([x0 + p * PERIOD + x, z, s]);
  scroll.add(kerb, forest(spots));
  scene.add(scroll);

  const gantry = (banner: THREE.Material) => {
    const g = new THREE.Group();
    for (const z of [5.7, -5.7]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.6, 10), mat("#94a3b8", { metalness: 0.5 })); p.position.set(0, 2.3, z); g.add(p); }
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.9, 11.6), banner); b.position.set(0, 4.4, 0); g.add(b);
    return shadowed(g);
  };
  // The start gantry is left behind; the finish (line, gantry and a grandstand) comes to meet the leader.
  const start = gantry(mat("#1d4ed8"));
  const finish = new THREE.Group();
  const line = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 10), mat("#ffffff", { map: checkerTexture(4, 20) }));
  line.rotation.x = -Math.PI / 2; line.position.y = 0.013;
  const fans = crowd({ x0: -34, x1: 8, z: -7.4, rows: 3, dir: -1, spacing: 0.7 });
  finish.add(line, gantry(mat("#ffffff", { map: checkerTexture(2, 24) })), fans.group);
  scene.add(start, finish);

  const cars = [0, 1, 2, 3].map(() => car("#888"));
  for (const c of cars) scene.add(c.g);
  camera.position.set(-7, 3.2, 0);
  const look = new THREE.Vector3();
  let ref = 0, odo = 0, speed = CRUISE, n = 0, fx = 200, endCam: number | null = null;
  return (dt, raw, t, last) => {
    const s = raw as CarState;
    const over = s.winner !== undefined;
    if (n !== s.colors.length) {
      n = Math.min(4, s.colors.length);
      cars.forEach((c, i) => { c.g.visible = i < n; c.g.position.z = laneZ(i, n); c.x = 0; c.v = 0; });
    }
    const pos = s.pos.slice(0, n).map((p) => Math.min(s.target, p));
    // The pack frame follows the car at the back, so the cars stay near the camera.
    const prevRef = ref;
    ref = damp(ref, Math.min(...pos), 1.4, dt);
    speed = damp(speed, over ? 0 : CRUISE, over ? 0.7 : 3, dt);
    odo += speed * dt + (ref - prevRef) * STEP;
    const wrap = odo % PERIOD;
    scroll.position.x = -wrap;
    roadTex.offset.x = (odo / 4) % 1;
    grassTex.offset.x = (odo / (400 / 15)) % 1;
    start.position.x = 1.5 - odo; start.visible = start.position.x > -80;
    // The leader crosses the line when its team reaches the target.
    const lead = Math.max(...pos);
    fx = over ? fx : damp(fx, (s.target - ref) * STEP + 2.3, 2.5, dt);
    finish.position.x = fx;
    finish.visible = fx < 160;

    for (let i = 0; i < n; i++) {
      const c = cars[i]!;
      c.paint.color.set(s.colors[i] ?? "#888");
      const boosting = s.boost[i] != null && since(s.boost[i]!) < 1.3;
      const jostle = over ? 0 : Math.sin(t * 0.7 + i * 2.1) * 0.35;
      const tx = (pos[i]! - ref) * STEP + jostle + (over && s.winner === i ? 7 : 0);
      const a = Math.max(-16, Math.min(boosting ? 46 : 30, (tx - c.x) * 6.5 - c.v * 4.2));
      c.v += a * dt; c.x += c.v * dt;
      c.g.position.x = c.x;
      // A quick steer out and back as a car surges past.
      c.g.rotation.y = damp(c.g.rotation.y, Math.max(-0.06, Math.min(0.06, c.v * 0.012)) * (laneZ(i, n) >= 0 ? 1 : -1), 6, dt);
      for (const w of c.wheels) w.rotation.z -= ((speed + c.v) * dt) / 0.3;
      c.body.rotation.z = damp(c.body.rotation.z, Math.max(-0.05, Math.min(0.05, a * 0.004)), 8, dt);
      c.body.position.y = Math.sin(t * 42 + i) * 0.006 + Math.sin(odo * 3 + i) * 0.004 * Math.min(1, speed + Math.abs(c.v));
      c.flames.forEach((f, j) => { f.visible = boosting; f.scale.set(1, 0.7 + Math.random() * 0.8, 1); f.position.x = -1.5 - f.scale.y * 0.25; (f.material as THREE.MeshBasicMaterial).color.setHSL(0.07 + Math.random() * 0.05, 1, 0.55 + j * 0.02); });
    }
    // A chase camera behind the car at the back, looking down the track at the leader.
    const xs = cars.slice(0, n).map((c) => c.x);
    const back = Math.min(...xs), front = Math.max(...xs), mid = (back + front) / 2;
    const wide = camera.aspect > 1.2;
    // Never so far back that the leader is a dot: a car far behind drops out of view.
    // At the end it holds where it is, to watch the winner cross the line with the others behind.
    if (!over) endCam = null;
    else endCam ??= Math.min(fx - 9, camera.position.x);
    camera.position.x = damp(camera.position.x, endCam ?? Math.max(back - (wide ? 8.5 : 8), front - 22), 3, dt);
    camera.position.y = damp(camera.position.y, wide ? 3.5 : 3.8, 3, dt);
    camera.position.z = damp(camera.position.z, wide ? 3.6 : 0, 3, dt);
    look.set(over ? Math.min(front + 4, fx + 6) : Math.max(back + 8, front + 4), 0, wide ? -0.8 : 0);
    camera.lookAt(look);
    st.sun.position.set(mid + 8, 14, 9); st.sun.target.position.set(mid, 0, 0);
    if (last && finish.visible) bounceCrowd(fans, t, over ? 1 : 0.2 + 0.8 * clamp01((lead - s.target + 4) / 4));
  };
}

// ---------------------------------------------------------------- penalty shootout

const SPOT = 11, POST = 3.66, BAR = 2.44;

function ballTexture() {
  return canvasTexture(256, 128, (g) => {
    g.fillStyle = "#f8fafc"; g.fillRect(0, 0, 256, 128);
    g.fillStyle = "#111827";
    for (const [x, y] of [[20, 64], [84, 30], [84, 98], [148, 64], [212, 30], [212, 98], [52, 8], [180, 120], [116, 120], [244, 64]] as const) {
      g.beginPath();
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 - Math.PI / 2; g.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14); }
      g.fill();
    }
  });
}

function net() {
  const pts: number[] = [];
  const seg = (a: number[], b: number[]) => pts.push(...a, ...b);
  const D = 2, TOP = 2.2, step = 0.22;
  for (let x = -POST; x <= POST + 0.01; x += step) { seg([x, BAR, 0], [x, TOP, -D]); seg([x, TOP, -D], [x, 0, -D]); }
  for (let y = 0; y <= TOP; y += step) seg([-POST, y, -D], [POST, y, -D]);
  for (let u = 0; u <= 1.001; u += step / D) { const z = -D * u, y = lerp(BAR, TOP, u); seg([-POST, y, z], [POST, y, z]); }
  for (const x of [-POST, POST]) {
    for (let z = 0; z >= -D - 0.01; z -= step) seg([x, 0, z], [x, lerp(BAR, TOP, -z / D), z]);
    for (let y = 0; y <= BAR; y += step) seg([x, y, 0], [x, Math.min(y, TOP), -D]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#e2e8f0", transparent: true, opacity: 0.55 }));
}

function shootout(st: Stage): Update {
  const { scene, camera } = st;
  scene.background = skyTexture("#3f87d6", "#d8ecff");
  scene.fog = new THREE.Fog("#cfe3f5", 40, 110);
  ground(st, 90, 70, 0, 8, 14, [1, 1]);
  scene.add(paint(46, 0.12, 0, 0), paint(0.12, 5.5, -9.16, 2.75), paint(0.12, 5.5, 9.16, 2.75), paint(18.44, 0.12, 0, 5.5),
    paint(0.12, 16.5, -20.16, 8.25), paint(0.12, 16.5, 20.16, 8.25), paint(40.44, 0.12, 0, 16.5));
  const spot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), mat("#f8fafc")); spot.rotation.x = -Math.PI / 2; spot.position.set(0, 0.013, SPOT);
  const arc = new THREE.Mesh(new THREE.RingGeometry(9.09, 9.21, 48, 1, Math.PI + 0.645, Math.PI - 1.29), mat("#f8fafc"));
  arc.rotation.x = -Math.PI / 2; arc.position.set(0, 0.012, SPOT);
  scene.add(spot, arc);
  const white = mat("#ffffff", { roughness: 0.4 });
  const goal = new THREE.Group();
  for (const x of [-POST, POST]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, BAR, 12), white); p.position.set(x, BAR / 2, 0); goal.add(p); }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, POST * 2 + 0.12, 12), white); bar.rotation.z = Math.PI / 2; bar.position.y = BAR;
  goal.add(bar);
  shadowed(goal);
  goal.add(net());
  scene.add(goal);
  const boards = ["#1d4ed8", "#f59e0b", "#059669", "#dc2626", "#7c3aed", "#0891b2"];
  for (let i = 0; i < 8; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(5, 0.9, 0.12), mat(boards[i % boards.length]!, { emissive: boards[i % boards.length]!, emissiveIntensity: 0.25 })); b.position.set(-20 + i * 5.05 + 2.5, 0.45, -4.6); scene.add(shadowed(b)); }
  const fans = crowd({ x0: -20, x1: 20, z: -7, rows: 6, dir: -1, spacing: 0.6 });
  scene.add(fans.group);

  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), mat("#ffffff", { map: ballTexture(), roughness: 0.5 }));
  ball.castShadow = true;
  scene.add(ball);
  const kicker = new Person({ shirt: "#888", socks: "#f8fafc" });
  const keeper = new Person({ shirt: "#888", gloves: "#f8fafc", socks: "#111827" });
  scene.add(kicker.root, keeper.root);
  const K0 = new THREE.Vector3(-0.85, 0, 13.3), K1 = new THREE.Vector3(-0.16, 0, 11.48);
  const hands = new THREE.Vector3(), h2 = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();
  let prevKick: Kick | null = null;

  const reset = () => {
    kicker.root.position.copy(K0); kicker.root.rotation.y = Math.PI; kicker.tilt.rotation.set(0, 0, 0);
    kicker.pose({}); kicker.snap();
    keeper.root.position.set(0, 0, 0.35); keeper.root.rotation.y = 0; keeper.tilt.rotation.set(0, 0, 0);
    ball.position.set(0, 0.11, SPOT);
  };
  reset();
  camera.position.set(0.35, 2.3, 19);
  const look = new THREE.Vector3(0, 1.0, 4);

  return (dt, raw, t, last) => {
    const s = raw as ShootState;
    kicker.shirt.color.set(s.colors[s.kicker] ?? "#888");
    keeper.shirt.color.set(s.colors[1 - s.kicker] ?? "#888");
    const k = s.kick;
    if (k !== prevKick) { if (!k) reset(); prevKick = k; }
    let excite = 0.15;
    if (!k) {
      // Waiting for the answer: the keeper sways on the line, the shooter stands over the ball.
      keeper.root.position.x = Math.sin(t * 2.1) * 0.35;
      keeper.root.position.y = Math.abs(Math.sin(t * 4.2)) * 0.04;
      keeper.pose({ drop: 0.2, lean: 0.28, head: -0.2, shLx: -0.5, shRx: -0.5, shLz: 0.75, shRz: -0.75, elL: -0.5, elR: -0.5, hipL: -0.35, knL: 0.6, hipR: -0.35, knR: 0.6 });
      kicker.pose({ lean: 0.05 + Math.sin(t * 1.6) * 0.02, shLz: 0.15, shRz: -0.15, elL: -0.2, elR: -0.2, hipL: -0.05, knL: 0.08, hipR: 0.1, knR: 0.1 });
      kicker.root.position.copy(K0);
      ball.position.set(0, 0.11, SPOT);
    } else {
      const a = since(k.at);
      const D = k.goal ? -k.dir : k.dir; // the keeper guesses wrong on a goal
      // The run-up and the kick.
      const run = phase(a, 0, 0.66);
      kicker.root.position.lerpVectors(K0, K1, run);
      kicker.root.rotation.y = Math.PI + 0.25 * (1 - run);
      if (a < 0.66) kicker.pose(runPose(a * 15, 1));
      else if (a < 0.76) kicker.pose({ lean: -0.1, shLz: 0.9, shRz: -0.5, hipL: -0.25, knL: 0.35, hipR: 0.95, knR: 1.4, drop: 0.08 });
      else if (a < 1.3) kicker.pose({ lean: -0.22, shLz: 1.0, shRz: -0.7, shLx: -0.3, hipL: -0.1, knL: 0.2, hipR: -1.45, knR: 0.12, drop: 0.04 });
      else if (k.goal) {
        // Off to the corner flag with both arms up, out of the way of the net.
        const c = phase(a, 1.3, 2.5);
        kicker.root.position.set(lerp(K1.x, -k.dir * 4.2, c), 0, lerp(K1.z, 9.2, c));
        kicker.root.rotation.y = Math.atan2(-k.dir * 4.2 - K1.x, 9.2 - K1.z) * (c < 1 ? 1 : 0) + (c < 1 ? 0 : Math.PI * 0.75 * -k.dir);
        const { shLx: _a, shRx: _b, elL: _c, elR: _d, ...legs } = runPose(a * 13, c < 1 ? 1 : 0);
        kicker.pose({ ...legs, ...cheerPose(t), lean: -0.05 });
        kicker.root.position.y = c >= 1 ? Math.abs(Math.sin(t * 7)) * 0.3 : 0;
        excite = 1;
      }
      else {
        // Hands on head, turning away to the side so the save can be seen.
        const c = phase(a, 1.3, 2.2);
        kicker.root.position.set(lerp(K1.x, K1.x - 1.3, c), 0, lerp(K1.z, 12.4, c));
        kicker.root.rotation.y = lerp(Math.PI, Math.PI * 0.35, c);
        kicker.pose({ ...runPose(a * 9, c < 1 ? 0.5 : 0), shLx: -2.7, shRx: -2.7, shLz: 0.75, shRz: -0.75, elL: -2.4, elR: -2.4, head: 0.4, lean: 0.2 });
      }
      kicker.update(dt, a < 1.3 ? 26 : 9);
      // The keeper dives.
      const u = phase(a, 0.76, 1.25);
      keeper.root.position.x = D * 0.55 * u;
      keeper.root.position.y = Math.sin(Math.PI * Math.min(1, u)) * 0.45;
      keeper.tilt.rotation.z = -D * 1.38 * u;
      if (a < 0.76) keeper.pose({ drop: 0.26, lean: 0.3, shLx: -0.5, shRx: -0.5, shLz: 0.7, shRz: -0.7, elL: -0.5, elR: -0.5, hipL: -0.4, knL: 0.8, hipR: -0.4, knR: 0.8 });
      else if (!k.goal && a > 1.45) keeper.pose({ shLx: -1.5, shRx: -1.5, shLz: -0.3, shRz: 0.3, elL: -1.6, elR: -1.6, lean: 0.25, hipL: -0.5, knL: 0.9, hipR: -0.2, knR: 0.5 });
      else keeper.pose({ shLx: -2.95, shRx: -2.95, shLz: D * 0.25, shRz: D * 0.25, elL: -0.15, elR: -0.15, hipL: 0.1, hipR: -0.2, knR: 0.3 });
      keeper.update(dt, 16);
      // The ball.
      keeper.handL.getWorldPosition(hands); keeper.handR.getWorldPosition(h2); hands.add(h2).multiplyScalar(0.5);
      const fl = phase(a, 0.76, 1.32);
      if (a < 0.76) ball.position.set(0, 0.11, SPOT);
      else if (k.goal) {
        from.set(0, 0.11, SPOT); to.set(k.dir * 2.75, 0.35 + k.height * 1.75, -0.05);
        if (a < 1.32) {
          const lin = clamp01((a - 0.76) / 0.56);
          ball.position.lerpVectors(from, to, lin);
          ball.position.y += Math.sin(Math.PI * lin) * 0.6;
        } else {
          const n = phase(a, 1.32, 1.7);
          ball.position.set(lerp(to.x, k.dir * 3.05, n), Math.max(0.11, lerp(to.y, 0.11, phase(a, 1.4, 2.0)) + Math.abs(Math.sin(n * 3)) * 0.1 * (1 - n)), lerp(to.z, -1.8, n));
          excite = 1;
        }
      } else {
        from.set(0, 0.11, SPOT); to.set(D * 2.3, 0.6 + k.height * 0.8, 0.5);
        const lin = clamp01((a - 0.76) / 0.56);
        ball.position.lerpVectors(from, to, lin);
        ball.position.y += Math.sin(Math.PI * lin) * 0.5;
        // In the gloves at the end of the flight, and held there.
        const grab = phase(a, 1.05, 1.3);
        if (grab > 0) ball.position.lerp(hands, grab);
        excite = a > 1.3 ? 0.7 : 0.4;
      }
      if (fl > 0 && fl < 1) ball.rotation.x -= dt * 18;
    }
    if (!k) { kicker.update(dt, 8); keeper.update(dt, 8); kicker.root.position.y = 0; }
    if (last) bounceCrowd(fans, t, excite);
    // Behind the shooter; in to the goal as the ball flies. A narrow view stands further back.
    const zoom = k ? phase(since(k.at), 0.5, 1.3) : 0;
    const back = camera.aspect < 1.2 ? 1.6 : 0;
    camera.position.z = damp(camera.position.z, 17.4 + back - zoom * 3.4, 3, dt);
    camera.position.x = damp(camera.position.x, 0.35 - zoom * 0.35, 3, dt);
    camera.position.y = 2.1 + back * 0.15;
    camera.lookAt(look);
  };
}

// ---------------------------------------------------------------- boxing

const RING_Y = 0.9;

function boxing(st: Stage): Update {
  const { scene, camera, sun, hemi } = st;
  scene.background = skyTexture("#05070f", "#1e2433");
  hemi.intensity = 0.55; hemi.color.set("#c7d2fe"); hemi.groundColor.set("#1f2937");
  sun.position.set(1.5, 14, 3); sun.intensity = 2.6;
  const s2 = sun.shadow.camera; s2.left = -6; s2.right = 6; s2.top = 6; s2.bottom = -6; s2.updateProjectionMatrix();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), mat("#1f2430", { roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);
  const canvasTex = canvasTexture(512, 512, (g) => {
    g.fillStyle = "#dfe7f2"; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "#94a3b8"; g.lineWidth = 10; g.strokeRect(24, 24, 464, 464);
    g.fillStyle = "rgba(30,58,138,.18)"; g.beginPath(); g.arc(256, 256, 90, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.04})`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
  });
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(7, RING_Y - 0.06, 7), mat("#111827"));
  skirt.position.y = (RING_Y - 0.06) / 2;
  const mat_ = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.08, 6.6), [mat("#1e3a8a"), mat("#1e3a8a"), mat("#ffffff", { map: canvasTex, roughness: 0.85 }), mat("#1e3a8a"), mat("#1e3a8a"), mat("#1e3a8a")]);
  mat_.position.y = RING_Y - 0.04; mat_.receiveShadow = true;
  scene.add(shadowed(skirt, true, true), mat_);
  const posts: THREE.MeshStandardMaterial[] = [];
  for (const x of [-3, 3]) for (const z of [-3, 3]) {
    const pm = mat("#e5e7eb", { roughness: 0.4 });
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 12), mat("#9ca3af", { metalness: 0.6, roughness: 0.3 })); p.position.set(x, RING_Y + 0.8, z);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.3, 0.24), pm); pad.position.set(x, RING_Y + 0.75, z);
    scene.add(shadowed(p), shadowed(pad));
    posts.push(pm);
  }
  const ropeM = [mat("#dc2626"), mat("#f8fafc"), mat("#1d4ed8")];
  [0.42, 0.82, 1.22].forEach((h, r) => {
    for (const [x, z, rot] of [[0, 3, 0], [0, -3, 0], [3, 0, 1], [-3, 0, 1]] as const) {
      const rp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 6, 8), ropeM[r]!);
      rp.rotation.z = Math.PI / 2; if (rot) rp.rotation.y = Math.PI / 2;
      rp.position.set(x, RING_Y + h, z); rp.castShadow = true;
      scene.add(rp);
    }
  });
  const sides = [
    crowd({ x0: -8, x1: 8, z: -6.5, rows: 5, dir: -1, y0: 0 }),
    crowd({ x0: -7, x1: 7, z: -6.5, rows: 5, dir: -1, y0: 0 }),
    crowd({ x0: -7, x1: 7, z: -6.5, rows: 5, dir: -1, y0: 0 })
  ];
  sides[1]!.group.rotation.y = Math.PI / 2; sides[2]!.group.rotation.y = -Math.PI / 2;
  for (const c of sides) scene.add(c.group);
  // Lamps over the ring.
  for (const x of [-2.5, 2.5]) { const l = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.6), mat("#ffffff", { emissive: "#fff8e1", emissiveIntensity: 2 })); l.position.set(x, 7, 0); scene.add(l); }

  const boxers = [0, 1].map((i) => {
    const p = new Person({ shirt: "#888", bare: true, shorts: "#888", gloves: "#888", socks: "#f8fafc" });
    p.root.rotation.y = i === 0 ? Math.PI / 2 : -Math.PI / 2;
    scene.add(p.root);
    return p;
  });
  const back = [0, 0], backV = [0, 0];
  const spark = new THREE.Sprite(new THREE.SpriteMaterial({
    map: canvasTexture(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,220,80,.9)"); gr.addColorStop(1, "rgba(255,120,0,0)");
      g.fillStyle = gr; g.beginPath();
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, r = k % 2 ? 26 : 64; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
      g.fill();
    }), transparent: true, depthWrite: false
  }));
  spark.visible = false;
  scene.add(spark);
  const headPos = new THREE.Vector3(), look2 = new THREE.Vector3(), aim = new THREE.Vector3(), gl = new THREE.Vector3(), elPole = new THREE.Vector3();
  const look = new THREE.Vector3(0, RING_Y + 0.95, 0);
  let koPull = 0;

  return (dt, raw, t, last) => {
    const s = raw as BoxState;
    posts.forEach((pm, k) => pm.color.set(s.colors[k < 2 ? 0 : 1] ?? "#fff"));
    const hitAge = s.hit ? since(s.hit.at) : 99;
    const combo = (s.hit?.dmg ?? 0) >= 20;
    // A punch is thrown: wind-up, step in with the arm driving out to the head (contact),
    // then back to guard. A combo follows the straight right with a left hook.
    const HIT1 = 0.17, HIT2 = 0.5;
    const punchEnd = combo ? 0.78 : 0.45;
    boxers.forEach((p, i) => {
      const c = s.colors[i] ?? "#888";
      p.shorts.color.set(c); p.gloves?.color.set(c);
      const dir = i === 0 ? 1 : -1; // towards the other boxer
      const hp = s.health[i] ?? 100;
      const attacking = s.hit && s.hit.on !== i && hitAge < punchEnd;
      const struck = s.hit && s.hit.on === i && ((hitAge > HIT1 && hitAge < HIT1 + 0.32) || (combo && hitAge > HIT2 && hitAge < HIT2 + 0.36));
      const guard = { lean: 0.14, drop: 0.1, head: 0.1, shLx: -0.55, shRx: -0.55, shLz: -0.28, shRz: 0.28, elL: -2.15, elR: -2.15, hipL: -0.32, knL: 0.38, hipR: 0.22, knR: 0.32 };
      let step = 0, rate = 14, strike = 0, right = true;
      if (s.ko !== null) {
        if (s.ko === i) {
          p.pose({ shLx: -0.6, shRx: -0.9, shLz: 0.9, shRz: -0.9, elL: -0.3, elR: -0.2, head: -0.4, hipL: -0.6, knL: 0.9, hipR: -0.3, knR: 0.5 });
          p.tilt.rotation.x = damp(p.tilt.rotation.x, -1.5, 3.2, dt);
        } else { p.pose({ ...cheerPose(t), lean: -0.05 }); p.root.position.y = RING_Y + Math.abs(Math.sin(t * 6)) * 0.22; }
      } else if (attacking) {
        rate = 34;
        if (hitAge < HIT1 - 0.09) p.pose({ ...guard, shRx: -0.3, elR: -2.35, twist: 0.3, lean: 0.1 }); // load up
        else if (hitAge < HIT1 + 0.08) p.pose({ ...guard, shRx: -1.78, shRz: 0.06, elR: -0.02, twist: -0.6, lean: 0.34, head: 0.18, hipR: -0.1, knR: 0.15 }); // straight right lands
        else if (combo && hitAge < HIT2 - 0.1) p.pose({ ...guard, shLx: -0.85, shLz: -0.1, elL: -1.95, twist: -0.45, lean: 0.2 }); // load the hook
        else if (combo && hitAge < HIT2 + 0.1) p.pose({ ...guard, shLx: -1.55, shLz: -1.2, elL: -1.3, twist: 0.65, lean: 0.28, head: 0.15 }); // left hook lands
        else { p.pose(guard); rate = 16; }
        // The step in: forward as the punch goes out, back as it comes home.
        const out = (h: number) => clamp01((hitAge - (h - 0.12)) / 0.1) * (1 - clamp01((hitAge - (h + 0.08)) / 0.18));
        const e1 = out(HIT1), e2 = combo ? out(HIT2) : 0;
        step = 0.42 * Math.max(e1, e2);
        strike = Math.max(e1, e2); right = e1 >= e2;
      } else if (struck) {
        p.pose({ ...guard, head: -0.7, lean: -0.42, twist: hitAge > HIT2 ? -0.5 : 0.25, shLz: 0.1, shRz: -0.1, elL: -1.6, elR: -1.6 });
        rate = 26;
      } else {
        const wobble = hp < 35 ? Math.sin(t * 3.1 + i) * 0.16 : 0;
        p.pose({ ...guard, side: wobble, drop: guard.drop + (hp < 35 ? 0.06 : 0) });
      }
      // Knocked back at the moment of contact.
      if (s.hit && s.hit.on === i && s.ko === null) for (const h of combo ? [HIT1, HIT2] : [HIT1]) if (hitAge >= h && hitAge - dt < h) backV[i] = (backV[i] ?? 0) - (2.6 + s.hit.dmg * 0.06);
      backV[i] = (backV[i] ?? 0) + (-30 * (back[i] ?? 0) - 7 * (backV[i] ?? 0)) * dt;
      back[i] = Math.max(-0.45, (back[i] ?? 0) + (backV[i] ?? 0) * dt);
      p.update(dt, rate);
      const bob = s.ko === null ? Math.abs(Math.sin(t * 4.2 + i * 1.7)) * 0.035 : 0;
      p.root.position.x = -dir * 0.74 + dir * step + dir * (back[i] ?? 0) + Math.sin(t * 1.3 + i) * 0.05;
      if (s.ko === null || s.ko === i) p.root.position.y = RING_Y + bob;
      p.root.position.z = Math.sin(t * 0.9 + i * 2) * 0.08;
      if (s.ko === null) p.tilt.rotation.x = damp(p.tilt.rotation.x, 0, 6, dt);
      // The glove is driven to the other boxer's head as the punch goes out, so it lands.
      if (strike > 0.01 && s.ko === null) {
        p.root.updateMatrixWorld(true);
        const [sh, el, glove] = right ? [p.shR, p.elR, p.handR] : [p.shL, p.elL, p.handL];
        boxers[1 - i]!.head.getWorldPosition(aim); aim.y -= 0.03;
        glove.getWorldPosition(gl);
        aim.lerpVectors(gl, aim, strike);
        // Elbow down for the straight, out to the side for the hook.
        const outward = (i === 0 ? 1 : -1) * (right ? 1 : -1);
        sh.getWorldPosition(elPole); elPole.y -= right ? 0.4 : 0.05; elPole.z += outward * (right ? 0.25 : 0.5);
        reach(sh, el, aim, elPole);
      }
    });
    // The spark where the glove lands.
    const landed = s.hit ? (hitAge >= HIT1 && hitAge < HIT1 + 0.26 ? HIT1 : combo && hitAge >= HIT2 && hitAge < HIT2 + 0.26 ? HIT2 : null) : null;
    if (s.hit && landed !== null) {
      const atk = boxers[1 - s.hit.on]!;
      (landed === HIT1 ? atk.handR : atk.handL).getWorldPosition(headPos);
      boxers[s.hit.on]!.head.getWorldPosition(look2);
      spark.position.copy(headPos).lerp(look2, 0.35);
      const u = (hitAge - landed) / 0.26;
      spark.scale.setScalar(0.25 + u * (0.6 + (s.hit.dmg - 10) * 0.025));
      (spark.material as THREE.SpriteMaterial).opacity = 1 - u;
      spark.visible = true;
    } else spark.visible = false;
    if (last) for (const c of sides) bounceCrowd(c, t, s.ko !== null ? 1 : hitAge < 1 ? 0.7 : 0.2);
    // A slow swing round the ring; a little shake on every punch. Closer in a narrow view.
    const ang = Math.sin(t * 0.17) * 0.5;
    // On a knock-out, back off and turn to the boxer on the canvas.
    koPull = damp(koPull, s.ko !== null ? 1 : 0, 2, dt);
    look.x = (s.ko === 0 ? -1 : s.ko === 1 ? 1 : 0) * 1.1 * koPull;
    const r = (camera.aspect < 1.2 ? 6.2 : 7.2) + koPull * 2;
    const shake = landed !== null && hitAge - landed < 0.12 ? (Math.random() - 0.5) * 0.07 : 0;
    camera.position.set(Math.sin(ang) * r + shake, RING_Y + 1.9 + shake, Math.cos(ang) * r);
    camera.lookAt(look);
  };
}

const BUILD: Record<SceneName, (st: Stage) => Update> = { tug, arm, car: race, shootout, boxing };

/** A graphics "card" that is really the processor drawing: far too slow for these scenes. */
function softwareOnly(st: Stage) {
  try { if (localStorage.getItem("ss-board-3d-force") === "1") return false; } catch { /* storage off */ }
  const gl = st.renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

/**
 * Draws a scene into `host` until the returned function is called. Throws when WebGL is not
 * available or only drawn in software. Calls `tooSlow` if the panel cannot keep up even at the
 * lowest detail, so the game can go back to the flat drawing.
 */
export function mount(host: HTMLElement, name: SceneName, get: () => unknown, tooSlow: () => void = () => {}): () => void {
  const st = makeStage(host);
  if (softwareOnly(st)) { st.dispose(); throw new Error("WebGL is drawn in software on this device"); }
  const update = BUILD[name](st);
  const start = performance.now();
  let raf = 0, last = start, alive = true, level = 0, spent = 0, frames = 0, windowStart = start + 1200;
  const loop = (now: number) => {
    if (!alive) return;
    // A frame's timestamp can be a little before `last` (it is when the frame began): never step backwards.
    const gap = Math.max(0, now - last); last = Math.max(last, now);
    // Slow panels draw few frames: the movement keeps real time in small steps (up to a quarter second).
    let dt = Math.min(0.25, gap / 1000);
    const state = get();
    while (dt > 0.034) { update(0.033, state, now / 1000 - dt, false); dt -= 0.033; }
    update(dt, state, now / 1000, true);
    st.renderer.render(st.scene, st.camera);
    // Keep it smooth. Every 2 seconds: below about 45 frames a second, step down (fewer pixels, then
    // no shadows, then fewer pixels again); still under 20 at the lowest step, give up on 3D. Never
    // back up, so it does not flicker between levels. Pauses (a hidden tab) and the first moments
    // while the scene starts are not counted.
    if (now > windowStart && gap < 1000) { spent += gap; frames++; }
    if (now - windowStart > 2000 && frames >= 4) {
      const ms = spent / frames;
      // Hopeless (under about 12 frames a second): go straight back to the flat drawing.
      if (ms > 80) { alive = false; tooSlow(); return; }
      if (ms > 22 && level < 3) {
        level++;
        if (level === 1) st.setQuality(0.8);
        else if (level === 2) {
          st.renderer.shadowMap.enabled = false;
          st.scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true)); });
        } else st.setQuality(0.62);
      } else if (ms > 50 && level >= 3) { alive = false; tooSlow(); return; }
      spent = 0; frames = 0; windowStart = now;
    }
    raf = requestAnimationFrame(loop);
  };
  update(0.016, get(), performance.now() / 1000, true);
  st.renderer.render(st.scene, st.camera);
  raf = requestAnimationFrame(loop);
  return () => { alive = false; cancelAnimationFrame(raf); st.dispose(); };
}
