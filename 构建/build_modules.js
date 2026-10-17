/* 构建：从官方数据表生成干员模组数据  gd-modules.js
   输入：gd/excel__uniequip_table.json、gd/excel__battle_equip_table.json、gd/excel__character_table.json
   输出：游戏/data/gd-modules.js   window.GD_MODULES = { charId: [module,...] }        */
const fs = require('fs'), path = require('path');
const R = __dirname + '/gd';
const OUTF = 'F:/DSHtemporary/促融共竞复刻/游戏/data/gd-modules.js';

const unie = JSON.parse(fs.readFileSync(path.join(R, 'excel__uniequip_table.json'), 'utf8'));
const batt = JSON.parse(fs.readFileSync(path.join(R, 'excel__battle_equip_table.json'), 'utf8'));
const chars = JSON.parse(fs.readFileSync(path.join(R, 'excel__character_table.json'), 'utf8'));

const equipDict = unie.equipDict || {};
const charEquip = unie.charEquip || {};

function bb2obj(list) {
  const o = {};
  (list || []).forEach(b => { if (b && b.key != null) o[b.key] = b.value; });
  return o;
}

const out = {};
let n = 0;
for (const charId in charEquip) {
  const ids = charEquip[charId] || [];
  const list = [];
  ids.forEach(function (uid, i) {
    const d = equipDict[uid];
    if (!d) return;
    const be = batt[uid] || {};
    const phases = (be.phases || []).map(function (p) {
      const attr = bb2obj(p.attributeBlackboard);
      const trait = [];
      const talents = [];
      (p.parts || []).forEach(function (pt) {
        const ov = pt.overrideTraitDataBundle;
        if (ov && ov.candidates) ov.candidates.forEach(function (c) {
          trait.push({ desc: c.additionalDescription || c.overrideDescripton || '', bb: bb2obj(c.blackboard), cond: c.unlockCondition || null });
        });
        const ad = pt.addOrOverrideTalentDataBundle;
        if (ad && ad.candidates) ad.candidates.forEach(function (c) {
          talents.push({ idx: c.talentIndex, name: c.name || '', up: c.upgradeDescription || c.description || '', bb: bb2obj(c.blackboard) });
        });
      });
      return { lv: p.equipLevel, attr: attr, trait: trait, talent: talents };
    });
    list.push({
      id: uid,
      name: d.uniEquipName || uid,
      // INITIAL = ORIGINAL 证章；ADVANCED/DEFAULT 等为专属模组
      type: d.type || 'INITIAL',
      typeName1: d.typeName1 || (d.type === 'INITIAL' ? 'ORIGINAL' : ''),
      typeName2: d.typeName2 || null,
      short: (d.typeName2 || '').toString().toUpperCase(),
      icon: d.uniEquipIcon || (d.type === 'INITIAL' ? 'original' : ''),
      order: d.charEquipOrder != null ? d.charEquipOrder : i,
      unlockPhase: d.unlockEvolvePhase || 'PHASE_0',
      showPhase: d.showEvolvePhase || 'PHASE_2',
      unlockLevel: d.unlockLevel || 0,
      desc: d.uniEquipDesc || '',
      color: d.charColor || '',
      maxLevel: phases.length,
      phases: phases
    });
  });
  if (list.length) { list.sort(function (a, b) { return a.order - b.order; }); out[charId] = list; n += list.length; }
}

const header = '/* 自动生成：干员模组（uniequip + battle_equip）—— 共 ' + Object.keys(out).length + ' 名干员 / ' + n + ' 个模组 */\n';
fs.writeFileSync(OUTF, header + 'window.GD_MODULES=' + JSON.stringify(out) + ';\n', 'utf8');
console.log('operators with modules:', Object.keys(out).length, ' modules:', n);
console.log('size', (fs.statSync(OUTF).size / 1024).toFixed(0), 'KB');
// 抽样
const c = chars['char_103_angel'] ? 'char_103_angel' : Object.keys(out)[0];
console.log('sample', c, JSON.stringify(out[c]).slice(0, 700));
