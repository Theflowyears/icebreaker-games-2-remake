/* ==========================================================================
   促融共竞 · 比赛风格（Play Style）与携带物
   数值来源：PRTS.wiki 促融共竞「项目规则书」+ #2 新增【控制】
   ========================================================================== */
window.CR = window.CR || {};
window.CR.styles = [
  {
    key: 'basic', cn: '基础', en: 'BASIC', color: '#8a5cd6', icon: 'buff_icon_basic',
    pros: ['我方干员的攻击力 +10%'],
    cons: [],
    eff: { atk: 0.10 },
    item: { key: 'cheer', cn: '赛场啦啦队', en: 'CHEER SQUAD', deploy: true,
      desc: '部署后一段时间内，双方干员的攻击力 +20%',
      apply: { atkToBoth: 0.20, duration: 25 } }
  },
  {
    key: 'anchoring', cn: '驻场', en: 'ANCHORING', color: '#3f7fd6', icon: 'buff_icon_anchoring',
    pros: ['我方干员在场时攻击力与最大生命值逐渐提升，最多 +60%'],
    cons: ['我方干员再部署时间增加 15%'],
    eff: { rampMax: 0.60, rampTime: 30, redeployMul: 1.15 },
    item: { key: 'gear', cn: '护具分发员', en: 'GEAR DISTRIBUTOR', deploy: true,
      desc: '部署后一段时间内，为在场的双方干员提供 6000 屏障',
      apply: { shieldToBoth: 6000, duration: 20 } }
  },
  {
    key: 'roaming', cn: '游走', en: 'ROAMING', color: '#3fa86b', icon: 'buff_icon_roaming',
    pros: ['我方干员再部署时间减少 20%', '我方干员初始技力提升 10'],
    cons: ['我方干员可部署人数减少 1'],
    eff: { redeployMul: 0.80, initSp: 10, deployLimitDelta: -1 },
    item: { key: 'firework', cn: '混乱烟花箱', en: 'CHAOS FIREWORKS', deploy: true,
      desc: '部署后对所有敌人造成伤害，并减少再部署中双方干员的再部署时间至 0',
      apply: { aoeDamage: 1200, resetRedeploy: true, duration: 0 } }
  },
  {
    key: 'offensive', cn: '攻坚', en: 'OFFENSIVE', color: '#d64545', icon: 'buff_icon_offensive',
    pros: ['我方干员攻击速度 +20', '造成伤害有 10% 概率回复 1 技力'],
    cons: ['我方干员受到伤害增加 20%'],
    eff: { aspd: 20, spOnHitChance: 0.10, spOnHit: 1, dmgTakenMul: 1.20 },
    item: { key: 'drink', cn: '猛兽能量饮料', en: 'BEAST ENERGY DRINK', deploy: true,
      desc: '部署后一段时间内，大幅增加双方干员的攻速，但使防御力和法术抗性减少至 0',
      apply: { aspdToBoth: 60, defResToZero: true, duration: 20 } }
  },
  {
    key: 'supportive', cn: '支援', en: 'SUPPORTIVE', color: '#9ec93a', icon: 'buff_icon_supportive',
    pros: ['我方干员治疗效果提升 40%', '我方干员攻击范围内的所有干员每秒技力额外回复 1（不叠加）'],
    cons: ['我方干员造成伤害降低 10%'],
    eff: { heal: 0.40, rangeSpPerSec: 1, dmgDealtMul: 0.90 },
    item: { key: 'soda', cn: '喷射汽水机', en: 'SODA JET', deploy: true,
      desc: '部署后一段时间内，不断喷出汽水瓶砸到随机双方干员，使其获得 +3 技力',
      apply: { spToRandom: 3, interval: 3, duration: 24 } }
  },
  {
    key: 'disabling', cn: '控制', en: 'DISABLING', color: '#e0a020', icon: 'buff_icon_disabling',
    pros: ['我方干员攻击范围内的敌人受到的一次性晕眩、寒冷、冻结等异常效果影响时间提高 150%'],
    cons: ['对于不处于晕眩、寒冷、冻结等异常状态下的敌人造成伤害降低 15%'],
    eff: { debuffDur: 1.50, dmgVsNormalMul: 0.85 },
    item: { key: 'mirror', cn: '迷幻反射镜', en: 'PSYCHEDELIC MIRROR', deploy: true,
      desc: '部署后一段时间内，全场处于异常状态下的敌人受到的物理和法术伤害提升 40%，且每隔 10 秒使攻击范围内的所有敌人晕眩 5 秒',
      apply: { debuffedDmgTaken: 0.40, stunInterval: 10, stunDur: 5, duration: 30 } }
  }
];
window.CR.styleByKey = function (k) {
  var l = window.CR.styles; for (var i = 0; i < l.length; i++) if (l[i].key === k) return l[i];
  return l[0];
};
