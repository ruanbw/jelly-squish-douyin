// 统一把触摸 / 指针事件换算为画布归一化坐标（0..1）和视口 CSS 像素坐标。
// 互动内容容器里页面元素没有布局，显示尺寸回退到 window.innerWidth / innerHeight。
export function pointerToCanvasUV(event, canvas) {
  if (!event || !canvas) return null;
  var ux;
  var uy;
  if (typeof event.canvasX === 'number' && typeof event.canvasY === 'number' && canvas.width > 0 && canvas.height > 0) {
    ux = event.canvasX / canvas.width;
    uy = event.canvasY / canvas.height;
  } else {
    var rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    var vw = window.innerWidth || 1;
    var vh = window.innerHeight || 1;
    var dw = (rect && rect.width > 0 ? rect.width : 0) || canvas.clientWidth || vw;
    var dh = (rect && rect.height > 0 ? rect.height : 0) || canvas.clientHeight || vh;
    var left = rect && isFinite(rect.left) ? rect.left : 0;
    var top = rect && isFinite(rect.top) ? rect.top : 0;
    ux = ((event.clientX ?? 0) - left) / dw;
    uy = ((event.clientY ?? 0) - top) / dh;
  }
  if (!isFinite(ux) || !isFinite(uy)) return null;
  var vw2 = window.innerWidth || 1;
  var vh2 = window.innerHeight || 1;
  return {
    x: Math.min(1, Math.max(0, ux)),
    y: Math.min(1, Math.max(0, uy)),
    cssX: ux * vw2,
    cssY: uy * vh2,
  };
}
