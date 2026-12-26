import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { JellyWorld } from './physics.js';
import { createSkin } from './skin.js';
import { SPECIES, buildAnimal } from './animals.js';
import { createFace } from './face.js';
import * as sfx from './audio.js';
import { createEffects, createDizzyStars } from './effects.js';
import { createDreamWorld } from './environment.js';
import { createBubbleWrap } from './bubblewrap.js';
import { jellyMaterial } from './jelly-material.js';

export const HALF_X = 3;
export const HALF_Z = 2;
export const WALL_T = 0.26;
const MAX_TOYS = 24;
const MIN_TOYS = 6;
const INITIAL_TOYS = 10;
const rand = (a, b) => a + Math.random() * (b - a);

const HINTS = {
  squish: '轻点戳一下 · 按住压扁 · 拖拽拉长 · 按住空地撒糖',
  bubbles: '点按或划过泡泡，把它们全部戳破 · 戳完自动补满',
};

export function createCore(canvas) {
  const cleanups = [];
  function on(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }
  const viewW = () => window.innerWidth || 1;
  const viewH = () => window.innerHeight || 1;

  let reducedMotion = false;
  try {
    if (typeof window.matchMedia === 'function') {
      const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotion = !!motionQuery.matches;
    }
  } catch (e) { /* ignore */ }

  // ---------- renderer ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  // updateStyle=false: keep the CSS size from the page (100% of the viewport) so rotation and
  // resize don't leave the canvas stuck at the initial pixel dimensions.
  renderer.setSize(viewW(), viewH(), false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(33, viewW() / viewH(), 0.1, 120);
  const camHome = new THREE.Vector3(0, 5.4, 10.8);
  camera.position.copy(camHome);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.55, -0.5);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.7;
  controls.minDistance = 5;
  controls.maxDistance = 20;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.enabled = false;

  // Tray corners relative to the home camera: |x|/depth and |y|/depth. updateFraming uses these
  // to fit the whole tray inside the safe box for any viewport aspect (not just landscape).
  const fitFwd = new THREE.Vector3().subVectors(controls.target, camHome).normalize();
  const fitRight = new THREE.Vector3().crossVectors(fitFwd, new THREE.Vector3(0, 1, 0)).normalize();
  const fitUp = new THREE.Vector3().crossVectors(fitRight, fitFwd).normalize();
  let trayRatioX = 0;
  let trayRatioY = 0;
  {
    const ex = HALF_X + WALL_T;
    const ez = HALF_Z + WALL_T;
    const v = new THREE.Vector3();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const sy of [0, 0.5]) {
      v.set(sx * ex - camHome.x, sy - camHome.y, sz * ez - camHome.z);
      const depth = v.dot(fitFwd);
      if (depth <= 0.01) continue;
      trayRatioX = Math.max(trayRatioX, Math.abs(v.dot(fitRight)) / depth);
      trayRatioY = Math.max(trayRatioY, Math.abs(v.dot(fitUp)) / depth);
    }
  }

  // ---------- world ----------
  const env = createDreamWorld({ scene, renderer });
  const { tray, rims } = env;
  const trayInv = new THREE.Matrix4();
  const world = new JellyWorld({ halfX: HALF_X, halfZ: HALF_Z, wallThickness: WALL_T });
  const fx = createEffects(tray);
  const bubbleWrap = createBubbleWrap({ scene, camera, renderer });

  // ---------- state / hud hooks ----------
  const core = {
    renderer, scene, camera, controls, env, world, fx, bubbleWrap, tray, rims, trayInv,
    state: { mode: 'squish', paused: false, visible: true, scene: 'feed' },
    heldToy: null,
  };
  let hudListener = null;
  let hintText = HINTS.squish;
  let hintShownAt = performance.now();
  let hintFadeAt = hintShownAt + 9000;
  let hintSeq = 0;
  let statusLabel = '软糖';
  let statusValue = String(INITIAL_TOYS);
  let statusProgress = null;
  let statusBumpAt = 0;
  let statusBumpSeq = 0;
  let modeChangedAt = 0;
  let prevMode = 'squish';

  function notifyHud() {
    if (hudListener) hudListener();
  }
  core.subscribeHud = (fn) => { hudListener = fn; };
  core.getHudState = () => ({
    mode: core.state.mode,
    paused: core.state.paused,
    scene: core.state.scene,
    hintText, hintShownAt, hintFadeAt, hintSeq,
    statusLabel, statusValue, statusProgress, statusBumpAt, statusBumpSeq,
    modeChangedAt, prevMode,
  });

  function showHint(text, hold = 8000) {
    hintText = text;
    const now = performance.now();
    hintShownAt = now;
    hintFadeAt = now + hold;
    hintSeq++;
    notifyHud();
  }
  core.showHint = showHint;

  function updateSquishStatus() {
    statusLabel = '软糖';
    statusValue = String(toys.length);
    statusProgress = null;
    notifyHud();
  }
  function updateBubbleStatus() {
    const p = bubbleWrap.progress;
    statusLabel = '已戳破';
    statusValue = `${p.popped}/${p.total}`;
    statusProgress = p.total ? (p.popped / p.total) : 0;
    notifyHud();
  }

  // ---------- toys ----------
  const toys = [];
  let maxToys = MAX_TOYS;
  let mode = 'squish';

  function dizzy(a, seconds) {
    a.face.setExpression('dizzy', seconds);
    a.dizzyUntil = performance.now() + seconds * 1000;
  }

  function spawn(species, x, z, y = rand(2.6, 3.6)) {
    if (toys.length >= maxToys) return null;
    const data = buildAnimal(species, { scale: rand(0.9, 1.1) });
    const body = world.addBody({
      rest: data.rest,
      radius: data.radius,
      stiffness: rand(0.18, 0.28),
      position: { x, y, z },
      yaw: rand(-0.25, 0.25),
      velocity: { x: 0, y: -1, z: 0 },
    });
    const mesh = new THREE.Mesh(data.geometry, data.material);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    tray.add(mesh);

    const f = data.face;
    const skin = createSkin(body, data.geometry, [f.eyes[0], f.eyes[1], f.cheeks[0], f.cheeks[1], f.mouth], data.binding);
    const face = createFace(f);
    tray.add(face.object);

    const a = {
      data, body, mesh, skin, face,
      stars: createDizzyStars(tray),
      dizzyUntil: 0,
      zTimer: rand(0, 1.5),
      head: new THREE.Vector3(),
      phase: rand(0, 6.28),
      pokes: [],
      squash: 0,
      squashing: false,
      nextHop: rand(3, 9),
      look: null, lookUntil: 0,
      squished: false, squishAt: 0,
      calm: 0, cuddleCd: rand(4, 10), lean: null, leanUntil: 0,
      returnedAt: 0,
    };
    body.toy = a;
    toys.push(a);
    face.setExpression('surprised', 0.6);
    if (mode === 'squish') updateSquishStatus();
    return a;
  }
  core.spawn = spawn;
  core.toys = toys;

  function fellOut(a) {
    fx.poof(a.body.center, a.data.color);
    sfx.pop();
    if (toys.length <= MIN_TOYS) {
      world.place(a.body, { x: rand(-2, 2), y: rand(3.8, 4.8), z: rand(-1.2, 1.2) }, rand(-0.3, 0.3), { x: 0, y: -1, z: 0 });
      a.face.setExpression('surprised', 1);
      return;
    }
    if (core.heldToy === a) { world.release(); core.heldToy = null; }
    if (hovered === a) hovered = null;
    world.removeBody(a.body);
    a.mesh.removeFromParent();
    a.face.dispose();
    a.stars.dispose();
    const i = toys.indexOf(a);
    if (i >= 0) toys.splice(i, 1);
    if (mode === 'squish') updateSquishStatus();
  }

  function disposeToy(a) {
    if (core.heldToy === a) { world.release(); core.heldToy = null; }
    if (hovered === a) hovered = null;
    try { world.removeBody(a.body); } catch (e) { /* already gone */ }
    a.mesh.removeFromParent();
    a.face.dispose();
    a.stars.dispose();
  }

  const queue = [];
  function fillQueue() {
    queue.length = 0;
    for (let i = 0; i < INITIAL_TOYS; i++) queue.push(SPECIES[i % SPECIES.length]);
  }
  fillQueue();

  function dropInitial(delay = 250) {
    for (let i = 0; i < queue.length; i++) {
      const col = i % 5, row = Math.floor(i / 5) % 2, layer = Math.floor(i / 10);
      setTimeout(() => {
        const a = spawn(queue[i], -2.2 + col * 1.1 + rand(-0.15, 0.15), -0.9 + row * 1.6 + rand(-0.15, 0.15), rand(2.6, 3.6) + layer * 1.2);
        if (a) sfx.pop();
      }, delay + i * 150);
    }
  }

  function resetToys() {
    for (const a of [...toys]) disposeToy(a);
    toys.length = 0;
    world.grabRelease?.();
    fillQueue();
    dropInitial(60);
  }

  // ---------- sound + reactions to impacts ----------
  let soundBudget = 0;
  world.onImpact = (body, speed) => {
    const a = body.toy;
    if (!a) return;
    if (speed > 7) dizzy(a, 1.2);
    if (a.returnedAt && performance.now() - a.returnedAt < 3000 && body.grounded) {
      a.returnedAt = 0;
      for (const b of toys) {
        if (b === a || b.body.center.distanceTo(a.body.center) > 1.9 || !b.body.grounded) continue;
        lookAtFor(b, a.head, 1.5);
        setTimeout(() => {
          addVel(b.body, 0, rand(2.2, 3), 0);
          b.face.setExpression('happy', 1.2);
        }, rand(60, 260));
      }
      setTimeout(() => fx.burst(a.head, { count: 4, kinds: ['heart'], speed: 1.6, size: 0.2 }), 250);
    }
    if (speed > 2.2 && soundBudget > 0) {
      soundBudget--;
      sfx.boing(a.data.pitch * 0.85, Math.min(1, speed / 9));
    }
  };

  // ---------- rays & interaction primitives ----------
  const ndc = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const dragPlane = new THREE.Plane();
  const tmp = new THREE.Vector3();
  let hoverPoint = null;
  let hovered = null;
  let lastInput = performance.now();
  const localRay = new THREE.Ray();

  function setNdcFromClient(x, y) {
    ndc.set((x / viewW()) * 2 - 1, -(y / viewH()) * 2 + 1);
  }

  function rayAt(x, y) {
    setNdcFromClient(x, y);
    raycaster.setFromCamera(ndc, camera);
    localRay.copy(raycaster.ray).applyMatrix4(trayInv);
    return localRay;
  }

  function wakeAll() {
    const now = performance.now();
    if (now - lastInput > 20000) for (const a of toys) a.face.setExpression('surprised', 0.8);
    lastInput = now;
  }
  core.wakeAll = wakeAll;

  function addVel(body, x, y, z) {
    for (let i = 0; i < body.n; i++) {
      body.vel[i * 3] += x;
      body.vel[i * 3 + 1] += y;
      body.vel[i * 3 + 2] += z;
    }
  }

  function lookAtFor(a, point, seconds) {
    a.look = point;
    a.lookUntil = performance.now() + seconds * 1000;
  }

  function leanToward(a, target, strength, dt) {
    const b = a.body, c = b.center;
    let dx = target.x - c.x, dz = target.z - c.z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) return;
    dx /= l; dz /= l;
    for (let i = 0; i < b.n; i++) {
      const h = b.pos[i * 3 + 1] - c.y;
      if (h <= 0) continue;
      const k = strength * dt * Math.min(1, h / 0.4);
      b.vel[i * 3] += dx * k;
      b.vel[i * 3 + 2] += dz * k;
    }
  }

  function poke(a, hit, dir) {
    world.poke(a.body, hit.point, dir, 4.5);
    fx.burst(hit.point.clone().addScaledVector(dir, -0.1), { count: 7, kinds: ['heart', 'sparkle', 'droplet'], speed: 2.4, size: 0.26 });
    a.face.setExpression('squint', 0.45);
    a.face.setBlush(1);
    sfx.boing(a.data.pitch, 0.75);
    sfx.squish(a.data.pitch, 0.5);
    const now = performance.now();
    a.pokes = a.pokes.filter((t) => now - t < 2000);
    a.pokes.push(now);
    if (a.pokes.length >= 5) {
      dizzy(a, 1.6);
      fx.burst(a.head, { count: 8, kinds: ['star', 'sparkle'], speed: 2.6 });
      a.pokes.length = 0;
    }
    for (const b of toys) {
      if (b !== a && b.body.center.distanceTo(a.body.center) < 1.6) {
        b.face.setExpression('surprised', 0.5);
        lookAtFor(b, a.head, 1.2);
      }
    }
  }
  core.poke = poke;

  // 从视口 CSS 像素坐标拾取一只软糖：返回 { toy, hit, dir }（dir 为光线方向副本）
  core.pickToy = (x, y) => {
    const ray = rayAt(x, y);
    const hit = world.pick(ray.origin, ray.direction);
    if (!hit) return null;
    return { toy: hit.body.toy, hit, dir: ray.direction.clone() };
  };

  // 从视口 CSS 像素坐标拾取托盘边缘：返回倾斜方向
  core.pickRim = (x, y) => {
    rayAt(x, y);
    const rim = raycaster.intersectObjects(rims, false)[0];
    if (!rim) return null;
    const p = tray.worldToLocal(rim.point.clone());
    const d = Math.abs(p.x) / HALF_X > Math.abs(p.z) / HALF_Z
      ? new THREE.Vector2(Math.sign(p.x), 0)
      : new THREE.Vector2(0, Math.sign(p.z));
    return { dir: d };
  };

  // 地面交点（用于空地撒糖）
  core.floorPointAt = (x, y) => {
    const ray = rayAt(x, y);
    const p = ray.intersectPlane(floorPlane, tmp);
    return p ? p.clone() : null;
  };

  core.hoverAt = (x, y) => {
    const ray = rayAt(x, y);
    const hit = world.pick(ray.origin, ray.direction);
    const a = hit?.body?.toy ?? null;
    hoverPoint = hit ? hit.point.clone() : (ray.intersectPlane(floorPlane, tmp)?.clone() ?? null);
    hover(a);
    return { toy: a, isRim: !a && raycaster.intersectObjects(rims, false).length > 0 };
  };

  function hover(a) {
    if (a === hovered) return;
    hovered = a;
    if (a) {
      a.face.setExpression('happy', 0.7);
      a.face.setBlush(0.6);
    }
  }
  core.clearHover = () => { hoverPoint = null; hover(null); };
  core.setHoverPoint = (p) => { hoverPoint = p; };

  // ---------- detail gestures (primitives; gesture state lives in scenes/detail.js) ----------
  core.startGrab = (toy, hit) => {
    camera.getWorldDirection(tmp).transformDirection(trayInv);
    dragPlane.setFromNormalAndCoplanarPoint(tmp.negate(), hit.point);
    world.grab(toy.body, hit.index, hit.point);
  };

  core.moveGrabTo = (x, y) => {
    rayAt(x, y);
    if (!raycaster.ray.intersectPlane(dragPlane, tmp)) return null;
    tmp.x = THREE.MathUtils.clamp(tmp.x, -HALF_X + 0.2, HALF_X - 0.2);
    tmp.z = THREE.MathUtils.clamp(tmp.z, -HALF_Z + 0.2, HALF_Z - 0.2);
    tmp.y = THREE.MathUtils.clamp(tmp.y, 0.15, 2.4);
    world.moveGrab(tmp);
    return tmp.clone();
  };

  core.releaseGrab = (toy) => {
    world.release();
    if (toy) {
      toy.face.setExpression('surprised', 0.4);
      toy.returnedAt = performance.now();
    }
  };

  core.startSquash = (toy) => {
    toy.squashing = true;
    toy.face.setExpression('squint');
  };
  core.endSquash = (toy) => {
    toy.squashing = false;
    addVel(toy.body, 0, 4 + 6 * toy.squash, 0);
    toy.face.setExpression('happy', 1.0);
    sfx.boing(toy.data.pitch * 1.5, 1);
    sfx.squish(toy.data.pitch * 0.8, 0.8);
    fx.burst(toy.body.center.clone().setY(0.1), { count: 10, kinds: ['star', 'sparkle', 'droplet'], speed: 3.4, size: 0.3 });
  };

  // 泡泡纸：单次点按 / 拖动（拖动只在详情页使用）
  core.bubbleTapAt = (x, y) => {
    rayAt(x, y);
    raycaster.setFromCamera(ndc, camera);
    return bubbleWrap.pointerDown(raycaster);
  };
  core.bubbleDragAt = (x, y) => {
    setNdcFromClient(x, y);
    raycaster.setFromCamera(ndc, camera);
    bubbleWrap.pointerMove(raycaster, true);
  };
  core.bubbleUp = () => bubbleWrap.pointerUp();

  // ---------- tray tilt / rain ----------
  const MAX_TILT = 1.0;
  const TILT_K = 70, TILT_C = 6;
  const tilt = { x: 0, z: 0, vx: 0, vz: 0, wasTilted: false };
  const JOLT_K = 260, JOLT_C = 10;
  const jolt = { y: 0, vy: 0, rx: 0, vrx: 0, rz: 0, vrz: 0 };
  const _joltQ = new THREE.Quaternion(), _joltE = new THREE.Euler();
  let lift = null;
  let rain = null;
  let phoneTilt = null;
  const GRAVITY = new THREE.Vector3(0, -12, 0);
  const _axis = new THREE.Vector3(), _pivot = new THREE.Vector3(), _q = new THREE.Quaternion();
  const camShift = new THREE.Vector3(), _shift = new THREE.Vector3(), _world = new THREE.Vector3();

  core.startLift = (dir, y0) => { lift = { dir, y0, amount: 0 }; };
  core.moveLift = (clientY) => {
    if (!lift) return;
    lift.amount = THREE.MathUtils.clamp((lift.y0 - clientY) * 0.005, -MAX_TILT, MAX_TILT);
    lastInput = performance.now();
  };
  core.stopLift = () => { lift = null; };
  core.setPhoneTilt = (x, z) => { phoneTilt = x == null ? null : { x, z }; };

  core.startRain = (x, y) => {
    const p = core.floorPointAt(x, y);
    if (!p) return false;
    rain = { x: p.x, z: p.z, next: 0 };
    return true;
  };
  core.moveRain = (x, y) => {
    if (!rain) return;
    const p = core.floorPointAt(x, y);
    if (p) { rain.x = p.x; rain.z = p.z; }
  };
  core.stopRain = () => { rain = null; };

  function settleTilt() {
    tilt.x = tilt.z = tilt.vx = tilt.vz = 0;
    tilt.wasTilted = false;
    jolt.y = jolt.vy = jolt.rx = jolt.vrx = jolt.rz = jolt.vrz = 0;
    if (camShift.x !== 0 || camShift.y !== 0 || camShift.z !== 0) {
      camera.position.sub(camShift);
      controls.target.sub(camShift);
      camShift.set(0, 0, 0);
    }
    if (camera.zoom !== 1) {
      camera.zoom = 1;
      camera.updateProjectionMatrix();
    }
    tray.position.set(0, 0, 0);
    tray.quaternion.identity();
    tray.updateMatrixWorld();
    trayInv.identity();
    world.gravity.copy(GRAVITY);
  }
  core.settleTilt = settleTilt;

  function updateTilt(dt) {
    let tx = 0, tz = 0;
    if (mode === 'squish' && lift) { tx = lift.dir.x * lift.amount; tz = lift.dir.y * lift.amount; }
    else if (mode === 'squish' && phoneTilt) { tx = phoneTilt.x; tz = phoneTilt.z; }

    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      tilt.vx += (TILT_K * (tx - tilt.x) - TILT_C * tilt.vx) * h;
      tilt.vz += (TILT_K * (tz - tilt.z) - TILT_C * tilt.vz) * h;
      tilt.x += tilt.vx * h;
      tilt.z += tilt.vz * h;
      jolt.vy -= 12 * h;
      jolt.y += jolt.vy * h;
      if (jolt.y < 0) { jolt.y = 0; jolt.vy = jolt.vy < -0.3 ? -jolt.vy * 0.3 : 0; }
      jolt.vrx += (-JOLT_K * jolt.rx - JOLT_C * jolt.vrx) * h;
      jolt.vrz += (-JOLT_K * jolt.rz - JOLT_C * jolt.vrz) * h;
      jolt.rx += jolt.vrx * h;
      jolt.rz += jolt.vrz * h;
    }
    const angle = Math.min(MAX_TILT * 1.15, Math.hypot(tilt.x, tilt.z));

    if (Math.abs(tilt.x) < 1e-4 && Math.abs(tilt.vx) < 1e-3) { tilt.x = 0; tilt.vx = 0; }
    if (Math.abs(tilt.z) < 1e-4 && Math.abs(tilt.vz) < 1e-3) { tilt.z = 0; tilt.vz = 0; }
    if (Math.abs(jolt.y) < 1e-4 && Math.abs(jolt.vy) < 1e-3) { jolt.y = 0; jolt.vy = 0; }
    if (Math.abs(jolt.rx) < 1e-4 && Math.abs(jolt.vrx) < 1e-3) { jolt.rx = 0; jolt.vrx = 0; }
    if (Math.abs(jolt.rz) < 1e-4 && Math.abs(jolt.vrz) < 1e-3) { jolt.rz = 0; jolt.vrz = 0; }
    if (
      tilt.x === 0 && tilt.z === 0 && tilt.vx === 0 && tilt.vz === 0 &&
      jolt.y === 0 && jolt.vy === 0 && jolt.rx === 0 && jolt.vrx === 0 && jolt.rz === 0 && jolt.vrz === 0 &&
      camShift.x === 0 && camShift.y === 0 && camShift.z === 0 &&
      tray.position.x === 0 && tray.position.y === 0 && tray.position.z === 0 &&
      tray.quaternion.x === 0 && tray.quaternion.y === 0 && tray.quaternion.z === 0 && tray.quaternion.w === 1 &&
      camera.zoom === 1
    ) {
      return;
    }

    if (angle < 1e-4) {
      tray.position.set(0, 0, 0);
      tray.quaternion.identity();
    } else {
      const ux = tilt.x / Math.hypot(tilt.x, tilt.z), uz = tilt.z / Math.hypot(tilt.x, tilt.z);
      const ex = HALF_X + WALL_T, ez = HALF_Z + WALL_T;
      const reach = Math.min(ex / Math.max(Math.abs(ux), 1e-6), ez / Math.max(Math.abs(uz), 1e-6));
      _pivot.set(-ux * reach, -0.16, -uz * reach);
      tray.quaternion.setFromAxisAngle(_axis.set(-uz, 0, ux), angle);
      tray.position.copy(_pivot).sub(_pivot.clone().applyQuaternion(tray.quaternion));
    }
    tray.updateMatrixWorld();
    _shift.set(0, 0.2, 0).applyMatrix4(tray.matrixWorld);
    tray.position.y += jolt.y;
    tray.quaternion.multiply(_joltQ.setFromEuler(_joltE.set(jolt.rx, 0, jolt.rz)));
    tray.updateMatrixWorld();
    trayInv.copy(tray.matrixWorld).invert();
    world.gravity.copy(GRAVITY).applyQuaternion(_q.copy(tray.quaternion).invert());

    _shift.y -= 0.2;
    _shift.multiplyScalar(0.85);
    camera.position.add(_shift).sub(camShift);
    controls.target.add(_shift).sub(camShift);
    camShift.copy(_shift);
    const zoom = 1 / (1 + 0.6 * angle);
    if (zoom !== camera.zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }

    if (mode !== 'squish') { tilt.wasTilted = false; return; }

    if (!tilt.wasTilted && angle > 0.28) {
      tilt.wasTilted = true;
      for (const a of toys) a.face.setExpression('surprised', 1);
      sfx.shakeSound();
    }
    if (angle > 0.65) for (const a of toys) {
      if (!a.body.grounded || core.heldToy === a || Math.random() > dt * 2) continue;
      addVel(a.body, rand(-0.5, 0.5), rand(2.5, 4), rand(-0.5, 0.5));
      a.face.setExpression('surprised', 0.8);
    }
    const speed = Math.hypot(tilt.vx, tilt.vz);
    if (tilt.wasTilted && angle < 0.05 && speed > 1.2) {
      tilt.wasTilted = false;
      world.shake(new THREE.Vector3(0, Math.min(5, speed * 1.6), 0));
      sfx.shakeSound();
      for (const a of toys) a.face.setExpression('happy', 0.8);
    }
    if (tilt.wasTilted && angle < 0.05 && speed < 0.3) tilt.wasTilted = false;
  }

  function updateRain(dt) {
    if (!rain || mode !== 'squish') return;
    rain.next -= dt;
    if (rain.next > 0 || toys.length >= maxToys) return;
    rain.next = 0.09;
    const x = THREE.MathUtils.clamp(rain.x + rand(-0.45, 0.45), -HALF_X + 0.5, HALF_X - 0.5);
    const z = THREE.MathUtils.clamp(rain.z + rand(-0.45, 0.45), -HALF_Z + 0.5, HALF_Z - 0.5);
    const a = spawn(SPECIES[Math.floor(Math.random() * SPECIES.length)], x, z, rand(3.2, 4.2));
    if (a) {
      a.face.setExpression('happy', 1);
      sfx.pop();
    }
  }
  core.stopRain = () => { rain = null; };

  // ---------- toy social ----------
  const flat = (p, q) => Math.sqrt((p.x - q.x) ** 2 + (p.z - q.z) ** 2);
  function updateSocial(dt, now) {
    for (const a of toys) {
      const c = a.body.center;
      let under = false;
      for (const b of toys) if (b !== a && b.body.center.y - c.y > 0.3 && flat(b.body.center, c) < 0.55) under = true;
      if (under && (!a.squished || now - a.squishAt > 500)) {
        a.squishAt = now;
        a.face.setExpression('squint', 0.7);
        a.face.setBlush(0.9);
      } else if (!under && a.squished) {
        a.face.setExpression('surprised', 0.4);
      }
      a.squished = under;

      const still = a.body.grounded && a.body.velocity.lengthSq() < 0.1225 && core.heldToy !== a && !under;
      a.calm = still ? a.calm + dt : 0;
      a.cuddleCd -= dt;

      if (!reducedMotion && a.calm > 2.5 && a.cuddleCd <= 0) {
        let best = null, bd = 1.05;
        for (const b of toys) {
          if (b === a || b.calm < 1 || b.cuddleCd > 0) continue;
          const d = flat(b.body.center, c);
          if (d < bd) { bd = d; best = b; }
        }
        if (best) {
          for (const [p, q] of [[a, best], [best, a]]) {
            p.lean = q;
            p.leanUntil = now + 900;
            p.cuddleCd = rand(12, 24);
            p.face.setExpression('happy', 1.8);
            p.face.setBlush(0.9);
            lookAtFor(p, q.head, 1.8);
          }
          setTimeout(() => fx.burst(a.head.clone().lerp(best.head, 0.5), { count: 2, kinds: ['heart'], speed: 1, size: 0.2 }), 350);
          sfx.petChirp(a.data.pitch);
        }
      }
      if (!reducedMotion && a.lean && now < a.leanUntil) leanToward(a, a.lean.body.center, 3, dt);
      else a.lean = null;
    }
  }

  // ---------- postprocessing ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomStrength = 0.16;
  const bloom = new UnrealBloomPass(new THREE.Vector2(viewW(), viewH()), bloomStrength, 0.4, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const smaa = new SMAAPass(viewW(), viewH());
  composer.addPass(smaa);

  // ---------- device-adaptive quality ----------
  const QUALITY_LEVELS = [
    { id: 'high',     ratio: 1.5,  maxPixels: 4.0e6, bloom: true,  smaa: true,  shadow: 1024, shadowEvery: 1, substeps: 6, maxToys: MAX_TOYS },
    { id: 'balanced', ratio: 1.5,  maxPixels: 3.0e6, bloom: true,  smaa: false, shadow: 1024, shadowEvery: 2, substeps: 6, maxToys: MAX_TOYS },
    { id: 'light',    ratio: 1.5,  maxPixels: 2.2e6, bloom: false, smaa: false, shadow: 1024, shadowEvery: 2, substeps: 5, maxToys: MAX_TOYS },
    { id: 'low',      ratio: 1.25, maxPixels: 1.5e6, bloom: false, smaa: false, shadow: 1024, shadowEvery: 3, substeps: 4, maxToys: 20 },
    { id: 'verylow',  ratio: 1.0,  maxPixels: 1.0e6, bloom: false, smaa: false, shadow: 512,  shadowEvery: 4, substeps: 4, maxToys: 16 },
    { id: 'minimal',  ratio: 1.0,  maxPixels: 0.7e6, bloom: false, smaa: false, shadow: 512,  shadowEvery: 6, substeps: 3, maxToys: 12 },
  ];
  let qualityLevel = 0;
  let qualityLocked = false;
  let shadowFrame = 0;
  renderer.shadowMap.autoUpdate = false;

  const gl = renderer.getContext();
  const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = dbgInfo ? String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  let isTouch = false;
  try {
    isTouch = (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) || (navigator.maxTouchPoints ?? 0) > 1;
  } catch (e) { /* ignore */ }
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
  const cores = (navigator.hardwareConcurrency || 4);
  const memGB = Number(navigator.deviceMemory) || 0;

  function pickInitialTier() {
    if (/swiftshader|llvmpipe|software|basic render/i.test(gpuName)) return 4;
    if (isIOS) return 2;
    if (isTouch) {
      const lowGpu = /adreno.*(3\d\d|4\d\d|5\d\d)|mali-(4|t[0-9])|powervr|vivante|videocore/i.test(gpuName);
      const highGpu = /adreno.*(6[6-9]\d|7\d\d|8\d\d)|mali-g(6[1-9]|7\d|8\d|510|610|710|715|720|820)|immortalis/i.test(gpuName);
      if (lowGpu || cores <= 4 || (memGB > 0 && memGB <= 2)) return 4;
      if (highGpu && cores >= 6 && (memGB === 0 || memGB >= 4)) return 2;
      return 3;
    }
    const strongDesktop = /nvidia|geforce|rtx|gtx|radeon|rx\s?\d|intel arc|apple m/i.test(gpuName);
    if (strongDesktop && cores >= 4 && (memGB === 0 || memGB >= 4)) return 0;
    return 1;
  }

  function tierPixelRatio(q) {
    const dpr = devicePixelRatio || 1;
    const area = Math.max(1, viewW() * viewH());
    const budget = Math.sqrt(q.maxPixels / area);
    const pr = Math.min(dpr, q.ratio, budget);
    return Math.max(Math.min(dpr, 1), pr);
  }

  function applyQuality(level) {
    level = THREE.MathUtils.clamp(level, 0, QUALITY_LEVELS.length - 1);
    qualityLevel = level;
    const q = QUALITY_LEVELS[level];
    const pr = tierPixelRatio(q);
    renderer.setPixelRatio(pr);
    renderer.setSize(viewW(), viewH(), false);
    composer.setPixelRatio(pr);
    composer.setSize(viewW(), viewH());
    smaa.enabled = q.smaa;
    bloom.enabled = q.bloom && bloomStrength > 0;
    world.substeps = q.substeps;
    maxToys = Math.max(MIN_TOYS, q.maxToys);
    const shadow = env.keyLight.shadow;
    if (shadow.mapSize.x !== q.shadow) {
      shadow.mapSize.set(q.shadow, q.shadow);
      shadow.map?.dispose();
      shadow.map = null;
    }
    shadowFrame = 0;
    renderer.shadowMap.needsUpdate = true;
  }

  applyQuality(pickInitialTier());

  // ---------- scene-facing API ----------
  core.setMode = (next) => {
    if (next === mode) return;
    prevMode = mode;
    mode = next;
    core.state.mode = next;
    modeChangedAt = performance.now();
    sfx.initAudio();
    sfx.uiClick();
    sfx.squish(320, 0.35);
    if (mode === 'bubbles') {
      lift = null; rain = null;
      hoverPoint = null;
      if (core.heldToy) core.releaseGrab(core.heldToy);
      core.heldToy = null;
      if (hovered) hovered = null;
      settleTilt();
      tray.visible = false;
      bubbleWrap.setActive(true);
      updateBubbleStatus();
    } else {
      bubbleWrap.setActive(false);
      tray.visible = true;
      hovered = null;
      updateSquishStatus();
    }
    showHint(HINTS[mode], 9000);
    notifyHud();
  };

  core.resetGame = () => {
    sfx.initAudio();
    sfx.uiClick();
    if (mode === 'bubbles') {
      bubbleWrap.reset();
      updateBubbleStatus();
      showHint('新的一张泡泡纸，开戳！', 4000);
    } else {
      resetToys();
      showHint('软糖重新下锅啦～', 4000);
    }
    notifyHud();
  };

  core.setScene = (name) => {
    core.state.scene = name;
    core.state.paused = core.state.paused; // keep
    controls.enabled = name === 'detail';
    notifyHud();
  };

  core.setOrbitEnabled = (enabled) => { controls.enabled = !!enabled; };

  core.setPaused = (next) => {
    if (next === core.state.paused) return;
    core.state.paused = next;
    if (next) {
      core.heldToy = null;
      world.grabRelease?.();
      lift = null;
      rain = null;
      stopLoop();
      if (core.onPauseChange) core.onPauseChange(true);
    } else {
      lastInput = performance.now();
      if (core.onPauseChange) core.onPauseChange(false);
      if (core.state.visible) startLoop();
    }
    notifyHud();
    // The loop is stopped while paused, so draw once to refresh the HUD (pause -> play icon).
    if (next) core.renderOnce();
  };

  core.setVisible = (visible) => {
    core.state.visible = !!visible;
    if (!visible) stopLoop();
    else if (!core.state.paused) { lastInput = performance.now(); startLoop(); }
  };

  core.isPaused = () => core.state.paused;

  // ---------- bubble callbacks ----------
  bubbleWrap.onPop = () => {
    updateBubbleStatus();
    statusBumpAt = performance.now();
    statusBumpSeq++;
    notifyHud();
  };
  bubbleWrap.onComplete = () => {
    showHint('全部戳破！太解压了，泡泡马上补满', 2600);
  };

  // ---------- loop ----------
  const camLocal = new THREE.Vector3();
  let frames = 0;
  let loopRunning = false;
  let lastFrameTime = 0;
  let elapsedTime = 0;
  let updateHook = null;
  let postRender = null;
  let allowPost = false;
  let busy = false;

  function resetClock() { lastFrameTime = performance.now(); }
  function startLoop() {
    if (loopRunning || core.state.paused || !core.state.visible) return;
    loopRunning = true;
    resetClock();
    renderer.setAnimationLoop(frame);
  }
  function stopLoop() {
    if (!loopRunning) return;
    loopRunning = false;
    renderer.setAnimationLoop(null);
  }

  let perfTime = 0, perfFrames = 0, perfCooldown = 5, slowStreak = 0;
  let resizeQuietUntil = 0;
  const SLOW_FRAME = 1 / 29;
  function adaptQuality(rawDt) {
    if (core.state.visible === false || qualityLocked) return;
    if (performance.now() < resizeQuietUntil) {
      perfTime = 0;
      perfFrames = 0;
      slowStreak = 0;
      return;
    }
    perfCooldown -= rawDt;
    if (rawDt > 0.12) return;
    perfTime += rawDt;
    perfFrames++;
    if (perfTime < 1.5) return;
    const avg = perfTime / perfFrames;
    perfTime = 0;
    perfFrames = 0;
    if (perfCooldown > 0) return;
    if (avg > SLOW_FRAME) slowStreak++;
    else slowStreak = 0;
    if (slowStreak >= 2 && qualityLevel < QUALITY_LEVELS.length - 1) {
      applyQuality(qualityLevel + 1);
      slowStreak = 0;
      perfCooldown = 3;
    }
  }

  function renderNow() {
    if (allowPost && (bloom.enabled || smaa.enabled)) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
    if (postRender) postRender(renderer);
  }

  function step(dt, t) {
    soundBudget = Math.min(4, soundBudget + dt * 14);
    if (mode === 'squish') updateTilt(dt);
    env.update(dt, t, !reducedMotion);

    if (mode === 'squish') {
      updateRain(dt);
      for (let i = toys.length - 1; i >= 0; i--) {
        const a = toys[i];
        const c = a.body.center;
        const out = Math.abs(c.x) > HALF_X + 0.3 || Math.abs(c.z) > HALF_Z + 0.3;
        if ((out && _world.copy(c).applyMatrix4(tray.matrixWorld).y < 0.2) || c.y < -2.5) fellOut(a);
      }

      const now0 = performance.now();
      const sleepy = now0 - lastInput > 25000;
      for (const a of toys) {
        const b = a.body;
        a.squash = THREE.MathUtils.damp(a.squash, a.squashing ? 1 : 0, a.squashing ? 3 : 14, dt);
        if (a.squashing) a.face.setBlush(0.4 + 0.6 * a.squash);
        const breathe = reducedMotion ? 1 : 1 + 0.03 * Math.sin(t * (sleepy ? 1.2 : 2.2) + a.phase);
        const sy = breathe * (1 - 0.5 * a.squash);
        const sxz = 1 / Math.sqrt(sy);
        b.restScale.set(sxz, sy, sxz);

        a.nextHop -= dt;
        if (a.nextHop < 0) {
          a.nextHop = rand(4, 12);
          if (!reducedMotion && !sleepy && b.grounded && core.heldToy !== a) {
            addVel(b, rand(-0.6, 0.6), rand(2.5, 3.8), rand(-0.6, 0.6));
            a.face.setExpression('happy', 0.6);
          }
        }
        if (sleepy && Math.random() < dt * 0.3) a.face.setExpression('sleepy', 4);
      }
      updateSocial(dt, now0);

      world.step(dt);

      const now = performance.now();
      camLocal.copy(camera.position).applyMatrix4(trayInv);
      for (const a of toys) {
        a.skin.update();
        const dragged = core.heldToy && core.heldToy !== a ? core.heldToy.head : null;
        a.face.lookAt(dragged ?? (now < a.lookUntil ? a.look : null) ?? hoverPoint ?? camLocal);
        a.face.update(a.skin.anchorPos, a.skin.anchorNormal, dt);
        const ap = a.skin.anchorPos;
        a.head.set((ap[0] + ap[3]) / 2, (ap[1] + ap[4]) / 2 + 0.32, (ap[2] + ap[5]) / 2);
        a.stars.update(a.head, t, now < a.dizzyUntil);
        if (sleepy && (a.zTimer -= dt) < 0) {
          a.zTimer = rand(1.2, 2.2);
          if (!reducedMotion) fx.zzz(a.head);
        }
      }
      fx.update(dt);
    } else {
      bubbleWrap.update(dt, t, reducedMotion);
      const p = bubbleWrap.progress;
      if (statusValue !== `${p.popped}/${p.total}`) updateBubbleStatus();
    }

    if (++shadowFrame % QUALITY_LEVELS[qualityLevel].shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    controls.update(dt);
    frames++;
  }

  function frame() {
    const nowMs = performance.now();
    let rawDt = (nowMs - lastFrameTime) / 1000;
    if (!(rawDt >= 0)) rawDt = 0;
    rawDt = Math.min(rawDt, 0.25);
    lastFrameTime = nowMs;
    elapsedTime += rawDt;
    const dt = Math.min(rawDt, 1 / 30);
    const t = elapsedTime;
    adaptQuality(rawDt);
    if (updateHook) updateHook(dt, t, nowMs);
    step(dt, t);
    renderNow();
  }

  core.setUpdateHook = (fn) => { updateHook = fn; };
  core.setPostRender = (fn) => { postRender = fn; };
  core.setAllowPost = (v) => { allowPost = !!v; };

  core.renderOnce = () => {
    if (updateHook) updateHook(0, elapsedTime, performance.now());
    renderNow();
  };
  core.start = () => { startLoop(); };
  core.stop = stopLoop;
  core.isRunning = () => loopRunning;

  function updateView() {
    camera.aspect = viewW() / viewH();
    camera.updateProjectionMatrix();
    applyQuality(qualityLevel);
  }
  core.resize = () => {
    // Resizing reallocates composer targets; ignore those slow frames in quality adaptation so
    // rotation jank does not permanently drop the quality tier.
    resizeQuietUntil = performance.now() + 1500;
    updateView();
    env.fitBackground();
    updateFraming();
  };

  // camera framing inside the safe area (setViewOffset shifts the picture centre; fov widens when
  // the free box is small so the whole tray stays visible in Feed/Detail safe regions)
  const BASE_FOV = 33;
  const MAX_FOV = 100;
  const FRAMING_MARGIN = 1.04;
  let framingSnapshot = null;
  function subtractRect(rect, avoid) {
    const left = Math.max(rect.left, avoid.left);
    const top = Math.max(rect.top, avoid.top);
    const right = Math.min(rect.right, avoid.right);
    const bottom = Math.min(rect.bottom, avoid.bottom);
    if (left >= right || top >= bottom) return [rect];
    return [
      { left: rect.left, top: rect.top, right: left, bottom: rect.bottom },
      { left: right, top: rect.top, right: rect.right, bottom: rect.bottom },
      { left: rect.left, top: rect.bottom, right: rect.right, bottom: top },
      { left: rect.left, top, right: rect.right, bottom: bottom },
    ].filter((b) => b.right - b.left > 1 && b.bottom - b.top > 1);
  }
  function largestSafeBox(W, H, snapshot) {
    const safe = snapshot && snapshot.safeArea;
    let boxes = safe
      ? [{ left: Math.max(0, safe.left), top: Math.max(0, safe.top), right: Math.min(W, safe.right), bottom: Math.min(H, safe.bottom) }]
      : [{ left: W * 0.04, top: H * 0.1, right: W * 0.96, bottom: H * 0.9 }];
    const avoids = (snapshot && snapshot.avoidAreas) || [];
    for (const a of avoids) {
      boxes = boxes.flatMap((b) => subtractRect(b, { left: Math.max(0, a.left), top: Math.max(0, a.top), right: Math.min(W, a.right), bottom: Math.min(H, a.bottom) }));
    }
    boxes = boxes.filter((b) => b.right - b.left > 20 && b.bottom - b.top > 20);
    if (!boxes.length) return { left: 0, top: 0, right: W, bottom: H };
    boxes.sort((a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top));
    return boxes[0];
  }
  core.largestSafeBox = (snapshot) => largestSafeBox(viewW(), viewH(), snapshot);

  function updateFraming() {
    const W = viewW(), H = viewH();
    const box = largestSafeBox(W, H, framingSnapshot);
    const cx = (box.left + box.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    const fx = Math.max(0.05, (box.right - box.left) / W);
    const fy = Math.max(0.05, (box.bottom - box.top) / H);
    const free = Math.max(0.35, Math.min(fx, fy));
    const scale = Math.min(1.85, Math.max(1, 1 / free));
    const baseTan = Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) * scale;
    // Portrait (aspect < 1) needs the tray fitted horizontally as well; widening the vertical
    // FOV by the safe-box fraction alone still crops the left/right edges. Take the larger of
    // the base and fit values so landscape framing stays exactly as tuned.
    const aspect = W / Math.max(1, H);
    const fitTan = Math.max(trayRatioX / (aspect * fx), trayRatioY / fy) * FRAMING_MARGIN;
    const tanHalf = Math.min(Math.tan(THREE.MathUtils.degToRad(MAX_FOV / 2)), Math.max(baseTan, fitTan));
    camera.fov = 2 * Math.atan(tanHalf) * 180 / Math.PI;
    camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
    camera.updateProjectionMatrix();
  }
  core.applyFraming = (snapshot) => {
    framingSnapshot = snapshot;
    updateFraming();
  };

  on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); stopLoop(); });
  on(canvas, 'webglcontextrestored', () => { if (!core.state.paused && core.state.visible) startLoop(); });

  // ---------- boot ----------
  updateSquishStatus();
  hintText = HINTS.squish;
  hintShownAt = performance.now();
  hintFadeAt = hintShownAt + 9000;
  dropInitial(0);

  core.debug = {
    quality: () => ({ id: QUALITY_LEVELS[qualityLevel].id, level: qualityLevel, pixelRatio: renderer.getPixelRatio(), locked: qualityLocked }),
    setQuality: (level) => { qualityLocked = true; applyQuality(level); },
    device: () => ({ gpuName, isTouch, isIOS, cores, memGB }),
    project: (x, y, z) => {
      const v = new THREE.Vector3(x, y, z).project(camera);
      return [Math.round((v.x * 0.5 + 0.5) * viewW()), Math.round((-v.y * 0.5 + 0.5) * viewH())];
    },
    view: () => ({ size: [viewW(), viewH(), devicePixelRatio], fov: camera.fov, cam: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom }),
    poke: (i) => {
      const a = toys[i];
      if (!a) return;
      const c = a.body.center;
      poke(a, { point: c.clone().add(new THREE.Vector3(0, 0.3, 0.3)) }, new THREE.Vector3(0, -0.5, -1).normalize());
    },
  };

  core.warmup = () => {
    // 首帧上报 Ready 之后再编译其余材质，避免拖慢首屏。
    try {
      const warmGeo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
      const warmMesh = new THREE.Mesh(warmGeo, jellyMaterial());
      warmMesh.frustumCulled = false;
      scene.add(warmMesh);
      bubbleWrap.prewarm(() => { renderer.compile(scene, camera); });
      scene.remove(warmMesh);
      warmGeo.dispose();
    } catch (e) { /* 预热失败不影响运行 */ }
  };

  core.dispose = () => {
    stopLoop();
    world.grabRelease?.();
    bubbleWrap.setActive(false);
    for (const off of cleanups.splice(0)) off();
    renderer.dispose();
  };

  return core;
}
