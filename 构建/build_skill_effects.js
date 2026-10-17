/* ==========================================================================
   构建：把每个技能的黑板（blackboard）**离线编译成指令序列**
   产物：游戏/data/skill-ops.js → window.CR_SKILL_OPS[skillId] = { base:[...], diff:{6:[...],7:[...],...} }
   目的：运行期不再解析文本/黑板，只按指令执行（用户明确要求）。

   指令集（v1，覆盖促融用得到的全部机制类别）：
     dmg    伤害   {scale, times, type?, maxTarget?, atkScale2?}
     buff   属性   {attr, mul?|flat?, dur?}          attr: atk/def/aspd/hp/res/block/atkInterval
     heal   治疗   {scale, aoe?, dur?}
     cost   回费   {amount}
     sp     技力   {amount, scope?}
     cc     控制   {kind, dur?, force?}              kind: stun/cold/slow/force/sleep/bind
     summon 召唤   {key, cnt?, dur?}
     range  范围   {rangeId?|forward?}
     raw    未归类 {key, value}                      —— 不丢数据，引擎可兜底
   ========================================================================== */
const fs = require('fs');
const ROOT = 'F:/DSHtemporary/促融共竞复刻';
global.window = global;
require(ROOT + '/游戏/data/gd-skills.js');
const S = global.GD_SKILLS;

/* 黑板键 → 指令。支持 attack@ 前缀（= 本次攻击生效） */
const ATTR = {
  atk: ['atk', 'mul'], def: ['def', 'mul'], attack_speed: ['aspd', 'flat'],
  base_attack_time: ['atkInterval', 'flat'], max_hp: ['hp', 'mul'], hp_ratio: ['hp', 'mul'],
  magic_resistance: ['res', 'flat'], block_cnt: ['block', 'flat'], move_speed: ['moveSpeed', 'flat']
};
const CC = {
  stun: 'stun', cold: 'cold', sluggish: 'slow', sleep: 'sleep', bind: 'bind', levitate: 'levitate'
};

function compile(bb) {
  const ops = [];
  const keys = Object.keys(bb || {});
  const seen = {};
  keys.forEach(function (rawKey) {
    const onAttack = /^attack@/.test(rawKey);
    const k = rawKey.replace(/^attack@/, '');
    const v = bb[rawKey];
    const tag = onAttack ? 'atk' : 'self';
    if (v == null) return;
    /* ------------------------------------------------------------------
       已由 model.skillRuntime 在运行期读取的键：这里只留一条 {k:'model'} 标记。
       为什么不再产出一条可执行指令：这些效果的语义（多段伤害的第二组、元素攻击的种类、
       持续回费的总量/速率）都必须和技能描述原文一起判断，运行期在 model 里一次性算好；
       指令表再执行一遍就会重复结算。留标记是为了「不丢数据、可审计」。
         multi_times / multi_atk_scale / multi_hit_interval  多段伤害（model 第 ⑬ 组）
         append/extra/final_atk_scale                          追加一段伤害
         atk_scale_aoe                                         开技能瞬间的范围伤害
         ep_damage_ratio / element_atk_scale / extra_ep_damage_scale  攻击附带元素损伤（第 ⑭ 组）
         cost_period / trig_cnt / <前缀>[cost].cost+interval / [start_cost].cost  部署费用（第 ⑮ 组）
       ------------------------------------------------------------------ */
    if (/^(multi_times|multi_atk_scale|multi_hit_interval|append_atk_scale|extra_atk_scale|final_atk_scale|atk_scale_aoe|ep_damage_ratio|element_atk_scale|extra_ep_damage_scale|cost_period|trig_cnt)$/.test(k)
        || /\[[^\]]*cost[^\]]*\]\.(cost|interval)$/.test(rawKey)
        || /\[start_cost\]\.cost$/.test(rawKey)) {
      ops.push({ k: 'model', key: rawKey, value: v });
      return;
    }
    // 伤害
    if (k === 'atk_scale' || k === 'atk_scale_2' || k === 'damage_scale') {
      const cur = ops.filter(function (o) { return o.k === 'dmg'; })[0];
      const scale = v > 3 ? v / 100 : v;
      if (cur) { if (k === 'atk_scale_2') cur.scale2 = scale; else cur.scale = scale; }
      else ops.push({ k: 'dmg', scale: scale, onAttack: onAttack });
      return;
    }
    if (k === 'times') { const d = ops.filter(function (o) { return o.k === 'dmg'; })[0]; if (d) d.times = v; else ops.push({ k: 'dmg', times: v, onAttack: onAttack }); return; }
    if (k === 'max_target' || k === 'cnt' || k === 'max_cnt') { const d = ops.filter(function (o) { return o.k === 'dmg'; })[0]; if (d) d.maxTarget = v; return; }
    /* atk 有两个来源，必须分开（第 114 轮修）：
       · 技能期属性键 `atk`（400 个技能，值 0.8 = +80%、3.3 = +330%）
         —— 它是**整段技能期间的面板攻击力倍率**，由 model.skillRuntime 的 atkStatMul
            交给 engine.calc 统一施加；这里不再产出指令，否则会与 calc 重复相乘。
       · 逐次攻击键 `attack@atk`（14 个技能）—— 只在这一次攻击生效，保留为 mul 指令。
       注意旧代码把比例写进了 flat（`{attr:'atk', flat:3.3}`），而运行期的 flat 是
       「攻击力 +3.3 点」—— 黄昏的 +330% 就这样变成了 +3.3 点，等于没有。 */
    if (k === 'atk') {
      if (!onAttack) return;
      const cur = ops.filter(function (o) { return o.k === 'buff' && o.attr === 'atk'; })[0];
      if (cur) cur.mul = (cur.mul == null ? 1 : cur.mul) * (1 + v);
      else ops.push({ k: 'buff', attr: 'atk', mul: 1 + v, onAttack: true });
      return;
    }
    if (k === 'max_hp' || k === 'hp_ratio') {
      /* 官方把「生命上限 +X%」与「生命上限 +N 点」写在同一个键上：
         |v| < 5 是比例（0.5 = +50%，1 = +100%），≥5 是加算点数（黄昏 / 熔毁 = +5000）。
         旧代码一律按 1+v 当倍率，于是黄昏的生命上限变成 ×5001。 */
      if (Math.abs(v) < 5) ops.push({ k: 'buff', attr: 'hp', mul: 1 + v, onAttack: onAttack });
      else ops.push({ k: 'buff', attr: 'hp', flat: v, onAttack: onAttack });
      return;
    }
    if (ATTR[k]) {
      const a = ATTR[k];
      ops.push({ k: 'buff', attr: a[0], mul: a[1] === 'mul' ? 1 + v : null, flat: a[1] === 'flat' ? v : null, onAttack: onAttack });
      return;
    }
    if (k === 'interval') { const d = ops.filter(function (o) { return o.k === 'dmg'; })[0]; if (d) d.interval = v; else ops.push({ k: 'buff', attr: 'atkInterval', flat: v }); return; }
    if (k === 'heal_scale') { ops.push({ k: 'heal', scale: v > 3 ? v / 100 : v, onAttack: onAttack }); return; }
    if (k === 'hp_recovery_per_sec') { ops.push({ k: 'heal', perSec: v }); return; }
    if (k === 'cost') { ops.push({ k: 'cost', amount: v }); return; }
    if (k === 'sp') { ops.push({ k: 'sp', amount: v, scope: onAttack ? 'self' : 'all' }); return; }
    if (CC[k]) { ops.push({ k: 'cc', kind: CC[k], dur: v, onAttack: onAttack }); return; }
    if (k === 'force') { ops.push({ k: 'cc', kind: 'force', force: v }); return; }
    if (k === 'duration' || k === 'skill_max_trigger_time') { ops.forEach(function (o) { if (o.dur == null) o.dur = v; }); return; }
    if (k === 'range_id') { ops.push({ k: 'range', rangeId: v }); return; }
    if (k === 'ability_range_forward_extend') { ops.push({ k: 'range', forward: v }); return; }
    if (k === 'enemy_key' || k === 'token_key') { ops.push({ k: 'summon', key: v }); return; }
    if (k === 'max_summon_cnt') { const s = ops.filter(function (o) { return o.k === 'summon'; })[0]; if (s) s.cnt = v; else ops.push({ k: 'summon', cnt: v }); return; }
    if (k === 'prob') { ops.forEach(function (o) { if (o.prob == null) o.prob = v; }); return; }
    if (k === 'taunt_level') { ops.push({ k: 'taunt', level: v }); return; }
    // —— 战斗相关的补充映射 ——
    /* 以下三类是「会实际影响战斗表现」但此前落进未归类的键（第 116 轮审计：按官方出现次数排序，
       在排除已有读取者的键之后，这三类排在最前面且语义可由官方描述原文确定）：
         constraint                    陷阱/技能的「束缚 N 秒」→ 与 bind 同义（罗宾/霜华/…”击倒猎物”）
         fear / attack@fear            官方异常效果「恐惧」→ kind='fear'（引擎按「不可阻挡 + 逃跑」实现）
         damage_hitrate_physical/magical  命中率降低 → 目标普攻按命中率判定打空（艾拉「眩目阻滞」-30%）
         hp_recovery_per_sec_ratio     每秒回复相当于攻击力 X% 的生命（炼金单元一族） */
    if (k === 'constraint') { ops.push({ k: 'cc', kind: 'bind', dur: v }); return; }
    if (k === 'fear') { ops.push({ k: 'cc', kind: 'fear', dur: v, onAttack: onAttack }); return; }
    if (k === 'damage_hitrate_physical' || k === 'damage_hitrate_magical') {
      const cur = ops.filter(function (o) { return o.k === 'hitrate'; })[0];
      if (cur) { if (k === 'damage_hitrate_physical') cur.phys = v; else cur.arts = v; }
      else ops.push({ k: 'hitrate', phys: k === 'damage_hitrate_physical' ? v : 0,
        arts: k === 'damage_hitrate_magical' ? v : 0, dur: bb.sluggish || bb.duration || 9 });
      return;
    }
    if (k === 'hp_recovery_per_sec_ratio') { ops.push({ k: 'heal', perSecAtkRatio: v }); return; }
    if (k === 'attack@atk_to_hp_recovery_ratio' || k === 'atk_to_hp_recovery_ratio') { ops.push({ k: 'heal', onHitRatio: v, onAttack: onAttack }); return; }
    if (k === 'hp_recovery_per_sec_by_max_hp_ratio') { ops.push({ k: 'heal', perSecMaxHpRatio: v }); return; }
    if (k === 'damage_resistance') { ops.push({ k: 'buff', attr: 'takenMul', flat: -v }); return; }
    if (k === 'max_stack_cnt') { ops.forEach(function (o) { if (o.stacks == null) o.stacks = v; }); return; }
    if (k === 'projectile_range' || k === 'attack@projectile_range') { ops.push({ k: 'dmg', projectileRange: v, onAttack: onAttack }); return; }
    if (k === 'attack@trigger_time' || k === 'ct') { ops.forEach(function (o) { if (o.ct == null) o.ct = v; }); return; }
    if (k === 'interval' && onAttack) { const d = ops.filter(function (o) { return o.k === 'dmg'; })[0]; if (d) d.interval = v; else ops.push({ k: 'dmg', interval: v, onAttack: true }); return; }
    if (k === 'sp') { ops.push({ k: 'sp', amount: v, scope: onAttack ? 'self' : 'all' }); return; }
    // 未归类：原样保留，不丢数据
    ops.push({ k: 'raw', key: rawKey, value: v });
  });
  return ops;
}

const out = {};
let total = 0, diffSaved = 0, rawKeys = {};
Object.keys(S).forEach(function (sid) {
  const sk = S[sid];
  const lv = sk.levels || [];
  if (!lv.length) return;
  const perLevel = lv.map(function (l) { return compile(l.bb); });
  let base = perLevel[Math.min(6, perLevel.length - 1)] || [];
  const diff = {};
  for (let i = 0; i < perLevel.length; i++) {
    const a = JSON.stringify(perLevel[i]);
    const b = JSON.stringify(i === 0 ? null : perLevel[i - 1]);
    if (a !== b) diff[i] = perLevel[i];
    else diffSaved++;
  }
  perLevel.forEach(function (ops) { ops.forEach(function (o) { if (o.k === 'raw') rawKeys[o.key] = (rawKeys[o.key] || 0) + 1; }); });
  out[sid] = { base: base, diff: diff };
  total++;
});
const js = '/* 自动生成 by 构建/build_skill_effects.js —— 技能指令序列（离线编译，运行期不再解析黑板） */\n'
  + 'window.CR_SKILL_OPS=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(ROOT + '/游戏/data/skill-ops.js', js);
console.log('技能 ' + total + '  压缩省掉 ' + diffSaved + ' 个重复档位  产物 ' + (js.length / 1024 / 1024).toFixed(2) + ' MB');
const rk = Object.keys(rawKeys).sort(function (a, b) { return rawKeys[b] - rawKeys[a]; });
console.log('未归类的黑板键 ' + rk.length + ' 种，前 15: ' + rk.slice(0, 15).map(function (k) { return k + '(' + rawKeys[k] + ')'; }).join(', '));
