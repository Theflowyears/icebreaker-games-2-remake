/* ==========================================================================
   促融共竞 · 战斗引擎
   规则依据：PRTS 促融共竞「项目规则书」+ 明日方舟战斗规则
   ========================================================================== */
(function (w) {
  'use strict';
  var F = w.BF, M = w.BM;
  var WALK_EXTRA = { end: 1, end_cooperate: 1, start: 1, start_cooperate: 1, telin: 1, telout: 1, flystart: 1 };

  /* 官方音效触发（样本名见 js/core/sfx.js 的 SAMPLE 表；缺样本时自动退回合成音） */
  function sfx(n) { try { if (w.SFX && w.SFX.play) w.SFX.play(n); } catch (e) { } }

  /* ---------------- 确定性伪随机（联机出怪包固定用） ----------------
     mulberry32：同一个 seed 在任何一端都给出同一串序列。
     联机时房主抽一个 seed 广播给对端，两边的出怪包才会完全一致。      */
  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** 指定了合法 seed → mulberry32；否则退回原生 Math.random（Battle 构造期见下面的「默认种子」） */
  function seeded(seed) { return (typeof seed === 'number' && seed > 0) ? mulberry32(seed) : Math.random; }
  /* 稳定字符串哈希（FNV-1a 32 位）：给「既没传 opts.seed、关卡官方 JSON 也没有 randomSeed」的对局
     兜一个**默认种子**。必须是纯函数：同一个 stageId 在任何一端、任何一次进关都得到同一个种子，
     否则第 59 轮之前的毛病会回来 —— this.rnd 退化成 Math.random，「携带物发技力」「弹药 50% 不消耗」
     两处会吃掉全局随机流，单机两次结果不同、联机两端也对不齐。 */
  function hashSeed(s) {
    var h = 0x811C9DC5 >>> 0;
    s = String(s == null ? '' : s);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return (h >>> 0) || 0x9E3779B9;
  }

  function walkable(grid, x, y) {
    if (y < 0 || x < 0 || y >= grid.length || x >= grid[0].length) return false;
    var c = grid[y][x];
    return c[3] !== 0 || WALK_EXTRA[c[0]] === 1;
  }
  function tileAt(grid, x, y) {
    if (y < 0 || x < 0 || y >= grid.length || x >= grid[0].length) return null;
    return grid[y][x];
  }
  function buildable(grid, x, y, isMelee) {
    var c = tileAt(grid, x, y); if (!c) return 0;
    var b = c[2];
    if (b === 3) return 3;
    if (b === 1) return isMelee ? 1 : 0;
    if (b === 2) return isMelee ? 0 : 2;
    return 0;
  }

  /* ---------------- 帧对齐的计时容差（1e-9） ----------------
     参考实现 server/sim/ai.js:84 attackCountdown()：1 秒按 30 帧被减 30 次 1/30 之后
     剩 2.2e-16 > 0，于是「攻击间隔正好是整数帧」的单位每次都会晚一帧出手（1 秒间隔
     变成 1.033 秒，慢 3.3%）。参考实现用「差值在 1e-9 以内即归零」修掉它；
     同理 DP / 技力的浮点累加也用 1e-9 判定「刚好够」（参考 deploy.js:216
     `ps.dp + 1e-9 < cost`）。 */
  var EPS = 1e-9;
  /** 冷却倒计时：落在 1e-9 以内即视为归零（保证整数帧的攻击间隔准时出手） */
  function tickCd(cd, dt) {
    if (!(cd > 0)) return cd;
    var left = cd - dt;
    return left > EPS ? left : 0;
  }
  /** 数值比较：a 是否「够」b（浮点容差） */
  function enough(a, b) { return (a || 0) + EPS >= (b || 0); }

  /* 官方阻挡半径平方（参考 server/sim/constants.js:36-37 BLOCK_RADIUS_SQ）：
     地面 0.70709997（格子的外接圆）· 空中 0.8944 · 装置 0.4472 */
  var BLOCK_R_SQ = { ground: 0.49999037, fly: 0.79995137, device: 0.4472 * 0.4472 };

  /* ==========================================================================
     Battle
     ========================================================================== */
  function Battle(opts) {
    opts = opts || {};
    this.opts = opts;
    // 出怪包随机源：opts.seed（联机同步用）> 关卡官方 randomSeed > stageId 哈希默认种子（见 hashSeed）
    this.seed = (typeof opts.seed === 'number' && opts.seed > 0) ? (opts.seed >>> 0) : 0;
    // 干员 uid 序列：联机时两端各自本地自增同一条序列 → uid 一一对应
    this.opUidSeq = opts.opUidBase || 1000;
    this.blockSeq = 0;          // 阻挡序号（enforceBlock 从最后挡进来的开始释放）
    this.mode = opts.mode || (w.CR_LEVEL_BY_ID[opts.stageId] && w.CR_LEVEL_BY_ID[opts.stageId].project) || 'normal';
    this.styles = opts.styles || { A: 'basic', B: 'basic' };
    this.stageId = opts.stageId;
    this.segIdx = 0;
    this.segTime0 = 0;
    /* 官方关卡 JSON 自带 randomSeed：官方客户端就是用它决定每波随机出怪包的。
       本作原来单机走 Math.random()（每次进关出怪都不同），现在默认沿用官方种子 ——
       同一关每次进都是同一套出怪，与官方一致；联机仍由 opts.seed 覆盖。
       注意：出怪表是在 loadLevel 里建的，所以种子必须在 loadLevel **之前**就位。 */
    var lvData = w.CR.LevelData(opts.stageId);
    var lvSeed = lvData && lvData.raw && lvData.raw.seed;
    if (!this.seed && lvSeed > 0) this.seed = lvSeed >>> 0;
    /* 【第 59 轮】默认种子：opts.seed（联机广播）> 关卡官方 randomSeed > stageId 哈希。
       以前两者都没有时 this.rnd === Math.random ⇒ 局内随机不可复现（见 hashSeed 注释）。 */
    if (!this.seed) this.seed = hashSeed(this.stageId || ('mode:' + this.mode));
    this.rnd = seeded(this.seed);
    // 关卡数据载入（构造期与障碍漂航「航段热切换」共用同一条路径）
    this.loadLevel(lvData);

    this.time = 0;
    this.phase = 1;
    this.phaseTime = 0;
    /* 阶段时限：官方关卡 JSON 的 options.maxPlayTime 优先（例如阵地足球 300 秒、漂航教学 80 秒），
       没有该字段时用项目默认值（常规 160 / 其它 180）。 */
    var mp = this.L && this.L.options && this.L.options.maxPlayTime;
    this.phaseLimit = (typeof mp === 'number' && mp > 0) ? mp : (this.mode === 'normal' ? 160 : 180);
    this.paused = false;
    this.speed = 1;
    this.finished = false;
    this.result = null;
    this.rest = 0;
    this.inRest = false;
    this.events = [];
    this.log = [];
    this.uidSeq = 1;
    this.markerCd = 0;
    this.pauseCd = 0;
    this.pendingPause = null;
    // 开战门控：所有开战前演出（身份展示 / 阶段任务）结束后才走时间、出怪、回费
    this.started = false;
    /* 模式级全局规则（官方「项目规则书」）
       - costRaise       再部署涨费（常规 2；阵地足球「再部署时不再增加部署费用消耗」→ 0）
       - redeployMul     再部署时间倍率（阵地足球「再部署时间减半」→ 0.5）
       - spCostMul       技力需求倍率（阵地足球「技力需求-20%」→ 0.8）
       - spRateMul       技力自然回复倍率（阵地足球「自然回复速度翻倍」→ 2）
       - limitOverride   可部署数量（堡垒守御「最多携带 12 名干员」）
       - noCostRegen     部署费用不自然回复（堡垒守御高级赛） */
    this.rule = {
      costRaise: 2, redeployMul: 1, spCostMul: 1, spRateMul: 1,
      limitOverride: 0, noCostRegen: false
    };
    /* 官方「额外增益效果」：第一阶段结束后击倒补给员获得的那一项。
       tier 为 1.5 / 2.0 时是「专项增益效果提升 / 大幅度提升」，作用于比赛风格(身份专项)的正面数值 */
    this.supplyBuff = null;
    this.styleTierMul = 1;

    var opt = this.L.options || {};
    /* 官方关卡 runes（全局修正）：ALL 恒生效，NORMAL=初级赛，FOUR_STAR=高级赛
       见 data/level-runes.js 与 构建/build_level_runes.js */
    this.runes = this.mergeRunes();
    this.sharedIds = {};
    (this.runes.shared || []).forEach(function (id) { this.sharedIds[id] = 1; }, this);
    var life = (this.runes.life != null) ? this.runes.life : this.meta.life;
    var limAdd = this.runes.lim || 0;
    /* 硬上限：runes.maxCost（官方 max_cost_ceil）> 关卡 options.maxCost */
  var maxCost = this.runes.maxCost || this.meta.maxCost || opt.maxCost || 99;
  /* 自然回复上限：官方 cbuff_max_cost 的 max_cost，到点停止自然回复（击杀/技能给的费用不受它限制） */
  var costCap = this.runes.costCap || maxCost;
    this.sides = {};
    ['A', 'B'].forEach(function (k) {
      this.sides[k] = {
        key: k, cost: this.meta.initCost, maxCost: maxCost, costCap: costCap,
        life: life, maxLife: life, limit: Math.max(1, this.meta.limit + limAdd), dead: false, respawn: 0,
        kills: 0, donated: 0, requested: 0, reqCd: 0, deck: [], donations: 0,
        wantSpeed: 1, speedAck: 0,
        style: this.styles[k] || 'basic', itemUsed: false, score: 0,
        // 战后评价用的累计统计（官方「战后评价一览」的判定依据）
        stats: {
          dmgMelee: 0, dmgRanged: 0, taken: 0, healed: 0,
          deploys: 0, skillUses: 0, donated: 0, received: 0,
          lifeLost: 0, collapses: 0, distinct: {}
        }
      };
    }, this);

    this.ops = [];
    this.enemies = [];
    this.effects = [];
    this.projectiles = [];
    this.objective = { p1: 0, p2: 0, adv: 0, kills: 0, killsOf: 0, bossDmg: 0, bossMax: 0, rescued: 0, score: 0, waves: 0, occupied: 0, escort: 0 };
    this.buildDecks(opts.lineups);
    this.modeInit();
    if (this.modeObj && this.modeObj.start) this.modeObj.start();
  }

  /* ---------- 关卡载入（构造期 + 障碍漂航航段热切换共用） ---------- */
  /** d = { meta, raw }；meta 为 null 时沿用当前比赛项目的 meta */
  Battle.prototype.loadLevel = function (d) {
    if (!d || !d.raw) throw new Error('关卡数据缺失');
    if (d.meta) this.meta = d.meta;
    this.L = d.raw;
    this.W = this.L.w; this.H = this.L.h;
    this.grid = this.L.grid;
    this.routes = (this.L.routes || []).map(function (r) { return { pts: r.pts, fly: r.fly, stat: r.stat }; });
    this.moveMul = (this.L.options && this.L.options.moveMultiplier) || 0.5;
    this.runes = this.mergeRunes();
    this.sharedIds = {};
    (this.runes.shared || []).forEach(function (id) { this.sharedIds[id] = 1; }, this);
    this.buildGoals();
    this.buildTileFX();
    this._remap = {};
    /* 官方 branches / extraRoutes（cooperate_get_branch，见下方 loadBranches） */
    this.loadBranches();
    /* 官方 env_system_new 环境系统（沙尘暴等，见下方 loadEnv） */
    this.loadEnv();
    this.spawnQueue = this.buildSpawns();
    this.spawned = 0;
    this.segTime0 = this.time || 0;
    this.totalEnemies = this.spawnQueue.reduce(function (a, s) { return a + (s.n || 1); }, 0);
    this.initTowers();
    /* 官方预置装置实体化：构造期 this.ops 尚未建立（构造函数在 loadLevel 之后才 `this.ops = []`），
       所以首次由 modeInit 负责；航段热切换再次 loadLevel 时这里补建（initDevices 会先清旧的）。 */
    if (this.ops) this.initDevices();
  };
  /* 目标点归属：优先用官方 tile_end_cooperate 地块（data/level-goals.js，构建期从 mapData 抽出）
     —— 官方 Side_A / Side_B 各一个保护目标点；旧的「终点 x 中位数分簇」启发式在只有两个终点时
         会把两边都判给 A 方，导致协作者一侧永远不会被进攻。 */
  Battle.prototype.buildGoals = function () {
    this.goals = { A: {}, B: {} };
    var gt = (w.CR_GOALS || {})[this.L.id] || null;
    if (gt) {
      (gt.A || []).forEach(function (p) { this.goals.A[p.join(',')] = 1; }, this);
      (gt.B || []).forEach(function (p) { this.goals.B[p.join(',')] = 1; }, this);
    }
    if (!Object.keys(this.goals.A).length && !Object.keys(this.goals.B).length) {
      var ends = {};
      (this.routes || []).forEach(function (r) {
        if (!r.pts || !r.pts.length) return;
        var e = r.pts[r.pts.length - 1];
        ends[e[0] + ',' + e[1]] = e;
      });
      var keys2 = Object.keys(ends).map(function (k) { return ends[k]; });
      keys2.sort(function (a, b) { return a[0] - b[0]; });
      if (keys2.length === 1) { this.goals.A[keys2[0].join(',')] = 1; }
      else if (keys2.length > 1) {
        var mid = keys2[Math.floor((keys2.length - 1) / 2)][0];
        keys2.forEach(function (e, i) {
          var toB = (i === keys2.length - 1) || e[0] > mid;
          (toB ? this.goals.B : this.goals.A)[e.join(',')] = 1;
        }, this);
      }
    }
  };
  /* ==========================================================================
     官方地形效果系统（第二十三轮重做）
     数据来源：
       · 关卡 mapData.tiles[*].blackboard（构建期写入 cell[4] → L.tileBB）
       · 关卡 runes map_tile_blackb_assign（芦苇丛的 ignite/extinct/cd/damage/ep_damage）
       · excel skill_table「sktok_mire / 沼泽控制」黑板（-0.05 攻速、-0.05 移速、10 层、value=3）
       · PRTS 关卡页「特殊地形效果」原文（芦苇丛 / 活性源石 / 防御符文 / 医疗符文）
     各效果原文：
       芦苇丛：置于其中的我方单位获得「迷彩」；燃烧的芦苇丛不再提供迷彩，并对其中的我方单位
               每秒造成 40 点法术伤害和 40 灼燃损伤；自生成起每 15 秒点燃周围四格未燃烧的芦苇丛；
               位于燃烧芦苇丛的我方单位可阻止火势扩散；我方单位部署其上合计 20 秒后可熄灭火焰，
               熄灭后 5 秒内不会被点燃。
       沼泽地段：置于其中的干员攻击速度逐渐降低，经过的敌人攻击速度和移动速度逐渐降低。
       活性源石：部署于其上的我军和经过的敌军持续受到伤害，但攻击力和攻速大幅度提升。
       防御符文：部署于其上的我方干员获得防御力提升。
       医疗符文：部署在其上的干员会持续恢复生命。
     ========================================================================== */
  var EP_MAX = 1000;              // 官方 MAX_EP（领袖级敌人 2000）
  var REED_KEYS = { reed: 1, reedf: 1, reedw: 1 };
  /* 官方装置「沼泽控制」（sktok_mire）黑板：attack_speed=-0.05 / move_speed=-0.05 /
     max_stack_cnt=10 / value=3 —— value 即叠层间隔（秒），每层攻速 -5%，最多 10 层。 */
  var TERRA_MIRE = { interval: 3, max: 10, aspd: -5, spd: 0.05 };
  /* 官方异常效果「寒冷」：攻击速度降低（官方值 -30）；已处于寒冷时再次施加 → 转变为「冻结」
     （冻结 = 无法移动 + 缴械，本项目对敌人按「无法行动」处理）。 */
  var COLD_ASPD = -30;

  Battle.prototype.buildTerrain = function () {
    var bb = this.L.tileBB || [];
    var T = this.terra = {
      reed: [], reedMap: {}, mire: [], mireMap: {}, infect: [], defup: [], heal: [],
      quicksand: [], quickMap: {}, creep: [], creepMap: {}, creepGround: {}, quickDef: null, creepTick: 0,
      volcano: [], volspread: [], bb: bb
    };
    for (var y = 0; y < this.H; y++) for (var x = 0; x < this.W; x++) {
      var c = this.grid[y] && this.grid[y][x]; if (!c) continue;
      var k = c[0], b = (c[4] != null) ? bb[c[4]] : null;
      if (REED_KEYS[k]) {
        var r = { x: x, y: y, st: 0, ext: 0, cd: 0, spread: 0, acc: 0 };
        T.reed.push(r); T.reedMap[x + ',' + y] = r;
      } else if (k === 'mire') { T.mire.push({ x: x, y: y }); T.mireMap[x + ',' + y] = 1; }
      else if (k === 'infection' && b) T.infect.push({ x: x, y: y, bb: b, left: (b.duration || 600) });
      else if (k === 'defup' && b) T.defup.push({ x: x, y: y, def: b.def || 0 });
      else if (k === 'healing' && b) T.heal.push({ x: x, y: y, rate: b.HP_RECOVERY_PER_SEC_BY_MAX_HP_RATIO || 0.05 });
      /* 盐漠（IG-S-1）：无法部署我方单位（地块本身 buildableType=NONE），敌方通行时降速并累积坠落计数 */
      else if (k === 'quicksand') { var qc = { x: x, y: y, bb: b }; T.quicksand.push(qc); T.quickMap[x + ',' + y] = 1; if (!T.quickDef) T.quickDef = b; }
      /* 溟痕（IG-3 填陆造海）：地块黑板 mode=1 为「初始溟痕」，mode=0 为待蔓延的可通行地面。
         每 12 秒自然扩散一次；我方单位站在溟痕上可阻止该格扩散（PRTS 装置页原文）。 */
      /* 热泵通道 / 岩浆喷射处（act1multi_rm03）：官方「特殊地形」页原文
           · 热泵通道：每隔一段时间喷出高温气体，对其上的**任何单位**造成无视防御和法抗的伤害
           · 岩浆喷射处：每隔一段时间喷出岩浆，对**周围 8 格内**的我方单位造成大量伤害 */
      else if (k === 'volcano' && b) T.volcano.push({ x: x, y: y, bb: b, t: this._volDelay(b) });
      else if (k === 'volspread' && b) T.volspread.push({ x: x, y: y, bb: b, t: this._volDelay(b) });
      else if (k === 'creep' || k === 'creepf') {
        var cm = b ? b.mode : 0;
        T.creepGround[x + ',' + y] = 1;
        if (cm === 1) { T.creep.push({ x: x, y: y, acc: 0, mode: 1 }); T.creepMap[x + ',' + y] = 1; }
      }
    }
    // 芦苇丛参数：runes 的 map_tile_blackb_assign（堡垒关与 IG-2 都是同一套 key）
    var rt = (this.runes && this.runes.tile) || null;
    T.reedDef = {
      spread: (rt && rt.ignite) || 15,     // ignite_duration = 火势扩散间隔（PRTS 原文「每 15 秒」）
      extinguish: (rt && rt.extinct) || 20,// extinct_duration = 我方单位累计压制时间（原文「合计 20 秒」）
      cd: (rt && rt.cd) || 5,              // cooldown_duration = 熄灭后不可点燃时间
      dmg: (rt && rt.dmg) || 40,           // damage = 每秒法术伤害
      ep: (rt && rt.ep) || 40              // ep_damage = 每秒灼燃损伤
    };
    /* 盐漠黑板（官方 tile_quicksand）：move_speed 0.7 / interval 0.2s / falldown_stack_count 75 */
    if (T.quickDef) {
      T.quickDef = { move_speed: T.quickDef.move_speed != null ? T.quickDef.move_speed : 0.7,
                     interval: T.quickDef.interval || 0.2,
                     count: T.quickDef.falldown_stack_count || 75 };
    }
    /* 溟痕参数来自官方装置「溟痕」（trap_061_creep，技能消耗 12s）与 PRTS 装置页原文：
       每 12 秒向相邻的非特殊地形可通行地面自然扩散一次；
       位于其上的我方单位每秒受 120 无来源法术持续伤害 + 20 无来源神经损伤；
       位于其上的敌方单位造成的元素损伤翻倍。 */
    T.creepDef = { interval: 12, dmg: 120, ep: 20, kind: 'SANITY' };
    // 兼容旧接口：tileFX 仍指向芦苇丛数组
    this.tileFX = T.reed.length ? { def: T.reedDef, cells: T.reed, map: T.reedMap } : null;
    // 单位地形状态初始化
    (this.ops || []).forEach(function (o) { o.mireStack = 0; o.mireT = 0; });
  };
  /** 兼容旧名 */
  Battle.prototype.buildTileFX = function () { this.buildTerrain(); };
  /* ---------------- 局内统一随机源（确定性硬规则） ----------------
     参考项目 AGENTS.md 的硬规则「sim 里不许出现 Math.random」。本作第 59 轮起：
       · seed 恒存在（opts.seed > 关卡官方 randomSeed > stageId 哈希，见 hashSeed）；
       · 引擎里所有局内随机一律走 this.rand()（原来是 (this.rnd || Math.random)()，
         而 this.rnd 在无种子时**就是** Math.random，等于没有兜底）。
     联机两端：opts.seed 由服务器下发给两端，因此 rand 序列逐帧一致。 */
  Battle.prototype.rand = function () {
    if (typeof this.rnd !== 'function') this.rnd = seeded(this.seed || hashSeed(this.stageId || ''));
    return this.rnd();
  };

  /* ---------------- 攻击前瞻（引擎侧「起手」） ----------------
     渲染侧要的就是「冷却归零**之前**，这一刀已经开始挥了」这一段窗口。引擎只负责给出
     状态与时刻，不碰任何动画/绘制代码（anim.js / render.js 由另一条线接，接线清单见
     文档/90-引擎还原收尾.md §5）。

     ① 墙钟前摇：W = hit × atkInterval / clipDuration
        · hit / clipDur 来自 游戏/data/chibi-anim-data.json 的 <单位>.atk = {clip,dur,hit}
          （构建/build_chibi_animdata.js 解析官方 .skel 事件轨得到；anim.js 在启动时 fetch，
           引擎通过公开 API BAnim.animData() / BAnim.durOf() / BAnim.hitOf() 读取）。
        · 干员按 facing 取 front/back 节点；敌人按 key（含 _2/_a 后缀按 anim.js 同一套规则剥）。
        · **取不到就退化**：返回 0 ⇒ windupT 恒为 0、atkWindup 恒为 false，
          与改动前完全一致，绝不抛异常。
        · W 上限 0.9 × atkInterval：起手窗口不允许吃掉整个攻击间隔。

     ② 状态字段（每 tick 刷新，只读）：
        u.windupT      距命中帧（= 冷却归零）还剩几秒；0 表示不在起手里
        u.windupTotal  本次起手窗口长度 W
        u.atkWindup    布尔，= windupT > 0（渲染侧最省事的判断）
        u.windupHitAt  命中帧的比赛时刻 = this.time + u.cd（渲染层要做精确对齐时用它）

     ③ 命中帧与硬控：命中帧就是 u.cd 归零那一帧。硬控（晕眩 / 冻结 / 麻痹）在命中帧之前
        到来 ⇒ cancelWindup() 让这一刀作废（不造成伤害、不进命中特效、技力/弹药副作用也不走），
        并把剩余窗口补满到 W（= 控制结束后**重新起手**，必须再走完一次完整前摇才会命中）。
        没有硬控时这条路径完全不改变任何时序 ⇒ 攻击频率与改动前逐帧一致。 */
  Battle.prototype.windupOf = function (u, iv) {
    if (!u) return 0;
    var A = w.BAnim;
    if (!A || typeof A.animData !== 'function') return 0;
    var D = null; try { D = A.animData(); } catch (e) { D = null; }
    if (!D) return 0;                                   // 数据还没 fetch 完 → 优雅退化
    var node = null;
    try {
      if (u.kind === 'op' || u.charId) {
        var o = D.op && u.charId && D.op[u.charId];
        if (o) node = ((u.facing === -1 || u.facing === 3) && o.back) ? o.back : (o.front || o.back || null);
      }
      if (!node) {
        var id = u.eid || u.key;
        if (id && D.enemy) {
          node = D.enemy[id] || null;
          if (!node && typeof A.enemyEntry === 'function') { var ee = A.enemyEntry(id); if (ee && D.enemy[ee.id]) node = D.enemy[ee.id]; }
        }
      }
    } catch (e2) { node = null; }
    if (!node || !node.atk) return 0;
    var clip = node.atk.clip, dur = 0, hit = 0;
    try {
      if (typeof A.durOf === 'function' && typeof A.hitOf === 'function') {
        var rec = { durMap: {}, hits: {} };
        if (clip) {
          rec.durMap[clip] = node.atk.dur || 0;
          if (node.hit && node.hit[clip]) rec.hits[clip] = node.hit[clip];
        }
        dur = A.durOf(rec, clip) || 0;
        hit = A.hitOf(rec, clip, dur) || 0;              // 无命中帧事件时 hitOf 退回片段中点
      }
    } catch (e3) { dur = 0; hit = 0; }
    if (!(dur > 0)) dur = node.atk.dur > 0 ? node.atk.dur : 0;
    if (!(hit > 0)) hit = node.atk.hit > 0 ? node.atk.hit : 0;
    if (!(dur > 0) || !(hit > 0)) return 0;
    if (!(iv > 0)) iv = u.atkInterval > 0 ? u.atkInterval : 0;
    if (!(iv > 0)) return 0;
    var W = hit * iv / dur;
    if (!(W > 0) || !isFinite(W)) return 0;
    return Math.min(W, iv * 0.9);
  };
  /** 刷新起手状态（每个攻击 tick 调一次；纯读 cd，不改任何时序）。返回 windupT。 */
  Battle.prototype.tickWindup = function (u) {
    if (!u) return 0;
    var iv = 0;
    try { iv = (u.kind === 'op') ? this.calc(u).atkInterval : this.eAtkInt(u); } catch (e) { iv = 0; }
    if (!(iv > 0)) iv = u.atkInterval > 0 ? u.atkInterval : 1;
    if (u.windupIv !== iv) { u.windupIv = iv; u.windupW = this.windupOf(u, iv); }
    var W = u.windupW || 0;
    if (!(W > 0)) { u.windupT = 0; u.windupTotal = 0; u.atkWindup = false; return 0; }
    var cd = u.cd > 0 ? u.cd : 0;
    u.windupTotal = W;
    u.windupT = (cd > 0 && cd < W) ? cd : 0;
    u.atkWindup = u.windupT > 0;
    u.windupHitAt = +(this.time + cd).toFixed(4);
    return u.windupT;
  };
  /** 起手中被硬控打断：这一刀作废并「重新起手」。返回是否真的打断了一次起手。 */
  Battle.prototype.cancelWindup = function (u) {
    if (!u || !(u.windupT > 0)) return false;
    u.windupBreak = (u.windupBreak || 0) + 1;
    u.atkBreak = u.windupBreak;                 // 兼容旧命名
    u.windupT = 0; u.atkWindup = false;
    var W = u.windupTotal || u.windupW || 0;
    if (W > 0 && !(u.cd > W)) u.cd = W;         // 重新起手 = 从起手起点重来
    return true;
  };

  /** 热泵通道 / 岩浆喷射处的下次喷发间隔（官方黑板 cd_min / cd_max，取确定性随机） */
  Battle.prototype._volDelay = function (bb) {
    var lo = bb.cd_min != null ? bb.cd_min : 10, hi = bb.cd_max != null ? bb.cd_max : lo;
    if (hi <= lo) return lo;
    return lo + (hi - lo) * this.rand();
  };

  /** 点燃某格芦苇丛（官方「一点就着」：火焰来源的伤害落在地块上即点燃） */
  Battle.prototype.igniteTile = function (gx, gy) {
    if (!this.terra) return false;
    var c = this.terra.reedMap[Math.round(gx) + ',' + Math.round(gy)];
    if (!c || c.st !== 0) return false;
    c.st = 1; c.ext = 0; c.spread = 0; c.acc = 0;
    this.push({ t: 'ignite', x: c.x, y: c.y, side: 'B' });
    return true;
  };

  /* ---------------- 元素损伤（官方「元素」系统，本轮只做灼燃 FIRE） ----------------
     官方：MAX_EP 默认 1000，领袖级敌人 2000；元素值降到 0 触发「元素损伤爆发」；
     灼燃损伤爆发：持续 10s，爆发期间法术抗性 -20（直接加算）；
       角色类我方单位立刻受到 1200 点无来源法术普通伤害；
       其他单位立刻受到 7000 点无来源元素普通伤害。
     爆发冷却期间所有元素值不再损失，爆发结束后元素值回满。 */
  /** 格子高度层级（0 低地 / 1 高台）——heal 等特效需要它，第二十三轮补上
      （此前 Battle 上根本没有这个方法，任何走 heal() 的效果都会抛异常） */
  Battle.prototype.heightAt = function (x, y) {
    var c = this.grid[y] && this.grid[y][x];
    return c ? (c[1] || 0) : 0;
  };
  Battle.prototype.epMax = function (u) { return (u.kind === 'enemy' && u.boss) ? 2000 : EP_MAX; };
  /* ==========================================================================
     官方敌人技能系统（第二十五轮）
     数据：enemy_database 的 skills[] —— prefabKey + cooldown + initCooldown + blackboard。
     官方没有公开每个 prefab 的触发时机，这里采用统一的通用模型：
       · cd > 0  → 冷却到点且敌人处于交战状态（被阻挡 / 有射程内目标）时触发一次
       · cd <= 0 → 视为常驻特性：攻击强化类直接作用于每一次攻击，光环/动画类忽略
     效果按黑板字段判定（字段语义明确才生效，未识别的 prefab 一律忽略）：
       atk_scale        攻击倍率（持续时间 duration / hit_duration / burn_time，缺省 cd 或 3 秒）
       projectile_range 爆炸半径（AoE 打击范围内我方单位）
       stun             眩晕秒数
       ep_damage_ratio  元素损伤（按该敌人的元素种类）
       sp               技力增减（对范围内我方单位）
       enemy_key        召唤目标（enemy_key / token 等）
       range_radius     效果半径
     家族附加：Devour/Eat 吞噬阻挡者；Invisible* 隐形；Reborn* 复活；TakeOff/FlyUp 起飞；
               Flame/onfire/fire/burn_tile 点燃芦苇丛；cold/frozen 冻结（近似为短眩晕）。
     ========================================================================== */
  var AB_FAMILY = [
    ['devour', /^(Devour|Eat|InitEat)/i],
    ['summon', /^(Summon|Call|FakeCall|spawn|DeadSpawn|BornBugs|bone_born|WildCalling|HeroBomb)/i],
    ['aoe', /(Bomb|boomb|Explosion|DeadBoom|RistarBoom|C4|AOE|Bombard)/],
    ['invisible', /(Invisible)/i],
    ['reborn', /(Reborn)/i],
    ['fly', /^(TakeOff|FallDown|FlyUp|AirSupport)/i],
    ['fire', /(Flame|onfire|^fire$|Arson|burn_tile|FireBreath|DragonFire)/i],
    ['cold', /(cold|Cold|Frozen|frozen|ice)/],
    ['stun', /(stun|Stun|Punch|bash|SelfStun)/],
    ['sp', /^(charge|AddEnergy|Charge$)/i],
    ['atk', /(Attack|Power|Hit|Stab|Slash|Critical|Multi|Cross|biu|Laser|Cannon|shot|Slapshot|slapshot|armorpiercing|Zantetsuken|RockYou|BloodHit)/i]
  ];
  function abFamily(prefab) {
    for (var i = 0; i < AB_FAMILY.length; i++) if (AB_FAMILY[i][1].test(prefab || '')) return AB_FAMILY[i][0];
    return null;
  }
  /** 敌人当前攻击力（含官方技能触发的临时攻击倍率） */
  Battle.prototype.eAtk = function (e) {
    return (e.atk || 0) * (e.abBuff || 1);
  };
  /** 随普攻触发的官方技能（cd <= 0） */
  Battle.prototype.fireOnAttackAbilities = function (e, target) {
    if (!e.abils || !e.abils.length) return;
    for (var i = 0; i < e.abils.length; i++) {
      var a = e.abils[i];
      if (a.onAttack) this.fireEnemyAbility(e, a, target);
    }
  };
  /* ==========================================================================
     敌方技能的**目标解析**：这是「敌人技能不会对空放」的唯一判定入口
     --------------------------------------------------------------------------
     触发分类见 model.js 的 M.abilityTrigger（trig / needsTarget）。
     本方法只回答一个问题：**这个技能现在有没有一个真实可作用的目标**。
     判定顺序与敌人普攻的索敌保持一致（阻挡者优先 → 射程内按 pickAllyTarget）：
       ① 被阻挡 → 阻挡者本人（官方「被阻挡时优先攻击阻挡者」）；
       ② 技能自带半径（projectile_range / range_radius / ability_range_radius）
          → 以敌人中心为圆心、半径内只要有任意我方单位就允许释放（AoE 打的是"那块地"）；
       ③ 远程敌人 → 官方攻击范围（rangeId）内按嘲讽/最后部署选人；
       ④ 近战单体 → 1.5 格内必须有我方单位（官方近战阻挡半径 0.7071，取 1.5 为容差近似）。
     返回 {unit, radius}；没有目标返回 null（调用方保持冷却到点、不触发、不产生任何效果）。
     注：装置（kind==='device'）不参与敌方索敌 —— 官方「盐坨子炮」描述原文就是
         「不容易受到我方单位的攻击」，装置也不会被敌人当成攻击目标。
     ========================================================================== */
  Battle.prototype.enemyAbilityTarget = function (e, a) {
    var bb = (a && a.bb) || {}, i, o;
    var blk = e.blockedBy ? this.opById(e.blockedBy) : null;
    if (blk && !blk.dead && !blk.down) return { unit: blk, radius: 0 };
    var R = bb.projectile_range || bb.range_radius || bb.ability_range_radius || 0;
    var ex = Math.round(e.fx), ey = Math.round(e.fy);
    if (R > 0) {
      var cands = [];
      for (i = 0; i < this.ops.length; i++) {
        o = this.ops[i];
        if (o.dead || o.down || o.side === e.side || o.kind === 'device') continue;
        if (Math.abs(o.x - ex) <= R && Math.abs(o.y - ey) <= R) cands.push(o);
      }
      return cands.length ? { unit: this.pickAllyTarget(e, cands), radius: R } : null;
    }
    if (e.isRanged && e.rangeId) {
      var cells = F.rangeCells(e.rangeId, e.side === 'A' ? 1 : 3), cands2 = [];
      for (i = 0; i < this.ops.length; i++) {
        o = this.ops[i];
        if (o.dead || o.down || o.side === e.side || o.kind === 'device') continue;
        for (var c = 0; c < cells.length; c++) {
          if (o.x === ex + cells[c][0] && o.y === ey + cells[c][1]) { cands2.push(o); break; }
        }
      }
      return cands2.length ? { unit: this.pickAllyTarget(e, cands2), radius: 0 } : null;
    }
    var near = null, nd = 2.25;                 // (1.5 格)²
    for (i = 0; i < this.ops.length; i++) {
      o = this.ops[i];
      if (o.dead || o.down || o.side === e.side || o.kind === 'device') continue;
      var dx = o.x - ex, dy = o.y - ey, d2 = dx * dx + dy * dy;
      if (d2 < nd) { nd = d2; near = o; }
    }
    return near ? { unit: near, radius: 0 } : null;
  };
  /** 敌人每帧跑一次技能冷却（触发分类见 model.js M.abilityTrigger） */
  Battle.prototype.runEnemyAbilities = function (e, dt) {
    if (!e.abils || !e.abils.length || e.dead) return;
    if (e.abBuffT > 0) { e.abBuffT -= dt; if (e.abBuffT <= 0) e.abBuff = 0; }
    if (e.abAspdT > 0) { e.abAspdT -= dt; if (e.abAspdT <= 0) e.abAspd = 0; }
    if (e.spdAbT > 0) { e.spdAbT -= dt; if (e.spdAbT <= 0) e.spdAb = 0; }
    if (e.abDefT > 0) { e.abDefT -= dt; if (e.abDefT <= 0) e.abDef = 0; }
    if (e.invisible > 0) e.invisible -= dt;
    /* 官方「沉默」：无法使用技能（参考-强堡协议-01 §1 状态标志；官方 character_table
       另有 silenceImmune 免疫位，促融的敌人都没开）。技能计时仍在走，只是施放被拦下。 */
    if (e.silence > 0) e.silence -= dt;
    for (var i = 0; i < e.abils.length; i++) {
      var a = e.abils[i];
      /* 官方 hit_interval：技能开启后的持续伤害场（深池焚毁者的火焰、贝斯的锁链） */
      if (a.pend && a.pend.left > 0) {
        a.pend.t -= dt;
        if (a.pend.t <= 0) { a.pend.t = a.pend.iv; a.pend.left--; this.abilityHit(e, a.pend.spec); }
      }
      if (a.onAttack) continue;            // 随普攻触发的在 enemyAttack 里处理
      if (a.trig === 'onDeath') continue;  // 死亡触发的在 killEnemy 里处理
      if (e.silence > 0) continue;         // 沉默期间不施放任何主动技能
      /* 出生即触发类（Summon / Call / Spawn / AppearAnim …）：整场只放一次，不吃冷却门 */
      if (a.trig === 'onSpawn') {
        if (!a.spawned) { a.spawned = true; this.fireEnemyAbility(e, a, null); }
        continue;
      }
      a.t -= dt;
      if (a.t > 0) continue;
      var tgt = null;
      /* 「不会对空放」：needsTarget 的技能必须先解析到实际目标；解析不到就把冷却留在
         到点状态（a.t = 0），下一帧再试 —— 既不空放，也不白白吃掉一次冷却。 */
      if (a.needsTarget) {
        tgt = this.enemyAbilityTarget(e, a);
        if (!tgt) { a.t = 0; continue; }
      }
      a.t = Math.max(1, a.cd || 1);
      this.fireEnemyAbility(e, a, tgt && tgt.unit);
    }
  };
  Battle.prototype.fireEnemyAbility = function (e, a, preset) {
    var self = this, bb = a.bb || {}, fam = abFamily(a.prefab);
    /* 官方黑板 projectile_life_time：弹道/残留场的存活时间（ThunderS1/S2/S3=15、DragonBreath=5） */
    var dur = bb.duration || bb.hit_duration || bb.burn_time || bb.anim_duration || bb.projectile_life_time || a.cd || 3;
    var radius = bb.projectile_range || bb.range_radius || 0;
    var target = preset || null;
    if (!target && e.blockedBy) target = this.opById(e.blockedBy);
    if (!target && e.isRanged && e.rangeId) {
      var cells = F.rangeCells(e.rangeId, e.side === 'A' ? 1 : 3);
      var cands = [];
      for (var i = 0; i < this.ops.length; i++) {
        var o = this.ops[i];
        if (o.dead || o.down || o.side === e.side) continue;
        for (var c = 0; c < cells.length; c++) {
          if (o.x === e.x + cells[c][0] && o.y === e.y + cells[c][1]) { cands.push(o); break; }
        }
      }
      target = this.pickAllyTarget(e, cands);   // 与普攻同一套仇恨顺序（最后部署者优先）
    }
    /* 攻击倍率：给自己挂一个持续 dur 的倍率 */
    if (bb.atk_scale && bb.atk_scale !== 1) {
      e.abBuff = bb.atk_scale; e.abBuffT = dur;
    }
    if (bb.attack_speed) { /* 攻速类：按官方 attack_speed 直接改攻击间隔（百分比） */
      e.abAspd = (e.abAspd || 0) + bb.attack_speed; e.abAspdT = dur;
    }
    /* 官方黑板 atk：**加算**到攻击倍率（PowerHit atk=0.8 → 攻击力 +80%；SandStorm atk=-0.7 → -70%） */
    if (bb.atk) { e.abBuff = (e.abBuff || 1) + bb.atk; e.abBuffT = Math.max(e.abBuffT || 0, dur); }
    /* 官方黑板 move_speed：移动速度倍率（Rush ×2、TakeOff ×1.5） */
    if (bb.move_speed) { e.spdAb = bb.move_speed; e.spdAbT = dur; }
    /* 官方黑板 def：防御力加成（Awake 一族）。
       官方这里既有绝对值（def=200）也有比例（def=0.3 = +30%），小于 1 一律按比例解释。 */
    if (bb.def) {
      var dv = bb.def < 1 ? Math.round((e.def || 0) * bb.def) : bb.def;
      e.abDef = (e.abDef || 0) + dv; e.abDefT = Math.max(e.abDefT || 0, dur);
    }
    /* 官方黑板 dist：瞬移一段距离（“灰礼帽”数次攻击后向下个检查点闪现） */
    if (bb.dist) {
      e.moveProgress = (e.moveProgress || 0) + Math.abs(bb.dist);
      this.fx('blink', e.fx + .5, e.fy + .5, {});
      this.push({ t: 'blink', name: e.name });
    }
    /* 官方 interval + add_count：周期性为范围内友军充能（匪帮射手）
       —— 实现为把友军技能的剩余冷却压到 1 秒内，等价于「提前开技能」。 */
    if (bb.add_count && (radius || bb.range_radius)) {
      var CHR = radius || bb.range_radius || 2;
      this.enemies.forEach(function (x) {
        if (x.dead || x.side !== e.side || x === e) return;
        if (Math.abs(x.fx - e.fx) > CHR || Math.abs(x.fy - e.fy) > CHR) return;
        (x.abils || []).forEach(function (ab) { if (ab.t == null || ab.t > 1) ab.t = 1; });
        self.fx('buff', x.fx + .5, x.fy + .5, {});
      });
    }
    /* 一次「技能命中」的全部参数：官方黑板的键与含义一一对应。
       伤害：damage（固定值）> atk_scale×攻击力；范围：projectile_range/range_radius；
       控制：stun / freeze（**作用在被攻击的目标**，旧实现把敌人自己冻住了）；
       促融特有：cost（偷取我方费用）、heal_scale（治疗友军）、max_target（命中上限）；
       命中次数：times 或 duration ÷ hit_interval（持续伤害场，如深池焚毁者的火焰）。 */
    var R0 = radius || (fam === 'aoe' ? 1.5 : 0);
    var spec = {
      targetUid: target ? target.uid : null,
      radius: R0,
      maxTarget: bb.max_target || 0,
      dmg: 0, dmgType: e.dmgType || 'physical', ep: 0, stun: 0, freeze: 0, cold: 0,
      /* 官方异常效果（同一批键也出现在干员技能黑板上；语义见 model.skillRuntime 第 ④ 组注释）：
         silence 沉默 / sleep 沉睡 / bind 束缚 / levitate 浮空 */
      silence: bb.silence || bb['success.silence'] || 0,
      sleep: bb.sleep || 0, bind: bb.bind || 0, levitate: bb.levitate || 0,
      cost: bb.cost || 0,
      heal: bb.heal_scale ? this.eAtk(e) * bb.heal_scale : 0
    };
    if (bb.damage) spec.dmg = bb.damage;
    else if (fam === 'aoe' || radius) spec.dmg = this.eAtk(e) * (bb.atk_scale || 1);
    else if (fam === 'fire' && target) spec.dmg = this.eAtk(e) * (bb.atk_scale || 1);
    if (bb.ep_damage_ratio) spec.ep = this.eAtk(e) * bb.ep_damage_ratio;
    if (bb.stun) spec.stun = bb.stun;
    if (bb.freeze) spec.freeze = bb.freeze;
    if (fam === 'stun' && !bb.stun) spec.stun = 2;
    if (fam === 'cold' && !bb.freeze) spec.cold = dur;
    var hits = 1, iv = 0;
    if (bb.times > 1) hits = Math.min(6, Math.floor(bb.times));
    else if (bb.hit_interval > 0 && dur > bb.hit_interval) {
      hits = Math.min(20, Math.max(1, Math.floor(dur / bb.hit_interval)));
      iv = bb.hit_interval;
    }
    /* 技力干扰 */
    if (bb.sp) {
      this.ops.forEach(function (o) {
        if (o.dead || o.down || o.kind !== 'op') return;
        if (radius && Math.abs(o.x - e.x) > radius) return;
        if (radius && Math.abs(o.y - e.y) > radius) return;
        o.sp = Math.max(0, Math.min(o.spMax, o.sp + bb.sp));
      });
    }
    /* 结算这次技能：一次或多次命中 */
    if (R0) this.fx('boom', e.fx, e.fy, { color: '#ff9a3c', scale: 1 + R0 * 0.3 });
    if (hits <= 1) {
      this.abilityHit(e, spec);
    } else if (!iv) {
      for (var h = 0; h < hits; h++) this.abilityHit(e, spec);      // 官方 times：一次性多段
    } else {
      this.abilityHit(e, spec);
      a.pend = { left: hits - 1, iv: iv, t: iv, spec: spec };        // 官方 hit_interval：持续伤害场
    }
    if (spec.dmg || spec.ep || spec.stun || spec.freeze || spec.cold || spec.cost || spec.heal) {
      this.push({ t: 'enemyAbility', prefab: a.prefab, name: e.name });
    }
    /* 召唤：官方黑板 enemy_key 指向要生成的单位 */
    if (bb.enemy_key && typeof bb.enemy_key === 'string' && w.GD_ENEMIES[bb.enemy_key]) {
      var lv = (w.GD_ENEMIES[bb.enemy_key] || [])[0];
      if (lv) {
        /* 官方黑板 cnt：一次召唤的个数（深池塑能术师队长的净浊之焰等） */
        var cnt = Math.max(1, Math.min(6, Math.floor(bb.cnt || 1)));
        for (var ci = 0; ci < cnt; ci++) {
          var ne = M.makeEnemy(bb.enemy_key, lv, { side: e.side, routeId: e.routeId, flying: e.flying });
          ne.fx = e.fx + (ci ? (ci % 2 ? 1 : -1) * Math.ceil(ci / 2) : 0); ne.fy = e.fy;
          ne.x = ne.fx; ne.y = ne.fy; ne.wpIdx = e.wpIdx;
          this.enemies.push(ne);
          this.push({ t: 'summon', name: ne.name });
        }
      }
    }
    /* 官方分支（branches / extraRoutes）：装置与敌方技能的 branch_id 就是「这次技能要触发的分支」。
       数据来自构建/build_level_runes.js 抽出的 CR_BRANCHES（见 loadBranches 的注释）；
       IG-S-1 的盐坨子炮 trap_196_cnnon#N 就是靠它把 route_N 打出去（SPAWN 历险水手）。 */
    if (bb.branch_id != null && bb.branch_id !== '' && bb.branch_id !== 0 && this.branchDef) {
      this.runBranch(String(bb.branch_id), a.prefab);
    }
    /* 吞噬：直接击倒被自己阻挡的我方单位（萨卡兹枯朽吞噬者一族） */
    if (fam === 'devour' && target && e.blockedBy) {
      this.fx('boom', target.x + .5, target.y + .5, { color: '#c04ad0', scale: 1.3 });
      this.killOp(target);
      this.push({ t: 'devour', name: e.name });
    }
    /* 隐形 */
    if (fam === 'invisible') e.invisible = Math.max(e.invisible || 0, dur);
    /* 复活 */
    if (fam === 'reborn' && !e.revive) e.revive = { hpFrac: bb.hp_ratio || 1 };
    /* 起飞 */
    if (fam === 'fly' && /TakeOff|FlyUp/.test(a.prefab || '')) { e.flying = true; e.isFlying = true; }
    /* 火：点燃附近的芦苇丛并造成法术伤害 */
    if (fam === 'fire') {
      var cx = Math.round(e.fx), cy = Math.round(e.fy);
      [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (v) { self.igniteTile(cx + v[0], cy + v[1]); });
      /* 伤害已由上面的 spec 结算，这里只负责点火 */
    }
  };

  /** 一次技能命中：伤害 / 元素损伤 / 控制 / 偷费 / 治疗友军（周期重复命中复用同一份 spec） */
  Battle.prototype.abilityHit = function (e, spec) {
    var self = this;
    /* 官方「费用」类技能（荒原窃盗者 / 荒原劫掠者）：cost<0 = 从我方偷走费用 */
    if (spec.cost) {
      var foeSide = (e.side === 'A') ? 'B' : 'A';
      var foe = this.sides[foeSide];
      if (foe) {
        foe.cost = Math.max(0, foe.cost + spec.cost);
        foe.costLost = (foe.costLost || 0) + Math.abs(spec.cost);
        this.push({ t: 'costSteal', side: foeSide, n: Math.abs(spec.cost), name: e.name });
      }
    }
    /* 官方 heal_scale：治疗半径内的友军（资深圣堂保育员） */
    if (spec.heal) {
      this.enemies.forEach(function (x) {
        if (x.dead || x.side !== e.side) return;
        if (x === e && !spec.radius) return;
        if (spec.radius && (Math.abs(x.fx - e.fx) > spec.radius || Math.abs(x.fy - e.fy) > spec.radius)) return;
        var before = x.hp;
        x.hp = Math.min(x.maxHp, x.hp + spec.heal);
        if (x.hp > before) self.fx('heal', x.fx + .5, x.fy + .5, {});
      });
    }
    if (!spec.dmg && !spec.ep && !spec.stun && !spec.freeze && !spec.cold) return;
    var victims = [];
    if (spec.radius) {
      this.ops.forEach(function (o) {
        if (o.dead || o.down || o.kind === 'device') return;
        if (Math.abs(o.x + .5 - (e.fx + .5)) <= spec.radius && Math.abs(o.y + .5 - (e.fy + .5)) <= spec.radius) victims.push(o);
      });
      if (spec.maxTarget) victims = victims.slice(0, spec.maxTarget);
    } else if (spec.targetUid != null) {
      var t = this.opById(spec.targetUid);
      if (t && !t.dead) victims.push(t);
    }
    for (var i = 0; i < victims.length; i++) {
      var v = victims[i];
      if (spec.stun) v.stun = Math.max(v.stun || 0, spec.stun);
      /* 官方异常效果（来源同 model.skillRuntime 第 ④ 组注释：参考-强堡协议-01 §1 状态标志）；
         控制时长统一过一遍 applyStatusRes（官方 one_minus_status_resistance 修正）。 */
      if (spec.silence) v.silence = Math.max(v.silence || 0, this.applyStatusRes(v, spec.silence));
      if (spec.sleep) v.sleep = Math.max(v.sleep || 0, this.applyStatusRes(v, spec.sleep));
      if (spec.bind) v.bind = Math.max(v.bind || 0, this.applyStatusRes(v, spec.bind));
      if (spec.levitate) {
        v.levitate = Math.max(v.levitate || 0, this.applyStatusRes(v, spec.levitate));
        this.unblockAll(v);          // 官方：浮空单位不再占用阻挡位
      }
      if (spec.freeze) {
        v.coldT = 0;
        v.freezeT = Math.max(v.freezeT || 0, spec.freeze);
        this.fx('elem', v.x + .5, v.y + .5, { kind: 'COLD', scale: 1.1 });
        this.push({ t: 'freeze', name: v.name });
      } else if (spec.cold) {
        this.applyCold(v, spec.cold);
      }
      if (spec.dmg) this.hurtOp(v, spec.dmg, spec.dmgType, e);
      if (spec.ep) this.addEp(v, spec.ep, e.epKind || 'FIRE', e);
    }
  };

  /** 官方敌人一次普攻：按官方 damageType 结算伤害，并附带官方元素损伤
      （enemy_database 的 EpDamage.attack@ep_damage_ratio × 攻击力） */
  Battle.prototype.enemyAttack = function (e, op) {
    /* 官方：攻击力为 0 / 不进行攻击的敌人（浮标、装置、装饰单位）不做普通攻击
       （参考 ai.js:841 "if (dmgType === 'none' || e.s.atk <= 0) return false;"）。
       以前没有这道闸门，0 攻击力的「定点浮标」贴到干员身上也会打出保底的 1 点伤害。 */
    if (!(this.eAtk(e) > 0)) return;
    /* 官方「麻痹」：即将攻击的瞬间被打断，本次普通攻击作废（消耗 1 层） */
    if (e.palsy > 0) {
      e.palsy--;
      e.stun = Math.max(e.stun || 0, 0.5);
      this.fx('stun', e.fx + .5, e.fy + .5, {});
      this.push({ t: 'palsy', name: e.name });
      return;
    }
    /* 官方「命中率」（黑板 damage_hitrate_physical / damage_hitrate_magical，由技能施加给目标）：
       目标的普攻按命中率判定，未命中则本次不结算伤害（也不附带元素损伤与技能），只留一条 miss 特效。
       骰子走 this.rand()（局内确定性随机源，见 hashSeed）。 */
    var hr = (e.dmgType === 'arts') ? (e.hitrateArts == null ? 1 : e.hitrateArts)
                                     : (e.hitratePhys == null ? 1 : e.hitratePhys);
    if (hr < 1 && this.rand() >= hr) {
      this.fx('dmg', op.x + .5, op.y + .5, { txt: 'MISS', color: '#9fb4d8', scale: 0.9 });
      this.push({ t: 'miss', name: e.name, side: e.side });
      return;
    }
    this.hurtOp(op, this.eAtk(e), e.dmgType || 'physical', e);
    if (e.epRatio > 0 && e.epKind) {
      /* 官方「溟痕」：位于其上的敌方单位造成的元素损伤翻倍 */
      var ratio = e.epRatio * (this.onCreep(e) ? 2 : 1);
      this.addEp(op, this.eAtk(e) * ratio, e.epKind, e);
    }
    this.fireOnAttackAbilities(e, op);
  };
  /** 敌人实际攻击间隔（含沼泽地段的攻速削减） */
  Battle.prototype.eAtkInt = function (e) {
    var s = e.mireStack || 0;
    // 沼泽逐层 + 官方技能攻速 + 官方 env_system_new 环境攻速（env_017 敌方光环）
    var aspd = TERRA_MIRE.aspd * s + (e.abAspd || 0) + (e.envAspd || 0);
    if (e.gravAspd) aspd += e.gravAspd;                 // 官方「重力」（见 terrainSpdMul 注释）
    if (e.coldT > 0) aspd += COLD_ASPD;                 // 官方「寒冷」攻速降低
    return aspd ? e.atkInterval / (1 + aspd / 100) : e.atkInterval;
  };
  /** 官方「寒冷 / 冻结」：先寒冷，重复施加则转为冻结 */
  Battle.prototype.applyCold = function (e, dur) {
    if (!e || e.dead) return;
    if (e.freezeT > 0) return;
    if (e.coldT > 0) {
      e.coldT = 0;
      e.freezeT = Math.max(e.freezeT || 0, dur);
      this.fx('elem', e.fx + .5, e.fy + .5, { kind: 'COLD', scale: 1.1 });
      this.push({ t: 'freeze', name: e.name });
    } else {
      e.coldT = Math.max(e.coldT || 0, dur);
    }
  };
  /** 官方「麻痹」：每层打断一次普通攻击（麻痹震颤 0.5 秒，无法攻击与释放技能） */
  Battle.prototype.applyPalsy = function (e, stacks) {
    if (!e || e.dead) return;
    e.palsy = (e.palsy || 0) + stacks;
  };
  /* 元素值槽：官方每个单位同时持有**全部五种**元素（SANITY 神经 / WATER 侵蚀 / FIRE 灼燃 /
     DARK 凋亡 / ANGER 狂躁）各自独立的元素值，各自从 MAX_EP 起扣，归零才爆发。
     来源：参考 damage.js:63-64 的 constants.ELEMENTS（Element names with a gauge on every unit）
     与 applyElement 的 !(el in target.elem) 早退（缺槽就不结算）。
     BUG（已修）：原来只初始化 { FIRE: max } ⇒ 非灼燃元素第一次结算时 ep[kind] -= amount
     作用在 undefined 上得到 NaN，而 NaN > 0 为假 ⇒ **当帧立刻爆发**。用户报的
     「精神损伤没有做」在表现上就是：溟痕（每 12 秒 120 法术 + 20 神经损伤）每一下都直接引爆神经爆发。 */
  var EP_KINDS = ['SANITY', 'WATER', 'FIRE', 'DARK', 'ANGER'];
  Battle.prototype.unitEp = function (u) {
    if (!u.ep) { u.epMaxv = this.epMax(u); u.ep = {}; }
    if (u.epMaxv == null) u.epMaxv = this.epMax(u);
    for (var i = 0; i < EP_KINDS.length; i++) if (u.ep[EP_KINDS[i]] == null) u.ep[EP_KINDS[i]] = u.epMaxv;
    return u.ep;
  };
  Battle.prototype.addEp = function (u, amount, kind, from) {
    if (!u || u.dead || u.down) return 0;
    var ep = this.unitEp(u);
    if (u.epBurst) return 0;                       // 爆发冷却中：元素值无法损失（也无法被回复，见 healEp）
    if (ep[kind] == null) ep[kind] = u.epMaxv;     // 兜底：老存档 / 外部直接塞 u.ep 的单位
    /* 官方：受到的元素损伤 = 损伤值 × max(5%, 1 − 损伤抵抗/100)
       （参考 damage.js:432-435 elementIntake = elemTakenMul × max(MIN_DAMAGE_RATIO=0.05, 1 − res/100)，
         下限 5% 对应官方「元素抗性对元素损伤的减免有封顶」口径）。 */
    var r = u.epResist || 0;
    if (r) amount = amount * Math.max(0.05, 1 - (r > 1 ? r / 100 : r));
    ep[kind] -= amount;
    if (ep[kind] > 0) return 0;
    ep[kind] = 0;
    this.burstEp(u, kind, from);
    return 1;
  };
  /* 官方「元素」五种损伤的爆发效果（PRTS 元素页逐字）：
       FIRE  灼燃 10s：爆发期间法术抗性 -20（直接加算）；我方角色立刻受 1200 法术普通伤害，其他单位 7000 元素普通伤害
       SANITY 神经 10s：我方角色立刻获得等时长眩晕、随后受 1000 无来源真实伤害；
                        其他单位若不具备麻痹免疫则获得 3 次 1 层麻痹、随后受 6000 元素普通伤害
       WATER 侵蚀 10s（其他单位 8s）：立刻减少 100/120 点防御力（永久、直接加算）；我方角色随后受 800 物理普通伤害，其他单位 5000 元素普通伤害
       DARK  凋亡 15s：我方角色立刻获得等时长阻回+静默，期间每秒损失 1 点技力并受 100 法术持续伤害；
                       其他单位获得等时长 50% 虚弱，每秒受 800 元素持续伤害
       ANGER 狂躁 15s：我方角色爆发期间攻速 +50，每秒受一次真实伤害（初始 100，每次触发狂躁 +50，上限 600）；敌方无效果
     注：麻痹 / 阻回 / 静默 / 虚弱为简化实现（只做技能与技力层面的可见效果），已在文档标注。 */
  var EP_BURST = {
    FIRE: { dur: 10, edur: 10 }, SANITY: { dur: 10, edur: 10 }, WATER: { dur: 10, edur: 8 },
    DARK: { dur: 15, edur: 15 }, ANGER: { dur: 15, edur: 0 }
  };
  /** 无来源伤害（元素爆发/持续伤害）：不经过攻防结算 */
  Battle.prototype.rawDamage = function (u, amount, label) {
    if (!u || u.dead) return;
    u.hp -= amount; u.hitFlash = 0.18;
    this.fx('dmg', (u.x != null ? u.x : u.fx) + .5, (u.y != null ? u.y : u.fy) + .5,
      { txt: label || String(Math.round(amount)), color: '#ff7a3c', scale: 1.25 });
    if (u.hp <= 0) { if (u.kind === 'enemy') this.killEnemy(u, null); else this.killOp(u); }
  };
/* 官方「元素伤害」（元素爆发那一下 7000/6000/5000）：不走防御/法抗，走目标的**元素抗性**，
     且下限为原值的 5%（参考 damage.js:200-214 的 elemental 分支与 constants.MIN_DAMAGE_RATIO）。
     元素爆发的元素伤害是**无来源**伤害：不吃攻击方任何加成（参考 damage.js:70 的 sourceless 说明）。
     旧实现直接 rawDamage，等于无视了敌人的元素抗性（epResist 只作用于元素值积累）。 */
  Battle.prototype.elemDamage = function (u, amount, kind) {
    if (!u || u.dead) return 0;
    var r = u.epResist || 0;
    var amt = amount * Math.max(0.05, 1 - (r > 1 ? r / 100 : r));
    this.rawDamage(u, Math.round(amt), String(Math.round(amt)));
    return amt;
  };
  Battle.prototype.addDot = function (u, dmg, dur, tag, label) {
    (u.dots = u.dots || []).push({ dmg: dmg, left: dur, acc: 0, tag: tag, label: label });
  };
  Battle.prototype.updateDots = function (u, dt) {
    if (!u.dots || !u.dots.length) return;
    var self = this;
    u.dots = u.dots.filter(function (d) {
      if (!d.dur0) d.dur0 = d.left;
      d.left -= dt; d.acc += dt;
      while (d.acc >= 1 && d.left > -1) {
        d.acc -= 1;
        if (u.kind === 'enemy') self.rawDamage(u, d.dmg, d.label);   // 元素持续伤害不吃攻防
        else self.hurtOp(u, d.dmg, d.tag === 'DARK' ? 'arts' : 'true', null);
        if (u.dead) return false;
      }
      return d.left > 0 && !u.dead;
    });
  };
  Battle.prototype.burstEp = function (u, kind, from) {
    var B = EP_BURST[kind] || { dur: 10, edur: 10 };
    var isChar = (u.kind === 'op' && !u.isDevice);
    var dur = isChar ? B.dur : B.edur;
    u.epBurst = { kind: kind, t: dur, max: dur };
    this.fx('elem', (u.x != null ? u.x : u.fx) + .5, (u.y != null ? u.y : u.fy) + .5, { kind: kind, scale: 1.3 });
    this.push({ t: 'epBurst', kind: kind, name: u.name });
    /* 官方 ammo_recover（焰尾三技能）：「全场有敌人进入灼燃损伤爆发时获得 N 颗额外弹药」 */
    if (kind === 'FIRE' && u.kind === 'enemy') {
      var self2 = this;
      this.ops.forEach(function (o) {
        if (o.dead || o.down || !o.skillActive || !(o.ammoRecover > 0)) return;
        o.ammo += o.ammoRecover;
        self2.fx('dmg', o.x + .5, o.y + .5, { txt: '+' + o.ammoRecover, color: '#ffd200', scale: 0.9 });
        self2.push({ t: 'ammoRecover', side: o.side, name: o.name, n: o.ammoRecover });
      });
    }
    if (dur <= 0) return;
    switch (kind) {
      case 'FIRE':
        u.buffs.push({ resFlat: -20, left: dur, tag: '灼燃爆发' });
        if (isChar) this.hurtOp(u, 1200, 'arts', from || null);
        else this.elemDamage(u, 7000, 'FIRE');
        break;
      case 'SANITY':
        if (isChar) {
          u.buffs.push({ stun: dur, left: dur, tag: '神经爆发' });
          u.stun = Math.max(u.stun || 0, dur);
          this.rawDamage(u, 1000, '1000');
        } else {
          /* 官方：其他单位若不具备麻痹免疫，获得 3 次 1 层麻痹 */
          this.applyPalsy(u, 3);
          this.elemDamage(u, 6000, 'SANITY');
        }
        break;
      case 'WATER':
        // 官方侵蚀爆发的防御削减与**爆发冷却同长**（参考 constants.ELEMENT.erosion：我方 10 秒 −100 防御、
        // 其他单位 8 秒 −120 防御），不是永久；旧实现写死 99999 秒 = 给敌人挂了一个永不消失的减防。
        u.buffs.push({ defFlat: isChar ? -100 : -120, left: dur, tag: '侵蚀爆发' });
        if (isChar) this.hurtOp(u, 800, 'physical', from || null);
        else this.elemDamage(u, 5000, 'WATER');
        break;
      case 'DARK':
        if (isChar) {
          u.silence = Math.max(u.silence || 0, dur);
          u.noSp = Math.max(u.noSp || 0, dur);
          u.buffs.push({ silence: dur, left: dur, tag: '凋亡爆发' });
          // 官方凋亡爆发（我方）还有「每秒损失 1 点技力」（参考 damage.js:523-535 的 spLossPerSec=1），
          // 旧实现漏了；引擎的技力是单一槽位（sp），所以按槽位扣 —— 官方会同时吃掉已充能次数，故标 [近似]。
          u.spLossLeft = Math.max(u.spLossLeft || 0, dur);
          this.addDot(u, 100, dur, 'DARK', '100');
        } else {
          // 官方凋亡爆发（敌方）：50% 虚弱在爆发期间**线性衰减**到 0
          // （参考 damage.js:514-520：每秒 atkMul = 1 − weaken × 剩余时间/总时长），并每秒结算 800 元素伤害。
          u.buffs.push({ atk: -0.5, left: dur, tag: '凋亡爆发(虚弱)' });
          u.weakenBase = 0.5; u.weakenDur = dur;
          this.addDot(u, 800, dur, 'DARK', '800');
        }
        break;
      case 'ANGER':
        if (isChar) {
          u.buffs.push({ aspd: 50, left: dur, tag: '狂躁爆发' });
          u.angerDmg = u.angerDmg || 100;
          this.addDot(u, u.angerDmg, dur, 'ANGER', String(u.angerDmg));
        }
        break;
      default: break;
    }
  };
  Battle.prototype.updateEp = function (u, dt) {
    /* 官方凋亡爆发（我方）：每秒 −1 技力（见 burstEp 的 DARK 分支，来源 damage.js:532） */
    if (u.spLossLeft > 0) {
      u.spLossLeft -= dt;
      u.spAcc = (u.spAcc || 0) + dt;
      while (u.spAcc >= 1 && u.spLossLeft > -1) { u.spAcc -= 1; u.sp = Math.max(0, (u.sp || 0) - 1); }
    }
    /* 官方凋亡爆发（敌方）：50% 虚弱随时间线性衰减（见 burstEp 的 DARK 分支，来源 damage.js:517） */
    if (u.weakenBase) {
      (u.buffs || []).forEach(function (b) {
        if (b.tag === '凋亡爆发(虚弱)') b.atk = -u.weakenBase * Math.max(0, b.left) / (u.weakenDur || 1);
      });
    }
    if (!u.epBurst) return;
    u.epBurst.t -= dt;
    if (u.epBurst.t <= 0) {
      u.epBurst = null;
      /* 官方：爆发冷却结束时「单位所有种类的元素值恢复至最大值」
         （参考 damage.js:477-478 的 reset()：把每个元素槽都清回满值）。 */
      this.unitEp(u);
      for (var i = 0; i < EP_KINDS.length; i++) u.ep[EP_KINDS[i]] = u.epMaxv;
    }
  };

  /* ---------------- 地形每帧结算 ---------------- */
  Battle.prototype.updateTerrain = function (dt) {
    var T = this.terra; if (!T) return;
    var self = this, d = T.reedDef;

    /* --- 芦苇丛 --- */
    T.reed.forEach(function (c) {
      if (c.st === 1) {
        var holder = self.opAt(c.x, c.y);              // 站在燃烧格上的我方单位
        c.acc += dt;
        if (c.acc >= 1) {                              // 每秒结算一次
          c.acc -= 1;
          self.ops.forEach(function (o) {
            if (o.dead || o.down || o.kind === 'device') return;
            if (o.x === c.x && o.y === c.y && o.hp > 0) {
              self.hurtOp(o, d.dmg, 'arts', null);
              self.addEp(o, d.ep, 'FIRE', null);
            }
          });
        }
        if (holder) {                                  // 我方单位可阻止火势扩散，并累计压制时间
          c.ext += dt;
          if (c.ext >= d.extinguish) {
            c.st = 2; c.cd = d.cd; c.ext = 0; c.spread = 0;
            self.push({ t: 'reedOut', x: c.x, y: c.y });
            return;
          }
        }
        c.spread += dt;
        if (c.spread >= d.spread) {                    // 每 15 秒向四邻未燃烧的芦苇丛扩散
          c.spread = 0;
          if (!holder) {
            [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (v) { self.igniteTile(c.x + v[0], c.y + v[1]); });
          }
        }
      } else if (c.st === 2) {
        c.cd -= dt;
        if (c.cd <= 0) { c.st = 0; c.ext = 0; c.spread = 0; }   // 熄灭 5 秒后可再次被点燃
      }
    });

    /* --- 沼泽地段：每 3 秒叠 1 层（上限 10 层），每层攻速 -5%、敌方移速 -5% --- */
    var MIRE = TERRA_MIRE;
    var mireTick = this.mireTick = (this.mireTick || 0) + dt;
    var addStack = false;
    if (mireTick >= MIRE.interval) { this.mireTick = mireTick % MIRE.interval; addStack = true; }
    var step = function (u) {
      var on = T.mireMap[u.x + ',' + u.y] ? 1 : 0;
      if (!on) { u.mireStack = 0; return; }
      if (addStack && !u.mireImmune) u.mireStack = Math.min(MIRE.max, (u.mireStack || 0) + 1);
    };
    this.ops.forEach(function (o) { if (!o.dead) step(o); });
    this.enemies.forEach(function (e) {
      if (e.dead || e.reachedEnd || e.barrier || e.escort) return;
      var on = T.mireMap[Math.round(e.fx) + ',' + Math.round(e.fy)] ? 1 : 0;
      if (!on) { e.mireStack = 0; return; }
      if (addStack && !e.mireImmune) e.mireStack = Math.min(MIRE.max, (e.mireStack || 0) + 1);
    });

    /* --- 活性源石：duration 秒内，站在其上的单位每秒受到真实伤害并获得攻击力/攻速提升 --- */
    T.infect.forEach(function (c) {
      if (c.left <= 0) return;
      c.left -= dt;
      if (!c.bb) return;
      c.acc = (c.acc || 0) + dt;
      if (c.acc < 1) return;
      c.acc -= 1;
      var dmg = c.bb.damage || 0;
      self.ops.forEach(function (o) {
        if (o.dead || o.down || o.kind === 'device') return;
        if (o.x === c.x && o.y === c.y && o.hp > 0) self.hurtOp(o, dmg, 'true', null);
      });
      self.enemies.forEach(function (e) {
        if (e.dead || e.reachedEnd || e.barrier) return;
        if (Math.round(e.fx) === c.x && Math.round(e.fy) === c.y) self.hurtEnemy(e, dmg, 'true', null);
      });
    });

    /* --- 医疗符文：每秒回复 5% 最大生命 --- */
    T.heal.forEach(function (c) {
      c.acc = (c.acc || 0) + dt;
      if (c.acc < 1) return;
      c.acc -= 1;
      self.ops.forEach(function (o) {
        if (o.dead || o.down || o.kind === 'device') return;
        if (o.x === c.x && o.y === c.y && o.hp > 0) self.heal(o, o.maxHp * c.rate);
      });
    });

    /* --- 迷彩：非燃烧芦苇丛上的我方单位获得「迷彩」 --- */
    var camou = this.camou = {};
    T.reed.forEach(function (c) {
      if (c.st !== 0) return;
      camou[c.x + ',' + c.y] = 1;
    });
    this.ops.forEach(function (o) {
      if (o.dead || o.down || o.kind === 'device') { o.camou = false; return; }
      o.camou = !!camou[o.x + ',' + o.y];
    });

    /* --- 盐漠：移动速度 70%，每 0.2s 累积 1 点坠落计数，累计 75 点立即坠落死亡；离开立即清零 --- */
    if (T.quicksand.length) {
      var qd = T.quickDef || { move_speed: 0.7, interval: 0.2, count: 75 };
      this.enemies.forEach(function (e) {
        if (e.dead || e.reachedEnd || e.escort || e.barrier || e.isFlying) return;
        if (!T.quickMap[Math.round(e.fx) + ',' + Math.round(e.fy)]) { e.fallStack = 0; return; }
        e.fallStack = (e.fallStack || 0) + dt / (qd.interval || 0.2);
        if (e.fallStack >= (qd.count || 75)) {
          e.fallStack = 0;
          self.fx('boom', e.fx, e.fy, { color: '#d8c48a', scale: 1.2 });
          self.push({ t: 'fall', name: e.name });
          self.killEnemy(e, null);
        }
      });
    }

    /* --- 溟痕：每 12 秒全场同时向相邻的非特殊地形可通行地面扩散；上面的我方单位受阻并阻止该格扩散 --- */
    if (T.creep.length) {
      var CD = T.creepDef;
      T.creep.forEach(function (c) {
        c.acc += dt;
        if (c.acc < 1) return;
        c.acc -= 1;
        self.ops.forEach(function (o) {
          if (o.dead || o.down || o.kind === 'device') return;
          if (o.x === c.x && o.y === c.y && o.hp > 0) {
            self.hurtOp(o, CD.dmg, 'arts', null);
            self.addEp(o, CD.ep, CD.kind, null);
          }
        });
      });
      T.creepTick += dt;
      if (T.creepTick >= CD.interval) {
        T.creepTick = 0;
        var add = [];
        T.creep.forEach(function (c) {
          if (self.opAt(c.x, c.y)) return;          // 我方单位使该格无法自然扩散
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (v) {
            var nx = c.x + v[0], ny = c.y + v[1], kk = nx + ',' + ny;
            if (T.creepMap[kk]) return;
            if (!self.creepCanSpread(nx, ny)) return;
            T.creepMap[kk] = 1; add.push({ x: nx, y: ny, acc: 0, mode: 0 });
          });
        });
        if (add.length) {
          add.forEach(function (c) { T.creep.push(c); });
          self.fx('creep', add[0].x + .5, add[0].y + .5, { n: add.length });
          self.push({ t: 'creepSpread', n: add.length });
        }
      }
    }

    /* --- 热泵通道 / 岩浆喷射处：按官方 cd_min~cd_max 周期喷发 --- */
    var burst = function (c, cells, onAny) {
      self.fx('boom', c.x + .5, c.y + .5, { color: '#ff7a2c', scale: 1.6 });
      self.push({ t: 'volcano', x: c.x, y: c.y });
      if (onAny) {
        /* 热泵通道：对其上的任何单位造成无视防御和法抗的伤害 */
        self.ops.forEach(function (o) {
          if (o.dead || o.down || o.kind === 'device') return;
          if (o.x === c.x && o.y === c.y) self.hurtOp(o, c.bb.damage, 'true', null);
        });
        self.enemies.forEach(function (e2) {
          if (e2.dead || e2.reachedEnd || e2.barrier) return;
          if (Math.round(e2.fx) === c.x && Math.round(e2.fy) === c.y) self.hurtEnemy(e2, c.bb.damage, 'true', null);
        });
      } else {
        /* 岩浆喷射处：只打周围 8 格内的我方单位 */
        self.ops.forEach(function (o) {
          if (o.dead || o.down || o.kind === 'device') return;
          if (Math.abs(o.x - c.x) <= 1 && Math.abs(o.y - c.y) <= 1 && !(o.x === c.x && o.y === c.y)) {
            self.hurtOp(o, c.bb.damage, 'true', null);
          }
        });
      }
    };
    if (T.volcano.length) {
      T.volcano.forEach(function (c) {
        c.t -= dt;
        if (c.t > 0) return;
        c.t = self._volDelay(c.bb);
        burst(c, null, true);
      });
    }
    if (T.volspread.length) {
      T.volspread.forEach(function (c) {
        c.t -= dt;
        if (c.t > 0) return;
        c.t = self._volDelay(c.bb);
        burst(c, null, false);
      });
    }

    /* --- 元素损伤爆发计时（灼燃爆发 10 秒） --- */
    this.ops.forEach(function (o) { self.updateEp(o, dt); });
    this.enemies.forEach(function (e) { self.updateEp(e, dt); });
  };
  /** 兼容旧名 */
  Battle.prototype.updateTileFX = function (dt) { this.updateTerrain(dt); };

  /* 溟痕只能蔓延到「非特殊地形的可通行地面」（PRTS 装置页原文） */
  var CREEP_BLOCK = {
    forbidden: 1, wall: 1, hole: 1, fence_bound: 1, empty: 1, wooden_wall: 1, passable_wall: 1, sleep_wall: 1,
    reed: 1, reedf: 1, reedw: 1, mire: 1, infection: 1, healing: 1, defup: 1, quicksand: 1,
    volcano: 1, volspread: 1, creep: 1, creepf: 1, grvtybtn: 1, sandrope_2: 1, ristar_road_forbidden: 1,
    end: 1, end_cooperate: 1, start: 1, start_cooperate: 1, flystart: 1, telin: 1, telout: 1, stairs: 1
  };
  Battle.prototype.creepCanSpread = function (x, y) {
    var c = tileAt(this.grid, x, y);
    if (!c) return false;
    if (c[3] === 0) return false;                 // 不可通行
    // 官方「溟痕」地块本身（黑板 mode=0）就是待蔓延的可通行地面
    if (this.terra && this.terra.creepGround[x + ',' + y]) return true;
    return !CREEP_BLOCK[c[0]];
  };

  /** 地形对移动速度的影响（盐漠 70% / 沼泽逐层 -5%） */
  Battle.prototype.terrainSpdMul = function (e) {
    var T = this.terra; if (!T) return 1;
    var m = 1 - TERRA_MIRE.spd * (e.mireStack || 0);
    if (T.quickMap[Math.round(e.fx) + ',' + Math.round(e.fy)]) m *= ((T.quickDef && T.quickDef.move_speed) || 0.7);
    /* 官方 trap_121_gractrl「重力」（堡垒守御 act1multi_fortress_02）：本玩法把官方黑板的
       gractrl_s_enemy[equal].move_speed=1.2 / [opposite]=0.6 写进 e.gravMul（见 modes.js 的
       foldApply ③b —— 判定「同一侧/对侧」的规则官方未公开，那里标了 [近似]）。 */
    if (e.gravMul) m *= e.gravMul;
    return m;
  };

  /** 单位是否站在溟痕上（敌方元素损伤翻倍用） */
  Battle.prototype.onCreep = function (e) {
    var T = this.terra;
    return !!(T && T.creepMap[Math.round(e.fx) + ',' + Math.round(e.fy)]);
  };

  /** 地形对属性的影响（由 calc / updateOps / updateEnemies 调用） */
  Battle.prototype.terrainAtk = function (u) {
    var T = this.terra; if (!T || !T.infect.length) return null;
    if (u.x == null) return null;
    for (var i = 0; i < T.infect.length; i++) {
      var c = T.infect[i];
      if (u.x === c.x && u.y === c.y && c.left > 0) return c.bb;
    }
    return null;
  };

  /* ---------------- 目标点沦陷后的航线重定向 ----------------
     官方：一方目标点沦陷后「该玩家的目标点将成为新的侵入点或传送通道，
     敌方选手将向剩下的一方目标点发起进攻」。实现方式是把原本以沦陷方目标点为终点的
     路线，重定向到终点属于存活方、且起点离原路线最近的那条路线。 */
  Battle.prototype.routeEndSide = function (ri) {
    var r = this.routes[ri];
    if (!r || !r.pts || !r.pts.length) return null;
    var e = r.pts[r.pts.length - 1].join(',');
    if (this.goals.A[e]) return 'A';
    if (this.goals.B[e]) return 'B';
    return null;
  };
  Battle.prototype.remapRoute = function (ri, toSide) {
    if (!this._remap) this._remap = {};
    var key = ri + '>' + toSide;
    if (this._remap[key] != null) return this._remap[key];
    var src = this.routes[ri];
    var sx = (src && src.pts && src.pts.length) ? src.pts[0][0] : 0;
    var sy = (src && src.pts && src.pts.length) ? src.pts[0][1] : 0;
    var best = -1, bd = 1e9;
    for (var i = 0; i < this.routes.length; i++) {
      if (this.routeEndSide(i) !== toSide) continue;
      var p = this.routes[i].pts[0];
      var d = Math.abs(p[0] - sx) + Math.abs(p[1] - sy);
      if (d < bd) { bd = d; best = i; }
    }
    this._remap[key] = best;
    return best;
  };
  /** 把还在场上的、属于沦陷方的敌人改派到存活方的目标点 */
  Battle.prototype.retargetEnemies = function (fromSide) {
    var surv = fromSide === 'A' ? 'B' : 'A';
    var self = this;
    this.enemies.forEach(function (e) {
      if (e.dead || e.reachedEnd || e.side !== fromSide) return;
      var nr = self.remapRoute(e.routeId, surv);
      if (nr < 0) return;
      e.routeId = nr; e.side = surv;
      var pts = self.routes[nr].pts;
      var bi = 1, bd = 1e9;
      for (var i = 1; i < pts.length; i++) {
        var d = Math.abs(pts[i][0] - e.fx) + Math.abs(pts[i][1] - e.fy);
        if (d < bd) { bd = d; bi = i; }
      }
      e.wpIdx = bi; e.blocked = false; e.blockedBy = 0;
    });
  };

  /* ---------- 障碍漂航：航段热切换 ----------
     官方把 48 个 raftlevels 航段拼成一条航线（start-r-* → mid-* → end-l-*）。
     切换时重载地图 / 路线 / 出怪，清掉上一段的敌人，保留干员、费用与分数。 */
  Battle.prototype.advanceSegment = function () {
    var course = (w.CR_RAFT_COURSE || {})[this.stageId] || null;
    if (!course || course.length < 2) return false;
    var next = (this.segIdx || 0) + 1;
    if (next >= course.length) return false;
    var d = w.CR.LevelDataByCode ? w.CR.LevelDataByCode(course[next]) : null;
    if (!d || !d.raw) return false;
    this.segIdx = next;
    this.enemies = [];
    this.loadLevel({ meta: null, raw: d.raw });
    if (w.BRender && w.BRender.invalidateOrder) w.BRender.invalidateOrder();
    this.push({ t: 'segment', idx: next, code: course[next], total: course.length });
    return true;
  };

  /* ---------- 出怪时间轴 ---------- */
  Battle.prototype.buildSpawns = function () {
    var q = [];
    // 随机源优先级：外部注入 opts.rnd > 本实例种子（opts.seed / 关卡 randomSeed / stageId 默认种子）
    var rnd = this.opts.rnd || (function (bself) { return function () { return bself.rand(); }; })(this);
    /* 官方 hiddenGroup：按本局难度过滤出怪条目（normal=初级赛 / fstar=高级赛 / raid=特级赛），
       没有标记的条目各难度都出。构建期原先把该字段丢了，会导致高级赛专属敌人在初级赛也刷出来。 */
    var _meta = w.CR_LEVEL_BY_ID[this.stageId] || {};
    /* 开启哪些隐藏敌组由关卡 runes 决定：官方用 level_hidden_group_enable 打开某个组名，
       该 rune 自带 difficultyMask（NORMAL / FOUR_STAR）。构建期已抽成 CR_RUNES[关卡][mask].grpOn。
       组名不等于难度名：IG-4/5/7/9 的高级赛打开的是 raid 组，IG-8/14 打开的是 fstar 组。 */
    var _runes = (w.CR_RUNES || {})[this.L && this.L.id] || (w.CR_RUNES || {})[this.L && this.L.code] || null;
    var _mask = (_meta.diff === 'advanced' || _meta.diff === 'expert') ? 'FOUR_STAR' : 'NORMAL';
    var diffGroup = {}; var _anyGroup = false;
    if (_runes) {
      [(_runes.ALL || {}).grpOn || [], (_runes[_mask] || {}).grpOn || []].forEach(function (arr) {
        (arr || []).forEach(function (g) { if (g) { diffGroup[g] = 1; _anyGroup = true; } });
      });
    }
    if (!_anyGroup) { var _fallback = ({ novice: 'normal', advanced: 'fstar', expert: 'raid' })[_meta.diff]; if (_fallback) diffGroup[_fallback] = 1; }
    var waves = this.L.packWaves || [];
    var L = this.L;
    waves.forEach(function (w) {
      var groups = w.groups || {}; var weights = w.weights || {};
      /* 官方 randomSpawnGroupPackKey 语义：
         · 不带 packKey 的动作（构建期归到 _solo）**恒定生成**，不参与随机；
         · 其余包每波**按权重随机选 1 个**。
         原来把 _solo 也当成候选包（且 weights[k] || 1 会把权重 0 变成 1），
         导致固定出怪只有约 1% 概率出现（例如 IG-9 的反巫术变位炸弹一直不刷）。 */
      var passDiff = function (s) { return !s.hg || !!diffGroup[s.hg]; };
      (groups['_solo'] || []).filter(passDiff).forEach(function (s) { q.push(s); });
      var ks = Object.keys(groups).filter(function (k) { return k !== '_solo' && (weights[k] || 0) > 0; });
      if (!ks.length) return;
      var tot = 0;
      ks.forEach(function (k) { tot += weights[k]; });
      var r = rnd() * tot, pick = ks[0];
      for (var i = 0; i < ks.length; i++) { r -= weights[ks[i]]; if (r <= 0) { pick = ks[i]; break; } }
      (groups[pick] || []).filter(passDiff).forEach(function (s) { q.push(s); });
    });
    q.sort(function (a, b) { return a.t - b.t; });
    return q;
  };

  /* ---------- 手牌（上场阵容 + 携带物） ---------- */
  Battle.prototype.buildDecks = function (lineups) {
    var self = this;
    ['A', 'B'].forEach(function (k) {
      var line = (lineups && lineups[k]) || [];
      var s = self.sides[k];
      s.deck = line.map(function (it, i) {
        var op = w.CR.opById(it.charId) || w.CR.opByName(it.charId);
        if (!op) return null;
        var style = w.CR.styleByKey(s.style);
        return {
          kind: 'op', idx: i, charId: op.id, name: op.name, cls: op.cls, pos: op.pos,
          rarity: op.rar, cost: op.cost || 10, baseCost: op.cost || 10, deployCount: 0, op: op,
          skillIdx: it.skillIdx || 0, mastery: (it.mastery == null ? 3 : it.mastery),
          module: it.module || null, level: it.level || 90,
          redeploy: op.redeploy || 70,
          ready: true, cd: 0, deployedUid: 0, hp: 1
        };
      }).filter(Boolean);
      // 携带物：额外的部署位（不占部署人数）
      var style2 = w.CR.styleByKey(s.style);
      if (style2 && style2.item && style2.item.deploy) {
        s.itemSlot = { kind: 'item', idx: 99, charId: '__item__', name: style2.item.cn, cls: '特种',
          cost: 5, ready: true, cd: 0, item: style2.item, style: s.style };
      }
    });
  };

  /* ---------- 模式钩子 ---------- */
  Battle.prototype.modeInit = function () {
    var mod = (w.BModes && w.BModes[this.mode]) || null;
    this.modeObj = mod && mod.create ? mod.create(this) : null;
    /* 官方预置装置实体化（盐坨子炮 / 盾与墙）：必须等 modeObj 就位后再建，
       因为它要读 modeObj.deviceSkip（堡垒守御/漂航的装置由玩法自己实例化，避免重复实体）。 */
    this.initDevices();
  };

  /* 阻挡数的「特性 / 技能」改写：把三条规则收在一处，供 updateOps（每帧）与 castSkill（开技能当帧）共用。
     ① 执旗手(bearer)：官方特性「技能发动期间阻挡数变为 0」，技能结束立刻恢复
        （构建/gd excel__character_table 的 description 逐字；参考 professions.js:331-336 installBearer）。
        这是用户报的「琴柳开技能后阻挡数没降为 0」。
     ② 解放者(librator)：官方特性「通常时不攻击且阻挡数为 0」，开技能才拿回阻挡数
        （参考 professions.js:291-319 installLibrator 的 blockCnt:-99 / removeBuff）。
     ③ 技能描述原文「阻挡数变为0」的技能（宴 S1「分神」），与技能同生命周期。
     改小当帧立刻释放挡不住的敌人（参考 ai.js:133-142 enforceBlockCapacity：从最后挡进来的开始放）。 */
  Battle.prototype.syncBlockTrait = function (op) {
    if (!op || op.kind !== 'op') return;
    if (!op.noBlockUnlessSkill && !op.flagBearer && !(op.skillActive && op.skill && op.skill.blockZero)) return;
    var baseB = op.baseBlock || 0;
    var zeroNow = (op.flagBearer && op.skillActive) || (op.skillActive && op.skill && op.skill.blockZero);
    var wantB = op.noBlockUnlessSkill ? (op.skillActive ? baseB : 0) : (zeroNow ? 0 : baseB);
    if ((op.block || 0) !== wantB) { op.block = wantB; if (op.blockUsed > 0) this.enforceBlock(op); }
  };
  /* ---------- 查询 ---------- */
  Battle.prototype.freeBlock = function (op) { return op.down ? 0 : Math.max(0, (op.block || 0) - (op.blockUsed || 0)); };
  /* ---------------- 阻挡（对照参考实现 server/sim/battle/blocking.js） ----------------
     参考实现把阻挡拆成三件事，我们原来是「敌人走进格子那一刻判一次」：
       1) 接触判定 _checkBlock：**每一帧**对**未阻挡的敌人**（含着不动 / 被晕 / 刚被部署到它身上的干员）
          按**阻挡半径**判定（地面 0.7071 格 = 格子外接圆），取距离最近的阻挡者，最近者胜；
       2) 容量 _blockerFor：used + blockWeight <= blockCnt；
       3) 释放 enforceBlockCapacity：阻挡数被削（解放者开/关技能、buff）时从**最后挡进来的**开始放。
     只做「走进格子」的判定会漏掉两种情况：干员被部署到敌人所在格（距离 0 → 应当立刻阻挡），
     以及敌人被推开后落进阻挡半径内。 */
  /** 接触式阻挡判定：返回是否（现在）被挡。半径与参考 constants.js:36-37 BLOCK_RADIUS_SQ 一致。 */
  Battle.prototype.tryBlock = function (e) {
    if (e.blockedBy) return true;
    if (e.dead || e.reachedEnd || e.friendly) return false;
    /* 官方「浮空」：不占用阻挡位、也不能被阻挡
       （来源：参考-强堡协议-01 §1 状态标志，文档:320「unblockable/levitate/fear/sleep 不阻挡」）。
       施加浮空时已在 abilityHit / runOps 的 cc 分支里 unblockAll，这里再挡一次每帧的接触判定。 */
    if (e.levitate > 0) return false;
    var fly = !!(e.isFlying || e.flying);
    var r0 = Math.round(e.fy), c0 = Math.round(e.fx);
    var best = null, bd = Infinity;
    for (var r = r0 - 1; r <= r0 + 1; r++) {
      if (r < 0 || r >= this.H) continue;
      for (var c = c0 - 1; c <= c0 + 1; c++) {
        if (c < 0 || c >= this.W) continue;
        if (!fly && r !== r0 && c !== c0) continue;   // 对角邻格中心距离 √0.5 ≥ 地面半径，永远够不到
        var op = this.opAt(c, r);
        if (!op || op.dead) continue;
        if (fly && !op.canBlockAir) continue;         // 官方：只有巡空者（blockFly）能挡空中单位
        if (this.freeBlock(op) < (e.blockCost || 1)) continue;
        var d2 = (e.fx - c) * (e.fx - c) + (e.fy - r) * (e.fy - r);
        var r2 = op.kind === 'device' ? BLOCK_R_SQ.device : (fly ? BLOCK_R_SQ.fly : BLOCK_R_SQ.ground);
        if (d2 < r2 && d2 < bd) { best = op; bd = d2; }
      }
    }
    if (!best) return false;
    e.blocked = true; e.blockedBy = best.uid;
    best.blockUsed = (best.blockUsed || 0) + (e.blockCost || 1);
    e.blockSeq = ++this.blockSeq;
    return true;
  };
  /** 释放超出阻挡数的敌人（参考 ai.js:133-142 enforceBlockCapacity，从最后挡进来的开始放） */
  Battle.prototype.enforceBlock = function (op) {
    var cap = (op.dead || op.down) ? 0 : Math.max(0, op.block || 0);
    var list = [], i, e;
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (!e.dead && e.blockedBy === op.uid) list.push(e); }
    var used = 0;
    for (i = 0; i < list.length; i++) used += (list[i].blockCost || 1);
    if (used <= cap) { op.blockUsed = used; return; }
    list.sort(function (a, b) { return (b.blockSeq || 0) - (a.blockSeq || 0); });
    for (i = 0; i < list.length && used > cap; i++) {
      e = list[i];
      e.blockedBy = 0; e.blocked = false;
      used -= (e.blockCost || 1);
    }
    op.blockUsed = Math.max(0, used);
  };
  /** 阻挡数（含「常态阻挡为 0」的特性：解放者未开技能时 op.block 已被同步为 0） */
  Battle.prototype.blockOf = function (op) { return op && !op.down ? Math.max(0, op.block || 0) : 0; };
  Battle.prototype.opAt = function (x, y) {
    // 求援中的干员已经停止行动，不再阻挡
    for (var i = 0; i < this.ops.length; i++) { var o = this.ops[i]; if (!o.dead && !o.down && o.x === x && o.y === y) return o; }
    return null;
  };
  Battle.prototype.enemiesInRange = function (op, cells) {
    var out = [], self = this;
    cells = cells || op.cells;
    var air = op.canHitAir !== false;
    this.enemies.forEach(function (e) {
      if (e.dead || e.reachedEnd) return;
      if (e.friendly) return;                            // 友好单位（乌萨斯平民等）不可被选中
      if ((e.flying || e.isFlying) && !air) return;      // 地面干员打不到空中
      /* 官方「隐形」：远程单位无法选中；近战（阻挡中）仍可攻击 */
      if (e.invisible > 0 && op.pos === 'RANGED' && e.blockedBy !== op.uid) return;
      /* 官方视野系统：视野外的敌方单位不可被索敌（近似口径，见 loadEnv 注释） */
      if (!self.enemySeen(e)) return;      // 注意：forEach 回调里的 this 不是 Battle，必须用 self
      for (var i = 0; i < cells.length; i++) {
        if (Math.round(e.fx) === op.x + cells[i][0] && Math.round(e.fy) === op.y + cells[i][1]) { out.push(e); return; }
      }
    });
    return out;
  };
  /** 敌方在若干我方候选里的选目标顺序：嘲讽等级高者先 → 最后部署者先
      （官方敌方索敌：阻挡→特殊优先级→仇恨值「更容易被攻击→…→最后部署的目标」；
        参考 targeting.js:244-248 aggroCmp。我们原来取 this.ops 里第一个命中的，正好取反了。） */
  Battle.prototype.pickAllyTarget = function (e, cands) {
    var best = null, bi = -1, bt = 0;
    for (var i = 0; i < cands.length; i++) {
      var o = cands[i];
      var ta = o.taunt || 0;
      if (!best || ta > bt || (ta === bt && i > bi)) { best = o; bi = i; bt = ta; }
    }
    return best;
  };
  /** 某条路线的「后继段长度」缓存（pts 为静态数据，只算一次） */
  Battle.prototype.routeSuffix = function (route) {
    var pts = route && route.pts;
    if (!pts || !pts.length) return null;
    if (!route._suf || route._sufN !== pts.length) {
      var n = pts.length, suf = new Array(n);
      suf[n - 1] = 0;
      for (var k = n - 2; k >= 0; k--) {
        suf[k] = suf[k + 1] + Math.abs(pts[k + 1][0] - pts[k][0]) + Math.abs(pts[k + 1][1] - pts[k][1]);
      }
      route._suf = suf; route._sufN = n;
    }
    return route._suf;
  };
  /** 敌人到终点的剩余路径长度（格）。参考 ai.js:535 remainingDistance。
      官方索敌是「优先攻击剩余路径最短的敌人」，不是「推进度最大」——两者在
      多路线、路线长度不同的关卡里会给出不同的目标。 */
  Battle.prototype.enemyRemain = function (e) {
    var route = this.routes[e.routeId] || this.routes[0];
    var suf = this.routeSuffix(route);
    if (!suf) return (e.wpIdx || 0) + (e.moveProgress || 0);
    var pts = route.pts;
    var i = Math.max(0, Math.min(e.wpIdx || 0, pts.length - 1));
    var d = Math.abs(pts[i][0] - e.fx) + Math.abs(pts[i][1] - e.fy);
    return d + suf[i];
  };
  /** 索敌：被自己阻挡的敌人优先 → 嘲讽等级 → 剩余路径最短 → 出场更早
      （官方干员索敌；参考 targeting.js:206-222 sortEnemyTargets） */
  Battle.prototype.pickTarget = function (op) {
    // 解放者 / 阵法术师：常态不进行攻击
    if (op.noAttackUnlessSkill && !op.skillActive) return null;
    var blocked = null;
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      if (e.dead || e.reachedEnd) continue;
      if (e.blockedBy === op.uid) { blocked = e; break; }
    }
    if (blocked) return blocked;
    var list = this.enemiesInRange(op);
    if (!list.length) return null;
    var self = this, seq = {};
    for (i = 0; i < this.enemies.length; i++) seq[this.enemies[i].uid] = i;
    list.sort(function (a, b) {
      var ta = a.taunt || 0, tb = b.taunt || 0;
      if (ta !== tb) return tb - ta;
      var da = self.enemyRemain(a), db = self.enemyRemain(b);
      if (da !== db) return da - db;
      return (seq[a.uid] || 0) - (seq[b.uid] || 0);
    });
    return list[0];
  };

  /* ---------------- L-44"留声机"（官方 trap_014_tower） ----------------
     官方数据：地块位置来自关卡 predefines（data/level-devices.js）；
       · 范围 x-2（5×5 去四角，21 格）
       · 技能 sktok_tower 黑板：talent@tower_t_4[magic_attack].atk_scale = 0.05
                              talent@tower_t_5[heal][persistent].interval = 5
                              attack@tower_heal[target].hp_ratio = 0.1
       · 阶段目标 occupy 的阈值由 trap_179_muctrl 的 tower_y1 / tower_y2 给出
         （IG-3：3 / 4 / 8，与关卡 objectives 的 occupy 3/4/8 完全一致）
     占领判定：官方没有公开 tower_y1 之外的占领规则，这里用「范围内双方单位数差值推动进度条」
     的拔河模型（TOWER_RATE），并在文档里标注为近似实现。 */
  var TOWER_ATK = 300;        // 官方表里留声机 atk = 0，atk_scale=0.05 无法单独定出实际数值
  var TOWER_SCALE = 0.05;     // 官方黑板 talent@tower_t_4[magic_attack].atk_scale
  var TOWER_HEAL_RATIO = 0.1; // 官方黑板 attack@tower_heal[target].hp_ratio
  var TOWER_HEAL_INT = 5;     // 官方黑板 talent@tower_t_5[heal][persistent].interval
  var TOWER_RATE = 16;        // 占领进度每秒变化（近似值，单位：进度点/秒·单位差）
  var TOWER_FULL = 100;

  Battle.prototype.initTowers = function () {
    this.towers = [];
    var devs = (w.CR_DEVICES || {})[this.L.id] || [];
    var self = this;
    devs.forEach(function (d) {
      if (d.k !== 'trap_014_tower') return;
      self.towers.push({
        x: d.x, y: d.y, alias: d.a || '', charge: 0, owner: 0,
        cd: 1.5, healT: TOWER_HEAL_INT, pulse: 0, cells: null
      });
    });
    if (this.towers.length) {
      var cells = F.rangeCells('x-2', 1) || null;
      this.towers.forEach(function (t) { t.cells = cells; });
    }
  };
  /* ==========================================================================
     官方预置装置的行为模拟（第 112 轮补齐；对应 文档/78 §7 遗留项 1、文档/73 §4）
     --------------------------------------------------------------------------
     对象：IG-S-1（act2multi_hard-01）的盐坨子炮 trap_196_cnnon、
           IG-S-5（act2multi_fortress-hard-01）的盾与墙 trap_219_fttreant。
     文档口径：「分支表 / extraRoutes / SPAWN 路径已就位，装置本身未模拟 ⇒ 真实对局不会自行触发」。
     官方数据（全部来自本地官方表，逐条给出出处，没有编造）：
       · 实例 / 坐标 / alias / 黑板覆盖：data/level-devices.js
         （构建/build_level_devices.js 从关卡 predefines.tokenInsts 抽；data/ 只读）
         盐坨子炮：act2multi_hard-01 的 trap_196_cnnon#1..6，黑板 talent@branch_id = route_1..6
         盾与墙：act2multi_fortress-hard-01 的 24 个实例，黑板 branch_id = lsj_branch_N
       · 装置属性：构建/gd/excel__character_table.json 的 attributesKeyFrames[].data
         盐坨子炮 level1-3 maxHp30000/atk1200；level4+ maxHp50000/atk1500；def3000；baseAttackTime=6
         盾与墙   maxHp40000 / atk0 / def1000 / res50 / baseAttackTime=1；描述「遮挡我方单位的视野」
         留声机   maxHp100 / baseAttackTime=1.5（与引擎既有 TOWER 常量 1.5 交叉一致）
         ⚠ level-devices.js 里**没有** level 字段、data/ 只读 ⇒ 盐坨子炮取 level1 基值 30000/1200。
       · 装置技能：trap_196_cnnon→sktok_cnnon（官方黑板为空）、trap_219_fttreant→sktok_fttreant_1（空）
       · 官方天赋描述（唯一给出的周期信息）：
         盾与墙 talent「生长」：「每隔**15秒**向周围 4 格的<草毯>生长<树丛>」⇒ period = 15s
         盐坨子炮没有天赋描述、技能黑板为空 ⇒ 官方**没有给周期数值**，
           取官方 baseAttackTime = 6 作为开火周期（它唯一的官方时间字段），已标注为近似。
     ⚠ 明确记为「近似 / 未做到」的部分：
       · 盾与墙「向周围 4 格生长<树丛>」需要草毯/树丛地块实体，本作地块数据里没有 → 只打官方分支，
         不生成地块；
       · 盐坨子炮的弹道官方未公开 → 实现为「对官方攻击范围内的一名我方单位造成一次 atk 物理伤害」；
       · 分支的触发时机官方未公开 → 取「装置首次周期到点」为触发点（盐坨子炮同时要求该次开火真的命中，
         否则不空放；盾与墙没有攻击，首拍到点即生长）。
     与既有系统的关系：装置实体走 this.ops 的 kind='device'（与 spawnBranchDevice / 携带物同一套），
     血量与存活走 hurtOp / killOp / updateOps 的装置分支；绘制走 render.drawOp 的装置分支。
     ========================================================================== */
  /* 官方属性表（excel__character_table attributesKeyFrames）：hp/atk/def/res/period/rangeId/hostile */
  var DEVICE_BEHAVIOR = {
    /* 盐坨子炮：rangeId 的档位来自官方 talent「EnemyCannon00」的 rangeId 4-1/5-1/6-1（level 1/2+/? ）；
       促融 IG-S-1 用的是 level 4/5 ⇒ 取 5-1（5×5 大范围，官方 level5 档）。 */
    trap_196_cnnon:    { name: '盐坨子炮', hp: 30000, atk: 1200, def: 3000, res: 0, period: 6,  rangeId: '5-1', hostile: true },
    trap_219_fttreant: { name: '盾与墙',   hp: 40000, atk: 0,    def: 1000, res: 50, period: 15, rangeId: null, hostile: true, visionBlock: true },
    /* 官方 trap_172_trbox「宝箱」（工作线 E 补）：官方关卡页把它列在 map 装置里，
       天赋原文「周围4格每有一个我方单位，每秒回复1点技力」（构建/gd/excel__character_table.json
       的 talents[0].candidates[0].description）。它本身没有攻击，也不需要周期技能：
       效果由 modes.js 的堡垒段按帧结算（见 foldApply ⑦），这里只把它实体化，
       让「数据里有、引擎里没有」这条缺口闭合。血量官方未公开 ⇒ 取 100（[近似]，与留声机同档）。 */
    trap_172_trbox:    { name: '宝箱',   hp: 100, atk: 0, def: 0, res: 0, period: 99, rangeId: null, hostile: false }
  };
  Battle.prototype.initDevices = function () {
    /* 重建前先摘掉上一批「预置装置实体」（只认 devKey，不动分支出生的城防路障等）——
       障碍漂航的航段热切换会重新 loadLevel，同一批装置不能重复堆叠。 */
    if (this.ops) this.ops = this.ops.filter(function (o) { return !o.devKey; });
    this.devices = [];
    var devs = (w.CR_DEVICES || {})[this.L.id] || [];
    var self = this;
    devs.forEach(function (d) {
      var spec = DEVICE_BEHAVIOR[d.k];
      if (!spec) return;
      /* 堡垒守御的设施由 modes.fortress 自己实例化（modeObj.facs），避免重复实体 */
      if (self.modeObj && self.modeObj.deviceSkip && self.modeObj.deviceSkip[d.k]) return;
      var bb = d.b || {};
      var ca = self.charAttrOf({ charId: d.k, key: d.k, branchTok: d.a }) || {};
      var ent = {
        kind: 'device', uid: self.nextOpUid(), charId: d.k, eid: d.k, devKey: d.k,
        name: spec.name, side: 'AB', cls: '重装', pos: 'MELEE',
        x: d.x, y: d.y, facing: 1,
        hp: (ca.max_hp || spec.hp), maxHp: (ca.max_hp || spec.hp),
        atk: (ca.atk || spec.atk), def: (ca.def || spec.def), res: (ca.magic_resistance || spec.res),
        baseBlock: 0, block: 0, blockUsed: 0, blockTargets: [], buffs: [],
        cells: spec.rangeId ? F.rangeCells(spec.rangeId, 1) : [], rangeId: spec.rangeId,
        atkInterval: spec.period, cd: spec.period, t: spec.period, period: spec.period,
        hostile: !!spec.hostile, visionBlock: !!spec.visionBlock,
        alias: d.a || '', branchId: bb.branch_id || bb['talent@branch_id'] || null,
        skill: {}, spMax: 0, sp: 0, skillActive: false, skillTimer: 0, skillUses: 0,
        actionTimer: 0, ramp: 0, dead: false, down: false, life: Infinity, state: 'idle'
      };
      self.applyCharAttr(ent);
      self.ops.push(ent);
      self.devices.push(ent);
    });
    /* 视野遮挡格（盾与墙：官方描述「遮挡我方单位的视野」）——只在开启视野系统的关卡生效 */
    this.visionBlock = {};
    this.devices.forEach(function (e) { if (e.visionBlock && !e.dead) self.visionBlock[e.x + ',' + e.y] = 1; });
    this.hasVisionBlock = Object.keys(this.visionBlock).length > 0;
  };
  /** 装置每帧：周期到点 → 按官方技能打一次效果 + 打出该装置的官方分支 */
  Battle.prototype.updateDevices = function (dt) {
    if (!this.devices || !this.devices.length) return;
    var self = this;
    this.devices.forEach(function (d) {
      if (d.dead) return;
      d.t -= dt;
      if (d.t > 0) return;
      d.t = Math.max(0.5, d.period || 6);
      self.devicePulse(d);
    });
  };
  Battle.prototype.devicePulse = function (d) {
    var self = this, fired = false;
    /* ① 官方技能效果：有攻击力且官方给了攻击范围时，对范围内的我方单位造成一次伤害 */
    if (d.atk > 0 && d.cells && d.cells.length) {
      var cands = [];
      this.ops.forEach(function (o) {
        if (o.dead || o.down || o.kind !== 'op' || o.side === 'AB') return;
        for (var i = 0; i < d.cells.length; i++) {
          if (o.x === d.x + d.cells[i][0] && o.y === d.y + d.cells[i][1]) { cands.push(o); return; }
        }
      });
      if (cands.length) {
        /* 官方描述「优先攻击生命上限最高的单位」是留声机的；盐坨子炮没有该描述 ⇒ 用通用仇恨顺序 */
        var t = this.pickAllyTarget(d, cands);
        this.hurtOp(t, d.atk, 'physical', null);
        this.fx('boom', t.x + .5, t.y + .5, { color: '#ff9a3c', scale: 1.1 });
        this.push({ t: 'deviceFire', name: d.name, x: d.x, y: d.y, target: t.name, n: d.atk });
        fired = true;
      }
    }
    /* ② 官方分支：装置的 branch_id / talent@branch_id 就是它这次技能要打出的分支
          （activateToken 里已经实现了「装置自带分支」这条路径）。
          官方**没有公开**分支的触发条件，只给了「装置技能要打出 branch_id」这一个事实 ⇒
          口径：装置**首次周期到点**即打出自己的分支（与官方天赋描述的周期一致）。
          注意这不违反「不对空放」：分支本身不是攻击，攻击那一步（上面的 ①）仍然
          必须有真实目标才结算伤害。activateToken 本身幂等，所以每台装置只会开一次分支。 */
    if (d.alias) {
      if (this.activateToken(d.alias)) {
        this.push({ t: 'deviceBranch', name: d.name, alias: d.alias, branch: d.branchId || null });
      }
    }
    return fired;
  };
  /** 攻击范围内的敌对装置（我方干员的次级目标，见 updateOps 的注释） */
  Battle.prototype.hostileDeviceInRange = function (op) {
    var cells = op.cells || [];
    for (var i = 0; i < this.ops.length; i++) {
      var d = this.ops[i];
      if (d.kind !== 'device' || d.dead || !d.hostile) continue;
      for (var c = 0; c < cells.length; c++) {
        if (d.x === op.x + cells[c][0] && d.y === op.y + cells[c][1]) return d;
      }
    }
    return null;
  };

  /* ==========================================================================
     官方 branches / extraRoutes（cooperate_get_branch 全链路）
     数据：构建/build_level_runes.js 从官方关卡 JSON 抽出，写在 data/level-runes.js：
       CR_BRANCHES[id]     = { br:{分支名:[动作]}, tok:{装置别名:分支名}, trig:[[别名,分支名]] }
       CR_EXTRA_ROUTES[id] = [{pts,fly,stat}]；分支动作的 routeIndex 就是它的下标
     官方语义（waves 里没有任何 branch 引用，分支由别的机制驱动）：
       · predefines.tokenInsts[].overrideSkillBlackboard.branch_id ⇒ 该装置技能要触发的分支
         （IG-TR-3 的混凝土路障 trap_208_mufrst#N → hstone#N）
       · rune env_gbuff_new key=cooperate_get_branch ⇒ 「拿到」alias 这个 token 就开 branch_id 分支
         （IG-TR-3：alias=trap_097_hstone#N（城防路障）→ branch_id=r_hstone#N）
         **alias 陷阱**：alias 去掉前缀得到的是另一个同名分支（hstone#N ≠ r_hstone#N），
         必须用 branch_id，直接拿 alias 当分支名会开错分支。
     触发入口：activateToken(别名)——由「装置被激活/维护完成」或分支动作 ACTIVATE_PREDEFINED 调用。
     ========================================================================== */
  /** 分支 ACTIVATE_PREDEFINED 出来的装置里，会阻挡敌人的那些 */
  var BRANCH_BLOCK = {
    /* 「城防路障」：生命来自官方 rune char_attribute_add{char:trap_097_hstone, max_hp:3000}；
       阻挡语义来自装置名「城防路障」与官方技能 sktok_muruino 描述「可以生成阻挡敌人的城防屏障」
       （官方没有公开该装置的 blockCnt，按 1 近似） */
    trap_097_hstone: { name: '城防路障', block: 1 }
  };
  Battle.prototype.loadBranches = function () {
    var w2 = w;
    this.branchDef = (w2.CR_BRANCHES || {})[this.L.id] || (w2.CR_BRANCHES || {})[this.L.code] || null;
    this.extraRoutes = (w2.CR_EXTRA_ROUTES || {})[this.L.id] || (w2.CR_EXTRA_ROUTES || {})[this.L.code] || null;
    this.tokens = {};                  // 官方预置 token 别名 → {active,x,y,key}
    this.branchRan = {};               // 分支名 → 触发次数
    this.branchLog = [];               // 探针/联机排查用
    var self = this;
    this.devByAlias = {};
    ((w2.CR_DEVICES || {})[this.L.id] || []).forEach(function (d) { if (d.a) self.devByAlias[d.a] = d; });
  };
  /** 分支动作 ACTIVATE_PREDEFINED 的坐标：
      ①官方装置实例坐标（predefines.tokenInsts） ②触发者坐标 ③该动作 extraRoutes 的起点（近似口径） */
  Battle.prototype.branchTokenPos = function (alias, ri, fromAlias) {
    var dev = this.devByAlias && this.devByAlias[alias];
    if (dev) return [dev.x, dev.y];
    var ft = fromAlias && this.tokens[fromAlias];
    if (ft && ft.x != null) return [ft.x, ft.y];
    var er = this.extraRoutes && this.extraRoutes[ri];
    if (er && er.pts && er.pts.length) return [er.pts[0][0], er.pts[0][1]];
    return [null, null];
  };
  /** 「拿到」一个官方预置 token（装置激活 / 分支 ACTIVATE_PREDEFINED）：返回是否首次激活 */
  Battle.prototype.activateToken = function (alias, x, y) {
    if (!alias) return false;
    var cur = this.tokens[alias];
    if (cur && cur.active) return false;
    var self = this;
    var dev = this.devByAlias && this.devByAlias[alias];
    if (dev) { if (x == null) x = dev.x; if (y == null) y = dev.y; }
    var bb = (dev && dev.b) || {};
    var tok = this.tokens[alias] = {
      alias: alias, active: true, t: +(this.time || 0).toFixed(2), x: x, y: y,
      key: dev ? dev.k : String(alias).split('#')[0]
    };
    this.branchLog.push({ t: 'token', alias: alias, x: x, y: y });
    this.push({ t: 'token', alias: alias, name: (dev && dev.n) || alias, x: x, y: y });
    var D = this.branchDef;
    if (D) {
      /* 官方装置自带的分支：装置技能触发。CR_BRANCHES.tok 是「装置别名 → 分支名」的表
         （构建期从 predefines.tokenInsts[].overrideSkillBlackboard 的 branch_id 抽出），
         找不到时退回读装置自己黑板里的 branch_id。 */
      var own = (D.tok || {})[alias] || bb.branch_id;
      if (own) this.runBranch(own, alias);
      /* 官方 cooperate_get_branch：拿到这个 token 就开一条新的分支路线 */
      (D.trig || []).forEach(function (p) { if (p[0] === alias) self.runBranch(p[1], alias); });
    }
    this.spawnBranchDevice(alias, tok, dev);
    return true;
  };
  /** 官方分支动作：SPAWN（在 extraRoutes 上出怪）/ ACTIVATE_PREDEFINED（激活预置装置） */
  Battle.prototype.runBranch = function (name, fromAlias) {
    var D = this.branchDef;
    if (!D || !name) return 0;
    var acts = (D.br || {})[name];
    if (!acts || !acts.length) return 0;
    var self = this, n = 0;
    this.branchRan[name] = (this.branchRan[name] || 0) + 1;
    this.branchLog.push({ t: 'branch', name: name, from: fromAlias || null });
    this.push({ t: 'branch', name: name, from: fromAlias || null });
    acts.forEach(function (a) {
      if (a.a === 'SPAWN') {
        for (var i = 0; i < (a.n || 1); i++) if (self.spawnBranchUnit(a.k, a.ri, a)) n++;
      } else if (a.a === 'ACTIVATE_PREDEFINED') {
        var pos = self.branchTokenPos(a.k, a.ri, fromAlias);
        if (self.activateToken(a.k, pos[0], pos[1])) n++;
      }
    });
    return n;
  };
  /** 分支 SPAWN：立刻在官方 extraRoutes[ri] 上生成（不是走时间轴） */
  Battle.prototype.spawnBranchUnit = function (id, ri, act) {
    var er = (this.extraRoutes || [])[ri];
    if (!er || !er.pts || !er.pts.length) return null;
    var end = er.pts[er.pts.length - 1];
    var side = this.goals.A[end.join(',')] ? 'A' : (this.goals.B[end.join(',')] ? 'B' : 'A');
    var e = this.spawnUnit(id, ri, side, er);   // 第 5 个实参现在专用于 shared，分支生成不是共同敌手
    if (!e) return null;
    this.enemies.push(e);
    this.push({ t: 'branchSpawn', branch: act && act.b, name: e.name, side: side, ri: ri });
    return e;
  };
  /** 分支 ACTIVATE_PREDEFINED 的实体化：城防路障（官方数值见 BRANCH_BLOCK）
      同格已有装置（堡垒守御的混凝土路障）→ 按官方数值强化它，否则新建一个阻挡装置。 */
  Battle.prototype.spawnBranchDevice = function (alias, tok, dev) {
    var key = tok && tok.key;
    var spec = key && BRANCH_BLOCK[key];
    if (!spec || tok.x == null || tok.y == null) return null;
    /* 官方 rune char_attribute_add{char:trap_097_hstone, max_hp:3000} —— 走统一的 charAttribute 查询
       （charAttr 优先、tokAttr 兜底，见 charAttrOf；别名 trap_097_hstone#N 也能命中） */
    var attrs = this.charAttrOf({ charId: key, key: key, branchTok: alias });
    var hp = (attrs && attrs.max_hp) || spec.hp || 0;
    var exist = null, i;
    for (i = 0; i < this.ops.length; i++) {
      var o = this.ops[i];
      if (o.kind === 'device' && !o.dead && o.x === tok.x && o.y === tok.y) { exist = o; break; }
    }
    if (exist) {
      exist.name = spec.name; exist.branchTok = alias;
      if (hp) { exist.maxHp = hp; exist.hp = hp; }
      if (spec.block) { exist.baseBlock = spec.block; exist.block = spec.block; }
      this.push({ t: 'branchDevice', name: spec.name, x: tok.x, y: tok.y, upgrade: 1 });
      return exist;
    }
    var d = {
      kind: 'device', uid: this.nextOpUid(), name: spec.name, side: 'AB',
      x: tok.x, y: tok.y, facing: 1, hp: hp || 1000, maxHp: hp || 1000,
      atk: 0, def: 0, res: 0, baseBlock: spec.block || 0, block: spec.block || 0, blockUsed: 0,
      blockTargets: [], buffs: [], dead: false, down: false, cells: [], skill: {}, spMax: 0, sp: 0,
      cls: '重装', pos: 'MELEE', atkInterval: 99, cd: 99, ramp: 0, branchTok: alias
    };
    this.ops.push(d);
    this.push({ t: 'branchDevice', name: spec.name, x: tok.x, y: tok.y });
    return d;
  };

  /* ---------------- 官方 globalBuffs（prefabKey + 黑板） ----------------
     数据：构建/build_level_runes.js → window.CR_GBUFF[code] = [{k:prefabKey, bb:黑板|null}]
     只有 prefabKey、黑板为 null 的条目拿不到参数（mainline12_sightManager / night_map_default /
     act27sisde_enemy_global_buff），按文档结论只做「存在性」判定，不编造数值。 */
  /* 官方关卡 id 与关卡文件名偶有差异（FT-S 的 code=act1multi_hard-football，本地官方 JSON 是
     act1multi_football_hard-01；堡垒关 code 用连字符、文件名用下划线）——按下列顺序对齐。 */
  var GB_ALIAS = { 'act1multi_hard-football': 'act1multi_football_hard-01' };
  Battle.prototype.gbuffKey = function () {
    var sc = ((w.CR_LEVEL_BY_ID || {})[this.stageId] || {}).code || '';
    var cands = [sc, String(sc).replace(/-/g, '_'), GB_ALIAS[sc], this.L.id, this.L.code];
    for (var i = 0; i < cands.length; i++) if (cands[i] && (w.CR_GBUFF || {})[cands[i]]) return cands[i];
    return null;
  };
  Battle.prototype.gbuffList = function () {
    var k = this.gbuffKey();
    return k ? (w.CR_GBUFF || {})[k] : null;
  };
  Battle.prototype.gbuffOf = function (key) {
    var l = this.gbuffList();
    if (!l) return null;
    for (var i = 0; i < l.length; i++) if (l[i].k === key) return l[i].bb;
    return null;
  };
  /** 该关卡是否声明了某个官方 globalBuff（黑板可能为 null） */
  Battle.prototype.hasGbuff = function (key) {
    var l = this.gbuffList();
    if (!l) return false;
    for (var i = 0; i < l.length; i++) if (l[i].k === key) return true;
    return false;
  };

  /* ==========================================================================
     官方 env_system_new 环境系统
     数据（构建/build_level_runes.js 抽出，写在 data/level-runes.js）：
       CR_RUNES[code][mask].env  该 rune 的 key（→kind）+ 全部黑板参数
       CR_ENV_SKILL              同机制官方技能的黑板（env_007 沙尘暴缺 interval/atk/move_speed，
                                取 excel__skill_table.sktok_storm：interval=2 damage=100 atk=-0.5
                                sand_storm[enemy].move_speed=-0.4 respawn_time=1.5 duration=1500）
       CR_ENV_DEV                关卡 predefines 直接摆的沙尘暴装置 trap_036_storm（IG-S-2）+ 土石结构坐标
     本段实现 env_007_act27side 沙尘暴（IG-9 由 rune 驱动 / IG-S-2 由装置驱动，同一套机制）：
       · 每次 interval 对**暴露**的我方单位造成 ally_damage×damage_scale 真实伤害 + ep_damage×damage_scale 元素损伤；
       · 掩体（官方「土石结构」trap_032_mound 所在格）：伤害 ×(1-damage_resistance)；
       · 敌方 enemy_damage=0（官方值，IG-9 不伤害敌人）；攻击力 ×(1+atk)（sk tok_storm atk=-0.5）；
       · 敌方移速 ×(1+sand_storm[enemy].move_speed)（sk tok_storm -0.4）；
       · 再部署时间 +remaining_respawn_time（官方描述「再部署时间延长」）；
       · duration 秒后沙尘暴结束（IG-9 官方 duration=999）。
     元素种类官方只给了 ep_damage 数值、没给种类 ⇒ 按「侵蚀损伤」(WATER) 实现（显式近似）。
     ========================================================================== */
  Battle.prototype.loadEnv = function () {
    var w2 = w;
    var rune = (this.runes && this.runes.env) || null;
    var dev = (w2.CR_ENV_DEV || {})[this.L.id] || null;
    var sk = ((w2.CR_ENV_SKILL || {}).sandstorm) || {};
    var self = this;
    this.envStorm = null;
    if (rune && rune.kind === 'sandstorm') {
      this.envStorm = {
        src: rune.key, t: 0, acc: 0,
        duration: (rune.duration != null ? rune.duration : 999),
        interval: sk.interval || 2,             // rune 无该字段 → 同机制官方技能
        atk: sk.atk || 0, moveSpeed: sk.moveSpeed || 0,
        allyDamage: rune.ally_damage || 0, epDamage: rune.ep_damage || 0,
        enemyDamage: rune.enemy_damage || 0,
        damageScale: (rune.damage_scale != null ? rune.damage_scale : 1),
        resistance: (rune.damage_resistance != null ? rune.damage_resistance : 0),
        respawnAdd: rune.remaining_respawn_time || 0
      };
    } else if (dev && dev.kind === 'sandstorm') {
      /* 装置驱动（IG-S-2）：伤害/间隔/攻速/移速/再部署全部取官方 sktok_storm 黑板 */
      this.envStorm = {
        src: dev.src, t: 0, acc: 0, duration: dev.duration || 1500,
        interval: dev.interval || 2, atk: dev.atk || 0, moveSpeed: dev.moveSpeed || 0,
        allyDamage: dev.damage || 0, epDamage: 0, enemyDamage: 0,
        damageScale: 1,
        /* sktok_mound：土石结构「阻挡沙尘暴…不再受到沙尘暴的伤害」→ 掩体内完全免疫 */
        resistance: 1,
        respawnAdd: dev.respawnTime || 0
      };
    }
    /* ---------------- 官方「视野系统」（env_005_mainline12_sightSystem） ----------------
       官方只给了开关、没给半径参数：
         · enve_system_new 的 key=env_005_mainline12_sightSystem（IG-11 / IG-S-1 的 rune，黑板为空）
         · globalBuffs 的 mainline12_sightManager（视野管理）/ night_map_default（夜战）
         · options.configBlackBoard 的 enable_war_fog / CAMERA_VIEW_LEVEL（堡垒守御关为 1）
       ⇒ 半径用**官方干员攻击范围**（rangeId → data/gd-ranges.js 的 cells，四向合并）近似，
         本实现为显式近似（官方无半径字段）。视野外的敌方单位不可被索敌/选中。 */
    var cb = {};
    ((this.L.options || {}).configBlackBoard || []).forEach(function (b2) {
      cb[b2.key] = (b2.valueStr != null && b2.valueStr !== '') ? b2.valueStr : b2.value;
    });
    this.envSight = !!((rune && rune.kind === 'sight') ||
      this.hasGbuff('mainline12_sightManager') || this.hasGbuff('night_map_default') ||
      (Number(cb.enable_war_fog) === 1));
    this.sightSet = {};
    this.sightT = 0;

    /* 掩体格：官方「土石结构」所在格（装置坐标 + 关卡数据） */
    this.moundAt = {};
    ((dev && dev.mounds) || []).forEach(function (p) { self.moundAt[p[0] + ',' + p[1]] = 1; });
    ((w2.CR_DEVICES || {})[this.L.id] || []).forEach(function (d) {
      if (d.k === 'trap_032_mound') self.moundAt[d.x + ',' + d.y] = 1;
    });
  };
  /** 沙尘暴是否仍在持续（官方 duration） */
  Battle.prototype.envStormActive = function () {
    var s = this.envStorm;
    return !!(s && s.t < s.duration);
  };
  /** 单位是否受沙尘暴影响（站在官方「土石结构」掩体格上则不受） */
  Battle.prototype.stormCover = function (u) {
    if (!this.moundAt || !u) return false;
    var x = (u.x != null) ? u.x : Math.round(u.fx), y = (u.y != null) ? u.y : Math.round(u.fy);
    return !!this.moundAt[x + ',' + y];
  };
  Battle.prototype.envStormExposed = function (u) {
    if (!this.envStormActive() || !u) return false;
    if (u.kind === 'enemy') return true;              // 敌方：沙尘暴对敌方的效果与掩体无关（官方只对「我方单位」描述掩体）
    return !this.stormCover(u);
  };
  /** 官方 env：沙尘暴对我方单位攻击力 / 敌方移动速度的倍率 */
  Battle.prototype.envSpdMul = function () {
    var s = this.envStorm;
    return (s && this.envStormActive()) ? (1 + (s.moveSpeed || 0)) : 1;
  };
  /** 再部署时间：官方描述「暴露在沙尘暴中…再部署时间延长」 */
  Battle.prototype.redeployCd = function (op, rmul) {
    var cd = (op.redeploy || 70) * (rmul == null ? 1 : rmul);
    var s = this.envStorm;
    if (s && this.envStormActive() && op && this.envStormExposed(op)) cd += (s.respawnAdd || 0);
    return cd;
  };
  /** 每帧推进环境（由 tick 调用） */
  Battle.prototype.updateEnv = function (dt) {
    var s = this.envStorm;
    if (!s || this.finished) return;
    if (s.t >= s.duration) return;
    s.t += dt;
    s.acc += dt;
    if (s.acc < s.interval) return;
    s.acc -= s.interval;
    this.stormPulse();
  };
  /** 沙尘暴一次脉冲：官方黑板数值结算（生命值流失 + 元素损伤） */
  Battle.prototype.stormPulse = function () {
    var s = this.envStorm, self = this;
    var n = 0;
    this.ops.forEach(function (o) {
      if (o.dead || o.down || o.kind !== 'op') return;
      if (self.stormCover(o)) return;                 // 掩体（土石结构）内的单位不受沙尘暴影响
      var hp = Math.round(s.allyDamage * s.damageScale);
      var ep = Math.round(s.epDamage * s.damageScale);
      if (hp > 0) self.hurtOp(o, hp, 'true', null);
      if (ep > 0 && !o.dead) {
        var pool = self.unitEp(o);
        if (pool.WATER == null) pool.WATER = self.epMax(o);   // 元素种类官方未给：按侵蚀损伤(WATER) 实现（近似）
        self.addEp(o, ep, 'WATER', null);
      }
      n++;
    });
    /* 官方 enemy_damage：IG-9 = 0（沙尘暴不伤害敌方）；字段保留以便其它关卡复用 */
    if (s.enemyDamage > 0) {
      this.enemies.forEach(function (e) {
        if (e.dead || e.reachedEnd) return;
        self.hurtEnemy(e, s.enemyDamage, 'true', null);
      });
    }
    if (n) this.push({ t: 'sandstorm', n: n, hp: Math.round(s.allyDamage * s.damageScale), ep: Math.round(s.epDamage * s.damageScale) });
  };

  /* ---------------- 官方「视野系统」（近似口径见 loadEnv 注释） ---------------- */
  /** 我方单位的视野格：官方攻击范围（rangeId→gd-ranges）四向合并 + 自身格 */
  Battle.prototype.sightCellsOf = function (op) {
    var out = {}, i, d, cs;
    out[op.x + ',' + op.y] = 1;
    for (d = 1; d <= 4; d++) {
      cs = F.rangeCells(op.rangeId, d) || [];
      for (i = 0; i < cs.length; i++) out[(op.x + cs[i][0]) + ',' + (op.y + cs[i][1])] = 1;
    }
    return out;
  };
  /** 重算全图视野（每次 0.2s 或单位变化时） */
  Battle.prototype.updateSight = function (dt) {
    if (!this.envSight) return;
    this.sightT -= dt;
    if (this.sightT > 0) return;
    this.sightT = 0.2;
    var set = {}, self = this;
    this.ops.forEach(function (o) {
      if (o.dead || o.down || o.kind !== 'op') return;
      var c = self.sightCellsOf(o);
      for (var k in c) {
        /* 官方盾与墙 trap_219_fttreant 的描述原文「遮挡我方单位的视野」：
           视线上的中间格只要有遮挡物，这一格就看不见（Bresenham 直线，端点本身不算遮挡）。 */
        if (self.visionBlock && self.hasVisionBlock) {
          var pr = k.split(',');
          if (self.sightBlocked(o.x, o.y, +pr[0], +pr[1])) continue;
        }
        set[k] = 1;
      }
    });
    this.sightSet = set;
    this.enemies.forEach(function (e) {
      if (e.dead || e.reachedEnd) return;
      e.unseen = !set[Math.round(e.fx) + ',' + Math.round(e.fy)];
    });
  };
  /** 视线是否被装置遮挡（Bresenham 直线；起点/终点格不算遮挡）
      —— 只服务官方盾与墙的「遮挡视野」（见 initDevices 的 visionBlock）。 */
  Battle.prototype.sightBlocked = function (x0, y0, x1, y1) {
    var dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    var err = dx - dy, cx = x0, cy = y0, guard = 0;
    while (guard++ < 64) {
      if (cx === x1 && cy === y1) return false;
      var e2 = 2 * err;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
      if (cx === x1 && cy === y1) return false;      // 终点格本身不算遮挡
      if (this.visionBlock[cx + ',' + cy]) return true;
    }
    return false;
  };
  Battle.prototype.enemySeen = function (e) {
    if (!this.envSight) return true;
    return !e.unseen;
  };

  /* ---------------- 官方黑板 projectile_life_time（弹道/残留场存活时间） ----------------
     数据：干员技能黑板里直接给了该键的只有两个（本作可选干员，任何关卡都能带）——
       char_493_firwhl「火哨」S2 skchr_firwhl_2：projectile_life_time=6, burn.atk_scale=0.85
         （官方描述：每次攻击在目标周围四格地面产生一个持续 6 秒的燃烧区域）
       char_1020_reed2「焰影苇草」S2 skchr_reed2_2：projectile_life_time=20, atk_scale=2.4, cooldown=1.5
     规则：技能开启期间每次命中，在目标格生成一个**存活 projectile_life_time 秒**的场，
           每 interval(=cooldown 或 1) 秒对范围内的地面敌人结算一次伤害，到点即消失。
     （敌方技能路径同步支持：fireEnemyAbility 的时长回退链加入该键。） ---------------- */
  Battle.prototype.spawnField = function (spec) {
    if (!this.fields) this.fields = [];
    spec.src = spec.src || '';
    spec.tick = 0;
    spec.acc = 0;
    this.fields.push(spec);
    this.push({ t: 'field', name: spec.src, x: spec.x, y: spec.y, life: spec.life });
    return spec;
  };
  Battle.prototype.updateFields = function (dt) {
    var F2 = this.fields;
    if (!F2 || !F2.length) return;
    var self = this;
    F2.forEach(function (f) {
      f.life -= dt;
      f.acc += dt;
      while (f.acc >= f.interval && f.life > -f.interval) {
        f.acc -= f.interval;
        self.enemies.forEach(function (e) {
          if (e.dead || e.reachedEnd || e.flying) return;      // 官方「地面敌人」
          if (Math.abs(Math.round(e.fx) - f.x) > f.r || Math.abs(Math.round(e.fy) - f.y) > f.r) return;
          self.hurtEnemy(e, f.dmg, f.dmgType || 'arts', null);
        });
      }
    });
    this.fields = F2.filter(function (f) { return f.life > 0; });
  };

  /** 单位是否落在某座留声机的范围内（用 x-2 的格子） */
  Battle.prototype.inTower = function (t, x, y) {
    if (!t.cells) return Math.abs(x - t.x) <= 2 && Math.abs(y - t.y) <= 2;
    for (var i = 0; i < t.cells.length; i++) {
      if (t.x + t.cells[i][0] === x && t.y + t.cells[i][1] === y) return true;
    }
    return false;
  };
  Battle.prototype.updateTowers = function (dt) {
    if (!this.towers || !this.towers.length) return;
    var self = this;
    this.towers.forEach(function (t) {
      if (t.pulse > 0) t.pulse -= dt;
      // 占领：范围内我方（A/B 两名玩家都算我方）与敌方单位数差值推动进度
      var mine = 0, foe = 0;
      self.ops.forEach(function (o) {
        if (o.dead || o.kind !== 'op') return;
        if (self.inTower(t, o.x, o.y)) mine++;
      });
      self.enemies.forEach(function (e) {
        if (e.dead || e.reachedEnd || e.friendly) return;
        if (self.inTower(t, Math.round(e.fx), Math.round(e.fy))) foe++;
      });
      if (mine !== foe) {
        t.charge += (mine - foe) * TOWER_RATE * dt;
        if (t.charge > TOWER_FULL) t.charge = TOWER_FULL;
        if (t.charge < -TOWER_FULL) t.charge = -TOWER_FULL;
        var now = t.charge >= TOWER_FULL ? 1 : (t.charge <= -TOWER_FULL ? -1 : 0);
        if (now !== t.owner) {
          t.owner = now; t.pulse = 1.2;
          self.push({ t: 'tower', side: now === 1 ? 'A' : 'B', owner: now, x: t.x, y: t.y });
        }
      }
      if (t.owner !== 1) return;
      // 占领后：① 周期对范围内敌人造成法术伤害 ② 每 5s 治疗范围内友方 10% 生命上限
      t.cd -= dt;
      if (t.cd <= 0) {
        t.cd = 1.5;                                   // 官方 baseAttackTime = 1.5
        var dmg = Math.max(1, Math.round(TOWER_ATK * TOWER_SCALE));
        self.enemies.forEach(function (e) {
          if (e.dead || e.reachedEnd || e.friendly) return;
          if (!self.inTower(t, Math.round(e.fx), Math.round(e.fy))) return;
          self.hurtEnemy(e, dmg, 'arts', null);
          self.fx('hit', e.fx, e.fy, { color: '#ffd76a' });
        });
      }
      t.healT -= dt;
      if (t.healT <= 0) {
        t.healT = TOWER_HEAL_INT;
        self.ops.forEach(function (o) {
          if (o.dead || o.kind !== 'op') return;
          if (!self.inTower(t, o.x, o.y)) return;
          var c = self.calc(o);
          o.hp = Math.min(c.maxHp, o.hp + c.maxHp * TOWER_HEAL_RATIO);
        });
      }
    });
    // 占垒阶段目标 = 当前由我方（两名玩家都算我方）控制的留声机数量
    var n = 0;
    this.towers.forEach(function (t) { if (t.owner === 1) n++; });
    this.objective.occupied = n;
  };

  /* ---------------- 战后评价（官方「战后评价一览」） ----------------
     数据表在 data/assess.js（名称 / 支持项目 / 条件原文），判定在这里按 id 实现。 */
  var ASSESS_CHECKS = {
    melee: function (st) { return st.dmgMelee >= 100000; },
    ranged: function (st) { return st.dmgRanged >= 100000; },
    tank: function (st) { return st.taken >= 5000; },
    heal: function (st) { return st.healed >= 5000; },
    cls_pioneer: function (st) { return cnt(st, '先锋') >= 5; },
    cls_support: function (st) { return cnt(st, '辅助') >= 5; },
    cls_medic: function (st) { return cnt(st, '医疗') >= 5; },
    cls_caster: function (st) { return cnt(st, '术师') >= 5; },
    cls_warrior: function (st) { return cnt(st, '近卫') >= 5; },
    cls_tank: function (st) { return cnt(st, '重装') >= 5; },
    cls_sniper: function (st) { return cnt(st, '狙击') >= 5; },
    cls_special: function (st) { return cnt(st, '特种') >= 5; },
    deploy: function (st) { return st.deploys >= 10; },
    skill: function (st) { return st.skillUses >= 20; },
    give: function (st) { return st.donated >= 30; },
    take: function (st) { return st.received >= 99; },
    flawless: function (st, s) { return st.lifeLost === 0 && s.life > 0; },
    // 「贡献分数」官方没有公开算法，这里按「造成的伤害 + 造成的治疗」近似（已在文档标注）
    turn: function (st) { return st.collapses >= 2 && (st.dmgMelee + st.dmgRanged + st.healed) >= 7500; },
    shooter: function (st, s, b, side) {
      var mo = b.modeObj; return !!(mo && mo.score && (mo.score[side] || 0) >= 3);
    },
    keeper: function (st, s, b, side) {
      var mo = b.modeObj; return !!(mo && mo.intercepts && (mo.intercepts[side] || 0) >= 3);
    }
  };
  function cnt(st, cls) { return st.distinct[cls] ? Object.keys(st.distinct[cls]).length : 0; }
  /** 某一阵营本场获得的战后评价（返回数据表条目数组） */
  Battle.prototype.assess = function (side) {
    var s = this.sides[side];
    if (!s || !s.stats) return [];
    var proj = (this.meta && this.meta.project) || this.mode || 'normal';
    var out = [];
    var self = this;
    (w.CR_ASSESS || []).forEach(function (a) {
      if (a.proj && a.proj.indexOf(proj) < 0) return;
      var fn = ASSESS_CHECKS[a.id];
      if (!fn) return;
      var ok = false;
      try { ok = !!fn(s.stats, s, self, side); } catch (e) { ok = false; }
      if (ok) out.push({ id: a.id, cn: a.cn, cond: a.cond });
    });
    return out;
  };

  /* ---------------- 关卡 runes（官方全局修正） ---------------- */
  /** 按关卡难度取 ALL + NORMAL/FOUR_STAR 两档 runes 并合并 */
  Battle.prototype.mergeRunes = function () {
    var all = (w.CR_RUNES || {})[this.L.id] || (w.CR_RUNES || {})[this.L.code] || null;
    var out = {};
    if (!all) return out;
    var d = (this.meta && this.meta.diff) || '';
    var mask = (d === 'advanced' || d === 'expert') ? 'FOUR_STAR' : 'NORMAL';
    [all.ALL, all[mask]].forEach(function (g) { if (g) for (var k in g) out[k] = g[k]; });
    return out;
  };
  /** 敌人属性倍率（enemy_attribute_mul）：[atk, def, maxHp, spd] */
  Battle.prototype.enemyMul = function () {
    return (this.runes && this.runes.em) || [1, 1, 1, 1];
  };
  /** 官方 enemyDbRefs 的 level：本关这个敌人该用第几档（我们数据里 240 个敌人有多档）。
      关卡数据把这层映射放在 GD_LEVELS[].refLevel = { 敌人id: 档位 }；缺省 0。
      BUG（已修）：出怪时恒取 tiers[0]，全仓库 1237 处引用里有 25 处（refLevel 1 或 2）
      用的是本该强化的那一档，导致「不同关卡怪物数值不对」。 */
  /** 取敌人的档位数组，带兜底。
      BUG（已修）：官方 enemyDbRefs 有时指向一个我们数据里没有的变体 —— 实测 IG-7（act2multi_06）
      引用的 enemy_1025_reveng_2a 在 gd-enemies.js 里就是 0 档，而取数据的写法是 GD_ENEMIES[id][0]，
      拿到 undefined 就直接 continue ⇒ **这个敌人一个都不出**，出怪数量与关卡数据对不上。
      这里按「逐级去掉 _2a / _2b / _2 之类的强化后缀」回退，保证有敌人可出。 */
  Battle.prototype.enemyTiers = function (id) {
    var E = w.GD_ENEMIES || {};
    if (E[id] && E[id].length) return E[id];
    var alt = String(id || '');
    for (var i = 0; i < 4; i++) {
      var nx = alt.replace(/_[0-9]+[a-z]?$/, '');
      /* 还有一种官方写法是「数字档位 + 单字母」两个后缀：enemy_1397_dhtsxt_2_a；
         第一轮正则不动它（结尾不是数字），这里再剥掉一个字母后缀。
         实测只有这一个 id 需要它（出怪引用 4 处 + 覆盖表 1 处）。 */
      if (nx === alt) nx = alt.replace(/_[a-z]$/, '');
      if (!nx || nx === alt) break;
      alt = nx;
      if (E[alt] && E[alt].length) return E[alt];
    }
    return [];
  };
  Battle.prototype.enemyTier = function (id) {
    var r = this.L && this.L.refLevel;
    if (!r) return 0;
    var v = r[id];
    return (typeof v === 'number' && v >= 0) ? Math.floor(v) : 0;
  };
  /** 敌人替换表（level_enemy_replace）：id → id */
  Battle.prototype.enemyReplace = function (id) {
    var r = this.runes && this.runes.repl;
    if (!r) return id;
    for (var i = 0; i < r.length; i++) if (r[i][0] === id) return r[i][1];
    return id;
  };
  /* ---------------- 官方 char_attribute_add（rune）：按白名单给单位加属性 ----------------
     官方黑板（构建/gd/levels__activities__act2multi__level_act2multi_tr03.json 的 runes[0]/[1]；
     与 act1multi_tr03 / act2vmulti_tr03 / act2vmulti_fortress 完全相同）：
       { difficultyMask:'ALL', key:'char_attribute_add',
         blackboard:[{key:'hp_recovery_per_sec',value:120},
                     {key:'char',value:0,valueStr:'trap_151_muruinw|trap_167_muruinf|trap_169_muruinb'}] }
       { key:'char_attribute_add', blackboard:[{key:'char',valueStr:'trap_097_hstone'},
                                               {key:'max_hp',value:3000}] }
     即：**字段名是 char（白名单，'|' 分隔，值是装置 key）**，其余黑板键才是属性名 → 数值。
     构建期旧代码（构建/build_level_runes.js:209）读的是 b.key / b.value，可 bb() 已经把黑板
     折成 {属性名: 值} 的对象，b.key 恒为 undefined ⇒ dst.charAttr 从来没被写过，
     引擎里原来那段 ca.atk / ca.def / ca.max_hp 是**死代码**（文档/78-引擎缺口补齐记录.md:212、
     文档/79-冻结状态与交接.md:80）。第 59 轮两处一起修：
       · 构建脚本写成官方形状 charAttr = { 'trap_097_hstone': {max_hp:3000}, ... }（与既有 tokAttr 同内容）；
       · 引擎改成**按单位 key 查白名单**再套数值（不再是「整张表套给所有干员」）。
     数据源兼容：现网 游戏/data/level-runes.js 里只有第 78 轮那个 tokAttr（本轮 data/** 只读、
     不重新生成），所以 charAttr 缺失时回落到 tokAttr；重跑构建后两者都在，结果不变。 */
  Battle.prototype.charAttrOf = function (unit) {
    if (!unit) return null;
    var R = this.runes || {};
    var ca = R.charAttr || R.tokAttr;
    if (!ca) return null;
    var keys = [unit.charId, unit.key, unit.branchTok, unit.eid, unit.groupId];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i]; if (!k) continue;
      var s = String(k).split('#')[0];     // 官方 token 别名带 #N 后缀（trap_097_hstone#3）
      if (ca[s]) return ca[s];
      if (ca[k]) return ca[k];
    }
    return null;
  };
  /** 把 char_attribute_add 的数值落到一个单位上（干员与装置共用）。返回命中的属性表或 null。 */
  Battle.prototype.applyCharAttr = function (u) {
    var a = this.charAttrOf(u);
    if (!a) return null;
    if (a.atk) u.atk = Math.round((u.atk || 0) + a.atk);
    if (a.def) u.def = Math.round((u.def || 0) + a.def);
    if (a.magic_resistance) u.res = (u.res || 0) + a.magic_resistance;
    if (a.max_hp) {
      var full = !(u.hp < u.maxHp);
      u.maxHp = Math.round((u.maxHp || 0) + a.max_hp);
      if (full || u.hp == null) u.hp = u.maxHp;
    }
    /* 官方「每秒回复生命」（医疗符文同一套黑板键；这里给折叠式*设施用的 120/s） */
    if (a.hp_recovery_per_sec) u.hpRecover = (u.hpRecover || 0) + a.hp_recovery_per_sec;
    return a;
  };

  /** 技力消耗倍率（char_skill_cd_mul / char_skill_cd_add）：char 白名单只对装置生效 */
  Battle.prototype.skillCostMul = function (charId) {
    var R = this.runes || {};
    var mul = 1, add = 0, hit = false;
    (R.skillMul || []).forEach(function (p) {
      if (p[1] && p[1].split('|').indexOf(charId) < 0) return;
      mul *= p[0]; hit = true;
    });
    (R.skillAdd || []).forEach(function (p) {
      if (p[1] && p[1].split('|').indexOf(charId) < 0) return;
      add += p[0]; hit = true;
    });
    return hit ? { mul: mul, add: add } : null;
  };

  /* ---------------- 额外增益效果（官方：击倒补给员） ---------------- */
  /** 干员的官方势力：nationId / groupId / teamId（构建期从 excel__character_table 抽出） */
  Battle.prototype.faction = function (op) {
    var raw = (w.CR_FACTION || {})[op && op.charId] || '';
    var p = raw.split('|');
    return { nation: p[0] || '', group: p[1] || '', team: p[2] || '' };
  };
  /** 统计某一方编队里属于指定阵营（官方 faction/team/group 三段）的干员数。
      原来 which 只当布尔用、两个阵营都遍历，与签名不符（传 'A' 或 'B' 结果一样）。 */
  Battle.prototype.countFaction = function (which, val) {
    var n = 0, sd = this.sides[which];
    if (!sd) return 0;
    (sd.deck || []).forEach(function (d) {
      var raw = (w.CR_FACTION || {})[d.charId] || '';
      if (raw.split('|').indexOf(val) >= 0) n++;
    });
    return n;
  };
  /** 额外增益效果表（官方「项目简介 · 常规项目」的表格，条件不可用的不会进池） */
  Battle.prototype.supplyPool = function () {
    var self = this;
    var all = [];
    ['A', 'B'].forEach(function (k) {
      (self.sides[k].deck || []).forEach(function (d) { if (d && d.charId) all.push(d.charId); });
    });
    function has(id, v) { var p = ((w.CR_FACTION || {})[id] || '').split('|'); return p.indexOf(v) >= 0; }
    /* 携带弹药类技能的干员数（按编队里选中的技能判定，见 data/skill-ammo.js） */
    var ammoOps = 0;
    ['A', 'B'].forEach(function (k) {
      (self.sides[k].deck || []).forEach(function (d) {
        if (!d || !d.op) return;
        var sk = (d.op.skills || [])[d.skillIdx || 0];
        if (sk && (w.CR_AMMO || {})[sk.sid]) ammoOps++;
      });
    });
    var pool = [];
    if (all.filter(function (id) { return has(id, 'kazimierz'); }).length >= 5)
      pool.push({ key: 'kazimierz', cn: '卡西米尔干员部署后 30s 内攻击力 +20%', cond: '双方携带不少于 5 名卡西米尔势力干员' });
    if (all.filter(function (id) { return has(id, 'abyssal'); }).length >= 4)
      pool.push({ key: 'abyssal', cn: '深海干员的攻击力/防御力/生命值 +50%', cond: '双方携带不少于 4 名深海猎人势力干员' });
    if (all.filter(function (id) { return has(id, 'student'); }).length >= 4)
      pool.push({ key: 'student', cn: '乌萨斯干员开启技能时，其他乌萨斯干员获得 10 技力', cond: '双方携带不少于 4 名乌萨斯学生自治团势力干员' });
    if (ammoOps >= 4)
      pool.push({ key: 'ammo', cn: '干员攻击时有 50% 的概率不消耗弹药', cond: '双方携带不少于 4 名携带弹药类技能的干员' });
    // 始终可用（官方标注「始终可用」）
    pool.push({ key: 'tier1', cn: '专项增益效果提升', cond: '始终可用' });
    pool.push({ key: 'tier2', cn: '专项增益效果大幅度提升', cond: '始终可用' });
    return pool;
  };
  /** 第一阶段结束时发放（官方：「根据可用条件随机触发一项额外增益效果」） */
  Battle.prototype.grantSupply = function (forceKey) {
    var pool = this.supplyPool();
    if (!pool.length) return null;
    var pick = null;
    if (forceKey) { pool.forEach(function (p) { if (p.key === forceKey) pick = p; }); }
    if (!pick) pick = pool[Math.floor(this.rand() * pool.length)];
    this.supplyBuff = pick;
    if (pick.key === 'tier1') this.styleTierMul = 1.5;
    if (pick.key === 'tier2') this.styleTierMul = 2.0;
    this.push({ t: 'supply', buff: pick });
    return pick;
  };
  /** 比赛风格（身份专项）数值 —— 受「专项增益效果提升」影响 */
  var TIER_KEYS = { atk: 1, aspd: 1, heal: 1, rampMax: 1, initSp: 1, rangeSpPerSec: 1, debuffDur: 1, spOnHitChance: 1, spOnHit: 1 };
  Battle.prototype.styleEff = function (side) {
    var st = w.CR.styleByKey(this.sides[side] ? this.sides[side].style : 'basic');
    var e = st.eff || {};
    var m = this.styleTierMul || 1;
    if (m === 1) return e;
    var out = {};
    for (var k in e) {
      var v = e[k];
      if (typeof v !== 'number') { out[k] = v; continue; }
      if (TIER_KEYS[k]) out[k] = v * m;                        // 正面数值放大
      else if (k === 'redeployMul' && v < 1) out[k] = 1 - (1 - v) * m;  // 再部署时间减免同样放大
      else out[k] = v;                                          // 惩罚类（>1 的倍率、<1 的伤害倍率）不动
    }
    return out;
  };
  /** 部署时的势力增益 */
  Battle.prototype.applySupplyOnDeploy = function (op) {
    var b = this.supplyBuff;
    if (!b || op.kind !== 'op') return;
    var fa = this.faction(op);
    if (b.key === 'kazimierz' && fa.nation === 'kazimierz') {
      this.addBuff(op, { atk: 0.20, left: 30, tag: 'supply' });
    } else if (b.key === 'abyssal' && fa.group === 'abyssal') {
      var k = 1.5;
      op.maxHp = Math.round(op.maxHp * k); op.hp = op.maxHp;
      op.atk = Math.round(op.atk * k); op.def = Math.round(op.def * k);
    }
  };
  /** 开技能时的势力增益 */
  Battle.prototype.applySupplyOnCast = function (op) {
    var b = this.supplyBuff;
    if (!b || b.key !== 'student' || op.kind !== 'op') return;
    if (this.faction(op).team !== 'student') return;
    var self = this;
    this.ops.forEach(function (o) {
      if (o.side !== op.side || o.dead || o.kind !== 'op' || o === op) return;
      if (self.faction(o).team !== 'student') return;
      if (!o.spMax) return;
      o.sp = Math.min(o.spMax, o.sp + 10);
    });
  };

  /* ---------------- 属性计算（含比赛风格 / 技能 / 天赋 / 增益） ---------------- */
  Battle.prototype.calc = function (u) {
    var e = this.styleEff(u.side);
    var atk = u.atk, maxHp = u.maxHp, def = u.def, res = u.res, aspd = 0, dmgMul = 1, takenMul = 1, healMul = 1;
    // 比赛风格
    if (e.atk) atk *= (1 + e.atk);
    if (e.redeployMul) { /* 部署阶段处理 */ }
    if (e.aspd) aspd += e.aspd;
    if (e.dmgDealtMul) dmgMul *= e.dmgDealtMul;
    if (e.dmgTakenMul) takenMul *= e.dmgTakenMul;
    if (e.heal) healMul *= (1 + e.heal);
    if (e.rampMax && u.kind === 'op') {            // 驻场：在场时间越长属性越高
      var k = Math.min(1, u.ramp / (e.rampTime || 30));
      atk *= (1 + e.rampMax * k); maxHp *= (1 + e.rampMax * k);
    }
    /* 堡垒守御设施「便携健身架」的持续加成（官方黑板 max_hp / atk / sp_recovery_per_sec）
       —— 之前只写了 o.facMod 却没人读，属于死代码，这里真正接上 */
    if (u.kind === 'op' && u.facMod) {
      if (u.facMod.hpMul) maxHp *= u.facMod.hpMul;
      if (u.facMod.atkMul) atk *= u.facMod.atkMul;
      if (u.facMod.spPerSec) aspd += 0;             // 技力回复在 updateOps 里按 spPerSec 加
    }
    /* 阵法术师：官方特性「通常时不攻击，且防御力、法术抗性大幅度提升」
       （防御 +200%、法抗 +20；参考 professions.js:321-329 installPhalanx 的 guardDef/guardRes） */
    if (u.kind === 'op' && !u.skillActive) {
      if (u.guardDef) def *= (1 + u.guardDef);
      if (u.guardRes) res += u.guardRes;
    }
    // 解放者：常态不攻击，但攻击力随「未开技能的时间」提升（官方 +200% 上限）
    if (u.kind === 'op' && u.noAttackUnlessSkill && !u.skillActive && u.rampMax > 1) {
      atk *= (1 + (u.rampMax - 1) * Math.min(1, u.ramp / (u.rampTime || 40)));
    }
    // 技能
    if (u.kind === 'op' && u.skillActive) {
      var s = u.skill;
      /* 第 114 轮修：这里原来乘的是 s.atkScale（伤害倍率），而攻击结算时
         （opAttack）又乘了一次同一个值 → 技能倍率被平方；反过来 400 个只带
         「攻击力 +X%」黑板的技能（攻击力强化·γ型 / 黄昏 …）根本没有伤害加成。
         现在：面板乘 atkStatMul（属性），伤害倍率只在攻击结算时乘一次。 */
      atk *= (s.atkStatMul || 1);
      maxHp *= (s.hpScale || 1);
      def *= (s.defScale || 1); res += (s.resDelta || 0);
      aspd += (s.aspd || 0);
      if (s.healScale && s.healScale !== 1) healMul *= s.healScale;
      /* 官方 damage_resistance：技能期间受到的伤害 ×(1−v)（来源见 model.skillRuntime 第 ② 组注释） */
      if (s.takenMul != null) takenMul *= s.takenMul;
    }
    /* 天赋 / 模组
       第 114 轮修：天赋与模组的 atk/def/hp/res（乘区与加算区）在 model.makeOperator
       造干员时就已经折进 op.atk / op.def / op.maxHp 里了（model.js:275-277），
       这里再乘/再加一次就是「天赋双倍」—— 能天使面板 680（630×1.08）在结算时会变成
       680×1.08 = 734。只有**攻速**必须留在这里：makeOperator 只折了 intervalDelta，
       没有折 aspd。 */
    if (u.kind === 'op' && u.tal) {
      aspd += (u.tal.aspd || 0);
    }
    // 增益
    (u.buffs || []).forEach(function (b) {
      if (b.atk) atk *= (1 + b.atk);
      if (b.atkFlat) atk += b.atkFlat;
      if (b.def) def *= (1 + b.def);
      if (b.defZero) def = 0;
      if (b.resZero) res = 0;
      if (b.resFlat) res += b.resFlat;      // 官方「直接加算」（灼燃爆发 法抗-20 等）
      if (b.defFlat) def += b.defFlat;
      if (b.hpMul) maxHp *= b.hpMul;      // 技能/天赋的「生命上限 +X%」（第 114 轮起真正生效）
      if (b.hpFlat) maxHp += b.hpFlat;    // 「生命上限 +N 点」（黄昏 / 熔毁 = +5000）
      if (b.aspd) aspd += b.aspd;
      if (b.dmgMul) dmgMul *= b.dmgMul;
      if (b.takenMul) takenMul *= b.takenMul;
    });
    /* ---- 官方地形效果对属性的影响 ---- */
    // 沼泽地段：每层攻速 -5（sktok_mire 黑板 attack_speed=-0.05、max_stack_cnt=10）
    if (u.mireStack) aspd += TERRA_MIRE.aspd * u.mireStack;
    // 活性源石：攻击力提升 atk 比例、攻速 +attack_speed（官方「大幅度提升」）
    var inf = this.terrainAtk(u);
    if (inf) { atk *= (1 + (inf.atk || 0)); aspd += (inf.attack_speed || 0); }
    // 防御符文：防御力直接加算
    if (u.kind === 'op' && this.terra && this.terra.defup.length) {
      var du = this.terra.defup;
      for (var i2 = 0; i2 < du.length; i2++) if (du[i2].x === u.x && du[i2].y === u.y) { def += du[i2].def; break; }
    }
    /* 官方 trap_121_gractrl「重力」对我方干员攻速的作用（skatok_gractrl 黑板
       gractrl_s_ally[equal].attack_speed=25 / [opposite]=-25）：由玩法写进 op.gravAspd。 */
    if (u.kind === 'op' && u.gravAspd) aspd += u.gravAspd;
    /* 官方 env_007_act27side 沙尘暴：暴露在沙尘暴中的我方单位攻击力降低
       （同机制官方技能 sktok_storm 黑板 atk=-0.5） */
    if (u.kind === 'op' && this.envStorm && this.envStormExposed(u)) atk *= (1 + (this.envStorm.atk || 0));
    return {
      atk: atk, maxHp: maxHp, def: def, res: res, aspd: aspd, dmgMul: dmgMul,
      takenMul: takenMul, healMul: healMul, atkInterval: u.atkInterval / (1 + aspd / 100)
    };
  };

  /* ---------------- 部署 / 撤退 ---------------- */
  Battle.prototype.canDeploy = function (side, slot, x, y) {
    /* 防御性早退：空手牌 / 手牌槽位还没建好时（探针与模式代码都会直接调这个函数做探测），
       slot 可能是 null（例如旧存档、AI 没有可用卡、探测脚本传 null 测可行性）。
       原来会在这里读 slot.ready 抛异常，把调用方整条流程带崩。 */
    if (!slot) return { ok: false, why: '没有可部署的卡' };
    var s = this.sides[side];
    if (s.dead) return { ok: false, why: '死亡状态下无法部署干员' };
    if (!slot.ready) return { ok: false, why: '再部署中' };
    /* 第 111 轮 · 重做干员逻辑：场上同一干员**全局唯一**（含双方）。
       一个干员只能出现一个在场上：部署时若存活单位中已有同 charId（含求援倒下的），拒绝。
       召唤物不走部署槽（技能路径），不受影响；撤退/死亡后重新部署不受限。 */
    if (slot.kind !== 'item') {
      for (var du = 0; du < this.ops.length; du++) {
        var oo = this.ops[du];
        if (!oo.dead && oo.charId === slot.charId) {
          return { ok: false, why: oo.side !== side ? '该干员已在场上（对方正在使用）' : '该干员已在场上' };
        }
      }
    }
    var isMelee = slot.kind === 'item' ? false : (slot.pos === 'MELEE');
    /* 玩法可以自带地形判定（例如障碍漂航：整张图都是海面 tile_codpsea 不可建造，
       可部署位来自**漂流艇本身**，由 modes.boating.terrainOK 判定甲板格） */
    var bypassTerrain = !!(this.modeObj && this.modeObj.terrainOK &&
      this.modeObj.terrainOK(side, slot, x, y));
    if (!bypassTerrain) {
      var b = buildable(this.grid, x, y, isMelee);
      // 设施建筑工（slot.flexible）：近战位或远程位都能站
      if (!b && slot.flexible) b = buildable(this.grid, x, y, !isMelee);
      if (!b) return { ok: false, why: '无法放置' };
    }
    if (this.opAt(x, y)) return { ok: false, why: '该位置已有单位' };
    // 参考 deploy.js:216：1e-9 容差，否则「刚好攒够」会晚一帧（10 秒后 cost=9.999999999999975）
    if (!enough(s.cost, slot.cost)) return { ok: false, why: '费用不足' };
    var lim = this.slotLimit(side);
    /* 部署上限只对**干员**判定（官方口径见 deployedCount 的注释）：
       携带物/装置不占部署位，所以这里用 occupiesSlot 而不是「非 item」。 */
    if (this.occupiesSlot(slot) && this.deployedCount(side) >= lim) {
      if (!(this.modeObj && this.modeObj.noLimitAt && this.modeObj.noLimitAt(side, slot, x, y))) {
        return { ok: false, why: '可部署人数已达上限' };
      }
    }
    if (this.modeObj && this.modeObj.canDeploy) {
      var mv = this.modeObj.canDeploy(side, slot, x, y);
      if (mv && mv.ok === false) return mv;
    }
    return { ok: true };
  };
  /* ---------------- 部署上限口径（第五十九轮统一） ----------------
     官方依据（原文位置见 文档/90-引擎还原收尾.md §2）：
       · 局内 HUD 的原话是「剩余可放置**角色** 6/4」（文档/03-玩法机制.md:340，取自 A_p02–A_p05 截图）；
       · 关卡附加条件的官方文案是「可部署**人数**上限-1」「可同时部署人数降至6」
         （构建/_data/_stage_table.json 的 description）；
       · 游走风格的代价写「我方**干员**可部署人数减少1」（文档/03-玩法机制.md:282、04-PRTS资料.md:616）；
       · 携带物是「进图可部署**装置**」（文档/04-PRTS资料.md:612），PRTS 关卡页把它单独列在
         ==我方装置== 段、自带「装置可部署数量」（构建/stages/IG-TR-1 规则教学-常规项目.txt:108-114
         「赛场啦啦队 / 装置可部署数量=1」），与关卡字段「部署上限=6」是两码事；
       · 连例外也写成「（守门位上的干员）不占用**部署位**」（文档/04-PRTS资料.md:637）。
     ⇒ 促融共竞本体的部署上限**只数干员**（kind==='op'）。携带物 / 装置（item / device）
       不占部署位；它们各自的「装置可部署数量」本作尚未建模（见文档 §2「没做到的部分」）。
     改动前的不一致：canDeploy 跳过 item 的上限检查，但这里把 item/device 一起数进去，
     于是「放携带物不影响能不能放，放完却少一个位」（实测见 _dev/__deploycap.js）。 */
  Battle.prototype.deployedCount = function (side) {
    var n = 0;
    this.ops.forEach(function (o) { if (o.side === side && !o.dead && o.kind === 'op') n++; });
    return n;
  };
  /** 该手牌是否占用部署位（当前官方口径 = 干员；装置/携带物不占） */
  Battle.prototype.occupiesSlot = function (slot) { return !!slot && slot.kind === 'op'; };
  /* 阻挡序号：enforceBlock 从「最后挡进来的」开始释放（参考 blocking.js 的 u.blocking.pop()） */
  /** 部署上限（唯一入口）：官方 limitOverride（玩法改写）优先，其次关卡 options.characterLimit，
      再叠比赛风格修正 —— styles.js 的 deployLimitDelta（游走「可部署人数 -1」）原来全工程零引用。 */
  Battle.prototype.slotLimit = function (side) {
    var s = this.sides[side];
    var lim = (this.rule.limitOverride > 0 && this.rule.limitOverride < s.limit) ? this.rule.limitOverride : s.limit;
    var d = (this.styleEff(side) || {}).deployLimitDelta || 0;
    return Math.max(0, lim + d);
  };
  Battle.prototype.remainingSlots = function (side) {
    return Math.max(0, this.slotLimit(side) - this.deployedCount(side));
  };

  /** 取下一个干员 uid（联机两端按同一顺序调用 → uid 一一对应） */
  Battle.prototype.nextOpUid = function () { return this.opUidSeq++; };
  /** uid 可选：联机时由对端指令指定，保证两边 uid 一致；不传则用本地序列 */
  Battle.prototype.deploy = function (side, slot, x, y, facing, uid) {
    var chk = this.canDeploy(side, slot, x, y);
    if (!chk.ok) return chk;
    sfx('deploy');
    this.fx('deploy', x, y, { side: side });
    if (uid == null) uid = this.nextOpUid();
    var s = this.sides[side];
    s.cost -= slot.cost;
    var op;
    if (slot.kind === 'item') {
      op = {
        kind: 'item', uid: uid, charId: '__item__', name: slot.name, cls: '特种', side: side,
        x: x, y: y, facing: facing || 1, hp: 1, maxHp: 1, atk: 0, def: 0, res: 0,
        baseBlock: 0, block: 0, blockUsed: 0, atkInterval: 1, cd: 0,
        rangeId: '0-1', cells: [[0, 0]], cost: slot.cost, dead: false, state: 'idle',
        buffs: [], shield: 0, blockTargets: [], skill: {}, sp: 0, spMax: 0,
        skillActive: false, skillTimer: 0, skillUses: 0, actionTimer: 0, itemData: slot, styleKey: slot.style, ramp: 0
      };
      this.applyItem(op);
      this.applyCharAttr(op);          // 携带物同样按白名单吃 char_attribute_add（官方两处黑白名单都是装置 key）
      slot.ready = false; slot.cd = 25;
      this.push({ t: 'deploy', side: side, name: slot.name });
    } else {
      op = M.makeOperator(slot.op, {
        side: side, x: x, y: y, facing: facing, cost: slot.cost,
        skillIdx: slot.skillIdx, level: slot.level, module: slot.module, uid: uid,
        mastery: slot.mastery
      });
      var stEff = this.styleEff(side);
      if (stEff.initSp) op.sp += stEff.initSp;
      // 阵地足球：技力需求 -20%（向下取整，与官方「-20%」一致）
      if (this.rule.spCostMul !== 1 && op.spMax) op.spMax = Math.max(1, Math.floor(op.spMax * this.rule.spCostMul));
      /* 官方关卡 runes 对干员本身的作用 */
      var sc = this.skillCostMul(op.charId);
      if (sc && op.spMax) op.spMax = Math.max(1, Math.floor(op.spMax * sc.mul) + sc.add);
      if (this.runes.blockAdd) {
        op.baseBlock = Math.max(0, op.baseBlock + this.runes.blockAdd);
        op.block = (op.noBlockUnlessSkill && !op.skillActive) ? 0 : op.baseBlock;
      }
      if (this.runes.costAdd) slot.cost = Math.max(0, slot.cost + this.runes.costAdd);
      /* 官方 char_attribute_add：白名单命中才加（促融共竞本体两处黑板都是装置 key，
         所以普通干员走这条路是空操作 —— 旧代码那种「整张表套给所有干员」无论如何都是错的） */
      this.applyCharAttr(op);
      slot.ready = false;
      slot.cd = this.redeployCd(op, (stEff.redeployMul || 1) * (this.rule.redeployMul || 1));
      slot.deployedUid = op.uid;
      this.push({ t: 'deploy', side: side, name: op.name });
    }
    this.ops.push(op);
    this.applySupplyOnDeploy(op);
    // 再部署涨费：官方「再次部署的费用在原有基础上增加 2 点」
    if (slot.kind === 'op') {
      slot.deployCount = (slot.deployCount || 0) + 1;
      if (slot.baseCost == null) slot.baseCost = slot.cost;
      slot.cost = slot.baseCost + (this.rule.costRaise || 0) * slot.deployCount;
      /* 官方评价：「兴兵动众」按部署次数、「术有专攻-X」按部署过的不同干员职业计数 */
      var stD = s.stats;
      if (stD) {
        stD.deploys++;
        var cls = op.cls || '其他';
        stD.distinct[cls] = stD.distinct[cls] || {};
        stD.distinct[cls][op.charId] = 1;
      }
    }
    if (this.modeObj && this.modeObj.onDeploy) this.modeObj.onDeploy(op, slot, x, y, facing);
    return { ok: true, op: op };
  };

  Battle.prototype.retreat = function (uid) {
    for (var i = 0; i < this.ops.length; i++) {
      var o = this.ops[i];
      if (o.uid === uid && !o.dead) {
        o.dead = true;
        sfx('retrieve');
        this.unblockAll(o);
        var s = this.sides[o.side];
        // 撤退：进入「再部署时间」冷却（数据字段 redeploy），冷却结束后可再次部署且费用 +2
        var rmul = this.rule.redeployMul || 1;
        var cdR = this.redeployCd(o, rmul);
        s.deck.forEach(function (d) { if (d.deployedUid === uid) { d.ready = false; d.cd = cdR; d.deployedUid = 0; } });
        this.push({ t: 'retreat', side: o.side, name: o.name });
        if (this.modeObj && this.modeObj.onRetreat) this.modeObj.onRetreat(o);
        return true;
      }
    }
    return false;
  };
  Battle.prototype.unblockAll = function (op) {
    this.enemies.forEach(function (e) { if (e.blockedBy === op.uid) { e.blockedBy = 0; e.blocked = false; } });
    op.blockUsed = 0;
  };

  /* ---------------- 携带物效果 ---------------- */
  Battle.prototype.applyItem = function (item) {
    // 堡垒守御的「设施建筑工」也走 item 部署通道，但它不是携带物，不套用任何携带物效果
    // 障碍漂航的「基础浮板」手牌同理（它落地后变成一块浮板实体，由玩法自己接管）
    if (item && (item.builderUnit || item.floatCard || item.maintUnit)) return;
    var st = w.CR.styleByKey(item.styleKey);
    var a = (st.item && st.item.apply) || {};
    var self = this, both = [];
    this.ops.forEach(function (o) { if (o.kind === 'op' && !o.dead) both.push(o); });
    var dur = a.duration || 20;
    if (a.atkToBoth) both.forEach(function (o) { self.addBuff(o, { atk: a.atkToBoth, left: dur, tag: 'item' }); });
    if (a.shieldToBoth) both.forEach(function (o) { o.shield += a.shieldToBoth; });
    if (a.aoeDamage) this.enemies.forEach(function (e) { if (!e.dead) self.hurtEnemy(e, a.aoeDamage, 'true', null); });
    if (a.resetRedeploy) {
      ['A', 'B'].forEach(function (k) { self.sides[k].deck.forEach(function (d) { if (!d.ready) { d.cd = 0; d.ready = true; } }); });
    }
    if (a.aspdToBoth) both.forEach(function (o) {
      var b = { aspd: a.aspdToBoth, left: dur, tag: 'item' };
      if (a.defResToZero) { b.defZero = true; b.resZero = true; }
      self.addBuff(o, b);
    });
    /* 【第 59 轮顺带修】updateOps 读的是 op.itemData.spTick / op.itemData.stunTick，
       而这里原来只写在自己的对象上（形参就叫 item，实际传进来的是部署出来的携带物实体）
       ⇒ 支援「喷射汽水机」的发技力、控制「迷幻反射镜」的周期晕眩**从来没生效过**（也是死代码）。
       两个位置都写：op.spTick（旧字段，保留兼容） + item.itemData.spTick（引擎真正读的那个）。 */
    if (a.spToRandom) {
      item.spTick = { interval: a.interval || 3, left: dur, acc: 0, amount: a.spToRandom };
      if (item.itemData) item.itemData.spTick = item.spTick;
    }
    if (a.stunInterval) {
      item.stunTick = { interval: a.stunInterval, left: dur, acc: 0, dur: a.stunDur || 5, radius: 2 };
      if (item.itemData) item.itemData.stunTick = item.stunTick;
    }
    this.push({ t: 'item', side: item.side, name: item.name });
  };
  Battle.prototype.addBuff = function (u, b) { b.left = b.left == null ? 10 : b.left; u.buffs.push(b); return b; };

  /* ---------------- 伤害 ---------------- */
  Battle.prototype.hurtEnemy = function (e, amount, type, from) {
    if (e.dead) return 0;
    var dmg = amount;
    var defV = (e.def || 0) + (e.abDef || 0);        // 官方 Awake 等技能的防御力加成
    var resV = e.res;
    /* 官方「无视防御 / 无视法抗」（来源：参考-强堡协议-01 §6.7 映射表 文档:1047-1048；
       黑板键 def_penetrate（比例）/ def_penetrate_fixed（固定值）/ magic_resist_penetrate_fixed，
       每个干员的键已由 model.skillRuntime 读成 op.skill.defPen / defPenFixed / resPenFixed）。 */
    if (from && from.skillActive && from.skill) {
      var fs2 = from.skill;
      if (fs2.defPen) defV *= Math.max(0, 1 - fs2.defPen);
      if (fs2.defPenFixed) defV -= fs2.defPenFixed;
      if (fs2.resPenFixed) resV -= fs2.resPenFixed;
    }
    if (defV < 0) defV = 0;
    if (type === 'physical') dmg = F.damage(amount, 1, defV, resV, 'physical');
    else if (type === 'arts') dmg = F.damage(amount, 1, defV, resV, 'arts');
    /* 官方「沉睡」：受到伤害即解除（来源：参考-强堡协议-01 §1 状态标志） */
    if (e.sleep > 0) e.sleep = 0;
    // 控制风格：对非异常状态敌人伤害 -15%
    var stA = this.styleEff(from ? from.side : 'A');
    if (stA.dmgVsNormalMul && !(e.stun > 0 || e.slow > 0)) dmg *= stA.dmgVsNormalMul;
    // 迷幻反射镜：异常状态敌人受到伤害 +40%
    if (e.debuffedDmgTaken && (e.stun > 0 || e.slow > 0)) dmg *= (1 + e.debuffedDmgTaken);
    /* 官方减伤公式的下限在 formula.js(F.damage) 里已经是「攻击力 × 5%」；
       这里不再强制「至少 1 点」—— 参考 damage.js 允许 0 伤害（0 攻击力 / 100% 减伤）。
       强制 1 点会让攻击力为 0 的装饰敌人凭空打出伤害。 */
    dmg = Math.max(0, Math.round(dmg));
    /* 官方「芦苇丛一点就着」：带火焰来源的伤害落在地块上会点燃它 */
    if (this.tileFX) {
      var fire = (from && (/焚|焰|炎|火/.test((from.name || '') + (from.skill && from.skill.name || '')) ||
                          from.epKind === 'FIRE' || from.boomScale > 0)) ||
                 (!from && /焚|焰|炎|火/.test(e.name || ''));
      if (fire) this.igniteTile(e.fx, e.fy);
    }
    e.hp -= dmg; e.hitFlash = 0.12;
    // 特效：命中火花 + 伤害飘字（远程带枪口闪光，法术用青色）
    this.fx('hit', e.fx, e.fy, { color: type === 'arts' ? '#8fe3ff' : '#fff2b0' });
    this.fx('dmg', e.fx, e.fy, { txt: String(dmg), color: type === 'arts' ? '#8fe3ff' : '#ffffff', scale: dmg > 800 ? 1.25 : 1 });
    if (from && from.pos === 'RANGED') this.fx('muzzle', from.x + .5, from.y + .5, { ang: from.dir < 0 ? Math.PI : 0 });
    if (from) {
      from.dmgDealt += dmg;
      // 官方评价「近战单位 / 远程单位」按干员站位区分
      var st0 = this.sides[from.side] && this.sides[from.side].stats;
      if (st0) { if (from.pos === 'RANGED') st0.dmgRanged += dmg; else st0.dmgMelee += dmg; }
    }
    if (e.boss) this.objective.bossDmg += dmg;
    /* 官方护送目标描述：受到敌方伤害时移动速度降低，受到我方攻击时移动速度提升。
       命中按倍率累积并自我限幅（近似实现，官方未给具体系数）。 */
    if (e.escort) {
      var base = e.spd || 0.4;
      if (from) e.escortSpd = Math.min(base * 3, (e.escortSpd || base) * 1.06 + 0.02);
      else e.escortSpd = Math.max(base * 0.25, (e.escortSpd || base) * 0.94 - 0.02);
      e.moveSpd = e.escortSpd;
    }
    if (e.hp <= 0) this.killEnemy(e, from);
    return dmg;
  };
  /* 敌人的「死亡触发」类技能（model.M.abilityTrigger 的 onDeath 分类）：整场只触发一次。
     官方 Reborn / Revive / fake_revive 一族就是这一类 —— 它们必须在**死亡那一刻**跑，
     否则 e.revive 永远不会被设置（这也是把 Reborn 从「随普攻」改判成 onDeath 后必须补的接线）。 */
  Battle.prototype.fireDeathAbilities = function (e) {
    if (!e.abils || !e.abils.length) return 0;
    var n = 0;
    for (var i = 0; i < e.abils.length; i++) {
      var a = e.abils[i];
      if (a.trig !== 'onDeath' || a.deathFired) continue;
      a.deathFired = true;
      this.fireEnemyAbility(e, a, null);
      n++;
    }
    return n;
  };
  Battle.prototype.killEnemy = function (e, from) {
    sfx(e.neutral ? 'kill' : 'kill');
    this.fireDeathAbilities(e);
    /* 官方敌人技能 Reborn*：死亡后原地复活（一次） */
    if (e.revive && !e.revive.used) {
      e.revive.used = 1;
      e.hp = Math.max(1, Math.round(e.maxHp * (e.revive.hpFrac || 1)));
      e.hitFlash = 0.3;
      this.fx('boom', e.fx, e.fy, { color: '#8fe3ff', scale: 1.4 });
      this.push({ t: 'revive', name: e.name });
      return;
    }
    e.dead = true;
    this.fx('boom', e.fx, e.fy, { color: e.boss ? '#ff6a6a' : '#ffb066', scale: e.boss ? 1.6 : 1 });
    this.sides[e.side].kills++;
    // 官方对护送目标标了 isUnharmfulAndAlwaysCountAsKilled：不计入歼灭数；阵地屏障同理
    if (!e.neutral && !e.barrier) this.objective.kills++;
    var tgtName = this.meta.objectives[0].target;
    if (tgtName && (e.name || '').indexOf(tgtName) >= 0) this.objective.killsOf++;
    else if (!tgtName) this.objective.killsOf++;
    if (from) from.atkCount++;
    if (e.blockedBy) { var op = this.opById(e.blockedBy); if (op) { op.blockUsed = Math.max(0, op.blockUsed - e.blockCost); } }
    this.push({ t: 'kill', name: e.name });
    // 官方：击倒补给员获得一项额外增益效果
    if (e.supply && !this.supplyGranted) { this.supplyGranted = 1; this.grantSupply(); }
    /* 官方「死亡后会产生爆炸」的敌人（高能源石虫一族）：死亡时炸开并对四周芦苇丛点火。
       爆炸倍率官方未公开，这里取 ATK×2（源石虫一族沿用已久的数值），文档中已标注为近似。 */
    if (!e.neutral && !e.barrier && (e.boomScale > 0 || /死亡后会产生爆炸|死亡时产生爆炸/.test(e.desc || ''))) this.deathBoom(e);
    if (this.modeObj && this.modeObj.onKill) this.modeObj.onKill(e);
  };
  /** 官方「死亡后会产生爆炸」：对半径内的我方单位造成物理伤害，并点燃周围的芦苇丛 */
  Battle.prototype.deathBoom = function (e) {
    /* 官方 enemy_database 的 talentBlackboard：boom.atk_scale = 爆炸倍率、
       boom.projectile_range = 波及半径（格）。高能源石虫 = 4 倍、半径 1.4。 */
    var self = this, R = e.boomRange || 1.6, dmg = Math.round(this.eAtk(e) * (e.boomScale || 2));
    if (e.boomHeal) {   // 治疗型「爆炸」（祭司学徒）：给友军回血而不是伤害
      this.fx('heal', e.fx, e.fy, { scale: 1.2 });
      this.enemies.forEach(function (o) {
        if (o.dead || o.side !== e.side) return;
        if (Math.abs(o.fx - e.fx) <= R && Math.abs(o.fy - e.fy) <= R) {
          o.hp = Math.min(o.maxHp, o.hp + (e.atk || 100) * e.boomHeal);
        }
      });
      return;
    }
    this.fx('boom', e.fx, e.fy, { color: '#ff8a3c', scale: 1.4 });
    this.push({ t: 'deathBoom', name: e.name });
    this.ops.forEach(function (o) {
      if (o.dead || o.down || o.kind === 'device') return;
      if (Math.abs(o.x + .5 - (e.fx + .5)) <= R && Math.abs(o.y + .5 - (e.fy + .5)) <= R) {
        self.hurtOp(o, dmg, 'physical', null);
      }
    });
    /* 芦苇丛「一点就着」：爆炸波及的格子被点燃 */
    var cx = Math.round(e.fx), cy = Math.round(e.fy);
    [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (v) { self.igniteTile(cx + v[0], cy + v[1]); });
  };

  Battle.prototype.opById = function (uid) {
    for (var i = 0; i < this.ops.length; i++) if (this.ops[i].uid === uid) return this.ops[i];
    return null;
  };
  Battle.prototype.hurtOp = function (op, amount, type, from) {
    if (op.down) return 0;                 // 已停止行动（求援中）
    if (op.dead) return 0;
    var c = this.calc(op);
    var dmg;
    if (type === 'physical') dmg = F.damage(amount, 1, c.def, c.res, 'physical');
    else if (type === 'arts') dmg = F.damage(amount, 1, c.def, c.res, 'arts');
    else dmg = amount;
    dmg = Math.max(0, Math.round(dmg * c.takenMul));
    if (op.shield > 0) { var ab = Math.min(op.shield, dmg); op.shield -= ab; dmg -= ab; }
    op.hp -= dmg; op.dmgTaken += dmg; op.hitFlash = 0.12;
    if (this.sides[op.side] && this.sides[op.side].stats) this.sides[op.side].stats.taken += dmg;
    this.fx('hit', op.x + .5, op.y + .5, { color: '#ff9a9a' });
    this.fx('dmg', op.x + .5, op.y + .5, { txt: String(dmg), color: '#ff8080' });
    var chg2 = op.skill && op.skill.charge;
    if ((chg2 === 'INCREASE_WHEN_TAKEN_DAMAGE' || chg2 === 4) && !op.skillActive) op.sp = Math.min(op.spMax, op.sp + 1);
    if (op.hp <= 0) this.killOp(op);
    return dmg;
  };
  Battle.prototype.killOp = function (op) {
    op.dead = true; this.unblockAll(op);
    /* 装置 / 召唤物 / 携带物没有「再部署冷却」，被摧毁即消失。
       BUG（已修）：原来无条件执行 this.sides[op.side].deck，而 spawnBranchDevice 生成的
       装置实体 side='AB' 并不是 this.sides 的键 ⇒ 装置一旦被击毁就抛 TypeError
       （本轮的装置模拟会让这条路径真的被走到，属于必须修的既有缺陷）。 */
    if (op.kind !== 'op') {
      this.fx('boom', op.x + .5, op.y + .5, { color: '#c9ed45', scale: 1.2 });
      this.push({ t: 'deviceDead', side: op.side, name: op.name, kind: op.kind });
      if (this.modeObj && this.modeObj.onDeviceDead) this.modeObj.onDeviceDead(op);
      return;
    }
    var s = this.sides[op.side];
    if (!s) { this.push({ t: 'opDead', side: op.side, name: op.name }); return; }
    var rmul = this.rule.redeployMul || 1;
    var cdK = this.redeployCd(op, rmul);
    s.deck.forEach(function (d) { if (d.deployedUid === op.uid) { d.ready = false; d.cd = cdK; d.deployedUid = 0; } });
    this.push({ t: 'opDead', side: op.side, name: op.name });
  };

  /* ---------------- 技能：执行离线编译好的指令序列 ----------------
     指令来自 data/skill-ops.js（构建期由官方黑板编译），运行期不再解析黑板/文本。 */
  Battle.prototype.runOps = function (op, onlyOnAttack) {
    var ops = op.skill && op.skill.ops;
    if (!ops || !ops.length) return 0;
    var self = this, n = 0;
    ops.forEach(function (o) {
      if (!!o.onAttack !== !!onlyOnAttack) return;
      if (o.prob != null && self.rand() > o.prob) return;
      var sd = self.sides[op.side];
      switch (o.k) {
        case 'cost':
          /* 支援号令族的黑板 cost 是「每 interval 发 1 点」的**速率**，不是一次性回费：
             这类技能的 costPeriod 已被 model.skillRuntime 第 ⑮ 组识别（按秒发放、总量 value 封顶），
             这里不能再把同一份当一次性费用发一遍（否则 18 点会变成 19 点）。 */
          if (op.skill && op.skill.costPeriod) break;
          sd.cost = Math.min(sd.maxCost, sd.cost + o.amount);
          self.push({ t: 'cost', side: op.side, n: o.amount, by: 'skill' });
          n++; break;
        case 'sp': {
          var list = o.scope === 'self' ? [op] : self.ops.filter(function (x) { return x.kind === 'op' && !x.dead && x.side === op.side; });
          list.forEach(function (x) { x.sp = Math.min(x.spMax, x.sp + o.amount); });
          n++; break;
        }
        case 'heal': {
          var c = self.calc(op);
          var amt = 0;
          if (o.perSec != null) amt = o.perSec * (o.dur || 1);
          else if (o.perSecMaxHpRatio != null) amt = c.maxHp * o.perSecMaxHpRatio * (o.dur || 1);
          else if (o.onHitRatio != null) amt = c.atk * o.onHitRatio;
          /* 官方 hp_recovery_per_sec_ratio：每秒回复相当于攻击力 X% 的生命（可露希尔/炼金单元类技能），
             指令由 build_skill_effects 从该键编译而来。 */
          else if (o.perSecAtkRatio != null) amt = c.atk * o.perSecAtkRatio * (o.dur || 1);
          else amt = c.atk * (o.scale || 1);
          /* 与普攻治疗同一套选人：只治范围内、按血量比例最低优先 */
          var tgt = self.injuredAlliesInRange(op);
          var lim2 = o.maxTarget > 1 ? o.maxTarget : 1;
          tgt.slice(0, lim2).forEach(function (x) { self.heal(x, amt, op); });
          n++; break;
        }
        case 'buff': {
          /* BUG（已修）：updateBuffs 是按 b.left 计时的（b.left -= dt; return b.left > 0），
             这里只写 dur 不写 left → left 为 undefined → NaN → 该 buff 下一帧就被清掉。
             走 addBuff 的路径会补 left，这条直接 push 的路径没有。 */
          var b = { dur: o.dur || op.skill.dur || 8, left: o.dur || op.skill.dur || 8, tag: 'skill' };
          if (o.attr === 'atk') {        /* mul = 比例（1.5 = +50%）、flat = 加算点数；可叠加 */
          if (o.mul != null) b.atk = (b.atk || 0) + (o.mul - 1);
          else b.atkFlat = (b.atkFlat || 0) + (o.flat || 0);
        }
          else if (o.attr === 'def') { b.def = (o.mul || 1) - 1; }
          else if (o.attr === 'hp') { if (o.mul != null) b.hpMul = (b.hpMul || 1) * o.mul; else b.hpFlat = (b.hpFlat || 0) + (o.flat || 0); }
          else if (o.attr === 'res') { b.resFlat = o.flat || 0; }
          else if (o.attr === 'aspd') { b.aspd = o.flat || 0; }
          else if (o.attr === 'takenMul') { b.takenMul = 1 + (o.flat || 0); }
          else if (o.attr === 'block') { op.block = Math.max(0, op.block + (o.flat || 0)); }
          else if (o.attr === 'atkInterval') { b.atkInterval = o.flat || 0; }
          else break;
          op.buffs.push(b); n++; break;
        }
        case 'cc': {
          var kind = o.kind, dur = o.dur || 1;
          /* 官方「力度」位移（force）：指令由构建期从黑板的 force / base_force_level 编译而来
             （见 构建/build_skill_effects.js:69 与 model.skillRuntime 第 ⑤ 组注释）。
             官方没有公开「力度 → 位移格数」换算表（参考-强堡协议-01 §6.7 文档:1062 的
             PUSH_EFFECT_SKILLS 说明也证实参考实现要按技能查表）⇒ 取 位移格数 = 1 + 力度（上限 4）。
             方向：官方键里没有方向位，按**官方技能描述原文**判定 ——
               「拖拽 / 牵引 / 拉至…面前」= 拉近（沿路线前进），其余（推开/击退）= 推移（沿路线后退）。 */
          var o2 = op.skill || {};
          var forceLv = (o2.force || 0);
          var cells2 = Math.max(1, Math.min(4, Math.round(forceLv) + 1));
          var desc = String(o2.desc || '');
          var pull = (kind === 'force') && /拖拽|牵引|拉至|拉到|面前|吸引/.test(desc);
          self.enemies.forEach(function (e) {
            if (e.dead || e.reachedEnd) return;
            if (Math.abs(e.fx - op.x) > 3 || Math.abs(e.fy - op.y) > 3) return;
            var dd = self.applyStatusRes(e, self.debuffDur(op, dur));
            if (kind === 'stun') e.stun = Math.max(e.stun, dd);
            else if (kind === 'slow') e.slow = Math.max(e.slow, dd);
            else if (kind === 'cold') self.applyCold(e, dd);
            else if (kind === 'silence') e.silence = Math.max(e.silence || 0, dd);
            else if (kind === 'sleep') e.sleep = Math.max(e.sleep || 0, dd);
            else if (kind === 'bind') e.bind = Math.max(e.bind || 0, dd);
            else if (kind === 'levitate') { e.levitate = Math.max(e.levitate || 0, dd); self.releaseBlock(e); }
            /* 官方「恐惧」（异常效果：无法被阻挡并四散逃跑；术语释义「远离效果来源」）：
               完整口径参考 fear.js 是一套独立寻路控制器，本引擎按可见口径实现为
               「不被阻挡 + 无法攻击 + 沿行进路线后退」，见 updateEnemies 的 fear 分支。 */
            else if (kind === 'fear') { e.fear = Math.max(e.fear || 0, dd); self.releaseBlock(e); }
            else if (kind === 'force') {
              /* 位移只对**地面**敌人有效（官方推开/拖拽对空中单位无效） */
              if (!e.flying && !e.isFlying) {
                var d = (o2.dist && o2.dist > 0) ? o2.dist : cells2;
                self.shiftEnemyAlongRoute(e, pull ? d : -d);
                self.push({ t: pull ? 'pull' : 'push', name: e.name, n: +d.toFixed(2), skill: o2.name });
              }
            }
          });
          n++; break;
        }
        /* ------------------------------------------------------------------
           第 112 轮补齐：指令集里原本「只记录不执行」的三类（summon / range / raw）
           ------------------------------------------------------------------ */
        case 'summon': {
          /* 官方黑板 enemy_key / token_key → 召唤物（构建/build_skill_effects.js:73）。
             指令自带 key / cnt；key 为 0 或空表示官方黑板里没有真实目标键（本数据集里
             47 个 sktok_* 全是 enemy_key=0）⇒ 此时回落到**技能黑板**再取一次，
             仍然拿不到就只记事件、不生成任何东西（不编造单位）。 */
          n += self.summonFromOp(op, o); break;
        }
        case 'range': {
          /* 官方黑板 range_id / ability_range_forward_extend（构建脚本 :71-72）→ 技能期间切换攻击范围。
             range_id：直接换成官方 rangeId 的范围（与 castSkill 里读 op.skill.rangeId 是同一条路径）；
             ability_range_forward_extend：官方「攻击范围向前延伸 N 格」（forward=1/2 表示 +1/+2 格），
               负值表示收缩；实现为把当前范围整体沿朝向前移（近似，官方只给了延伸格数）。
             来源：官方 skill_table 黑板（gd-skills 里 range_id 44 次、ability_range_forward_extend 207 次）。 */
          /* ⚠ 只改 op.cells，**不覆盖 op.rangeId** —— op.rangeId 是干员的官方基础范围，
             技能结束时 updateOps 要用它把 cells 还原（`op.cells = F.rangeCells(op.rangeId, op.facing)`），
             覆盖它会让干员在技能结束后永久保留技能范围。技能范围另存在 op.skillRangeId。 */
          if (o.rangeId && o.rangeId !== 0 && o.rangeId !== '0') {
            op.cells = F.rangeCells(o.rangeId, op.facing);
            op.skillRangeId = o.rangeId;
          } else if (o.forward) {
            op.cells = self.extendCells(op.cells || [], Math.round(o.forward), op.facing);
          }
          n++; break;
        }
        case 'raw': {
          /* 官方黑板的原始键值直写（构建期未归类的键，构建脚本 :88）。
             语义按**官方黑板键名**逐条解释（来源见 model.skillRuntime 的 ①②③⑤⑨ 组注释 +
             参考-强堡协议-01 §6.7 映射表）；未识别的键只留在 op.rawBB 上，不产生效果。 */
          if (self.applyRawOp(op, o)) n++;
          break;
        }
        case 'taunt': {
          /* 官方 taunt_level：技能期间自身嘲讽等级（构建脚本 :76）。
             来源：参考-强堡协议-01 §6.7（文档:1045 taunt_level→taunt）。 */
          if (o.level != null) op.taunt = o.level;
          n++; break;
        }
        case 'hitrate': {
          /* 官方 damage_hitrate_physical / damage_hitrate_magical（陷阱师一族，例：艾拉「眩目阻滞」
             黑板 −0.3）：使范围内目标的**命中率**降低，目标普攻时有相应概率打空。
             构建期把该键编译成 {k:'hitrate', phys, arts, dur}（见 build_skill_effects.js）。 */
          var hrDur = o.dur || op.skill.dur || 9;
          self.enemiesInRange(op).forEach(function (e) {
            e.hitratePhys = Math.min(e.hitratePhys == null ? 1 : e.hitratePhys, 1 + (o.phys || 0));
            e.hitrateArts = Math.min(e.hitrateArts == null ? 1 : e.hitrateArts, 1 + (o.arts || 0));
            e.hitrateLeft = Math.max(e.hitrateLeft || 0, hrDur);
          });
          n++; break;
        }
        case 'dmg': {
          var c2 = self.calc(op);
          var cells = o.rangeId ? F.rangeCells(o.rangeId, op.facing) : op.cells;
          var list2 = self.enemiesInRange(op, cells);
          if (o.maxTarget) list2 = list2.slice(0, o.maxTarget);
          var scale = o.scale != null ? o.scale : 1;
          var times = o.times || 1;
          var type = op.cls === '术师' || op.cls === '辅助' ? 'arts' : 'physical';
          list2.forEach(function (e) {
            for (var i = 0; i < times; i++) self.hurtEnemy(e, c2.atk * scale, type, op);
            if (o.dur && o.stun) e.stun = Math.max(e.stun, self.debuffDur(op, o.dur));
          });
          n++; break;
        }
        default: break;   // 其余指令（dmg/heal/buff/cost/sp/cc/summon/range/raw/taunt）都已执行
      }
    });
    return n;
  };

  /* ==========================================================================
     官方 summon 指令：召唤物 / 装置（第 112 轮补齐）
     --------------------------------------------------------------------------
     数据：data/skill-ops.js 的 {k:'summon', key, cnt}（构建期由官方黑板
           enemy_key / token_key / max_summon_cnt 编译，见 构建/build_skill_effects.js:73-74）。
     官方语义：技能开启时生成 cnt 个与 key 同名的单位（干员召唤物走 token_key，
               敌方召唤走 enemy_key，例：深池塑能术师队长的净浊之焰）。
     ⚠ 本数据集的现实（已逐条核对，不是猜测）：47 个带 summon 指令的技能**全部**是
       sktok_* 装置技能且黑板上 enemy_key=0（没有真实键）；可选干员里没有任何一个技能
       带 enemy_key / token_key。所以本实现是「机制完整、数据驱动」：键有效就真的生成单位、
       占格、参与阻挡与索敌、有血量/阻挡数/存活时间/可被摧毁；键无效时回落到技能黑板再取一次，
       仍取不到就只记一条事件、**不生成任何东西**（不编造单位）。
     实体形态：kind = 'summon'，沿用「携带物 itemSlot」的既有写法 —— 都放进 this.ops，
       因此 opAt / tryBlock / pickAllyTarget / hurtOp / drawOp 全部直接复用，不新造实体系统。
     ========================================================================== */
  /* 官方装置属性表（excel__character_table.json 的 attributesKeyFrames[].data）——
     只在召唤物/装置没有 enemy/enemy_database 数据时兜底。数值与来源逐条对应：
       trap_196_cnnon  盐坨子炮      lvl1-3 hp30000/atk1200；lvl4+ hp50000/atk1500；def3000 bat6
       trap_219_fttreant 盾与墙      hp40000 def1000 res50 bat1（官方描述「遮挡我方单位的视野」）
       trap_097_hstone 城防路障      无属性帧 ⇒ 走 rune char_attribute_add 的 max_hp=3000（既有口径）
       trap_152_muruino 折叠式辅助器械 hp100 bat1（「维护完成后可以形成一个城防屏障」）
       trap_014_tower  L-44留声机     hp100 bat1.5（引擎既有 TOWER 常量就是 1.5，可交叉验证）
       trap_032_mound  土石结构       hp5000 blockCnt3（沙尘暴掩体，既有实现已用）
       trap_208_mufrst 混凝土路障     max_hp 走 talent 黑板 hp_ratio（blkkgt 口径见 spawnBranchDevice） */
  var DEVICE_ATTR = {
    trap_196_cnnon:   { hp: 30000, atk: 1200, def: 3000, res: 0,  block: 0, bat: 6,   rangeId: '5-1' },
    trap_219_fttreant:{ hp: 40000, atk: 0,    def: 1000, res: 50, block: 0, bat: 1,   rangeId: 'x-5' },
    trap_097_hstone:  { hp: 3000,  atk: 0,    def: 0,    res: 0,  block: 1, bat: 99,  rangeId: null },
    trap_152_muruino: { hp: 100,   atk: 0,    def: 0,    res: 0,  block: 0, bat: 1,   rangeId: '0-1' },
    trap_014_tower:   { hp: 100,   atk: 0,    def: 0,    res: 0,  block: 0, bat: 1.5, rangeId: 'x-2' },
    trap_032_mound:   { hp: 5000,  atk: 0,    def: 0,    res: 0,  block: 3, bat: 1,   rangeId: null }
  };
  /** skill-ops 的 summon 指令 → 生成召唤物。返回实际生成的个数（0 = 没有可用键/没有空位）。 */
  Battle.prototype.summonFromOp = function (op, o) {
    var bb = (op.skill && op.skill.bb) || {};
    var key = o && o.key;
    if (key == null || key === 0 || key === '0' || key === '') key = bb.enemy_key || bb.token_key || bb.trap_key || '';
    key = String(key == null ? '' : key);
    if (!key || key === '0') {
      this.push({ t: 'summonSkip', side: op.side, name: op.name, skill: op.skill && op.skill.name });
      return 0;
    }
    var cnt = Math.max(1, Math.min(6, Math.floor((o && o.cnt) || bb.max_summon_cnt || bb.cnt || 1)));
    var n = 0;
    for (var i = 0; i < cnt; i++) if (this.spawnSummon(op, key, i, o)) n++;
    return n;
  };
  /** 生成一个召唤物/装置实体（kind='summon'） */
  Battle.prototype.spawnSummon = function (op, key, idx, o) {
    var lv = (w.GD_ENEMIES || {})[key] && (w.GD_ENEMIES || {})[key][0];
    var da = DEVICE_ATTR[key] || null;
    var ca = this.charAttrOf({ charId: key, key: key, branchTok: key }) || {};
    if (!lv && !da && !ca.max_hp) return null;               // 既不是敌人也不是已知装置 ⇒ 不编造
    /* 落点：官方黑板只给 key/cnt、不给坐标 ⇒ 取「施法者朝向的正前方第一个空格」为近似口径；
       前方 N 格都占满时退而取自身相邻的第一个空格。 */
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    var f = Math.max(1, Math.min(4, op.facing || 1));
    var main = [dirs[0], dirs[1], dirs[2], dirs[3]][f - 1];
    var spot = null, s, tx, ty;
    for (s = 1; s <= 4 && !spot; s++) {
      tx = op.x + main[0] * s; ty = op.y + main[1] * s;
      if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) break;
      if (!walkable(this.grid, tx, ty)) break;
      if (!this.opAt(tx, ty)) spot = [tx, ty];
    }
    if (!spot) {
      for (var k = 0; k < dirs.length && !spot; k++) {
        tx = op.x + dirs[k][0]; ty = op.y + dirs[k][1];
        if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) continue;
        if (!walkable(this.grid, tx, ty)) continue;
        if (!this.opAt(tx, ty)) spot = [tx, ty];
      }
    }
    if (!spot) return null;
    var hp = (lv && lv.hp) || (da && da.hp) || ca.max_hp || 0;
    var ent = {
      kind: 'summon', uid: this.nextOpUid(), charId: key, eid: key,
      name: (lv && lv.name) || ({ trap_196_cnnon: '盐坨子炮', trap_219_fttreant: '盾与墙',
                                 trap_097_hstone: '城防路障', trap_152_muruino: '折叠式辅助器械',
                                 trap_014_tower: 'L-44留声机', trap_032_mound: '土石结构' }[key]) || key,
      side: op.side, cls: '特种', pos: 'MELEE',
      x: spot[0], y: spot[1], facing: op.facing || 1,
      hp: hp, maxHp: hp,
      atk: (lv && lv.atk) || (da && da.atk) || 0,
      def: (lv && lv.def) || (da && da.def) || 0,
      res: (lv && lv.res) || (da && da.res) || 0,
      baseBlock: (lv && lv.block) || (da && da.block) || 0,
      block: (lv && lv.block) || (da && da.block) || 0, blockUsed: 0, blockTargets: [],
      atkInterval: (lv && lv.atkInt) || (da && da.bat) || 1.5, cd: 0.8,
      rangeId: (lv && lv.rangeId) || (da && da.rangeId) || null,
      cells: F.rangeCells((lv && lv.rangeId) || (da && da.rangeId) || '0-1', op.facing || 1),
      cost: 0, dead: false, down: false, state: 'idle', buffs: [], shield: 0,
      skill: {}, sp: 0, spMax: 0, skillActive: false, skillTimer: 0, skillUses: 0,
      actionTimer: 0, ramp: 0, dmgType: (w.CR_ECOMBAT && w.CR_ECOMBAT[key] && w.CR_ECOMBAT[key].dt) || 'physical',
      summonOf: op.uid, summonKey: key,
      /* 存活时间：官方黑板 duration（构建期写进指令的 o.dur）；没有该键 ⇒ 永久存活 */
      life: (o && o.dur != null) ? o.dur : ((op.skill && op.skill.dur > 0) ? op.skill.dur : Infinity)
    };
    this.applyCharAttr(ent);
    this.ops.push(ent);
    this.fx('deploy', spot[0], spot[1], { side: op.side });
    this.push({ t: 'summon', side: op.side, name: ent.name, x: spot[0], y: spot[1], key: key });
    return ent;
  };
  /** 官方 ability_range_forward_extend：把当前攻击范围整体沿朝向平移 N 格（负值 = 收缩）
      facing: 1=右 2=下 3=左 4=上（formula.js:32）。 */
  Battle.prototype.extendCells = function (cells, forward, facing) {
    if (!forward) return cells || [];
    var d = facing === 1 ? [1, 0] : facing === 2 ? [0, 1] : facing === 3 ? [-1, 0] : [0, -1];
    return (cells || []).map(function (c) { return [c[0] + d[0] * forward, c[1] + d[1] * forward]; });
  };
  /* ==========================================================================
     官方 raw 指令：黑板原始键值直写（第 112 轮补齐）
     --------------------------------------------------------------------------
     数据：data/skill-ops.js 的 {k:'raw', key, value}（构建期未归类的键原样保留，
           见 构建/build_skill_effects.js:88；全表 12237 条，是数量最多的一类）。
     逐键解释（每条都写明官方语义来源；未列出的键只记进 op.rawBB、不产生任何效果）：
       move_speed     移动速度倍率（官方「移动速度+N%」）⇒ 单位字段 moveSpeedDelta + moveMul buff
       stun / sluggish / cold / sleep / bind / levitate / silence  异常状态（单位：秒）
       shield_value / shield_hp_ratio / shield_max_hp_ratio 官方「屏障」护盾
       def_penetrate / def_penetrate_fixed / magic_resist_penetrate_fixed  无视防御/法抗
       damage_resistance 受伤倍率(1−v)      one_minus_status_resistance 官方「抵抗」
       ep_heal / ep_heal_ratio 元素值恢复   range_radius 效果半径   taunt_level 嘲讽等级
       not_combat 不参与战斗（停止攻击）     force / dist 官方「力度」位移
       respawn_time 再部署时间覆盖
     来源：逐条对应 model.skillRuntime 的 ①~⑪ 组注释（那里写了官方文档/参考项目出处）。
     作用对象：raw 指令没有携带「目标」信息（官方黑板也不带），所以异常状态/位移与
     runOps 的 cc 分支同口径 —— 作用于**施法者周围 3 格内的敌人**；自身类键作用于施法者本人。
     ========================================================================== */
  Battle.prototype.applyRawOp = function (op, o) {
    if (!o || o.key == null) return false;
    var k = String(o.key), v = o.value;
    var s = op.skill || {};
    var base = k.replace(/^attack@/, '');
    if (base !== k) op.skill = s;                       // attack@ 类：本次攻击生效
    var self = this;
    var dur = (o.dur != null) ? o.dur : (s.dur > 0 ? s.dur : 8);
    switch (base) {
      /* ① 移动速度（官方「移动速度±N%」；对敌我单位都写同一个字段） */
      case 'move_speed':
        op.moveSpeedDelta = (op.moveSpeedDelta || 0) + v;
        this.addBuff(op, { moveMul: 1 + v, left: dur, tag: 'skill' });
        return true;
      /* ② 异常状态（与 cc 分支同口径：施法者周围 3 格内的敌人） */
      case 'stun': case 'sluggish': case 'cold': case 'sleep': case 'bind': case 'levitate': case 'silence': {
        if (!(v > 0)) return false;
        this.enemies.forEach(function (e) {
          if (e.dead || e.reachedEnd) return;
          if (Math.abs(e.fx - op.x) > 3 || Math.abs(e.fy - op.y) > 3) return;
          var dd = self.applyStatusRes(e, self.debuffDur(op, v));
          if (base === 'stun') e.stun = Math.max(e.stun || 0, dd);
          else if (base === 'sluggish') e.slow = Math.max(e.slow || 0, dd);
          else if (base === 'cold') self.applyCold(e, dd);
          else if (base === 'sleep') e.sleep = Math.max(e.sleep || 0, dd);
          else if (base === 'bind') e.bind = Math.max(e.bind || 0, dd);
          else if (base === 'levitate') { e.levitate = Math.max(e.levitate || 0, dd); self.releaseBlock(e); }
          else if (base === 'silence') e.silence = Math.max(e.silence || 0, dd);
        });
        return true;
      }
      /* ③ 护盾（官方「屏障」） */
      case 'shield_value': case 'shield_hp_ratio': case 'shield_max_hp_ratio': case 'shield_scale': {
        var c = this.calc(op);
        var add = (base === 'shield_value') ? v : c.maxHp * v;
        if (!(add > 0)) return false;
        op.shield = (op.shield || 0) + Math.round(add);
        op.shieldT = Math.max(op.shieldT || 0, s.shieldDur || 0);
        this.fx('buff', op.x + .5, op.y + .5, { color: '#ffd200' });
        return true;
      }
      /* ④ 无视防御 / 无视法抗（hurtEnemy 结算时读 op.skill.*） */
      case 'def_penetrate': s.defPen = v; return true;
      case 'def_penetrate_fixed': s.defPenFixed = v; return true;
      case 'magic_resist_penetrate_fixed': s.resPenFixed = v; return true;
      /* ⑤ 受伤倍率（damage_resistance = 受伤 ×(1−v)） */
      case 'damage_resistance': this.addBuff(op, { takenMul: 1 - v, left: dur, tag: 'skill' }); return true;
      /* ⑥ 官方「抵抗」：受到的控制时长 ×(1+v) */
      case 'one_minus_status_resistance': this.addBuff(op, { resist: 1 + v, left: dur, tag: 'skill' }); return true;
      /* ⑦ 元素值恢复 */
      case 'ep_heal': this.healEp(op, v, null); return true;
      case 'ep_heal_ratio': { var c2 = this.calc(op); this.healEp(op, this.epMax(op) * v, null); return true; }
      /* ⑧ 效果半径 / 嘲讽等级 / 不参与战斗 / 再部署 */
      case 'range_radius': case 'ability_range_radius': s.radius = v; return true;
      case 'taunt_level': op.taunt = v; return true;
      case 'not_combat': if (v > 0) op.noAttackT = Math.max(op.noAttackT || 0, v); return true;
      case 'respawn_time': if (v > 0) op.redeploy = v; return true;
      /* ⑨ 官方「力度」位移（方向按官方技能描述原文判定，见 runOps 的 cc 分支注释） */
      case 'force': case 'dist': {
        var pull2 = /拖拽|牵引|拉至|拉到|面前|吸引/.test(String(s.desc || ''));
        var cells3 = (base === 'dist' && v > 0) ? v : Math.max(1, Math.min(4, Math.round(s.force || 0) + 1));
        this.enemies.forEach(function (e) {
          if (e.dead || e.reachedEnd || e.flying || e.isFlying) return;
          if (Math.abs(e.fx - op.x) > 3 || Math.abs(e.fy - op.y) > 3) return;
          self.shiftEnemyAlongRoute(e, pull2 ? cells3 : -cells3);
        });
        return true;
      }
      default: return false;
    }
  };

  /* ---------------- 技能 ---------------- */
  Battle.prototype.canCast = function (op) {
    // 官方「静默」「眩晕」期间无法使用技能
    if (op.silence > 0 || op.stun > 0) return false;
    return op.kind === 'op' && !op.dead && op.spMax > 0 && op.sp >= op.spMax && !op.skillActive;
  };
  Battle.prototype.castSkill = function (uid) {
    var op = this.opById(uid);
    if (!op || !this.canCast(op)) return false;
    /* 官方技能持续：duration < 0 表示「无限持续」，由弹药耗尽 / 其他条件结束
       （弹药类技能 32 个全是 dur = -1；原来 || 0 会让它们在开启的下一帧就结束） */
    var d0 = op.skill.dur;
    op.skillTimer = (d0 == null || d0 < 0) ? Infinity : d0;
    op.skillActive = true; op.skillUses++; sfx('skill');
    /* 持续回费的累计量每次开技能都清零（否则第二次开技能会被上一次的 dpGiven 封顶成 0 点）。 */
    op.dpAcc = 0; op.dpGiven = 0; op.costGiven = 0;
    /* 技能一开就立刻同步阻挡数（执旗手 → 0；解放者 → baseBlock）并释放挡不住的敌人，
       不等下一帧的 updateOps：用户看到的就是「开技能当帧阻挡数变 0」。 */
    this.syncBlockTrait(op);
    if (this.sides[op.side] && this.sides[op.side].stats) this.sides[op.side].stats.skillUses++;
    // 弹药类技能：开启时装满弹药
    if (op.ammoMax > 0) op.ammo = op.ammoMax;
    op.actionTimer = 0.75; op.actionDur = 0.75;
    op.sp = 0;
    this.applySupplyOnCast(op);
    if (op.skill.rangeId) op.cells = F.rangeCells(op.skill.rangeId, op.facing);
    this.push({ t: 'skill', side: op.side, name: op.name, skill: op.skill.name });
    this.fx('skill', op.x + .5, op.y + .5, { color: op.side === 'A' ? '#ffd200' : '#7fe6c0' });
    // ① 技能开启瞬间落地「自身/范围内友军」的直接效果（护盾 / 抵抗 / 元素值恢复）
    this.applySkillCast(op);
    // ② 执行离线编译好的指令（构建期由官方黑板生成，运行期零解析）
    var ran = this.runOps(op, false);
    // ② 指令表没覆盖到的（老数据/召唤物等）走原来的黑板兜底，保证不丢效果
    if (!ran) {
      var e2 = op.skill.eff || {};
      var gain = e2.cost != null ? e2.cost : (op.skill.bb && op.skill.bb.cost);
      /* 支援号令族的 bb.cost 是「每 interval 发 1 点」的速率：这类技能的 costPeriod 已由
         model.skillRuntime 第 ⑮ 组识别并按秒发放，兜底路径不能再发一次一次性费用。 */
      if (op.skill.costPeriod) gain = 0;
      if (gain) {
        var sd0 = this.sides[op.side];
        sd0.cost = Math.min(sd0.maxCost, sd0.cost + gain);
        this.push({ t: 'cost', side: op.side, n: gain, by: 'skill' });
      }
      if (op.skill.isHeal) this.castHeal(op);
    }
    return true;
  };
  /* ==========================================================================
     技能开启瞬间落地的自身/范围效果（第 112 轮补，键与官方语义见 model.skillRuntime）
     --------------------------------------------------------------------------
     ① 护盾（shield_value / shield_hp_ratio / shield_max_hp_ratio / shield_scale / shield_duration）
        —— 官方术语「屏障」，来源 model.skillRuntime 第 ③ 组注释。
     ② 官方「抵抗」（one_minus_status_resistance，-0.5 = 控制时长 ×0.5）
        —— 来源 model.skillRuntime 第 ⑪ 组注释（用官方技能描述原文交叉验证过 4 名干员）。
     ③ 元素值恢复（ep_heal / ep_heal_ratio）—— 来源第 ⑧ 组注释。
     ④ not_combat（技能期间停止攻击）与 taunt_level（技能期间嘲讽等级）。
     作用对象：技能是群体（maxTarget>1 / isAoe）时同时给范围内的友军，否则只给自己
       —— 官方这类技能的描述就是「范围内的友方单位获得抵抗」（锡兰 S2 原文）。
     ========================================================================== */
  Battle.prototype.applySkillCast = function (op) {
    var s = op.skill || {}, self = this;
    var c = this.calc(op);
    /* ① 护盾 */
    var sh = (s.shieldFixed || 0) + c.maxHp * (s.shieldPct || 0);
    if (sh > 0) {
      op.shield = (op.shield || 0) + Math.round(sh);
      op.shieldT = Math.max(op.shieldT || 0, s.shieldDur || 0);
      this.fx('buff', op.x + .5, op.y + .5, { color: '#ffd200' });
      this.push({ t: 'shield', side: op.side, name: op.name, n: Math.round(sh) });
    }
    /* ② 官方「抵抗」 */
    if (s.statusResistMul != null && s.statusResistMul !== 1) {
      var dur = s.statusResistDur || (s.dur > 0 ? s.dur : 10);
      var list = [op];
      if (s.maxTarget > 1 || s.isAoe) {
        this.ops.forEach(function (o) {
          if (o === op || o.dead || o.down || o.side !== op.side || o.kind !== 'op') return;
          if (self.inCells(op, o)) list.push(o);
        });
      }
      list.forEach(function (o) { self.addBuff(o, { resist: s.statusResistMul, left: dur, tag: 'skill' }); });
    }
    /* ③ 元素值恢复（官方「元素值恢复」，上限 epMax） */
    var epa = (s.epHeal || 0) + (s.epHealRatio ? this.epMax(op) * s.epHealRatio : 0);
    if (epa > 0) this.healEp(op, epa, null);
    /* 官方 ep_damage_resistance：受到的元素损伤 ×(1−v)（engine.addEp 已按 u.epResist 结算） */
    if (s.epResistAdd) op.epResist = (op.epResist || 0) + s.epResistAdd;
    /* ④ 停止攻击 / 嘲讽等级 */
    if (s.notCombat) op.noAttackT = Math.max(op.noAttackT || 0, s.notCombat);
    /* 官方「{N}秒内停止攻击」这类**限时**停止攻击（卡夫卡 S1=5s / 弑君者 S2=8s / 谬因 S3=3s /
       森西 S1=3s / 森蚺 S2=disarm）。整段技能都停的走 updateOps 的 stopAttack 分支，两者互斥，
       见 model.skillRuntime 第 ⑫ 组。 */
    if (s.stopAttackDur > 0) op.noAttackT = Math.max(op.noAttackT || 0, s.stopAttackDur);
    if (s.taunt != null) op.taunt = s.taunt;
    /* ⑤ 官方「开启技能时，立即对攻击范围内的所有敌人造成一次…伤害」
       （黑板 atk_scale_aoe，例：星熊 S3「驭我所驭」1.4 = 140%；来源见 model.skillRuntime 第 ⑬ 组） */
    if (s.castAoe > 0) {
      var cAe = this.calc(op);
      var tyAe = (op.skill && op.skill.dmgType) ? op.skill.dmgType
        : (op.cls === '术师' || op.cls === '辅助' ? 'arts' : 'physical');
      var listAe = this.enemiesInRange(op), selfAe = this;
      listAe.forEach(function (e) { selfAe.hurtEnemy(e, cAe.atk * s.castAoe, tyAe, op); });
      if (listAe.length) this.push({ t: 'castAoe', side: op.side, name: op.name, n: listAe.length });
    }
  };

  /** 控制风格：我方干员施加的一次性「晕眩 / 寒冷 / 冻结」等异常效果时间 +150%。
      styles.js 的 eff.debuffDur 原来只写在 TIER_KEYS 里，全工程零引用 —— 这条规则从未生效。 */
  Battle.prototype.debuffDur = function (from, dur) {
    if (!from || !from.side || !(dur > 0)) return dur;
    var e = this.styleEff(from.side);
    return (e && e.debuffDur) ? dur * (1 + e.debuffDur) : dur;
  };
  /* ---------------- 官方「抵抗」/ 异常状态抗性（第 112 轮补） ----------------
     黑板键：one_minus_status_resistance（值 -0.5 = 官方术语「抵抗」，取值 +0.5 见诺威尔 S2）。
     来源：model.js skillRuntime 第 ⑪ 组注释（用官方技能描述原文交叉验证过四名干员）。
     作用：目标**受到**的控制时长乘以 1 + Σ(one_minus_status_resistance)。
     实现：技能开启时把修正挂成目标身上的 buff.resist（见 castSkill），这里只做读取。 */
  Battle.prototype.incomingStatusMul = function (u) {
    var m = 1;
    if (!u) return m;
    if (u.statusResistMul != null) m *= u.statusResistMul;
    (u.buffs || []).forEach(function (b) { if (b && b.resist != null) m *= b.resist; });
    return m > 0 ? m : 0;
  };
  /** 把一次控制时长按目标的「抵抗」打折（0 表示完全免疫控制） */
  Battle.prototype.applyStatusRes = function (target, dur) {
    if (!(dur > 0)) return dur;
    var m = this.incomingStatusMul(target);
    return m > 0 ? dur * m : 0;
  };
  /* ---------------- 官方「元素值恢复」（ep_heal / ep_heal_ratio，第 112 轮补） ----------------
     来源：model.js skillRuntime 第 ⑧ 组注释；官方元素页「元素值恢复」即把元素槽补回，
     上限为 epMax（领袖 2000 / 其它 1000，见 epMax）。 */
  Battle.prototype.healEp = function (u, amount, kind) {
    if (!u || u.dead || !(amount > 0)) return 0;
    /* 官方：爆发冷却期间「单位所有类型的元素值均无法损失、也无法被其他手段回复」
       （参考 damage.js:553-559 reduceElement 的 burstLocked 早退）。 */
    if (u.epBurst) return 0;
    var ep = this.unitEp(u);
    var max = u.epMaxv || this.epMax(u);
    /* 不给 kind 时是**全类型**恢复（官方「元素值恢复」/ 菲莱备注「一次等同最大元素值的全类型元素损伤治疗」），
       参考 damage.js:557-566：逐个元素各扣 amount。旧实现默认只补 FIRE，其它四类永远补不回来。 */
    var ks = kind ? [kind] : EP_KINDS;
    var removed = 0;
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      var before = ep[k] == null ? max : ep[k];
      var after = Math.min(max, before + amount);
      ep[k] = after; removed += (after - before);
    }
    return removed;
  };
  /* ---------------- 官方「力度」位移（force / base_force_level / dist，第 112 轮补） ----------------
     来源：参考-强堡协议-01 §6.7（文档:1062「力度类『推开/拖拽』⇒ battle.push / pullToFront，
           并按 PUSH_EFFECT_SKILLS 决定用哪张位移表」）。
     ⚠ 官方**没有公开**「力度 → 位移格数」的换算表（参考实现本身也是按技能名查表），
       所以这里按「位移格数 = clamp(round(力度), 0, 4)」近似；dist 键优先（官方直接给位移距离）。
     实现：把敌人**沿自己的行进路线倒退** distance 格（官方推动的方向就是"推回它来的方向"），
       同时把它的 moveProgress 一起回退，保证「剩余路径」这类判定跟着变化。 */
  /** 沿自己的行进路线把敌人平移 delta 格：delta > 0 = 前进（被拖拽/牵引），delta < 0 = 后退（被推开）。 */
  Battle.prototype.shiftEnemyAlongRoute = function (e, delta, quiet) {
    if (!e || e.dead || e.reachedEnd || !delta) return 0;
    var route = this.routes[e.routeId] || this.routes[0];
    if (!route || !route.pts || route.pts.length < 2) return 0;
    var pts = route.pts, last = pts.length - 1;
    var left = Math.abs(delta), back = delta < 0;
    var i = Math.max(0, Math.min(e.wpIdx || 0, last));
    var guard = 0;
    while (left > 1e-4 && guard++ < 128) {
      var tx = pts[i][0], ty = pts[i][1];
      var seg = Math.abs(e.fx - tx) + Math.abs(e.fy - ty);
      if (seg >= left) {
        var k = left / (seg || 1);
        e.fx += (tx - e.fx) * k; e.fy += (ty - e.fy) * k;
        left = 0; break;
      }
      e.fx = tx; e.fy = ty; left -= seg;
      if (back) { if (i <= 0) break; i--; }
      else { if (i >= last) break; i++; }
    }
    e.wpIdx = i;
    /* 剩余路径长度要跟着变（enemyRemain 读 moveProgress / wpIdx），推动/拖拽后同步回退或前推 */
    e.moveProgress = Math.max(0, (e.moveProgress || 0) + delta);
    e.x = Math.round(e.fx); e.y = Math.round(e.fy);
    if (!quiet) this.fx('blink', e.fx + .5, e.fy + .5, {});   // quiet：恐惧的逐帧后退不刷闪现特效
    return Math.abs(delta);
  };
  /** 释放一个**敌人**的阻挡关系（与 unblockAll 相反：unblockAll 传的是阻挡者，这里传被阻挡者）。
     官方「浮空」要求目标立刻不再占用阻挡位（参考-强堡协议-01 §1 文档:320），阻挡者的 blockUsed 也要还回去。 */
  Battle.prototype.releaseBlock = function (e) {
    if (e && e.blockedBy) {
      var blk = this.opById(e.blockedBy);
      if (blk) blk.blockUsed = Math.max(0, (blk.blockUsed || 0) - (e.blockCost || 1));
    }
    if (e) { e.blockedBy = 0; e.blocked = false; }
    return true;
  };
  /** 官方「力度」位移（force / base_force_level / dist，见 model.skillRuntime 第 ⑤ 组注释）：
      distance 为位移格数（正 = 推开）。官方未公开「力度 → 格数」换算表 ⇒ 近似口径，
      调用方（runOps 的 cc/force 分支）按 1 + force 取格数、并按官方技能描述文本判方向。 */
  Battle.prototype.pushEnemy = function (e, distance, from) {
    if (!(distance > 0)) return 0;
    var n = this.shiftEnemyAlongRoute(e, -distance);
    if (n) this.push({ t: 'push', name: e.name, n: +distance.toFixed(2) });
    return n;
  };
  /** 目标格是否落在 op 当前攻击范围内 */
  Battle.prototype.inCells = function (op, o) {
    var cells = op.cells || [];
    for (var i = 0; i < cells.length; i++) if (o.x === op.x + cells[i][0] && o.y === op.y + cells[i][1]) return true;
    return false;
  };
  /** 范围内需要治疗的友军（按血量比例升序）。参考 ai.js:150 injuredAlliesInKeys(u.rangeKeys, …)：
      **治疗必须看范围** —— 原来 castHeal 会把全图血量最低的干员治到，隔着半张地图也能奶。*/
  Battle.prototype.injuredAlliesInRange = function (op) {
    var self = this, out = [];
    this.ops.forEach(function (o) {
      if (o === op || o.dead || o.down || o.side !== op.side) return;
      if (o.kind === 'device' || o.hp >= o.maxHp) return;
      if (self.inCells(op, o)) out.push(o);
    });
    out.sort(function (a, b) { return (a.hp / a.maxHp) - (b.hp / b.maxHp); });
    return out;
  };
  /** 医疗干员的普通攻击 = 治疗（官方子职业特性）。返回是否治到了人。 */
  Battle.prototype.healAttack = function (op, c) {
    var h = op.healer || { mode: 'single' };
    var list = this.injuredAlliesInRange(op);
    if (!list.length) return 0;
    var n = h.mode === 'multi' ? Math.max(1, h.count || 3) : 1;
    if (op.skillActive && op.skill && op.skill.maxTarget > n) n = op.skill.maxTarget;
    var amt = c.atk * (op.skillActive ? (op.skill.healScale || 1) : 1);
    var self = this;
    list.slice(0, n).forEach(function (o, i) {
      var a = amt;
      if (h.mode === 'chain' && i > 0) a = amt * Math.pow(1 - (h.falloff || 0.25), i);
      if (h.farMul != null) {
        var d = Math.abs(o.x - op.x) + Math.abs(o.y - op.y);
        if (d >= (h.nearDist || 2)) a *= h.farMul;
      }
      self.heal(o, a, op);
    });
    return 1;
  };
  Battle.prototype.castHeal = function (op) {
    var c = this.calc(op);
    var amount = c.atk * (op.skill.healScale || 1);
    var self = this;
    /* 只治范围内的友军（原来不限范围，会去治全图血量最低的干员） */
    var list = this.injuredAlliesInRange(op);
    if (!op.skill.isAoe) list = list.slice(0, 1);
    list.forEach(function (o) { self.heal(o, amount, op); });
  };
  /** 治疗：治疗量只受**施法者**的治疗加成影响
      （参考 damage.js:581-612 heal()：amount × source.healingDealtMul × target.healingTakenMul；
        我们原来是乘**被治疗者**的 healMul —— 被治疗者自己开了带 heal_scale 的技能就会凭空多奶）。 */
  Battle.prototype.heal = function (o, amount, from) {
    var c = this.calc(o);
    var mult = from ? this.calc(from).healMul : 1;
    var v = Math.round(amount * mult);
    if (!(v > 0)) return 0;
    var before = o.hp; o.hp = Math.min(c.maxHp, o.hp + v);
    o.healed += (o.hp - before);
    // 官方评价「妙手回春」按治疗量累计（算在治疗者一侧；这里沿用施法者的阵营由调用方决定）
    if (v > 0 && this.sides[o.side] && this.sides[o.side].stats) this.sides[o.side].stats.healed += (o.hp - before);
    if (v > 0) this.fx('heal', o.x + .5, o.y + .5, { lvl: this.heightAt(o.x, o.y) });
    return o.hp - before;
  };

  /* ---------------- 主循环 ---------------- */
  /** 发一个特效事件（渲染层消费，引擎不关心长什么样） */
  Battle.prototype.fx = function (kind, gx, gy, opt) {
    (this.fxq = this.fxq || []).push({ kind: kind, gx: gx, gy: gy, opt: opt || {} });
    if (this.fxq.length > 400) this.fxq.shift();
  };
  Battle.prototype.drainFx = function () { var q = this.fxq || []; this.fxq = []; return q; };
  Battle.prototype.push = function (ev) { ev.time = this.time; this.events.push(ev); if (this.events.length > 200) this.events.shift(); };
  Battle.prototype.drainEvents = function () { var e = this.events; this.events = []; return e; };

  /** 开战演出结束后由战斗界面调用 */
  Battle.prototype.start = function () {
    if (this.started) return;
    this.started = true;
    this.push({ t: 'start' });
  };
  Battle.prototype.tick = function (dt) {
    if (this.paused || this.finished) return;
    if (!this.started) return;          // 演出期间：时间不走、不出怪、不回费
    dt = dt * this.speed;
    this.time += dt; this.phaseTime += dt;

    if (this.markerCd > 0) this.markerCd -= dt;
    this.updateTowers(dt);
    this.updateDevices(dt);        // 官方预置装置（盐坨子炮 / 盾与墙）的周期行为
    this.updateTileFX(dt);
    this.updateEnv(dt);            // 官方 env_system_new 环境系统（沙尘暴等）
    this.updateSight(dt);          // 官方视场系统（env_005 / enable_war_fog）
    this.updateFields(dt);         // 官方黑板 projectile_life_time 的残留场
    // 补给阶段：限时刷补给员，时间到进入中场休整
    if (this.inSupply) {
      this.supplyT -= dt;
      this.supplyNext -= dt;
      if (this.supplyNext <= 0 && this.supplyT > 4) {
        this.supplyNext = 7;
        this.spawnSupply('A');
        if (this.sides.B && !this.sides.B.dead) this.spawnSupply('B');
      }
      if (this.supplyT <= 0) { this.inSupply = false; this.enterRest(); }
    }
    if (this.pauseCd > 0) this.pauseCd -= dt;
    this.updateSpawn(dt);
    this.updateSides(dt);
    this.updateOps(dt);
    this.updateEnemies(dt);
    this.updateBuffs(dt);
    this.updateObjective(dt);
    if (this.modeObj && this.modeObj.update) this.modeObj.update(dt);

    if (this.inRest) {
      this.rest -= dt;
      if (this.rest <= 0) this.endRest();
      return;
    }
    // 阶段限时
    if (this.phaseTime >= this.phaseLimit) this.onPhaseTimeout();
  };

  Battle.prototype.updateSpawn = function (dt) {
    var self = this;
    // 航段切换后出怪时间轴重新从 0 计（segTime0 为当前航段的起始时刻）
    var st = this.time - (this.segTime0 || 0);
    /* 官方出怪动作是「n 个、每 iv 秒一个」，第 k 个的时刻 = t + k*iv，**条目之间互不阻塞**。
       上一版（第 110 轮）只修了「每条只出 1 个」，但用的是**单个队首指针**：队首那条没出满 n 个
       就不放行后面所有条目 —— 于是同一时刻的多个条目被串行化（B 条要等 A 条最后一发的 iv 之后
       才轮到），出怪时间轴与顺序全错。现在把到点条目放进 _spawnPend，每帧挑「下一次出怪时刻
       最小」的那条来发，才是官方语义。 */
    if (!this._spawnPend) this._spawnPend = [];
    while (this.spawned < this.spawnQueue.length && this.spawnQueue[this.spawned].t <= st) {
      var q0 = this.spawnQueue[this.spawned++];
      if (q0._fired == null) q0._fired = 0;
      this._spawnPend.push(q0);
    }
    for (var guard = 0; guard < 64; guard++) {
      var best = -1, bestT = Infinity;
      for (var pi = 0; pi < this._spawnPend.length; pi++) {
        var p0 = this._spawnPend[pi];
        var nt = p0.t + p0._fired * (p0.iv || 0);
        if (nt <= st && nt < bestT) { bestT = nt; best = pi; }
      }
      if (best < 0) break;
      var s = this._spawnPend[best];
      s._fired++;
      if (s._fired >= Math.max(1, s.n || 1)) this._spawnPend.splice(best, 1);
      /* 官方 enemyDbRefs 的 level：同一敌人有多个档位（我们数据里 240 个敌人有多档）。
         原来恒取 [0]，refLevel 为 1/2 的 25 处引用全部错档。 */
      var tiers = this.enemyTiers(s.id);
      var lv = tiers[this.enemyTier(s.id)] || tiers[0];
      if (!lv) continue;
      var ri = s.ri;
      var route = this.routes[ri] || this.routes[0];
      if (!route || !route.pts || !route.pts.length) continue;
      // 决定归属：看终点
      var end = route.pts[route.pts.length - 1];
      var side = this.goals.A[end.join(',')] ? 'A' : (this.goals.B[end.join(',')] ? 'B' : 'A');
      /* 官方：一方目标点沦陷后，该目标点成为新的侵入点，敌方转而进攻剩下的一方。
         这里在出怪时把「目标已沦陷」的敌人改派到存活方的目标点。 */
      if (this.sides[side] && this.sides[side].dead) {
        var surv = side === 'A' ? 'B' : 'A';
        var nr = this.remapRoute(ri, surv);
        if (nr >= 0) {
          ri = nr; route = this.routes[nr]; side = surv;
          if (!route || !route.pts || !route.pts.length) continue;
        }
      }
      var e = this.spawnUnit(s.id, ri, side, route, s.shared);
      if (!e) continue;
      this.enemies.push(e);
      this.push({ t: 'spawn', name: e.name, side: side });
    }
  };

  /** 生成一个敌方单位（出怪时间轴与官方分支 SPAWN 动作共用；含官方 rune 与环境系统的属性修正）
      id=官方敌人 key，ri=路线下标，route=该路线的 {pts,fly,stat}；
      shared=该条目被指定为共同敌手（关卡没有官方 cooperate_enemy_side_shared 时由玩法层每 17 个抽 1 个）；
      返回单位（失败返回 null，不 push） */
  Battle.prototype.spawnUnit = function (id, ri, side, route, shared) {
    var tiers0 = this.enemyTiers(id);
    var lv = tiers0[this.enemyTier(id)] || tiers0[0];
    if (!lv) return null;
    if (!route || !route.pts || !route.pts.length) return null;
    // 官方 level_enemy_replace：高级赛把敌人换成强化变体
    var realId = this.enemyReplace(id);
    /* 官方 enemyOverrides（关卡 enemyDbRefs[].attributes）：**整档覆盖**基础属性。
       实测 53 个关卡带这张表，字段共 6 种：maxHp(96 处) / atk(48) / def(22) /
       magicResistance(13) / moveSpeed(22) / baseAttackTime(11)，全部是绝对数值
       （magicResistance 是百分比、baseAttackTime 是秒）。
       BUG（第 114 轮修）：原来只读了 maxHp 与 moveSpeed —— 于是 act2multi_06 的
       enemy_1500_skulsr（官方本关 atk 1500）实际按档位的 1950 打人，def / 法抗 /
       攻击间隔也一律用档位值；48 处 atk 覆盖全部失效。这就是用户说的
       「不同关卡的怪物数值也有明显问题」。
       替换后的变体（_2 之类）有自己那一份覆盖，优先用它。 */
    var ovAll = this.L.enemyOverrides || {};
    var ov = ovAll[realId] || ovAll[id];
    var attrs = (ov && ov.attrs) || {};
    var tiers2 = this.enemyTiers(realId);
    /* 官方关卡偶尔会引用一个 enemy_database 里**不存在**的变体，却把它的完整属性
       写在关卡覆盖表里（实测：act2multi_06 的 enemy_1025_reveng_2a，覆盖表给了
       maxHp/atk/def/magicResistance/moveSpeed/baseAttackTime 全套）。
       这种「只有覆盖表、没有档位数据」的敌人必须**按覆盖表现场造一档**，
       否则旧逻辑会退回同名基类（enemy_1025_reveng_2：45000 血 / 850 攻），
       与官方本关的 180000 血 / 1800 攻差了一个数量级。 */
    if (!tiers2.length && attrs.maxHp != null) {
      tiers2 = [{
        level: (ov && ov.level != null) ? ov.level : 0,
        name: (ov && ov.name) || realId,
        hp: attrs.maxHp, atk: attrs.atk || 100, def: attrs.def || 0,
        res: attrs.magicResistance || 0, spd: attrs.moveSpeed != null ? attrs.moveSpeed : 1,
        atkInt: attrs.baseAttackTime || 1.5, weight: 0, block: 1, rangeId: null,
        desc: '', skills: null, __synth: 1
      }];
    }
    var lv2 = tiers2[this.enemyTier(realId)] || tiers2[0] || lv;
    var em = this.enemyMul();
    var e = M.makeEnemy(realId, lv2, {
      side: side, routeId: ri,
      flying: !!route.fly,
      spd: attrs.moveSpeed != null ? attrs.moveSpeed : null,
      hpOverride: attrs.maxHp != null ? attrs.maxHp : null
    });
    if (attrs.atk != null) e.atk = attrs.atk;
    if (attrs.def != null) e.def = attrs.def;
    if (attrs.magicResistance != null) e.res = attrs.magicResistance;
    if (attrs.baseAttackTime != null) e.atkInterval = attrs.baseAttackTime;
    // 官方 enemy_attribute_mul：atk / def / max_hp / move_speed 倍率
    if (em[0] !== 1) e.atk = Math.round(e.atk * em[0]);
    if (em[1] !== 1) e.def = Math.round(e.def * em[1]);
    if (em[2] !== 1) { e.maxHp = Math.round(e.maxHp * em[2]); e.hp = e.maxHp; }
    if (em[3] !== 1) e.spd *= em[3];
    /* 官方「原地驻守」路线（起点=终点且没有 MOVE 检查点）：留声机关卡（IG-8 / IG-14 等）
       的敌人直接刷在指定格上原地作战，不会走向目标点。此前这个标记算了却没人用，
       导致这些敌人在刷出的那一帧就被判定为「抵达终点」，8 点耐久瞬间归零直接判负。 */
    e.stat = !!route.stat;
    // 官方 cooperate_enemy_side_shared：共同敌手（进入目标点双方都扣）
    if (this.sharedIds && this.sharedIds[realId]) e.shared = true;
    /* 玩法层的兜底：关卡没有官方 shared 名单时，modes 常规项目会每 17 个抽 1 个标成共同敌手
       （写入 spawnQueue 条目的 s.shared）。原来这个标记**没有任何读取者** —— 兜底完全失效，
       onKill 加分与 enemyReachEnd 的双扣血都不会发生。 */
    if (shared) e.shared = true;
    // 官方敌人标记（构建期从 enemy_database / enemy_handbook 抽出）
    var fl = (w.CR_EFLAG || {})[id] || null;
    e.lifeReduce = fl ? fl[0] : 1;          // 进入目标点扣除的关卡生命值
    e.rank = fl ? fl[1] : 0;                // 0 普通 / 1 精英 / 2 领袖
    e.friendly = !!(fl && fl[2]) || (e.lifeReduce === 0 && /平民|难民/.test(e.name));
    if (e.friendly) e.blockCost = 0;
    /* 中立单位（官方描述「中立单位，会被敌方优先攻击…」）：
       护送类关卡的目标实体（反巫术变位炸弹等）。走到终点不扣生命值，而是「抵达并爆炸」。 */
    e.neutral = !!(fl && fl[3]);
    if (e.neutral) {
      e.escort = true;
      e.lifeReduce = 0;
      e.blockCost = 0;
      e.escortSpd = e.spd;                  // 受击会改变它，基础值取官方 spd
    }
    // 官方 env_system_new 环境系统对敌人的作用（IG-12 的敌方光环）
    this.applyEnvToEnemy(e);
    e.fx = route.pts[0][0]; e.fy = route.pts[0][1];
    e.x = e.fx; e.y = e.fy; e.wpIdx = 1;
    return e;
  };

  /* 官方 env_system_new · 环境系统对单位的作用（构建期从 rune 黑板抽到 runes.env）
     env_017_act35side（IG-12 / act2multi_09）敌方光环：
       attack_speed=-50  攻速直接加算（-50 → 攻击间隔 ×2，官方 attack_speed 一律是百分点加算）
       max_hp=0.1        最大生命 +10%
       atk=0.1           攻击力 +10%
     后两项按「加成比例」解释（0.1=+10%），与官方技能黑板 max_hp/atk 的写法一致
     （model.js skillRuntime：max_hp 在 (0,5) 区间按 1+v 处理）。 */
  Battle.prototype.applyEnvToEnemy = function (e) {
    var ev = this.runes && this.runes.env;
    if (!ev || ev.kind !== 'enemyAura' || !e) return;
    if (ev.atk) e.atk = Math.round(e.atk * (1 + ev.atk));
    if (ev.max_hp) { e.maxHp = Math.round(e.maxHp * (1 + ev.max_hp)); e.hp = e.maxHp; }
    if (ev.attack_speed) e.envAspd = (e.envAspd || 0) + ev.attack_speed;
  };

  Battle.prototype.updateSides = function (dt) {
    var opt = this.L.options || {};
    var inc = opt.costIncreaseTime ? (1 / opt.costIncreaseTime) : 1;
    if (this.inRest) inc = 0;
    // 堡垒守御高级赛：部署费用不会自然回复
    if (this.rule.noCostRegen) inc = 0;
    // 官方 global_cost_recovery_mul：部署费用自然回复倍率
    if (this.runes.costMul != null) inc *= this.runes.costMul;
    for (var k in this.sides) {
      var s = this.sides[k];
      var st = w.CR.styleByKey(s.style);
      /* 自然回复只涨到 costCap（官方 max_cost），超过之后不再自然回复 */
      if (s.cost < (s.costCap || s.maxCost)) s.cost = Math.min(s.costCap || s.maxCost, s.cost + inc * dt);
      if (s.reqCd > 0) s.reqCd -= dt;
      /* 再部署冷却同样按整数帧对齐（参考 ai.js attackCountdown 的 1e-9） */
      s.deck.forEach(function (d) { if (!d.ready) { d.cd = tickCd(d.cd, dt); if (d.cd <= 0) { d.cd = 0; d.ready = true; } } });
      if (s.itemSlot && !s.itemSlot.ready) { s.itemSlot.cd = tickCd(s.itemSlot.cd, dt); if (s.itemSlot.cd <= 0) { s.itemSlot.cd = 0; s.itemSlot.ready = true; } }
      // 官方目标点沦陷是永久的：这里不再有「复活」计时器
    }
  };

  Battle.prototype.updateOps = function (dt) {
    var self = this;
    var spMul = this.rule.spRateMul || 1;   // 阵地足球：技力自然回复速度翻倍
    // 官方 env_gbuff_new / sp_recovery_reduction：技力自然回复速度下降（「废能干扰」）
    if (this.runes.spCut) spMul = Math.max(0, spMul - this.runes.spCut);
    /* 支援风格：「我方干员攻击范围内的所有干员每秒技力额外回复 1（不叠加）」。
       styles.js 的 eff.rangeSpPerSec 原来只出现在 TIER_KEYS 里，全工程零引用 —— 这条规则从未生效。
       只有真有某一方带这个增益时才做 O(干员²×格数) 的扫描（每 tick 一次，量级很小）。 */
    var spAura = null;
    var auraRate = {};
    ['A', 'B'].forEach(function (sd) {
      var ae = self.styleEff(sd) || {};
      if (ae.rangeSpPerSec) auraRate[sd] = ae.rangeSpPerSec;
    });
    if (auraRate.A || auraRate.B) {
      spAura = {};
      this.ops.forEach(function (src) {
        if (src.kind !== 'op' || src.dead || src.down) return;
        var rate = auraRate[src.side]; if (!rate) return;
        var cells = src.cells || [];
        self.ops.forEach(function (t) {
          if (t.kind !== 'op' || t.dead || t.down || t.side !== src.side) return;
          for (var ci = 0; ci < cells.length; ci++) {
            if (t.x === src.x + cells[ci][0] && t.y === src.y + cells[ci][1]) {
              spAura[t.uid] = Math.max(spAura[t.uid] || 0, rate);   // 不叠加 → 同一目标取最高
              break;
            }
          }
        });
      });
    }
    this.ops.forEach(function (op) {
      if (op.dead) return;
      if (op.down) return;                 // 目标点沦陷后：立刻停止行动（求援中）
      /* 官方 char_attribute_add 的 hp_recovery_per_sec（每秒回复生命；折叠式*设施 120/s）——
         放在 kind==='device' 早退之前，装置（城防路障等）也能享受白名单里的回复 */
      if (op.hpRecover > 0 && op.hp < op.maxHp) op.hp = Math.min(op.maxHp, op.hp + op.hpRecover * dt);
      /* ==========================================================================
         装置（kind='device'，分支/预置装置实体化）与召唤物（kind='summon'，技能 summon 指令）
         --------------------------------------------------------------------------
         两者都不参与干员逻辑（技能 / 技力 / 再部署 / 弹药），只做三件事：
           ① 存活时间：官方 duration（没有该键 ⇒ Infinity = 永久）；到点即消失并释放阻挡；
           ② 被摧毁：hp 归零由 hurtOp → killOp 处理（见 killOp 的同一分支）；
           ③ 攻击：官方 atk > 0 且带攻击范围时，按与干员同一套索敌（pickTarget）打敌人。
         装置的攻击间隔 / 范围 / 攻击力全部来自官方 excel__character_table 的
         attributesKeyFrames（见上方 DEVICE_ATTR 与 spawnSummon 的注释）。
         ========================================================================== */
      if (op.kind === 'device' || op.kind === 'summon') {
        if (op.life != null && op.life !== Infinity) {
          op.life -= dt;
          if (op.life <= 0) {
            op.dead = true; self.unblockAll(op);
            self.push({ t: 'expire', name: op.name, x: op.x, y: op.y, kind: op.kind });
          }
        }
        if (op.dead || op.down) return;
        if (op.stun > 0) op.stun -= dt;
        if (op.freezeT > 0) op.freezeT -= dt;
        if (op.stun > 0 || op.freezeT > 0) return;
        if (!(op.atk > 0) || !op.cells || !op.cells.length) return;
        op.cd = tickCd(op.cd, dt);
        if (op.cd > 0) return;
        var etg = self.pickTarget(op);
        if (!etg) return;
        op.cd = op.atkInterval || 1.5;
        self.hurtEnemy(etg, op.atk, op.dmgType || 'physical', op);
        op.atkCount = (op.atkCount || 0) + 1;
        op.state = 'attack'; op.actionTimer = 0.4; op.actionDur = 0.4;
        return;
      }
      if (op.hitFlash > 0) op.hitFlash -= dt;
      if (op.kind === 'op') op.ramp += dt;
      /* 阻挡数被「特性 / 技能」改写的三条规则，每帧对齐一次（改小当帧立刻释放挡不住的敌人，
         参考 ai.js:133-142 enforceBlockCapacity；enforceBlock 从最后挡进来的开始放）：
           ① 执旗手(bearer)：官方特性「技能发动期间阻挡数变为 0」，技能结束立刻恢复
              （构建/gd excel__character_table 的 description 逐字；参考 professions.js:331-336 installBearer）。
              这是用户报的「琴柳开技能后阻挡数没降为 0」。
           ② 解放者(librator)：官方特性「通常时不攻击且阻挡数为 0」，开技能才拿回阻挡数
              （参考 professions.js:291-319 installLibrator 的 blockCnt:-99 / removeBuff）。
           ③ 技能描述原文「阻挡数变为0」的技能（宴 S1「分神」），与技能同生命周期。 */
      if (op.kind === 'op') self.syncBlockTrait(op);
      /* 阻挡数被技能/buff 削小时立刻释放挡不住的敌人（参考 ai.js:133-142 enforceBlockCapacity） */
      if (op.blockUsed > 0) self.enforceBlock(op);
      // 技能计时 / 充能
      if (op.kind === 'op') {
        if (op.skillActive) {
          /* 官方「技能持续时间内逐渐获得 N 点部署费用」（黑板 cost_period / trig_cnt /
             cost+interval+value / <前缀>[cost].cost+interval；见 model.skillRuntime 第 ⑮ 组）。
             按 rate（点/秒）累加、向下取整发放，总量以 costPeriod.total 封顶 ——
             支援号令·γ型 8 秒 18 点、可露希尔 S2 30 秒 15 点、迅瞬 10 秒 7 点。 */
          var cp = op.skill.costPeriod;
          if (cp) {
            op.dpAcc = (op.dpAcc || 0) + dt * cp.rate;
            var give = Math.floor(op.dpAcc + 1e-9);
            if (give > 0) {
              op.dpGiven = op.dpGiven || 0;
              give = Math.min(give, Math.max(0, Math.ceil(cp.total - op.dpGiven)));
              op.dpAcc -= Math.floor(op.dpAcc + 1e-9);
              if (give > 0) {
                op.dpGiven += give;
                var sdDp = self.sides[op.side];
                sdDp.cost = Math.min(sdDp.maxCost, sdDp.cost + give);
                self.push({ t: 'cost', side: op.side, n: give, by: 'skill' });
              }
            }
          }
          if (op.skillTimer !== Infinity) {
            op.skillTimer -= dt;
            if (op.skillTimer <= 0) {
              op.skillActive = false;
              op.cells = F.rangeCells(op.rangeId, op.facing);
              /* 官方「技能时间结束后停止攻击 N 秒」（远山 S2 黑板 time=13，见 model.skillRuntime 第 ⑫ 组） */
              if (op.skill.stopAfter > 0) op.noAttackT = Math.max(op.noAttackT || 0, op.skill.stopAfter);
            }
          }
        } else if (op.spMax > 0) {
          // 官方 spType：1=自动回复 2=攻击回复 4=受击回复 8=被动(不回复)
          var chg = op.skill.charge;
          /* 官方「阻回」：技力不再自然回复 */
          if ((chg === 'INCREASE_WITH_TIME' || chg === 1) && !(op.noSp > 0)) {
            var extra = (op.facMod && op.facMod.spPerSec) ? op.facMod.spPerSec : 0;
            var aura = (spAura && spAura[op.uid]) || 0;
            op.sp = Math.min(op.spMax, op.sp + dt * spMul + dt * extra + dt * aura);
          }
          // 攻击回复在命中时加、受击回复在 hurtOp 里加
          if (op.sp >= op.spMax && op.skill.trig === 'AUTO') self.castSkill(op.uid);
        }
      } else if (op.kind === 'item') {
        // 携带物周期效果
        if (op.itemData && op.itemData.spTick) {
          var t = op.itemData.spTick; t.acc += dt; t.left -= dt;
          if (t.acc >= t.interval) {
            t.acc = 0;
            var list = self.ops.filter(function (o) { return o.kind === 'op' && !o.dead; });
            for (var i = 0; i < 2 && list.length; i++) {
              var pick = list[Math.floor(self.rand() * list.length)];
              pick.sp = Math.min(pick.spMax, pick.sp + t.amount);
            }
          }
          if (t.left <= 0) op.dead = true;
        }
        if (op.itemData && op.itemData.stunTick) {
          var s2 = op.itemData.stunTick; s2.acc += dt; s2.left -= dt;
          if (s2.acc >= s2.interval) {
            s2.acc = 0;
            self.enemies.forEach(function (e) {
              if (e.dead) return;
              if (Math.abs(e.fx - op.x) <= s2.radius && Math.abs(e.fy - op.y) <= s2.radius) e.stun = Math.max(e.stun, self.debuffDur(op, s2.dur));
            });
          }
          if (s2.left <= 0) op.dead = true;
        }
        return;
      }
      /* 攻击（官方「眩晕 / 冻结」期间无法行动）。
         攻击前瞻：硬控在命中帧之前到来 ⇒ 起手作废（这一刀不结算），控制结束后重新起手。
         （没有硬控时 cancelWindup 是空操作，时序与改动前逐帧一致。） */
      if (op.stun > 0 || op.freezeT > 0 || op.palsy > 0 || op.sleep > 0 || op.levitate > 0) {
        op.state = 'stun';
        self.cancelWindup(op);
        return;
      }
      /* 官方吟游者：**不进行攻击**，改为持续回复范围内所有友军的生命
         （「每秒恢复相当于自身攻击力 10% 的生命」；参考 professions.js:411-438 installBard）。
         参考实现挂的是「生命回复速度」buff，我这里按每秒一次直接治疗落地。 */
      if (op.bardAura) {
        op.auraT = (op.auraT || 0) - dt;
        if (op.auraT <= 0) {
          op.auraT = 1;
          var ba = self.calc(op).atk * 0.1;
          self.ops.forEach(function (o2) {
            if (o2 === op || o2.dead || o2.down || o2.side !== op.side || o2.kind !== 'op') return;
            if (!self.inCells(op, o2)) return;
            if (o2.hp < o2.maxHp) self.heal(o2, ba, op);
          });
        }
        op.state = 'idle';
        return;
      }
      /* 官方 not_combat：技能期间「不参与战斗」（停止攻击）。来源见 model.skillRuntime 第 ⑦ 组注释。 */
      if (op.noAttackT > 0) { op.noAttackT -= dt; op.state = 'idle'; self.cancelWindup(op); return; }
      /* 技能描述原文「停止攻击」（支援号令族 / 信仰传承 / 光辉旗帜 / 壳状防御 … 全表 55 个）：
         整段技能期间不进行普通攻击。官方黑板里没有对应键（只有 4 个技能另有 not_combat），
         所以直接跟 skillActive 同生命周期判定 —— 技能一结束立刻恢复攻击，不需要计时器，
         也不会被 dur=-1（无限持续）或 dur=0（瞬发）的技能卡住。来源见 model.skillRuntime 第 ⑫ 组注释。 */
      if (op.skillActive && op.skill && op.skill.stopAttack) {
        /* 「停止攻击」停的是**对敌普攻**：普攻即治疗的技能（桃金娘 S2「治愈之翼」、
           斑点 S1「专心对周围友方进行治疗」）在技能期间仍按同一攻击间隔治疗友军，
           否则会连治疗一起停掉。isHeal 是既有的宽松口径（model.skillRuntime 由描述判定），
           这里沿用不改 —— 收紧它会牵动 97 个技能的判定，超出本轮范围。 */
        if (op.skill.isHeal) {
          op.cd = tickCd(op.cd, dt);
          if (op.cd <= 0) {
            op.cd = self.calc(op).atkInterval;
            self.castHeal(op);
            op.state = 'cast'; op.actionTimer = 0.55; op.actionDur = 0.55;
          } else op.state = 'idle';
          self.cancelWindup(op);
          return;
        }
        op.state = 'idle'; self.cancelWindup(op); return;
      }
      if (op.noAttack) { op.state = 'idle'; self.cancelWindup(op); return; }   // 官方：不进行攻击的子职业
      op.cd = tickCd(op.cd, dt);
      /* 医疗干员（医师/群愈师/链愈师/疗养师）：官方普通攻击的目标是**需要治疗的友军**
         （PRTS「对于医疗干员，攻击目标为需要治疗的单位」；参考 ai.js:145-157 acquireTargets 的 heal 分支），
         不是敌人。我们原来让医师拿普攻打敌人、治疗只在技能里发生。 */
      var tgt = op.healer ? null : self.pickTarget(op);
      /* 官方预置装置实体化后是**次级目标**（官方盐坨子炮的描述原文就是「不容易受到我方单位的攻击」，
         即我方确实能打它，只是优先级低于敌人）。没有敌人可打时才打装置。 */
      var dev = (tgt || op.healer) ? null : self.hostileDeviceInRange(op);
      if (!tgt && !dev && !op.healer) { op.state = 'idle'; self.tickWindup(op); op.windupT = 0; op.atkWindup = false; return; }
      // 转向
      if (tgt) { var dx = tgt.fx - op.x, dy = tgt.fy - op.y; op.dir = dx >= 0 ? 1 : -1; }
      else if (dev) { op.dir = (dev.x - op.x) >= 0 ? 1 : -1; }
      /* 起手状态：cd > 0 且 cd < W 时 windupT = cd（命中帧就在 cd 归零那一帧） */
      self.tickWindup(op);
      if (op.cd <= 0) {
        var c = self.calc(op);
        op.cd = c.atkInterval;
        if (dev) {
          /* 打装置：装置与携带物同在 this.ops，用 hurtOp 结算（与敌方技能打装置是同一条血量路径） */
          var dt2 = (op.cls === '术师' || op.cls === '辅助') ? 'arts' : 'physical';
          self.hurtOp(dev, c.atk, dt2, op);
          op.atkCount++;
          op.state = 'attack'; op.actionTimer = 0.55; op.actionDur = 0.55;
          return;
        }
        if (op.healer) {
          var did = self.healAttack(op, c);
          op.state = did ? 'cast' : 'idle';
          if (did) { op.actionTimer = 0.55; op.actionDur = 0.55; }
        } else {
        var isHeal = op.skill && op.skill.isHeal && op.skillActive;
        if (isHeal) { self.castHeal(op); op.state = 'cast'; }
        else {
          var type = (op.skillActive && op.skill.dmgType) ? op.skill.dmgType : (op.cls === '术师' || op.cls === '辅助' ? 'arts' : 'physical');
          var scale = (op.skillActive ? (op.skill.atkScale || 1) : 1);
          var times = (op.skillActive ? (op.skill.times || 1) : 1);
          var targets = [tgt];
          if (op.skillActive && op.skill.isAoe) {
            targets = self.enemiesInRange(op);
            if (!targets.length) targets = [tgt];
            targets = targets.slice(0, Math.max(1, op.skill.maxTarget || 3));
          }
          var total = 0;
          /* 追加段 / 多段伤害的第二组（官方 multi_times + multi_atk_scale，见 model.skillRuntime 第 ⑬ 组）：
             艾丽妮 S3 的「开场 250% 一击 + 随后 10×230%」、阿莫里斯的「重击 + 轻击」。 */
          var eh = (op.skillActive && op.skill.extraHits) ? op.skill.extraHits : null;
          var epR = (op.skillActive && op.skill.epAttack) ? op.skill.epAttack : 0;
          targets.forEach(function (e) {
            for (var i = 0; i < times; i++) total += self.hurtEnemy(e, c.atk * scale, type, op);
            if (eh) for (var j = 0; j < eh.times; j++) total += self.hurtEnemy(e, c.atk * eh.scale, type, op);
            /* 攻击附带元素损伤（官方 attack@ep_damage_ratio，种类取技能描述原文，见 skillRuntime 第 ⑭ 组）。
               目标正处于该元素爆发期间时，额外结算 element_atk_scale 的元素伤害。 */
            if (epR > 0) self.addEp(e, c.atk * scale * epR, op.skill.epKind || 'FIRE', op);
            if (op.skillActive && op.skill.epBurstBonus && e.epBurst) {
              self.elemDamage(e, c.atk * op.skill.epBurstBonus, op.skill.epKind || 'FIRE');
            }
            if (op.skillActive && op.skill.stun) e.stun = Math.max(e.stun, self.debuffDur(op, op.skill.stun));
            if (op.skillActive && op.skill.slow) { e.slow = Math.max(e.slow, self.debuffDur(op, op.skill.slow)); }
          });
          op.atkCount++;
          /* 弹药类技能：每次攻击消耗 1 发弹药，打空即结束技能
             （官方「额外增益效果」里的「干员攻击时有 50% 的概率不消耗弹药」作用在这里） */
          if (op.skillActive && op.ammoMax > 0) {
            var save = (self.supplyBuff && self.supplyBuff.key === 'ammo') ? 0.5 : 0;
            if (save <= 0 || self.rand() >= save) op.ammo--;
            if (op.ammo <= 0) {
              op.ammo = 0; op.skillActive = false; op.skillTimer = 0;
              op.cells = F.rangeCells(op.rangeId, op.facing);
              if (op.skill.stopAfter > 0) op.noAttackT = Math.max(op.noAttackT || 0, op.skill.stopAfter);
              self.push({ t: 'ammoOut', side: op.side, name: op.name });
            }
          }
          /* 官方黑板 projectile_life_time：技能开启期间，每次命中在目标格留下一个持续该秒数的场
             （火哨「焦土」=6s 燃烧区域 burn.atk_scale=0.85；焰影苇草「枯荣共息」=20s 火球 cooldown=1.5） */
          if (op.skillActive && op.skill && op.skill.bb && op.skill.bb.projectile_life_time) {
            var plt = op.skill.bb.projectile_life_time;
            self.spawnField({
              x: Math.round(tgt.fx), y: Math.round(tgt.fy),
              r: (op.skill.bb.projectile_range || 1),
              life: plt, dur: plt, interval: (op.skill.bb.cooldown || 1),
              dmg: c.atk * (op.skill.bb['burn.atk_scale'] || op.skill.bb.atk_scale || 1),
              dmgType: type, src: op.name, side: op.side
            });
          }
          // 技能开启期间，攻击命中时执行「attack@xxx」类指令（攻击回血、额外伤害、附加控制…）
          if (op.skillActive) self.runOps(op, true);
          if (op.skill && (op.skill.charge === 'INCREASE_WHEN_ATTACK' || op.skill.charge === 2) && !op.skillActive && op.spMax > 0) op.sp = Math.min(op.spMax, op.sp + 1);
          var stA = self.styleEff(op.side);
          if (stA.spOnHitChance && self.rand() < stA.spOnHitChance) op.sp = Math.min(op.spMax, op.sp + (stA.spOnHit || 1));
          op.state = 'attack';
          op.actionTimer = 0.55; op.actionDur = 0.55;
        }
        }
      }
      if (op.actionTimer > 0) op.actionTimer -= dt;
    });
  };

  Battle.prototype.updateEnemies = function (dt) {
    var self = this;
    this.enemies.forEach(function (e) {
      if (e.dead || e.reachedEnd) return;
      if (e.barrier) return;               // 阵地屏障：静止，不移动不攻击（由玩法自己驱动）
      if (e.hitFlash > 0) e.hitFlash -= dt;
      if (e.coldT > 0) e.coldT -= dt;
      if (e.freezeT > 0) e.freezeT -= dt;
      /* 官方异常效果（来源见 model.skillRuntime 第 ④ 组注释）：
         sleep 沉睡（不能行动；受击解除，见 hurtEnemy）、levitate 浮空（不能行动且不占阻挡位）、
         bind 束缚（不能移动，**仍可攻击**）、silence 沉默（不能使用技能，见 runEnemyAbilities）。
         沉睡/浮空与眩晕同属「无法行动」，所以并进下面同一个早退分支；束缚只挡移动。 */
      if (e.sleep > 0) e.sleep -= dt;
      if (e.levitate > 0) e.levitate -= dt;
      if (e.bind > 0) e.bind -= dt;
      /* 官方「眩晕 / 冻结 / 沉睡 / 浮空」：无法移动、无法攻击 */
      /* 参考 blocking.js:26 _checkBlock：晕眩 / 冻结中的敌人同样要做接触判定
         （官方「晕眩/冻结不含不可阻挡」：干员被部署到它身上也能立刻挡住它） */
      if (e.stun > 0 || e.freezeT > 0 || e.sleep > 0 || e.levitate > 0) {
        /* 攻击前瞻：命中帧（e.cd 归零）之前被硬控 ⇒ 这一刀作废并重新起手（同 updateOps）。
           官方另一条硬控「麻痹」不在这里早退 —— 它是在命中帧由 enemyAttack 消耗 1 层打断的，
           正好就是「命中帧到来时若处于麻痹则不结算这一刀」。 */
        self.cancelWindup(e);
        if (e.stun > 0) e.stun -= dt;
        self.tryBlock(e); return;
      }
      /* 官方「恐惧」：PRTS 异常效果原文「无法被阻挡并四散逃跑」，术语释义「大体上会尝试尽可能远离效果来源」。
         [近似] 参考实现的 fear.js 是一整套「恐惧可达地块 + 随机检查点」寻路控制器，本引擎没有那套寻路，
         按**可见口径**实现：不被任何单位阻挡（每帧释放）、无法攻击（cancelWindup + 直接 return）、
         沿自己的行进路线以自身速度后退（= 远离来源），恐惧一结束立刻恢复原本的行进。 */
      if (e.fear > 0) {
        e.fear -= dt;
        self.releaseBlock(e);
        self.cancelWindup(e);
        self.shiftEnemyAlongRoute(e, -(e.spd || 1) * (self.moveMul || 1) * dt, true);
        e.state = 'idle';
        return;
      }
      /* 官方「命中率」debuff（damage_hitrate_physical / magical）的计时 */
      if (e.hitrateLeft > 0) {
        e.hitrateLeft -= dt;
        if (e.hitrateLeft <= 0) { e.hitratePhys = 1; e.hitrateArts = 1; }
      }
      if (e.slow > 0) e.slow -= dt;
      if (!e.blockedBy) self.tryBlock(e);
      var route = self.routes[e.routeId] || self.routes[0];
      if (!route || !route.pts || route.pts.length < 2) { e.reachedEnd = true; return; }
      /* 官方：中立单位「会被敌方优先攻击」——近战敌人与护送目标同格时先打它 */
      if (!e.neutral && e.escort !== true && e.cd <= 0 && e.atk > 0) {
        for (var k2 = 0; k2 < self.enemies.length; k2++) {
          var ek = self.enemies[k2];
          if (!ek.escort || ek.dead || ek.reachedEnd || ek === e) continue;
          if (Math.abs(ek.fx - e.fx) <= 1.2 && Math.abs(ek.fy - e.fy) <= 1.2) {
            e.cd = e.atkInterval;
            self.hurtEnemy(ek, e.atk, 'physical', null);
            break;
          }
        }
      }
      // 被阻挡则攻击阻挡者
      if (e.blocked && e.blockedBy) {
        var op = self.opById(e.blockedBy);
        if (!op || op.dead) { e.blocked = false; e.blockedBy = 0; }
        else {
          /* 被阻挡时同样要跑技能冷却 —— 官方绝大多数敌人技能正是在交战（被阻挡）期间触发的，
             旧实现这里直接 return，导致「被挡住就不放技能」。 */
          self.runEnemyAbilities(e, dt);
          e.cd = tickCd(e.cd, dt);
          self.tickWindup(e);                       // 攻击前瞻（被阻挡=一定有目标）
          if (e.cd <= 0) { e.cd = self.eAtkInt(e); self.enemyAttack(e, op); }
          return;
        }
      }
      // 护送目标（中立单位）的移动速度会被攻击改变，见 hurtEnemy
      var baseSpd = (e.escort && e.escortSpd) ? e.escortSpd : e.spd;
      /* 原地驻守单位（留声机关卡的刷怪点）：不移动，因此也不会「抵达终点」 */
      if (e.stat) baseSpd = 0;
      /* 官方地形减速：沼泽地段逐层 -5%（上限 10 层）、盐漠移动速度降至 70% */
      /* 官方黑板 move_speed：冲刺/起飞等技能的移动速度倍率 */
    var abSpd = (e.spdAbT > 0 && e.spdAb) ? e.spdAb : 1;
    /* 官方「束缚 / 浮空」：不能移动（仍可攻击）⇒ 速度直接归零 */
    var bindMul = (e.bind > 0 || e.levitate > 0) ? 0 : 1;
    var spd = baseSpd * abSpd * self.terrainSpdMul(e) * self.moveMul * self.envSpdMul() * (e.slow > 0 ? 0.4 : 1) * bindMul * dt;
      var steps = spd;
      while (steps > 0) {
        var tgtPt = route.pts[Math.min(e.wpIdx, route.pts.length - 1)];
        var dx = tgtPt[0] - e.fx, dy = tgtPt[1] - e.fy;
        var dist = Math.abs(dx) + Math.abs(dy);
        if (dist < 1e-4) {
          if (e.wpIdx >= route.pts.length - 1) { self.enemyReachEnd(e); return; }
          e.wpIdx++; continue;
        }
        /* 阻挡不再在这里判（原来会先把敌人吸附到干员格上再判，等于敌人与干员重叠）：
           改由每帧的 tryBlock 按官方阻挡半径 0.7071 判定，敌人在格边就被挡住。 */
        var step = Math.min(steps, dist);
        /* BUG（已修）：敌人的朝向从来没人赋值 —— render.js 用 ent.dir 决定左右镜像，
           而 dir 一直是 undefined，于是 undefined >= 0 恒为 false，**所有敌人一律朝左画**。
           表现为「协作方那一路的敌人倒着走路」（A 方路线本来就向左走，所以看不出来）。
           这里按「本帧实际移动方向」写 dir，纯纵向移动时保留上一次的朝向。 */
        if (Math.abs(dx) > 1e-6) e.dir = dx >= 0 ? 1 : -1;
        else if (e.dir == null) e.dir = 1;
        e.fx += (dx / (Math.abs(dx) + Math.abs(dy) || 1)) * step;
        e.fy += (dy / (Math.abs(dx) + Math.abs(dy) || 1)) * step;
        steps -= step;
        e.moveProgress = (e.moveProgress || 0) + step;
        if (e.escort) {   // 官方阶段目标 escort/N：推进（推进格数 = 目标累计移动距离）
          var d = Math.floor(e.moveProgress);
          if (d > (self.objective.escort || 0)) self.objective.escort = d;
        }
        if (Math.abs(e.fx - tgtPt[0]) + Math.abs(e.fy - tgtPt[1]) < 1e-3) {
          e.fx = tgtPt[0]; e.fy = tgtPt[1];
          if (e.wpIdx >= route.pts.length - 1) { self.enemyReachEnd(e); return; }
          e.wpIdx++;
        }
      }
      e.x = Math.round(e.fx); e.y = Math.round(e.fy);
      self.runEnemyAbilities(e, dt);
      // 远程敌人攻击范围内干员
      if (e.isRanged && e.rangeId) {
        e.cd = tickCd(e.cd, dt);
        self.tickWindup(e);                         // 攻击前瞻（远程敌人）
        if (e.cd <= 0) {
          var cells = F.rangeCells(e.rangeId, e.side === 'A' ? 1 : 3);
          /* 官方：中立单位「会被敌方优先攻击」——护送目标在射程内时敌人先打它 */
          var esc = null;
          if (!e.neutral) {
            for (var q = 0; q < self.enemies.length; q++) {
              var ee = self.enemies[q];
              if (!ee.escort || ee.dead || ee.reachedEnd || ee === e) continue;
              for (var c2 = 0; c2 < cells.length; c2++) {
                if (Math.round(ee.fx) === e.x + cells[c2][0] && Math.round(ee.fy) === e.y + cells[c2][1]) { esc = ee; break; }
              }
              if (esc) break;
            }
          }
          if (esc) { e.cd = self.eAtkInt(e); self.hurtEnemy(esc, self.eAtk(e), e.dmgType || 'physical', null); }
          else {
            /* 官方「迷彩」：不阻挡时不成为敌方普通攻击的目标（溅射类攻击仍可命中，见技能/爆炸结算）。
               候选顺序按官方仇恨值取「最后部署者优先」（参考 targeting.js:230-248 sortAllyTargets）。 */
            var cands = [];
            for (var i = 0; i < self.ops.length; i++) {
              var o = self.ops[i]; if (o.dead || o.down || o.side === e.side) continue;
              if (o.camou && e.blockedBy !== o.uid) continue;   // BUG（已修）：blockedBy 是敌人字段，写在干员上恒为 undefined，条件退化成"迷彩即跳过"
              for (var c = 0; c < cells.length; c++) {
                if (o.x === e.x + cells[c][0] && o.y === e.y + cells[c][1]) { cands.push(o); break; }
              }
            }
            var found = self.pickAllyTarget(e, cands);
            if (found) { e.cd = self.eAtkInt(e); self.enemyAttack(e, found); }
          }
        }
      }
    });
  };

  Battle.prototype.enemyReachEnd = function (e) {
    if (!e.neutral) sfx('leak');
    e.reachedEnd = true; e.dead = true;
    var side = e.side;
    var s = this.sides[side];
    /* 中立护送目标：官方「抵达唤血祭坛时爆炸」——不扣生命值，也不计入歼灭数 */
    if (e.neutral) {
      this.fx('boom', e.fx, e.fy, { color: '#ff9a3c', scale: 1.8 });
      this.push({ t: 'escortDone', side: side, name: e.name, dist: Math.floor(e.moveProgress || 0) });
      if (this.modeObj && this.modeObj.onEscortDone) this.modeObj.onEscortDone(e);
      return;
    }
    // 友好单位（乌萨斯平民等）：官方「撤回保护目标时不扣除关卡生命值」→ 计入营救，不计入歼灭数
    if (e.friendly) {
      this.objective.rescued = (this.objective.rescued || 0) + 1;
      this.push({ t: 'rescue', side: side, name: e.name, n: this.objective.rescued });
      if (this.modeObj && this.modeObj.onRescue) this.modeObj.onRescue(e);
      return;
    }
    /* 有些玩法没有「目标点耐久」概念（阵地足球：官方只在比赛时间结束后算净胜球）。
       这些玩法声明 modeObj.noLifeLoss，抵达终点的实体只做结算、不扣耐久。 */
    if (this.modeObj && this.modeObj.noLifeLoss) {
      this.push({ t: 'leak', side: side, name: e.name });
      if (this.modeObj.onReachEnd) this.modeObj.onReachEnd(e, side);
      return;
    }
    /* BUG（已修）：官方 lifePointReduce 有一批就是 0（赞助无人机等 206 个，以及补给员），
       （0 || 1）=== 1 会把它们照样算成漏怪扣 1 点耐久，'无懈可击'评价也跟着错。 */
    var lr = (e.lifeReduce == null) ? 1 : e.lifeReduce;
    s.life -= lr;
    /* 共同敌手会让对手也扣，可能扣成负数：耐久以 0 为下限（判定仍用 <=0） */
    if (s.life < 0) s.life = 0;
    if (s.stats) s.stats.lifeLost += lr;                    // 无懈可击：没有损失过目标生命值
    if (e.shared) { // 共同敌手：双方都扣（同样以 0 为下限，否则会出现 -1 这种耐久）
      for (var k in this.sides) {
        this.sides[k].life -= 1;
        if (this.sides[k].life < 0) this.sides[k].life = 0;
      }
    }

    this.push({ t: 'leak', side: side, name: e.name });
    /* 官方：一方的目标生命值降至 0 → 该方目标点**沦陷**（永久，不会复活）：
         · 该玩家失去指挥权；
         · 该玩家的所有干员**立刻停止行动**（表现为被击倒求援中的干员，不从场上移除）；
         · 该目标点成为新的侵入点，敌方转而进攻剩下的一方。 */
    if (s.life <= 0 && !s.dead) {
      s.life = 0; s.dead = true;
      this.ops.forEach(function (o) {
        if (o.side !== side || o.dead) return;
        o.down = true;                       // 停止行动（求援中）
        o.blockedBy = 0;
        o.sp = 0;
        this.unblockAll(o);
      }, this);
      // 力挽狂澜：记录「协作者丧失指挥权」的次数（算在另一方头上）
      var partner = this.sides[side === 'A' ? 'B' : 'A'];
      if (partner && partner.stats) partner.stats.collapses++;
      // 沦陷方的目标点成为新的侵入点：场上属于该方的敌人转攻存活方
      this.retargetEnemies(side);
      this.push({ t: 'sideDead', side: side });
      /* 双方目标点都沦陷 → 没有人还能达成目标，比赛立即结束（此前会一直空跑到阶段限时） */
      var alive = 0;
      for (var kk in this.sides) if (!this.sides[kk].dead) alive++;
      if (!alive && !this.finished) {
        this.push({ t: 'allDead' });
        this.finish(false);
      }
    }
    if (this.modeObj && this.modeObj.onLeak) this.modeObj.onLeak(e);
  };

  Battle.prototype.updateBuffs = function (dt) {
    var self = this;
    this.ops.forEach(function (o) {
      if (o.stun > 0) o.stun -= dt;
      if (o.silence > 0) o.silence -= dt;
      if (o.noSp > 0) o.noSp -= dt;
      if (o.coldT > 0) o.coldT -= dt;
      if (o.freezeT > 0) o.freezeT -= dt;
      /* 官方异常效果（我方一侧；语义见 model.skillRuntime 第 ④ 组注释）：
         sleep 沉睡 / levitate 浮空（不能行动，见 updateOps 的早退分支）、bind 束缚（不能移动） */
      if (o.sleep > 0) o.sleep -= dt;
      if (o.levitate > 0) o.levitate -= dt;
      if (o.bind > 0) o.bind -= dt;
      /* 官方护盾的持续时间（shield_duration / shield_max_duration）：到点护盾消失 */
      if (o.shieldT > 0) { o.shieldT -= dt; if (o.shieldT <= 0) { o.shieldT = 0; o.shield = 0; } }
      self.updateDots(o, dt);
      if (!o.buffs || !o.buffs.length) return;
      o.buffs = o.buffs.filter(function (b) { b.left -= dt; return b.left > 0; });
    });
    this.enemies.forEach(function (e) { if (!e.dots || !e.dots.length) return; self.updateDots(e, dt); });
    this.enemies.forEach(function (e) { if (e.debuffTimer > 0) e.debuffTimer -= dt; });
  };

  /* ---------------- 阶段 / 目标 ---------------- */
  Battle.prototype.objectiveProgress = function (which) {
    var objs = this.meta.objectives || [];
    var o = objs[Math.min(which, objs.length - 1)];
    var v = 0;
    if (!o) return { cur: 0, need: 1, o: null };
    switch (o.type) {
      case 'clear': v = this.objective.kills; break;
      case 'infiltrate': v = this.objective.killsOf || this.objective.kills; break;
      case 'rescue': v = this.objective.rescued; break;
      case 'survive': v = Math.floor(this.phaseTime); break;
      case 'assault': v = this.objective.bossMax ? (this.objective.bossDmg / this.objective.bossMax) : 0; break;
      case 'score': v = this.objective.score; break;
      case 'defend': v = this.objective.waves; break;
      case 'occupy': v = this.objective.occupied || 0; break;
      case 'escort': v = this.objective.escort || 0; break;
      case 'soccer': v = this.objective.score; break;
      default: v = this.objective.kills;
    }
    var need = o.n === 'all' ? 1 : o.n;
    return { cur: v, need: need, o: o, done: v >= need };
  };
  Battle.prototype.updateObjective = function (dt) {
    /* 模式可以完全接管阶段目标判定：障碍漂航的胜负是「跑完全部赛段并抵达终点信标」，
       分数只用于评价；默认的「出怪清空即过关 / 分数达标即过关」在漂航里都是错的。 */
    if (this.modeObj && this.modeObj.managesObjective) return;
    var o = this.meta.objectives[0];
    if (o && o.type === 'survive') { /* 由 phaseTime 驱动 */ }
    if (this.inSupply) return;              // 补给阶段：不再判阶段目标
    // 官方：最后一个敌方单位被击败后即进入结算（出怪队列已空 + 场上没有存活敌人）
    /* 「出怪结束」= 队首已到底 **且** _spawnPend 里没有还没出满 n 个的条目
       （单个 spawned 指针已经不足以表达这个条件了，见 updateSpawn 的注释）。 */
    var allOut = this.spawned >= this.spawnQueue.length && !(this._spawnPend && this._spawnPend.length);
    var noneAlive = !this.enemies.some(function (e) { return !e.dead && !e.reachedEnd && !e.supply; });
    if (allOut && noneAlive && this.time > 1) {
      if (this.phase === 1) { this.completeStage(1); return; }
      this.completeStage(2); return;
    }
    var p = this.objectiveProgress(0);
    if (p.done && this.phase === 1 && !this.inRest && !this.objective.p1) { this.completeStage(1); return; }
    if (this.phase === 2) {
      var p2 = this.objectiveProgress(1);
      var pa = this.objectiveProgress(2);
      if (pa.done) { this.objective.adv = 1; }
      if (p2.done) { this.completeStage(2); return; }
    }
  };
  Battle.prototype.completeStage = function (n) {
    if (n === 1) {
      if (this.objective.p1) return;
      this.objective.p1 = 1;
      this.push({ t: 'stageClear', stage: 1 });
      // 官方：第一阶段完成后双方目标生命值全部恢复至满，并出现「补给员」
      for (var k in this.sides) { this.sides[k].life = this.sides[k].maxLife; this.sides[k].dead = false; this.sides[k].respawn = 0; }
      // 常规项目进入限时补给阶段（击倒补给员发放额外增益）；其他玩法直接进休整
      if (this.startSupply()) return;
      this.enterRest();
    } else {
      if (this.objective.p2) return;
      this.objective.p2 = 1;
      this.push({ t: 'stageClear', stage: 2 });
      this.finish(true);
    }
  };
  /* ---------------- 补给阶段（官方「常规项目」第一阶段结束后） ----------------
     官方：第一阶段完成后双方目标生命值全部恢复至满，并出现特殊的「补给员」，
     在限定时间内击倒补给员可以获得额外的增益效果；之后才进入中场休整。 */
  var SUPPLY_IDS = ['enemy_4005_musqrl', 'enemy_4006_mumole', 'enemy_4007_murino', 'enemy_4008_mucat'];
  Battle.prototype.startSupply = function () {
    if (this.inSupply || this.mode !== 'normal') return false;
    var pool = SUPPLY_IDS.filter(function (id) { return !!w.GD_ENEMIES[id]; });
    if (!pool.length || !this.routes.length) return false;
    var self = this;
    // 按目标点归属给双方各找一条路线
    this.supplyRoutes = { A: [], B: [] };
    this.routes.forEach(function (r, i) {
      var pts = r.pts || []; if (!pts.length) return;
      var end = pts[pts.length - 1].join(',');
      var side = self.goals.A[end] ? 'A' : (self.goals.B[end] ? 'B' : null);
      if (side) self.supplyRoutes[side].push(i);
    });
    if (!this.supplyRoutes.A.length && !this.supplyRoutes.B.length) return false;
    this.inSupply = true;
    this.supplyT = 26;
    this.supplyNext = 0.5;
    this.supplyGranted = 0;
    this.push({ t: 'supplyPhase', dur: this.supplyT });
    return true;
  };
  Battle.prototype.spawnSupply = function (side) {
    var pool = SUPPLY_IDS.filter(function (id) { return !!w.GD_ENEMIES[id]; });
    if (!pool.length) return;
    var rl = this.supplyRoutes[side];
    if (!rl || !rl.length) rl = this.supplyRoutes.A.length ? this.supplyRoutes.A : this.supplyRoutes.B;
    var ri = rl[Math.floor(this.rand() * rl.length)];
    var route = this.routes[ri]; if (!route || !route.pts || route.pts.length < 2) return;
    var id = pool[Math.floor(this.rand() * pool.length)];
    var lv = (w.GD_ENEMIES[id] || [])[0]; if (!lv) return;
    var e = M.makeEnemy(id, lv, { side: side, routeId: ri, flying: false });
    e.supply = true;                 // 标记：击倒后发放额外增益
    e.lifeReduce = 0;                // 补给员走到底不扣生命值
    e.atk = 0;                       // 补给员不攻击
    e.fx = route.pts[0][0]; e.fy = route.pts[0][1];
    e.x = e.fx; e.y = e.fy; e.wpIdx = 1;
    this.enemies.push(e);
    this.push({ t: 'supplySpawn', name: e.name, side: side });
  };
  Battle.prototype.enterRest = function () {
    if (this.modeObj && this.modeObj.onRest) this.modeObj.onRest();
    this.inRest = true; this.rest = 9;
    this.push({ t: 'rest', dur: this.rest });
  };
  Battle.prototype.endRest = function () {
    this.inRest = false; this.phase = 2; this.phaseTime = 0;
    this.phaseLimit = 170;
    // 全员撤退、生命恢复、再部署清零
    var self = this;
    this.ops.forEach(function (o) { o.dead = true; });
    this.ops = [];
    for (var k in this.sides) {
      var s = this.sides[k];
      s.life = s.maxLife; s.dead = false; s.respawn = 0;
      s.cost = s.maxCost;
      s.deck.forEach(function (d) { d.ready = true; d.cd = 0; d.deployedUid = 0; });
      if (s.itemSlot) { s.itemSlot.ready = true; s.itemSlot.cd = 0; s.itemSlot.used = false; }
    }
    this.push({ t: 'phase2' });
  };
  Battle.prototype.skipRest = function (side) {
    this[side === 'A' ? '_skipA' : '_skipB'] = true;
    if (this._skipA && this._skipB) this.rest = 0.01;
  };
  Battle.prototype.onPhaseTimeout = function () {
    var p = this.objectiveProgress(this.phase === 1 ? 0 : 1);
    if (!p.done) {
      for (var k in this.sides) { this.sides[k].life = 0; this.sides[k].dead = true; }
      this.push({ t: 'timeout' });
      this.finish(false);
    } else {
      this.completeStage(this.phase);
    }
  };
  Battle.prototype.finish = function (win) {
    if (this.finished) return;
    this.finished = true;
    sfx(win ? 'win' : 'lose');
    var seals = 0;
    if (this.objective.p1) seals++;
    if (this.objective.p2) seals++;
    if (this.objective.adv) seals++;
    this.result = {
      win: !!win, seals: seals, sealsMax: 3,
      stages: [!!this.objective.p1, !!this.objective.p2], adv: !!this.objective.adv,
      kills: this.objective.kills, killsOf: this.objective.killsOf,
      time: this.time, cert: (this.meta.cert || [20, 40, 60])[Math.max(0, seals - 1)],
      extra: (this.modeObj && this.modeObj.result) ? this.modeObj.result() : null
    };
    this.push({ t: 'finish', win: win, seals: seals });
  };

  /* ---------------- 请求费用 ---------------- */
  Battle.prototype.requestCost = function (side) {
    var s = this.sides[side], other = this.sides[side === 'A' ? 'B' : 'A'];
    if (s.reqCd > 0) return { ok: false, why: '费用请求冷却中' };
    if (s.cost >= s.maxCost) return { ok: false, why: '费用已达上限' };
    if (other.dead) return { ok: false, why: '协作者已丧失指挥权' };
    s.reqCd = 15;
    var give = Math.min(15, Math.max(0, Math.floor(other.cost - 10)));
    other.cost -= give; s.cost = Math.min(s.maxCost, s.cost + give);
    other.donated += give;
    if (other.stats) other.stats.donated += give;      // 乐善好施
    if (s.stats) s.stats.received += give;             // 财源广进
    this.push({ t: 'costRequest', side: side, give: give });
    return { ok: true, give: give };
  };

  Battle.prototype.setSpeed = function (v) { this.speed = v; };
  Battle.prototype.setPause = function (p) { this.paused = !!p; if (!p) this.pauseCd = 1.0; };

  /* ---------------- 二倍速「双方确认」（联机） ----------------
     任一方按下倍速只记录 wish；两边都 wish=2 时才真正进入 2×。
     单机路径不调用这里（battle-screen 保留老逻辑），行为不变。 */
  Battle.prototype.requestSpeed = function (side, v) {
    var s = this.sides[side], o = this.sides[side === 'A' ? 'B' : 'A'];
    s.wantSpeed = v || 2;
    s.speedAck = s.wantSpeed;
    if (s.wantSpeed === 2 && o.wantSpeed === 2) { this.speed = 2; return { ok: true, on: true }; }
    this.speed = 1;
    return { ok: true, on: false };
  };
  Battle.prototype.ackSpeed = function (side) {
    var o = this.sides[side === 'A' ? 'B' : 'A'];
    o.speedAck = o.wantSpeed;
    if (this.sides.A.wantSpeed === 2 && this.sides.B.wantSpeed === 2) { this.speed = 2; return true; }
    this.speed = 1;
    return false;
  };
  Battle.prototype.cancelSpeed = function (side) {
    var s = this.sides[side];
    s.wantSpeed = 1; s.speedAck = 0;
    this.speed = 1;
  };

  /** 供渲染器调用：模式专属画面层 */
  Battle.prototype.drawMode = function (ctx, R) {
    if (this.modeObj && this.modeObj.draw) this.modeObj.draw(ctx, R, this);
  };

  w.AKBattle = w.AKBattle || {};
  w.AKBattle.mulberry32 = mulberry32;
  w.AKBattle.Battle = Battle;
  w.AKBattle.walkable = walkable;
  w.AKBattle.buildable = buildable;
})(window);