/* 促融共竞 · 关卡 runes（官方全局修正）构建
   来源：构建/gd/levels__activities__act2multi__level_act2multi_*.json 的 runes 字段
   输出：游戏/data/level-runes.js → window.CR_RUNES[关卡code][难度mask] = {...}

   同时输出（都是官方关卡 JSON 里的字段）：
     window.CR_BRANCHES[code]     = { br:{分支名:[动作]}, tok:{装置别名:分支名}, trig:[[别名,分支名]] }
        br   ← L.branches[].phases[].actions[]（动作 a=类型 k=key n=个数 ri=extraRoutes 下标）
        tok  ← predefines.tokenInsts[].overrideSkillBlackboard 的 branch_id（装置技能要触发的分支）
        trig ← runes[] env_gbuff_new / env_gbuff_new_with_verify 且 blackboard.key=cooperate_get_branch
               （alias=触发用 token 别名，branch_id=要开的分支；**alias 去掉前缀是另一个同名分支**，
                必须用 branch_id，直接拿 alias 当分支名会开错分支）
     window.CR_EXTRA_ROUTES[code] = [{pts,fly,stat}]   ← L.extraRoutes（分支动作的 routeIndex 就是它的下标）
     CR_RUNES[code][mask].env     = 环境系统（env_system_new 的 key + 黑板参数）

   官方 runes 语义（difficultyMask: ALL 恒生效；NORMAL=初级赛；FOUR_STAR=高级赛）
     global_lifepoint            value                关卡目标点耐久（**覆盖** options.maxLifePoint）
     enemy_attribute_mul         atk/def/max_hp/move_speed   敌人属性倍率
     global_placable_char_num_add value               可部署人数上限增减
     global_cost_recovery_mul    scale               部署费用自然回复倍率
     global_cost_recovery        scale               同上（另一种写法）
     char_skill_cd_mul           scale[,char]        技能技力消耗倍率（char 为干员/装置白名单）
     char_skill_cd_add           value[,char]        技能技力消耗加减
     cbuff_max_cost              max_cost            部署费用上限
     level_enemy_replace         key→value           敌人替换（key 换成 value）
     char_blockcnt_add           value               干员阻挡数增减
     char_cost_add               value               干员部署费用增减
     char_attribute_add          atk/def/max_hp      干员属性增减
     global_forbid_location      （坐标表）           禁止部署位置
     env_gbuff_new               key=sp_recovery_reduction + sp_recovery_per_sec
                                                     技力自然回复速度下降（官方「废能干扰」）
     env_gbuff_new_with_verify   key=cooperate_enemy_side_shared + enemy 列表
                                                     共同敌手：这些敌人进入目标点会同时扣双方生命值
     level_hidden_group_enable / disable  key=组名   隐藏敌组开关
   ---------------------------------------------------------------- */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const GD = path.join(ROOT, '构建', 'gd');
const OUT = path.join(ROOT, '游戏', 'data', 'level-runes.js');

function bb(r) {
  const o = {};
  (r.blackboard || []).forEach(function (b) { o[b.key] = (b.valueStr != null && b.valueStr !== '') ? b.valueStr : b.value; });
  return o;
}
function num(v) { return typeof v === 'number' ? v : null; }

/* 官方 env_system_new 的 key → 引擎里的环境种类（数值全部来自该 rune 的 blackboard） */
const ENV_KIND = {
  env_005_mainline12_sightSystem: 'sight',       // 视野系统（主线12）
  env_007_act27side: 'sandstorm',                // 沙尘暴
  env_031_act43side: 'moveEnv',                  // 移动环境
  env_017_act35side: 'enemyAura',                // 敌方光环
  env_010_act31side_pollute: 'pollute',          // 污染
  env_012_act33side: 'stunField',                // 眩晕场
  env_008_lightning_ally_enemy: 'lightning',     // 雷击（敌我）
  env_026_act41side: 'fortressEnv',              // 堡垒环境
  env_coop_sail_boat_mgr: 'boatMgr',             // 漂航管理
  env_act42side_level_ctrl: 'levelCtrl'          // 关卡控制
};
/** 官方分支阶段/动作 → 运行时精简格式 */
function branchActions(L, name) {
  const out2 = [];
  const b = (L.branches || {})[name];
  if (!b) return out2;
  (b.phases || []).forEach(function (p) {
    (p.actions || []).forEach(function (a) {
      if (!a || !a.actionType || (!a.key && a.actionType !== 'SPAWN')) return;
      out2.push({ a: a.actionType, k: a.key || null, n: a.count || 1, d: a.preDelay || 0,
        t: p.preDelay || 0, ri: a.routeIndex || 0, hg: a.hiddenGroup || null, ot: a.isUnharmfulAndAlwaysCountAsKilled ? 1 : 0 });
    });
  });
  return out2;
}
/** 官方 extraRoutes → 与 gd-levels 的 routes 同一套坐标与格式（pts = [col,row]） */
function normRoutes(list) {
  return (list || []).map(function (rt) {
    const pts = [];
    const push = function (p) { if (p && typeof p.row === 'number' && (p.row || p.col)) pts.push([p.col, p.row]); };
    push(rt.startPosition);
    (rt.checkpoints || []).forEach(function (c) { if (c && c.position) push(c.position); });
    push(rt.endPosition);
    const sp = rt.startPosition || {}, ep = rt.endPosition || {};
    const hasMove = (rt.checkpoints || []).some(function (c) { return c && c.type === 'MOVE' && c.position && (c.position.row || c.position.col); });
    return { pts: pts, fly: rt.motionMode === 'FLY', stat: pts.length > 0 && !hasMove && sp.row === ep.row && sp.col === ep.col };
  });
}

/* 官方技能表里的同机制黑板（跨表取参）：env_007_act27side 没有 interval/atk/move_speed，
   而官方「沙尘暴」装置技能 sktok_storm 有完整数值，两者是同一机制 ⇒ 从技能表抽出后写进 data。 */
const SK = JSON.parse(fs.readFileSync(path.join(GD, 'excel__skill_table.json'), 'utf8'));
function skillBB(id) {
  const s = SK[id]; if (!s || !s.levels || !s.levels.length) return null;
  return bb({ blackboard: s.levels[0].blackboard || [] });
}
const sandSK = skillBB('sktok_storm') || {};
const ENV_SKILL = {
  sandstorm: {
    src: 'excel__skill_table.sktok_storm',
    interval: num(sandSK.interval), damage: num(sandSK.damage), atk: num(sandSK.atk),
    moveSpeed: num(sandSK['sand_storm[enemy].move_speed']), respawnTime: num(sandSK.respawn_time),
    duration: num(sandSK.duration)
  }
};

const out = {};
const brOut = {}, erOut = {}, devEnvOut = {}, gbOut = {};
let levels = 0, entries = 0;
fs.readdirSync(GD).filter(function (f) { return /^levels__activities/.test(f); }).forEach(function (f) {
  let L; try { L = JSON.parse(fs.readFileSync(path.join(GD, f), 'utf8')); } catch (e) { return; }
  const code = (L.levelId || '').replace(/^long|^/,'') || f.replace('levels__activities__', '').replace(/__/g, '/').replace('level_', '').replace('.json', '');
  const codeKey = code.split('/').pop();
  /* ---- 官方 branches / extraRoutes（与 runes 无关：任何关卡都可能有） ---- */
  if (L.branches) {
    const br = {}, tok = {}, trig = [];
    Object.keys(L.branches).forEach(function (nm) { const acts = branchActions(L, nm); if (acts.length) br[nm] = acts; });
    (((L.predefines || {}).tokenInsts) || []).forEach(function (t) {
      const bid = (t.overrideSkillBlackboard || []).filter(function (x) { return x && /branch_id$/.test(String(x.key)); })[0];
      if (bid && t.alias) tok[t.alias] = (bid.valueStr != null && bid.valueStr !== '') ? bid.valueStr : bid.value;
    });
    (L.runes || []).forEach(function (r) {
      if (r.key !== 'env_gbuff_new' && r.key !== 'env_gbuff_new_with_verify') return;
      const b2 = bb(r);
      /* cooperate_get_branch：alias=要「拿到」的 token 别名，branch_id=要开的分支（不是 alias 本身） */
      if (b2.key === 'cooperate_get_branch' && b2.alias && b2.branch_id) trig.push([b2.alias, b2.branch_id]);
    });
    if (Object.keys(br).length || Object.keys(tok).length || trig.length) brOut[codeKey] = { br: br, tok: tok, trig: trig };
  }
  if (L.extraRoutes && L.extraRoutes.length) erOut[codeKey] = normRoutes(L.extraRoutes);
  /* 官方装置型环境：关卡 predefines 里摆了「沙尘暴」装置（IG-S-2）——数值取同机制官方技能 sktok_storm */
  (function () {
    const ti = ((L.predefines || {}).tokenInsts) || [];
    const storms = [], mounds = [];
    ti.forEach(function (t) {
      const k = t.inst && t.inst.characterKey;
      if (!k) return;
      const x = (t.position || {}).col, y = (t.position || {}).row;
      if (k === 'trap_036_storm') storms.push([x, y]);
      if (k === 'trap_032_mound') mounds.push([x, y]);
    });
    if (storms.length) {
      devEnvOut[codeKey] = {
        kind: 'sandstorm', src: 'trap_036_storm', mounds: mounds,
        interval: ENV_SKILL.sandstorm.interval, damage: ENV_SKILL.sandstorm.damage,
        atk: ENV_SKILL.sandstorm.atk, moveSpeed: ENV_SKILL.sandstorm.moveSpeed,
        respawnTime: ENV_SKILL.sandstorm.respawnTime, duration: ENV_SKILL.sandstorm.duration
      };
    }
  })();
  /* 官方 globalBuffs（prefabKey + 黑板）：只有 prefabKey、黑板为 null 的条目拿不到参数（见文档） */
  if (L.globalBuffs && L.globalBuffs.length) {
    gbOut[codeKey] = L.globalBuffs.map(function (g) {
      const b2 = {};
      (g.blackboard || []).forEach(function (x) { b2[x.key] = (x.valueStr != null && x.valueStr !== '') ? x.valueStr : x.value; });
      return { k: g.prefabKey, bb: Object.keys(b2).length ? b2 : null };
    });
  }
  if (!L.runes || !L.runes.length) return;
  const per = {};
  L.runes.forEach(function (r) {
    const m = r.difficultyMask || 'ALL';
    const b = bb(r);
    const dst = per[m] = per[m] || {};
    switch (r.key) {
      case 'global_lifepoint': {
        const v = num(b.value); if (v != null) dst.life = v; break;
      }
      case 'enemy_attribute_mul': {
        const a = [num(b.atk), num(b.def), num(b.max_hp), num(b.move_speed)];
        if (a.some(function (x) { return x != null; })) dst.em = a.map(function (x) { return x == null ? 1 : x; });
        break;
      }
      case 'global_placable_char_num_add': {
        const v = num(b.value); if (v != null) dst.lim = v; break;
      }
      case 'global_cost_recovery_mul':
      case 'global_cost_recovery': {
        const v = num(b.scale); if (v != null) dst.costMul = v; break;
      }
      case 'char_skill_cd_mul': {
        const v = num(b.scale);
        if (v != null) (dst.skillMul = dst.skillMul || []).push([v, b.char || null]);
        break;
      }
      case 'char_skill_cd_add': {
        const v = num(b.value);
        if (v != null) (dst.skillAdd = dst.skillAdd || []).push([v, b.char || null]);
        break;
      }
      case 'cbuff_max_cost': {
        /* 官方语义：max_cost = 部署费用【自然回复】的上限（到点就停涨），
           max_cost_ceil = 硬上限（击杀/技能给的费用仍可超过前者、但不超过它）。
           以前把 max_cost 直接当成了硬上限，导致 IG-11 这类关卡连技能给的费用也被卡在 30。 */
        const v = num(b.max_cost); if (v != null) dst.costCap = v;
        const v2 = num(b.max_cost_ceil); if (v2 != null) dst.maxCost = v2;
        break;
      }
      case 'level_enemy_replace': {
        if (b.key && b.value) (dst.repl = dst.repl || []).push([b.key, b.value]);
        break;
      }
      case 'char_blockcnt_add': {
        const v = num(b.value); if (v != null) dst.blockAdd = v; break;
      }
      case 'char_cost_add': {
        const v = num(b.value); if (v != null) dst.costAdd = v; break;
      }
      case 'char_attribute_add': {
        /* 【第 59 轮修正】官方字段名是 **char**（白名单，'|' 分隔），其余黑板键才是属性名 → 数值。
           出处：构建/gd/levels__activities__act2multi__level_act2multi_tr03.json 的 runes
             {blackboard:[{key:'hp_recovery_per_sec',value:120},
                          {key:'char',valueStr:'trap_151_muruinw|trap_167_muruinf|trap_169_muruinb'}]}
             {blackboard:[{key:'char',valueStr:'trap_097_hstone'},{key:'max_hp',value:3000}]}
           （act1multi_tr03 / act2vmulti_tr03 / act2vmulti_fortress 同款。）
           旧代码读的是 b.key / b.value —— 可上面的 bb() 已经把黑板折成 {属性名: 值} 的对象，
           b.key 恒为 undefined ⇒ dst.charAttr **从来没被写过**，引擎里那段是全死代码
           （文档/78-引擎缺口补齐记录.md:212、文档/79-冻结状态与交接.md:80）。
           现在按官方形状写成 charAttr = { 'trap_097_hstone': { max_hp: 3000 }, … }；
           tokAttr 保留为同内容的别名（引擎两个都认，老数据不用重生成也能生效）。 */
        if (b.char) {
          const attrs = {};
          Object.keys(b).forEach(function (k) { if (k !== 'char' && num(b[k]) != null) attrs[k] = num(b[k]); });
          if (Object.keys(attrs).length) {
            const per = (dst.charAttr = dst.charAttr || {});
            const per2 = (dst.tokAttr = dst.tokAttr || {});
            String(b.char).split('|').filter(Boolean).forEach(function (c) {
              per[c] = Object.assign({}, per[c] || {}, attrs);
              per2[c] = Object.assign({}, per2[c] || {}, attrs);
            });
          }
        }
        break;
      }
      case 'global_forbid_location': {
        if (Array.isArray(r.blackboard)) dst.forbid = r.blackboard.map(function (x) { return [num(x.col), num(x.row)]; }).filter(function (p) { return p[0] != null; });
        break;
      }
      case 'env_system_new': {
        /* 官方环境系统：key 决定种类，其余黑板键是它的参数（视野系统没有参数） */
        const e0 = { kind: ENV_KIND[b.key] || String(b.key), key: b.key };
        Object.keys(b).forEach(function (k) { if (k !== 'key') e0[k] = b[k]; });
        dst.env = e0;
        break;
      }
      case 'env_gbuff_new': {
        if (b.key === 'sp_recovery_reduction') { const v = num(b.sp_recovery_per_sec); if (v != null) dst.spCut = v; }
        break;
      }
      case 'env_gbuff_new_with_verify':
      case 'cooperate_enemy_side_shared': {
        if (b.key === 'cooperate_enemy_side_shared' || /cooperate_enemy_side_shared/.test(b.key || '')) {
          const list = String(b.enemy || '').split('|').filter(Boolean);
          if (list.length) dst.shared = (dst.shared || []).concat(list);
        }
        break;
      }
      case 'map_tile_blackb_assign': {
        // 地块特殊行为（IG-2 的芦苇丛：可被点燃、燃烧伤害、熄灭后进入灭绝期）
        const list = String(b.tile || '').split('|').filter(Boolean).map(function (t) { return t.replace(/^tile_/, ''); });
        if (list.length) {
          dst.tile = {
            keys: list,
            ignite: num(b.ignite_duration), extinct: num(b.extinct_duration),
            cd: num(b.cooldown_duration), dmg: num(b.damage), ep: num(b.ep_damage)
          };
        }
        break;
      }
      case 'level_hidden_group_enable': {
        if (b.key) (dst.grpOn = dst.grpOn || []).push(b.key); break;
      }
      case 'level_hidden_group_disable': {
        if (b.key) (dst.grpOff = dst.grpOff || []).push(b.key); break;
      }
      default: break;
    }
  });
  // 去掉空 mask
  Object.keys(per).forEach(function (m) { if (!Object.keys(per[m]).length) delete per[m]; });
  if (Object.keys(per).length) { out[codeKey] = per; levels++; Object.keys(per).forEach(function (m) { entries++; }); }
});

fs.writeFileSync(OUT,
  '/* 自动生成，勿手改：node 构建/build_level_runes.js\n' +
  '   关卡 runes（官方全局修正）：mask = ALL / NORMAL(初级赛) / FOUR_STAR(高级赛)\n' +
  '   life 目标点耐久 em[atk,def,maxHp,spd] lim 部署上限增减 costMul 费用回复倍率\n' +
  '   skillMul/skillAdd 技力消耗 maxCost 费用上限 repl 敌人替换 blockAdd/costAdd/charAttr 干员属性\n' +
  '   spCut 技力自然回复下降 shared 共同敌手 grpOn/grpOff 隐藏敌组\n' +
  '   env 环境系统(kind 见 ENV_KIND) tokAttr 带白名单的 char_attribute_add(装置官方数值) */\n' +
  'window.CR_RUNES=' + JSON.stringify(out) + ';\n' +
  '/* 官方分支：br 分支动作表 / tok 装置技能分支(branch_id) / trig cooperate_get_branch(别名→分支) */\n' +
  'window.CR_BRANCHES=' + JSON.stringify(brOut) + ';\n' +
  '/* 官方额外路线 extraRoutes：分支动作的 routeIndex 即其下标 */\n' +
  'window.CR_EXTRA_ROUTES=' + JSON.stringify(erOut) + ';\n' +
  '/* 同机制官方技能黑板（env_007 沙尘暴缺的 interval/atk/move_speed 等从这里取） */\n' +
  'window.CR_ENV_SKILL=' + JSON.stringify(ENV_SKILL) + ';\n' +
  '/* 官方装置型环境（predefines 里的 trap_036_storm 沙尘暴 + trap_032_mound 土石结构坐标） */\n' +
  'window.CR_ENV_DEV=' + JSON.stringify(devEnvOut) + ';\n' +
  '/* 官方 globalBuffs（prefabKey + 黑板） */\n' +
  'window.CR_GBUFF=' + JSON.stringify(gbOut) + ';\n', 'utf8');
const kb = Math.round(fs.statSync(OUT).size / 1024);
const maskCnt = {};
Object.keys(out).forEach(function (k) { Object.keys(out[k]).forEach(function (m) { maskCnt[m] = (maskCnt[m] || 0) + 1; }); });
console.log('[runes] ' + levels + ' 个关卡 / ' + entries + ' 个 mask 条目，' + kb + ' KB  ' + JSON.stringify(maskCnt));
const brN = Object.keys(brOut).length, erN = Object.keys(erOut).length;
let brCnt = 0, tokCnt = 0, trigCnt = 0, erCnt = 0;
Object.keys(brOut).forEach(function (k) {
  brCnt += Object.keys(brOut[k].br).length; tokCnt += Object.keys(brOut[k].tok).length; trigCnt += brOut[k].trig.length;
});
Object.keys(erOut).forEach(function (k) { erCnt += erOut[k].length; });
console.log('[branch] ' + brN + ' 个关卡有分支数据（分支 ' + brCnt + ' / 装置触发 ' + tokCnt + ' / cooperate_get_branch ' + trigCnt + '），额外路线 ' + erN + ' 关 / ' + erCnt + ' 条');
if (brOut['act1multi_tr03']) console.log('[branch] act1multi_tr03 = ' + JSON.stringify(brOut['act1multi_tr03']).slice(0, 500));
console.log('[env] CR_ENV_SKILL.sandstorm = ' + JSON.stringify(ENV_SKILL.sandstorm));
console.log('[env] 装置型沙尘暴 = ' + JSON.stringify(devEnvOut).slice(0, 400));
console.log('[gbuff] ' + Object.keys(gbOut).length + ' 关  ' + JSON.stringify(gbOut).slice(0, 400));
const s1 = out['act2multi_01'];
console.log('[runes] act2multi_01 = ' + JSON.stringify(s1).slice(0, 400));
