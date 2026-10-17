/* ==========================================================================
   促融共竞 · 共竞里程任务 / 称号 / 赛事热度 / 选手影集（来源：PRTS 促融共竞/02）
   --------------------------------------------------------------------------
   第 115 轮（W4 难度曲线 + 任务体系线）重做：
     · 原来本文件只有称号表 + 认证表 + 热度奖励链，**没有任何任务数据**；
       共竞里程的 44 条任务是在 js/ui/manual.js 里按 CR_LEVELS 现场拼出来的。
       本轮把「任务清单」搬到这里，UI 只负责渲染与判定，避免文案/奖励在界面里漂移。
     · 官方任务表出处：raw/促融共竞_02.txt L463-760「===共竞里程任务===」
       （PRTS 原表的「任务 / 奖励 / 称号」三列），整理版见 文档/04-PRTS资料.md §E.7。
     · 只有**能判定**的任务进 list；判不出来的进 pending 并写明原因与需要的计数
       （引擎里已有的计数会点名，便于后续线接线）。
   -------------------------------------------------------------------------- */
window.CR_MISSIONS = {
  /* ---------- 称号前后缀（官方 35 组，默认仅解锁「平凡的」+「博士」） ---------- */
  titles: {
    pre: '平凡的,可能是,高大的,娇小的,木制的,金属的,源石驱动的,可加热的,炎国风,雪祀常备,龙门特供,最新发明的,想象中的,卡西米尔式,真的是,好吃的,天选的,诚邀见证,我就是,经验丰富的,呼风唤雨的,岿然不动的,看好了！,坚持住！,明白了！,不知疲倦的,四肢发达的,头脑明晰的,简直是,请勿触碰,小心,记忆中的,动人的,敬请笑纳'.split(','),
    suf: '博士,运动员,源石虫,探照灯,观众,薄荷冰激凌,雪球,甘蓝气泡水,岩壳蟹,海嗣,形象大使,售票员,问询台,救生员,颁奖嘉宾,朋友,你,舵手,领航员,赛艇大师,船长,水上传奇,建筑工,安全员,维修师,街道,村落,小镇,移动城市,守护者,最佳导师,理疗师'.split(','),
    locked: '雪祀常备,龙门特供,卡西米尔式,呼风唤雨的,岿然不动的,看好了！,坚持住！,明白了！,不知疲倦的,四肢发达的,头脑明晰的,简直是,请勿触碰,小心,记忆中的,动人的,敬请笑纳'.split(',')
  },
  /* ---------- 参赛认证（比赛结算按印章档位给，非任务奖励） ----------
     官方（文档/04 L55）：初级赛 20/40/60，高级赛 25/60/100，特级赛 25/60/100，训练赛不给。
     与 游戏/js/battle/engine.js 的 finish()：cert = meta.cert[seals-1] 对齐。 */
  certByDiff: { novice: [20, 40, 60], advanced: [25, 60, 100], expert: [25, 60, 100], train: [0, 0, 0] },
  /* ---------- 赛事热度 60 级奖励链 ---------- */
  heat: [
    '龙门币×10000','聚酸酯组×3','中级作战记录×16','凝胶×3','技巧概要·卷2×10',
    '提纯源岩×2','龙门币×10000','转质盐组×3','高级作战记录×8','聚酸酯组×3',
    '技巧概要·卷3×5','晶体电子单元×1','家具零件×200','凝胶×3','龙门币×10000',
    '转质盐组×3','中级作战记录×16','聚合凝胶×2','技巧概要·卷2×10','「助威团成员」头像×1',
    '龙门币×10000','聚酸酯组×3','高级作战记录×8','提纯源岩×2','技巧概要·卷3×5',
    '凝胶×3','家具零件×200','转质盐组×3','龙门币×10000','聚合凝胶×2',
    '中级作战记录×16','聚酸酯组×3','技巧概要·卷2×10','凝胶×3','模组数据块×1',
    '龙门币×10000','提纯源岩×2','高级作战记录×8','转质盐组×3','技巧概要·卷3×5',
    '聚酸酯组×3','家具零件×200','晶体电子单元×1','龙门币×10000','时装【一人车队】贾维×1',
    '中级作战记录×16','凝胶×3','技巧概要·卷2×10','聚合凝胶×2','龙门币×10000',
    '转质盐组×3','高级作战记录×8','聚酸酯组×3','技巧概要·卷3×5','凝胶×3',
    '提纯源岩×2','家具零件×200','转质盐组×3','龙门币×10000','聚合凝胶×2'
  ],
  /* ---------- 选手影集样式 ---------- */
  photoKinds: ['殊荣', '共竞', '齐心', '争逐', '亮相'],

  /* ==========================================================================
     共竞里程任务清单
     --------------------------------------------------------------------------
     分组按官方表的三块分栏（常规项目 / 障碍漂航 / 堡垒守御）+ 大满贯。
     judge 的两种形态：
       · { stage:'IG-1' }         —— 存档里 S.stamps['IG-1'] >= 3 枚嘉奖印章即完成；
       · { kind:'allStamps', diff } —— 该档位全部非训练赛关卡都满 3 枚印章。
         官方口径的「所有高级赛 / 所有特级赛 / 所有比赛」不含阵地足球（那是 #1 赛季的项目，
         本作作为额外可玩内容保留，它的 3 条任务仍在 list 里，但不参与大满贯判定）。
     ========================================================================== */
  groups: [
    { k: 'normal-novice', cn: '初级赛', en: 'NOVICE', project: 'normal' },
    { k: 'normal-advanced', cn: '高级赛', en: 'ADVANCED', project: 'normal' },
    { k: 'normal-expert', cn: '特级赛', en: 'EXPERT', project: 'normal' },
    { k: 'boating', cn: '障碍漂航', en: 'BOATING', project: 'boating' },
    { k: 'fortress', cn: '堡垒守御', en: 'FORTRESS', project: 'fortress' },
    /* ---- 第 116 轮（W5）：官方表里「累计型」的分组。原来这 23 条全在 pending，
       因为对局统计没有落盘（见 文档/115 §4.2）。现在 engine 已有的计数已经累计进 Store.S.stats，
       其中 15 条进入 list；剩下的 8 条（浮板落位 / 击落飞翼 / 教练身份 / 互选模式）仍留在 pending。 ---- */
    { k: 'fortress-log', cn: '守御历程', en: 'DEFENSE LOG', project: 'fortress' },
    { k: 'fusion-log', cn: '促融历程', en: 'FUSION LOG', project: 'normal' },
    { k: 'glimpse', cn: '赛场一瞥', en: 'A GLIMPSE', project: 'normal' },
    { k: 'newstar', cn: '共竞新星', en: 'RISING STAR', project: null },
    { k: 'grand', cn: '大满贯', en: 'GRAND SLAM', project: null }
  ],
  list: [
    /* ---- 常规项目 · 初级赛：14 条，各 参赛认证-S2×15（raw L473-528） ---- */
    { id: 'IG-1', group: 'normal-novice', stage: 'IG-1', reward: 15 },
    { id: 'IG-2', group: 'normal-novice', stage: 'IG-2', reward: 15 },
    { id: 'IG-3', group: 'normal-novice', stage: 'IG-3', reward: 15 },
    { id: 'IG-4', group: 'normal-novice', stage: 'IG-4', reward: 15 },
    { id: 'IG-5', group: 'normal-novice', stage: 'IG-5', reward: 15 },
    { id: 'IG-6', group: 'normal-novice', stage: 'IG-6', reward: 15 },
    { id: 'IG-7', group: 'normal-novice', stage: 'IG-7', reward: 15 },
    { id: 'IG-8', group: 'normal-novice', stage: 'IG-8', reward: 15 },
    { id: 'IG-9', group: 'normal-novice', stage: 'IG-9', reward: 15 },
    { id: 'IG-10', group: 'normal-novice', stage: 'IG-10', reward: 15 },
    { id: 'IG-11', group: 'normal-novice', stage: 'IG-11', reward: 15 },
    { id: 'IG-12', group: 'normal-novice', stage: 'IG-12', reward: 15 },
    { id: 'IG-13', group: 'normal-novice', stage: 'IG-13', reward: 15 },
    { id: 'IG-14', group: 'normal-novice', stage: 'IG-14', reward: 15 },
    /* ---- 常规项目 · 高级赛：14 条，各 ×25（raw L530-585） ---- */
    { id: 'IG-EX-1', group: 'normal-advanced', stage: 'IG-EX-1', reward: 25 },
    { id: 'IG-EX-2', group: 'normal-advanced', stage: 'IG-EX-2', reward: 25 },
    { id: 'IG-EX-3', group: 'normal-advanced', stage: 'IG-EX-3', reward: 25 },
    { id: 'IG-EX-4', group: 'normal-advanced', stage: 'IG-EX-4', reward: 25 },
    { id: 'IG-EX-5', group: 'normal-advanced', stage: 'IG-EX-5', reward: 25 },
    { id: 'IG-EX-6', group: 'normal-advanced', stage: 'IG-EX-6', reward: 25 },
    { id: 'IG-EX-7', group: 'normal-advanced', stage: 'IG-EX-7', reward: 25 },
    { id: 'IG-EX-8', group: 'normal-advanced', stage: 'IG-EX-8', reward: 25 },
    { id: 'IG-EX-9', group: 'normal-advanced', stage: 'IG-EX-9', reward: 25 },
    { id: 'IG-EX-10', group: 'normal-advanced', stage: 'IG-EX-10', reward: 25 },
    { id: 'IG-EX-11', group: 'normal-advanced', stage: 'IG-EX-11', reward: 25 },
    { id: 'IG-EX-12', group: 'normal-advanced', stage: 'IG-EX-12', reward: 25 },
    { id: 'IG-EX-13', group: 'normal-advanced', stage: 'IG-EX-13', reward: 25 },
    { id: 'IG-EX-14', group: 'normal-advanced', stage: 'IG-EX-14', reward: 25 },
    /* ---- 常规项目 · 特级赛：3 条，各 ×40（raw L587-598） ---- */
    { id: 'IG-S-1', group: 'normal-expert', stage: 'IG-S-1', reward: 40 },
    { id: 'IG-S-2', group: 'normal-expert', stage: 'IG-S-2', reward: 40 },
    { id: 'IG-S-3', group: 'normal-expert', stage: 'IG-S-3', reward: 40 },
    /* ---- 障碍漂航：IG-OR-1 ×15 / IG-OR-2 ×25 / IG-S-4 ×40（raw L600-615） ---- */
    { id: 'IG-OR-1', group: 'boating', stage: 'IG-OR-1', reward: 15 },
    { id: 'IG-OR-2', group: 'boating', stage: 'IG-OR-2', reward: 25 },
    { id: 'IG-S-4', group: 'boating', stage: 'IG-S-4', reward: 40 },
    /* ---- 堡垒守御：初级 3 条 ×15 / 高级 3 条 ×25 / 特级 IG-S-5 ×40（raw L634-669） ---- */
    { id: 'IG-DF-1', group: 'fortress', stage: 'IG-DF-1', reward: 15 },
    { id: 'IG-DF-2', group: 'fortress', stage: 'IG-DF-2', reward: 15 },
    { id: 'IG-DF-3', group: 'fortress', stage: 'IG-DF-3', reward: 15 },
    { id: 'IG-DF-4', group: 'fortress', stage: 'IG-DF-4', reward: 25 },
    { id: 'IG-DF-5', group: 'fortress', stage: 'IG-DF-5', reward: 25 },
    { id: 'IG-DF-6', group: 'fortress', stage: 'IG-DF-6', reward: 25 },
    { id: 'IG-S-5', group: 'fortress', stage: 'IG-S-5', reward: 40 },
    /* ---- 守御历程（raw L671-682）：堡垒守御累计抵御波次，×15 / ×25 / ×40 ----
       判定：Store.S.stats.waves（结算时由 result.js 从「坚守 X / Y 波」累计） */
    { id: 'wave-10', group: 'fortress-log', text: '所有堡垒守御比赛累计抵御 10 个波次（不含训练赛）', reward: 15,
      judge: { kind: 'total', field: 'waves', need: 10, unit: '波次' } },
    { id: 'wave-20', group: 'fortress-log', text: '所有堡垒守御比赛累计抵御 20 个波次（不含训练赛）', reward: 25,
      judge: { kind: 'total', field: 'waves', need: 20, unit: '波次' } },
    { id: 'wave-50', group: 'fortress-log', text: '所有堡垒守御比赛累计抵御 50 个波次（不含训练赛）', reward: 40,
      judge: { kind: 'total', field: 'waves', need: 50, unit: '波次' } },
    /* ---- 促融历程 · 近战 / 远程专长（raw L701-760）：engine 的 sides[k].stats 已在算，本轮落盘 ---- */
    { id: 'melee-20000', group: 'fusion-log', text: '累计使用近战干员造成 20000 点伤害（不含训练赛）', reward: 25,
      judge: { kind: 'total', field: 'dmgMelee', need: 20000, unit: '点伤害' } },
    { id: 'melee-100000', group: 'fusion-log', text: '累计使用近战干员造成 100000 点伤害（不含训练赛）', reward: 40,
      judge: { kind: 'total', field: 'dmgMelee', need: 100000, unit: '点伤害' } },
    { id: 'ranged-20000', group: 'fusion-log', text: '累计使用远程干员造成 20000 点伤害（不含训练赛）', reward: 25,
      judge: { kind: 'total', field: 'dmgRanged', need: 20000, unit: '点伤害' } },
    { id: 'ranged-100000', group: 'fusion-log', text: '累计使用远程干员造成 100000 点伤害（不含训练赛）', reward: 40,
      judge: { kind: 'total', field: 'dmgRanged', need: 100000, unit: '点伤害' } },
    /* ---- 赛场一瞥（raw L712）：技力释放 / 承伤 / 治疗 / 部署，各 ×25 ---- */
    { id: 'skill-100', group: 'glimpse', text: '干员累计发动技能超过 100 次（不含训练赛）', reward: 25,
      judge: { kind: 'total', field: 'skillUses', need: 100, unit: '次' } },
    { id: 'taken-50000', group: 'glimpse', text: '干员累计承受超过 50000 点伤害（不含训练赛）', reward: 25,
      judge: { kind: 'total', field: 'taken', need: 50000, unit: '点伤害' } },
    { id: 'healed-50000', group: 'glimpse', text: '干员累计治疗 50000 点（不含训练赛）', reward: 25,
      judge: { kind: 'total', field: 'healed', need: 50000, unit: '点治疗' } },
    { id: 'deploy-100', group: 'glimpse', text: '累计部署 100 次干员（不含训练赛）', reward: 25,
      judge: { kind: 'total', field: 'deploys', need: 100, unit: '次部署' } },
    /* ---- 共竞新星（raw L713）：捐献 / 影集 / 点赞 ----
       影集与点赞原来「全工程零写入」，本轮由 result.js（出影集）与影集页的点赞按钮（写入 S.likes）接上。 */
    { id: 'donate-100', group: 'newstar', text: '累计捐献 100 点费用', reward: 25,
      judge: { kind: 'total', field: 'donated', need: 100, unit: '点费用' } },
    { id: 'photos-20', group: 'newstar', text: '累计获得 20 张选手影集', reward: 25,
      judge: { kind: 'photos', need: 20, unit: '张合影' } },
    { id: 'likes-10', group: 'newstar', text: '累计获得 10 个赞', reward: 25,
      judge: { kind: 'likes', need: 10, unit: '个赞' } },
    /* ---- 堡垒守御特级赛的附加任务（raw L667）----
       官方原文是「在 IG-S-5 中，试炼丰碑伤害达到 1000 点」（单场）。modes.js 只把丰碑伤害写进结算文案，
       所以 result.js 按文案取「单场最大值」存 stats.monumentBest。［近似］：本作按「最高单场」判定，
       不校验是否发生在 IG-S-5 这一张图上（全工程只有 IG-S-5 有试炼丰碑，等于等价）。 */
    { id: 'monument-1000', group: 'fortress-log', text: '在 IG-S-5 中，试炼丰碑伤害达到 1000 点', reward: 40,
      judge: { kind: 'total', field: 'monumentBest', need: 1000, unit: '点伤害' } },
    /* ---- 大满贯（raw L684-699）：各 ×40 ---- */
    { id: 'grand-advanced', group: 'grand', text: '以 3 枚嘉奖印章完成所有高级赛', reward: 40,
      judge: { kind: 'allStamps', diff: 'advanced' } },
    { id: 'grand-expert', group: 'grand', text: '以 3 枚嘉奖印章完成所有特级赛', reward: 40,
      judge: { kind: 'allStamps', diff: 'expert' } },
    { id: 'grand-all', group: 'grand', text: '以 3 枚嘉奖印章完成所有比赛（不含训练赛）', reward: 40,
      judge: { kind: 'allStamps', diff: 'all' } },
    /* ---- 阵地足球（#1 赛季项目，本作作为额外可玩内容保留）：3 条，奖励按同档位 —— */
    { id: 'FT-1', group: 'soccer', stage: 'FT-1', reward: 15 },
    { id: 'FT-2', group: 'soccer', stage: 'FT-2', reward: 25 },
    { id: 'FT-S', group: 'soccer', stage: 'FT-S', reward: 40 }
  ],
  /* 阵地足球分组不在官方 #2 任务表里，单独给一个分组头（UI 仍要能显示它） */
  extraGroups: [
    { k: 'soccer', cn: '阵地足球（#1 保留）', en: 'SOCCER', project: 'soccer' }
  ],
  /* ==========================================================================
     官方表里有、但本作**判不出来**的任务：不进 list，只在这里留档。
     reason 写清「缺哪个计数 / 哪个线能接」。这些任务的奖励在官方表里都给了，
     但既然判定不了，就不该在界面上假装可领奖。
     ========================================================================== */
  pending: [
    /* ---- 第 116 轮（W5）后仍未接上的 8 条 ----
       这一轮已经把 engine 里已有的单局计数（伤害/技能/承伤/治疗/部署/捐献）与结算文案里的
       「坚守波次 / 试炼丰碑伤害」累计进 Store.S.stats，并把影集与点赞接通，于是原来 23 条 pending
       里有 15 条变成可判定（进了上面的 list）。剩下的 8 条缺的是**别的线的数据源**，逐条写清： */
    /* 漂航历程（raw L617-632）：浮板落位次数 / 单场击落飞翼数 —— 都在 js/battle/modes.js 里才能加 */
    { group: '漂航历程', text: '累计部署任意浮板 15 次（不含训练赛）', reward: 15,
      reason: '缺计数「基础浮板手牌落位次数」：落位点在 js/battle/modes.js 的 deployFloat 分支（本线不得改 js/battle/**），' +
              '落盘侧（result.js 的 commit 与 Store.S.stats）本线已经就绪，只要 modes.js 往 sides[k].stats 加一个 floatDeploys 即可。' },
    { group: '漂航历程', text: '累计部署任意浮板 30 次（不含训练赛）', reward: 15,
      reason: '同上，共用同一个计数器。' },
    { group: '漂航历程', text: '一次障碍漂航比赛中击败红宝石飞翼/蓝宝石飞翼/钻石飞翼 3 次', reward: 25,
      reason: '缺计数「单场漂航击落飞翼数」：js/battle/modes.js 的 onKill 里 /飞翼/ 分支已在加分，但没做单场计数，' +
              '也没写进 b.result（结算文案里只有得分/赛段/耐久）。同一处加一个 wingKills 即可，仍属 js/battle/** 线。' },
    { group: '漂航历程', text: '一次障碍漂航比赛中击败红宝石飞翼/蓝宝石飞翼/钻石飞翼 7 次', reward: 40,
      reason: '同上，共用同一个单场计数。' },
    /* 促融历程·指引 / 反转（raw L701-760）：参赛身份与互选模式在房间/匹配侧，不在战斗侧 */
    { group: '促融历程·指引', text: '以教练身份完成 3 次比赛', reward: 25,
      reason: '缺数据源「本场参赛身份（教练/学员/常规）」：属于 js/ui/match.js / js/core/net.js 的房间身份，' +
              '存档里也没有对应字段（本线只加了累计统计，没加身份）。' },
    { group: '促融历程·指引', text: '以教练身份完成 6 次比赛', reward: 40,
      reason: '同上。' },
    { group: '促融历程·反转', text: '以互选模式完成 3 次比赛', reward: 25,
      reason: '缺数据源「本场是否互选模式」：属于 js/ui/room.js 的开关状态，结算时没有带过来。' },
    { group: '促融历程·反转', text: '以互选模式完成 6 次比赛', reward: 40,
      reason: '同上。' }
  ]
};
