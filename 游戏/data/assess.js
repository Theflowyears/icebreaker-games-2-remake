/* ==========================================================================
   促融共竞 · 战后评价一览
   来源：PRTS.wiki「罗德岛促融共竞」→「互动与作战限制 → 比赛结束后 → 战后评价一览」
         （原文快照：促融共竞复刻/_临时/prts_cuorong_raw.txt）
   proj：支持的项目（null = 全部项目）；cond 为达成条件的原文
   判定逻辑在 js/battle/engine.js 的 ASSESS_CHECKS 里按 id 实现
   ========================================================================== */
window.CR_ASSESS = [
  { id: 'melee',    cn: '快刀斩麻！',       proj: null,                 cond: '你的近战单位累计造成不少于 100000 伤害' },
  { id: 'ranged',   cn: '箭无空发！',       proj: null,                 cond: '你的远程单位累计造成不少于 100000 伤害' },
  { id: 'tank',     cn: '坚如磐石！',       proj: ['normal', 'fortress'], cond: '你的单位累计承受不少于 5000 伤害' },
  { id: 'heal',     cn: '妙手回春！',       proj: null,                 cond: '你的单位累计造成不少于 5000 的治疗量' },
  { id: 'cls_pioneer', cn: '术有专攻-先锋！', proj: null,               cond: '部署过至少 5 名不同的你的先锋干员' },
  { id: 'cls_support', cn: '术有专攻-辅助！', proj: null,               cond: '部署过至少 5 名不同的你的辅助干员' },
  { id: 'cls_medic',   cn: '术有专攻-医疗！', proj: null,               cond: '部署过至少 5 名不同的你的医疗干员' },
  { id: 'cls_caster',  cn: '术有专攻-术师！', proj: null,               cond: '部署过至少 5 名不同的你的术师干员' },
  { id: 'cls_warrior', cn: '术有专攻-近卫！', proj: ['normal'],         cond: '部署过至少 5 名不同的你的近卫干员' },
  { id: 'cls_tank',    cn: '术有专攻-重装！', proj: ['normal'],         cond: '部署过至少 5 名不同的你的重装干员' },
  { id: 'cls_sniper',  cn: '术有专攻-狙击！', proj: ['normal'],         cond: '部署过至少 5 名不同的你的狙击干员' },
  { id: 'cls_special', cn: '术有专攻-特种！', proj: ['normal'],         cond: '部署过至少 5 名不同的你的特种干员' },
  { id: 'deploy',   cn: '兴兵动众！',       proj: null,                 cond: '部署干员不少于 10 次' },
  { id: 'skill',    cn: '疾风骤雨！',       proj: null,                 cond: '开启技能不少于 20 次' },
  { id: 'give',     cn: '乐善好施！',       proj: null,                 cond: '给予你的协作者不少于 30 部署费用' },
  { id: 'take',     cn: '财源广进！',       proj: null,                 cond: '从你的协作者获得不少于 99 部署费用' },
  { id: 'flawless', cn: '无懈可击！',       proj: null,                 cond: '你没有损失过目标生命值' },
  { id: 'turn',     cn: '力挽狂澜！',       proj: ['normal', 'fortress'], cond: '你的协作者丧失指挥权 2 次或以上时，完成赛事且你提供 7500 贡献分数' },
  { id: 'shooter',  cn: '黄金射手！',       proj: ['soccer'],           cond: '你的得分不少于 3 分' },
  { id: 'keeper',   cn: '黄金门卫！',       proj: ['soccer'],           cond: '你的守门员拦截足球不少于 3 次' }
];
