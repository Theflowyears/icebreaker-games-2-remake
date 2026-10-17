'use strict';
/* 3D 线 · 地面层出图 + 计时（分两次页面求值，拿到两张 PNG 后再在 node 里比对）
   用法：node 构建/ground_ab.js [levelId] [project] */
const fs = require('fs');
const { run } = require('./cdp.js');
const LV = process.argv[2] || 'IG-1';
const PJ = process.argv[3] || 'normal';
const OUT = 'F:/DSHtemporary/促融共竞复刻/_out_3d';
const SRC = fs.readFileSync(__dirname + '/g_ground.js', 'utf8');

(async function () {
  const url = 'http://127.0.0.1:8899/index.html?screen=battle&project=' + PJ + '&stage=' + LV + '&render3d=0&ff=2';
  const res = {};
  for (const mode of [0, 1]) {
    const r = await run(url, 9500, '(function(){window.__abMode=' + mode + ';return (\n' + SRC + '\n);})()');
    const v = r.value;
    if (typeof v !== 'string' || v.startsWith('ERR') || v.startsWith('no scene')) {
      console.log('mode ' + mode + ' FAIL ' + v); (r.logs || []).slice(0, 6).forEach(l => console.log('  ', l)); process.exit(1);
    }
    const o = JSON.parse(v);
    fs.writeFileSync(OUT + '/ab_' + LV + '_' + o.mode + '.png', Buffer.from(o.png.split(',')[1], 'base64'));
    delete o.png;
    res[o.mode] = o;
    console.log(o.mode + ' cached=' + JSON.stringify(o.msCached) + ' force=' + JSON.stringify(o.msForce) +
      ' s3=' + JSON.stringify(o.s3));
  }
  fs.writeFileSync(OUT + '/ab_' + LV + '.json', JSON.stringify(res, null, 1));
})();
