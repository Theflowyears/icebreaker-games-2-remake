'use strict';
const fs = require('fs');
const { run } = require('./cdp.js');
const q = process.argv[2] || 'mesh=1';
run('http://127.0.0.1:8899/index.html?screen=battle&project=normal&stage=IG-1&render3d=1&' + q,
  11000, fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/g_meshstat.js', 'utf8'))
  .then(function (r) { console.log(String(r.value)); }).catch(function (e) { console.error(e); process.exit(2); });
