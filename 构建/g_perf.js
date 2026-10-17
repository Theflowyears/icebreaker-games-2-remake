/* 3D 线 · 帧时间实测（页面内）：A/B 交替，同一页面同一局面
   1) R.draw() 逐帧耗时（CPU/命令提交：地面层 + 地块叠加 + 装置 + 小人 + HUD 画布部分）
   2) rAF 帧间隔（含浏览器光栅与合成） */
(async function () {
  var g = window.__game, R = g && g.R, b = g && g.b;
  if (!R || !b || !window.BScene3D) return 'no scene';
  function stat(a) {
    a = a.slice().sort(function (x, y) { return x - y; });
    var sum = a.reduce(function (x, y) { return x + y; }, 0);
    return { n: a.length, avg: +(sum / a.length).toFixed(2), med: +a[(a.length / 2) | 0].toFixed(2), p95: +a[(a.length * 0.95) | 0].toFixed(2), max: +a[a.length - 1].toFixed(2) };
  }
  function benchDraw(on3d, n) {
    window.BScene3D.setOn(on3d);
    R.draw(1 / 60);                                  // 预热
    var t = [], i, t0;
    for (i = 0; i < n; i++) { t0 = performance.now(); R.draw(1 / 60); t.push(performance.now() - t0); }
    return stat(t);
  }
  function benchRaf(on3d, n) {
    window.BScene3D.setOn(on3d);
    return new Promise(function (res) {
      var last = 0, t = [], k = 0;
      function step(ts) {
        if (last) t.push(ts - last);
        last = ts; k++;
        if (k <= n) requestAnimationFrame(step); else res(stat(t));
      }
      requestAnimationFrame(step);
    });
  }
  var out = { level: (b.L || {}).id, wh: b.W + 'x' + b.H, cv: R.cv.width + 'x' + R.cv.height };
  out.draw2d_a = benchDraw(false, 30);
  out.draw3d_a = benchDraw(true, 30);
  out.draw2d_b = benchDraw(false, 30);
  out.draw3d_b = benchDraw(true, 30);
  out.raf2d = await benchRaf(false, 100);
  out.raf3d = await benchRaf(true, 100);
  var st = window.BScene3D.status();
  out.mode = { on3d: st.on, tiles: st.tiles, cliffs: st.cliffs, devices: st.devices,
               renders: st.renders, hits: st.hits, buildMs: st.buildMs, renderMs: st.renderMs };
  window.BScene3D.setOn(false);
  return JSON.stringify(out);
})()
