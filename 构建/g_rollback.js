/* 3D 线 · 回退证明：?render3d=0 是否逐像素回到改动前的 2D 路径
   ① 从未开过 3D，画一遍 2D 地面层（地面层 + 装置层）→ A
   ② 打开 3D，等 three 懒加载完成并把几何/贴图/渲染/缓存全跑一遍
   ③ 关掉 3D，强制重烤一遍 2D → B
   比对 A 与 B：**必须 0 像素不同** */
(async function () {
  var g = window.__game, R = g && g.R, b = g && g.b;
  if (!R || !b || !window.BScene3D) return 'no scene';
  var W = R.cv.width, H = R.cv.height;
  function grab() {
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var x = c.getContext('2d');
    R._tex = null;
    R.drawGround(x, b);
    var g3 = R._ground3d; R._ground3d = false;
    R.drawDevices(x, b);
    R._ground3d = g3;
    return c;
  }
  window.BScene3D.setOn(false);
  var A = grab();
  window.BScene3D.setOn(true);
  var t0 = Date.now(), ok3 = 0;
  while (Date.now() - t0 < 20000) {
    var t = document.createElement('canvas'); t.width = W; t.height = H;
    R.drawGround(t.getContext('2d'), b);
    if (R._ground3d) ok3++;
    if (ok3 >= 3) break;
    await new Promise(function (r) { setTimeout(r, 120); });
  }
  var st3 = window.BScene3D.status();
  window.BScene3D.setOn(false);
  var B = grab();
  var a = A.getContext('2d').getImageData(0, 0, W, H).data, e = B.getContext('2d').getImageData(0, 0, W, H).data;
  var diff = 0, max = 0, first = null;
  for (var i2 = 0; i2 < a.length; i2 += 4) {
    var d = 0;
    for (var c2 = 0; c2 < 3; c2++) { var v = Math.abs(a[i2 + c2] - e[i2 + c2]); if (v > d) d = v; }
    if (d > 0) { diff++; if (d > max) max = d; if (!first) first = [((i2 / 4) % W) | 0, ((i2 / 4) / W) | 0]; }
  }
  return JSON.stringify({
    level: (b.L || {}).id, cv: W + 'x' + H,
    frames3d: ok3, after3d: { state: st3.state, renders: st3.renders, tiles: st3.tiles, devices: st3.devices, three: st3.three },
    pixels: a.length / 4, diff: diff, max: max, first: first,
    verdict: diff === 0 ? 'PASS 逐像素一致' : 'FAIL'
  });
})()
