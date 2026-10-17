/* 3D 线 · 单一模式地面层出图（页面内）：只做一件事，避免一次 eval 里塞太多东西卡住 CDP
   参数（页面内常量由 runner 注入）：MODE = 0 → 2D 地面层；1 → 3D 地面层 */
(function () {
  var MODE = window.__abMode ? 1 : 0;
  var g = window.__game, R = g && g.R, b = g && g.b;
  if (!R || !b || !window.BScene3D) return 'no scene ' + JSON.stringify({ g: !!g, R: !!R, b: !!b, s3: !!window.BScene3D });
  var W = R.cv.width, H = R.cv.height, N = 8;
  window.BScene3D.setOn(!!MODE);
  var c = document.createElement('canvas'); c.width = W; c.height = H;
  var ctx = c.getContext('2d');
  /* 公平起见：2D 那条路把装置当独立一层画（drawDevices），3D 把装置并进地面层。
     比对时两边都要有装置，否则差异全是"这边多了 9 个精灵"。 */
  function paint() {
    R.drawGround(ctx, b);
    if (!MODE) { var g3 = R._ground3d; R._ground3d = false; R.drawDevices(ctx, b); R._ground3d = g3; }
  }
  paint();                                                // 预热
  var arr = [], i, t, force = [];
  for (i = 0; i < N; i++) {                               // 缓存命中路径
    ctx.clearRect(0, 0, W, H);
    t = performance.now(); R.drawGround(ctx, b); arr.push(+(performance.now() - t).toFixed(2));
  }
  for (i = 0; i < 3; i++) {                               // 强制重建路径（相机变化时的成本）
    window.BScene3D.invalidate();
    if (!MODE) R._tex = null;
    ctx.clearRect(0, 0, W, H);
    t = performance.now(); R.drawGround(ctx, b); force.push(+(performance.now() - t).toFixed(2));
  }
  ctx.clearRect(0, 0, W, H);
  paint();
  var st = window.BScene3D.status();
  return JSON.stringify({
    mode: MODE ? '3d' : '2d', level: (b.L || {}).id, wh: b.W + 'x' + b.H, cv: W + 'x' + H,
    msCached: arr, msForce: force,
    s3: { tiles: st.tiles, cliffs: st.cliffs, devices: st.devices, lines: st.lines, decals: st.decals, official: st.official },
    png: c.toDataURL('image/png')
  });
})()
