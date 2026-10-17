/* 3D 线 · 地面层 A/B 运行器：同一帧下 2D 地面层 vs 3D 地面层的逐像素比对 + 逐帧耗时
   用法：node 构建/ab_ground.js [levelId] [project]
   产物：_out_3d/ab_<level>_2d.png / _3d.png / _diff.png + 控制台 JSON */
'use strict';
const fs = require('fs');
const { run } = require('./cdp.js');
const LV = process.argv[2] || 'IG-1';
const PJ = process.argv[3] || 'normal';
const OUT = 'F:/DSHtemporary/促融共竞复刻/_out_3d';
const EXPR = fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/g_ab.js', 'utf8');

run('http://127.0.0.1:8899/index.html?screen=battle&project=' + PJ + '&stage=' + LV + '&render3d=0&ff=2',
  9500, EXPR).then(function (r) {
  var v = r.value;
  if (typeof v === 'string' && (v.startsWith('ERR') || v.startsWith('no scene'))) {
    console.log(v); (r.logs || []).slice(0, 8).forEach(function (l) { console.log('  ', l); }); process.exit(1);
  }
  var o = JSON.parse(v);
  fs.writeFileSync(OUT + '/ab_' + LV + '_2d.png', Buffer.from(o.png2.split(',')[1], 'base64'));
  fs.writeFileSync(OUT + '/ab_' + LV + '_3d.png', Buffer.from(o.png3.split(',')[1], 'base64'));
  fs.writeFileSync(OUT + '/ab_' + LV + '_diff.png', Buffer.from(o.pngD.split(',')[1], 'base64'));
  delete o.png2; delete o.png3; delete o.pngD;
  console.log(JSON.stringify(o, null, 1));
  if (r.logs && r.logs.length) { console.log('--- console ---'); r.logs.slice(0, 8).forEach(function (l) { console.log(String(l).slice(0, 300)); }); }
}).catch(function (e) { console.error(e); process.exit(2); });
