// 捏捏星球 · 果冻捏捏乐与泡泡纸 — 供抖音小站 H5 容器使用的本地开发版 dy 兼容层。
// 正式校验/上传时由抖音小站CLI 注入其自带版本；本地开发只实现容器规范里用到的接口。
(function () {
  var params = new URLSearchParams(location.search || '');
  var initialScene = params.get('scene') === 'detail' ? 'detail' : 'feed';
  var lifecycleState = { type: 'init', visible: true, scene: initialScene };
  var lifecycleListeners = [];
  var safeListeners = [];
  var readyCb = null;
  var readyCalled = false;
  var snapshot = null;
  var scene = initialScene;

  function computeSnapshot() {
    var w = window.innerWidth || 1;
    var h = window.innerHeight || 1;
    var safe;
    var avoids = [];
    if (scene === 'detail') {
      safe = { left: 20, top: 44, right: w - 44, bottom: h - 24 };
      avoids = [{ left: w - 52, top: h - 64, right: w, bottom: h }];
    } else {
      safe = { left: 18, top: 40, right: w - 64, bottom: h - 104 };
      avoids = [{ left: w - 64, top: 40, right: w, bottom: h - 104 }];
    }
    return {
      scene: scene,
      width: w,
      height: h,
      safeArea: safe,
      avoidAreas: avoids,
      hasAvoidAreas: avoids.length > 0,
    };
  }

  function refreshSafeArea() {
    snapshot = computeSnapshot();
    for (var i = 0; i < safeListeners.length; i++) {
      try { safeListeners[i](snapshot); } catch (e) { console.error(e); }
    }
    return snapshot;
  }

  function emitLifecycle(state) {
    lifecycleState = state;
    for (var i = 0; i < lifecycleListeners.length; i++) {
      try { lifecycleListeners[i](state); } catch (e) { console.error(e); }
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) emitLifecycle({ type: 'hide', visible: false, scene: scene });
    else emitLifecycle({ type: 'show', visible: true, scene: scene });
  });

  window.addEventListener('resize', function () { refreshSafeArea(); });

  var dy = {
    watchSafeArea: function (listener) {
      safeListeners.push(listener);
      var snap = snapshot || refreshSafeArea();
      try { listener(snap); } catch (e) { console.error(e); }
      return {
        unsubscribe: function () {
          var i = safeListeners.indexOf(listener);
          if (i >= 0) safeListeners.splice(i, 1);
        },
      };
    },
    refreshSafeArea: function () { return refreshSafeArea(); },
    onLifecycleChange: function (fn) {
      if (lifecycleListeners.indexOf(fn) < 0) lifecycleListeners.push(fn);
      try { fn(lifecycleState); } catch (e) { console.error(e); }
    },
    offLifecycleChange: function (fn) {
      var i = lifecycleListeners.indexOf(fn);
      if (i >= 0) lifecycleListeners.splice(i, 1);
    },
    deferFeedReady: function () {
      readyCb = function () {
        if (readyCalled) return;
        readyCalled = true;
        window.__dyDevReadyAt = performance.now();
        if (typeof window.__dyDevReadyHook === 'function') window.__dyDevReadyHook();
      };
      return readyCb;
    },
    setBtnVisibility: function () { return Promise.resolve(); },
    loadArchive: function () {
      try {
        var raw = localStorage.getItem('jelly-squish-dev-archive');
        return Promise.resolve({ ok: true, exist: raw != null, archive: raw || '', code: 0 });
      } catch (e) {
        return Promise.resolve({ ok: false, code: -1, exist: false, archive: '' });
      }
    },
    saveArchive: function (text) {
      try {
        localStorage.setItem('jelly-squish-dev-archive', String(text));
        return Promise.resolve({ ok: true, code: 0 });
      } catch (e) {
        return Promise.resolve({ ok: false, code: -1 });
      }
    },
    vibrateShort: function (opts) {
      try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* ignore */ }
      if (opts && typeof opts.success === 'function') opts.success({});
    },
    getLongArticleInfo: function () { return { appId: 'testappId', title: '捏捏星球' }; },
  };
  window.dy = dy;

  // 本地浏览器调试用：右下角浮一个场景切换按钮（正式打包时由 CLI 自带 SDK 替换本文件，不会进入产物）
  try {
    var btn = document.createElement('button');
    btn.id = 'dy-dev-scene-switch';
    btn.textContent = '模拟：进入详情';
    btn.style.cssText = 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:9999;padding:8px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.8);background:rgba(156,35,96,.86);color:#fff;font:600 13px sans-serif;cursor:pointer;';
    btn.addEventListener('click', function () {
      var next = scene === 'detail' ? 'feed' : 'detail';
      window.__dyDev.setScene(next);
    });
    var syncBtn = function () { btn.textContent = scene === 'detail' ? '模拟：返回 Feed' : '模拟：进入详情'; };
    document.body && document.body.appendChild(btn);
    var origSet = window.__dyDev && window.__dyDev.setScene;
    window.addEventListener('load', syncBtn);
    var mo = new MutationObserver(syncBtn);
    // 场景变化时由 setScene 通知；简单起见在点击与初始时同步
    syncBtn();
    var prevEmit = emitLifecycle;
    emitLifecycle = function (state) { if (state && state.type === 'scene') syncBtn(); prevEmit(state); };
  } catch (e) { /* 非浏览器环境跳过 */ }

  window.__dyDev = {
    setScene: function (next) {
      scene = next === 'detail' ? 'detail' : 'feed';
      emitLifecycle({ type: 'scene', visible: true, scene: scene });
      refreshSafeArea();
    },
    getScene: function () { return scene; },
    readyCalled: function () { return readyCalled; },
  };
})();
