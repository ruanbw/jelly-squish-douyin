import { createCore } from './src/core.js';
import { createHud } from './src/hud.js';
import { createFeed } from './scenes/feed.js';
import { pointerToCanvasUV } from './pointer-coordinates.js';

// 同步初始化时取得 Ready 回调，首屏画好且点按可用后调用一次。
const ready = dy.deferFeedReady();

// 第一块画布就是屏幕画布；Three.js 渲染器独占它，2D HUD 画在独立离屏画布上。
const canvas = document.createElement('canvas');
try {
  // 本地浏览器预览时把画布挂进页面；互动内容容器里页面元素不参与布局，这段安全跳过。
  if (document.body && typeof document.body.appendChild === 'function' && canvas.style) {
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block';
    document.body.appendChild(canvas);
  }
} catch (err) { /* ignore */ }
let core;
let hud;
try {
  core = createCore(canvas);
  hud = createHud();
} catch (err) {
  console.error('[捏捏星球] 初始化失败', err);
  ready();
  throw err;
}

const feedScene = createFeed(core);
let snapshot = null;
let visible = true;
let wantedScene = 'feed';
let currentName = null;
let active = null;
let detailScene = null;
let detailPromise = null;
let readySent = false;
let relayoutQueued = false;

core.setPostRender((renderer) => hud.render(renderer));
core.subscribeHud(() => syncHudState());

function refreshSafeArea() {
  try {
    if (typeof dy !== 'undefined' && typeof dy.refreshSafeArea === 'function') dy.refreshSafeArea();
  } catch (err) { /* ignore */ }
}

// 宿主推送的 safeArea/avoidAreas 可能还是旧方向的；宽高与当前视口不一致时先退回默认安全区，
// 等刷新后的快照到达再按新方向布局。
function currentSnapshot() {
  if (!snapshot) return null;
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  if (typeof snapshot.width === 'number' && typeof snapshot.height === 'number') {
    if (Math.abs(snapshot.width - w) > 1 || Math.abs(snapshot.height - h) > 1) return null;
  }
  return snapshot;
}

function syncHudState() {
  hud.setState(currentSnapshot(), wantedScene, core.getHudState());
}

let lastLayoutW = 0;
let lastLayoutH = 0;
function relayout() {
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  const sizeChanged = w !== lastLayoutW || h !== lastLayoutH;
  lastLayoutW = w;
  lastLayoutH = h;
  const snap = currentSnapshot();
  core.applyFraming(snap, wantedScene);
  core.resize();
  hud.resize(w, h, window.devicePixelRatio || 1);
  hud.setState(snap, wantedScene, core.getHudState());
  hud.forceLayout();
  if (active && active.layout) active.layout(snap);
  // Viewport dimensions changed (rotation / resize): coordinates captured by an in-flight
  // gesture are in the old space, so let the scene cancel them.
  if (sizeChanged && active && active.onResize) active.onResize(w, h);
  // core.resize() resets the drawing buffer; redraw once so a resize while paused (loop stopped)
  // does not leave the canvas blank and the HUD hit rects stale.
  core.renderOnce();
}

function unmountActive() {
  if (!active) return;
  try { active.unmount(); } catch (err) { console.error('[捏捏星球] 场景卸载失败', err); }
  active = null;
  currentName = null;
}

function mountActive(name) {
  const scene = name === 'detail' ? detailScene : feedScene;
  if (!scene) return;
  currentName = name;
  active = scene;
  core.setScene(name);
  core.setAllowPost(name === 'detail');
  core.setUpdateHook((dt) => {
    if (active && active.update) active.update(dt);
    hud.tick(performance.now());
  });
  scene.mount();
  relayout();
  if (!readySent) {
    readySent = true;
    ready();
    setTimeout(() => core.warmup(), 60);
  }
  core.start();
}

function syncScene() {
  if (!visible) return;
  const name = wantedScene;
  if (currentName === name && active) return;
  if (name === 'feed') {
    unmountActive();
    mountActive('feed');
    return;
  }
  if (detailScene) {
    unmountActive();
    mountActive('detail');
    return;
  }
  unmountActive();
  if (!detailPromise) {
    detailPromise = import('./scenes/detail.js')
      .then((mod) => {
        detailScene = mod.createDetail(core);
        return detailScene;
      })
      .catch((err) => {
        console.error('[捏捏星球] 详情场景加载失败', err);
        detailPromise = null;
        return null;
      });
  }
  detailPromise.then((scene) => {
    if (!scene) return;
    if (visible && wantedScene === 'detail' && currentName !== 'detail') mountActive('detail');
  });
}

function onLifecycle(state) {
  if (!state) return;
  if (state.type === 'hide') {
    visible = false;
    core.setVisible(false);
    return;
  }
  if (state.type === 'show') {
    visible = true;
    core.setVisible(true);
    // The viewport or orientation may have changed while hidden without a resize event;
    // refresh the safe area and re-run layout for the already mounted scene.
    refreshSafeArea();
    if (active) relayout();
    syncScene();
    return;
  }
  visible = state.visible !== false;
  wantedScene = state.scene === 'detail' ? 'detail' : 'feed';
  syncHudState();
  syncScene();
}
const safeSub = dy.watchSafeArea((next) => {
  snapshot = next;
  syncHudState();
  if (active) queueRelayout();
});

// 先拿到安全区快照再挂生命周期，首帧就按宿主安全区布局。
dy.onLifecycleChange(onLifecycle);

function queueRelayout() {
  if (relayoutQueued) return;
  relayoutQueued = true;
  const run = () => { relayoutQueued = false; relayout(); };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else setTimeout(run, 16);
}

function onViewportChange() {
  refreshSafeArea();
  queueRelayout();
}
window.addEventListener('resize', onViewportChange);
window.addEventListener('orientationchange', onViewportChange);

function extractInfo(e) {
  const uv = pointerToCanvasUV(e, canvas);
  if (!uv) return null;
  return {
    cssX: uv.cssX,
    cssY: uv.cssY,
    uvX: uv.x,
    uvY: uv.y,
    pointerId: e.pointerId ?? 0,
    button: e.button ?? 0,
    pointerType: e.pointerType || 'touch',
    hudAction: hud.hitTest(uv.cssX, uv.cssY),
  };
}

canvas.addEventListener('pointerdown', (e) => {
  const info = extractInfo(e);
  if (info && active && active.onPointerDown) active.onPointerDown(info, e);
});
canvas.addEventListener('pointermove', (e) => {
  const info = extractInfo(e);
  if (info && active && active.onPointerMove) active.onPointerMove(info, e);
});
canvas.addEventListener('pointerup', (e) => {
  const info = extractInfo(e) || { pointerId: e.pointerId ?? 0 };
  if (active && active.onPointerUp) active.onPointerUp(info, e);
});
canvas.addEventListener('pointercancel', (e) => {
  const info = extractInfo(e) || { pointerId: e.pointerId ?? 0 };
  if (active && active.onPointerCancel) active.onPointerCancel(info, e);
});
canvas.addEventListener('pointerleave', (e) => {
  if (active && active.onPointerLeave) active.onPointerLeave(e);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('pagehide', (e) => {
  if (e && e.persisted) return;
  try { safeSub && safeSub.unsubscribe && safeSub.unsubscribe(); } catch (err) { /* ignore */ }
  core.dispose();
});
