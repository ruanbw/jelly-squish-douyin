import * as sfx from '../src/audio.js';

const MAX_TILT = 1.0;
const HINTS = {
  squish: '轻点戳一下 · 按住压扁 · 拖拽拉长 · 按住空地撒糖',
  bubbles: '点按或划过泡泡，把它们全部戳破 · 戳完自动补满',
};

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

// 详情页场景：完整玩法（按住压扁 / 拖拽拉长 / 空地撒糖 / 托盘倾斜 / 戳泡泡 / 双指转视角）。
export function createDetail(core) {
  let mounted = false;
  let press = null;
  let stretch = null;
  let bubbleDown = false;
  let liftActive = false;
  let rainActive = false;
  let activePointer = null;
  let pendingMove = null;
  let phone = null;

  function clearLocalGesture() {
    if (pendingMove) pendingMove = null;
    if (stretch) { stretch.stop(); stretch = null; }
    press = null;
    bubbleDown = false;
    liftActive = false;
    rainActive = false;
    activePointer = null;
    core.heldToy = null;
  }

  function onPauseChange(paused) {
    if (paused) {
      clearLocalGesture();
      core.stopLift();
      core.stopRain();
      core.bubbleUp();
    }
  }

  function requestPhoneTilt() {
    if (phone || typeof DeviceOrientationEvent === 'undefined') return;
    phone = { beta0: null, gamma0: null, handler: null };
    const listen = () => {
      const handler = (e) => {
        if (e.beta == null) return;
        if (phone.beta0 == null) { phone.beta0 = e.beta; phone.gamma0 = e.gamma; }
        const k = Math.PI / 180;
        const x = clamp(-(e.gamma - phone.gamma0) * k, -MAX_TILT * 0.5, MAX_TILT * 0.5);
        const z = clamp(-(e.beta - phone.beta0) * k, -MAX_TILT * 0.5, MAX_TILT * 0.5);
        core.setPhoneTilt(x, z);
      };
      window.addEventListener('deviceorientation', handler);
      phone.handler = handler;
    };
    try {
      const requestPermission = DeviceOrientationEvent.requestPermission;
      if (requestPermission) {
        requestPermission().then((r) => { if (r === 'granted') listen(); }).catch(() => {});
      } else {
        listen();
      }
    } catch (e) { /* 设备不支持时跳过 */ }
  }

  function releasePhoneTilt() {
    if (!phone) return;
    if (phone.handler) window.removeEventListener('deviceorientation', phone.handler);
    core.setPhoneTilt(null);
    phone = null;
  }

  function handleHudAction(action) {
    sfx.initAudio();
    if (action === 'pause') {
      core.setPaused(!core.isPaused());
    } else if (action === 'reset') {
      core.resetGame();
    } else if (action.indexOf('mode:') === 0) {
      core.setMode(action.slice(5));
    }
  }

  function onPointerDown(info) {
    if (!mounted) return;
    if (info.hudAction) {
      handleHudAction(info.hudAction);
      return;
    }
    if (core.isPaused()) return;
    if (info.button !== 0) return;
    if (activePointer !== null && activePointer !== info.pointerId) return;
    sfx.initAudio();
    core.wakeAll();
    if (core.state.mode === 'bubbles') {
      if (core.bubbleTapAt(info.cssX, info.cssY)) {
        bubbleDown = true;
        activePointer = info.pointerId;
      }
      return;
    }
    const hit = core.pickToy(info.cssX, info.cssY);
    if (hit) {
      activePointer = info.pointerId;
      press = { a: hit.toy, hit: hit.hit, t0: performance.now(), x0: info.cssX, y0: info.cssY, mode: 'press', dir: hit.dir };
      core.heldToy = hit.toy;
      sfx.squish(hit.toy.data.pitch, 0.35);
      return;
    }
    requestPhoneTilt();
    const rim = core.pickRim(info.cssX, info.cssY);
    if (rim) {
      activePointer = info.pointerId;
      liftActive = true;
      core.startLift(rim.dir, info.cssY);
      return;
    }
    if (core.startRain(info.cssX, info.cssY)) {
      activePointer = info.pointerId;
      rainActive = true;
    }
  }

  function onPointerMove(info) {
    if (!mounted || core.isPaused()) return;
    if (activePointer !== null && info.pointerId !== activePointer) return;
    pendingMove = info;
  }

  function processMove(move) {
    if (!move || core.isPaused()) return;
    const x = move.cssX, y = move.cssY;
    if (core.state.mode === 'bubbles') {
      if (bubbleDown) core.bubbleDragAt(x, y);
      return;
    }
    if (liftActive) { core.moveLift(y); return; }
    if (rainActive) { core.moveRain(x, y); return; }
    if (!press) {
      if (move.pointerType === 'mouse') core.hoverAt(x, y);
      return;
    }
    core.wakeAll();
    const moved = Math.hypot(x - press.x0, y - press.y0);
    if (press.mode === 'press' && moved > 6) {
      press.mode = 'drag';
      core.startGrab(press.a, press.hit);
      press.a.face.setExpression('happy');
      stretch = sfx.startStretch();
      sfx.squish(press.a.data.pitch, 0.6);
      for (const b of core.toys) {
        if (b !== press.a && b.body.center.distanceTo(press.a.body.center) < 1.8) b.face.setExpression('surprised', 0.6);
      }
    }
    if (press.mode === 'drag') {
      const p = core.moveGrabTo(x, y);
      if (p) {
        const b = press.a.body;
        const i = press.hit.index * 3;
        const d = Math.hypot(b.pos[i] - p.x, b.pos[i + 1] - p.y, b.pos[i + 2] - p.z);
        if (stretch) stretch.set(Math.min(1, d / 1.2));
        core.setHoverPoint(p);
      }
    }
  }

  function endPointer(info) {
    if (!mounted) return;
    if (activePointer !== null && info && info.pointerId !== undefined && info.pointerId !== activePointer) return;
    if (pendingMove) { const m = pendingMove; pendingMove = null; processMove(m); }
    if (core.state.mode === 'bubbles') {
      if (bubbleDown) { bubbleDown = false; core.bubbleUp(); activePointer = null; }
      return;
    }
    if (liftActive) { liftActive = false; core.stopLift(); activePointer = null; }
    if (rainActive) { rainActive = false; core.stopRain(); activePointer = null; }
    if (!press) { activePointer = null; return; }
    const a = press.a, pmode = press.mode, hit = press.hit, dir = press.dir;
    press = null;
    core.heldToy = null;
    if (pmode === 'press') core.poke(a, hit, dir);
    if (pmode === 'drag') {
      core.releaseGrab(a);
      if (stretch) { stretch.stop(); stretch = null; }
    }
    if (pmode === 'squash') core.endSquash(a);
    activePointer = null;
  }

  function onPointerUp(info) { endPointer(info); }
  function onPointerCancel(info) { endPointer(info); }
  function onPointerLeave() {
    if (core.isPaused()) return;
    pendingMove = null;
    if (activePointer === null) core.clearHover();
  }

  function update() {
    if (pendingMove) {
      const m = pendingMove;
      pendingMove = null;
      processMove(m);
    }
    if (!core.isPaused() && press && press.mode === 'press' && performance.now() - press.t0 > 300) {
      press.mode = 'squash';
      core.startSquash(press.a);
      if (stretch) { stretch.stop(); stretch = null; }
      sfx.squish(press.a.data.pitch * 0.75, 0.7);
    }
  }

  function mount() {
    mounted = true;
    clearLocalGesture();
    core.setOrbitEnabled(true);
    core.onPauseChange = onPauseChange;
    if (!core.isPaused()) core.showHint(HINTS[core.state.mode] || HINTS.squish, 9000);
  }

  function unmount() {
    mounted = false;
    if (stretch) { stretch.stop(); stretch = null; }
    press = null;
    bubbleDown = false;
    liftActive = false;
    rainActive = false;
    activePointer = null;
    pendingMove = null;
    core.onPauseChange = null;
    core.stopLift();
    core.stopRain();
    core.bubbleUp();
    core.clearHover();
    core.setHoverPoint(null);
    releasePhoneTilt();
  }

  function layout() {}

  return {
    name: 'detail',
    mount,
    unmount,
    layout,
    update,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
  };
}
