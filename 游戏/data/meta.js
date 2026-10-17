/* ==========================================================================
   促融共竞 #2 · 活动元数据（来源：PRTS.wiki 促融共竞/02、促融共竞、活动公告）
   ========================================================================== */
window.CR = window.CR || {};
window.CR.meta = {
  name: '促融共竞',
  season: 2,
  sub: 'RHODES ISLAND ICEBREAKER GAMES #2',
  subCn: '罗德岛促融共竞 #2',
  start: '2025-10-21 16:00',
  end: '2025-11-11 03:59',
  shopEnd: '2025-11-14 03:59',
  unlock: '通关主线关卡 3-8',
  day7: '2025-10-28 04:00',
  token: '参赛认证-S2',
  badge: '嘉奖印章',
  guide: '比赛风格指南',
  reward: { skin: '【啸风系列 - 一人车队 - 贾维】', avatar: '助威团成员头像' },
  musics: [
    { name: '罗德行进曲', style: '旧曲', netease: '2683364318' },
    { name: 'Against the Rising Tide', style: '—', netease: '2757219978' }
  ],
  /* 难度（3 种项目 × 3 种难度；本作含 #1 的阵地足球） */
  diffs: [
    { key: 'novice',   cn: '初级赛', color: '#2fb6c6', unlock: null },
    { key: 'advanced', cn: '高级赛', color: '#c5893c', unlock: '初级赛合计获得 9 枚嘉奖印章' },
    { key: 'expert',   cn: '特级赛', color: '#a81f34', unlock: '高级赛合计获得 18 枚嘉奖印章' }
  ],
  /* 项目 */
  projects: [
    { key: 'normal',   cn: '常规项目', en: 'COMBAT DRILL',        desc: '如同一般防御作战的技巧型项目。玩家需和协作者各自保护自己的目标点及共同的目标点，核心目标是完成该比赛提供的阶段目标。' },
    { key: 'soccer',   cn: '阵地足球', en: 'STRONGHOLD SOCCER',   desc: '在一般足球的基础上增加了些许作战元素的娱乐型项目。玩家需和协作者一同防守敌方射球，将足球送入敌方的球门。' },
    { key: 'fortress', cn: '堡垒守御', en: 'FORTRESS DEFENSE',    desc: '强化坚守能力的镇守型项目。玩家需和协作者各自保护自己的目标点，并一同抵御若干波敌方选手的攻势。' },
    { key: 'boating',  cn: '障碍漂航', en: 'OBSTACLE ROWING',     desc: '强化协作及实时决策的运动型项目。为漂流艇冲上马力，击败登艇的对手，跨越重重障碍，冲向终点。' }
  ],
  /* 目标类型（PRTS 项目规则书原文表） */
  objectiveTypes: {
    survive:  { cn: '生存', unit: '秒' },
    rescue:   { cn: '营救', unit: '个' },
    clear:    { cn: '清除', unit: '个' },
    infiltrate:{cn: '渗透', unit: '个' },
    assault:  { cn: '突击', unit: '总生命值量' },
    occupy:   { cn: '占垒', unit: '个' },
    escort:   { cn: '护送', unit: '格' },
    soccer:   { cn: '足球', unit: '净胜球' },
    defend:   { cn: '防守', unit: '波次' },
    score:    { cn: '分数', unit: '分' }
  },
  /* 参赛身份 */
  identities: [
    { key: 'normal', cn: '常规选手', desc: '表示自己将以通常状态出场。可以与其他常规选手匹配。', locked: false },
    { key: 'coach',  cn: '教练',     desc: '表示自己将以"帮助协作者"的身份出场。将仅匹配以"学员"身份出场的玩家。', locked: true, unlock: '在【高级赛】的任意 4 个关卡（不限项目）以 3 枚嘉奖印章评价完赛后解锁' },
    { key: 'student',cn: '学员',     desc: '表示自己将以"需要帮助"的身份出场。将仅匹配以"教练"身份出场的玩家。使用学员身份时，可以无视解锁状态启用【互选模式】。', locked: false }
  ],
  /* 场次规则常量 */
  rule: {
    sealMax: 3,              // 每场最多 3 枚嘉奖印章
    sealP1: 1, sealP2: 1, sealAdv: 1,
    deathRespawnWait: 30,    // 目标生命归零后另一方坚守 30s 复活
    costRequestCd: 15, costRequestMin: 0, costRequestMax: 15,
    rosterMin: 20, highMax: 10, lowMax: 20, rosterMax: 30,
    lineupMin: 6, lineupMax: 10,
    guidePerSeals: 10,       // 每累计 10 枚嘉奖印章得 1 个比赛风格指南
    mutualUnlockSeals: 18,   // 高级赛累计 18 枚解锁互选模式
    coachUnlockStages: 4,
    fortressWaves: 7,        // 堡垒守御 7 波，第 8 波试炼丰碑
    fortressRestHeal: 3      // 休整阶段目标生命 +3
  }
};
