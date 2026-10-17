/* 纯 Node 两图比对（复用 _dev/_png.js 的零依赖解码）
   用法：node 构建/diff_png.js a.png b.png [out.png]
   输出：尺寸、逐像素平均/最大通道差、"差 > 8" 的像素数与占比、差异外接框 */
'use strict';
const fs = require('fs');
const png = require('F:/DSHtemporary/促融共竞复刻/游戏/_dev/_png.js');
const A = png.decode(process.argv[2]), B = png.decode(process.argv[3]);
const OUT = process.argv[4] || null;
if (A.W !== B.W || A.H !== B.H) { console.log('SIZE MISMATCH', A.W + 'x' + A.H, B.W + 'x' + B.H); process.exit(1); }
const W = A.W, H = A.H, DA = A.rgba, DB = B.rgba;
let sum = 0, max = 0, n = 0, gt8 = 0, gt32 = 0;
let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1;
const out = OUT ? Buffer.alloc(W * H * 4) : null;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = (y * W + x) * 4;
  let d = 0;
  for (let c = 0; c < 3; c++) { const v = Math.abs(DA[i + c] - DB[i + c]); if (v > d) d = v; }
  sum += d; n++; if (d > max) max = d;
  if (d > 8) { gt8++; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  if (d > 32) gt32++;
  if (out) { out[i] = d; out[i + 1] = d; out[i + 2] = d; out[i + 3] = 255; }
}
const pc = v => (v / n * 100).toFixed(3) + '%';
console.log(JSON.stringify({
  w: W, h: H, avg: +(sum / n).toFixed(3), max,
  'pixels>8': gt8, 'pixels>32': gt32, 'pct>8': pc(gt8), 'pct>32': pc(gt32),
  box: bx1 >= 0 ? [bx0, by0, bx1, by1] : null
}, null, 1));
if (out) { fs.writeFileSync(OUT, png.encode(out, W, H)); console.log('diff img →', OUT); }
