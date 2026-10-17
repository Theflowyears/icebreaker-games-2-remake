/* 促融共竞 · 关卡装置/设施实例构建
   来源：构建/gd/levels__activities__act2multi__level_act2multi_*.json 的
         predefines.tokenInsts（官方关卡预置装置，带 row/col 坐标与黑板覆盖）
   输出：游戏/data/level-devices.js → window.CR_DEVICES[关卡code] = [ {k:key, n:名称, x, y, a:alias, b:黑板} ]
     坐标：x = col，y = row，与 mapData.grid 同一坐标系（不需要 routes 那样的 Y 翻转）
   用途：堡垒守御设施的真实位置、留声机 / 城市霓虹 / 路障等装置的绘制与交互 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const GD = path.join(ROOT, '构建', 'gd');
const OUT = path.join(ROOT, '游戏', 'data', 'level-devices.js');

const ct = JSON.parse(fs.readFileSync(path.join(GD, 'excel__character_table.json'), 'utf8'));
const out = {};
let lvN = 0, devN = 0, bad = 0;
const skipped = {};

fs.readdirSync(GD).filter(function (f) { return /^levels__activities/.test(f); }).forEach(function (f) {
  let L; try { L = JSON.parse(fs.readFileSync(path.join(GD, f), 'utf8')); } catch (e) { return; }
  const ti = ((L.predefines || {}).tokenInsts) || [];
  if (!ti.length) return;
  const code = f.replace(/\.json$/, '').split('__').pop().replace(/^level_/, '');
  const md = L.mapData || {};
  const H = (md.map || []).length;
  const list = [];
  ti.forEach(function (t) {
    const key = t.inst && t.inst.characterKey;
    if (!key) return;
    const row = (t.position || {}).row, col = (t.position || {}).col;
    // 坐标为 (0,0) 且 hidden 的是运行时定位的控制装置，跳过（它们由关卡逻辑摆放）
    if (row === 0 && col === 0 && t.hidden) { skipped[key] = (skipped[key] || 0) + 1; return; }
    const bb = {};
    (t.overrideSkillBlackboard || []).forEach(function (b) { bb[b.key] = (b.valueStr != null && b.valueStr !== '') ? b.valueStr : b.value; });
    const rec = { k: key, n: (ct[key] && ct[key].name) || key, x: col, y: row };
    if (t.alias) rec.a = t.alias;
    if (Object.keys(bb).length) rec.b = bb;
    list.push(rec);
  });
  if (!list.length) return;
  // 校验：坐标是否落在关卡地图内且不是虚空格
  list.forEach(function (d) {
    const rowArr = (md.map || [])[d.y] || [];
    const tv = rowArr[d.x];
    const tile = (tv != null && (md.tiles || [])[tv]) || {};
    d.t = tile.tileKey || '?';
    if (d.x < 0 || d.y < 0 || d.y >= H || tv == null) bad++;
  });
  out[code] = list;
  lvN++; devN += list.length;
});

fs.writeFileSync(OUT,
  '/* 自动生成，勿手改：node 构建/build_level_devices.js\n' +
  '   关卡预置装置/设施实例：{k:装置key, n:名称, x:col, y:row, a:别名, b:黑板覆盖, t:所在地块} */\n' +
  'window.CR_DEVICES=' + JSON.stringify(out) + ';\n', 'utf8');
console.log('[devices] ' + lvN + ' 个关卡 / ' + devN + ' 个装置，越界 ' + bad + '，' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
console.log('[devices] 跳过的运行时定位装置: ' + JSON.stringify(skipped));
const kinds = {};
Object.keys(out).forEach(function (k) { out[k].forEach(function (d) { kinds[d.n] = (kinds[d.n] || 0) + 1; }); });
console.log('[devices] 装置种类: ' + JSON.stringify(kinds));
const ig3 = out['act2multi_03'] || [];
console.log('[devices] act2multi_03 前 6 个: ' + JSON.stringify(ig3.slice(0, 6)));
