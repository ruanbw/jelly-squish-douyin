import * as THREE from 'three';

// 2D HUD drawn on an offscreen canvas and composited as a CanvasTexture over the WebGL scene.
// All DOM HUD (brand pill, mode tabs, pause/reset buttons, hint, status card) lives here.

const COLORS = {
  ink: '#5b3557',
  inkSoft: '#8a5c84',
  pink: '#ff6fa8',
  pinkStrong: '#a5235f',
  pinkSoft: '#ffb3d1',
  glass: 'rgba(255,252,254,0.62)',
  glassLine: 'rgba(255,255,255,0.85)',
  shadow: 'rgba(190,92,142,0.22)',
};

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function easeOutBack(t) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeOutQuad(t) { return 1 - (1 - t) * (1 - t); }

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + '…' : '';
}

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

export function createHud() {
  const hudScene = new THREE.Scene();
  const hudCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  hudCamera.position.z = 1;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }));
  plane.frustumCulled = false;
  hudScene.add(plane);

  // 固定像素画布 + setTransform 适配视口，避免动态修改 CanvasTexture 尺寸导致真机 HUD 冻结。
  // 纹理按横屏 1560x720 基准、首次创建时按 dpr 固定放大；竖屏时旋转 HUD 平面 90° 复用同一
  // 纹理，让两个方向的 texel 密度一致，不再被非等比拉伸。
  const BASE_TEX_W = 1560;
  const BASE_TEX_H = 720;
  let TEX_W = BASE_TEX_W;
  let TEX_H = BASE_TEX_H;
  let canvas = null;
  let ctx = null;
  let texture = null;
  let width = 1, height = 1, dpr = 1;
  let rotated = false;
  let pxPerCss = 1;
  let snapshot = null;
  let sceneName = 'feed';
  let state = null;
  let layout = null;
  let hitRects = [];
  let lastKey = '';
  let lastDraw = 0;
  let dirty = true;
  let fontFamily = 'ui-rounded, "SF Pro Rounded", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  let fontGeneration = 0;

  function loadFonts() {
    const url = 'fonts/ZCOOLKuaiLe-Subset.ttf';
    let family = null;
    try {
      if (typeof dy !== 'undefined' && typeof dy.loadFont === 'function') family = dy.loadFont(url);
    } catch (e) { /* ignore */ }
    if (family && typeof family === 'string') {
      fontFamily = '"' + family + '", ' + fontFamily;
      fontGeneration++;
      dirty = true;
      return;
    }
    try {
      if (typeof FontFace === 'function' && document.fonts) {
        const face = new FontFace('GameFont', 'url(' + url + ')');
        const p = face.load();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            try { document.fonts.add(face); } catch (e) { /* ignore */ }
            fontFamily = '"GameFont", ' + fontFamily;
            fontGeneration++;
            dirty = true;
          }).catch(() => {});
        }
      }
    } catch (e) { /* ignore */ }
  }
  loadFonts();

  function ensureCanvas() {
    if (canvas) return;
    TEX_W = Math.round(BASE_TEX_W * dpr);
    TEX_H = Math.round(BASE_TEX_H * dpr);
    canvas = document.createElement('canvas');
    canvas.width = TEX_W;
    canvas.height = TEX_H;
    ctx = canvas.getContext('2d');
    texture = makeTexture();
    plane.material.map = texture;
    plane.material.needsUpdate = true;
  }

  function applyTransform() {
    if (!ctx) return;
    if (rotated) {
      // 平面绕 z 轴 +90°：屏幕 x -> 画布 +y，屏幕 y -> 画布 -x
      ctx.setTransform(0, TEX_H / width, -TEX_W / height, 0, TEX_W, 0);
    } else {
      ctx.setTransform(TEX_W / width, 0, 0, TEX_H / height, 0, 0);
    }
  }

  // 阴影的模糊与偏移按画布像素计、不受 CTM 影响，所以用 pxPerCss 把 CSS 像素换算过去，
  // 竖屏时随 HUD 平面一起旋转偏移方向。
  function setShadow(blurCss, offsetYCss, s) {
    const k = pxPerCss * s;
    ctx.shadowBlur = blurCss * k;
    if (rotated) {
      ctx.shadowOffsetX = -offsetYCss * k;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = offsetYCss * k;
    }
  }

  function makeTexture() {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  function resize(w, h, ratio) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    dpr = clamp(ratio || 1, 1, 1.5);
    ensureCanvas();
    rotated = height > width;
    plane.rotation.z = rotated ? Math.PI / 2 : 0;
    pxPerCss = TEX_W / Math.max(width, height);
    layout = null;
    applyTransform();
    dirty = true;
  }

  function setState(snap, name, coreState) {
    snapshot = snap;
    const nextScene = name === 'detail' ? 'detail' : 'feed';
    if (nextScene !== sceneName || !layout) { sceneName = nextScene; layout = null; }
    state = coreState;
    dirty = true;
  }

  function font(size, weight) {
    return (weight || 700) + ' ' + size + 'px ' + fontFamily;
  }

  function computeLayout() {
    if (!ctx) return;
    const W = width, H = height;
    const box = largestSafeBox(W, H, snapshot);
    const s = clamp(Math.min(W, H) / 390, 0.78, 1.15);
    const pad = 10 * s;
    const avoids = ((snapshot && snapshot.avoidAreas) || []).map((a) => ({ x: a.left, y: a.top, w: a.right - a.left, h: a.bottom - a.top }));
    const boxRect = { x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top };

    function avoid(rect) {
      let r = { ...rect };
      for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        for (const a of avoids) {
          if (!intersects(r, a)) continue;
          const gap = 8;
          if (a.y - gap - r.h >= boxRect.y) {
            r.y = a.y - gap - r.h;
            moved = true;
          } else if (a.y + a.h + gap + r.h <= boxRect.y + boxRect.h) {
            r.y = a.y + a.h + gap;
            moved = true;
          } else if (a.x - gap - r.w >= boxRect.x) {
            r.x = a.x - gap - r.w;
            moved = true;
          } else if (a.x + a.w + gap + r.w <= boxRect.x + boxRect.w) {
            r.x = a.x + a.w + gap;
            moved = true;
          }
          if (moved) break;
        }
        if (!moved) break;
      }
      return r;
    }

    const items = {};

    // --- brand pill (top-left of the free box) ---
    const brandH = 42 * s;
    const brandTitleSize = 15 * s;
    const brandSubSize = 7.2 * s;
    ctx.font = font(brandTitleSize, 800);
    const titleW = ctx.measureText('捏捏星球').width;
    ctx.font = font(brandSubSize, 700);
    const subW = ctx.measureText('SQUISHY PLANET').width;
    const iconSize = 30 * s;
    const brandW = 10 * s + iconSize + 8 * s + Math.max(titleW, subW + 6 * s) + 14 * s;
    const brand = avoid({ x: boxRect.x + pad, y: boxRect.y + pad, w: brandW, h: brandH, s, iconSize, titleSize: brandTitleSize, subSize: brandSubSize });
    items.brand = brand;

    // --- detail top-right buttons ---
    if (sceneName === 'detail') {
      const d = Math.max(42, 42 * s);
      const gap = 9 * s;
      const reset = { x: boxRect.x + boxRect.w - pad - d, y: boxRect.y + pad, w: d, h: d, s };
      const pause = { x: reset.x - gap - d, y: reset.y, w: d, h: d, s };
      items.pause = avoid(pause);
      items.reset = avoid(reset);
    }

    // --- mode tabs (detail only, top-center) ---
    if (sceneName === 'detail') {
      const mw = Math.max(176 * s, Math.min(232 * s, boxRect.w * 0.34));
      const mh = Math.max(40, 42 * s);
      const mx = clamp(boxRect.x + (boxRect.w - mw) / 2, boxRect.x + pad, boxRect.x + boxRect.w - pad - mw);
      let my = boxRect.y + pad;
      // If the centered tabs collide with brand or the top-right buttons (narrow portrait), move
      // the tabs below the whole top row.
      const topRow = [brand, items.pause, items.reset].filter(Boolean);
      const collides = topRow.some((r) => mx < r.x + r.w + 8 * s && mx + mw > r.x - 8 * s && my < r.y + r.h + 6 * s && my + mh > r.y - 6 * s);
      if (collides) {
        const topRowBottom = Math.max(...topRow.map((r) => r.y + r.h));
        my = Math.min(boxRect.y + boxRect.h - mh, topRowBottom + 6 * s);
      }
      const tabs = { x: mx, y: my, w: mw, h: mh, s };
      items.tabs = tabs;
      const mode = state ? state.mode : 'squish';
      const prev = state ? state.prevMode : mode;
      // target highlight rect (inner pill)
      const inset = 5 * s;
      const tabW = (mw - inset * 2) / 2;
      const xFor = (m) => tabs.x + inset + (m === 'bubbles' ? tabW : 0);
      let hx = xFor(mode);
      if (state && prev !== mode) {
        const t = clamp((performance.now() - state.modeChangedAt) / 380, 0, 1);
        if (t < 1) {
          const x0 = xFor(prev);
          hx = x0 + (hx - x0) * easeOutBack(t);
        }
      }
      items.tabHighlight = { x: hx, y: tabs.y + inset, w: tabW, h: mh - inset * 2 };
    }

    // --- status card (bottom-right) ---
    if (state) {
      ctx.font = font(18 * s, 800);
      const valueW = ctx.measureText(state.statusValue).width;
      ctx.font = font(11 * s, 700);
      const labelW = ctx.measureText(state.statusLabel).width;
      const rowW = labelW + 12 * s + Math.max(valueW, 34 * s);
      const cardW = clamp(rowW + 30 * s, 106 * s, boxRect.w * 0.42);
      const cardH = (state.statusProgress != null ? 50 : 42) * s;
      const card = avoid({ x: boxRect.x + boxRect.w - pad - cardW, y: boxRect.y + boxRect.h - pad - cardH, w: cardW, h: cardH, s });
      items.status = card;
    }

    // --- hint pill (bottom-center) ---
    if (state) {
      const hintH = 34 * s;
      const hintSize = 13 * s;
      ctx.font = font(hintSize, 700);
      const fullW = ctx.measureText(state.hintText).width + 52 * s;
      let hw = Math.min(fullW, boxRect.w - 2 * pad);
      let hx = boxRect.x + (boxRect.w - hw) / 2;
      let hy = boxRect.y + boxRect.h - pad - hintH;
      let hint = { x: hx, y: hy, w: hw, h: hintH, s, fontSize: hintSize };
      if (items.status) {
        const st = items.status;
        // Avoid overlapping the status card: shrink, then move left, then lift above.
        const overlapX = hint.x + hint.w + 8 * s > st.x && hint.x < st.x + st.w + 8 * s;
        if (overlapX) {
          const room = st.x - 8 * s - (boxRect.x + pad);
          if (room >= 132 * s) {
            hw = Math.min(hw, room);
            hint = { ...hint, w: hw, x: boxRect.x + pad + (room - hw) / 2 };
          } else {
            hint = { ...hint, y: Math.max(boxRect.y + pad, hy - hintH - 8 * s) };
          }
        }
      }
      items.hint = avoid(hint);
    }

    // --- hit rectangles (viewport CSS px) ---
    const hits = [];
    if (items.tabs) {
      const t = items.tabs;
      const half = t.w / 2;
      const hitH = Math.max(44, t.h + 6);
      const hitY = t.y - (hitH - t.h) / 2;
      hits.push({ action: 'mode:squish', x: t.x - 2, y: hitY, w: half + 4, h: hitH });
      hits.push({ action: 'mode:bubbles', x: t.x + half - 2, y: hitY, w: half + 4, h: hitH });
    }
    if (items.pause) {
      const b = items.pause;
      hits.push({ action: 'pause', x: b.x - 3, y: b.y - 3, w: b.w + 6, h: b.h + 6 });
    }
    if (items.reset) {
      const b = items.reset;
      hits.push({ action: 'reset', x: b.x - 3, y: b.y - 3, w: b.w + 6, h: b.h + 6 });
    }
    hitRects = hits;
    layout = items;
  }

  function drawGlass(rect, radius) {
    ctx.save();
    ctx.shadowColor = COLORS.shadow;
    setShadow(8.7, 2.7, rect.s);
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.fillStyle = COLORS.glass;
    ctx.fill();
    ctx.restore();
    roundRect(ctx, rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, radius);
    ctx.strokeStyle = COLORS.glassLine;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawBrand(b) {
    drawGlass(b, b.h / 2);
    const s = b.s;
    const ix = b.x + 8 * s;
    const iy = b.y + (b.h - b.iconSize) / 2 + 2 * s;
    const is = b.iconSize;
    // jelly blob logo
    ctx.save();
    ctx.translate(ix + is / 2, iy + is / 2);
    const r = is * 0.46;
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.15);
    grad.addColorStop(0, '#fff3f8');
    grad.addColorStop(0.45, '#ff9fc6');
    grad.addColorStop(1, '#ff6fa8');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.bezierCurveTo(r * 0.85, -r, r * 1.02, -r * 0.35, r, r * 0.05);
    ctx.bezierCurveTo(r * 0.96, r * 0.75, r * 0.55, r, 0, r);
    ctx.bezierCurveTo(-r * 0.55, r, -r * 0.96, r * 0.75, -r, r * 0.05);
    ctx.bezierCurveTo(-r * 1.02, -r * 0.35, -r * 0.85, -r, 0, -r);
    ctx.fill();
    // highlight
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.35, -r * 0.45, r * 0.32, r * 0.18, -0.42, 0, Math.PI * 2);
    ctx.fill();
    // eyes + mouth
    ctx.fillStyle = '#5c2f52';
    ctx.beginPath();
    ctx.arc(-r * 0.28, r * 0.05, r * 0.12, 0, Math.PI * 2);
    ctx.arc(r * 0.28, r * 0.05, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-r * 0.32, r * 0.01, r * 0.045, 0, Math.PI * 2);
    ctx.arc(r * 0.24, r * 0.01, r * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5c2f52';
    ctx.lineWidth = Math.max(1.2, r * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, r * 0.22, r * 0.18, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,127,174,0.7)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.56, r * 0.24, r * 0.17, r * 0.1, 0, 0, Math.PI * 2);
    ctx.ellipse(r * 0.56, r * 0.24, r * 0.17, r * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const tx = ix + is + 8 * s;
    const cy = b.y + b.h / 2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.ink;
    ctx.font = font(b.titleSize, 800);
    ctx.fillText('捏捏星球', tx, cy - 4 * s);
    ctx.fillStyle = COLORS.inkSoft;
    ctx.font = font(b.subSize, 700);
    ctx.fillText('SQUISHY PLANET', tx + 1 * s, cy + 9 * s);
  }

  function drawTabs(t) {
    drawGlass(t, t.h / 2);
    const hl = layout.tabHighlight;
    if (hl) {
      ctx.save();
      ctx.shadowColor = 'rgba(156,35,96,0.35)';
      setShadow(4.3, 1.6, t.s);
      const grad = ctx.createLinearGradient(hl.x, hl.y, hl.x + hl.w, hl.y + hl.h);
      grad.addColorStop(0, '#b8337a');
      grad.addColorStop(1, '#9c2360');
      roundRect(ctx, hl.x, hl.y, hl.w, hl.h, hl.h / 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }
    const half = t.w / 2;
    const cy = t.y + t.h / 2;
    const fs = Math.max(12.5, 13.5 * t.s);
    ['squish', 'bubbles'].forEach((id, i) => {
      const active = state.mode === id;
      const cx = t.x + half * i + half / 2;
      const label = id === 'squish' ? '捏捏乐' : '戳泡泡';
      ctx.font = font(fs, 700);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const labelW = ctx.measureText(label).width;
      const iconW = 16 * t.s;
      const gap = 5 * t.s;
      const total = iconW + gap + labelW;
      const startX = cx - total / 2;
      // icon
      ctx.fillStyle = active ? '#ffffff' : COLORS.inkSoft;
      ctx.globalAlpha = active ? 0.92 : 0.85;
      if (id === 'squish') {
        ctx.beginPath();
        ctx.ellipse(startX + iconW / 2, cy, iconW * 0.36, iconW * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = active ? '#b8337a' : '#ffffff';
        ctx.beginPath();
        ctx.arc(startX + iconW * 0.38, cy - iconW * 0.06, 1.4 * t.s, 0, Math.PI * 2);
        ctx.arc(startX + iconW * 0.62, cy - iconW * 0.06, 1.4 * t.s, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(startX + iconW * 0.32, cy - iconW * 0.16, iconW * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = active ? 0.6 : 0.55;
        ctx.beginPath();
        ctx.arc(startX + iconW * 0.64, cy + iconW * 0.16, iconW * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // label
      ctx.fillStyle = active ? '#ffffff' : COLORS.inkSoft;
      ctx.fillText(label, startX + iconW + gap, cy + 0.5);
    });
  }

  function drawButton(b, kind) {
    drawGlass(b, b.w / 2);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const r = Math.min(b.w, b.h) * 0.24;
    ctx.strokeStyle = COLORS.ink;
    ctx.fillStyle = COLORS.ink;
    ctx.lineWidth = Math.max(2.2, r * 0.34);
    ctx.lineCap = 'round';
    if (kind === 'pause') {
      if (state.paused) {
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.45, cy - r * 0.85);
        ctx.lineTo(cx + r * 0.85, cy);
        ctx.lineTo(cx - r * 0.45, cy + r * 0.85);
        ctx.closePath();
        ctx.fill();
      } else {
        const barW = r * 0.42, barH = r * 1.55, gap = r * 0.5;
        roundRect(ctx, cx - gap - barW / 2, cy - barH / 2, barW, barH, barW * 0.35);
        ctx.fill();
        roundRect(ctx, cx + gap - barW / 2, cy - barH / 2, barW, barH, barW * 0.35);
        ctx.fill();
      }
    } else if (kind === 'reset') {
      const rr = r * 0.9;
      ctx.beginPath();
      ctx.arc(cx, cy, rr, -Math.PI * 0.15, Math.PI * 1.35);
      ctx.stroke();
      // arrow head at the end of arc
      const a = Math.PI * 1.35;
      const ax = cx + Math.cos(a) * rr, ay = cy + Math.sin(a) * rr;
      ctx.beginPath();
      ctx.moveTo(ax - rr * 0.02, ay - rr * 0.55);
      ctx.lineTo(ax + rr * 0.55, ay + rr * 0.05);
      ctx.lineTo(ax - rr * 0.35, ay + rr * 0.48);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawStatus(c) {
    drawGlass(c, 20 * c.s);
    const s = c.s;
    const cy = c.y + (state.statusProgress != null ? c.h - 18 * s : c.h / 2);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.inkSoft;
    ctx.font = font(11 * s, 700);
    ctx.fillText(state.statusLabel, c.x + 15 * s, cy + 0.5);
    let bounce = 1;
    if (state.statusBumpSeq > 0) {
      const t = clamp((performance.now() - state.statusBumpAt) / 220, 0, 1);
      if (t < 1) bounce = 1 + 0.22 * Math.sin(t * Math.PI);
    }
    ctx.save();
    ctx.translate(c.x + c.w - 15 * s, cy);
    ctx.scale(bounce, bounce);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.pinkStrong;
    ctx.font = font(Math.max(16, 19 * s), 800);
    ctx.fillText(state.statusValue, 0, 0.5);
    ctx.restore();
    if (state.statusProgress != null) {
      const bx = c.x + 15 * s, bw = c.w - 30 * s, by = c.y + c.h - 15 * s, bh = 5 * s;
      roundRect(ctx, bx, by, bw, bh, bh / 2);
      ctx.fillStyle = 'rgba(255,111,168,0.16)';
      ctx.fill();
      const p = clamp(state.statusProgress, 0, 1);
      if (p > 0) {
        roundRect(ctx, bx, by, Math.max(bh, bw * p), bh, bh / 2);
        const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
        g.addColorStop(0, COLORS.pinkSoft);
        g.addColorStop(1, COLORS.pink);
        ctx.fillStyle = g;
        ctx.fill();
      }
    }
  }

  function drawHint(h, alpha) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    drawGlass(h, h.h / 2);
    const s = h.s;
    const cy = h.y + h.h / 2;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 700);
    // pink dot with soft ring
    const dx = h.x + 20 * s;
    ctx.fillStyle = 'rgba(255,111,168,' + (0.16 + 0.12 * pulse) + ')';
    ctx.beginPath();
    ctx.arc(dx, cy, 7 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.pink;
    ctx.beginPath();
    ctx.arc(dx, cy, 3.4 * s, 0, Math.PI * 2);
    ctx.fill();
    const maxTextW = h.w - (20 * s + 7 * s) - 16 * s;
    ctx.font = font(h.fontSize, 600);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.ink;
    const text = fitText(ctx, state.hintText, Math.max(10, maxTextW));
    ctx.fillText(text, h.x + 31 * s, cy + 0.5);
    ctx.restore();
  }

  function draw(now) {
    if (!ctx || !layout || !state) return;
    applyTransform();
    ctx.clearRect(0, 0, width, height);
    if (layout.brand) drawBrand(layout.brand);
    if (layout.tabs) drawTabs(layout.tabs);
    if (layout.pause) drawButton(layout.pause, 'pause');
    if (layout.reset) drawButton(layout.reset, 'reset');
    if (layout.hint) {
      const fadeStart = state.hintFadeAt;
      let alpha = 1;
      if (now > fadeStart) alpha = clamp(1 - (now - fadeStart) / 420, 0, 1);
      drawHint(layout.hint, alpha);
    }
    if (layout.status) drawStatus(layout.status);
    if (texture) texture.needsUpdate = true;
  }

  let lastHintSeq = -1;
  function tick(now) {
    if (!ctx) return;
    if (!layout) computeLayout();
    if (!layout || !state) return;
    if (!dirty && !animating(now)) {
      // Still handle hint fade/bump transitions via key
    }
    const anim = animating(now);
    const key = [
      state.mode, state.paused, state.hintText, state.hintSeq, state.statusLabel, state.statusValue,
      state.statusProgress, state.statusBumpSeq, state.statusBumpAt, state.modeChangedAt, state.prevMode,
      width, height, dpr, snapshot ? JSON.stringify([snapshot.safeArea, snapshot.avoidAreas]) : 'none',
      sceneName, fontGeneration, anim ? Math.floor(now / 60) : 0,
    ].join('|');
    if (!dirty && key === lastKey) return;
    if (!dirty && anim && now - lastDraw < 58) return;
    lastKey = key;
    dirty = false;
    lastDraw = now;
    computeLayout();
    draw(now);
  }

  function animating(now) {
    if (!state) return false;
    if (state.hintFadeAt && now >= state.hintFadeAt && now <= state.hintFadeAt + 460) return true;
    if (state.statusBumpSeq > 0 && now >= state.statusBumpAt && now <= state.statusBumpAt + 240) return true;
    if (state.prevMode !== state.mode && now >= state.modeChangedAt && now <= state.modeChangedAt + 420) return true;
    return false;
  }

  function render(renderer) {
    if (!plane.material.map) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(hudScene, hudCamera);
    renderer.autoClear = auto;
  }

  function hitTest(x, y) {
    for (let i = hitRects.length - 1; i >= 0; i--) {
      const r = hitRects[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.action;
    }
    return null;
  }

  return {
    resize,
    setState,
    tick,
    render,
    hitTest,
    forceLayout() { layout = null; dirty = true; computeLayout(); },
  };
}
