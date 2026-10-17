/* ==========================================================================
   促融共竞 #2 · 复刻  core/store.js
   本地存档：编队 / 比赛风格 / 嘉奖印章 / 手册 / 称号 / 影集
   ========================================================================== */
(function (w) {
  'use strict';
  var KEY = 'cuorong_v2';

  function def() {
    return {
      ver: 2,
      cert: 0,                 // 嘉奖印章
      heat: { level: 1, exp: 0 },
      // 三个玩法各自的编队（官方：常规队 / 足球队 / 堡垒队）
      squads: {
        normal:   { high: [], low: [] },
        soccer:   { high: [], low: [] },
        fortress: { high: [], low: [] }
      },
      styles: { normal: 'basic', soccer: 'basic', fortress: 'basic' },   // 各项目当前比赛风格
      unlockedStyles: ['basic'],
      lineups: { normal: [], soccer: [], fortress: [] },                 // 上场阵容（含技能/模组选择）
      clears: {},              // stageId -> {stars, mode, best, first}
      stamps: {},              // stageId -> 嘉奖印章数
      mission: {},             // 共鸣里程任务 id -> 状态
      titles: { pre: ['平凡的'], suf: ['博士'], selPre: 0, selSuf: 0 },
      photos: [],              // 选手影集（第 116 轮起由 result.js 的 commit() 写入）
      likes: {},               // 合影获赞：photoId -> 赞数（第 116 轮起由影集页的点赞按钮写入）
      /* 统计：前三个是全站读数，后面的是**官方共竞里程「累计型」任务**要用的累计值。
         第 116 轮（W5）把它们从「单局 engine 统计」落盘到存档：dmgMelee/dmgRanged/skillUses/
         taken/healed/deploys/donated 来自 b.sides[k].stats（胜负双方的引擎统计，见 result.js commit），
         waves(累计抵御波次)/monumentDmg(试炼丰碑伤害) 来自 b.result.extra 的结算文案。 */
      stats: {
        matches: 0, wins: 0, kills: 0,
        dmgMelee: 0, dmgRanged: 0, skillUses: 0, taken: 0, healed: 0, deploys: 0, donated: 0,
        waves: 0, monumentDmg: 0, monumentBest: 0
      },
      settings: { sfx: true, bgm: false, speed: 1, autoPause: true, marker: true, grid: false }
    };
  }

  var S = (function () {
    try {
      var j = JSON.parse(localStorage.getItem(KEY));
      if (!j) return def();
      var d = def();
      // 浅合并 + 深合并两层
      for (var k in j) {
        if (j[k] && typeof j[k] === 'object' && !Array.isArray(j[k]) && d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) {
          for (var k2 in j[k]) d[k][k2] = j[k][k2];
        } else d[k] = j[k];
      }
      /* 归一化：老存档里 titles 可能是数字/缺字段，直接合并会让 manual.js 的 titles.pre.indexOf 崩掉 */
      var tt = (d.titles && typeof d.titles === 'object') ? d.titles : {};
      if (!Array.isArray(tt.pre) || !tt.pre.length) tt.pre = ['平凡的'];
      if (!Array.isArray(tt.suf) || !tt.suf.length) tt.suf = ['博士'];
      tt.selPre = Math.max(0, Math.min(tt.pre.length - 1, Number(tt.selPre) || 0));
      tt.selSuf = Math.max(0, Math.min(tt.suf.length - 1, Number(tt.selSuf) || 0));
      d.titles = tt;
      /* 归一化：老存档没有 photos / likes / 累计统计字段（第 116 轮新增），补默认值，
         否则 missions.js 的「累计型」任务判定与影集页会在 undefined 上取长度。 */
      if (!Array.isArray(d.photos)) d.photos = [];
      if (!d.likes || typeof d.likes !== 'object' || Array.isArray(d.likes)) d.likes = {};
      var ds = (d.stats && typeof d.stats === 'object') ? d.stats : {};
      ['matches','wins','kills','dmgMelee','dmgRanged','skillUses','taken','healed','deploys','donated','waves','monumentDmg','monumentBest']
        .forEach(function (k) { ds[k] = Number(ds[k]) || 0; });
      d.stats = ds;
      return d;
    } catch (e) { return def(); }
  })();

  var saveT = 0;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { console.warn('save failed', e); }
    }, 120);
  }
  function reset() { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); }

  w.Store = { S: S, save: save, reset: reset, def: def };
})(window);
