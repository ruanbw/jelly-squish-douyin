import * as sfx from '../src/audio.js';

// Feed 场景：刷到互动内容时直接看到的画面。固定视角、只响应独立单击，点一下就有即时反馈。
export function createFeed(core) {
  let mounted = false;
  let tapCount = 0;

  function layout() {
    // 布局由 main.js 的 hud 根据 safeArea 计算，这里只保留场景级状态。
  }

  function tapHint() {
    if (core.state.mode === 'bubbles') return '点按泡泡，把它们戳破';
    return '点一下软糖试试 · 进详情还能捏能压能拉';
  }

  function mount() {
    mounted = true;
    core.setPaused(false);
    core.setOrbitEnabled(false);
    core.showHint(tapHint(), 9000);
  }

  function unmount() {
    mounted = false;
  }

  function onPointerDown(info) {
    if (!mounted) return;
    if (info.button !== 0) return;
    sfx.initAudio();
    core.wakeAll();
    if (core.state.mode === 'bubbles') {
      core.bubbleTapAt(info.cssX, info.cssY);
      tapCount++;
      return;
    }
    const hit = core.pickToy(info.cssX, info.cssY);
    if (hit) {
      core.poke(hit.toy, hit.hit, hit.dir);
      core.setHoverPoint(hit.hit.point.clone());
      tapCount++;
    }
  }

  function update() {}

  return {
    name: 'feed',
    mount,
    unmount,
    layout,
    update,
    onPointerDown,
  };
}
