/* 构建：技能数据（含 7 级 + 专精一/二/三 共 10 档） -> 游戏/data/gd-skills.js
   来源：官方 excel/skill_table.json
   输出结构：
     window.GD_SKILLS["<skillId>"] = {
       name, iconId, charge, trig, rangeId, spCost, initSp, dur, desc, bb, eff,   // bb/eff = 7 级（Lv7）
       levels: [ {spCost, initSp, dur, desc, rangeId, bb, eff}, ... ]            // 10 档：0-6 = Lv1-7, 7-9 = M1-M3
     }
   引擎按 mastery(0..3) 取 levels[6 + mastery]。 */
const fs = require('fs');
const st = JSON.parse(fs.readFileSync('gd/excel__skill_table.json', 'utf8'));
const OUTF = 'F:/DSHtemporary/促融共竞复刻/游戏/data/gd-skills.js';

function bb2obj(list) { const o = {}; (list || []).forEach(b => { if (b && b.key != null) o[b.key] = b.value; }); return o; }
function effOf(bb) {
  const g = k => (bb[k] != null ? bb[k] : null);
  const out = { atkMul: 1, atkMul2: 1, atkStatMul: 1, times: 1, maxTarget: 1, intervalDelta: 0, aspd: 0,
    defMul: 1, resDelta: 0, healMul: 1, hpMul: 1, blockDelta: 0, cost: 0, sp: 0, stun: 0, slow: 0, force: 0 };
  let v;
  /* atk_scale / attack@atk_scale = **伤害倍率**（打出去的那一下乘多少），
     与 atk = **攻击力属性加成**（面板攻击力乘多少）是两件事，必须分开存：
       · 全库 400 个技能带 atk（攻击力+80% 这类），362 个带 atk_scale，只有 31 个两者都有；
       · 旧 build 只存了 atk_scale，于是「攻击力强化·α/β/γ型」「迅捷打击」「治疗强化」
         等 369 个技能（占绝大多数）在运行期**完全没有伤害提升** —— 这正是用户报的「技能伤害刮痧」。 */
  v = g('atk_scale') != null ? g('atk_scale') : g('attack@atk_scale'); if (v != null) out.atkMul = v > 3 ? v / 100 : v;
  v = g('atk'); if (v != null) out.atkStatMul = v > 5 ? 1 + v / 100 : 1 + v;
  v = g('attack@atk_scale_2'); if (v != null) out.atkMul2 = v > 3 ? v / 100 : v;
  v = g('times'); if (v != null) out.times = v;
  v = g('attack@times'); if (v != null) out.times = v;
  v = g('max_target'); if (v != null) out.maxTarget = v;
  v = g('attack@max_target'); if (v != null) out.maxTarget = v;
  v = g('attack@interval'); if (v != null) out.intervalDelta = v;
  v = g('attack_speed'); if (v != null) out.aspd = v;
  v = g('heal_scale'); if (v != null) out.healMul = v;
  v = g('def_scale'); if (v != null) out.defMul = v;
  v = g('max_hp'); if (v != null && v < 5) out.hpMul = 1 + v;
  v = g('cost'); if (v != null) out.cost = v;
  v = g('sp'); if (v != null) out.sp = v;
  v = g('stun'); if (v != null) out.stun = v;
  v = g('sluggish'); if (v != null) out.slow = v;
  return out;
}

const out = {};
let n = 0, nlev = 0;
Object.keys(st).forEach(function (sid) {
  const s = st[sid];
  const L = s.levels || [];
  if (!L.length) return;
  const levels = L.map(function (l) {
    const bb = bb2obj(l.blackboard);
    const sp = l.spData || {};
    return {
      spCost: sp.spCost != null ? sp.spCost : 0,
      initSp: sp.initSp != null ? sp.initSp : 0,
      charge: sp.spType || 'INCREASE_WITH_TIME',
      increment: sp.increment != null ? sp.increment : 1,
      maxCharge: sp.maxChargeTime != null ? sp.maxChargeTime : 1,
      dur: l.duration || 0,
      desc: l.description || '',
      name: l.name || '',
      rangeId: l.rangeId || null,
      skillType: l.skillType || 'MANUAL',
      bb: bb, eff: effOf(bb)
    };
  });
  const base = levels[Math.min(6, levels.length - 1)];      // 7 级作为基准
  out[sid] = {
    name: base.name || sid, iconId: s.iconId || null,
    charge: base.charge, trig: base.skillType, rangeId: base.rangeId,
    spCost: base.spCost, initSp: base.initSp, dur: base.dur, desc: base.desc,
    raw: base.desc, bb: base.bb, eff: base.eff,
    levels: levels
  };
  n++; nlev += levels.length;
});

fs.writeFileSync(OUTF, '/* 自动生成 by 构建/build_skills.js —— 技能（10 档：Lv1-7 + M1-M3） */\n'
  + 'window.GD_SKILLS=' + JSON.stringify(out) + ';\n', 'utf8');
console.log('skills', n, 'total levels', nlev, 'size', (fs.statSync(OUTF).size / 1024 / 1024).toFixed(1) + 'MB');
const a = out['skchr_angel_1'];
if (a) console.log('skchr_angel_1 levels:', a.levels.map((l, i) => (i < 7 ? 'Lv' + (i + 1) : 'M' + (i - 6)) + ':' + (l.bb.atk_scale || '-') + '/sp' + l.spCost).join(' '));
