'use strict';
const fs = require('fs');
const { run } = require('./cdp.js');
const LV = process.argv[2] || 'IG-1';
const PJ = process.argv[3] || 'normal';
run('http://127.0.0.1:8899/index.html?screen=battle&project=' + PJ + '&stage=' + LV + '&render3d=0&ff=2',
  9500, fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/g_perf.js', 'utf8'))
  .then(function (r) {
    var v = r.value;
    if (typeof v === 'string' && v.startsWith('ERR')) { console.log(v); (r.logs||[]).slice(0,6).forEach(l=>console.log(' ',l)); process.exit(1); }
    try { console.log(JSON.stringify(JSON.parse(v), null, 1)); } catch (e) { console.log(v); }
    if (r.logs && r.logs.length) { console.log('--- console ---'); r.logs.slice(0,6).forEach(function(l){console.log(String(l).slice(0,240));}); }
  }).catch(function (e) { console.error(e); process.exit(2); });
