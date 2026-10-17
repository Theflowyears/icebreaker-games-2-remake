/* 促融共竞 · 弹药类技能索引构建
   来源：构建/gd/excel__skill_table.json
     · 官方弹药类技能 = 技能持续 duration < 0（无限）且黑板带 attack@trigger_time = 攻击次数上限
     · 另收录黑板里出现 *ammo* 键的技能（ammo_recover / addtional_ammo_each / ammo_cost / ammo_discard_limit_count）
   输出：游戏/data/skill-ammo.js → window.CR_AMMO[skillId] = { a:[每级弹药数], r:每级弹药回复, d:duration }
   用途：① 技能的弹药消耗与耗尽结束  ② 官方「额外增益效果」里「双方携带不少于 4 名携带弹药类技能的干员」的可用条件 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const GD = path.join(ROOT, '构建', 'gd');
const OUT = path.join(ROOT, '游戏', 'data', 'skill-ammo.js');

const sk = JSON.parse(fs.readFileSync(path.join(GD, 'excel__skill_table.json'), 'utf8'));
const ops = JSON.parse(fs.readFileSync(path.join(ROOT, '游戏', 'data', 'gd-ops.js'), 'utf8')
  .replace(/^window\.GD_OPS=/, '').replace(/;\s*$/, ''));
const roster = new Set();
ops.forEach(function (o) { (o.skills || []).forEach(function (s) { if (s.sid) roster.add(s.sid); }); });

const out = {};
let nTrigger = 0, nAmmoKey = 0;
Object.keys(sk).forEach(function (id) {
  if (!roster.has(id)) return;
  const s = sk[id];
  if (!s || !s.levels || !s.levels.length) return;
  const ammo = [], rec = [];
  let hasAmmoKey = false, dur = 0;
  s.levels.forEach(function (lv) {
    let a = null, rc = null;
    (lv.blackboard || []).forEach(function (b) {
      if (b.key === 'attack@trigger_time' && b.value > 0) a = b.value;
      if (/ammo_recover/.test(b.key) && b.value > 0) rc = b.value;
      if (/ammo/i.test(b.key)) hasAmmoKey = true;
    });
    ammo.push(a);
    rec.push(rc);
    dur = lv.duration;
  });
  const anyAmmo = ammo.some(function (x) { return x != null; });
  if (!anyAmmo && !hasAmmoKey) return;
  if (anyAmmo) nTrigger++; else nAmmoKey++;
  const rec2 = {};
  out[id] = { a: ammo, d: dur };
  rec.forEach(function (v, i) { if (v != null) rec2[i] = v; });
  if (Object.keys(rec2).length) out[id].r = rec2;
});
fs.writeFileSync(OUT,
  '/* 自动生成，勿手改：node 构建/build_skill_ammo.js\n' +
  '   弹药类技能：{a:[每级弹药数], r:{等级:弹药回复}, d:duration(<0 表示无限，靠弹药耗尽结束)} */\n' +
  'window.CR_AMMO=' + JSON.stringify(out) + ';\n', 'utf8');
const ids = Object.keys(out);
console.log('[ammo] ' + ids.length + ' 个技能（attack@trigger_time ' + nTrigger + ' 个 / 仅 ammo 黑板键 ' + nAmmoKey +
  ' 个），' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
const sample = ids.slice(0, 6).map(function (k) { return k + '=' + JSON.stringify(out[k]); });
console.log('[ammo] 样例: ' + sample.join('  '));
