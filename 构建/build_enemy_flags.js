/* 促融共竞 · 敌人官方标记构建
   来源：构建/gd/levels__enemydata__enemy_database.json（lifePointReduce / description）
        构建/gd/excel__enemy_handbook_table.json（enemyLevel: NORMAL/ELITE/BOSS）
   输出：游戏/data/enemy-flags.js → window.CR_EFLAG = { id: [扣血点数, 等级, 友好单位] }
     · 扣血点数 lifePointReduce：敌人进入目标点扣除的关卡生命值（普通敌人 1，领袖可 2，平民 0）
     · 等级 enemyLevel：NORMAL / ELITE / BOSS —— 官方阶段目标里的「领袖敌人」= BOSS
     · 友好单位：描述含「友好单位」（乌萨斯平民等）——进入目标点算营救、不计入歼灭数
   只输出非默认值，保持体积最小。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const G = path.join(ROOT, '构建', 'gd');
const OUT = path.join(ROOT, '游戏', 'data', 'enemy-flags.js');

const db = JSON.parse(fs.readFileSync(path.join(G, 'levels__enemydata__enemy_database.json'), 'utf8'));
const hb = JSON.parse(fs.readFileSync(path.join(G, 'excel__enemy_handbook_table.json'), 'utf8'));
const handbook = hb.enemyData || hb;
const arr = db.enemies || {};
const byKey = {};
Object.keys(arr).forEach(function (k) { const e = arr[k]; if (e && e.Key) byKey[e.Key] = e; });

function mv(x) { return (x && x.m_defined) ? x.m_value : undefined; }
const out = {};
let nLr = 0, nBoss = 0, nElite = 0, nFriend = 0, nNeutral = 0;
Object.keys(byKey).forEach(function (id) {
  const e = byKey[id], v = (e.Value || [])[0] || {}, d = v.enemyData || {};
  const lr = mv(d.lifePointReduce);
  const lrN = (lr == null) ? 1 : lr;
  const h = handbook[id] || {};
  const lvl = h.enemyLevel || 'NORMAL';
  // 友好单位标记：图鉴描述与敌人库描述任一含「友好单位」即算（乌萨斯平民等）
  const desc = (h.description || '') + ' ' + (mv(d.description) || '');
  const friendly = /友好单位/.test(desc) ? 1 : 0;
  // 中立单位标记：官方描述「中立单位，会被敌方优先攻击…」（反巫术变位炸弹等护送目标）
  const neutral = /中立单位/.test(desc) ? 1 : 0;
  if (lrN === 1 && lvl === 'NORMAL' && !friendly && !neutral) return;
  if (lrN !== 1) nLr++;
  if (lvl === 'BOSS') nBoss++;
  else if (lvl === 'ELITE') nElite++;
  if (friendly) nFriend++;
  if (neutral) nNeutral++;
  out[id] = [lrN, lvl === 'BOSS' ? 2 : (lvl === 'ELITE' ? 1 : 0), friendly, neutral];
});
fs.writeFileSync(OUT,
  '/* 自动生成，勿手改：node 构建/build_enemy_flags.js\n' +
  '   id -> [进入目标点扣血, 等级(0普通/1精英/2领袖), 友好单位, 中立单位] */\n' +
  'window.CR_EFLAG=' + JSON.stringify(out) + ';\n', 'utf8');
console.log('[eflag] ' + Object.keys(out).length + ' 条（扣血非 1 的 ' + nLr + '，BOSS ' + nBoss +
  '，ELITE ' + nElite + '，友好单位 ' + nFriend + '，中立单位 ' + nNeutral + '），' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
