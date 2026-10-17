/* 3D 线 · 页面内执行的 A/B 表达式（由 构建/ab_ground.js 读出来直接 eval）
   同一帧、同一相机、同一画布尺寸：分别用**2D 地面层**与**3D 地面层**画一遍，
   逐像素比对 + 逐帧耗时（缓存命中 / 强制重建两种）。 */
(function () {
  var g = window.__game, R = g && g.R, b = g && g.b;
  if (!R || !b || !window.BScene3D) return 'no scene ' + JSON.stringify({ g: !!g, R: !!R, b: !!b, s3: !!window.BScene3D });
  var W = R.cv.width, H = R.cv.height;
  function mk() { var c = document.createElement('canvas'); c.width = W; c.height = H; return c; }
  function draw(use3d, n, force) {
    var c = mk(), ctx = c.getContext('2d'), arr = [], i, t;
    window.BScene3D.setOn(use3d);
    R.drawGround(ctx, b);                         // 预热（建几何 / 传贴图 / 建地面层）
    for (i = 0; i < n; i++) {
      if (force) { window.BScene3D.invalidate(); if (!use3d) R._tex = null; }
      ctx.clearRect(0, 0, W, H);
      t = performance.now();
      R.drawGround(ctx, b);
      arr.push(+(performance.now() - t).toFixed(2));
    }
    return { c: c, arr: arr, avg: arr.reduce(function (a, b2) { return a + b2; }, 0) / arr.length };
  }
  var d2 = draw(false, 8, false), d3 = draw(true, 8, false);
  var r2 = draw(false, 3, true), r3 = draw(true, 3, true);
  var c2 = d2.c, c3 = d3.c;
  var a = c2.getContext('2d').getImageData(0, 0, W, H).data, e = c3.getContext('2d').getImageData(0, 0, W, H).data;
  var sum = 0, max = 0, n = 0, gt8 = 0, gt32 = 0, bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1;
  var dv = new ImageData(W, H);
  for (var i2 = 0, p = 0; i2 < a.length; i2 += 4, p++) {
    var d = 0;
    for (var cc = 0; cc < 3; cc++) { var v = Math.abs(a[i2 + cc] - e[i2 + cc]); if (v > d) d = v; }
    sum += d; n++; if (d > max) max = d;
    var yy = (p / W) | 0, xx = p % W;
    if (d > 8) { gt8++; if (xx < bx0) bx0 = xx; if (xx > bx1) bx1 = xx; if (yy < by0) by0 = yy; if (yy > by1) by1 = yy; }
    if (d > 32) gt32++;
    dv.data[i2] = d; dv.data[i2 + 1] = d; dv.data[i2 + 2] = d; dv.data[i2 + 3] = 255;
  }
  var sink = document.createElement('canvas'); sink.width = W; sink.height = H;
  sink.getContext('2d').putImageData(dv, 0, 0);
  var st = window.BScene3D.status();
  return JSON.stringify({
    level: (b.L || {}).id, wh: b.W + 'x' + b.H, cv: W + 'x' + H,
    tiles3d: st.tiles, cliffs3d: st.cliffs, devices3d: st.devices, official: st.official,
    ms2dBlit: +d2.avg.toFixed(2), ms3dCopy: +d3.avg.toFixed(2),
    ms2dRebake: +r2.avg.toFixed(2), ms3dRender: +r3.avg.toFixed(2),
    arr2d: d2.arr, arr3d: d3.arr, arr3dR: r3.arr, arr2dR: r2.arr,
    diff: {
      avg: +(sum / n).toFixed(3), max: max, gt8: gt8, gt32: gt32,
      pct8: +(gt8 / n * 100).toFixed(3), pct32: +(gt32 / n * 100).toFixed(3),
      box: bx1 >= 0 ? [bx0, by0, bx1, by1] : null
    },
    png2: c2.toDataURL('image/png'), png3: c3.toDataURL('image/png'), pngD: sink.toDataURL('image/png')
  });
})()
