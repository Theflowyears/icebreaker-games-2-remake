/* 促融共竞 · 关卡保护目标点（蓝/红目标点）构建
   来源：构建/gd/levels__activities__act2multi__level_act2multi_*.json 的 mapData
         官方 tileKey = "tile_end_cooperate"，其 blackboard 里 side 字段为 Side_A / Side_B
   输出：游戏/data/level-goals.js → window.CR_GOALS[关卡code] = { A:[[x,y]...], B:[[x,y]...] }
   说明：x = col，y = row，与关卡 routes 的 pts 同一坐标系。
         之前引擎用「路线终点 x 中位数分两簇」的启发式，在两个终点时会把双方都判给 A 方，
         导致协作者一方永远不会被进攻 —— 这里改用官方数据。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const GD = path.join(ROOT, '构建', 'gd');
const OUT = path.join(ROOT, '游戏', 'data', 'level-goals.js');

const out = {};
let n = 0;
fs.readdirSync(GD).filter(function (f) { return /^levels__activities/.test(f); }).forEach(function (f) {
  let L; try { L = JSON.parse(fs.readFileSync(path.join(GD, f), 'utf8')); } catch (e) { return; }
  const md = L.mapData || {};
  if (!md.map || !md.tiles) return;
  // 关卡 code 由文件名推出，与 gd-levels.js 的 id 一致（如 act2multi_01）
  const code = f.replace(/\.json$/, '').split('__').pop().replace(/^level_/, '');
  const rec = { A: [], B: [] };
  md.tiles.forEach(function (t, ti) {
    if (!t || t.tileKey !== 'tile_end_cooperate') return;
    let side = null;
    (t.blackboard || []).forEach(function (b) { if (b.key === 'side') side = b.valueStr; });
    if (side !== 'Side_A' && side !== 'Side_B') return;
    const key = side === 'Side_A' ? 'A' : 'B';
    /* 同 build_levels.js：mapData.map 的行是自下而上的，输出坐标要用"自上而下"的行号 */
    const H = md.map.length;
    md.map.forEach(function (row, r) {
      row.forEach(function (v, c) { if (v === ti) rec[key].push([c, H - 1 - r]); });
    });
  });
  if (!rec.A.length && !rec.B.length) return;
  out[code] = rec; n++;
});
fs.writeFileSync(OUT,
  '/* 自动生成，勿手改：node 构建/build_level_goals.js\n' +
  '   关卡保护目标点：A = 本机(蓝) 目标点，B = 协作者(墨绿) 目标点；坐标 [x=col, y=row] */\n' +
  'window.CR_GOALS=' + JSON.stringify(out) + ';\n', 'utf8');
console.log('[goals] ' + n + ' 个关卡，' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
console.log('[goals] act2multi_01 = ' + JSON.stringify(out.act2multi_01));
const miss = Object.keys(out).filter(function (k) { return !out[k].B.length; });
console.log('[goals] 只有 A 方目标点的关卡: ' + (miss.length ? miss.join(', ') : '无'));
