/* ==========================================================================
   促融共竞 · 单位模型（干员 / 敌人）
   ========================================================================== */
(function (w) {
  'use strict';
  var F = w.BF;
  var M = {};
  M.uid = 1;

  /* ---------------- 官方子职业特性表 ----------------
     「对空」「医疗」「常态不攻击」三项都属于**子职业特性**，不是逐干员数据。
     下表由参考实现 Stronghold-Protocol 的 data/chess.json（构建期从官方特性文本分类）
     按 subProfessionId 归纳得出，参考侧同一子职业 100% 一致；我方数据只有 sub 字段，
     所以按同一口径在运行期查表。来源对应参考项目的 server/sim/professions.js:
       canHitFly / blockFly —— professions.js:49-59 PROFESSION_DEFAULTS + :468-589 SUB
       heal{mode,count,falloff,farMul} —— professions.js:529-535
       noAttack(吟游者) —— professions.js:539
  ------------------------------------------------------------------ */
  /* 近战位却能对空的子职业（参考 SUB 表 + data/chess.json canHitFly=true） */
  var SUB_AIR = { agent: 1, hookmaster: 1, lord: 1, shotprotector: 1, skywalker: 1 };
  /* 远程位却不能对空的子职业：
     bombarder/fortress 的官方特性文本就是「对…地面敌人造成伤害」（参考 data canHitFly=false）；
     traper 见参考 professions.js:588「attack: ranged, canHitFly: false」；
     phalanx 常态不攻击；bard 不攻击；医护类不打敌人（见下方 SUB_HEAL）。 */
  var SUB_NO_AIR = { bombarder: 1, fortress: 1, traper: 1, phalanx: 1, bard: 1,
                     /* 医护类本身不打敌人（普攻是治疗），canHitFly 与参考 data 一样取 false */
                     physician: 1, ringhealer: 1, chainhealer: 1, healer: 1, wandermedic: 1 };
  /* 医疗子职业：**普通攻击就是治疗**（参考 professions.js:52 MEDIC 默认 dmgType 'heal'
     + :529-535 的 heal 模式）。咒愈师 incantationmedic 不在表内 —— 官方它打法术伤害。 */
  var SUB_HEAL = {
    physician: { mode: 'single' },
    ringhealer: { mode: 'multi', count: 3 },
    chainhealer: { mode: 'chain', count: 3, falloff: 0.25 },
    healer: { mode: 'single', farMul: 0.8, nearDist: 2 },
    wandermedic: { mode: 'single' }
  };
  M.SUB_AIR = SUB_AIR; M.SUB_NO_AIR = SUB_NO_AIR; M.SUB_HEAL = SUB_HEAL;
  /** 该子职业能否选中空中单位（官方：远程位默认对空，近战位只有少数分支能对空） */
  M.canHitAirOf = function (op) {
    if (SUB_NO_AIR[op.sub]) return false;
    if (SUB_AIR[op.sub]) return true;
    return op.pos === 'RANGED';
  };
  /** 该子职业的医疗模式（普攻治疗），非医疗返回 null */
  M.healModeOf = function (op) { return SUB_HEAL[op.sub] ? Object.assign({}, SUB_HEAL[op.sub]) : null; };

  /* ---------------- 技能效果归一化 ----------------
     官方 blackboard 的 key 形如 attack@atk_scale、attack@times 等，统一转成运行时字段 */
  /** 取该技能在该专精档位下的**离线编译指令序列**（构建期由 构建/build_skill_effects.js 生成） */
  function opsFor(sid, mi) {
    var T = w.CR_SKILL_OPS && w.CR_SKILL_OPS[sid];
    if (!T) return null;
    var idx = Math.min(6 + mi, 9);
    var ops = T.diff[0] || T.base || [];
    for (var i = 0; i <= idx; i++) if (T.diff[i]) ops = T.diff[i];
    return ops;
  }
  function skillRuntime(sk, mastery) {
    var mi = (mastery == null ? 3 : mastery);
    var LV = (sk.levels && sk.levels[Math.min(6 + mi, sk.levels.length - 1)]) || null;
    var bb = (LV && LV.bb) || sk.bb || {}, eff = (LV && LV.eff) || sk.eff || {};
    function g(k) { return bb[k] != null ? bb[k] : null; }
    var r = {
      name: (LV && LV.name) || sk.name, desc: (LV && LV.desc) || sk.desc || sk.raw || '',
      spCost: (LV ? LV.spCost : sk.spCost) || 0, initSp: (LV ? LV.initSp : sk.initSp) || 0,
      // dur < 0（官方用 -1 表示无限持续）必须保留符号，不能 || 0 抹成 0
      dur: (function () { var d = (LV ? LV.dur : sk.dur); return (d == null) ? 0 : d; })(),
      charge: (LV && LV.charge) || sk.charge || 'INCREASE_WITH_TIME',
      trig: (LV && LV.skillType) || sk.trig || 'MANUAL',
      rangeId: (LV && LV.rangeId) || sk.rangeId || null, mastery: mi, level: 6 + mi,
      /* atkScale = **伤害倍率**（打出去那一下乘多少，来自 atk_scale / attack@atk_scale）；
         atkStatMul = **攻击力属性倍率**（技能期间面板攻击力乘多少，来自黑板 atk）。
         第 114 轮修：旧代码把两者混成一个 atkMul，`atk_scale` 被 calc 乘进面板、
         又在攻击时乘一次（重复）；而 400 个只带 `atk` 的技能（攻击力强化·γ型、黄昏…）
         反而一次都没乘 —— 用户报的「技能伤害刮痧」主要就是后者。 */
      atkScale: eff.atkMul || 1, atkScale2: eff.atkMul2 || 1, atkStatMul: eff.atkStatMul || 1,
      times: eff.times || 1, maxTarget: eff.maxTarget || 1,
      intervalDelta: eff.intervalDelta || 0, aspd: eff.aspd || 0,
      defScale: eff.defMul || 1, resDelta: eff.resDelta || 0, healScale: eff.healMul || 1,
      hpScale: eff.hpMul || 1, blockDelta: eff.blockDelta || 0,
      cost: eff.cost || 0, sp: eff.sp || 0, stun: eff.stun || 0, slow: eff.slow || 0,
      /* BUG（已修）：这里原来默认 'physical'，而官方 skill_table 里 bb.damage_type 出现 0 次、
         也没有技能带 dmgType 字段 → engine.js 的「开技能时用 skill.dmgType」三元**恒取 physical**，
         术师/辅助一开技能普攻就从法术变物理，被高防敌人吃掉大半伤害。默认 null 表示"没指定"，
         由 engine 回落到职业判定。 */
      force: eff.force || 0, dmgType: null, bb: bb, isHeal: false, isAoe: false,
      // 离线编译好的指令序列：运行期直接执行，不再解析黑板
      ops: opsFor(sk.id || sk.sid || '', mi) || [],
      sid: sk.id || sk.sid || ''
    };
    var v;
    v = g('atk_scale') != null ? g('atk_scale') : g('attack@atk_scale');
    if (v != null) r.atkScale = v > 3 ? v / 100 : v;
    v = g('attack@atk_scale_2'); if (v != null) r.atkScale2 = v > 3 ? v / 100 : v;
    v = g('atk'); if (v != null) r.atkStatMul = v > 5 ? 1 + v / 100 : 1 + v;   // 技能期攻击力倍率（0.5 = +50%）
    v = g('attack@times'); if (v != null) r.times = v;
    v = g('attack@max_target'); if (v != null) r.maxTarget = v;
    v = g('attack@interval'); if (v != null) r.intervalDelta = v;
    v = g('attack@range_id'); if (v) r.rangeId = v;
    v = g('heal_scale'); if (v != null) r.healScale = v;
    v = g('def_scale'); if (v != null) r.defScale = v;
    v = g('def'); if (v != null && v < 3) r.defScale = v;
    v = g('res'); if (v != null && Math.abs(v) < 200) r.resDelta = v;
    v = g('max_hp'); if (v != null && v > 0 && v < 5) r.hpScale = 1 + v;
    v = g('stun'); if (v != null && v > 0) r.stun = v;
    v = g('sluggish'); if (v != null && v > 0) r.slow = v;
    var dt = g('damage_type');
    if (dt === 'ART' || dt === 'MAGIC') r.dmgType = 'arts';
    else if (dt === 'TRUE') r.dmgType = 'true';
    if (sk.dmgType === 'arts') r.dmgType = 'arts';
    r.isHeal = /治疗|回复|恢复/.test(r.desc) && !/攻击力/.test(r.desc);
    r.isAoe = /范围|所有|溅射/.test(r.desc) || r.maxTarget > 1;

    /* ======================================================================
       补充解释：高频但此前**没有任何读取者**的技能黑板键（第 112 轮）
       ----------------------------------------------------------------------
       以下每一条都写明「黑板键名 — 官方语义 — 来源」。来源分三类：
         · 参考-强堡协议-01-战斗引擎算法.md §6.7「黑板键 → mods 的映射表」(文档:1042-1052)
           —— 参考实现 Stronghold-Protocol 的 server/sim/content/generic.js:122-155 的官方口径归纳；
         · 参考-强堡协议-01 §1「状态标志」(文档:320/444) 与 §4「阻挡」(文档:621)
           —— 浮空/沉睡/恐惧/不可阻挡的官方语义；
         · 官方 skill_table 黑板本身（游戏/data/gd-skills.js，构建期由官方 excel__skill_table 抽出）的
           取值分布（我按 frequencies 统计过：force 310 次、silence 40、sleep 50、levitate 50、
           shield_* 共 90+、def_penetrate* 100、one_minus_status_resistance 60 …）。
       凡是官方未给出确切公式的，一律在注释里写「近似」，不编造数值。
       ====================================================================== */
    /* —— ① 无视防御 / 无视法抗 ——
       def_penetrate        按**比例**无视目标防御力（0.5 = 无视 50% 防御）
       def_penetrate_fixed  无视目标的**固定**防御力（150 = 目标防御 -150）
       magic_resist_penetrate_fixed 无视目标的固定法术抗性
       来源：参考-强堡协议-01 §6.7 映射表（文档:1047-1048：
             def_penetrate_fixed→defIgnoreFlat、magic_resist_penetrate_fixed→resIgnoreFlat）。
       结算在 engine.hurtEnemy（攻方技能开启期间生效）。 */
    r.defPen = g('def_penetrate') || 0;
    r.defPenFixed = g('def_penetrate_fixed') || 0;
    r.resPenFixed = g('magic_resist_penetrate_fixed') || 0;
    /* —— ② 受伤减免 ——
       damage_resistance = 受到伤害降低的比例（0.3 = 受伤 ×0.7）。
       来源：参考-强堡协议-01 §6.7（文档:1046：damage_resistance→dmgTakenMul(1−v)）。 */
    v = g('damage_resistance'); if (v != null) r.takenMul = 1 - v;
    /* —— ③ 护盾（官方「屏障」） ——
       shield_value / shield_hp_ratio / shield_max_hp_ratio / shield_scale / shield_scale_skill
         = 开场给自己挂一层护盾，数值可能是**固定值**（shield_value=1000）
           或**生命上限比例**（shield_hp_ratio/shield_max_hp_ratio/shield_scale）。
       shield_duration = 护盾存在时间（秒；官方另有 shield_max_duration=30 为上限）。
       来源：参考-强堡协议-01 §6.7「描述文本规则」（文档:1059：
             「屏障」+ shield_max_hp_ratio/hp_ratio ⇒ 开场自身护盾 buff，带衰减 onTick）。
       shield_decrease 为负值 ⇒ 官方「护盾减少」（削弱类），同样按加算处理。 */
    r.shieldFixed = g('shield_value') || 0;
    r.shieldPct = (g('shield_hp_ratio') || g('shield_max_hp_ratio') || g('shield_scale') || g('shield_scale_skill') || 0);
    v = g('shield_duration'); if (v == null) v = g('shield_max_duration');
    r.shieldDur = v || 0;
    v = g('shield_decrease'); if (v != null) r.shieldFixed += v;
    /* —— ④ 异常状态（官方「异常效果」） ——
       silence=沉默（无法使用技能）、sleep=沉睡（无法行动，受击解除）、
       bind=束缚（无法移动、仍可攻击）、levitate=浮空（无法移动攻击且**不占阻挡位**）、
       frozen=冻结（无法行动）、stun=晕眩、cold/sluggish=寒冷/迟缓（攻速降低）。
       来源：参考-强堡协议-01 §1（文档:320「unblockable/levitate/fear/sleep 不阻挡」、
             :444「levitate ⇒ 变为空中单位」）、§4（文档:621 浮空与近地悬浮的口径）、
             以及官方 excel__character_table 的 immunities 字段（stun/silence/sleep/frozen/levitate 五项，
             参考-强堡协议-04 文档:355 抄录）。
       已有的 sluggish→slow、stun、force 走原路；本轮补齐 silence/sleep/bind/levitate/frozen。 */
    v = g('silence'); if (v != null && v > 0) r.silence = v;
    v = g('sleep'); if (v != null && v > 0) r.sleep = v;
    v = g('bind'); if (v != null && v > 0) r.bind = v;
    v = g('levitate'); if (v != null && v > 0) r.levitate = v;
    v = g('frozen'); if (v != null && v > 0) r.frozen = v;
    v = g('frozen_duration'); if (v != null && v > 0) r.frozen = Math.max(r.frozen || 0, v);
    /* —— ⑤ 位移（官方「力度」） ——
       force=力度等级（官方取值 0..4 以上）、base_force_level=基础力度、
       dist=位移距离（格）、move_speed=移动速度倍率（技能期间推动速度）。
       来源：参考-强堡协议-01 §6.7（文档:1062「力度类『推开/拖拽』⇒ battle.push / pullToFront，
             并按 PUSH_EFFECT_SKILLS 决定用哪张位移表」）。
       ⚠ 官方**没有公开**「力度 → 位移格数」的换算表（参考项目也要按技能名查表），
         本引擎按「位移格数 = clamp(力度, 0, 4)」近似，见 engine.pushEnemy 的注释。 */
    v = g('base_force_level'); if (v != null && !r.force) r.force = v;
    v = g('dist'); if (v != null) r.dist = v;
    v = g('move_speed'); if (v != null) r.moveSpeedDelta = v;
    /* —— ⑥ 嘲讽等级 ——
       taunt_level = 敌方索敌优先级（官方「更容易被攻击」，数值越大越先被打；
       官方取值 -1/0/1/2，-1 = 嘲讽无效）。
       来源：参考-强堡协议-01 §6.7（文档:1045：taunt_level→taunt）+ engine.pickAllyTarget。 */
    v = g('taunt_level'); if (v != null) r.taunt = v;
    /* —— ⑦ 不参与战斗 ——
       not_combat = 该单位在若干秒内不进行攻击、也不被索敌（官方「停止攻击」类技能）。
       来源：官方黑板键名（gd-skills 里 not_combat 40 次，取值 2~10 秒）+ 
             参考-强堡协议-01 §6.7 的 noAttack 规则（文档:1055「停止攻击…+ duration ⇒ noAttack」）。 */
    v = g('not_combat'); if (v != null && v > 0) r.notCombat = v;
    /* —— ⑧ 元素损伤 / 元素恢复 ——
       ep_damage_ratio=造成的元素损伤比例（已有，见 skill-ops 的 dmg.trueDamage）；
       ep_heal / ep_heal_ratio=**恢复**元素值（官方「元素值恢复」）；
       ep_damage_resistance=受到的元素损伤降低比例。
       来源：engine.addEp 的 官方口径注释（文档/03-玩法机制.md 元素段）+ skill_table 黑板。 */
    v = g('ep_heal'); if (v != null && v > 0) r.epHeal = v;
    v = g('ep_heal_ratio'); if (v != null && v > 0) r.epHealRatio = v;
    v = g('ep_damage_resistance'); if (v != null) r.epResistAdd = v;
    /* —— ⑨ 效果半径（AoE） ——
       range_radius / ability_range_radius / attack@range_radius = 技能作用半径（格）。
       来源：参考-强堡协议-01 §6.7（文档:1051：attack@range_radius→attack.splashRadius）；
             注意它和 projectile_range（弹道半径）是两个键，官方两套数据都出现过。 */
    v = g('range_radius'); if (v == null) v = g('ability_range_radius');
    if (v != null) r.radius = v;
    /* —— ⑩ 再部署时间覆盖 ——
       respawn_time = 该单位/装置的再部署（复活）时间，官方装置表 30/7/5/1 秒各不相同。
       来源：官方 excel__character_table attributesKeyFrames[].respawnTime（构建/gd/）；
             促融里 trap_196_cnnon=30、trap_014_tower=7、trap_152_muruino=5、trap_219_fttreant=1。 */
    v = g('respawn_time'); if (v != null) r.respawnTime = v;
    /* —— ⑪ 异常状态抗性 / 官方「抵抗」 ——
       one_minus_status_resistance = 「1 − 异常状态抗性」这一项的**加算修正**；
       status_resistance[limit] = 抵抗的持续时间（秒，不是抗性数值）。
       官方语义（用黑板值 + 官方技能描述原文交叉验证，gd-skills.js 逐条核对）：
         · 锡兰 S2 / 极光 S1 / 年 S3 / 折桠 S1 的 one_minus_status_resistance = **-0.5**，
           四者的官方描述原文都是「…获得**抵抗**」 ⇒ -0.5 就是官方术语「抵抗」= 异常状态持续时间 ×0.5。
         · 诺威尔 S2 取 **+0.5**（同一键的正向取值），即该项 +0.5 → 持续时间 ×1.5。
       ⇒ 控制时长倍率 = 1 + one_minus_status_resistance（见 engine.incomingStatusMul / applyStatusRes）。 */
    v = g('one_minus_status_resistance'); if (v != null) r.statusResistMul = 1 + v;
    v = g('status_resistance[limit]'); if (v != null) r.statusResistDur = v;
    /* —— ⑫ 技能描述原文里的两条「官方没给黑板键」的规则 ——
       · 停止攻击：官方黑板里**没有**对应键（全表 55 个技能带这句，其中只有 4 个另有 not_combat 键），
         只能按技能描述原文判定；引擎按 skillActive 判定整段技能期间不普攻（见 engine.updateOps）。
         例：支援号令族「停止攻击，持续时间内回复总共 18 点部署费用」。
       · 阻挡数变为0：宴 S1「分神」原文「停止攻击，阻挡数变为0」，同样没有 block_cnt=-1 这种键。
       来源：构建/gd/excel__skill_table.json 的 levels[].description（gd-skills 的 desc 逐字）。 */
    /* 注意：官方描述原文带 <@ba.vup>0</> 这类富文本标记（build_skills 原样保留），
       判定前必须先去标记，否则 /阻挡数变为0/ 永远匹配不上（宴 S1 原文就是「阻挡数变为<@ba.vup>0</>」）。 */
    r.descPlain = String(r.desc || '').replace(/<[^>]*>/g, '');
    /* 「停止攻击」有两类写法，必须分开（否则卡夫卡/弑君者这两个**被动**技能会整场不攻击）：
       a) 整段技能都停：支援号令族 / 壳状防御 / 光辉旗帜 … ⇒ r.stopAttack（跟 skillActive 同生命周期）
       b) 只有一段停（描述里带秒数）：
            「{duration}秒内停止攻击」卡夫卡 S1 = 5 秒、弑君者 S2 = 8 秒
            「{disarm}秒内停止攻击」森蚺 S2
            「3 / 10 秒内停止攻击」森西 S1/S2
            「停止攻击3秒」谬因 S3（黑板的 charge_time=3）
          ⇒ r.stopAttackDur，由引擎在开技能时挂成 op.noAttackT 计时
       c) 「技能时间结束后停止攻击 N 秒」（远山 S2）：停的是技能**结束之后**那一段 ⇒ r.stopAfter */
    var stopDur = 0;
    var msStop = /(?:(\d+(?:\.\d+)?)|{(\w+)})秒内停止攻击/.exec(r.descPlain)
      || /停止攻击\s*(\d+(?:\.\d+)?)\s*秒/.exec(r.descPlain);
    if (msStop) {
      stopDur = parseFloat(msStop[1] || msStop[2]) || 0;
      if (!(stopDur > 0)) stopDur = g('duration') || g('disarm') || g('charge_time') || 0;
    }
    if (/技能时间结束后[^。]*停止攻击/.test(r.descPlain)) {
      r.stopAttack = false;
      r.stopAfter = g('time') || 0;
    } else if (stopDur > 0) {
      r.stopAttack = false; r.stopAttackDur = stopDur;
    } else {
      r.stopAttack = /停止攻击/.test(r.descPlain);
    }
    r.blockZero = /阻挡数变为0|阻挡数降低为0|阻挡数减为0/.test(r.descPlain);
    /* —— ⑬ 多段伤害 / 追加伤害（官方黑板 multi_times / multi_atk_scale / multi_hit_interval /
       append_atk_scale / extra_atk_scale / final_atk_scale / attack@atk_scale_light|heavy）——
       这些键此前全部落进「未归类」，技能只剩一次 1.0 倍普攻：止颂「气刃兜割」7 段×150% 变成 1 段×100%、
       艾丽妮「判决」的 10 段全丢、阿莫里斯「三连击/八连击」只剩一次满倍率。
       规则（键名出自官方 skill_table，语义用官方描述原文逐条核对）：
         · multi_times + multi_atk_scale 且**没有** atk_scale ⇒ 这就是本技能的普攻形态（止颂 S1/S2）
         · 另有 atk_scale（艾丽妮 S3：先 250% 再 10×230%）⇒ atk_scale 是开场那一击，
           multi_* 是随后的 N 段，存成 extraHits 由引擎在普攻结算时追加
         · attack@atk_scale_heavy / light（阿莫里斯）⇒ 重击 1 次 + 轻击 (N−1) 次，N 从描述
           「N连击」读中文数字；合成一个等效倍率，总伤害与官方一致
         · append / extra / final_atk_scale ⇒ 额外追加一段伤害（times=1）
       [近似] 官方没有公开多段之间的间隔与「同时/依次」口径 ⇒ multi_hit_interval 只记录，
         引擎在同一帧连续结算（伤害总量准确，帧分布不做承诺）。 */
    r.extraHits = null; r.multiInterval = 0; r.multiCount = 0;
    var mTimes = g('multi_times'), mScale = g('multi_atk_scale');
    var hasAtkScale = (g('atk_scale') != null || g('attack@atk_scale') != null);
    if (mTimes > 0 && mScale != null) {
      if (hasAtkScale) r.extraHits = { times: mTimes, scale: mScale };
      else { r.atkScale = mScale; r.times = Math.max(1, mTimes); }
      r.multiInterval = g('multi_hit_interval') || 0;
    }
    var heavy = g('attack@atk_scale_heavy'), light = g('attack@atk_scale_light');
    if (heavy != null && light != null) {
      var CN = { '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
      var mm = /([二三四五六七八九十]+)连击/.exec(r.descPlain);
      var cnt = (mm && CN[mm[1]]) || 3;
      r.atkScale = heavy + light * (cnt - 1);
      r.multiCount = cnt;
    }
    ['append_atk_scale', 'extra_atk_scale', 'final_atk_scale'].forEach(function (k) {
      var ev = g(k); if (ev != null && ev > 0) r.extraHits = { times: 1, scale: ev };
    });
    /* 官方「开启技能时，立即对攻击范围内的所有敌人造成…」（星熊 S3「驭我所驭」黑板 atk_scale_aoe=1.4） */
    v = g('atk_scale_aoe'); if (v != null && v > 0) r.castAoe = v;
    /* —— ⑭ 攻击附带的元素损伤 ——
       attack@ep_damage_ratio / ep_damage_ratio = 每次攻击附带「造成法术伤害 X%」的元素损伤，
       元素种类写在技能描述原文里（灼燃 / 侵蚀 / 神经 / 凋亡 / 狂躁）；
       element_atk_scale / attack@extra_ep_damage_scale = 目标正处于该元素爆发期间时的额外元素伤害。
       此前这两组键**没有任何读取者**（build 只产出一个没人执行的 dmg.trueDamage）——
       这是「元素损伤机制没做」在干员一侧的那个缺口。 */
    v = g('attack@ep_damage_ratio'); if (v == null) v = g('ep_damage_ratio');
    if (v != null && v > 0) {
      r.epAttack = v;
      r.epKind = /凋亡/.test(r.desc) ? 'DARK' : /灼燃/.test(r.desc) ? 'FIRE'
        : /神经/.test(r.desc) ? 'SANITY' : /侵蚀/.test(r.desc) ? 'WATER'
        : /狂躁/.test(r.desc) ? 'ANGER' : 'FIRE';   // 官方未标注种类时按灼燃（最常见）
    }
    v = g('element_atk_scale'); if (v == null) v = g('attack@extra_ep_damage_scale');
    if (v != null && v > 0) r.epBurstBonus = v;
    /* —— ⑮ 部署费用：一次性 vs 持续获得 ——
       「技能持续时间内逐渐获得 N 点部署费用」在官方表里有四种写法，此前统统只按黑板 cost 发**一次**
       （支援号令·γ型 18 点 → 实际只发 1 点；可露希尔 S2 的 15 点、迅瞬的 7 点一个都没发）：
         a) cost + interval + value（支援号令族 / 桃金娘 S2 / 极境 S2 / 嘉辛塔 S2）⇒ 每 interval 发 cost 点，总量 value
         b) <前缀>[cost].cost + <前缀>[cost].interval + value（万顷 S2 / 琴柳 S2 / 银灰(异格) S3）⇒ 同上
         c) cost_period / trig_cnt（可露希尔 S2/S3、迅瞬）⇒ 总量即该值，按技能时长摊开
         d) 只有 cost + value（焰尾 S3）⇒ 总量 value 按技能时长摊开
       判定门槛：黑板里必须同时出现费用键**且**技能描述原文提到「部署费用」（否则 interval 可能只是伤害间隔）。
       一次性回费（光辉旗帜 cost=10、无 value）仍走原来的立即发放。 */
    var costKey = g('cost'), hasCostWord = /部署费用/.test(r.desc || '');
    var perCost = null, perIv = null;
    Object.keys(bb).forEach(function (k2) {
      if (/\[[^\]]*cost[^\]]*\]\.cost$/.test(k2)) perCost = bb[k2];
      if (/\[[^\]]*cost[^\]]*\]\.interval$/.test(k2)) perIv = bb[k2];
    });
    r.costNow = null; r.costPeriod = null;
    var tp = g('cost_period') != null ? g('cost_period') : g('trig_cnt');
    if (hasCostWord && tp > 0) {
      /* cost_period / trig_cnt 是官方**明写的总量**（可露希尔 S2 = 15、迅瞬 M3 = 8），优先采用；
         此时黑板里的 cost/interval 只是「多久发一点」的节拍，不能再用它反推总量。 */
      r.costPeriod = { total: tp, rate: tp / (r.dur > 0 ? r.dur : 1) };
    } else if (hasCostWord && (perCost != null || (costKey != null && (g('interval') != null || g('value') != null)))) {
      var rate = (perCost != null && perIv > 0) ? perCost / perIv
        : (costKey != null && g('interval') > 0) ? costKey / g('interval') : 0;
      var total = (g('value') != null) ? g('value') : null;
      if (total == null && rate > 0 && r.dur > 0) total = rate * r.dur;
      if (total > 0) r.costPeriod = { total: total, rate: rate > 0 ? rate : total / (r.dur > 0 ? r.dur : 1) };
    } else if (costKey != null && hasCostWord) {
      r.costNow = costKey;
    }
    // 官方 <前缀>[start_cost].cost：开场立即到账的那一笔（银灰(异格) S3「立即获得 6 点」）
    Object.keys(bb).forEach(function (k2) {
      if (/\[start_cost\]\.cost$/.test(k2) && bb[k2] > 0) r.costNow = (r.costNow || 0) + bb[k2];
    });
    return r;
  }
  M.skillRuntime = skillRuntime;

  /* ---------------- 天赋 / 模组：把 bb 字符串解析成运行时修正 ---------------- */
  function parseTalents(op) {
    var out = { atkMul: 1, atkFlat: 0, defMul: 1, defFlat: 0, hpMul: 1, hpFlat: 0,
      resFlat: 0, aspd: 0, intervalDelta: 0, blockDelta: 0, costDelta: 0, list: [] };
    (op.talents || []).forEach(function (t) {
      var name = t.name || '', desc = t.desc || '';
      var mods = [];
      (t.bb || []).forEach(function (s) {
        var kv = String(s).split('=');
        if (kv.length !== 2) return;
        var k = kv[0].trim(), v = parseFloat(kv[1]);
        if (isNaN(v)) return;
        switch (k) {
          case 'attack_speed': out.aspd += v; mods.push('攻速+' + v); break;
          case 'atk': if (Math.abs(v) < 1) { out.atkMul *= (1 + v); mods.push('攻击+' + (v * 100).toFixed(0) + '%'); } else { out.atkFlat += v; } break;
          case 'def': if (Math.abs(v) < 1) { out.defMul *= (1 + v); mods.push('防御+' + (v * 100).toFixed(0) + '%'); } else { out.defFlat += v; } break;
          case 'max_hp': if (Math.abs(v) < 1) { out.hpMul *= (1 + v); mods.push('生命+' + (v * 100).toFixed(0) + '%'); } else { out.hpFlat += v; } break;
          case 'magic_resist': out.resFlat += v; mods.push('法抗+' + v); break;
          case 'attack_interval': out.intervalDelta += v; break;
          case 'block': out.blockDelta += v; break;
          case 'cost': out.costDelta += v; break;
        }
      });
      out.list.push({ name: name, desc: desc, mods: mods });
    });
    return out;
  }
  M.parseTalents = parseTalents;

  /** 模组：flat 属性 + 特性/天赋改写 */
  function moduleMods(op, modId) {
    var out = { atkFlat: 0, defFlat: 0, hpFlat: 0, resFlat: 0, traitText: '', talentText: '', name: '', lv: 0 };
    if (!modId) return out;
    var list = (w.GD_MODULES || {})[op.id] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== modId) continue;
      var md = list[i];
      out.name = md.name; out.lv = md.maxLevel || 1;
      var ph = md.phases[Math.min(out.lv, md.phases.length) - 1] || md.phases[0];
      if (ph) {
        var a = ph.attr || {};
        out.atkFlat += a.atk || 0; out.defFlat += a.def || 0;
        out.hpFlat += a.max_hp || 0; out.resFlat += a.magic_resist || 0;
        if (ph.trait && ph.trait.length) out.traitText = ph.trait[0].desc || '';
        if (ph.talent && ph.talent.length) out.talentText = ph.talent[0].up || '';
      }
      break;
    }
    return out;
  }
  M.moduleMods = moduleMods;

  /* ---------------- 干员实例 ---------------- */
  M.makeOperator = function (op, cfg) {
    cfg = cfg || {};
    var T = parseTalents(op);
    var MO = moduleMods(op, cfg.module);
    var st = F.scaleStats(op, cfg.level == null ? 90 : cfg.level, cfg.elite || 2);
    var hp = st.hp + (op.trustHp || 0), atk = st.atk + (op.trustAtk || 0), def = st.def + (op.trustDef || 0);
    atk = Math.round((atk + T.atkFlat + MO.atkFlat) * T.atkMul);
    def = Math.round((def + T.defFlat + MO.defFlat) * T.defMul);
    hp = Math.round((hp + T.hpFlat + MO.hpFlat) * T.hpMul);
    var list = (op.skills || []);
    var chosen = cfg.skillIdx || 0;
    var raw = w.GD_SKILLS[list[chosen] && list[chosen].sid] || {};
    raw = Object.assign({}, raw, { id: list[chosen] && list[chosen].sid });   // 让指令表能按 skillId 取
    var rt = skillRuntime(raw, cfg.mastery == null ? 3 : cfg.mastery);
    var block = op.block != null ? op.block : (op.pos === 'MELEE' ? 1 : 0);
    var facing = cfg.facing || 1;
    var isPassive = !!(rt.charge === 8 || rt.charge === 'PASSIVE' || rt.trig === 'PASSIVE');
    if (isPassive) { /* 被动技能常驻：计时器给 Infinity，updateOps 才不会把它减到 0 后关掉 */ }
    return {
      kind: 'op', uid: (cfg.uid != null ? cfg.uid : M.uid++), charId: op.id, name: op.name, cls: op.cls, pos: op.pos,
      // 子职业（72 种）：对空判定与「解放者常态不攻击」都靠它
      sub: op.sub || '',
      // 官方：远程位可对空；近战位里只有少数分支能对空（见 SUB_AIR / SUB_NO_AIR）
      canHitAir: M.canHitAirOf(op),
      // 官方巡空者：可以阻挡飞行敌人（参考 professions.js:586 blockFly）
      canBlockAir: op.sub === 'skywalker',
      // 官方吟游者：不进行攻击，改为持续回复范围内友军生命（参考 professions.js:539）
      noAttack: op.sub === 'bard',
      bardAura: op.sub === 'bard',
      // 医疗子职业：普通攻击 = 治疗（参考 professions.js:52/:529-535）
      healer: M.healModeOf(op),
      // 官方「最后部署者仇恨更高」用的嘲讽等级（现无数据，留字段）
      taunt: op.taunt || 0,
      // 解放者(librator)：常态不进行攻击且**阻挡数为 0**，只有技能开启期间才输出；
      // 攻击力随未开启时间提升（参考 professions.js:291-319 installLibrator 的 blockCnt:-99）
      noAttackUnlessSkill: op.sub === 'librator' || op.sub === 'phalanx',
      noBlockUnlessSkill: op.sub === 'librator',
      /* 官方执旗手(bearer)特性：「技能发动期间阻挡数变为 0」。
         来源：构建/gd/excel__character_table.json 的 char_xxx.description 字段（特性原文），
         5 名执旗手（桃金娘 / 极境 / 万顷 / 嘉辛塔 / 琴柳）逐字相同；PRTS 琴柳页「特性」同句。
         参考 professions.js:331-336 installBearer（skillStart 挂 blockCnt:-99 并 releaseBlocked，
         skillEnd 移除）。与解放者(librator)是同一条规则的两个方向：执旗手**常态挡 baseBlock**、
         开技能挡 0；解放者常态挡 0、开技能才拿回 baseBlock。 */
      flagBearer: op.sub === 'bearer',
      // 阵法术师(phalanx)：常态不攻击，且防御 +200%、法抗 +20（参考 professions.js:321-329 installPhalanx）
      guardDef: op.sub === 'phalanx' ? 2 : 0,
      guardRes: op.sub === 'phalanx' ? 20 : 0,
      rampMax: op.sub === 'librator' ? 2.0 : 1,
      rampTime: op.sub === 'librator' ? 40 : 0,
      baseCost: Math.max(0, (cfg.cost != null ? cfg.cost : (op.cost || 10)) + (T.costDelta || 0)),
      deployCount: 0,
      rarity: op.rar, level: cfg.level == null ? 90 : cfg.level, elite: cfg.elite == null ? 2 : cfg.elite,
      side: cfg.side, x: cfg.x, y: cfg.y, facing: facing,
      hp: hp, maxHp: hp, atk: atk, def: def, res: st.res + T.resFlat + MO.resFlat,
      baseBlock: block, block: (op.sub === 'librator' ? 0 : block), blockUsed: 0,
      atkInterval: (op.atkInt || 1.2) + (T.intervalDelta || 0), cd: 0,
      tal: T, mod: MO,
      talents: T.list, moduleName: MO.name || '',
      rangeId: op.rangeId, cells: F.rangeCells(op.rangeId, facing),
      cost: Math.max(0, (cfg.cost != null ? cfg.cost : (op.cost || 10)) + (T.costDelta || 0)),
      redeploy: op.redeploy || 70,
      skill: rt, skillIdx: chosen,
      // 弹药类技能（官方 attack@trigger_time）：无限持续，打满子弹数后结束
      ammoMax: (function () {
        var am = (w.CR_AMMO || {})[list[chosen] && list[chosen].sid];
        if (!am) return 0;
        var mi = Math.max(0, Math.min(9, cfg.mastery == null ? 3 : cfg.mastery));
        var v = (am.a && am.a[mi] != null) ? am.a[mi] : (am.a || [])[0];
        return v || 0;
      })(),
      /* 官方 ammo_recover（焰尾三技能「众恶的焚场」）：全场有敌人进入灼燃损伤爆发时
         获得若干**额外弹药**。数据由 构建/build_skill_ammo.js 抽出（CR_AMMO[id].r）。 */
      ammoRecover: (function () {
        var am = (w.CR_AMMO || {})[list[chosen] && list[chosen].sid];
        if (!am || !am.r) return 0;
        var mi2 = Math.max(0, Math.min(9, cfg.mastery == null ? 3 : cfg.mastery));
        return am.r[mi2] != null ? am.r[mi2] : (am.r[0] || 0);
      })(),
      ammo: 0, ammoSave: 0,
      sp: rt.initSp, spMax: rt.spCost || 0, skillTimer: isPassive ? Infinity : 0, skillUses: 0,
      /* BUG（已修）：官方 skillType=PASSIVE（数据里 charge 为 8 或 'PASSIVE'，dur 为 -1）
         的技能**没有任何技力、也不需要开启** —— 它的效果是常驻的。
         而 engine.calc 里所有技能加成（atkScale / hpScale / defScale / aspd / takenMul）与
         runOps 的攻击附带效果都挂在 op.skillActive 上；spMax 为 0 时 updateOps 的充能分支
         又永远不会执行，于是**被动技能的效果一辈子不生效** ——
         例如琳琅诗怀雅的「见面礼」（官方 blackboard atk_scale=2）等于白给，伤害只有一半。
         这里直接把它当作「已激活且永不结束」。 */
      skillActive: !!(rt.charge === 8 || rt.charge === 'PASSIVE' || rt.trig === 'PASSIVE'),
      passiveSkill: !!(rt.charge === 8 || rt.charge === 'PASSIVE' || rt.trig === 'PASSIVE'),
      state: 'idle', buffs: [], shield: 0, blockTargets: [], targetUid: 0, dead: false,
      atkCount: 0, dmgDealt: 0, dmgTaken: 0, healed: 0,
      actionTimer: 0, hitFlash: 0, dir: 1, ramp: 0, module: cfg.module || null,
      talentAtkMul: 1, talentHpMul: 1, talentDefMul: 1, talentAspd: 0
    };
  };

  /* ---------------- 敌人实例 ---------------- */
  /* 官方敌人技能黑板是 "key=value,key=value" 的扁平串（构建期来自 enemy_database 的 skills[].blackboard） */
  M.parseBB = function (s) {
    var o = {};
    String(s == null ? '' : s).split(',').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i <= 0) return;
      var k = kv.slice(0, i).trim();
      /* 官方黑板里大量键带命名空间前缀，例如
         "duspfr_flame[cd].duration=10.6" / "xxx.cooldown=10" ——
         统一取最后一段，否则 duration / cooldown / interval 这类键全部读不到。 */
      k = k.replace(/^.*[\].]/, '');
      if (!k) return;
      var v = parseFloat(kv.slice(i + 1));
      var val = isNaN(v) ? kv.slice(i + 1).trim() : v;
      if (o[k] === undefined) o[k] = val;
    });
    return o;
  };
  /* ==========================================================================
     官方敌人技能的**触发分类**（第 112 轮细化，文档/78 §4「已解析的触发分类」）
     --------------------------------------------------------------------------
     数据：data/gd-enemies.js（构建期从官方 enemy_database 的 skills[] 抽 prefabKey /
           cooldown / initCooldown / blackboard）。官方**没有公开** prefab 的触发时机，
     所以这里的分类是「按官方 prefab 命名 + 冷却字段 + 黑板内容」归纳的**近似**口径；
     未识别的 prefab 一律回落到「周期（cd>0）/ 随普攻（cd<=0）」两种通用模型，
     与文档/78 §4 的结论一致（官方未公开的部分保持通用模型）。
     六个类别（kind）：
       onDeath   死亡那一刻触发：Reborn / Revive / fake_revive / DeadSpawn / DeadBoom
                 （engine.killEnemy 在读 e.revive 前后调用 fireDeathAbilities）
       onSpawn   出生即触发一次，之后按自身 cd 计时：Summon / Call / Spawn / BornBugs / AppearAnim / StartBattle
       selfCast  只作用于自己、开火**不要求有交战目标**：隐形 / 起飞 / 换形态 / 充能 / 觉醒 / 护盾 …
       onAttack  cd <= 0（含官方的 cd=-1）：与每一次普通攻击绑定（Bomb / PowerHit / Devour / slam …）
       periodic  cd > 0：冷却到点触发（仍要满足 needsTarget 的目标条件）
     needsTarget：该技能是否**必须真的有一个可作用目标**才允许触发。
       用户明确要求「保证不会出现敌人技能对空放」 —— 因此除了 selfCast / onSpawn / onDeath
       （以及 cd>0 但黑板里只有自身属性键的「自我 buff」型，会被改判成 selfCast）之外一律
       needsTarget = true，
       由 engine.enemyAbilityTarget 逐技能解析实际目标；解析不到就不触发、也不消耗冷却。
     ========================================================================== */
  /* 死亡触发 */
  var TRIG_DEATH = /^(Reborn|Revive|fake_revive|DeadSpawn|DeadBoom)/i;
  /* 出生/召唤触发（Call/Summon 家族）。
     注意：命中这个正则**还不够** —— 还要黑板里没有「作用在别人身上」的键（见下面的 guard），
     否则像 TransportTrigger（bb: range_radius=1.5, atk_scale=2）这种「带伤害的触发型」
     会被误判成一次性的出生效果，反而丢掉它原本每次普攻的伤害。 */
  var TRIG_SPAWN = /^(Summon|Call|FakeCall|Spawn|BornBugs|bone_born|WildCalling|HeroBomb|AppearAnim|StartBattle|DeadSpawn|BornAnim)/i;
  /* 「作用在别人身上」的黑板键（不含 enemy_key / cnt —— 那两个是召唤载荷本身） */
  var TARGET_EFFECT = {
    damage: 1, atk_scale: 1, stun: 1, freeze: 1, cold: 1, sp: 1, cost: 1, ep_damage_ratio: 1,
    silence: 1, sleep: 1, bind: 1, levitate: 1, heal_scale: 1, times: 1, hit_interval: 1,
    projectile_range: 1, range_radius: 1, max_target: 1, dist: 1
  };
  function hasTargetEffect(bb) {
    for (var k in bb) if (TARGET_EFFECT[k]) return true;
    return false;
  }
  /* 只作用于自己（开火不需要目标） */
  var TRIG_SELF = /(Invisible|TakeOff|FallDown|FlyUp|AirSupport|switch|Transfor|WakeUp|Awake|RecoverAnim|Immo\[Rage\]|EndAnim|RideAbility|Invincible|IceShield|RefreshShield|Suicide|Stress|StartRun)/i;
  /* 这些黑板键意味着效果落在**别人**身上 → 必须有目标 */
  var TARGET_KEYS = {
    damage: 1, stun: 1, freeze: 1, cold: 1, sp: 1, cost: 1, ep_damage_ratio: 1,
    silence: 1, sleep: 1, bind: 1, levitate: 1, heal_scale: 1, projectile_range: 1,
    range_radius: 1, atk_scale: 1, times: 1, hit_interval: 1, enemy_key: 1, dist: 1, cnt: 1,
    max_target: 1, burn_time: 1, ap_damage: 1
  };
  M.abilityTrigger = function (prefab, cd, bb) {
    var p = String(prefab || ''), k;
    bb = bb || {};
    var selfOnly = false, kind;
    if (TRIG_DEATH.test(p)) { kind = 'onDeath'; selfOnly = true; }
    else if (TRIG_SPAWN.test(p) && !hasTargetEffect(bb)) { kind = 'onSpawn'; selfOnly = true; }
    else if (TRIG_SELF.test(p)) { kind = 'selfCast'; selfOnly = true; }
    else kind = (cd > 0) ? 'periodic' : 'onAttack';
    var needsTarget = !selfOnly;
    if (needsTarget) {
      /* 黑板里只有自身属性键（move_speed / atk / def / attack_speed / duration …）⇒
         它是「给自己挂 buff」的技能，官方里同样不需要目标（例：简饲源石虫 StartRun
         move_speed=1.5 + block_free_time=3，描述「生命值降至一半以下…移动速度增加」）。 */
      var hasTargetKey = false;
      for (k in bb) { if (TARGET_KEYS[k]) { hasTargetKey = true; break; } }
      if (!hasTargetKey && kind === 'periodic') { needsTarget = false; kind = 'selfCast'; }
    }
    return { kind: kind, needsTarget: needsTarget };
  };

  M.makeEnemy = function (key, lvData, cfg) {
    var base = lvData || {};
    /* 官方敌人战斗属性（构建期从 excel__enemy_handbook_table 的 damageType
       + enemy_database 的 talentBlackboard 抽出）：
       dt 伤害类型 / ep [元素损伤比, 元素] / boom [爆炸倍率, 半径格] / mi 沼泽免疫 / epr 元素抗性 */
    var ec = (w.CR_ECOMBAT && w.CR_ECOMBAT[key]) || null;
    var hpMul = (cfg && cfg.hpMul) || 1, atkMul = (cfg && cfg.atkMul) || 1;
    if (cfg && cfg.hpOverride) base = Object.assign({}, base, { hp: cfg.hpOverride });
    var hp = Math.round((base.hp || 1000) * hpMul);
    return {
      kind: 'enemy', uid: M.uid++, key: key, name: base.name || key,
      desc: base.desc || '', skills: base.skills || null,
      level: base.level || 0, hp: hp, maxHp: hp,
      atk: Math.round((base.atk || 100) * atkMul), def: base.def || 0, res: base.res || 0,
      // 关卡可以覆盖敌人属性（level.enemyOverrides[id].attrs，实测含 maxHp / moveSpeed）
      spd: ((cfg && cfg.spd != null) ? cfg.spd : (base.spd != null ? base.spd : 1)),
      atkInterval: base.atkInt || 1.5,
      weight: base.weight || 0, blockCost: base.block || 1,
      rangeId: base.rangeId,
      // 飞行单位：来自路线（routes[].fly），地面干员不能阻挡、只有能对空的干员能打
      flying: !!(cfg && cfg.flying), isFlying: !!(cfg && cfg.flying),
      side: cfg.side, routeId: cfg.routeId, wpIdx: 0,
      fx: 0, fy: 0, x: 0, y: 0, px: 0, py: 0,
      blockedBy: 0, blocked: false, state: 'move', cd: 0,
      stun: 0, slow: 0, buffs: [], dead: false, reachedEnd: false,
      /* 官方异常效果「恐惧」（fear / attack@fear 黑板，见 engine.updateEnemies 的 fear 分支）
         与「命中率」debuff（damage_hitrate_physical / damage_hitrate_magical）：
         hitrate 为 1 = 必中，<1 = 相应概率打空（engine.enemyAttack 结算）。 */
      fear: 0, hitratePhys: 1, hitrateArts: 1, hitrateLeft: 0,
      boss: !!base.boss, shared: !!cfg.shared, hitFlash: 0, dmgDealt: 0,
      isRanged: !!base.rangeId, moveProgress: 0,
      // 官方战斗属性
      dmgType: (ec && ec.dt) || 'physical',
      epRatio: (ec && ec.ep) ? ec.ep[0] : 0,
      epKind: (ec && ec.ep) ? ec.ep[1] : null,
      boomScale: (ec && ec.boom) ? ec.boom[0] : 0,
      boomRange: (ec && ec.boom) ? ec.boom[1] : 1.5,
      boomHeal: (ec && ec.boom && ec.boom[2]) ? ec.boom[2] : 0,
      mireImmune: !!(ec && ec.mi),
      epResist: (ec && ec.epr) || 0,
      epBreakResist: (ec && ec.epd) || 0,
      /* 官方敌人技能（enemy_database 的 skills[]：prefabKey + cooldown + initCooldown + blackboard）。
         触发分类由 M.abilityTrigger 给出（见其上方注释：官方未公开的部分保持通用模型）：
           trig = onAttack 的技能在 enemyAttack 里随每一次普攻触发；
           trig = periodic 的技能在 runEnemyAbilities 里按官方 cd 计时，且**必须先解析到实际目标**；
           trig = onDeath / onSpawn / selfCast 分别由 killEnemy / runEnemyAbilities 走专用路径。 */
      abils: (base.skills || []).map(function (s) {
        var bb = M.parseBB(s.bb);
        var cd = (typeof s.cd === 'number') ? s.cd : 0;
        var trg = M.abilityTrigger(s.prefab, cd, bb);
        return {
          prefab: s.prefab, cd: cd, t: (s.init != null ? s.init : Math.max(cd, 0)), bb: bb,
          trig: trg.kind, needsTarget: trg.needsTarget,
          onAttack: trg.kind === 'onAttack', spawned: false
        };
      })
    };
  };

  w.BM = M;
})(window);