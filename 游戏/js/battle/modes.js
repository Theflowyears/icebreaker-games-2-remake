/* ==========================================================================
   促融共竞 · 玩法模式
   数值与规则来源：PRTS 促融共竞「项目规则书」
   每个模式提供：start / update / onKill / onLeak / onDeploy / onRetreat / onRest /
                canDeploy / noLimitAt / draw / result
   ========================================================================== */
(function (w) {
  'use strict';
  var M = {};
  function T(b, x, y, R) { return R.proj(x + .5, y + .5, R.heightAt(x, y)); }

  /* 顶栏当前波次/分数显示用 */
  function banner(b, left, right) { b.modeHud = { left: left, right: right }; }

  /* --------------------------------------------------------------------------
     第 98 轮 · 集成：贴地实心立方体（用户口径「莫名其妙的棕色长方体悬浮」）
     --------------------------------------------------------------------------
     原来堡垒的设施、漂航的浮板都是「屏幕空间里一个纯色 fillRect / 菱形」：
     位置按 q[1] − TT*1.05 硬抬，没有侧面、没有基准面，看起来就是一块悬空的棕色板子。
     改用与参考项目 boxCorners 同口径的 R.markBox：盒底**正好**落在格面（高台格落在台面），
     顶面用设施色、南/东两面压暗 —— 既有体积感又永远贴地。 */
  function poly(ctx, pts) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
  }
  function shade(hex, k) {
    var h = hex.charAt(0) === '#' ? hex.slice(1) : hex;
    var n = parseInt(h, 16), f2 = function (v) { return Math.max(0, Math.min(255, Math.round(v * (1 + k)))); };
    return 'rgb(' + f2((n >> 16) & 255) + ',' + f2((n >> 8) & 255) + ',' + f2(n & 255) + ')';
  }
  /** 画一个贴地立方体，返回 8 个角（顶面 t0~t3 供调用方在其上方写字） */
  function drawSlab(ctx, R, x, y, col, size, height) {
    var lvH = R.heightAt(x, y);
    var k = R.markBox(x + .5, y + .5, lvH ? w.BProj.HEIGHT_UNIT : 0, size, height);
    ctx.fillStyle = shade(col, -0.36); poly(ctx, [k.b3, k.b2, k.t2, k.t3]);   // 南面
    ctx.fillStyle = shade(col, -0.18); poly(ctx, [k.b2, k.b1, k.t1, k.t2]);   // 东面
    ctx.fillStyle = col; poly(ctx, [k.t0, k.t1, k.t2, k.t3]);                 // 顶面
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(k.t0[0], k.t0[1]);
    ctx.lineTo(k.t1[0], k.t1[1]); ctx.lineTo(k.t2[0], k.t2[1]); ctx.lineTo(k.t3[0], k.t3[1]);
    ctx.closePath(); ctx.stroke();
    return k;
  }

  /* ==========================================================================
     常规项目
     ========================================================================== */
  M.normal = {
    create: function (b) {
      /* 共同敌手（进入目标点双方都扣生命值）：
         官方名单来自关卡 runes 的 cooperate_enemy_side_shared（engine 在出怪时按 CR_RUNES 打标），
         只有关卡没有该 rune 时才退回「每 17 个挑 1 个」的近似 */
      var sharedIdx = {};
      var hasOfficial = !!(b.runes && b.runes.shared && b.runes.shared.length);
      if (!hasOfficial) (b.spawnQueue || []).forEach(function (s, i) { if (i % 17 === 5) sharedIdx[i] = 1; });
      /* 突击类阶段目标（官方「削减/击倒所有领袖敌人」）：
         领袖 = 官方 enemyLevel = BOSS（构建期写入 data/enemy-flags.js）
         bossMax 取关卡出怪队列里全部领袖的满血之和，bossDmg 为累计已造成伤害 */
      var bossMax = 0, bossSeen = {};
      b.objective.bossMax = 0;
      return {
        start: function () {
          b.spawnQueue.forEach(function (s, i) { if (sharedIdx[i]) s.shared = true; });
          // 额外增益（官方：第一阶段结束击倒补给员的奖励）由 engine.grantSupply 在阶段一结束时发放
        },
        update: function () {
          // 突击目标：累计对领袖造成的伤害（含已阵亡的领袖）
          var dmg = 0;
          b.enemies.forEach(function (e) {
            if (e.rank !== 2) return;
            if (e.reachedEnd) return;      // 漏掉的领袖不算「被削减」
            if (!bossSeen[e.uid]) { bossSeen[e.uid] = 1; bossMax += e.maxHp; }
            dmg += e.dead ? e.maxHp : Math.max(0, e.maxHp - e.hp);
          });
          b.objective.bossMax = bossMax;
          b.objective.bossDmg = dmg;
          // 占垒类关卡：顶栏显示已占领的留声机数量；护送类显示推进格数
          var tot = (b.towers || []).length;
          var esc = b.objective.escort || 0, res = b.objective.rescued || 0;
          var needEsc = 0, needRes = 0;
          (b.meta.objectives || []).forEach(function (o) {
            if (o.type === 'escort' && o.n > needEsc) needEsc = o.n;
            if (o.type === 'rescue' && o.n > needRes) needRes = o.n;
          });
          if (tot) banner(b, null, '已占领 ' + (b.objective.occupied || 0) + ' / ' + tot + ' 座留声机');
          else if (needEsc) banner(b, null, '护送推进 ' + esc + ' / ' + needEsc + ' 格');
          else if (needRes) banner(b, null, '已营救 ' + res + ' / ' + needRes + ' 名平民');
          else banner(b, null, null);
        },
        onKill: function (e) { if (e.shared) b.objective.score += 1; },
        onEscortDone: function (e) { banner(b, null, '护送目标抵达：' + Math.floor(e.moveProgress || 0) + ' 格'); },
        result: function () {
          return { label: '常规项目', extra: '击杀 ' + b.objective.kills + ' 名敌人' };
        }
      };
    }
  };

  /* ==========================================================================
     阵地足球
     ========================================================================== */
  var BALLS = {
    'RMA70 刺球':   { atk: 12000, fric: 0.70, elas: 0.75, weight: 1, push: 2300, force: 450, color: '#c8c8c8' },
    '粉红绒气球':   { atk: 2500,  fric: 1.70, elas: 0.30, weight: 0, push: 500,  force: 395, color: '#f6a8c0' },
    '压缩建材球':   { atk: 12000, fric: 0.19, elas: 1.00, weight: 2, push: 3500, force: 260, color: '#8a8a8a' },
    '高能源石球':   { atk: 20000, fric: 0.65, elas: 0.30, weight: 1, push: 3000, force: 390, color: '#e0a020', boom: true },
    '至纯源石球':   { atk: 20000, fric: 0.48, elas: 0.50, weight: 2, push: 4500, force: 310, color: '#a06be8', triple: true },
    '无垠回荡球':   { atk: 8000,  fric: 0.12, elas: 1.00, weight: 0, push: 4500, force: 400, color: '#5ac8e8' },
    '漏气甲虫球':   { atk: 10000, fric: 0.19, elas: 1.00, weight: 1, push: 7100, force: 260, color: '#9ac86b', leak: 2200, leakMax: 3 },
    '膨胀甲虫球':   { atk: 10000, fric: 1.80, elas: 0.30, weight: 1, push: 10,   force: 400, color: '#c86b3a', grow: 250, growMax: 25 },
    '北境意志球':   { atk: 10000, fric: 0.50, elas: 0.90, weight: 1, push: 3800, force: 275, color: '#7fd8e8', ice: true },
    '底海滑动球':   { atk: 10000, fric: 0.30, elas: 1.00, weight: 1, push: 1500, force: 260, color: '#5a8a6b', slime: true }
  };
  /* --------------------------------------------------------------------------
     阵地足球 · 敌方击球手 AI（第 106 轮补完）
     --------------------------------------------------------------------------
     官方（PRTS「促融共竞/02」参赛对手一览，原文见 构建\_data\wiki_main.txt:589-612）：
       · 标准队   只是在寻找足球并将其射向球门 / 接住足球并传递出去 / 优先攻击我方干员
       · 战术队   射门起脚更快，且总是瞄准空球门 / 开球力量更大且总是瞄准空球门 / 优先以攻击友军的干员为目标
       · 爱球会   获得足球后带球，移动速度与占用阻挡数提升 / 优先将球传给击球手 / 优先以足球附近的干员为目标
       · 球德联   射门力度更大且射球具有撞击伤害 / 生命值低于一半时放弃守门转而攻击我方球员 / 攻击力与攻击速度更高
     每场比赛随机登场其中一支队伍（官方原文：「每次比赛都会随机登场其中一支队伍作为本次的对手」）
     —— 本项目按**出怪路线奇偶**把对方的球员分成两队（同一路线上的球员必定同队，
        与官方「于本场比赛中不再改变」一致），球队由 b.rand() 一次性抽取。

     单位数值全部来自官方 data/gd-enemies.js（enemy_4012~4014 / 4022~4024 / 4025~4027 / 4028~4030）：
       spd 1 / 1.2（标准·战术）、2.2 / 3.2（爱球会）、1 / 1.5（球德联，血厚攻高）
       atkInt 3（标准/爱球会）、1.5（战术队，官方备注「射门起脚更快」）
     官方未公开的项（本文件内已逐项标注）：
       · 击球手「响应半径」（对球的反应距离）——FT-S 附加条件写「扩大至 1.5 倍」，
         所以基准值取 1.0 格、FT-S 取 1.5 格，为**保守近似**；
       · 具体射门力度/传球冷却数值 —— **保守近似**，用本文件 BALLS 的 push/force 同量纲取值。
     ========================================================================== */
  var SOCCER_TEAMS = {
    standard: {
      cn: '标准队', gk: 'enemy_4013_mubufn', m: 'enemy_4012_mumssi', g: 'enemy_4014_mugnfu',
      spdMul: 1, kickMul: 1, cdMul: 1, aimOpen: false, gkAtk: false, nearBall: false
    },
    tactics: {
      cn: '战术队', gk: 'enemy_4023_mushtb', m: 'enemy_4022_mushtm', g: 'enemy_4024_mushtg',
      spdMul: 1, kickMul: 1.2, cdMul: 0.5, aimOpen: true, gkAtk: false, nearBall: false
    },
    fanclub: {
      cn: '爱球会', gk: 'enemy_4026_muhryb', m: 'enemy_4025_muhrym', g: 'enemy_4027_muhryg',
      spdMul: 1, kickMul: 1, cdMul: 1, aimOpen: false, gkAtk: false, nearBall: true,
      dribble: { spdMul: 1.3, blockAdd: 1 },   // 官方：带球时移速与占用阻挡数提升
      gkPass: true                             // 官方：守门员优先将球传给击球手
    },
    fairplay: {
      cn: '球德联', gk: 'enemy_4029_mukfub', m: 'enemy_4028_mukfum', g: 'enemy_4030_mukfug',
      spdMul: 1, kickMul: 1.1, cdMul: 1, aimOpen: false, gkAtk: true, nearBall: false,
      ballBump: 1,                             // 官方：射球具有撞击伤害
      aspdMul: 0.8                             // 官方：攻击力与攻击速度更高（atkInterval 已经更低，这里再略快）
    }
  };
  M.soccer = {
    create: function (b) {
      var mid = Math.floor(b.H / 2);
      // 守门位：球门（左右两端）前 2 格
      var keeper = { A: [], B: [] };
      for (var dy = -2; dy <= 2; dy++) {
        var y1 = mid + dy; if (y1 < 0 || y1 >= b.H) continue;
        keeper.A.push([1, y1]);              // A 守左门
        keeper.B.push([b.W - 2, y1]);        // B 守右门
      }
      var name = Object.keys(BALLS)[Math.floor(b.rand() * Object.keys(BALLS).length)];
      var def = BALLS[name];
      var ball = {
        name: name, x: b.W / 2, y: mid, vx: 0, vy: 0, dmg: 0, boost: 0,
        push: def.push, force: def.force, fric: def.fric, elas: def.elas, color: def.color, def: def,
        /* heldUid 的单位类型：'op' = 我方干员停球（原 held），'enemy' = 敌方击球手带球（新增） */
        held: 0, holdKind: 'op', holdT: 0, scale: 1, hand: '', handT: 0,
        /* 官方球德联「射球具有撞击伤害」：本次射门是否携带撞击伤害（单位 = 该球员攻击力） */
        bump: 0, bumpFrom: '', bumpDone: 0,
        /* 起脚后的「飞行时间」：这段时间内任何球员都不再碰球（官方未公开，保守近似）。
           没有它会出现「射门 → 同帧被第二名球员捡回 → 再射」的连射循环（实测 99 射/分钟）。 */
        flightT: 0
      };
      var barriers = [];      // {x,y,hp,side}
      var score = { A: 0, B: 0 };
      /* 官方 globalBuff cooperate_enemy_catch_up（FT-2 / FT-S 有完整黑板）：
           「我方领先分数越多，对方球员的最大生命值、攻击力与移动速度越高」
           黑板 max_hp=0.2 / atk=0.15 / move_speed=0.01 / attack_speed=0 即**每领先 1 分**的加成；
           FT-1（初级赛）黑板全 0 = 不启用。
           注意：足球当前处于**封存状态**（UI 不进入），本实现暂不可达，仅按官方数值落地。 */
      var CU = (b.gbuffOf && b.gbuffOf('cooperate_enemy_catch_up')) || null;
      var catchUp = null;
      function applyCatchUp() {
        if (!CU) return;
        var lead = Math.max(0, score.A - score.B);
        var fm = 1 + (CU.max_hp || 0) * lead;
        var fa = 1 + (CU.atk || 0) * lead;
        var fs = 1 + (CU.move_speed || 0) * lead;
        b.enemies.forEach(function (e) {
          if (e.barrier || e.dead || e.side !== 'B') return;      // 只作用于对方球员
          if (!e.cuBase) e.cuBase = { atk: e.atk, maxHp: e.maxHp, spd: e.spd };
          e.atk = Math.round(e.cuBase.atk * fa);
          e.maxHp = Math.round(e.cuBase.maxHp * fm);
          if (e.hp > e.maxHp) e.hp = e.maxHp;
          e.spd = e.cuBase.spd * fs;
        });
        catchUp = { lead: lead, hp: fm, atk: fa, spd: fs };
      }
      var lastGoal = 0, resetT = 0;
      var mo_intercepts = { A: 0, B: 0 };   // 官方评价「黄金门卫」：守门员拦截足球次数
      /* ---------------- 敌方击球手 AI 状态（见上方 SOCCER_TEAMS 注释） ---------------- */
      var ai = {
        team: null,                 // 本场对手球队（SOCCER_TEAMS 的某一项）
        key: '',                    // 球队 key（探针/评价口径）
        players: {},                // uid → {team, role, cd, spd, dribble, fcd, first}
        ready: false, initT: 0, initTried: 0
      };
      /* 本场对手球队：官方「每次比赛都会随机登场其中一支队伍」；高级/特级赛出的是精英（_2）版。
         未公开：同一场比赛里「同一路线恒定同队而且中途不变」的实现方式 —— 本实现按
         出怪路线起点 x 的奇偶把对方球员分成两队（保守近似，见注释第一条）。 */
      ai.key = (function () {
        var keys = Object.keys(SOCCER_TEAMS);
        var df = (b.meta && b.meta.diff) || '';
        var pool = (df === 'advanced' || df === 'expert') ? ['tactics', 'fanclub', 'fairplay'] : keys;
        return pool[Math.floor(b.rand() * pool.length)];
      })();
      ai.team = SOCCER_TEAMS[ai.key];
      /* 官方阵地足球「特别的支持加成」：
         所有球员再部署时不再增加部署费用消耗；再部署时间减半；
         技力需求 -20%，技力自然回复速度翻倍 */
      if (b.rule) {
        b.rule.costRaise = 0;
        b.rule.redeployMul = 0.5;
        b.rule.spCostMul = 0.8;
        b.rule.spRateMul = 2;
      }
      /* 官方阵地足球没有「目标点耐久」：只在比赛时间结束后计算净胜球。
         本关（act1multi_football）的 mapData 里连 end_cooperate 地块都是 0 个，
         官方出怪表却会刷出 177 个球类实体并各自带一条终点路线；若沿用通用的
         「抵达终点扣耐久」，比赛会在中途双方耐久归零直接判负。
         （注意：create() 执行时 b.modeObj 还没赋值，只能写进下面返回的对象里。） */
      /* 官方：「每次射门后开球时，我方和敌方球门前方都会**随机部署**一些阻止足球进入的<阵地屏障>。
         屏障可以被我方单位打掉，也可以用足球弹掉。」
         —— 位置随机；同时把屏障接进 b.enemies 让干员可以攻击它（e.barrier 标记，
            不移动、不阻挡、不计入歼灭数，渲染与逻辑仍由本玩法负责）。 */
      function randBarrierY(used) {
        for (var t = 0; t < 20; t++) {
          var y = mid - 3 + Math.floor(b.rand() * 7);
          if (y < 0 || y >= b.H) continue;
          if (used[y]) continue;
          used[y] = 1; return y;
        }
        return null;
      }
      function spawnBarriers() {
        // 先清掉上一轮的屏障实体
        barriers.forEach(function (ba) { if (ba.ent) ba.ent.dead = true; });
        b.enemies = b.enemies.filter(function (e) { return !e.barrier; });
        barriers = [];
        var usedA = {}, usedB = {};
        for (var i = 0; i < 3; i++) {
          var yA = randBarrierY(usedA);
          if (yA != null) barriers.push(mkBarrier(2, yA, 'A'));
          var yB = randBarrierY(usedB);
          if (yB != null) barriers.push(mkBarrier(b.W - 3, yB, 'B'));
        }
      }
      function mkBarrier(x, y, side) {
        var ba = { x: x, y: y, hp: 8000, maxHp: 8000, side: side };
        // 作为可被干员攻击的实体接入 enemies（barrier 标记让引擎跳过移动/结算逻辑）
        var ent = {
          kind: 'enemy', uid: b.nextOpUid(), key: '__barrier', name: '阵地屏障',
          hp: 8000, maxHp: 8000, atk: 0, def: 0, res: 0, spd: 0, atkInterval: 99,
          weight: 0, blockCost: 0, rangeId: null, flying: false, side: 'A',
          routeId: 0, wpIdx: 0, fx: x + .5, fy: y + .5, x: x, y: y, px: x, py: y,
          blockedBy: 0, blocked: false, state: 'idle', cd: 99, stun: 0, slow: 0,
          buffs: [], dead: false, reachedEnd: false, hitFlash: 0, dir: 1,
          barrier: true, lifeReduce: 0, rank: 0, moveProgress: 0
        };
        ba.ent = ent;
        b.enemies.push(ent);
        return ba;
      }
      function syncBarriers() {
        // 实体被打掉后同步 hp，并移除已毁的屏障
        barriers.forEach(function (ba) { if (ba.ent) ba.hp = ba.ent.hp; });
        barriers = barriers.filter(function (ba) { return ba.hp > 0; });
      }
      function kickoff(dir) {
        ball.x = b.W / 2; ball.y = mid; ball.vx = 0; ball.vy = dir * 1.4; ball.dmg = 0;
        ball.held = 0; ball.holdKind = 'op'; ball.bump = 0; ball.bumpDone = 0; ball.flightT = 0;
        spawnBarriers();
        // 每次射门后所有干员撤退并进入再部署
        b.ops.slice().forEach(function (o) { if (o.kind === 'op') b.retreat(o.uid); });
      }
      function goal(side) {
        var mul = ball.def.triple ? 3 : 1;
        score[side] += mul;
        b.objective.score = score.A - score.B;
        b.push({ t: 'goal', side: side });
        resetT = 1.6;
      }
      /* --------------------------------------------------------------------------
         敌方击球手 AI
         -------------------------------------------------------------------------- */
      var AIG = { m: 'mumssi', g: 'mugnfu', b: 'mubufn' };
      /** 官方敌人 key → 角色（击球手 m / 击人手 g / 守门员 b）；非球员返回 null */
      function roleOfKey(k) {
        var s = String(k || ''), m = s.match(/^enemy_(\d{4})_([a-z]+)/);
        if (!m) return null;
        /* 注意：这里只比较 key 的**字母后缀**（mumssi / mugnfu / mubufn 与各队 _2 变体同后缀），
           不要拼 "4014_mugnfu" 再跟 AIG 里的短名比较 —— 拼接串在浏览器里曾出现恒不相等的情况。 */
        var tail = String(m[2]);
        if (tail === AIG.m) return 'm';
        if (tail === AIG.g) return 'g';
        if (tail === AIG.b) return 'b';
        return null;
      }
      /** 球员记录（首次遇到时建立）：球队与角色在本场比赛中不再改变 */
      function eRec(e) {
        var r = ai.players[e.uid];
        if (r) return r;
        var role = roleOfKey(e.key);
        if (!role) return null;
        var tkey = (Math.abs(routeStartX(e)) % 2 === 0) ? ai.key : (ai.key === 'standard' ? 'fairplay' : 'standard');
        var t = SOCCER_TEAMS[tkey] || ai.team;
        r = {
          team: t, tkey: tkey, role: role,
          baseAtk: e.atk, baseSpd: e.spd, baseHp: e.maxHp,
          cd: 0, fcd: 0, dribble: false, hurtCd: 0
        };
        /* 守门员站位：按出怪路线的终点取门侧，再吸附到最近的守门位 */
        if (role === 'b') {
          var end = routeEnd(e), kx = (end && end[0] != null) ? (end[0] < b.W / 2 ? 0 : 1) : (e.side === 'A' ? 0 : 1);
          r.side = kx ? 'B' : 'A';
          r.hx = kx ? 3 : b.W - 4;             // 门侧走廊（离开球门口 4 格，避免把自家门堵死）
          var ks = keeper[r.side === 'A' ? 'A' : 'B'], best = null, bd = 1e9;
          for (var i = 0; i < ks.length; i++) {
            var d = Math.abs(ks[i][0] - e.x) + Math.abs(ks[i][1] - e.y);
            if (d < bd) { bd = d; best = ks[i]; }
          }
          r.hy = best ? best[1] : Math.floor(b.H / 2);
        }
        ai.players[e.uid] = r;
        return r;
      }
      function routeStartX(e) {
        var r = b.routes[e.routeId]; if (!r || !r.pts || !r.pts.length) return 0;
        return r.pts[0][0];
      }
      function routeEnd(e) {
        var r = b.routes[e.routeId]; if (!r || !r.pts || !r.pts.length) return null;
        return r.pts[r.pts.length - 1];
      }
      /** 敌方进攻方向：把球推向**我方球门**（A 守左门 x=0 → 攻左；B 守右门 x=W） */
      function attackDir(side) { return side === 'A' ? -1 : 1; }
      function speedOf(e, r) {
        /* 官方未公开球员在场上的实际移动速度 —— 保守近似：
           取官方路线巡航速度（spd）的 30%，再乘球队/带球倍率。
           取 30% 而不是 100% 的原因：官方球员是在 13×9 的小场上「追球—带球—射门」，
           按 spd 全速会在 1 秒内横穿全场，反而看不出「追」的过程。 */
        var v = e.spd * (r.team.spdMul || 1) * (r.dribble && r.team.dribble ? r.team.dribble.spdMul : 1);
        return v * 0.30;
      }
      /** 把球交给某球员（官方「获得足球后带球」，爱球会会额外进入带球状态） */
      function eGrab(e, r) {
        ball.held = e.uid; ball.holdKind = 'enemy'; ball.holdT = 2.4; ball.flightT = 0;
        /* 起脚延迟：官方未公开，保守近似 —— 标准 1.5s、战术队 x0.5（官方「射门起脚更快」） */
        r.fcd = 1.5 / (r.team.cdMul || 1);
        ball.vx = 0; ball.vy = 0; ball.dmg = 0;
        r.dribble = !!(r.team.dribble);
        if (r.dribble) { e.block = (e.block || 0) + r.team.dribble.blockAdd; }
        b.push({ t: 'eBall', side: e.side, name: e.name, team: r.team.cn, dribble: r.dribble });
      }
      /** 放开球（带球超时 / 被晕 / 球被打飞） */
      function eRelease(r, e) {
        if (r.dribble && r.team.dribble && e) e.block = Math.max(0, (e.block || 0) - r.team.dribble.blockAdd);
        r.dribble = false;
        ball.held = 0; ball.holdKind = 'op'; ball.holdT = 0;
      }
      /** 射门：沿射门方向给球初速度；球德联额外携带撞击伤害（官方「射球具有撞击伤害」） */
      function eKick(e, r) {
        var dir = attackDir(e.side);                  // 射门方向 = 朝对方（我方）球门
        var dy = 0, ky = r.aimY != null ? r.aimY : Math.floor(b.H / 2);
        dy = Math.max(-1, Math.min(1, (ky - e.y) * 0.25));
        var mul = (r.team.kickMul || 1) * ((b.modeObj && b.modeObj.catchUp) ? 1 : 1);
        var f = ball.force / 100 * 0.85 * mul;        // 与干员踢球的力度同量纲（保守近似）
        ball.vx = dir * f; ball.vy = dy * f * 0.8;
        ball.bump = r.team.ballBump ? (e.atk || 1000) : 0;
        ball.bumpFrom = r.team.ballBump ? e.side : '';
        ball.bumpDone = 0;
        ball.flightT = 1.2;                           // 起脚后的飞行时间：1.2s 内谁都不能再碰球
        eRelease(r, e);
        /* 射门后的喘息时间：官方未公开，保守近似 —— 同一名球员 5s 内不会再去抢球，
           否则会出现「射门 → 立刻捡回 → 再射」的一条龙循环（实测过）。 */
        r.fcd = 5.0 / (r.team.cdMul || 1);
        b.push({ t: 'eShot', side: e.side, name: e.name, team: r.team.cn, x: e.x, y: e.y });
      }
      /** 敲屏障：官方「场地出现大量阵地屏障，有时候会把球围起来或者把对方的球门完全堵死」
          —— 球员会把挡在自己和球之间的屏障打掉（爱球会/战术队优先，标准队也会顺手清） */
      function smashBarrier(e, r) {
        var hit = null;
        for (var i = 0; i < barriers.length; i++) {
          var ba = barriers[i];
          if (!ba.ent || ba.ent.dead) continue;
          if (Math.abs(ba.x + .5 - e.fx) + Math.abs(ba.y + .5 - e.fy) > 1.2) continue;
          hit = ba; break;
        }
        if (!hit) return false;
        hit.ent.hp -= (e.atk || 1000) * 1.2;
        if (hit.ent.hp <= 0) { hit.ent.dead = true; b.push({ t: 'barrierDown', side: hit.side }); }
        r.cd = 1.2;
        return true;
      }
      function decideTarget(e, r) {
        var mid2 = Math.floor(b.H / 2);
        if (r.role === 'b') {
          var bb = ball;
          /* 球德联：生命值低于一半时放弃守门转而攻击我方球员 */
          if (r.team.gkAtk && e.hp < e.maxHp * 0.5) {
            var op0 = nearestOp(e, 12);
            if (op0) return [op0.x, op0.y];
          }
          /* 守门员站位：默认站在门前守门位附近、随球纵向移动；
             若球在**本方半场且正朝本方球门飞来**则提前出击拦截（官方「它的头实在是太大了，
             只需要站在那里，就能把球门挡住」——所以出击范围取保守的 5 格内）。 */
          var dirX = attackDir(e.side) < 0 ? 1 : -1;         // 敌方射来的方向（朝我方球门）
          var closing = (bb.vx * dirX) > 0.3;
          var behind = dirX > 0 ? (bb.x < 5.5) : (bb.x > b.W - 5.5);
          if (!ball.held && !ball.hand && closing && behind) {
            return [Math.round(bb.x) + dirX, Math.round(bb.y)];
          }
          return [r.hx, Math.round(r.hy + Math.max(-2, Math.min(2, (bb.y - mid2) * 0.6)))];
        }
        /* 我方（相对敌方 = 对方）球门的横坐标：进攻方向那一端的门 */
        var goalX = attackDir(e.side) < 0 ? 0 : b.W - 1;
        if (e.side === 'A' && ball.x > b.W / 2 && ball.vx > 0.4) {
          // 球已经越过中线朝我方球门飞：回追
          return [ball.x, ball.y];
        }
        /* 击人手（g）：默认盯着最近的我方干员；爱球会/战术队按官方规则改选目标 */
        if (r.role === 'g') {
          var t = pickOpTarget(e, r, 10);
          if (t) return [t.x, t.y];
        }
        /* 击球手（m）：追球 → 带球/射门 */
        if (r.team.nearBall && r.role !== 'g') {
          var ob = nearestBallOp(4.5);
          if (ob) return [ob.x, ob.y];
        }
        return [ball.x, ball.y];
      }
      function nearestOp(e, maxD) {
        var best = null, bd = maxD;
        b.ops.forEach(function (o) {
          if (o.dead || o.kind !== 'op' || o.side === e.side) return;
          var d = Math.abs(o.x + .5 - e.fx) + Math.abs(o.y + .5 - e.fy);
          if (d < bd) { bd = d; best = o; }
        });
        return best;
      }
      /** 爱球会「优先以足球附近的干员为目标」/ 战术队「优先以攻击友军的干员为目标」 */
      function pickOpTarget(e, r, maxD) {
        var best = null, bs = -1e9;
        b.ops.forEach(function (o) {
          if (o.dead || o.kind !== 'op' || o.side === e.side) return;
          var d = Math.abs(o.x + .5 - e.fx) + Math.abs(o.y + .5 - e.fy);
          if (d > maxD) return;
          var sc = 20 - d;
          if (r.team.nearBall) sc += Math.max(0, 12 - (Math.abs(o.x + .5 - ball.x) + Math.abs(o.y + .5 - ball.y)));
          if (r.team.aimOpen && o.hasAggro) sc += 8;
          if (sc > bs) { bs = sc; best = o; }
        });
        return best;
      }
      function nearestBallOp(maxD) {
        var best = null, bd = maxD;
        b.ops.forEach(function (o) {
          if (o.dead || o.kind !== 'op') return;
          var d = Math.abs(o.x + .5 - ball.x) + Math.abs(o.y + .5 - ball.y);
          if (d < bd) { bd = d; best = o; }
        });
        return best;
      }
      /** 敌方球员的响应半径（官方 FT-S 附加条件：「针对足球的响应半径扩大至 1.5 倍」，基准 1.0 格为保守近似） */
      function reactR() {
        var df = (b.meta && b.meta.diff) || '';
        return (df === 'expert') ? 1.5 : 1.0;
      }
      /** AI 主循环：碰撞判定 + 站位移动 + 射门/传球/敲屏障 */
      function aiStep(dt) {
        var rr = reactR();
        var holder = null;
        if (ball.held && ball.holdKind === 'enemy') {
          for (var hi = 0; hi < b.enemies.length; hi++) {
            if (b.enemies[hi].uid === ball.held) { holder = b.enemies[hi]; break; }
          }
        }
        b.enemies.forEach(function (e) {
          if (e.dead || e.reachedEnd || e.barrier) return;
          var r = eRec(e); if (!r) return;
          e.aiCtl = true;                       // 渲染层可用（不改接口，仅附加字段）
          e.spdMul = (r.dribble && r.team.dribble) ? r.team.dribble.spdMul : 1;
          if (r.cd > 0) r.cd -= dt;
          if (r.fcd > 0) r.fcd -= dt;
          if (r.hurtCd > 0) r.hurtCd -= dt;
          smashBarrier(e, r);
          /* 球在手上（我方守门员/带球中）：球员去抢落点，不做拾取判定 */
          if (ball.hand || ball.held) {
            if (holder && holder === e) {
              /* 带球：朝对方球门推进；起脚延迟到点或已经很接近球门即射门 */
              var dir = attackDir(e.side);
              var gx = dir < 0 ? 0 : b.W - 1;
              var dist = Math.abs(gx - e.fx);
              /* 起脚条件（保守近似，官方未公开）：接近球门 2 格内必定射门；否则等起脚延迟走完。 */
              if (dist <= 2 || r.fcd <= 0) eKick(e, r);
            } else if (ball.held && !ball.hand && ball.holdKind !== 'enemy') {
              /* 球在我方干员脚下：最近的击球手贴上去抢断 */
              var h = b.opById(ball.held);
              if (h && !h.dead && e.uid === nearestToPt(h.x, h.y)) moveTo(e, r, h.x, h.y, dt);
            }
            return;
          }
          /* 每名球员的数据必须在**本帧判定之前**建立，否则同一帧里 14 名守门员都会
             拿着各自的初始 cd=0 抢同一次球（实测问题：同一时刻刷出十几条解围事件）。 */
          var d = Math.abs(e.fx - ball.x) + Math.abs(e.fy - ball.y);
          if (r.role === 'b') {
            /* 守门员只在**球确实威胁本方球门**时才碰球（保守近似：球进入本方 5.5 格内、且
               朝本方球门方向运动）；官方「它的头实在是太大了，只需要站在那里，就能把球门挡住」。 */
            var gdir = attackDir(e.side) > 0 ? -1 : 1;      // 球攻向本方球门的方向
            var near = gdir < 0 ? (ball.x < 5.5) : (ball.x > b.W - 5.5);
            var incoming = (ball.vx * gdir) > 0.25;
            if (r.cd > 0 || !near || (!incoming && Math.abs(ball.vx) > 0.15)) return;
            if (d > rr + 1.0) return;
            /* 官方「接住足球并传递出去」；爱球会「优先将球传给击球手」 */
            var mate = r.team.gkPass ? nearestRoleMate(e, 'm') : null;
            if (mate) {
              ball.held = 0; ball.holdKind = 'op';
              var mrec = eRec(mate);
              if (mrec) eGrab(mate, mrec);
              b.push({ t: 'ePass', side: e.side, from: e.name, to: mate.name });
            } else {
              /* 解围：朝球场中前方开大脚 */
              ball.vx = -gdir * (ball.force / 100) * 0.9;
              ball.vy = (b.rand() - 0.5) * 2;
              ball.bump = 0; ball.bumpDone = 0; ball.flightT = 0.8;
              b.push({ t: 'eClear', side: e.side, name: e.name });
            }
            r.cd = 2.0 / (r.team.cdMul || 1);
            return;
          }
          if (ball.held || ball.hand) return;        // 球已在别人脚下/待部署区：不重复拾取
          if (ball.flightT > 0) return;              // 刚被起脚踢飞：飞行期间不捡球
          if (d <= rr + 0.8) {
            if (r.role === 'g') {
              /* 击人手：优先打我方干员（官方「直接击人」），没有目标才碰球 */
              var op = nearestOp(e, 1.6);
              if (op) return;
            }
            /* 射门冷却未好时不接球，避免「拾取—射门」每秒循环 */
            if (r.fcd > 0 && r.role === 'm') return;
            eGrab(e, r);
          }
        });
      }
      /** 距离某点最近的敌方球员 uid（用于「谁去抢断」的唯一指派） */
      function nearestToPt(x, y) {
        var best = 0, bd = 1e9;
        b.enemies.forEach(function (o) {
          if (o.dead || o.reachedEnd || o.barrier) return;
          if (!ai.players[o.uid]) return;
          var d = Math.abs(o.fx - x) + Math.abs(o.fy - y);
          if (d < bd) { bd = d; best = o.uid; }
        });
        return best;
      }
      /** 单个球员朝 (x,y) 走一步（aiMove 的单体版，供抢断分派使用） */
      function moveTo(e, r, x, y, dt) {
        if (e.stun > 0 || e.freezeT > 0 || e.blockedBy) return;
        var dx = x + .5 - e.fx, dy = y + .5 - e.fy;
        var len = Math.hypot(dx, dy);
        if (len < 0.4) return;
        var sp = Math.min(3.2, speedOf(e, r) * dt);
        var nx = e.fx + dx / len * sp, ny = e.fy + dy / len * sp;
        if (nx < 0.3) nx = 0.3; if (nx > b.W - 0.3) nx = b.W - 0.3;
        if (ny < 0.3) ny = 0.3; if (ny > b.H - 0.3) ny = b.H - 0.3;
        if (!walkAt(Math.round(nx), Math.round(ny))) return;
        e.dir = nx >= e.fx ? 1 : -1;
        e.fx = nx; e.fy = ny; e.x = Math.round(nx); e.y = Math.round(ny);
      }
      function nearestRoleMate(e, role) {
        var best = null, bd = 1e9;
        b.enemies.forEach(function (o) {
          if (o === e || o.dead || o.reachedEnd) return;
          var r2 = ai.players[o.uid]; if (!r2 || r2.role !== role) return;
          var d = Math.abs(o.fx - e.fx) + Math.abs(o.fy - e.fy);
          if (d < bd) { bd = d; best = o; }
        });
        return best;
      }
      /** 球员走位（直接改写 fx/fy，与引擎通用路线互不干扰：见 updateEnemies） */
      function aiMove(dt) {
        b.enemies.forEach(function (e) {
          if (e.dead || e.reachedEnd || e.barrier) return;
          var r = ai.players[e.uid]; if (!r) return;
          if (e.stun > 0 || e.freezeT > 0) return;
          /* 被阻挡：不再乱走（引擎会照常让它攻击阻挡者） */
          if (e.blockedBy) return;
          var tg = decideTarget(e, r);
          var dx = tg[0] + .5 - e.fx, dy = tg[1] + .5 - e.fy;
          var len = Math.hypot(dx, dy);
          if (len < 0.35) return;
          var sp = Math.min(3.2, speedOf(e, r) * dt);
          if (sp >= len) { sp = len; }
          var nx = e.fx + dx / len * sp, ny = e.fy + dy / len * sp;
          if (nx < 0.3) nx = 0.3; if (nx > b.W - 0.3) nx = b.W - 0.3;
          if (ny < 0.3) ny = 0.3; if (ny > b.H - 0.3) ny = b.H - 0.3;
          var gw = walkAt(Math.round(nx), Math.round(ny));
          if (!gw) {                            // 官方赛场非常平坦，容错：卡住就只走一个轴
            nx = e.fx; ny = e.fy + dy / (Math.abs(dy) || 1) * sp;
            if (!walkAt(Math.round(nx), Math.round(ny))) { nx = e.fx; ny = e.fy; }
            if (nx === e.fx && ny === e.fy) return;
          }
          e.dir = nx >= e.fx ? 1 : -1;
          e.fx = nx; e.fy = ny; e.x = Math.round(nx); e.y = Math.round(ny);
        });
      }
      function walkAt(x, y) {
        if (x < 0 || y < 0 || x >= b.W || y >= b.H) return false;
        var c = b.grid[y] && b.grid[y][x];
        if (!c) return false;
        var k = String(c[0]);
        return k !== 'forbidden' && k !== 'for' && k !== 'void' && k !== 'hole';
      }
      /** 延迟建立球员档案：出怪是逐帧发生的，前几帧还没有球员可认 */
      function aiTick(dt) {
        if (!b.enemies.length) return;
        /* 先为场上所有球员建立/刷新档案（eRec 幂等），再跑判定与走位 */
        b.enemies.forEach(function (e) {
          if (e.dead || e.reachedEnd || e.barrier) return;
          eRec(e);
        });
        if (ball.flightT > 0) ball.flightT -= dt;
        aiStep(dt);
        aiMove(dt);
      }
      spawnBarriers();
      return {
        ball: ball, score: score, keeper: keeper, barriers: barriers,
        get soccer() { return ai; },
        /* 官方 globalBuff 数值（探针核对用；catch_up 黑板 + 当前实际倍率） */
        gbuffCatchUp: CU, get catchUp() { return catchUp; },
        noLifeLoss: true,        // 阵地足球：抵达终点的球类实体不扣目标点耐久（见上方注释）
        canDeploy: function (side, slot, x, y) {
          // 仅守门位允许「守门员」；其余位置正常
          return { ok: true };
        },
        noLimitAt: function (side, slot, x, y) {
          var k = keeper[side];
          return k.some(function (p) { return p[0] === x && p[1] === y; });
        },
        onDeploy: function (op, slot, x, y) {
          var k = keeper[op.side];
          if (k.some(function (p) { return p[0] === x && p[1] === y; })) {
            op.keeper = true; op.block += 3; op.baseBlock += 3;
            b.push({ t: 'keeper', side: op.side, name: op.name });
          }
        },
        update: function (dt) {
          applyCatchUp();     // 官方 cooperate_enemy_catch_up：按净胜球强化对方球员
          if (resetT > 0) { resetT -= dt; if (resetT <= 0) kickoff(ball.x > b.W / 2 ? -1 : 1); return; }
          /* 官方：被我方守门员挡下的足球会临时进入我方**待部署区**，
             可以在 5 秒内被重新扔到场地里开球。球在手上时不在场上参与物理。 */
          if (ball.hand) {
            ball.handT -= dt;
            if (ball.handT <= 0) { ball.hand = ''; kickoff(ball.x > b.W / 2 ? -1 : 1); return; }
            banner(b, '球在手中 ' + Math.ceil(ball.handT) + 's',
              '点击场地开球　净胜球 ' + (score.A - score.B));
            return;
          }
          // 球被非守门员单位停下（我方干员'op' / 敌方击球手'enemy'，见 aiStep）
          if (ball.held) {
            ball.holdT -= dt;
            var g = ball.holdKind === 'enemy' ? null : b.opById(ball.held);
            if (ball.holdKind === 'enemy') {
              for (var ei = 0; ei < b.enemies.length; ei++) {
                var ee0 = b.enemies[ei];
                if (ee0.uid === ball.held) { g = ee0; break; }
              }
            }
            if (!g || g.dead || ball.holdT <= 0) {
              if (ball.holdKind === 'enemy') {
                var r0 = ai.players[ball.held];
                if (r0) r0.dribble = false;
              }
              ball.held = 0; ball.holdKind = 'op';
            } else {
              ball.x = g.x + .5; ball.y = g.y + .5;
              aiTick(dt);                    // 带球期间球员仍需走位（射门/传球由 aiStep 处理）
              banner(b, null, '净胜球 ' + (score.A - score.B) + '　' + ball.name +
                (ball.holdKind === 'enemy' ? '　球在对方脚下' : ''));
              return;
            }
          }
          var k = Math.max(0, 1 - ball.fric * dt * 1.4);
          ball.vx *= k; ball.vy *= k;
          ball.x += ball.vx * dt; ball.y += ball.vy * dt;
          // 撞击伤害是「单次」结算：每帧只允许命中一次（见下方 ball.bump 段）
          ball.bumpDone = 0;
          /* BUG（已修）：keeper.A 守**左**门（见上面 122 行「A 守左门」，左门框也画成 A 的蓝色），
             所以球进左门应判 **B** 得分。原来左右写反，净胜球与「黄金门卫」评价全跟着反。 */
          if (ball.x < 0.4) { ball.x = 0.4; if (ball.vx < -0.2) goal('B'); else ball.vx = Math.abs(ball.vx) * ball.elas; }
          else if (ball.x > b.W - 0.4) { ball.x = b.W - 0.4; if (ball.vx > 0.2) goal('A'); else ball.vx = -Math.abs(ball.vx) * ball.elas; }
          if (ball.y < 0.4) { ball.y = 0.4; ball.vy = Math.abs(ball.vy) * ball.elas; }
          if (ball.y > b.H - 0.4) { ball.y = b.H - 0.4; ball.vy = -Math.abs(ball.vy) * ball.elas; }
          // 屏障碰撞（血量挂在实体上，干员攻击与足球撞击共用）
          syncBarriers();
          barriers.forEach(function (ba) {
            if (!ba.ent || ba.ent.dead) return;
            if (Math.abs(ball.x - (ba.x + .5)) < 0.6 && Math.abs(ball.y - (ba.y + .5)) < 0.6) {
              ba.ent.hp -= ball.def.atk * 0.35;
              if (ba.ent.hp <= 0) { ba.ent.dead = true; b.push({ t: 'barrierDown', side: ba.side }); }
              ball.vx = -ball.vx * 0.8; ball.x += Math.sign(ball.vx) * 0.3;
            }
          });
          // 干员攻击 → 累积推动伤害
          var self = this;
          b.ops.forEach(function (o) {
            if (o.dead || o.kind !== 'op') return;
            var d = Math.abs(o.x + .5 - ball.x) + Math.abs(o.y + .5 - ball.y);
            if (d > 1.7) return;
            if (o.cd > 0) return;
            ball.dmg += b.calc(o).atk * 0.35;
            if (ball.dmg >= ball.push) {
              ball.dmg = 0;
              var dx = ball.x - (o.x + .5), dy = ball.y - (o.y + .5);
              if (d <= 0.75) { dx = 1; dy = 0; }                    // 同格固定向右推
              var len = Math.hypot(dx, dy) || 1;
              if (d > 3) { dx /= 5; dy /= 5; }                      // 过远影响削弱至 1/5
              var f = ball.force / 100;
              ball.vx += dx / len * f; ball.vy += dy / len * f;
              if (ball.def.leak && ball.boost < ball.def.leakMax) { ball.boost++; ball.push = Math.max(200, ball.push - ball.def.leak); }
              if (ball.def.grow && ball.boost < ball.def.growMax) { ball.boost++; ball.push += ball.def.grow; }
            }
          });
          // 阻挡：剩余阻挡数 >= 3 才能停下球
          var holder = null;
          b.ops.forEach(function (o) {
            if (o.dead || o.kind !== 'op') return;
            if (Math.abs(o.x + .5 - ball.x) < 0.62 && Math.abs(o.y + .5 - ball.y) < 0.62) {
              if (b.freeBlock(o) >= 3) holder = o;
            }
          });
          /* 官方球德联「踢出的球会撞伤经过的我方目标」：
             射门时把**射门者当时的攻击力**写在球上（ball.bump），球飞行途中撞到我方干员即结算一次。
             （官方未公开撞击半径与是否每个目标只结算一次 —— 此处取保守近似：半径 0.8 格、
               每个球每次射门只撞一次，数值 = 射门者攻击力。） */
          if (ball.bump > 0 && !ball.bumpDone && Math.abs(ball.vx) + Math.abs(ball.vy) > 0.15) {
            for (var bi = 0; bi < b.ops.length; bi++) {
              var bo = b.ops[bi];
              if (bo.dead || bo.down || bo.kind !== 'op' || bo.side === ball.bumpFrom) continue;
              if (Math.abs(bo.x + .5 - ball.x) > 0.8 || Math.abs(bo.y + .5 - ball.y) > 0.8) continue;
              b.hurtOp(bo, ball.bump, 'true', null);
              ball.bumpDone = 1;
              b.push({ t: 'ballBump', side: ball.bumpFrom, name: bo.name, dmg: ball.bump });
              break;
            }
          }
          if (holder && !ball.held && !ball.hand) {
            if (holder.keeper) {
              // 守门员接住 → 进球待部署区，5 秒内可重新开球
              if (!mo_intercepts) mo_intercepts = { A: 0, B: 0 };
              mo_intercepts[holder.side] = (mo_intercepts[holder.side] || 0) + 1;
              ball.hand = holder.side; ball.handT = 5;
              ball.vx = 0; ball.vy = 0; ball.dmg = 0;
              b.push({ t: 'ballHand', side: holder.side, name: holder.name });
            } else {
              ball.held = holder.uid; ball.holdKind = 'op'; ball.holdT = 5; ball.vx = 0; ball.vy = 0;
              b.push({ t: 'catch', side: holder.side, name: holder.name });
            }
          }
          aiTick(dt);
          banner(b, null, '净胜球 ' + (score.A - score.B) + '　' + ball.name +
            (ai.key ? '　对手：' + ai.team.cn : ''));
        },
        onKill: function () { },
        /** 球是否在待部署区（返回持球方 'A'/'B'，否则空串） */
        ballInHand: function () { return ball.hand || ''; },
        /** 守门员拦截次数（官方评价「黄金门卫」用） */
        get intercepts() { return mo_intercepts; },
        /** 把待部署区的球扔到场内开球（官方 5 秒内可重开） */
        throwBall: function (x, y) {
          if (!ball.hand) return false;
          if (x < 0 || x >= b.W || y < 0 || y >= b.H) return false;
          var who = ball.hand;
          ball.x = x + .5; ball.y = y + .5;
          ball.vx = (who === 'A' ? 1 : -1) * 1.1; ball.vy = 0;
          ball.dmg = 0; ball.handT = 0; ball.hand = '';
          b.push({ t: 'ballThrown', side: who, x: x, y: y });
          return true;
        },
        draw: function (ctx, R, b2) {
          var self = this;
          // 守门位
          ['A', 'B'].forEach(function (side) {
            keeper[side].forEach(function (p) {
              var q = T(b2, p[0], p[1], R), TT = R.tileSize(R.b ? R.b.W / 2 : 6, R.b ? R.b.H / 2 : 4, 0);
              ctx.fillStyle = side === 'A' ? 'rgba(46,155,232,.30)' : 'rgba(18,199,155,.30)';
              ctx.beginPath(); ctx.ellipse(q[0], q[1], TT * .44, TT * .44 * .74, 0, 0, Math.PI * 2); ctx.fill();
              ctx.strokeStyle = '#2e9be8'; ctx.lineWidth = 3; ctx.stroke();
            });
          });
          // 屏障
          barriers.forEach(function (ba) {
            if (ba.hp <= 0) return;
            var q = T(b2, ba.x, ba.y, R), TT = R.tileSize(R.b ? R.b.W / 2 : 6, R.b ? R.b.H / 2 : 4, 0);
            ctx.fillStyle = ba.side === 'A' ? 'rgba(46,155,232,.85)' : 'rgba(230,0,76,.85)';
            ctx.fillRect(q[0] - TT * .42, q[1] - TT * .95, TT * .84, TT * 1.0);
            ctx.fillStyle = 'rgba(0,0,0,.5)';
            ctx.fillRect(q[0] - TT * .42, q[1] - TT * .28, TT * .84 * Math.max(0, ba.hp / ba.maxHp), TT * .2);
          });
          // 球门
          var mid = Math.floor(b2.H / 2);
          [[0.3, '#2e9be8'], [b2.W - 0.3, '#e6004c']].forEach(function (g) {
            var q = T(b2, g[0], mid, R), TT = R.tileSize(R.b ? R.b.W / 2 : 6, R.b ? R.b.H / 2 : 4, 0);
            ctx.strokeStyle = g[1]; ctx.lineWidth = 6;
            ctx.strokeRect(q[0] - TT * .2, q[1] - TT * 2.4, TT * .4, TT * 4.8);
          });
          /* 敌方球员标记（第 106 轮 · 击球手 AI）：
             球队配色圆环 + 角色字母（击球手 M / 击人手 G / 守门员 B），带球时再加一圈虚线。
             角色与球队来自本文件 SOCCER_TEAMS / roleOfKey，与引擎的通用敌人渲染不冲突。 */
          var TTA = R.tileSize(R.b ? R.b.W / 2 : 6, R.b ? R.b.H / 2 : 4, 0);
          b2.enemies.forEach(function (e) {
            if (e.dead || e.reachedEnd || e.barrier) return;
            var r = ai.players[e.uid]; if (!r) return;
            var ROLE = { m: 'M', g: 'G', b: 'B' };
            var COL = { standard: '#c8c8c8', tactics: '#e0a020', fanclub: '#f6a8c0', fairplay: '#8fd0ff' };
            var q = R.proj(e.fx, e.fy, R.heightAt(Math.round(e.fx), Math.round(e.fy)));
            ctx.strokeStyle = COL[r.tkey] || '#fff';
            ctx.lineWidth = r.dribble ? 4 : 2.5;
            ctx.beginPath(); ctx.ellipse(q[0], q[1], TTA * .40, TTA * .40 * .74, 0, 0, Math.PI * 2); ctx.stroke();
            if (r.dribble) { ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]); }
            ctx.fillStyle = COL[r.tkey] || '#fff';
            ctx.font = 'bold ' + Math.round(TTA * .26) + 'px sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(ROLE[r.role] || '?', q[0], q[1] + 1);
          });
          // 球
          var p = R.proj(ball.x, ball.y, R.heightAt(Math.round(ball.x), Math.round(ball.y)));
          var TT2 = TTA;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 14;
          ctx.fillStyle = ball.color;
          ctx.beginPath(); ctx.arc(p[0], p[1] - TT2 * .3, TT2 * .34, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 3; ctx.stroke();
          ctx.restore();
          ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = Math.round(TT2 * .15) + 'px "Microsoft YaHei",sans-serif';
          ctx.textAlign = 'center'; ctx.fillText(ball.name, p[0], p[1] - TT2 * .72);
        },
        result: function () {
          var np = 0; for (var k2 in ai.players) np++;
          return {
            label: '阵地足球',
            extra: '净胜球 ' + (score.A - score.B) + '（' + score.A + ' : ' + score.B + '）· 用球 ' + ball.name +
              (ai.key ? '　·　对手 ' + ai.team.cn + '（' + np + ' 名球员）' : '')
          };
        }
      };
    }
  };

  /* ==========================================================================
     堡垒守御
     ========================================================================== */
  /* 官方设施数值：取自 excel__character_table 里各装置的 talent 黑板（m0/m1/m2/m3 四档）
       · 建筑工具间 trap_205_mufrfm  每波次开始额外获得的设施建筑工 cnt = 0/1/2/3
       · 临时休息舱 trap_206_mufrbk  部署上限 value_char = 0/1/2/3，Ⅲ级 respawn_time = -0.2
       · 便携健身架 trap_209_mufrbs  生命 0/25%/30%/50%，攻击 0/0/15%/20%，Ⅲ级 sp_recovery_per_sec = 1
       · 液压式高台 trap_207_mufrwl  可部署远程干员的高台；Ⅱ级起 max_hp ×2；Ⅲ级 attack_speed = 50
       · 混凝土路障 trap_208_mufrst  阻挡敌人的路障；Ⅱ级起 max_hp ×2；Ⅲ级被摧毁时 damage = 20000
       维护次数：官方黑板 sp=1 / sp2=3，配合 PRTS 描述「需要维护 3 次才能启动」，
       这里取每级 3 次维护。 */
  var FACILITIES = [
    { key: 'workshop', cn: '建筑工具间', dev: 'trap_151_muruinw', sp: [3, 3, 3], lv: [null, { cnt: 1, cost: 10 }, { cnt: 2, cost: 15 }, { cnt: 3, cost: 20 }],
      desc: '每个波次开始时额外获得 1/2/3 名设施建筑工' },
    { key: 'rest', cn: '临时休息舱', dev: 'trap_167_muruinf', sp: [3, 3, 3], lv: [null, { char: 1, cost: 15 }, { char: 2, cost: 20 }, { char: 3, cost: 50, redeploy: -0.2 }],
      desc: '部署上限 +1/2/3；Ⅲ级再部署时间 -20%' },
    { key: 'gym', cn: '便携健身架', dev: 'trap_152_muruino', sp: [3, 3, 3], lv: [null, { hp: 0.25, cost: 15 }, { hp: 0.30, atk: 0.15, cost: 30 }, { hp: 0.50, atk: 0.20, sp: 1, cost: 50 }],
      desc: '双方干员生命 +25%/30%/50%，攻击 +0/0/15%/20%，Ⅲ级技力回复 +1/s' },
    { key: 'lift', cn: '液压式高台', dev: 'trap_151_muruinw', sp: [3, 3, 3], lv: [null, { ranged: 1, cost: 10 }, { ranged: 1, hp2: 1, cost: 15 }, { ranged: 1, hp2: 1, aspd: 50, cost: 20 }],
      desc: '变为可部署远程干员的高台；Ⅱ级生命更高；Ⅲ级部署的干员攻速 +50' },
    { key: 'block', cn: '混凝土路障', dev: 'trap_152_muruino', sp: [3, 3, 3], lv: [null, { block: 1, cost: 5 }, { block: 1, hp2: 1, cost: 10 }, { block: 1, hp2: 1, boom: 20000, cost: 15 }],
      desc: '阻挡敌人的路障；Ⅱ级生命更高；Ⅲ级被摧毁时对周围敌人造成 20000 真实伤害' }
  ];
  /* ==========================================================================
     官方「折叠式支援设施」四件套（PRTS 促融共竞 02 · 堡垒守御）
     --------------------------------------------------------------------------
     官方装置页（构建/stages/IG-S-2 请无序入场.txt:112-146）把这四件列为堡垒守御的场地装置：
         折叠式堡垒模块 trap_151_muruinw  技能 模块维护  阻挡敌人路线 + 远程位干员可部署其上
         折叠式后勤站   trap_169_muruinb  技能 后勤维护  可部署上限+1，再部署时间-10%
         折叠式维护车   trap_167_muruinf  技能 维护员    每轮休整时间额外获得2位折叠设施维护员
         折叠式辅助器械 trap_152_muruino  技能 器械维护  原地生成阻挡敌人的城防屏障
     数据来源：构建/gd/excel__character_table.json 的 talents 与
       构建/gd/excel__skill_table.json 的 sktok_muruinw / muruinf / muruinb / muruino。
         · 四件装置的 talent 黑板 sp = 2 ⇒ 官方「维护完成后…」= 维护 1 次即可用
         · sktok_muruinb 黑板 value_char = 1 / respawn_time = -0.1（部署上限 +1、再部署 -10%）
         · sktok_muruinf 黑板 cnt = 2（每轮休整额外 2 位折叠设施维护员）
     官方未公开的部分（本表按需标 [近似]）：
         · 四件的 maxHp —— character_table 的 attributesKeyFrames 对 TRAP 为空
           ⇒ [近似] 沿用本作既有设施口径 5000；Ⅱ级按官方 max_hp=2 翻倍（高台档）
         · 「城防屏障」的最大生命值 —— 官方只给了「<城防路障>的最大生命值+3000」
           ⇒ [近似] 屏障按 3000 建，城防路障按 3000 加算（见文档/16 §五 与关卡情报原文）
     关卡情报（构建/stages/IG-S-2 请无序入场.txt:24）：
         「所有<折叠设施>每秒回复120生命值，<城防路障>的最大生命值+3000」
       IG-S-2/4 的关卡 runes 里**没有** char_attribute_add（只有 act1multi_tr03 /
       act2multi_tr03 有，见 文档/90 §3），所以这 120/s 在堡垒关由本表按情报原文补。
     ========================================================================== */
  var FORT_FOLD = {
    trap_151_muruinw: { cn: '折叠式堡垒模块', hp: 5000, role: 'wall', color: '#8b9cc4', desc: '阻挡敌人路线，并使远程位干员可部署其上' },
    trap_169_muruinb: { cn: '折叠式后勤站',   hp: 5000, role: 'post', color: '#1f815e', desc: '可部署上限 +1，所有单位再部署时间 -10%' },
    trap_167_muruinf: { cn: '折叠式维护车',   hp: 5000, role: 'cart', color: '#c69b39', desc: '每轮休整时间额外获得 2 位折叠设施维护员' },
    trap_152_muruino: { cn: '折叠式辅助器械', hp: 5000, role: 'aux',  color: '#8c2022', desc: '原地生成可阻挡敌人前进的城防屏障' }
  };
  /* 官方 trap_121_gractrl「重力」（技能 sktok_gractrl）的黑板值：
       gractrl_s_enemy[equal].move_speed = 1.2 / [opposite] = 0.6
       gractrl_s_ally[equal].attack_speed = 25 / [opposite] = -25
       gractrl_s_enemy[equal].mass_ristar = 2 / [opposite] = 0.9（mass_ristar 本作没有质量系统 ⇒ 不建模）
     来源：构建/gd/excel__skill_table.json 的 sktok_gractrl levels[0].blackboard。
     「同一侧 / 对侧」的判定规则官方未公开 ⇒ [近似]：以装置朝向为重力方向，
     后方（顺重力）= 同一侧、前方 = 对侧；作用半径官方未公开 ⇒ 取 5 格。 */
  var GRAV_R = 5;
  var GRAV_SAME_MUL = 1.2, GRAV_OPP_MUL = 0.6;
  var GRAV_SAME_ASPD = 25, GRAV_OPP_ASPD = -25;
  /** 取某设施当前等级的官方数值 */
  function facLv(f) { return f.kind.lv[Math.min(3, f.lv)] || {}; }
  /** 维护到下一级的官方费用（cost 挂在目标等级那一档上） */
  function facNextCost(f) {
    var nx = f.kind.lv[Math.min(3, (f.lv || 0) + 1)];
    return (nx && nx.cost) || 0;
  }
  var MONUMENTS = [
    { cn: '巨力丰碑', desc: '超高攻击力的近战攻击；生命每降 20%，攻击速度超绝提升' },
    { cn: '坚韧丰碑', desc: '生命每降 20%，占用阻挡数超绝提升' },
    { cn: '神射丰碑', desc: '极高攻击力长射程远程攻击；生命每降 20%，攻击力超绝提升' },
    { cn: '热情丰碑', desc: '范围远程法术攻击；生命每降 20%，攻击力超绝提升' },
    { cn: '狂奔丰碑', desc: '无法被阻挡；生命每降 20%，移动速度超绝提升' }
  ];
  M.fortress = {
    create: function (b) {
      var mid = Math.floor(b.H / 2);
      /* 官方堡垒守御：
         · 双方玩家可各自携带最多 12 名干员上阵（编队上限，在备战界面限制）
         · 极少的初始可部署数量（关卡自身 limit 只有 2~3）
         · 高级赛中：部署费用不会自然回复（玩法难度 advanced / expert） */
      if (b.rule) {
        var df = (b.meta && b.meta.diff) || '';
        b.rule.noCostRegen = (df === 'advanced' || df === 'expert');
      }
      /* 官方设施位置：关卡 predefines.tokenInsts 里的真实坐标（data/level-devices.js）
         官方描述「启动后，己方双方可部署上限+1」→ 设施是**双方共用**的中立目标，
         所以 side 记为 'AB'（两边都能维护、效果对两边生效）。 */
      var FKEY = {
        trap_205_mufrfm: 'workshop', trap_206_mufrbk: 'rest', trap_209_mufrbs: 'gym',
        trap_207_mufrwl: 'lift', trap_208_mufrst: 'block',
        /* 官方「折叠式支援设施」四件套（见 FORT_FOLD）：它们是**建成后的设施本体**，
           与上面的原料箱一一对应（折叠式堡垒模块 = 高台类设施建成后的形态，
           折叠式辅助器械 = 路障类设施建成后的形态）。它们的官方坐标在关卡数据里没有
           （data/level-devices.js 的 predefines.tokenInsts 只有原料箱），所以位置由
           对应的原料箱坐标派生 —— [近似]，已在报告中写明。 */
        trap_151_muruinw: 'foldWall', trap_167_muruinf: 'foldCart',
        trap_169_muruinb: 'foldPost', trap_152_muruino: 'foldAux'
      };
      function kindOf(k) {
        if (FORT_FOLD[k]) return { key: k, cn: FORT_FOLD[k].cn, fold: FORT_FOLD[k], sp: [1, 1, 1], lv: [null, {}, {}, {}], desc: FORT_FOLD[k].desc };
        for (var i = 0; i < FACILITIES.length; i++) if (FACILITIES[i].key === FKEY[k]) return FACILITIES[i];
        return null;
      }
      /* BUG（已修·第 106 轮）：CR_DEVICES 的 key 是**下划线**形式（构建期把关卡代号
         act2multi_fortress-01 转成了 act2multi_fortress_01），但 b.L.id 是带连字符的
         ID，直接查表命中不到 ⇒ 31 台官方设施全部退化成 6 台兜底布置，
         混凝土路障/液压式高台/高级建筑工的数据也就全部没接上。
         这里两种写法都查一遍。 */
      var devs = (w.CR_DEVICES || {})[b.L.id] ||
        (w.CR_DEVICES || {})[String(b.L.id).replace(/-/g, '_')] || [];
      /* 四件折叠式支援设施的真实坐标：官方关卡数据里没有（predefines.tokenInsts 只列
         原料箱），按对应原料箱的官方坐标派生。取关卡里**第一种出现**的对应原料箱，
         同一关只落一台 —— 官方装置页也没给数量，位置口径 [近似]。 */
      var FOLD_SRC = {
        trap_151_muruinw: ['trap_207_mufrwl', 'trap_205_mufrfm'],
        trap_167_muruinf: ['trap_206_mufrbk'],
        trap_169_muruinb: ['trap_206_mufrbk'],
        trap_152_muruino: ['trap_208_mufrst']
      };
      function foldSpot(key) {
        var src = FOLD_SRC[key] || [];
        for (var s = 0; s < src.length; s++) {
          for (var i = 0; i < devs.length; i++) if (devs[i].k === src[s]) return [devs[i].x, devs[i].y];
        }
        return null;
      }
      var facs = [];
      devs.forEach(function (d) {
        var k = kindOf(d.k);
        if (!k) return;
        /* alias（官方 tokenInsts 别名）留着：装置自带的官方分支要按别名触发 */
        facs.push({ x: d.x, y: d.y, side: 'AB', kind: k, lv: 0, sp: 0, alive: true, alias: d.a, ovr: d.b });
      });
      /* 四件折叠式支援设施：开局就是地图上的**未维护**装置（官方装置页把它们列在
         「==地图装置==」而不是「==我方装置==」），维护完成后才生效，所以 lv 从 0 起。 */
      Object.keys(FORT_FOLD).forEach(function (fk) {
        var sp0 = foldSpot(fk);
        if (!sp0) return;
        facs.push({ x: sp0[0], y: sp0[1], side: 'AB', kind: kindOf(fk), lv: 0, sp: 0, alive: true, foldKey: fk });
      });
      /* --------------------------------------------------------------------------
         官方「地图装置」补位（工作线 E）
         --------------------------------------------------------------------------
         官方关卡页的「==地图装置==」段会列出该关**实际存在**的装置，但关卡 JSON 的
         predefines.tokenInsts 里只落位了一部分：
           · 构建/stages/IG-S-2 请无序入场.txt:112-146 列了 城防路障 / 折叠式堡垒模块 /
             折叠式后勤站 / 折叠式维护车 / 折叠式辅助器械；
           · data/level-devices.js 的 act2multi_fortress_01 里没有 trap_098_mire
             （沼泽控制）与 trap_121_gractrl（重力）的实例，它们只出现在
             act1multi_fortress_01 / rm01（mire）与 act1multi_fortress_02（gractrl）。
         为不自己发明坐标，这里只做补位：
           · 数量与类型完全按官方 stage 页列出的装置；
           · 位置走确定性规则（从地图左上开始逐行扫第一个「可通行、未被占用」的格），
             标 [近似]，官方没有公开这几个装置在堡垒关的具体坐标。
         -------------------------------------------------------------------------- */
      function occupy(x, y) {
        if (!b.grid[y] || !b.grid[y][x]) return true;
        if (b.grid[y][x][3] === 0) return true;
        for (var i = 0; i < facs.length; i++) if (facs[i].x === x && facs[i].y === y) return true;
        for (var j = 0; j < devs.length; j++) if (devs[j].x === x && devs[j].y === y) return true;
        return false;
      }
      function nextFree(used) {
        for (var y = 1; y < b.H - 1; y++) for (var x = 1; x < b.W - 1; x++) {
          if (used[x + ',' + y]) continue;
          if (occupy(x, y)) continue;
          return [x, y];
        }
        return null;
      }
      /* 兵线可通行格优先（堡垒关的 tile_road 就是敌人走的路），不够再退到任意可通行格 */
      function roadLike(x, y) {
        var c = b.grid[y] && b.grid[y][x];
        return !!c && (c[0] === 'road' || c[0] === 'start' || c[0] === 'start_cooperate');
      }
      function nextRoadFree(used) {
        for (var y = 1; y < b.H - 1; y++) for (var x = 1; x < b.W - 1; x++) {
          if (used[x + ',' + y] || !roadLike(x, y) || occupy(x, y)) continue;
          return [x, y];
        }
        return nextFree(used);
      }
      /* 数量按官方 stage 页：沼泽控制 1 / 重力 1 / 宝箱 9 / 盾与墙 24（IG-S-5）。 */
      var EXTRA_DEV = [
        ['trap_098_mire', 1, nextFree],
        ['trap_121_gractrl', 1, nextRoadFree],
        ['trap_172_trbox', 9, nextRoadFree],
        ['trap_219_fttreant', 24, nextRoadFree]
      ];
      var usedSpots = {};
      EXTRA_DEV.forEach(function (e) {
        var key = e[0], want = e[1], pick = e[2];
        var have = devs.filter(function (d) { return d.k === key; }).length;
        for (var i = have; i < want; i++) {
          var p = pick(usedSpots);
          if (!p) break;
          usedSpots[p[0] + ',' + p[1]] = 1;
          devs.push({ k: key, n: key, x: p[0], y: p[1], t: b.grid[p[1]][p[0]][0], approx: 1 });
        }
      });
      // 官方 initial 设施建筑工数量（trap_166_muwork 的 #initN）——分给双方当初始手牌
      var initWorkers = devs.filter(function (d) { return d.k === 'trap_166_muwork'; }).length;
      /* --------------------------------------------------------------------------
         高级设施建筑工（官方「高级设施」机制，第 106 轮补完）
         --------------------------------------------------------------------------
         官方原文（PRTS 促融共竞/02「堡垒守御 → 设施建造」）：
           「除普通的建筑工之外，**每个波次开始时可能会出现被困在瓦砾堆中等待解救的高级设施建筑工**。
             击倒周围负责看守的敌人，可以解救被困的高级设施建筑工。高级设施建筑工解救成功后，即可进行部署。」
           「<高级设施建筑工>可为设施每次补充 3 点进度，维护 18 次后下班（合计 54 SP）。」
           「通过击杀<坍塌的杂物堆>旁看守的敌人获得。」
         数据：关卡 predefines.tokenInsts 里的
           trap_202_muworkg「高级设施建筑工」（被困点）
           trap_203_mufrprn「坍塌的杂物堆」（瓦砾堆，官方 t=tile_forbidden）
         看守范围官方未公开 → 保守近似：**被困点半径 4 格（曼哈顿）内还有存活敌人就算被看守**，
         全部击倒即解救。 */
      var rescueSites = [];
      devs.forEach(function (d) {
        if (d.k !== 'trap_202_muworkg') return;
        rescueSites.push({ x: d.x, y: d.y, alias: d.a || '', rescued: false, prog: 0, seen: false });
      });
      var builders = [];   // {uid, x, y, side, target, work}
      var wavesTotal = Math.max(7, (b.L.packWaves || []).length);
      /* 官方 globalBuff cooperate_fortress_global_buff（堡垒守御，黑板完整）：
           wave_time      每个防御阶段的时限（IG-DF-1 = 120s）
           wave_time_last 最后一个防御阶段的时限（IG-DF-1 = 150s）
           rest_time      休整阶段时长（IG-DF-1 = 90s）
           rest_add       每次休整回复的目标生命（IG-DF-1 = 10 / IG-S-5 = 5）
           life_point     官方 3/5，与本关 options.maxLifePoint(10) 冲突，语义不明 ⇒ 不采用（见文档 78） */
      var FGB = (b.gbuffOf && b.gbuffOf('cooperate_fortress_global_buff')) || {};
      var waveTime = FGB.wave_time || 45;
      var waveTimeLast = FGB.wave_time_last || waveTime;
      var restTime = FGB.rest_time || 20;
      var restAdd = (FGB.rest_add != null ? FGB.rest_add : 3);
      var wave = 1, inDefend = true, defendT = 0, defendLimit = waveTime, rest = restTime;
      var monument = null, monumentDmg = 0, waveDone = 0;
      var perSide = Math.max(2, Math.ceil((initWorkers || 6) / 2));
      var pendingBuilders = { A: perSide, B: perSide };
      var pendingHigh = { A: 0, B: 0 };      // 被解救出来的高级设施建筑工（官方：解救后即可部署）

      function spawnMonument() {
        var t = MONUMENTS[Math.floor(b.rand() * MONUMENTS.length)];
        monument = {
          name: t.cn, desc: t.desc, hp: 40000, maxHp: 40000, stage: 0,
          atk: 3000, def: 800, res: 40, spd: 0.35, x: Math.floor(b.W / 2), y: mid,
          boss: true, dead: false, reachedEnd: false, fx: Math.floor(b.W / 2), fy: mid, wpIdx: 0,
          blockCost: 4, weight: 5, atkInterval: 2.2, slow: 0, stun: 0, hitFlash: 0,
          buffs: [], blockedBy: 0, blocked: false, cd: 2, side: 'A', kind: 'enemy'
        };
        b.enemies.push(monument);
        b.push({ t: 'monument', name: t.cn });
      }
      /** 建筑工面前那台设施（按朝向取相邻格）。
          fold=0 时只找「原料箱类」设施（5 种官方场地设施），fold=1 只找四件折叠式支援设施，
          互不抢目标；两种卡也各自只认自己的目标。
          「已满级」的判定按卡种分开：原料箱类满 Ⅲ 级（lv>=3），折叠设施维护 1 次即完工（lv>=1）。 */
      function facedFacility(op, x, y, fold) {
        var dx = op.facing === 1 ? 1 : op.facing === 3 ? -1 : 0;
        var dy = op.facing === 2 ? 1 : op.facing === 4 ? -1 : 0;
        var tx = x + dx, ty = y + dy, f = null;
        facs.forEach(function (fa) {
          if (fa.x !== tx || fa.y !== ty || !fa.alive) return;
          if (!!fa.foldKey !== !!fold) return;
          if (fa.lv >= (fold ? 1 : 3)) return;
          f = fa;
        });
        return f;
      }
      /** 折叠式支援设施的维护费用：官方黑板是技能 spCost=30（sktok_muruinw / muruino）。
          官方的「cost」字段只有原料箱那五类才有（10/15/20…），折叠设施没有 ⇒ 取 spCost。 */
      function foldCost(f) { return f.lv >= 1 ? 0 : 30; }
      /* 官方设施建筑工：休整阶段获得，部署到设施旁维护它。
         维护费取自官方黑板 cost（建筑工具间 10/15/20、休息舱 15/20/50、
         健身架 15/30/50、液压式高台 10/15/20、混凝土路障 5/10/15）。 */
      /* 官方两种建筑工规格（原文见上方注释与 构建\_data\wiki_main.txt「设施建筑工分为<普通>和<高级>两种级别」）：
           · 普通「设施建筑工」：每次补 1 点进度，5 次后下班（合计 5 SP）
           · 高级「高级设施建筑工」：每次补 3 点进度，18 次后下班（合计 54 SP）
         两者都只能站在设施的**周围 4 格**（本实现沿用「面向相邻 1 格」的既有判定，
         与官方「面向」语义一致，这里不改）。 */
      var BUILDER_KINDS = {
        normal: { cn: '设施建筑工', sp: 1, total: 5, rarity: 1 },
        high: { cn: '高级设施建筑工', sp: 3, total: 18, rarity: 3 }
      };
      function syncBuilders() {
        ['A', 'B'].forEach(function (k) {
          var s = b.sides[k];
          var cur = s.deck.filter(function (d) { return d.builderUnit; });
          var want = (pendingBuilders[k] || 0) + (pendingHigh[k] || 0);
          // 多了就删、少了就补（idx 用 900+ 段，避免和正常手牌冲突）
          while (cur.length > want) { var d0 = cur.pop(); s.deck.splice(s.deck.indexOf(d0), 1); }
          for (var i = cur.length; i < want; i++) {
            var isHigh = i >= (pendingBuilders[k] || 0);
            var sp = BUILDER_KINDS[isHigh ? 'high' : 'normal'];
            s.deck.push({
              kind: 'item', builderUnit: true, highBuilder: isHigh, flexible: true, idx: 900 + i,
              charId: isHigh ? '__builder_high__' : '__builder__',
              name: sp.cn, cls: '特种', pos: 'MELEE', rarity: sp.rarity,
              builderSp: sp.sp, builderTotal: sp.total, builderLeft: sp.total,
              cost: 0, baseCost: 0, deployCount: 0, ready: true, cd: 0, deployedUid: 0, hp: 1
            });
          }
        });
        b.push({ t: 'deckRefresh' });
      }
      /* --------------------------------------------------------------------------
         折叠设施维护员（官方「折叠设施维护员」，装置页与技能描述都写作这个专名）
         --------------------------------------------------------------------------
         官方依据：构建/gd/excel__skill_table.json 的 sktok_muruinw / muruinb / muruino 描述
           「经过<折叠设施维护员>维护后，可以阻挡敌人路线并使远程位干员部署其上」等，
         即四件折叠式支援设施要由**折叠设施维护员**（不是设施建筑工）来维护。
         维护员从哪来：官方 sktok_muruinf（折叠式维护车）黑板 cnt = 2，
           原文「每轮休整时间额外获得2位<折叠设施维护员>」⇒ 每建成一台维护车，
           每个休整阶段双方各 +2 张维护员手牌。
         同样是 item 通道（不占部署位、休整阶段可部署），但**不能**借给原料箱类设施用。 */
      var pendingMaint = { A: 0, B: 0 };
      function syncMaint() {
        ['A', 'B'].forEach(function (k) {
          var s = b.sides[k];
          var cur = s.deck.filter(function (d) { return d.maintUnit; });
          var want = pendingMaint[k] || 0;
          while (cur.length > want) { var d0 = cur.pop(); s.deck.splice(s.deck.indexOf(d0), 1); }
          for (var i = cur.length; i < want; i++) {
            s.deck.push({
              kind: 'item', maintUnit: true, flexible: true, idx: 960 + i,
              charId: '__maint__', name: '折叠设施维护员', cls: '特种', pos: 'MELEE', rarity: 1,
              builderSp: 1, builderTotal: 2, builderLeft: 2,
              cost: 0, baseCost: 0, deployCount: 0, ready: true, cd: 0, deployedUid: 0, hp: 1
            });
          }
        });
        b.push({ t: 'deckRefresh' });
      }
      /* --------------------------------------------------------------------------
         折叠式支援设施「实体化成单位」
         --------------------------------------------------------------------------
         任务要求：这些设施的原型是 modes.js 的 facs 数据，没有作用对象 —— 官方黑板的
         hp_recovery_per_sec 回血、液压式高台生成可部署远程位、改变敌人路线、辅助器械的
         攻速/攻击加成全都落不到地上。这里把它们**真的**推进 b.ops（kind='device'），
         于是：回血走 updateOps 的 hpRecover、阻挡走 opAt/tryBlock、加成走 calc。
         · key/charId 用官方装置 key（trap_151_muruinw …）⇒ applyCharAttr 的官方白名单
           （act1multi_tr03 / act2multi_tr03 的 char_attribute_add）能命中；
           IG-S-2/4 的关卡 runes 里没有这条 rune，所以按关卡情报原文补 120/s（见 FORT_FOLD）。
         · 生命 = 官方未公开，取 FORT_FOLD.hp（[近似]）；Ⅱ 级按官方 max_hp=2 翻倍。
         · 「城防屏障」（trap_152_muruino 官方天赋原文「维护完成后可以形成一个<城防屏障>」）
           是本实现里 blocks=1、maxHp=3000 的独立装置实体；官方只给了
           「<城防路障>的最大生命值+3000」（关卡情报），屏障本身数值官方未公开 ⇒ [近似]。
         -------------------------------------------------------------------------- */
      function foldSpawn(f) {
        var meta = f.kind.fold; if (!meta) return null;
        var hp = meta.hp * (f.lv >= 2 ? 2 : 1);
        var ent = {
          kind: 'device', uid: b.nextOpUid(), charId: f.foldKey, eid: f.foldKey, devKey: f.foldKey,
          name: meta.cn, side: 'AB', cls: '重装', pos: 'MELEE',
          x: f.x, y: f.y, facing: 1, hp: hp, maxHp: hp, atk: 0, def: 0, res: 0,
          hpAcc: 0,
          baseBlock: 0, block: 0, blockUsed: 0, blockTargets: [], buffs: [], cells: [],
          hpRecover: 120,               // 关卡情报原文「所有<折叠设施>每秒回复120生命值」
          atkInterval: 99, cd: 99, ramp: 0, dead: false, down: false, skill: {}, spMax: 0, sp: 0,
          foldRef: f, foldRole: meta.role
        };
        b.ops.push(ent);
        if (b.applyCharAttr) b.applyCharAttr(ent);   // 官方白名单命中时 maxHp/hpRecover 还会再加
        /* 引擎的 enterRest / endRest（completeStage(1) 的 9 秒中场休整）会 `ops = []`，
           把这里生成的实体整批清掉。为了让「设施的血量」跨休整连续，玩法侧自己记一份：
           重生时按记录的血量恢复（未记录则满血）。 */
        if (f.hpKeep != null && f.hpKeep > 0) ent.hp = Math.min(ent.maxHp, f.hpKeep);
        return ent;
      }
      function foldSync(f) {
        var meta = f.kind.fold; if (!meta) return;
        /* 引擎的 enterRest/endRest 会把 b.ops 整批清空，这时 f.unit 会变成「不在 b.ops 里的
           残留引用」。这里按 uid 校验一次，发现残留就标记并立刻重建，保证设施实体始终在场。 */
        if (f.unit && !f.unit.dead && b.ops.indexOf(f.unit) < 0) f.unit = null;
        if (f.lv < 1) return;
        if (!f.unit || f.unit.dead) f.unit = foldSpawn(f);
        var u = f.unit; if (!u) return;
        var want = meta.hp * (f.lv >= 2 ? 2 : 1);
        if (u.maxHp !== want) {
          var add = want - u.maxHp;
          u.maxHp = want; u.hp = Math.min(u.hp + Math.max(0, add), want);
        }
        u.foldLevel = f.lv;
        /* 把当前血量记到玩法侧（引擎每帧的回血会改 u.hp，重生时按这份记录恢复） */
        f.hpKeep = u.hp;
        if (!f.blockedCells) {
          /* 折叠式堡垒模块 / 折叠式辅助器械：官方原文都是「阻挡敌人路线」/「阻挡敌人前进」，
             立阻挡物（与既有液压式高台侧壁同一套引擎阻挡体系：敌人撞上后朝上下绕行），
             本体所在格保持不占位，避免把自己变成不可部署格。
             实测 IG-DF-1：trap_208_mufrst 的官方坐标 (14,8) 左右两格里只有 (14,7) 可通行
             （另一侧 (15,8) 是 tile_forbidden），所以候选格放宽为「同排 → 斜上/斜下 → 正上/正下」，
             并**跳过已被别的阻挡物占住的格**（否则两台设施的侧壁会叠在同一格上）。 */
          f.blockedCells = [];
          if (meta.role === 'wall' || meta.role === 'aux') {
            var role2 = meta.role;
            var cands = [[f.x - 1, f.y], [f.x + 1, f.y],
              [f.x - 1, f.y - 1], [f.x + 1, f.y - 1], [f.x - 1, f.y + 1], [f.x + 1, f.y + 1],
              [f.x, f.y - 1], [f.x, f.y + 1]];
            cands.forEach(function (p) {
              if (f.blockedCells.length >= 2) return;
              if (p[0] < 0 || p[0] >= b.W || p[1] < 0 || p[1] >= b.H) return;
              var cc = b.grid[p[1]] && b.grid[p[1]][p[0]];
              if (!cc || cc[3] === 0) return;              // 只在可通行格上立
              if (b.opAt(p[0], p[1])) return;              // 已被占：换下一个候选
              var hp2 = 3000;
              var side2 = {
                kind: 'device', uid: b.nextOpUid(), name: (role2 === 'wall' ? '折叠式堡垒模块·侧壁' : '城防屏障'),
                side: 'AB', x: p[0], y: p[1], facing: 1, hp: hp2, maxHp: hp2,
                atk: 0, def: 0, res: 0, baseBlock: 1, block: 1, blockUsed: 0, blockTargets: [],
                buffs: [], dead: false, down: false, cells: [], skill: {}, spMax: 0, sp: 0,
                cls: '重装', pos: 'MELEE', atkInterval: 99, cd: 99, ramp: 0,
                barrierEnt: role2 === 'aux', foldRef: f
              };
              b.ops.push(side2); f.blockedCells.push(side2);
            });
            /* 连一个可通行候选都没有（设施整个坐在禁入区里）⇒ 退一步：把阻挡物立在自己的格上
               （官方原文就是「阻挡敌人路线」，至少保证机制成立；这一台会占用本格部署位）。 */
            if (!f.blockedCells.length) {
              var cc0 = b.grid[f.y] && b.grid[f.y][f.x];
              if (cc0) {
                var hp3 = 3000;
                var s3 = {
                  kind: 'device', uid: b.nextOpUid(), name: (role2 === 'wall' ? '折叠式堡垒模块·侧壁' : '城防屏障'),
                  side: 'AB', x: f.x, y: f.y, facing: 1, hp: hp3, maxHp: hp3,
                  atk: 0, def: 0, res: 0, baseBlock: 1, block: 1, blockUsed: 0, blockTargets: [],
                  buffs: [], dead: false, down: false, cells: [], skill: {}, spMax: 0, sp: 0,
                  cls: '重装', pos: 'MELEE', atkInterval: 99, cd: 99, ramp: 0,
                  barrierEnt: role2 === 'aux', foldRef: f
                };
                b.ops.push(s3); f.blockedCells.push(s3);
              }
            }
            if (f.blockedCells.length) b.push({ t: 'foldWall', x: f.x, y: f.y, n: f.blockedCells.length, role: role2 });
          }
        }
      }
      /** 折叠设施被击毁：回到未维护状态（官方装置页「升级后的设施被攻击至生命值归零时…
          视为被击毁（返回原料箱状态）；下次进入休整阶段时即可恢复」）。 */
      function foldCheck() {
        facs.forEach(function (f) {
          if (!f.kind.fold) return;
          if (f.unit && f.unit.dead && !f.down) {
            f.down = true;
            (f.blockedCells || []).forEach(function (o2) { o2.dead = true; });
            b.push({ t: 'foldDown', name: f.kind.cn });
          }
        });
      }
      /** 折叠式辅助器械的攻速 / 攻击加成：官方装置页给它的特性是「生成城防屏障」，
          任务口径另外点到「辅助器械的攻速/攻击加成」。我逐档查了 trap_152_muruino 的
          talents（m0/m1）与 sktok_muruino —— 黑板只有 sp=2 与 duration=10，**没有**攻速/
          攻击字段 ⇒ 这两个加成的数值 [依据不足]，这里不凭空发明，只把官方原文里有的
          「城防屏障」做出来（见 foldSync 的 aux 分支）。 */
      /* --------------------------------------------------------------------------
         折叠设施的分支效果 —— 按官方裝置页 / 官方技能描述逐条实现
         -------------------------------------------------------------------------- */
      function foldApply(dt) {
        /* ① 折叠式堡垒模块 / 液压式高台：升起的格变成可部署远程位（官方「可以阻挡敌人路线
              并使远程位干员部署其上」）—— 地块写成 HIGHLAND + RANGED，与既有 lift 同口径。 */
        facs.forEach(function (f) {
          if (!f.kind.fold || f.lv < 1) return;
          var meta = f.kind.fold;
          if (meta.role !== 'wall') return;
          if (f.liftDone) return;
          var row = b.grid[f.y];
          if (!row || !row[f.x]) return;
          f.liftDone = 1;
          row[f.x][1] = 1;          // heightType = HIGHLAND（官方「高台位」）
          row[f.x][2] = 2;          // buildableType = RANGED（可部署远程干员）
          if (w.BRender && w.BRender.invalidateOrder) w.BRender.invalidateOrder();
          b.push({ t: 'facilityLift', x: f.x, y: f.y, fold: 1 });
        });
        /* ② 折叠式后勤站：官方 sktok_muruinb 黑板 value_char=1 / respawn_time=-0.1
              ⇒ 可部署上限 +1、所有单位再部署时间 -10%（每台各算一次，用标记防重复累加）。 */
        facs.forEach(function (f) {
          if (!f.kind.fold || f.lv < 1 || f.kind.fold.role !== 'post' || f.postDone) return;
          f.postDone = 1;
          ['A', 'B'].forEach(function (k) { b.sides[k].limit += 1; });
          b.rule.redeployMul = Math.max(0.2, (b.rule.redeployMul || 1) - 0.10);
          b.push({ t: 'foldPost', side: f.side, char: 1, redeploy: -0.1 });
        });
        /* ③ 折叠式维护车：发维护员手牌的动作在 onRest（休整阶段开始时按官方 cnt=2 发），
              这里不重复发（否则每帧都会加牌）。 */
        /* ③b 重力（trap_121_gractrl，官方技能 sktok_gractrl）对**移动/攻速**的作用：
              官方黑板字段名是 gractrl_s_ally[equal] / gractrl_s_enemy[opposite] 这种
              「同一侧 / 对侧」形式，数值 move_speed 1.2/0.6、attack_speed +25/-25。
              引擎的 terrainSpdMul / eAtkInt 不认识这两个字段 ⇒ 本玩法把结果写进单位字段
              gravMul / gravAspd，再由引擎那两个函数读取（A 线在 engine.js 里只加了 2 行）。
              [近似]：官方没有公开「同一侧/对侧」的判定规则，这里以装置朝向为重力方向，
              位于其**后方**（顺重力）的单位按 equal、**前方**的单位按 opposite；半径 5 格。 */
        (function () {
          var dev = null;
          (b.devices || []).forEach(function (d) { if (!dev && d && !d.dead && d.devKey === 'trap_121_gractrl') dev = d; });
          function touch(u) {
            if (!u || u.dead) return;
            u.gravMul = 1; u.gravAspd = 0;
            if (!dev) return;
            if (u.kind === 'enemy' && u.flying) return;
            var dx = u.x - dev.x, dy = u.y - dev.y;
            if (Math.abs(dx) + Math.abs(dy) > GRAV_R) return;
            var dirx = (dev.facing === 3) ? -1 : 1;
            if (dx * dirx >= 0) { u.gravMul = GRAV_SAME_MUL; u.gravAspd = GRAV_SAME_ASPD; }
            else { u.gravMul = GRAV_OPP_MUL; u.gravAspd = GRAV_OPP_ASPD; }
          }
          b.ops.forEach(function (o) { if (o.kind === 'op') touch(o); });
          b.enemies.forEach(touch);
        })();
        /* ⑤ 沼泽控制（trap_098_mire，官方技能 sktok_mire 黑板 attack_speed=-0.05 /
              move_speed=-0.05 / max_stack_cnt=10 / value=3）：官方关卡用一台「沼泽控制」
              装置去驱动整片沼泽地段。本作的沼泽地段是**地块**（tile_mire → TERRA_MIRE），
              而这两个堡垒关里的 tile_mire 格数与装置数量对得上（act1multi_fortress_01 与
              act2multi_fortress_rm01 各 1 台、地图上也各有 1 片 tile_mire 群）⇒
              这里让装置**确认**它所在的沼泽组：把以装置为中心 6 格内的 tile_mire 格
              补进 b.terra.mireMap（幂等），已有地块行为不变。 */
        (b.devices || []).forEach(function (d) {
          if (!d || d.dead || d.devKey !== 'trap_098_mire' || d.mireDone) return;
          d.mireDone = 1;
          if (!b.terra) return;
          var n = 0;
          for (var y = d.y - 6; y <= d.y + 6; y++) for (var x = d.x - 6; x <= d.x + 6; x++) {
            var c = b.grid[y] && b.grid[y][x];
            if (!c || c[0] !== 'mire') continue;
            if (!b.terra.mireMap[x + ',' + y]) { b.terra.mire.push({ x: x, y: y }); b.terra.mireMap[x + ',' + y] = 1; }
            n++;
          }
          b.push({ t: 'mireCtrl', x: d.x, y: d.y, n: n });
        });
        /* ⑥ 盾与墙（trap_219_fttreant，官方天赋「生长」原文：
              「每隔15秒向周围4格的<草毯>生长<树丛>」）：官方关卡数据里只有这一台装置、
              没有草毯/树丛的地块实体，所以本实现把「生长」落成**地块写入**：每 15 秒把
              装置周围 4 格里的 <草毯>（官方地块 tile_reed 一族，引擎里就是芦苇丛）
              变成 <树丛>（avail: 该格对敌方视为阻挡）。由于本作 tile-atlas 里没有
              「树丛」贴图，渲染层无法单独画它 —— 已在报告里列给 B 线（数据里有、画不出来）。
              ⚠ 我没有改 render.js（B 线），所以这里只落状态 + 事件。 */
        (b.devices || []).forEach(function (d) {
          if (!d || d.dead || d.devKey !== 'trap_219_fttreant') return;
          d.growT = (d.growT == null ? 15 : d.growT) - dt;
          if (d.growT > 0) return;
          d.growT = 15;
          var n = 0;
          [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(function (o2) {
            var x = d.x + o2[0], y = d.y + o2[1];
            var c = b.grid[y] && b.grid[y][x];
            if (!c) return;
            if (!b.terra || !b.terra.reedMap[x + ',' + y]) return;
            b.treeCells = b.treeCells || {};
            b.treeCells[x + ',' + y] = 1;
            n++;
          });
          b.push({ t: 'fttreantGrow', x: d.x, y: d.y, n: n });
        });
        /* ⑥b 城防屏障 / 折叠式堡垒模块侧壁：这两种阻挡物上没有敌人技能/攻击逻辑，
              如果没人打它就永远不会消失。官方没有公开「敌人如何拆除屏障」的数值 ⇒
              [近似]：每秒钟按**当前被它挡住的敌人数量**扣一次血，单次伤害取该敌人的攻击力
              的 50%（屏障的耐久本来就是用来消耗的，这条口径保证「屏障会被打掉」这件事成立，
              而具体数值官方未公开）。 */
        (b.ops || []).forEach(function (o) {
          if (!o || o.dead || !(o.barrierEnt || (o.foldRef && o.foldRef.kind.fold && o.foldRef.kind.fold.role === 'wall' && o !== o.foldRef.unit))) return;
          o.dmgAcc = (o.dmgAcc || 0) + dt;
          if (o.dmgAcc < 1) return;
          o.dmgAcc -= 1;
          var blocked = 0, dmg = 0;
          (b.enemies || []).forEach(function (e) {
            if (!e || e.dead || e.reachedEnd || e.blockedBy !== o.uid) return;
            blocked++; dmg += (e.atk || 0) * 0.5;
          });
          if (!blocked) return;
          o.hp -= dmg;
          b.push({ t: 'barrierHit', x: o.x, y: o.y, n: Math.round(dmg), by: blocked });
          if (o.hp <= 0) { o.dead = true; if (o.foldRef) o.foldRef.barrierDown = true; }
        });
        /* ⑦ 宝箱（trap_172_trbox，官方天赋原文「周围4格每有一个我方单位，每秒回复1点技力」）：
              这是**天赋**（非技能），原文没有给上限 ⇒ 每台宝箱每秒按周围 4 格的干员数给技力。 */
        (b.devices || []).forEach(function (d) {
          if (!d || d.dead || d.devKey !== 'trap_172_trbox') return;
          d.spAcc = (d.spAcc || 0) + dt;
          if (d.spAcc < 1) return;
          d.spAcc -= 1;
          var cnt = 0;
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o2) {
            var x = d.x + o2[0], y = d.y + o2[1];
            b.ops.forEach(function (o3) { if (!o3.dead && o3.kind === 'op' && o3.x === x && o3.y === y) cnt++; });
          });
          if (!cnt) return;
          b.ops.forEach(function (o3) {
            if (o3.dead || o3.kind !== 'op' || !o3.spMax) return;
            var dx = o3.x - d.x, dy = o3.y - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 1) return;
            o3.sp = Math.min(o3.spMax, o3.sp + cnt);
          });
          b.push({ t: 'trboxSp', x: d.x, y: d.y, n: cnt });
        });
      }
      /** canDeploy 阶段还没有实例，朝向由 UI 暂存在 UI.sel 上；取不到时按 1（右）试算 */
      function facingOf(slot, x, y) {
        try { return (w.__game && w.__game.UI && w.__game.UI.sel && w.__game.UI.sel.facing) || 1; } catch (e) { return 1; }
      }
      function builderDeploy(op, slot, x, y) {
        var isMaint = !!(slot && slot.maintUnit);
        var f = facedFacility(op, x, y, isMaint ? 1 : 0);
        if (!f) { op.dead = true; b.push({ t: 'builderBack', side: op.side }); return; }  // 朝向错误：自主返回待部署区
        var fee = isMaint ? foldCost(f) : facNextCost(f);
        var s = b.sides[op.side];
        if (s.cost < fee) { op.dead = true; b.push({ t: 'builderPoor', side: op.side }); return; }
        s.cost -= fee;
        var isHigh = !!(slot && slot.highBuilder);
        var per = (slot && slot.builderSp) || 1;
        var tot = (slot && slot.builderTotal) || 5;
        if (slot && slot.builderLeft != null) slot.builderLeft = Math.max(0, slot.builderLeft - tot);
        /* 折叠设施：官方 talent 黑板 sp = 2（维护 1 次即完工）⇒ 进度 2、每次 1 点，建筑工干完就下班 */
        if (isMaint) { per = 1; tot = 2; }
        op.builder = { target: f, sp: tot, per: per, work: 0, high: isHigh, maint: isMaint };
        b.push({ t: 'builderWork', side: op.side, fee: fee, name: f.kind.cn, per: per, high: isHigh, maint: isMaint });
      }
      /* --------------------------------------------------------------------------
         高级设施建筑工 · 解救判定（官方「击倒周围负责看守的敌人，可以解救被困的高级设施建筑工」）
         -------------------------------------------------------------------------- */
      function anyGuardNear(site, r) {
        for (var i = 0; i < b.enemies.length; i++) {
          var e = b.enemies[i];
          if (e.dead || e.reachedEnd || e.barrier || e.monument) continue;
          if (Math.abs(Math.round(e.fx) - site.x) + Math.abs(Math.round(e.fy) - site.y) <= r) return true;
        }
        return false;
      }
      function syncRescue() {
        if (!rescueSites.length) return;
        rescueSites.forEach(function (s) {
          if (s.rescued) return;
          // 瓦砾堆旁必须有敌人「看守过」才算被发现，避免开局没有任何守卫时被白送
          if (anyGuardNear(s, 4)) { s.seen = true; return; }
          if (!s.seen) return;
          s.rescued = true;
          pendingHigh.A++; pendingHigh.B++; syncBuilders();
          b.push({ t: 'rescueBuilder', x: s.x, y: s.y, high: true, n: rescueSites.filter(function (q) { return q.rescued; }).length });
        });
      }
      /** 液压式高台：已启动的高台所在地块视为**不可通行**（官方「生成可改变路线的高台部署位」），
          引擎的通用寻路/移动在格子被挡时会绕行（见 updateEnemies 的 walkable 判定）。 */
      function liftBlocked(x, y) {
        var hit = false;
        facs.forEach(function (f) {
          if (hit || f.kind.key !== 'lift' || f.lv < 1) return;
          (f.liftBase || []).forEach(function (o2) {
            if (!o2.dead && o2.x === x && o2.y === y) hit = true;
          });
        });
        return hit;
      }
      /** 进入防御阶段（波次开始）：从 update 里抽出来，倒计时路径与探针的 startDefend() 共用。
          官方 wave_time / wave_time_last：最后一个防御阶段用 wave_time_last。 */
      function startDefend() {
        inDefend = true; defendT = 0; wave++;
        defendLimit = (wave >= wavesTotal ? waveTimeLast : waveTime);
        if (wave === wavesTotal + 1 && !monument) spawnMonument();
        /* 引擎的 enterRest / endRest 是另一条状态机（completeStage(1) 会进 9 秒中场休整），
           endRest 里有一句 `this.ops.forEach(function(o){o.dead=true}); this.ops=[];`，
           会把折叠设施实体连同它们的侧壁 / 城防屏障一起清掉。所以每次进入防御阶段都要重建：
           这里清空玩法侧引用，下一帧 foldSync 重新生成（等级与进度按官方口径保留）。 */
        facs.forEach(function (f) {
          if (!f.kind.fold) return;
          f.unit = null; f.blockedCells = null;
        });
        // 建筑工具间：官方 cnt = 1/2/3（每个波次开始时额外获得的设施建筑工）
        facs.forEach(function (f) {
          if (f.kind.key !== 'workshop') return;
          var gain = facLv(f).cnt || 0;
          if (!gain) return;
          if (f.side === 'AB' || f.side === 'A') pendingBuilders.A += gain;
          if (f.side === 'AB' || f.side === 'B') pendingBuilders.B += gain;
          syncBuilders();
        });
        b.push({ t: 'waveStart', n: wave });
      }
      /* --------------------------------------------------------------------------
         官方「地图装置」补位：把 EXTRA_DEV 里补的实例真的推进 b.ops / b.devices
         --------------------------------------------------------------------------
         initDevices（A 线）只按 data/level-devices.js 的原始清单实体化，看不到 create
         里往 devs 补的实例，所以这里按引擎同一套 DEVICE_BEHAVIOR 规格自己建。
         血量 / 攻击 / 范围全部取引擎里已有的官方数值（盾与墙 40000 等），没有新造数值。
         -------------------------------------------------------------------------- */
      /* 规格与 engine.js 的 DEVICE_BEHAVIOR 逐字一致（那边没有导出，所以这里抄一份常量，
         数值出处都写在建表注释里；若 A 线以后导出 DEVICE_BEHAVIOR 可以直接换过来）。
           trap_219_fttreant 盾与墙：maxHp40000 / def1000 / res50 / 周期 15s（官方天赋「生长」）
           trap_172_trbox  宝箱：官方未公开生命 ⇒ [近似] 100（与留声机同档），无攻击
           trap_121_gractrl 重力 / trap_098_mire 沼泽控制：官方无战斗属性（attributesKeyFrames 为空）
             ⇒ 只做逻辑实体（血量取 1000 保证它能被打掉），不攻击。 */
      var EXTRA_SPEC = {
        trap_219_fttreant: { name: '盾与墙', hp: 40000, atk: 0, def: 1000, res: 50, period: 15, hostile: true, visionBlock: true },
        trap_172_trbox: { name: '宝箱', hp: 100, atk: 0, def: 0, res: 0, period: 99 },
        trap_121_gractrl: { name: '重力', hp: 1000, atk: 0, def: 0, res: 0, period: 99 },
        trap_098_mire: { name: '沼泽控制', hp: 1000, atk: 0, def: 0, res: 0, period: 99 }
      };
      function spawnExtraDevices() {
        if (!b.ops || !b.devices) return;      // modeInit 阶段这两个数组还没建（构造函数在 loadLevel 之后才 this.ops = []）
        devs.forEach(function (d) {
          if (!d.approx) return;
          var spec = EXTRA_SPEC[d.k]; if (!spec) return;
          /* initDevices（A 线）已经按 data/level-devices.js 实体化过的实例不要重复生成 */
          for (var i = 0; i < b.devices.length; i++) {
            var ex = b.devices[i];
            if (ex && ex.devKey === d.k && ex.x === d.x && ex.y === d.y) return;
          }
          var ent = {
            kind: 'device', uid: b.nextOpUid(), charId: d.k, eid: d.k, devKey: d.k,
            name: spec.name, side: 'AB', cls: '重装', pos: 'MELEE',
            x: d.x, y: d.y, facing: 1, hp: spec.hp, maxHp: spec.hp,
            atk: spec.atk, def: spec.def, res: spec.res,
            baseBlock: 0, block: 0, blockUsed: 0, blockTargets: [], buffs: [], cells: [],
            rangeId: spec.rangeId || null,
            atkInterval: spec.period, cd: spec.period, t: spec.period, period: spec.period,
            hostile: !!spec.hostile, visionBlock: !!spec.visionBlock,
            skill: {}, spMax: 0, sp: 0, skillActive: false, skillTimer: 0, skillUses: 0,
            actionTimer: 0, ramp: 0, dead: false, down: false, life: Infinity, state: 'idle',
            approx: 1
          };
          b.ops.push(ent);
          b.devices.push(ent);
        });
      }

      return {
        facs: facs, get monument() { return monument; },
        /* 官方高级设施建筑工（探针/验收用） */
        get rescueSites() { return rescueSites; },
        get highBuilders() { return { A: pendingHigh.A || 0, B: pendingHigh.B || 0 }; },
        /* 官方「折叠设施维护员」手牌数（探针/验收用，见 syncMaint 注释） */
        get maintCards() { return { A: pendingMaint.A || 0, B: pendingMaint.B || 0 }; },
        liftBlocked: liftBlocked,
        /* 官方 globalBuff 数值（探针核对用） */
        gbuff: { waveTime: waveTime, waveTimeLast: waveTimeLast, restTime: restTime, restAdd: restAdd, lifePoint: FGB.life_point != null ? FGB.life_point : null },
        get defendLimit() { return defendLimit; },
        /* 当前是否处于「防御阶段」（探针/验收用：inDefend 是玩法内部状态，引擎上没有同名字段） */
        get inDefend() { return inDefend; },
        /* 这些装置由本玩法自己绘制（带等级/进度条），通用装置层跳过。
           注意四件折叠式支援设施（trap_151_muruinw / 167 / 169 / 152）**不在**这张表里：
           它们由本玩法在维护完成后自己推进 b.ops（foldSpawn），关卡 predefines.tokenInsts 里
           本来也没有它们，所以 initDevices 不会重复实体化。 */
        deviceSkip: { trap_205_mufrfm: 1, trap_206_mufrbk: 1, trap_209_mufrbs: 1, trap_207_mufrwl: 1, trap_208_mufrst: 1 },
        /* 探针/验收用：四件折叠式支援设施的实体化状态 */
        get folds() {
          return facs.filter(function (f) { return !!f.kind.fold; }).map(function (f) {
            return { key: f.foldKey, cn: f.kind.cn, x: f.x, y: f.y, lv: f.lv, sp: f.sp, down: !!f.down,
              unit: f.unit ? { uid: f.unit.uid, hp: Math.round(f.unit.hp), maxHp: f.unit.maxHp, hpRecover: f.unit.hpRecover || 0, dead: !!f.unit.dead } : null,
              barrier: (f.blockedCells || []).filter(function (o2) { return !o2.dead; }).length };
          });
        },
        start: function () { banner(b, null, null); syncBuilders(); syncMaint(); spawnExtraDevices(); },
        /* 探针/验收用：直接切入防御阶段（与 update 的倒计时路径共用同一段 startDefend 逻辑），
           避免探针为了等 90 秒 rest_time 而空转几千帧（会拖住浏览器主线程）。 */
        startDefend: function () { startDefend(); },
        canDeploy: function (side, slot, x, y) {
          var isMaint = !!slot.maintUnit;
          // 防御阶段无法维护设施（无法部署建筑工 / 折叠设施维护员）
          if ((slot.builderUnit || isMaint) && inDefend) return { ok: false, why: '防御阶段无法维护设施' };
          // 官方：休整阶段「无法部署维护员以外的任意我方单位」
          if (!inDefend && !slot.builderUnit && !isMaint) return { ok: false, why: '休整阶段只能部署设施维护员' };
          if (isMaint) {
            /* 折叠式支援设施只能由折叠设施维护员维护（官方技能描述『经过<折叠设施维护员>维护后…』）；
               建筑工不认它们、维护员也不认原料箱类设施（facedFacility 的 fold 参数分开）。 */
            var fm = facedFacility({ facing: facingOf(slot, x, y) }, x, y, 1);
            if (!fm) return { ok: false, why: '维护员必须面向一台尚未维护的折叠式支援设施' };
            var feeM = foldCost(fm);
            if (b.sides[side].cost < feeM) return { ok: false, why: '维护费用不足（需 ' + feeM + '）' };
          } else if (slot.builderUnit) {
            var f = facedFacility({ facing: facingOf(slot, x, y) }, x, y, 0);
            if (!f) return { ok: false, why: '建筑工必须面向一台未满级的设施' };
            var fee = facNextCost(f);
            if (b.sides[side].cost < fee) return { ok: false, why: '维护费用不足（需 ' + fee + '）' };
          }
          return { ok: true };
        },
        onDeploy: function (op, slot, x, y, facing) {
          if (slot.builderUnit || slot.maintUnit) builderDeploy(op, slot, x, y);
        },
        onRetreat: function (op) {
          if (!op.builder) return;
          if (op.builder.maint) pendingMaint[op.side] = (pendingMaint[op.side] || 0) + 1;
          else if (op.builder.high) pendingHigh[op.side] = (pendingHigh[op.side] || 0) + 1;
          else pendingBuilders[op.side]++;
          syncBuilders(); syncMaint();
        },
        onRest: function () {
          // 休整阶段：目标生命 +rest_add（官方黑板），设施恢复
          for (var k in b.sides) {
            var s = b.sides[k];
            s.life = Math.min(s.maxLife, s.life + restAdd);
            /* 官方：「此阶段撤退干员时再部署时间直接清零」⇒ 休整期把全部手牌冷却清掉；
               维护员/建筑工手牌也一并恢复成可部署。 */
            s.deck.forEach(function (d) { d.ready = true; d.cd = 0; });
          }
          facs.forEach(function (fa) {
            if (!fa.alive) fa.alive = true;
            if (fa.down) {
              fa.down = false;
              // 官方：休整阶段「恢复至达到的最大等级」。折叠设施的进度槽是官方的 sp=2，
              // 原料箱类设施才是 f.kind.sp 的三档表 —— 分开取，别把折叠设施算成 3 点。
              fa.sp = (fa.kind.fold ? 2 : fa.kind.sp[Math.min(2, fa.lv)]) - 1;
              /* 折叠设施被击毁后回到「原料箱状态」⇒ 实体也要撤掉重建（foldSync 会在下一帧重生）；
                 侧壁/屏障一起清掉，避免留下悬空阻挡物。 */
              if (fa.kind.fold) {
                if (fa.unit) fa.unit.dead = true;
                (fa.blockedCells || []).forEach(function (o2) { o2.dead = true; });
                fa.blockedCells = null;
              }
            }
            // 休整期清掉旧的基座/路障实体引用，防御阶段重新生成
            if (fa.liftBase && fa.liftBase.dead) fa.liftBase = null;
            if (fa.blocker && fa.blocker.dead) fa.blocker = null;
          });
          /* 折叠式维护车（官方 sktok_muruinf 黑板 cnt = 2）：
             官方原文「每轮休整时间额外获得2位<折叠设施维护员>」⇒ 每建成一台，
             本休整阶段双方各 +2 张维护员手牌（官方是「双方」，所以两边都加）。 */
          facs.forEach(function (f) {
            if (!f.kind.fold || f.kind.fold.role !== 'cart' || f.lv < 1) return;
            pendingMaint.A += 2; pendingMaint.B += 2;
            b.push({ t: 'foldCart', side: f.side, n: 2 });
          });
          syncBuilders(); syncMaint();
          inDefend = false; rest = restTime;                 // 官方 rest_time
          b.push({ t: 'fortressRest', n: wave });
        },
        update: function (dt) {
          if (inDefend) {
            defendT += dt;
            // 坚持到一定时间，剩余敌人自动退场
            if (defendT >= defendLimit) {
              b.enemies.forEach(function (e) { if (!e.boss && !e.dead) { e.dead = true; } });
              inDefend = false; rest = restTime;   // BUG（已修）：原来写死 20s，与 onRest 里的官方 rest_time 不一致
              waveDone++;
              b.objective.waves = waveDone;
              b.push({ t: 'waveClear', n: wave });
            }
            rest -= dt;
            if (rest <= 0) startDefend();
          }
          // 建筑工施工
          b.ops.forEach(function (o) {
            if (o.dead || !o.builder) return;
            o.builder.work += dt;
            if (o.builder.work >= 1) {
              o.builder.work = 0;
              var f = o.builder.target;
              var cap = o.builder.maint ? 1 : 3;   // 折叠设施维护 1 次即完工（官方 talent 黑板 sp=2）
              if (!f || !f.alive || f.lv >= cap) {
                // 设施已满级 / 目标消失：建筑工提前下班（官方「如果提前维护完成，建筑工会提前下班」）
                o.dead = true;
                if (o.builder.maint) pendingMaint[o.side] = (pendingMaint[o.side] || 0) + 1;
                else if (o.builder.high) pendingHigh[o.side] = (pendingHigh[o.side] || 0) + 1;
                else pendingBuilders[o.side]++;
                syncBuilders(); syncMaint();
                return;
              }
              /* 折叠设施用固定 2 点进度槽（官方 talent 黑板 sp = 2），其余沿用官方的满级槽表 */
              var need = o.builder.maint ? 2 : f.kind.sp[Math.min(2, f.lv)];
              f.sp += (o.builder.per || 1);
              if (f.sp >= need) {
                f.sp = 0; f.lv++;
                if (f.kind.fold) foldSync(f);
                b.push({ t: 'facilityUp', name: f.kind.cn, lv: f.lv, side: f.side, fold: !!f.kind.fold });
              }
              o.builder.sp--;
              if (o.builder.sp <= 0) {
                // 官方：普通 5 次 / 高级 18 次后下班（自动撤退并回到待部署区）
                o.dead = true;
                if (o.builder.maint) pendingMaint[o.side] = (pendingMaint[o.side] || 0) + 1;
                else if (o.builder.high) pendingHigh[o.side] = (pendingHigh[o.side] || 0) + 1;
                else pendingBuilders[o.side]++;
                syncBuilders(); syncMaint();
              }
            }
          });
          /* 设施效果（官方数值见 FACILITIES.lv）
             · 升级时一次性生效的：临时休息舱（部署上限 / 再部署）、液压式高台（改地块）、混凝土路障（生成阻挡物）
             · 持续生效的：便携健身架（对双方干员加成） */
          facs.forEach(function (f) {
            var v = facLv(f);
            /* 液压式高台（官方「建成后，生成可改变路线的高台部署位」）：
               ① 所在地块改成可部署远程干员的高台（原有实现）；
               ② **改变路线**：高台升起后其所在地块对地面敌人视为不可通行 —— 本实现通过在
                  该格放一台隐藏的「高台基座」阻挡物（复用引擎未改动的阻挡体系：敌人撞上
                  基座后朝左右绕行），从而真实改变敌人路线。Ⅱ级基座生命 ×2、Ⅲ级额外
                  提升（官方 Ⅱ级 max_hp ×2 / Ⅲ级 attack_speed=50 只作用于其上部署的干员）。 */
            if (f.kind.key === 'lift' && f.lv >= 1) {
              if (!f.liftDone) {
                f.liftDone = 1;
                var row = b.grid[f.y];
                if (row && row[f.x]) {
                  row[f.x][1] = 1;               // heightType = HIGHLAND
                  row[f.x][2] = 2;               // buildableType = RANGED（1=MELEE 2=RANGED 3=ALL）
                  if (w.BRender && w.BRender.invalidateOrder) w.BRender.invalidateOrder();
                  b.push({ t: 'facilityLift', x: f.x, y: f.y });
                }
              }
              /* 高台升起后在**同一行的左右两格**生成高台侧壁（阻挡物）——
                 官方「液压式高台」挡住的是敌人的路线，而不是自己脚下的部署位；
                 若把阻挡物放在高台自己的格子上，引擎的 opAt 会先命中它，
                 导致高台部署位永远不可用（实测「该位置已有单位」）。
                 ⇒ 侧壁放在 (x−1,y) 与 (x+1,y)：敌人沿该行走时被顶开、改走上下两行，
                    高台格本身保持可部署。 */
              if (f.liftBase && f.liftBase.dead) f.liftBase = null;
              if (f.liftBase && !f.liftBase.every(function (o2) { return !o2.dead; })) {
                f.liftBase.forEach(function (o2) { o2.dead = true; });
                f.liftBase = null;
              }
              if (!f.liftBase) {
                var lhp = 8000 * (v.hp2 ? 2 : 1);
                var list = [];
                [[f.x - 1, f.y], [f.x + 1, f.y]].forEach(function (p) {
                  if (p[0] < 0 || p[0] >= b.W) return;
                  var cc = b.grid[p[1]] && b.grid[p[1]][p[0]];
                  if (!cc || cc[3] === 0) return;              // 只在可通行格上立侧壁
                  var lb = {
                    kind: 'device', uid: b.nextOpUid(), name: '液压式高台', side: 'AB',
                    x: p[0], y: p[1], facing: 1, hp: lhp, maxHp: lhp, atk: 0, def: 0, res: 0,
                    baseBlock: 1, block: 1, blockUsed: 0, blockTargets: [], buffs: [],
                    dead: false, down: false, cells: [], skill: {}, spMax: 0, sp: 0,
                    cls: '重装', pos: 'MELEE', atkInterval: 99, cd: 99, ramp: 0,
                    facRef: f, liftBase: true, facLevel: f.lv
                  };
                  list.push(lb);
                  b.ops.push(lb);
                });
                f.liftBase = list;
                if (list.length) b.push({ t: 'facilityLiftBase', x: f.x, y: f.y, n: list.length, lv: f.lv });
              }
            }
            /* 混凝土路障（官方「建成后，生成可阻挡敌人的路障；Ⅱ级时生命值提升至 2 倍；
               Ⅲ级时额外：被摧毁时自爆，对敌人造成 20000 点真实伤害」）：
               BUG（已修·第 106 轮）：原来判定条件是 v.block，而**每一档**都有 block:1，
               于是设施还是「原料箱」（lv=0）时就会凭空生成一台路障。改成必须 f.lv >= 1。
               同时补上：路障被击毁 → 该设施回到原料箱状态（官方「升级后的设施被攻击至生命值
               归零时不会降级而是视为被击毁（返回原料箱状态）」），下一波休息阶段再重建。 */
            if (f.kind.key === 'block' && f.lv >= 1 && f.lv <= 3) {
              if (f.blocker && f.blocker.dead) f.blocker = null;   // 被击毁：清空引用，可重建
              if (!f.blocker) {
                var hp = 4000 * (v.hp2 ? 2 : 1) * (f.lv >= 3 ? 2 : 1);
                var blk = {
                  kind: 'device', uid: b.nextOpUid(), name: '混凝土路障', side: 'AB',
                  x: f.x, y: f.y, facing: 1, hp: hp, maxHp: hp, atk: 0, def: 0, res: 0,
                  baseBlock: 1, block: 1, blockUsed: 0, blockTargets: [], buffs: [],
                  dead: false, down: false, cells: [], skill: {}, spMax: 0, sp: 0,
                  cls: '重装', pos: 'MELEE', atkInterval: 99, cd: 99, ramp: 0,
                  facRef: f, boom: v.boom || 0, facLevel: f.lv
                };
                f.blocker = blk;
                b.ops.push(blk);
                b.push({ t: 'facilityBlock', x: f.x, y: f.y, lv: f.lv });
              }
            }
            // 便携健身架：持续对双方干员生效
            if (f.kind.key === 'gym' && f.lv > 0) {
              b.ops.forEach(function (o) {
                if (o.kind !== 'op') return;
                o.facMod = { hpMul: 1 + (v.hp || 0), atkMul: 1 + (v.atk || 0), spPerSec: v.sp || 0 };
              });
            }
          });
          /* 官方装置自带的分支（predefines.tokenInsts[].overrideSkillBlackboard 的 branch_id）：
             设施维护到 1 级即视为该装置技能生效 → 触发它绑定的官方分支。
             IG-TR-3：混凝土路障 trap_208_mufrst#N → hstone#N（激活城防路障）→
             rune cooperate_get_branch → r_hstone#N（激活折叠式辅助器械）。
             放在设施效果之后：混凝土路障先生成实体，再由分支把它升级成城防路障
             （官方 rune char_attribute_add{char:trap_097_hstone, max_hp:3000}）。 */
          facs.forEach(function (f) {
            if (f.lv > 0 && f.alias && !f.tokFired) { f.tokFired = 1; b.activateToken(f.alias, f.x, f.y); }
          });
          // 临时休息舱：部署上限（一次性加到 limit 上，用标记避免重复累加）
          facs.forEach(function (f) {
            var want = facLv(f).char || 0;
            if (f.kind.key !== 'rest' || !want || f.charApplied === want) return;
            var d = want - (f.charApplied || 0);
            f.charApplied = want;
            ['A', 'B'].forEach(function (k) { b.sides[k].limit += d; });
            if (facLv(f).redeploy) b.rule.redeployMul = Math.max(0.2, (b.rule.redeployMul || 1) + facLv(f).redeploy);
            b.push({ t: 'facilityRest', char: want });
          });
          /* 混凝土路障被摧毁：官方「Ⅲ级被摧毁时自爆，对**周围**敌人造成 20000 点真实伤害」。
             数值取自 FACILITIES.lv[3].boom = 20000（官方装置 talent 黑板 damage）。
             半径官方未公开 → 保守近似：曼哈顿距离 ≤ 2 格（与「周围」口径一致，见文档 16 §八）。 */
          facs.forEach(function (f) {
            var blk = f.blocker;
            if (!blk || blk.dead) return;
            if (blk.hp <= 0) {
              blk.dead = true;
              if (blk.boom) {
                b.enemies.forEach(function (e) {
                  if (e.dead || e.reachedEnd) return;
                  if (Math.abs(Math.round(e.fx) - f.x) + Math.abs(Math.round(e.fy) - f.y) > 2) return;
                  b.hurtEnemy(e, blk.boom, 'true', null);
                });
                if (b.fx) b.fx('boom', f.x + .5, f.y + .5, { color: '#9aa6b8', scale: 1.4 });
                b.push({ t: 'facilityBoom', x: f.x, y: f.y, dmg: blk.boom });
              }
              // 被击毁 ⇒ 该设施本波回到「原料箱」状态；f.lv（已达成的最高等级）保留，
              // 休整阶段 onRest 会恢复实体（官方「下次进入休整阶段时即可恢复至达到的最大等级」）。
              f.blocker = null;
              f.down = true;
            }
          });
          // 高级设施建筑工：击倒瓦砾堆旁的看守即解救（见上方 syncRescue 注释）
          syncRescue();
          /* 折叠式支援设施：实体化 + 分支效果（官方装置页 / 技能黑板，见 foldApply 注释）。
             顺序：先 foldSync 把已维护的设施变成 b.ops 里的真实单位，再 foldApply 落效果，
             最后 foldCheck 回收被击毁的设施（回到「原料箱」状态）。 */
          facs.forEach(function (f) { if (f.kind.fold) foldSync(f); });
          foldApply(dt);
          foldCheck();
          // 试炼丰碑：每损失 20% 生命触发强化
          if (monument && !monument.dead) {
            var lost = 1 - monument.hp / monument.maxHp;
            var st = Math.floor(lost / 0.2);
            if (st > monument.stage) {
              monument.stage = st;
              if (/巨力/.test(monument.name)) monument.atkInterval *= 0.7;
              if (/坚韧/.test(monument.name)) monument.blockCost += 2;
              if (/神射|热情/.test(monument.name)) monument.atk *= 1.5;
              if (/狂奔/.test(monument.name)) monument.spd *= 1.6;
              b.push({ t: 'monumentPower', stage: st });
            }
            monumentDmg = monument.maxHp - monument.hp;
            b.objective.score = Math.round(monumentDmg);
          }
          banner(b, '波次 ' + Math.min(wave, wavesTotal) + '/' + wavesTotal,
            inDefend ? '防御阶段' : '休整 ' + Math.max(0, Math.ceil(rest)) + 's');
        },
        onKill: function (e) {
          if (e === monument) { b.push({ t: 'monumentDown' }); }
          // 击杀看守敌人解救高级建筑工
          if (b.rand() < 0.15) {
            pendingBuilders.A++; pendingBuilders.B++;
            b.push({ t: 'rescueBuilder' });
          }
        },
        draw: function (ctx, R, b2) {
          var TT = R.tileSize(R.b ? R.b.W / 2 : 6, R.b ? R.b.H / 2 : 4, 0);
          /* 被困的高级设施建筑工（官方：被困在瓦砾堆中等待解救）：
             未解救时画一个橙色「！」标记 + 看守圈；解救后消失（建筑工进入待部署区）。 */
          rescueSites.forEach(function (s) {
            if (s.rescued) return;
            var q = T(b2, s.x, s.y, R);
            ctx.strokeStyle = s.seen ? 'rgba(255,170,0,.85)' : 'rgba(255,170,0,.40)';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(q[0], q[1], TT * .46, TT * .46 * .74, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = s.seen ? '#ffaa00' : 'rgba(255,170,0,.55)';
            ctx.font = 'bold ' + Math.round(TT * .42) + 'px sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('!', q[0], q[1] - TT * .3);
          });
          /* 折叠式堡垒模块「生长」出来的 <树丛> 地块（官方天赋『每隔15秒向周围4格的<草毯>
             生长<树丛>』）：本作 tile-atlas 里没有「树丛」贴图，所以这里只在格面上画一层
             半透明绿色标记，把「这格已经被长上树丛」这个状态**画得出来**。 */
          Object.keys(b.treeCells || {}).forEach(function (ck) {
            var p = ck.split(','), q2 = T(b2, +p[0], +p[1], R);
            ctx.fillStyle = 'rgba(60,150,80,.35)';
            ctx.beginPath();
            ctx.ellipse(q2[0], q2[1], TT * .34, TT * .34 * .74, 0, 0, Math.PI * 2);
            ctx.fill();
          });
          facs.forEach(function (f) {
            var isFold = !!f.kind.fold;
            var isLift = !!(f.kind && f.kind.key === 'lift');   // 液压式高台：所在格已变高台（官方高台砖+侧壁），不再叠盒
            var cx, ty, slabCol = '#6e6255', slabSize = 0.42, slabH = 0.26;
            if (isFold) {
              /* 官方「原料箱」：未维护时是一个**带自己颜色与标志**的箱子（wiki 原文
                 「未建成的设施将会以原料箱的状态出现，不同的设施其原料箱颜色和标志均不同」）。
                 颜色取 FORT_FOLD 里按官方装置配色给的 color；维护完成后换成低调深灰盒 + 名字。 */
              slabCol = f.lv > 0 ? '#6e6255' : f.kind.fold.color;
              slabSize = 0.46; slabH = f.lv > 0 ? 0.30 : 0.34;
            }
            if (isLift && !isFold) {
              /* 液压式高台：所在格已经变成高台砖（由地块系统画），不再叠盒，字浮在台面上方 */
              var q = T(b2, f.x, f.y, R);
              cx = q[0]; ty = q[1] - TT * 0.55;
            } else {
              /* 第 105 轮：尺寸 0.62→0.42、颜色中性化（去掉碍眼的棕/黄/蓝/青满铺色块，
                 只留低调深灰盒）；状态交给等级字与细进度条。
                 折叠式支援设施未维护时用官方配色（「不同的设施其原料箱颜色和标志均不同」）。 */
              var k = drawSlab(ctx, R, f.x, f.y, slabCol, slabSize, slabH);
              cx = (k.t0[0] + k.t2[0]) / 2; ty = (k.t0[1] + k.t2[1]) / 2;
            }
            ctx.font = 'bold ' + Math.round(TT * .22) + 'px sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            if (f.lv > 0) {
              ctx.fillStyle = 'rgba(0,0,0,.6)';
              ctx.fillText(['', 'Ⅰ', 'Ⅱ', 'Ⅲ'][f.lv], cx + 1, ty - TT * .24 + 1);
              ctx.fillStyle = '#fff';
              ctx.fillText(['', 'Ⅰ', 'Ⅱ', 'Ⅲ'][f.lv], cx, ty - TT * .24);
            }
            // 进度条（细、低调）。折叠设施的进度槽是官方的 sp=2，原料箱类是 f.kind.sp 三档。
            var need = f.kind.fold ? 2 : f.kind.sp[Math.min(2, f.lv)];
            ctx.fillStyle = 'rgba(0,0,0,.42)';
            ctx.fillRect(cx - TT * .26, ty - TT * .34, TT * .52, TT * .07);
            ctx.fillStyle = 'rgba(255,210,0,.85)';
            ctx.fillRect(cx - TT * .26, ty - TT * .34, TT * .52 * Math.min(1, f.sp / need), TT * .07);
            // 折叠式支援设施：小字号名字，便于分辨四件套
            if (isFold) {
              ctx.font = Math.round(TT * .17) + 'px "Microsoft YaHei",sans-serif';
              ctx.fillStyle = f.lv > 0 ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.62)';
              ctx.fillText(f.kind.cn, cx, ty + TT * .30);
            }
          });
        },
        result: function () {
          return {
            label: '堡垒守御',
            extra: '坚守 ' + waveDone + ' / ' + wavesTotal + ' 波' +
              (monument ? '　·　试炼丰碑伤害 ' + Math.round(monumentDmg) + '（' + monument.name + '）' : '')
          };
        }
      };
    }
  };

  /* ==========================================================================
     障碍漂航
     ========================================================================== */
  M.boating = {
    create: function (b) {
      /* 航段数取自官方航线表（data/gd-raft.js 的 CR_RAFT_COURSE）；
         每个航段的官方元数据（runTotal 建议分数、敌人条目、地图尺寸）取自
         window.GD_LEVELS_RAFT（48 个 raftlevels 子关卡）。 */
      var course = (w.CR_RAFT_COURSE || {})[b.stageId] || [];
      var segs = Math.max(1, course.length);
      var seg = 1;                                  // 当前航段序号（1 起）
      function raftMeta(id) {
        var ALL = w.GD_LEVELS_RAFT || [];
        for (var i = 0; i < ALL.length; i++) if (ALL[i].id === id) return ALL[i];
        return null;
      }
      /** 官方航段列表（探针 / 验收用）：id + runTotal + 出怪条目数 */
      var segList = course.map(function (id) {
        var m = raftMeta(id);
        var n = 0;
        (m && m.packWaves || []).forEach(function (wv) {
          Object.keys(wv.groups || {}).forEach(function (g) { n += (wv.groups[g] || []).length; });
        });
        return { id: id, seg: (m && m.seg) || '', runTotal: (m && m.runTotal) || 0, spawns: n, w: (m && m.w) || 0, h: (m && m.h) || 0 };
      });
      function syncSeg() { seg = (b.segIdx || 0) + 1; }
      /* 漂流艇甲板尺寸按官方装置的实际跨度取：normal_basic 的 8 台推进器 + 2 块浮板
         占 x 17~22、y 17~21（6×5），所以甲板取 6×5，干员可以站到推进器旁边。 */
      var boat = { x: 6, y: Math.floor(b.H / 2), vx: 0, vy: 0, dir: 0, hp: 300, maxHp: 300, w: 6, h: 5 };
      var thrusters = [];   // 全手动推进器：相对漂流艇
      var beacon = null;   // 自造浮标/火盆/飞翼已删除：官方航段自带这些敌人
      var score = 0, flowT = 8, floatN = 0;
      /* 水流计：官方「可以在此处查看当前水流的速度与方向」——速度与方向每次变化都不同，
         顶部右侧显示。旧实现是一条恒定向东、慢慢衰减的免费传送带，什么都不做也会漂到终点。 */
      var flow = { spd: 0, dir: 1 };
      /* 推进器开火计时器（uid:推进器序号 → 剩余秒），见 update 里的「打击推进器」判定 */
      var fireT = {};
      /* 甲板单位登记表：uid → { dx, dy }（**相对船心**的整数格偏移）。
         船动的时候按「当前船心 + 这条偏移」重算目标格，不再逐帧累加位移 —— 见 update 末尾。 */
      var deckOff = {};
      /* 贴图缓存（每场战斗只 new 一次 Image；浏览器自己有 HTTP 缓存）。
         贴图来源见 assets/ui/boat/NOTICE.md：官方素材工程里没有单张的漂流艇/推进器图，
         这两张是按官方预览图的实测采样自绘的 PNG。 */
      var TEX = {};
      function tex(src) {
        var im = TEX[src];
        if (im) return im;
        im = new Image();
        im._ok = false;
        im.onload = function () { im._ok = true; };
        im.onerror = function () { im._ok = false; };
        im.src = src;
        TEX[src] = im;
        return im;
      }
      var DECK_TEX = 'assets/ui/boat/raft_deck.png';
      var THR_TEX = 'assets/ui/boat/thruster.png';
      var ARROW_TXT = ['▲', '▶', '▼', '◀'];
      /** 由两点差得到四方向号（0=上 1=右 2=下 3=左，与 DIRV 一致） */
      function dirTo(dx, dy) { return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 1 : 3) : (dy >= 0 ? 2 : 0); }
      /* 官方 trap_260_murbas「基础浮板」（客户端描述：只能部署在漂流艇周围）：
         它是漂流艇甲板的一部分，被摧毁后**该格变成深水**，且官方装置页写明
         「退场时直接选中并**强制击杀所在地块上的角色类单位**」。
         HP 官方未公开，这里取 1000（文档已标注）。 */
      var floats = [];      // {dx,dy,hp,maxHp,alive}（相对漂流艇中心）
      /* 官方 enemy_4044_mutdek「物资浮板」描述：
         「与漂流艇接触时，**拼接在对应位置**；拼接到漂流艇后，未被摧毁时，会**提供大量分数**！」
         —— 接触即吸附到漂流艇上（成为甲板的一部分并可部署），在场期间持续给分。 */
      var spliced = [];     // {dx,dy,ent}（相对漂流艇中心，随船移动）
      var SPLICE_RATE = 3;  // 每块每秒 3 分（≈180/分钟，一块浮板挂满一局约 500 分）。官方只写「提供大量分数」；
                            // 第 115 轮从 40 降到 3：实测挂机 165 秒时，40/秒 能白拿 3400 分，把 4000 分的评级目标变得毫无意义。

      /* 官方漂流艇：容器关卡 act2multi_raft_*_basic 里就是这艘船本身 ——
         trap_259_murjet「全手动推进器」×8~10 + trap_260_murbas「基础浮板」×2~4 +
         trap_042_tidectrl「涨潮控制」×1，位置全部来自关卡 predefines（data/level-devices.js）。
         推进器黑板 direction：0=上 1=右 2=下 3=左（没有该黑板时按所在边推导推力方向）。 */
      function raftSource() {
        var D = w.CR_DEVICES || {};
        var keys = ['act2multi_raft_normal_basic', 'act2multi_raft_ex_basic',
          'act2multi_raft_hard_basic', 'act2multi_raft_tr_basic'];
        // 按比赛项目难度挑一个官方漂流艇（高级/专家用带 direction 黑板的版本）
        var order = b.meta && b.meta.diff === 'expert' ? [2, 1, 0, 3]
          : (b.meta && b.meta.diff === 'advanced' ? [1, 0, 2, 3] : [0, 1, 2, 3]);
        for (var i = 0; i < order.length; i++) {
          var l = D[keys[order[i]]];
          if (l && l.length) return l;
        }
        return null;
      }
      var DIRV = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // 四方向 → 屏幕向量（0=上 1=右 2=下 3=左）
      /* 甲板矩形：相对漂流艇船心（整数格）的偏移，layout() 按官方装置簇的包围盒算。
         terrainOK（能不能站人）与 draw（画多大一块甲板）共用这一个矩形，两边永远一致。 */
      var hull = { x0: -3, x1: 2, y0: -2, y1: 2 };
      function layout() {
        thrusters = [];
        var devs = raftSource();
        var all = [], cx = boat.x, cy = boat.y;
        if (devs) {
          var jets = devs.filter(function (d) { return d.k === 'trap_259_murjet'; });
          var floatDevs = devs.filter(function (d) { return d.k === 'trap_260_murbas'; });
          /* 船心取官方装置簇的**包围盒中心**，不再是坐标平均：
             平均会被「哪条边上的推进器多」带偏 —— normal_basic 的 11 个装置平均落在 (18,17)，
             而这一簇真正跨 x17~22 / y17~21，包围盒中心是 (19.5,19)。偏 1~1.5 格会让
             「这台推进器在哪一条边上」整整错一排，推力方向跟着错（用户报的「打这边、船往那边」）。 */
          all = jets.concat(floatDevs);
          var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
          all.forEach(function (d) {
            if (d.x < minX) minX = d.x;
            if (d.x > maxX) maxX = d.x;
            if (d.y < minY) minY = d.y;
            if (d.y > maxY) maxY = d.y;
          });
          if (all.length) { cx = Math.round((minX + maxX) / 2); cy = Math.round((minY + maxY) / 2); }
          /* 甲板 = 官方装置簇（推进器 + 浮板）的整块包围盒：官方漂流艇的甲板就是这一簇装置
             所覆盖的那块船体，所以船体尺寸也照它取（normal_basic 实测 6 列 × 5 行）。 */
          if (all.length) {
            hull = { x0: minX - cx, x1: maxX - cx, y0: minY - cy, y1: maxY - cy };
            boat.w = Math.max(2, maxX - minX + 1);
            boat.h = Math.max(2, maxY - minY + 1);
          }
          jets.forEach(function (d) {
            var jx = d.x - cx, jy = d.y - cy;
            /* ---- 推力方向的判据（第 116 轮按官方数据逐台核实，可复算） ----
               把官方 4 艘漂流艇（normal / ex / hard / tr basic）的 26 台 trap_259_murjet
               连浮板一起画成格子图看，结论三条：
               ① normal_basic 这 8 台**根本没有 direction 黑板**（旧代码只能按坐标猜，
                  而且用的是「装置坐标平均值」当船心，猜错了整整一排）；
               ② 只有 hard_basic 的黑板是「逐边一致、指向船外」的（左列全 3 / 右列全 1 /
                  上排全 2 / 下排全 0）。ex / tr 两艘**同一排里就混着两个值**
                  （ex 左列 1/1/3，tr 底排 0/2）—— 所以黑板值不是逐台的朝向数据
                  （更像 prefab 模板的默认值），不能当推力方向的唯一依据；
               ③ 真正自洽的是**几何**：推进器贴在哪条边上，推力就把船推向那条边的对面。
                  26 台逐台核对全部成立：右列→往西(3)、左列→往东(1)、上排→往下(2)、下排→往上(0)。
                  这正是用户口径「打哪边的推进器，船就往反方向走」（喷流朝外、反冲把船推离那条边）。
               所以下面按几何定推力（用到包围盒的距离判「在哪条边上」），黑板原值另存 th.face，
               供探针/注释核对（在 hard_basic 上它与「direction 反方向」逐条吻合）。 */
            var face = (d.b && d.b.direction != null) ? Number(d.b.direction) : null;
            var eX = Math.min(d.x - minX, maxX - d.x);   // 到左右边的距离（0 = 就贴在那条边上）
            var eY = Math.min(d.y - minY, maxY - d.y);
            var dir = (eX <= eY)
              ? (jx > 0 ? 3 : 1)     // 在船体右列 → 往西推；左列 → 往东推
              : (jy > 0 ? 0 : 2);    // 在船体下排 → 往上推；上排 → 往下推
            /* 官方（PRTS 障碍漂航 场地说明）：「敌对选手会在漂流艇靠近时朝着漂流艇的方向登船
               而来。TA 们不仅会干扰我方选手，还会**攻击全手动推进器**！一旦全手动推进器受损，
               **一段时间内将无法提供动力**！」
               HP 与停机时间官方未公开 → 保守近似：HP 1000、被打坏后停机 6 秒（到点自动修复）。 */
            /* dir = **推力方向**（0=上 1=右 2=下 3=左），update 里直接拿 DIRV[dir] 当冲量方向；
               face = 官方黑板原值（朝向/喷流方向），只作核对用（draw 不依赖它）。 */
            thrusters.push({
              x: jx, y: jy, dir: dir, face: face, cn: '全手动推进器',
              hp: 1000, maxHp: 1000, downT: 0, at: d.a || '', hitFlash: 0
            });
          });
          floatN = floatDevs.length;
          // 注意：这里必须写**外层**的 floats（此前用同名局部变量把它遮蔽了，浮板永远是空数组）
          floats = floatDevs.map(function (d) {
            return { dx: d.x - cx, dy: d.y - cy, hp: 1000, maxHp: 1000, alive: true };
          });
        }
        if (!thrusters.length) {
          // 兜底：官方装置数据缺失时用四向推进器
          thrusters = [
            { x: -2, y: 0, dir: 1, cn: '前进推进器' },
            { x: 2, y: 0, dir: 3, cn: '减速推进器' },
            { x: 0, y: -2, dir: 2, cn: '下转推进器' },
            { x: 0, y: 2, dir: 0, cn: '上转推进器' }
          ].map(function (th) {
            th.hp = 1000; th.maxHp = 1000; th.downT = 0; th.hitFlash = 0;
            return th;
          });
        }
        /* 漂流艇落位：官方航段的**甲板就是那簇装置本身**（40×40 海图里 x18~21 / y19~21
           只有 12 格 tile_road，其余全是 tile_codpsea）——所以漂流艇初始位置取官方装置簇的
           中心，而不是随便写一个坐标。切换航段后各段的装置位置略有不同，layout() 会重算。 */
        if (all && all.length) {
          boat.x = Math.max(boat.w / 2 + 1, Math.min(b.W - boat.w / 2 - 1, cx));
          boat.y = Math.max(boat.h / 2 + 1, Math.min(b.H - boat.h / 2 - 1, cy));
        }
        /* 本赛段终点（官方：「画面右侧的 ✪ 标志将会指示本赛段终点的位置」）：
           最后一段取官方终点信标塔 enemy_4040_mugoal 的路线终点；
           中间航段取航道东端（官方定点浮标的最东列），与「驶到航段东侧边界即进入下一航段」一致。 */
        beacon = segGoal(all);
      }
      /** 本赛段终点的官方坐标（见上方注释） */
      function segGoal(devs) {
        syncSeg();
        var last = seg >= segs;
        /* 最后一个航段：终点就是官方终点信标塔 enemy_4040_mugoal 所在地（信标塔路线的终点）。 */
        if (last) {
          var gy = null;
          (b.spawnQueue || []).forEach(function (s) {
            if (gy || !/mugoal/.test(String(s.id || ''))) return;
            var r = b.routes[s.ri]; if (!r || !r.pts || !r.pts.length) return;
            /* BUG（第 115 轮修）：这里原来取路线的**终点**。但航段数据里所有敌人路线
               都指向漂流艇自己（终点恒为甲板中心 (19,19)），于是「终点信标塔」的坐标
               永远是船当前的位置 —— 一进最后一段就满足「抵达信标」直接结算。
               官方信标塔是海面上的一座浮动平台，实际位置是它**进场**的那一格（路线起点，
               end-l-1 实测 (31,18)），所以取 pts[0]。 */
            var e = r.pts[0];
            gy = { x: e[0], y: e[1] };
          });
          if (gy) return gy;
        }
        /* 中间航段：官方信标塔只在最后一段出怪，因此赛段终点取**航道东端** ——
           也就是官方定点浮标（「划定漂流比赛区域的浮标」）里最靠东的那一颗所在列，
           这也正是「漂流艇驶到航段东侧边界即进入下一航段」的判定位置。 */
        var bx = null, by = Math.round(b.H / 2);
        (b.enemies || []).forEach(function (e) {
          if (e.dead || e.barrier || !/定点浮标/.test(e.name || '')) return;
          var ex = Math.round(e.fx);
          if (bx == null || ex > bx) { bx = ex; by = Math.round(e.fy); }
        });
        if (bx == null) {
          (b.spawnQueue || []).forEach(function (s) {
            if (!/muobst/.test(String(s.id || ''))) return;
            var r2 = b.routes[s.ri]; if (!r2 || !r2.pts || !r2.pts.length) return;
            var p = r2.pts[0];
            if (bx == null || p[0] > bx) { bx = p[0]; by = p[1]; }
          });
        }
        if (bx != null) return { x: bx, y: by };
        return { x: b.W - 3, y: Math.floor(b.H / 2) };
      }
      layout();
      return {
        /* 官方胜负是「跑完全部赛段、抵达终点」，分数只用于评价 —— 交给模式自己判定，
           引擎不再用「出怪清空 / 分数达标」提前收尾（engine.updateObjective 的钩子）。 */
        managesObjective: true,
        get boat() { return boat; },
        get thrusters() { return thrusters; },
        get flow() { return flow; },
        get floats() { return floats; },
        get spliced() { return spliced; },
        /* 官方航线（探针 / 验收用）：本场比赛的航段清单与各段官方编号 */
        get course() { return { stageId: b.stageId, total: segList.length, list: segList, segIdx: b.segIdx || 0 }; },

        /* 官方 trap_260_murbas「基础浮板」在客户端里的描述是「**只能部署在漂流艇周围**」——
           也就是说它是玩家手上的一张**部署物**。这里把它做成双方各一张的手牌：
           部署在漂流艇周边一格的水面上即生成一块新浮板（HP 1000，与预置浮板同规则）。 */
        start: function () {
          ['A', 'B'].forEach(function (k) {
            var sd = b.sides[k]; if (!sd) return;
            sd.deck.push({
              kind: 'item', idx: 900 + (k === 'A' ? 0 : 1), charId: '__float__', name: '基础浮板',
              cls: '特种', pos: 'MELEE', rarity: 1, cost: 5, baseCost: 5, floatCard: true,
              ready: true, cd: 0, deployedUid: 0, hp: 1, level: 1
            });
          });
        },
        /* 官方障碍漂航：整张航段图都是海面（tile_codpsea，不可建造），
           可部署位来自**漂流艇本身** —— 干员只能放在甲板上（含推进器/浮板所在的格）。 */
        terrainOK: function (side, slot, x, y) {
          /* 基础浮板手牌：可以放在甲板周边一格（官方「只能部署在漂流艇周围」） */
          if (slot && slot.floatCard) {
            var bx = Math.round(boat.x), by = Math.round(boat.y);
            var inRing = x >= bx - boat.w / 2 - 1 && x <= bx + boat.w / 2 + 1 &&
                         y >= by - boat.h / 2 - 1 && y <= by + boat.h / 2 + 1;
            if (!inRing) return false;
            for (var fi = 0; fi < floats.length; fi++) {           // 已有浮板的格子不能再放
              if (Math.round(boat.x) + floats[fi].dx === x && Math.round(boat.y) + floats[fi].dy === y) return false;
            }
            return true;
          }
          /* 已拼接的物资浮板所在格也是甲板（官方：拼接在对应位置）——
             它可能拼接在甲板矩形的**外侧**，所以必须先于矩形判定。 */
          for (var j = 0; j < spliced.length; j++) {
            var p = spliced[j];
            if (!p.ent.dead && Math.round(boat.x) + p.dx === x && Math.round(boat.y) + p.dy === y) return true;
          }
          /* 官方 trap_260_murbas：浮板会「重写所在地块的部署类型为全部」——
             凡是活着的浮板（关卡预置的 + 玩家用手牌放的）所在格都算甲板。 */
          for (var j2 = 0; j2 < floats.length; j2++) {
            var f2 = floats[j2];
            if (f2.alive && Math.round(boat.x) + f2.dx === x && Math.round(boat.y) + f2.dy === y) return true;
          }
          /* 甲板矩形 = layout() 记下的官方装置簇包围盒（hull 偏移，整数格），
             和 draw 里铺甲板贴图用的是**同一个矩形** —— 能站人的地方与画出来的甲板永远重合。
             （旧写法 Math.round(boat.x ± boat.w/2)：w=6/h=5 时取整后会变成 7×6 格、
             上下还不对称，比官方船体大出一整圈，站上去的人看着像站在船外。） */
          var ax = Math.round(boat.x), ay = Math.round(boat.y);
          if (!(x >= ax + hull.x0 && x <= ax + hull.x1 &&
                y >= ay + hull.y0 && y <= ay + hull.y1)) return false;
          /* 被摧毁的浮板格变成深水（官方：退场时重写所在地块的地形标记为深水） */
          for (var i = 0; i < floats.length; i++) {
            var f = floats[i];
            if (!f.alive && Math.round(boat.x) + f.dx === x && Math.round(boat.y) + f.dy === y) return false;
          }
          return true;
        },
        canDeploy: function (side, slot, x, y) {
          if (!this.terrainOK(side, slot, x, y)) {
            return { ok: false, why: slot && slot.floatCard ? '基础浮板只能部署在漂流艇周围' : '只能部署在漂流艇甲板上' };
          }
          return { ok: true };
        },
        /* 浮板手牌落位：把这张「部署物」变成一块真实的浮板实体 */
        onDeploy: function (op, slot, x, y) {
          if (!slot || !slot.floatCard) {
            /* 普通干员：部署这一瞬间记下它相对船心的偏移，之后船怎么动都由这条偏移决定位置。
               只在这里记 —— 引擎再也没有别的地方会改 o.x/o.y，所以不会和引擎的占位/阻挡打架。 */
            if (op && op.kind === 'op' && !op.dead) {
              deckOff[op.uid] = { dx: Math.round(x) - Math.round(boat.x), dy: Math.round(y) - Math.round(boat.y) };
            }
            return;
          }
          var fx = Math.round(x), fy = Math.round(y);
          floats.push({ dx: fx - Math.round(boat.x), dy: fy - Math.round(boat.y), hp: 1000, maxHp: 1000, alive: true });
          op.dead = true;                       // 它是一块平台，不再作为单位参与战斗
          slot.cd = 5;                          // 官方装置页未给浮板再部署时间，取 5 秒（近似，文档已标注）
          b.push({ t: 'floatUp', x: fx, y: fy });
        },
        update: function (dt) {
          /* 水流（官方「在特定时间，水流速度将会发生变化，其会反映在画面顶部右侧的水流计中。
             只要水流速度不为 0，漂流艇就会随水漂流」）：
             ⇒ 漂流艇**只在有水流时**被水流推动，没有水流时静止（不产生永久性东向漂移）。
             这一点很重要：原来的写法是每帧无条件 boat.vx += 0.32*dt，等于永远有一股东向暗流，
             漂流艇会自己漂走（实测 3 秒漂 4 格），既不符合官方描述，
             也让「推进器操控」失去意义（相对偏移与碰撞判定全跟着乱）。 */
          flowT -= dt;
          if (flowT <= 0) {
            flowT = 14 + b.rand() * 8;
            /* 官方只说「流速变快、推动漂流艇航向下一赛段」，没说方向恒定向东。
               六成朝本赛段终点、四成随机四向：既保留「水流帮你往前推」的体感，
               又让「不去打推进器就等着漂」不再是一条免费通关路线。 */
            var goalDir = dirTo(beacon.x - boat.x, beacon.y - boat.y);
            flow.dir = (b.rand() < 0.35) ? goalDir : Math.floor(b.rand() * 4);
            flow.spd = 0.9 + b.rand() * 0.9 + ((b.meta && b.meta.diff === 'expert') ? 0.5 : 0);
            b.push({ t: 'flow', speed: flow.spd, dir: flow.dir });
          }
          if (flow.spd > 0) {
            var fv = DIRV[flow.dir] || DIRV[1];
            boat.vx += fv[0] * flow.spd * dt;
            boat.vy += fv[1] * flow.spd * dt;
            flow.spd = Math.max(0, flow.spd - dt * 0.12);   // 流速随时间衰减到 0，等待下一次涨水
          }
          /* 官方 trap_259_murjet 全手动推进器：
               · 客户端「能被自身周围 4 格的我方单位攻击」；
               · 装置页「仅能被相邻（x-5）的单位攻击；受到伤害时**取消此伤害**……
                 每秒根据**记录的伤害总量**推动漂流艇」。
             所以：周围 4 格的干员按各自的攻击间隔朝推进器开火（伤害被装置吸收、不扣血），
             伤害量累加，每满 1 秒按累计伤害换一次冲量 —— 于是「给干员上技能」= 面板攻击力变高
             = 推得更快，这正是用户说的「靠技能打击装置推进」。
             旧实现是「站在旁边且 cd 归零就每帧无条件推 0.4」，与有没有打它无关，等于自动划桨。 */
          b.ops.forEach(function (o) {
            if (o.dead || o.down || o.kind !== 'op') return;
            for (var ti = 0; ti < thrusters.length; ti++) {
              var th = thrusters[ti];
              if (th.downT > 0) continue;                   // 受损停机：一段时间内无法提供动力
              var tx = Math.round(boat.x) + th.x, ty = Math.round(boat.y) + th.y;
              if (Math.abs(o.x - tx) + Math.abs(o.y - ty) > 1) continue;
              var key = o.uid + ':' + ti;
              if (fireT[key] == null) { fireT[key] = o.atkInterval || 1.2; continue; }
              fireT[key] -= dt;
              if (fireT[key] > 0) continue;
              fireT[key] = o.atkInterval || 1.2;
              var hit = (b.calc ? b.calc(o).atk : o.atk) || 0;
              th.acc = (th.acc || 0) + hit;
              th.hitFlash = Math.max(th.hitFlash || 0, 0.12);
              if (b.fx) b.fx('hit', tx + .5, ty + .5, { color: '#8fd6ff' });
            }
          });
          thrusters.forEach(function (th) {
            th.accT = (th.accT || 0) + dt;
            if (th.accT >= 1) {
              th.accT -= 1;
              var acc = th.acc || 0; th.acc = 0;
              if (acc > 0) {
                var v2 = DIRV[th.dir] || DIRV[1];
                /* 官方未公开「伤害 → 推力」换算：取 0.0012 格/秒 per 点伤害 ——
                   700 攻、攻击间隔 1 秒 ≈ 0.84 加速度，两三秒后稳定在 1~2 格/秒。 */
                boat.vx += v2[0] * acc * 0.0012;
                boat.vy += v2[1] * acc * 0.0012;
                b.push({ t: 'thrust', dir: th.dir, n: Math.round(acc) });
              }
            }
          });
          /* 官方：登船的敌对选手会攻击全手动推进器，受损后一段时间无法提供动力。
             HP 1000 / 停机 6 秒为保守近似（官方未公开，见 layout() 注释）。 */
          thrusters.forEach(function (th) {
            if (th.hitFlash > 0) th.hitFlash -= dt;
            if (th.downT > 0) {
              th.downT -= dt;
              if (th.downT <= 0) { th.downT = 0; th.hp = th.maxHp; b.push({ t: 'thrusterUp', dir: th.dir }); }
              return;
            }
            var tx = Math.round(boat.x) + th.x, ty = Math.round(boat.y) + th.y;
            for (var i = 0; i < b.enemies.length; i++) {
              var e = b.enemies[i];
              if (e.dead || e.reachedEnd || e.barrier || e.stat) continue;
              if (Math.abs(Math.round(e.fx) - tx) > 1 || Math.abs(Math.round(e.fy) - ty) > 1) continue;
              th.hp -= (e.atk || 500) * dt;
              th.hitFlash = 0.2;
              if (th.hp <= 0) {
                th.hp = 0; th.downT = 6;
                b.push({ t: 'thrusterDown', dir: th.dir, name: e.name });
                if (b.fx) b.fx('boom', tx + .5, ty + .5, { color: '#ffd24a', scale: 1.0 });
                break;
              } else break;   // 同一帧只让一个敌人结算
            }
          });
          boat.vx *= Math.max(0, 1 - 0.5 * dt);
          boat.vy *= Math.max(0, 1 - 1.2 * dt);
          boat.x += boat.vx * dt; boat.y += boat.vy * dt;
          if (boat.y < 3) { boat.y = 3; boat.vy = Math.abs(boat.vy); }
          if (boat.y > b.H - 3) { boat.y = b.H - 3; boat.vy = -Math.abs(boat.vy); }
          // 西边界：漂流艇整体（含推进器，跨度 ±3）不能漂出地图
          if (boat.x < 4) { boat.x = 4; boat.vx = Math.abs(boat.vx); }
          /* 官方：干员是**站在漂流艇甲板上**的 —— 船动，人跟着动。
             （旧实现只让推进器/浮板跟着船走，干员留在原格子里，船一开走「掌舵的人」就掉进海里，
              谁都不再挨着推进器，船只能靠水流漂。）第 116 轮改法：不再逐帧累加位移 ——
              每个甲板单位有一条「相对船心的偏移」（部署时记，见 onDeploy），这里每帧用
              「当前船心 + 偏移」重算目标格，**只有真的跨格时才写回** o.x/o.y。
              为什么必须这么改（用户报「干员突然被换到另一边」的根因）：
                · 旧写法搬的是「本帧船位移了多少格」，可船的位置在这一帧里**还会再变** ——
                  撞定点浮标会 boat.x += 3~4 格、换航段时 layout() 直接把船挪到新装置簇，
                  这些位移都发生在搬运之后，下一帧的 prevBx 已经是新位置，于是这部分位移
                  **永远不会**补给甲板单位：人被甩在船外，等船再漂回来又按新偏移被搬走，
                  看起来就是「莫名其妙被换了位置」；
                · 旧判据 Math.abs(o.x - prevBx) > w/2+1 拿的是**上一帧船位**，船来回抖动时
                  同一名干员一会儿在窗口内、一会儿在窗口外，于是来回被推；窗口还带 +1 容差，
                  把「不在甲板上（贴边一格）」的单位也一起搬了。
              偏移法天然免疫这三点：目标格恒等于船心 + 固定偏移，既不漏搬也不多搬，
              而且只写 o.x / o.y 与攻击范围 cells —— **不碰 facing、不碰 cost、不碰 cd**。 */
          var ax = Math.round(boat.x), ay = Math.round(boat.y);
          b.ops.forEach(function (o) {
            if (o.dead || o.down || o.kind !== 'op') return;
            var rel = deckOff[o.uid];
            if (!rel) {
              /* 兜底：没走过 onDeploy 的单位（关卡预置 / 探针直接塞进来的）当场登记一次。
                 判据与旧实现同源的「船边容差」，登记之后它就只在甲板上跟着船走了。 */
              if (Math.abs(o.x - ax) > boat.w / 2 + 1 || Math.abs(o.y - ay) > boat.h / 2 + 1) return;
              rel = deckOff[o.uid] = { dx: o.x - ax, dy: o.y - ay };
            }
            var tgx = ax + rel.dx, tgy = ay + rel.dy;
            if (o.x === tgx && o.y === tgy) return;         // 没跨格：一格都不动
            o.x = tgx; o.y = tgy;
            /* 攻击范围格子跟着走（引擎在部署/技能结束时才算一次，搬动后必须自己重算） */
            if (w.BF && o.rangeId) o.cells = w.BF.rangeCells(o.rangeId, o.facing);
          });
          // 东侧留 3 格给终点信标（航段切换在下面的 boat.x >= b.W-3 判定）
          /* 航段切换（官方航线 start-r-* → mid-* → end-l-*）：
             漂流艇驶到航段东侧边界即进入下一航段，引擎会热切换地图 / 路线 / 出怪。 */
          if (boat.x >= b.W - 3) {
            if (b.advanceSegment()) {
              /* 进入下一航段：引擎已热切换地图 / 路线 / 出怪（advanceSegment）。
                 这里按**新航段的官方装置簇**重新摆漂流艇与推进器，并把本赛段终点
                 换成新航段的官方信标位置。 */
              b.segIdx = b.segIdx || 0;
              boat.vx = 0; boat.vy = 0;
              layout();
              syncSeg();
              /* 官方：「每当经过一个赛段，之前的赛段就会被封闭，无法再次进入，但也会获得
                 大量得分，并可**延长比赛时间**。」——延长秒数官方未公开，保守近似：
                 取本航段官方 runTotal（建议分数）的 1/6，最少 8 秒。 */
              var done = segList[Math.min(segList.length - 1, Math.max(0, (b.segIdx || 0) - 1))] || null;
              var add = done ? Math.max(8, Math.round((done.runTotal || 0) / 6)) : 20;
              score += 1500;
              b.phaseLimit += add;
              b.push({ t: 'segmentClear', idx: b.segIdx, total: segList.length, addTime: add, id: done && done.id });
            } else { boat.x = b.W - 3; boat.vx = 0; }
          }
          /* （这里原来有 score += dt * 15 的「挂机涨分」，已删除：分数只来自赛段/击倒/物资/终点） */
          /* 终点信标塔：官方「漂流艇一旦触碰到浮动平台，中央的天线塔会立即发送讯号宣布比赛结束」。
             只有**最后一个航段**判定抵达（前几个航段的 ✪ 只是赛段指示）。 */
          syncSeg();
          if (seg >= segs && Math.abs(beacon.x - boat.x) < 2.5 && Math.abs(beacon.y - boat.y) < 2.5) {
            score += 6000;
            b.push({ t: 'beacon' });
            /* 官方胜负（文档/03 §7.4、文档/04 §C.5）：「障碍漂航的目标是在**倒计时结束之前
               完成所有赛段、到达终点**」——不是分数达标、也不是清完怪。
               本模式声明 managesObjective（见 return 里的字段），引擎就不再走
               「出怪清空即过关 / 分数达标即过关」这两条默认路径；只有这里收尾。
               （倒计时结束仍未抵达 = 未完成，由引擎的超时判负负责。） */
            b.objective.p1 = 1; b.objective.p2 = 1;
            if (rateTarget && score >= rateTarget) b.objective.adv = 1;
            b.finish(true);
          }
          /* 官方 trap_4047「火盆浮标」描述：「其上的火盆并未牢牢固定，会对接触到的浮板造成物理伤害」
             —— 接触期间按官方攻击力对浮板持续造成物理伤害；浮板被摧毁时按官方装置页
             「退场时直接选中并强制击杀所在地块上的角色类单位」处理。 */
          floats.forEach(function (f) {
            if (!f.alive) return;
            var fx = Math.round(boat.x) + f.dx, fy = Math.round(boat.y) + f.dy;
            b.enemies.forEach(function (e) {
              if (e.dead || e.reachedEnd || e.barrier) return;
              if (!/火盆浮标/.test(e.name || '')) return;
              if (Math.abs(Math.round(e.fx) - fx) > 1 || Math.abs(Math.round(e.fy) - fy) > 1) return;
              f.hp -= (e.atk || 500) * dt;
            });
            if (f.hp <= 0) {
              f.hp = 0; f.alive = false;
              b.fx('boom', fx + .5, fy + .5, { color: '#8fd6ff', scale: 1.2 });
              b.push({ t: 'floatDown', x: fx, y: fy });
              b.ops.forEach(function (o) {
                if (o.dead || o.kind !== 'op') return;
                if (o.x === fx && o.y === fy) b.killOp(o);       // 官方：强制击杀其上单位
              });
            }
          });
          /* 官方 enemy_4046「定点浮标」描述：「划定漂流比赛区域的浮标」。
             航段数据实测：这些浮标的 y 集中在 10 与 28 两行（每行 8 个）、x 从 12 排到 33，
             正好在漂流艇航道上下两侧构成一条走廊 —— 所以它们是**实体障碍**：
             漂流艇撞上会被推回并反弹（否则 939 个浮标就只是装饰）。
             撞击扣除漂流艇耐久 20（官方未公开撞击伤害与耐久归零后的处理，此处为近似，
             见文档；耐久归零不做判负处理）。 */
          b.enemies.forEach(function (e) {
            if (e.dead || e.reachedEnd || e.barrier) return;
            if (!/定点浮标/.test(e.name || '')) return;
            var ex = Math.round(e.fx), ey = Math.round(e.fy);
            var dx = boat.x - ex, dy = boat.y - ey;
            var ox = (boat.w / 2 + 0.5) - Math.abs(dx);
            var oy = (boat.h / 2 + 0.5) - Math.abs(dy);
            if (ox <= 0 || oy <= 0) return;                 // 没接触
            if (e.bumpCd > 0) return;
            e.bumpCd = 0.6;                                  // 同一浮标 0.6 秒内只结算一次
            if (ox < oy) {                                    // 侧面撞上
              boat.x += (dx >= 0 ? ox : -ox);
              boat.vx = 0;             // 官方：「漂流艇撞击定点浮标时，将无法继续前进」
            } else {                                          // 上下撞上
              boat.y += (dy >= 0 ? oy : -oy);
              boat.vy = 0;
            }
            boat.hp = Math.max(0, boat.hp - 20);
            b.push({ t: 'bump', x: ex, y: ey });
          });
          b.enemies.forEach(function (e) { if (e.bumpCd > 0) e.bumpCd -= dt; });
          /* 物资浮板：接触漂流艇即拼接上去（吸附到对应格、随船移动、持续给分） */
          b.enemies.forEach(function (e) {
            if (e.dead || e.reachedEnd || e.barrier || e.spliced) return;
            if (!/物资浮板/.test(e.name || '')) return;
            var ex = Math.round(e.fx), ey = Math.round(e.fy);
            if (ex < Math.round(boat.x - boat.w / 2) - 1 || ex > Math.round(boat.x + boat.w / 2) + 1) return;
            if (ey < Math.round(boat.y - boat.h / 2) - 1 || ey > Math.round(boat.y + boat.h / 2) + 1) return;
            e.spliced = true; e.stat = true; e.spd = 0;
            spliced.push({ dx: ex - Math.round(boat.x), dy: ey - Math.round(boat.y), ent: e });
            b.push({ t: 'splice', x: ex, y: ey, name: e.name });
          });
          spliced = spliced.filter(function (p) { return !p.ent.dead; });
          spliced.forEach(function (p) {
            p.ent.fx = boat.x + p.dx; p.ent.fy = boat.y + p.dy;
            p.ent.x = Math.round(p.ent.fx); p.ent.y = Math.round(p.ent.fy);
            score += SPLICE_RATE * dt;
          });
          if (boat.hp <= 0) boat.hp = 0;
          /* 官方计分口径里**没有**「随时间自动涨分」这一项：分数只来自通过赛段、
             击倒敌人（见 onKill）、拼接物资浮板与抵达终点。旧实现有 score += dt * 15，
             两百多秒不动也能把 4000 分的目标刷满 —— 这正是用户说的「什么都不做就能完成关卡」。 */
          var rateTarget = (b.meta.objectives && b.meta.objectives[1] && b.meta.objectives[1].n) || 0;
          b.objective.score = Math.round(score);
          banner(b, '赛段 ' + seg + '/' + segs + (rateTarget ? '　·　评级 ' + Math.round(score) + '/' + rateTarget : '') +
            (seg >= segs ? '　·　✪ 终点信标就在眼前' : '　·　距终点 ' + (segs - seg) + ' 段'),
            '水流计 ' + ARROW_TXT[flow.dir] + ' ' + flow.spd.toFixed(1) +
            (flow.spd > 0 ? '' : '（无水流）') + '　·　分数 ' + Math.round(score));
        },
        onKill: function (e) {
          // 官方航段的敌人：击落飞翼 / 清理浮标都有分
          var n = e.name || '';
          if (/飞翼/.test(n)) { score += 400; b.push({ t: 'droneDown', name: n }); }
          else if (/定点浮标/.test(n)) { score += 150; }
          else if (/火盆浮标/.test(n)) { score += 250; }
          else if (/终点信标塔/.test(n)) { score += 1200; }
          else if (/快艇|潜水|不法分子|控潮术师/.test(n)) { score += 200; }
        },
        onLeak: function () { },
        draw: function (ctx, R, b2) {
          var TT = R.tileSize(R.b ? R.b.W / 2 : 6, R.b ? R.b.H / 2 : 4, 0);
          // 航道
          ctx.strokeStyle = 'rgba(120,190,230,.35)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
          ctx.beginPath();
          for (var i = 0; i <= b2.W; i += 2) {
            var q = T(b2, i, b2.H / 2 + Math.sin(i / 3) * 4, R);
            if (i === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
          }
          ctx.stroke(); ctx.setLineDash([]);
          /* 漂流艇甲板：**贴图**（assets/ui/boat/raft_deck.png，自绘，见该目录 NOTICE.md；
             配色从官方预览图 multi_v3_02-raft_preview.png 的甲板区域逐点采样）
             —— 用户口径：「船的底图（甲板）和推进器的 UV 都没绘制，全是透明的」。
             画法：甲板矩形 = layout() 记下的官方装置簇包围盒（hull 偏移，与 terrainOK 同一套），
             逐行取「这一行四个角」的投影四边形，把贴图里对应的那一条带**轴对齐**铺进该行的
             外接矩形，再裁剪到四边形里 ——
               · 木板缝跟着格子走（一行一贴、行缝与甲板分块对齐）；
               · 只有缩放与平移，**不旋转**，格距随相机变化时贴图自动跟着缩放；
               · 四边形的邻边行与行共用，中间不会露缝。 */
          var bx = boat.x, by = boat.y;
          var dax = Math.round(bx), day = Math.round(by);
          var hx0 = dax + hull.x0, hx1 = dax + hull.x1;
          var hy0 = day + hull.y0, hy1 = day + hull.y1;
          function deckQuad(qx0, qy0, qx1, qy1) {
            return [R.proj(qx0, qy0, 0), R.proj(qx1 + 1, qy0, 0),
                    R.proj(qx1 + 1, qy1 + 1, 0), R.proj(qx0, qy1 + 1, 0)];
          }
          function quadPath(qd) {
            ctx.beginPath(); ctx.moveTo(qd[0][0], qd[0][1]);
            ctx.lineTo(qd[1][0], qd[1][1]); ctx.lineTo(qd[2][0], qd[2][1]); ctx.lineTo(qd[3][0], qd[3][1]);
            ctx.closePath();
          }
          function quadBox(qd) {
            var mnx = qd[0][0], mxx = qd[0][0], mny = qd[0][1], mxy = qd[0][1];
            for (var qi2 = 1; qi2 < 4; qi2++) {
              if (qd[qi2][0] < mnx) mnx = qd[qi2][0];
              if (qd[qi2][0] > mxx) mxx = qd[qi2][0];
              if (qd[qi2][1] < mny) mny = qd[qi2][1];
              if (qd[qi2][1] > mxy) mxy = qd[qi2][1];
            }
            return [mnx, mny, mxx - mnx, mxy - mny];
          }
          var deckQ = deckQuad(hx0, hy0, hx1, hy1);
          // 船底投影：贴海面的一层暗影（甲板才不会像一块贴纸）
          ctx.save();
          ctx.translate(0, Math.max(2, TT * .12));
          quadPath(deckQ); ctx.fillStyle = 'rgba(4,20,34,.30)'; ctx.fill();
          ctx.restore();
          var deckIm = tex(DECK_TEX);
          if (deckIm && deckIm._ok) {
            var rowN = hy1 - hy0 + 1, shp = deckIm.naturalHeight / Math.max(1, rowN);
            for (var ry = 0; ry < rowN; ry++) {
              var rq = deckQuad(hx0, hy0 + ry, hx1, hy0 + ry), rb = quadBox(rq);
              ctx.save(); quadPath(rq); ctx.clip();
              ctx.drawImage(deckIm, 0, ry * shp, deckIm.naturalWidth, shp, rb[0], rb[1], rb[2], rb[3]);
              ctx.restore();
            }
          } else {
            /* 贴图还没解码完（首帧）：先铺一层木色 —— 甲板**任何时刻都不能是透明的** */
            quadPath(deckQ); ctx.fillStyle = '#d9c49a'; ctx.fill();
          }
          /* 船舷：沿甲板四边形描一圈深色 + 内侧一道亮边（给出船的轮廓与甲板厚度） */
          quadPath(deckQ);
          ctx.strokeStyle = 'rgba(16,32,54,.92)'; ctx.lineWidth = Math.max(2, TT * .075); ctx.stroke();
          ctx.strokeStyle = 'rgba(228,238,250,.35)'; ctx.lineWidth = Math.max(1, TT * .025); ctx.stroke();
          /* 基础浮板：亮色平台 + 血条；被摧毁的格画成深水黑洞（官方：退场后该格变深水） */
          floats.forEach(function (f) {
            var fx = Math.round(bx) + f.dx, fy = Math.round(by) + f.dy;
            var qf = T(b2, fx, fy, R);
            if (f.alive) {
              /* 贴地薄板（原来是一块悬空菱形纯色面）；再加两道金属包边，
                 跟随相机放大 6 倍后一眼能看出这是块「拼接浮板」而不是一块色块。 */
              drawSlab(ctx, R, fx, fy, '#c8a86a', 0.84, 0.16);
              ctx.strokeStyle = 'rgba(70,52,30,.75)'; ctx.lineWidth = Math.max(1, TT * .03);
              ctx.beginPath();
              ctx.moveTo(qf[0] - TT * .36, qf[1] - TT * .07); ctx.lineTo(qf[0] - TT * .06, qf[1] + TT * .08);
              ctx.moveTo(qf[0] + TT * .06, qf[1] - TT * .08); ctx.lineTo(qf[0] + TT * .36, qf[1] + TT * .07);
              ctx.stroke();
              ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(qf[0], qf[1] - TT * .5); ctx.lineTo(qf[0] + TT * .5, qf[1]);
              ctx.lineTo(qf[0], qf[1] + TT * .25); ctx.lineTo(qf[0] - TT * .5, qf[1]);
              ctx.closePath(); ctx.stroke();
              var w0 = TT * .56, hpk = Math.max(0, Math.min(1, f.hp / f.maxHp));
              ctx.fillStyle = 'rgba(0,0,0,.6)';
              ctx.fillRect(qf[0] - w0 / 2 - 1, qf[1] - TT * .78, w0 + 2, 4);
              ctx.fillStyle = hpk > .5 ? '#f0c060' : '#e05050';
              ctx.fillRect(qf[0] - w0 / 2, qf[1] - TT * .78, w0 * hpk, 2.5);
            } else {
              /* 被摧毁：该格变深水黑洞（路径要自己重建，不能复用上面那块板子的路径） */
              ctx.beginPath();
              ctx.moveTo(qf[0], qf[1] - TT * .5); ctx.lineTo(qf[0] + TT * .5, qf[1]);
              ctx.lineTo(qf[0], qf[1] + TT * .25); ctx.lineTo(qf[0] - TT * .5, qf[1]);
              ctx.closePath();
              ctx.fillStyle = 'rgba(10,26,48,.92)'; ctx.fill();
              ctx.strokeStyle = 'rgba(120,190,230,.5)'; ctx.lineWidth = 1; ctx.stroke();
            }
          });
          /* 全手动推进器：**贴图**（assets/ui/boat/thruster.png，自绘，见该目录 NOTICE.md；
             形态取自官方预览图 multi_v3_02-raft_preview.png 里「金色鼓形叶轮 + 钢制护罩 +
             两侧蓝导轨」的手动推进器，配色同样从那张图上采样）。
             贴图按格距 ts 缩放、以格心为底边中点向上抬一点，**轴对齐不旋转**。
             箭头画的是 **th.dir = 推力方向**（不是黑板朝向）：它回答「打它会往哪边推」，
             箭头指着船将被推走的方向，正好对应用户口径「打哪边、往反方向走」。 */
          var ARROW = ['▲', '▶', '▼', '◀'];
          thrusters.forEach(function (th) {
            var tgx = Math.round(bx) + th.x, tgy = Math.round(by) + th.y;
            var q3 = T(b2, tgx, tgy, R);
            var ts = R.tileSize(Math.max(0, Math.min(b2.W - 1, tgx)), Math.max(0, Math.min(b2.H - 1, tgy)), 0) || TT;
            var broken = th.downT > 0;
            /* 贴图铺在该格上：宽度略小于格距（相邻两台之间留缝，看得出是一台一台的），
               高度按 0.72 的抬高量上移 —— 抬太多会看着像漂在上一格，抬太少又没有立体感。 */
            var tw = ts * .90, thh = ts * .90;
            var tx0 = q3[0] - tw / 2, ty0 = q3[1] - thh * .72;
            var tim = tex(THR_TEX);
            if (tim && tim._ok) {
              ctx.save();
              if (broken) ctx.globalAlpha = .42;                 // 受损停机：整体压暗
              ctx.drawImage(tim, tx0, ty0, tw, thh);
              ctx.restore();
              if (th.hitFlash > 0) {                              // 被打击的瞬间亮一下
                ctx.save(); ctx.globalAlpha = Math.min(.5, th.hitFlash * 3);
                ctx.fillStyle = '#ffe6a0';
                ctx.beginPath(); ctx.ellipse(q3[0], ty0 + thh * .5, tw * .46, thh * .42, 0, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
              }
              if (broken) {                                       // 停机：红叉
                ctx.strokeStyle = 'rgba(255,90,70,.9)'; ctx.lineWidth = Math.max(2, ts * .07);
                ctx.beginPath();
                ctx.moveTo(tx0 + tw * .26, ty0 + thh * .28); ctx.lineTo(tx0 + tw * .74, ty0 + thh * .72);
                ctx.moveTo(tx0 + tw * .74, ty0 + thh * .28); ctx.lineTo(tx0 + tw * .26, ty0 + thh * .72);
                ctx.stroke();
              }
            } else {
              /* 贴图未就绪：退回一个深色金属底座 + 桨叶，保证推进器永远可见 */
              ctx.beginPath();
              ctx.moveTo(q3[0], q3[1] - ts * .42); ctx.lineTo(q3[0] + ts * .42, q3[1]);
              ctx.lineTo(q3[0], q3[1] + ts * .21); ctx.lineTo(q3[0] - ts * .42, q3[1]);
              ctx.closePath();
              ctx.fillStyle = broken ? '#4a1f1f' : (th.hitFlash > 0 ? '#6d5a24' : '#3c4148');
              ctx.fill();
              ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = Math.max(1, ts * .02); ctx.stroke();
              var rr = ts * .26;
              ctx.save(); ctx.translate(q3[0], q3[1] - ts * .1);
              for (var bld = 0; bld < 4; bld++) {
                ctx.rotate(Math.PI / 2);
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(rr, -rr * .34); ctx.lineTo(rr, rr * .34); ctx.closePath();
                ctx.fillStyle = broken ? 'rgba(255,106,74,.5)' : (th.hitFlash > 0 ? 'rgba(255,214,102,.95)' : 'rgba(140,180,210,.85)');
                ctx.fill();
              }
              ctx.restore();
            }
            /* 推力方向箭头（0=上 1=右 2=下 3=左）：画在推进器上沿 */
            ctx.fillStyle = broken ? '#ff6a4a' : '#18b7f0';
            ctx.font = 'bold ' + Math.round(ts * .3) + 'px sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(broken ? '✕' : (ARROW[th.dir] || '▲'), q3[0], ty0 - ts * .08);
            if (th.hp < th.maxHp && !broken) {
              ctx.fillStyle = 'rgba(0,0,0,.6)';
              ctx.fillRect(q3[0] - ts * .28, ty0 - ts * .28, ts * .56, 3);
              ctx.fillStyle = '#ffb020';
              ctx.fillRect(q3[0] - ts * .28, ty0 - ts * .28, ts * .56 * Math.max(0, th.hp / th.maxHp), 3);
            }
          });
          /* 赛段终点标记：官方「画面右侧的 ✪ 标志将会指示本赛段终点的位置。当该标志出现多个时，
             意味着终点信标塔近在眼前！」——本赛段用金色 ✪，剩余赛段用小星号排在其后。 */
          syncSeg();
          var qb = T(b2, beacon.x, beacon.y, R);
          var isLast = seg >= segs;
          /* 官方 enemy_4040_mugoal「终点信标塔」：海面上的浮动平台 + 中央天线塔。
             跟随相机放大后这个目标物必须看得见 —— 画一块浮台 + 一根桅杆 + 顶端信号灯。 */
          ctx.beginPath();
          ctx.moveTo(qb[0], qb[1] - TT * .5); ctx.lineTo(qb[0] + TT * .5, qb[1]);
          ctx.lineTo(qb[0], qb[1] + TT * .25); ctx.lineTo(qb[0] - TT * .5, qb[1]);
          ctx.closePath();
          ctx.fillStyle = 'rgba(96,78,54,.95)'; ctx.fill();
          ctx.strokeStyle = 'rgba(255,215,0,.7)'; ctx.lineWidth = Math.max(1, TT * .03); ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(qb[0], qb[1] - TT * .1); ctx.lineTo(qb[0], qb[1] - TT * 1.5);
          ctx.strokeStyle = 'rgba(210,210,214,.9)'; ctx.lineWidth = Math.max(1.5, TT * .05); ctx.stroke();
          ctx.beginPath(); ctx.arc(qb[0], qb[1] - TT * 1.5, Math.max(2, TT * .09), 0, Math.PI * 2);
          ctx.fillStyle = isLast ? '#ffe680' : 'rgba(244,183,41,.85)'; ctx.fill();
          ctx.fillStyle = isLast ? 'rgba(255,215,0,.95)' : 'rgba(244,183,41,.75)';
          ctx.beginPath(); ctx.moveTo(qb[0], qb[1] - TT * 3); ctx.lineTo(qb[0] + TT * .6, qb[1]); ctx.lineTo(qb[0] - TT * .6, qb[1]); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#111'; ctx.font = 'bold ' + Math.round(TT * .4) + 'px sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('✪', qb[0], qb[1] - TT * 1.2);
          /* 官方「方向标记」：指向通向下一个赛段或终点的方向 —— 画在漂流艇上方，
             与「✪ 赛段终点」配合使用（✪ 给位置，方向标记给朝向）。 */
          var qm = T(b2, Math.round(bx), Math.round(by) - boat.h / 2 - 1, R);
          var mdx = beacon.x - boat.x, mdy = beacon.y - boat.y;
          var mface = dirTo(mdx, mdy);
          ctx.save();
          ctx.translate(qm[0], qm[1]);
          ctx.rotate([-Math.PI / 2, 0, Math.PI / 2, Math.PI][mface] || 0);
          ctx.fillStyle = 'rgba(24,183,240,.92)';
          ctx.beginPath();
          ctx.moveTo(TT * .55, 0); ctx.lineTo(-TT * .25, TT * .42);
          ctx.lineTo(-TT * .05, 0); ctx.lineTo(-TT * .25, -TT * .42);
          ctx.closePath(); ctx.fill();
          ctx.restore();
          var remain = Math.max(0, segs - seg);
          for (var ri2 = 0; ri2 < Math.min(4, remain); ri2++) {
            ctx.fillStyle = 'rgba(244,183,41,.85)';
            ctx.font = 'bold ' + Math.round(TT * .3) + 'px sans-serif';
            ctx.fillText('✪', qb[0] + TT * .8 * (ri2 + 1), qb[1] - TT * (2.6 - ri2 * .25));
          }
        },
        result: function () {
          syncSeg();
          var down = 0; thrusters.forEach(function (th) { if (th.downT > 0) down++; });
          return {
            label: '障碍漂航',
            extra: '得分 ' + Math.round(score) + '（赛段 ' + seg + '/' + segs +
              '，漂流艇耐久 ' + Math.round(boat.hp) + '/' + boat.maxHp +
              (down ? '，' + down + ' 台推进器停机' : '') + '）　·　官方航段 ' +
              (segList[Math.min(segList.length - 1, seg - 1)] || {}).id
          };
        }
      };
    }
  };

  w.BModes = M;
})(window);