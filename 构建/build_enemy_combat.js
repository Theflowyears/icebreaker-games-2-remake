/* 促融共竞 · 敌人战斗属性构建
   来源：excel__enemy_handbook_table.json（官方 damageType）
        levels__enemydata__enemy_database.json（talentBlackboard：爆炸倍率 / 元素损伤比 / 沼泽免疫）
   输出：游戏/data/enemy-combat.js  ->  window.CR_ECOMBAT  */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const GD = path.join(ROOT, '构建', 'gd');
const OUT = path.join(ROOT, '游戏', 'data', 'enemy-combat.js');

const hb = JSON.parse(fs.readFileSync(path.join(GD, 'excel__enemy_handbook_table.json'), 'utf8'));
const db = JSON.parse(fs.readFileSync(path.join(GD, 'levels__enemydata__enemy_database.json'), 'utf8'));
const HAND = hb.enemyData || {};
const LIST = db.enemies || db;

/* 元素种类：官方「元素」共 5 种，损伤名称 -> 内部 ID */
const EP_KIND = [
  ['灼燃损伤', 'FIRE'], ['侵蚀损伤', 'WATER'], ['神经损伤', 'SANITY'],
  ['凋亡损伤', 'DARK'], ['狂躁损伤', 'ANGER']
];
/* 官方 damageType -> 引擎伤害类型 */
function dmgType(arr) {
  if (!arr || !arr.length) return null;
  for (const t of arr) {
    if (t === 'PHYSIC') return 'physical';
    if (t === 'MAGIC') return 'arts';
  }
  return null;             // NO_DAMAGE / HEAL 等：不造成伤害
}
function num(v) { return typeof v === 'number' ? v : null; }

const out = {};
let nDt = 0, nEp = 0, nBoom = 0, nMire = 0, epNoKind = [];

LIST.forEach(function (e) {
  const id = e.Key;
  const L0 = e.Value && e.Value[0] && e.Value[0].enemyData;
  if (!id || !L0) return;
  const rec = {};
  const hand = HAND[id];
  const dt = hand ? dmgType(hand.damageType) : null;
  if (dt) { rec.dt = dt; nDt++; }
  const tb = L0.talentBlackboard || [];
  const desc = (L0.description && L0.description.m_value) || '';
  const bb = {};
  tb.forEach(function (t) { bb[t.key] = t.value; });
  /* 死亡爆炸：boom.atk_scale / Boom.atk_scale（倍率） + projectile_range（半径，格） */
  const bs = num(bb['boom.atk_scale']) != null ? bb['boom.atk_scale'] : num(bb['Boom.atk_scale']);
  if (bs != null) {
    const rg = num(bb['boom.projectile_range']) != null ? bb['boom.projectile_range'] : num(bb['Boom.projectile_range']);
    const hl = num(bb['Boom.heal_scale']);
    rec.boom = hl != null ? [bs, rg == null ? 1.5 : rg, hl] : [bs, rg == null ? 1.5 : rg];
    nBoom++;
  }
  /* 元素损伤：EpDamage.attack@ep_damage_ratio（大小写两种前缀） */
  let ratio = num(bb['EpDamage.attack@ep_damage_ratio']);
  if (ratio == null) ratio = num(bb['epdamage.attack@ep_damage_ratio']);
  if (ratio != null) {
    let kind = null;
    for (const kv of EP_KIND) if (desc.indexOf(kv[0]) >= 0) { kind = kv[1]; break; }
    if (kind) { rec.ep = [ratio, kind]; nEp++; }
    else epNoKind.push(id + ' | ' + (L0.name && L0.name.m_value) + ' | ' + desc.slice(0, 40));
  }
  /* 沼泽免疫（mire[immune].move_speed） */
  Object.keys(bb).forEach(function (k) { if (/^mire\[immune\]/.test(k)) rec.mi = 1; });
  if (rec.mi) nMire++;
  /* 元素抗性：epResistance / epDamageResistance（官方：受到的元素损伤 = 损伤值×(1-抵抗×0.01)） */
  const at = L0.attributes || {};
  const epr = at.epResistance && at.epResistance.m_defined ? at.epResistance.m_value : null;
  if (epr) rec.epr = epr;
  const epd = at.epDamageResistance && at.epDamageResistance.m_defined ? at.epDamageResistance.m_value : null;
  if (epd) rec.epd = epd;
  if (Object.keys(rec).length) out[id] = rec;
});

const ids = Object.keys(out);
const JS = '/* 自动生成，勿手改：node 构建/build_enemy_combat.js\n' +
  '   官方敌人战斗属性：dt 伤害类型(physical/arts) ep [元素损伤比,元素] boom [爆炸倍率,半径格] mi 沼泽免疫 */\n' +
  'window.CR_ECOMBAT=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(OUT, JS);
console.log('BUILD 敌人战斗属性 ' + ids.length + ' 条  (' + Math.round(JS.length / 1024) + ' KB)');
console.log('  伤害类型 ' + nDt + ' / 死亡爆炸 ' + nBoom + ' / 元素损伤 ' + nEp + ' / 沼泽免疫 ' + nMire);
console.log('  -> ' + OUT);
if (epNoKind.length) {
  console.log('  元素损伤但描述未写明元素种类（已跳过）：' + epNoKind.length);
  epNoKind.slice(0, 10).forEach(function (s) { console.log('     ' + s); });
}
