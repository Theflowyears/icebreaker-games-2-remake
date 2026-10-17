/* 促融共竞 · 阵营索引构建
   来源：构建/gd/excel__character_table.json 的 nationId / groupId / teamId
   用途：官方「额外增益效果」的可用条件判定，例如
     · 卡西米尔势力干员（nationId = kazimierz）
     · 深海猎人（groupId = abyssal）
     · 乌萨斯学生自治团（teamId = student）
   输出：游戏/data/factions.js → window.CR_FACTION = { charId: "n|g|t" }        */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TBL = path.join(ROOT, '构建', 'gd', 'excel__character_table.json');
const OPS = path.join(ROOT, '游戏', 'data', 'gd-ops.js');
const OUT = path.join(ROOT, '游戏', 'data', 'factions.js');

const tbl = JSON.parse(fs.readFileSync(TBL, 'utf8'));
const opsSrc = fs.readFileSync(OPS, 'utf8');
const ops = JSON.parse(opsSrc.replace(/^window\.GD_OPS=/, '').replace(/;\s*$/, ''));

const out = {};
let miss = 0;
ops.forEach(function (o) {
  const v = tbl[o.id];
  if (!v) { miss++; return; }
  out[o.id] = [v.nationId || '', v.groupId || '', v.teamId || ''].join('|');
});
fs.writeFileSync(OUT,
  '/* 自动生成，勿手改：node 构建/build_factions.js\n' +
  '   charId -> "nationId|groupId|teamId"（官方 excel__character_table） */\n' +
  'window.CR_FACTION=' + JSON.stringify(out) + ';\n', 'utf8');
const cnt = {};
Object.keys(out).forEach(function (k) {
  const p = out[k].split('|'); [p[0], p[1], p[2]].forEach(function (x) { if (x) cnt[x] = (cnt[x] || 0) + 1; });
});
console.log('[factions] ' + Object.keys(out).length + ' 名干员，缺失 ' + miss + '，' +
  Math.round(fs.statSync(OUT).size / 1024) + ' KB');
console.log('[factions] 势力计数 ' + JSON.stringify(cnt));
