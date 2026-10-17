'use strict';
const fs = require('fs');
const { run } = require('./cdp.js');
const { run: r2 } = require('./cdp.js');
const LV = process.argv[2] || 'IG-1', PJ = process.argv[3] || 'normal';
r2('http://127.0.0.1:8899/index.html?screen=battle&project=' + PJ + '&stage=' + LV + '&render3d=0&ff=2',
  9500, fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/g_rollback.js', 'utf8'))
  .then(function (r) {
    var v = r.value;
    if (typeof v === 'string' && (v.startsWith('ERR') || v.startsWith('no scene'))) { console.log(v); process.exit(1); }
    console.log(v);
  }).catch(function (e) { console.error(e); process.exit(2); });
