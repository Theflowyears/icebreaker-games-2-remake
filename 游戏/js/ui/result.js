/* ==========================================================================
   促融共竞 · 战斗结算（MATCH COMPLETE）+ 比赛结束（MATCH RESULT）
   --------------------------------------------------------------------------
   第 113 轮（W3 · 本轮）：两页由「散落绝对定位」重排为「网格分区 + 分隔线 + 统一对齐」。
     · 左栏 0–900px    该场上场干员官方立绘 + 暗色渐变 + 关卡水印 + 台词框
     · 右栏 940–1880px 自上而下 8 段，**同一左边界 / 同一宽度 / 同一 gap**：
         标题（关卡名 + MATCH COMPLETE + 难度胶囊 + 3 枚嘉奖印章）
         → 作战目标条 → STAGE 1 / 2 达成卡 → 参赛奖励
         → 赛事热度（等级 + 经验条 + 读数）→ 战后评价（我方 / 协作者两列）
         → 本场数据（击倒 / 精英 / 用时 / 印章 四格）→ 右下「下一步」
     · 底图换掉 assets/banner02.jpg（那张自带活动日期文字，压在暗底上像没做完的图）：
         整屏纸底    assets/ui/endfield/ef-paper-base.jpg
                     （终末地官网节段底图：纸 + 等高线，整张图**无任何文字**，只是纸感）
         右栏纸面    assets/ui/endfield/ef-paper-band.jpg
                     （同一套官方「纸 + 等高线」横幅；底子接近纯白，右栏正文压在上面 ≥4.5:1）
         无立绘兜底  assets/ui/endfield/ef-dark-base.jpg（官方暗色底图，铺满且不压字）
   数据来源**不动**：CR.lastResult / CR.lastBattleMeta / CR.diffInfo / CR.prep.lineup /
                     CR.heatNeed / Store.S.heat / CR.me / CR.mate。
   版式全部落在 css/endfield.css 末尾「第 113 轮」小节里（.w3r-*），本文件只出结构。
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, clear = w.K.clear, CR = w.CR, C = w.UICommon;

  /* 本轮官方底图（三张都来自工程里已有的官方素材，见文件头注释） */
  var BG_PAPER_BASE = 'assets/ui/endfield/ef-paper-base.jpg';
  var BG_PAPER_BAND = 'assets/ui/endfield/ef-paper-band.jpg';
  var BG_DARK = 'assets/ui/endfield/ef-dark-base.jpg';

  function build() {
    var el = h('div');
    var host = h('div', { style: 'position:absolute;inset:0' });
    el.appendChild(host);
    var step = 1;

    function render() {
      clear(host);
      if (step === 1) renderSettle(); else renderRank();
    }

    /* ---------------- 结算页（MATCH COMPLETE） ---------------- */
    function renderSettle() {
      var r = CR.lastResult || { seals: 1, stages: [true, false], cert: 20, kills: 0, adv: false };
      var meta = CR.lastBattleMeta || w.CR_LEVEL_BY_ID[CR.room.stageId] || (w.CR_LEVELS || [])[0];
      var dl = CR.diffInfo(meta.diff);
      // 随机抽一名上场干员的立绘（官方结算左侧整屏立绘）
      var lineup = (CR.prep && CR.prep.lineup && CR.prep.lineup.length) ? CR.prep.lineup
        : (CR.lineupsForBattle ? (CR.lineupsForBattle().A || []).map(function (x) { return x.charId; }) : []);
      if (!lineup.length) {
        var pool = (w.GD_OPS || []).filter(function (o) { return o.rar >= 5; });
        lineup = pool.slice(0, 60).map(function (o) { return o.id; });
      }
      var pickId = lineup[Math.floor(Math.random() * lineup.length)];
      var pickOp = CR.opById(pickId) || CR.opByName(pickId);
      var artUrl = pickOp ? w.K.opArt(pickOp.name) : BG_DARK;

      /* ① 整屏纸底：官方「纸 + 等高线」节段底图（不再是 banner02.jpg） */
      host.appendChild(h('div.w3r-bg', { 'aria-hidden': 'true' },
        h('div.w3r-bg-img', { 'aria-hidden': 'true', style: 'background-image:url(' + BG_PAPER_BASE + ')' })));

      /* ② 左栏 0–900：立绘 + 暗色渐变 + 水印 + 台词框 */
      var left = h('div.w3r-left');
      left.appendChild(h('div.w3r-art', { style: 'background-image:url(' + artUrl + ')' }));
      left.appendChild(h('div.w3r-scrim', { 'aria-hidden': 'true' }));
      left.appendChild(h('div.watermark.w3r-wm', { 'aria-hidden': 'true' }, '比赛结束'));
      if (pickOp) {
        left.appendChild(h('div.w3r-quote',
          h('b', '干员 · ' + pickOp.name),
          h('div.w3r-qt', (pickOp.trait ? pickOp.trait + '　' : '') +
            (r.seals >= 2 ? '打得好，博士！我们守住了各自的目标点。' : '下一场一定能做得更好。'))));
      }
      host.appendChild(left);

      /* ③ 左右分栏的界线：1px 墨线（层级靠线，不靠阴影） */
      host.appendChild(h('div.w3r-rule', { 'aria-hidden': 'true' }));

      /* ④ 右栏 940–1880：一个 flex 列，gap 一致 → 所有块同左边界、同宽、等间距 */
      var right = h('div.w3r-right');
      right.appendChild(h('div.w3r-paper', { 'aria-hidden': 'true', style: 'background-image:url(' + BG_PAPER_BAND + ')' }));

      /* 4.1 标题区 */
      right.appendChild(h('div.resultHead.w3r-head',
        h('div.w3r-head-l',
          h('div.rh-name', meta.name),
          h('div.rh-en', 'MATCH COMPLETE　/　' + meta.id)),
        h('div.w3r-head-r',
          h('div.rh-league', h('span.league', dl.cn)),
          h('div.seals', [0, 1, 2].map(function (i) { return h('div.seal' + (r.seals > i ? '.on' : '')); })))));

      /* 4.2 作战目标条（官方「击倒目标」条；meta.objectives 缺项时兜底，别整屏白） */
      var o0 = (meta.objectives && meta.objectives[0]) || { text: '完成作战目标', cn: '' };
      right.appendChild(h('div.resultBar.w3r-bar',
        h('span.w3r-bar-t', h('i', '◉'), o0.text),
        h('div.grow'),
        h('b.w3r-bar-n', o0.cn)));

      /* 4.3 STAGE 1 / 2 达成卡 */
      var stageRow = h('div.resultStages.w3r-stages');
      [[0, 'STAGE 1'], [1, 'STAGE 2']].forEach(function (pair) {
        var ok = !!(r.stages && r.stages[pair[0]]);
        var ob = (meta.objectives && meta.objectives[pair[0]]) || {};
        /* ✔ 用深绿 #0a7a4d（对纸底 5.07:1）而不是 --ef-ok #00a86b（只有 2.90:1，__uichk 的 3:1 会挂）；
           「达成 / 未达成」的颜色语义另外交给卡片左边缘的 4px 色条（色块不参与文字对比度）。 */
        stageRow.appendChild(h('div.resStage', { style: 'border-left:4px solid ' + (ok ? 'var(--ef-ok)' : 'var(--ef-line-2)') },
          h('span.w3r-st-en', pair[1]),
          h('span.st-cn', ob.cn || (ok ? '已达成' : '未达成')),
          h('span.ck', { style: 'color:' + (ok ? '#0a7a4d' : 'var(--ef-ink-3)') }, ok ? '✔' : '✕')));
      });
      right.appendChild(stageRow);

      /* 4.4 参赛奖励 */
      right.appendChild(h('div.resReward.w3r-reward',
        h('div.resIcon', { style: 'background-image:url(assets/ui/multi/actmultiV3_accomplish_icon.png)' }),
        h('div.w3r-reward-t',
          h('span.w3r-reward-k', '参赛奖励'),
          h('span.w3r-reward-e', 'Participation Cert')),
        h('div.grow'),
        h('span.resPlus', '+' + r.cert)));

      /* 4.5 赛事热度：等级 + 经验条 + 读数（同一行，读数和条同左边界） */
      var S = w.Store.S;
      var lv = S.heat.level, exp = S.heat.exp;
      var need = CR.heatNeed ? CR.heatNeed(lv) : 60;      // 每级所需热度按官方分段，不是常数 60
      var maxed = need <= 0;
      var pct = maxed ? 100 : Math.min(100, exp / need * 100);
      right.appendChild(h('div.w3r-heat',
        h('div.resLv', h('span.lv', 'Lv.'), h('span.num', String(lv))),
        h('div.w3r-heat-c',
          h('div.w3r-heat-h',
            h('span.ef-kicker', 'Event Heat'),
            h('span.resExpTxt', maxed ? ('赛事热度 ' + exp + '（已满级）') : ('赛事热度 ' + exp + ' / ' + need))),
          h('div.resExpWrap', { role: 'progressbar', 'aria-label': '赛事热度进度',
            'aria-valuemin': '0', 'aria-valuemax': String(maxed ? 1 : need),
            'aria-valuenow': String(maxed ? 1 : Math.min(need, exp)) },
            h('i', { style: 'width:' + pct + '%' })))));

      /* 4.6 战后评价（官方「战后评价一览」）：我方 / 协作者两列，等高 */
      var as = r.assess || [], asMate = r.assessMate || [];
      var assessCol = function (label, list, cls) {
        var tags = h('div.ra-tags');
        if (list.length) {
          list.slice(0, 5).forEach(function (n) {
            tags.appendChild(h('span.ra-tag' + (cls ? '.' + cls : ''), n));
          });
        } else {
          tags.appendChild(h('span.ra-none', '本场未触发评价'));
        }
        return h('div.ra-col', h('div.ra-k', label), tags);
      };
      right.appendChild(h('div.resAssess.w3r-assess',
        assessCol('我方评价', as, ''),
        assessCol('协作者评价', asMate, 'mate')));

      /* 4.7 本场数据：四格 */
      var statCell = function (label, value, unit) {
        return h('div.w3r-stat',
          h('div.st-k', label),
          h('div.st-v', String(value), unit ? h('span.st-u', unit) : null));
      };
      right.appendChild(h('div.w3r-stats',
        statCell('击倒敌人', r.kills || 0, '名'),
        statCell('精英击倒', r.killsOf || 0, '名'),
        statCell('作战用时', w.K.fmtTime2(r.time || 0)),
        statCell('嘉奖印章', (r.seals || 0) + ' / ' + (r.sealsMax || 3))));

      /* 4.8 本场记录条：把「本场数据」与「下一步」之间的空档填成一条技术标注带
         （宽字距拉丁小标签 + 等宽数字，和全项目其它屏同一套语言） */
      right.appendChild(h('div.w3r-meta',
        h('span.ef-kicker', 'Match Record'),
        h('span.w3r-meta-i', '关卡 ' + meta.id + (meta.code ? ' · ' + meta.code : '')),
        h('span.w3r-meta-i', '难度 ' + dl.cn),
        h('span.w3r-meta-i', '用时 ' + w.K.fmtTime2(r.time || 0)),
        h('div.grow'),
        h('span.w3r-meta-i', '结算 ' + new Date().toLocaleString('zh-CN'))));

      /* 4.9 右下「下一步」：先占位再落到右下角，和上面所有块同左边界 */
      right.appendChild(h('div.w3r-grow'));
      right.appendChild(h('div.w3r-foot',
        C.actionBtn('下一步', function () { step = 2; render(); })));
      host.appendChild(right);

      host.appendChild(C.marquee());
    }

    /* ---------------- 比赛结束（评价 + 名片 + 时间戳 + 三个按钮） ---------------- */
    function renderRank() {
      var r = CR.lastResult || { seals: 1 };
      var meta = CR.lastBattleMeta || w.CR_LEVEL_BY_ID[CR.room.stageId] || (w.CR_LEVELS || [])[0];
      var dl = CR.diffInfo(meta.diff);
      var rank = r.seals >= 3 ? '统治赛场' : r.seals === 2 ? '表现亮眼' : r.seals === 1 ? '初露锋芒' : '再接再厉';

      host.appendChild(h('div.w3r-bg', { 'aria-hidden': 'true' },
        h('div.w3r-bg-img', { 'aria-hidden': 'true', style: 'background-image:url(' + BG_PAPER_BASE + ')' })));

      /* 一张纸面卡把「徽章 / 名片 / 时间戳 / 按钮」全装进去 —— 不再各自绝对定位互相叠字 */
      var panel = h('div.w3r-rank');
      panel.appendChild(h('div.w3r-paper', { 'aria-hidden': 'true', style: 'background-image:url(' + BG_PAPER_BAND + ')' }));
      panel.appendChild(h('div.watermark.w3r-rwm', { 'aria-hidden': 'true' }, '比赛结束'));

      panel.appendChild(h('div.w3r-rhead',
        h('div.w3r-rhead-l',
          h('div.ef-kicker', 'Match Result'),
          h('b.w3r-rt', '比赛结束')),
        h('div.rankTime.w3r-rts', new Date().toLocaleString('zh-CN'))));

      panel.appendChild(h('div.rankCenter',
        h('div.rankBadge', h('span', '◆'), rank),
        h('div.seals', { style: 'justify-content:center;margin-top:16px' },
          [0, 1, 2].map(function (i) { return h('div.seal' + (r.seals > i ? '.on' : '')); })),
        h('div.rankSub',
          h('span.league', dl.cn),
          h('span.stagebar', { style: 'height:44px;font-size:22px' }, meta.id + ' ' + meta.name))));

      panel.appendChild(h('div.w3r-cards',
        C.nameCard(CR.me, 'me'),
        C.nameCard(CR.mate || CR.me, 'mate')));

      var back = C.actionBtn('返回房间', function () { step = 1; w.Router.go('room'); });
      panel.appendChild(h('div.w3r-rfoot',
        h('button.reportBtn', { type: 'button', title: '举报本场对手', onclick: function () { w.K.toast('已提交举报（演示）'); } }, '举报本场对手'),
        h('button.homeBtn', { type: 'button', title: '返回活动大厅', onclick: function () { w.Router.go('home'); } }, '返回活动大厅'),
        h('div.grow'),
        back));
      host.appendChild(panel);

      host.appendChild(C.marquee());
    }

    /* ======================================================================
       第 116 轮（W5）① 对局统计落盘 + ② 选手影集
       ----------------------------------------------------------------------
       ① 原来 commit() 只写 stats.matches / stats.kills，引擎里已经算好的单局统计
          （b.sides[k].stats：dmgMelee/dmgRanged/skillUses/taken/healed/deploys/donated）
          与结算文案里的坚守波次 / 试炼丰碑伤害（b.result.extra.extra）全丢了，
          于是 官方共竞里程里 13 条「累计型」任务永远涨不上去（见 文档/115 §4.2）。
          现在按「本机一侧」累计进 Store.S.stats；训练赛不计（官方所有累计型任务都写「不含训练赛」）。
       ② 选手影集：官方（文档/04 §E.7(3)）「以 3 枚嘉奖印章完成任意关卡时，
          双方各自最终出战队伍中的随机 2 名干员将会出镜合影。合影共 5 种样式」。
          存档里 S.photos 与 S.likes 原来**全工程零写入**，影集页恒空、两条任务恒不可达。
          [近似] 官方没给「几枚印章出影集」之外的细则（是否每次都出、样式怎么抽、能否重复），
          本作按「每次 3 印章非训练赛完赛出 1 张、样式随机」实现，同一张合影可被点赞 1 次。
       ====================================================================== */
    function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    /* 本机是哪一侧：联机时由 CR.mySide 决定，单机固定 A */
    function sideOfMe() { return (w.CR.mySide === 'B') ? 'B' : 'A'; }
    /* 本场那份 Battle：只认 b.result === CR.lastResult（探针直接跳结算页时不会读到上一局的残留） */
    function battleOf(r) {
      var b = w.__game && w.__game.b;
      if (!b || !b.result || b.result !== r) return null;
      return b;
    }
    function deckIds(b, side) {
      if (!b || !b.sides || !b.sides[side] || !b.sides[side].deck) return [];
      return b.sides[side].deck.filter(function (d) { return d && d.charId; })
        .map(function (d) { return d.charId; });
    }
    function anyTwo(arr) {
      var pool = (arr || []).slice(), out = [];
      while (pool.length && out.length < 2) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      return out;
    }
    function makePhoto(r, meta, b) {
      var kinds = (w.CR_MISSIONS && w.CR_MISSIONS.photoKinds) || ['殊荣', '共竞', '齐心', '争逐', '亮相'];
      var A = deckIds(b, 'A'), B = deckIds(b, 'B');
      if (!A.length || !B.length) {
        var lin = (CR.lineupsForBattle && CR.lineupsForBattle()) || {};
        A = A.length ? A : (lin.A || []).map(function (x) { return x.charId; });
        B = B.length ? B : (lin.B || []).map(function (x) { return x.charId; });
      }
      var names = function (ids, side) {
        return anyTwo(ids).map(function (id) {
          var op = CR.opById(id) || CR.opByName(id);
          return { id: id, name: op ? op.name : String(id), side: side };
        });
      };
      var ops = names(A, 'A').concat(names(B, 'B'));
      if (!ops.length) return null;
      return {
        /* id 只用于点赞去重，不参与排序 */
        id: 'p' + ((w.Store.S.photos.length || 0) + 1) + '-' + Date.now().toString(36),
        kind: kinds[Math.floor(Math.random() * kinds.length)],
        t: Date.now(),
        stage: meta.id,
        ops: ops
      };
    }

    function commit() {
      var r = CR.lastResult; if (!r) return;
      var meta = CR.lastBattleMeta || w.CR_LEVEL_BY_ID[CR.room.stageId];
      var S = w.Store.S;
      S.stats.matches++;
      S.stats.kills += r.kills || 0;
      if (r.win) S.stats.wins++;
      if (meta.diff !== 'train') {
        /* ---- ① 单局统计 → 存档累计 ---- */
        var b = battleOf(r);
        var myStats = null;
        if (b) {
          var sd = b.sides[sideOfMe()];
          myStats = (sd && sd.stats) ? sd.stats : null;
        }
        if (!myStats && r.stats) myStats = r.stats;      // 兜底：结算对象上若带了统计也认
        if (myStats) {
          S.stats.dmgMelee  += num(myStats.dmgMelee);
          S.stats.dmgRanged += num(myStats.dmgRanged);
          S.stats.skillUses += num(myStats.skillUses);
          S.stats.taken     += num(myStats.taken);
          S.stats.healed    += num(myStats.healed);
          S.stats.deploys   += num(myStats.deploys);
          S.stats.donated   += num(myStats.donated);
        }
        /* 堡垒守御的「坚守波次 / 试炼丰碑伤害」只在结算文案里（modes.js 的 result().extra），
           引擎没有结构化字段（js/battle/** 本轮不许改），所以按官方文案取值。 */
        var ex = String((r.extra && r.extra.extra) || '');
        var mW = /坚守\s*(\d+)\s*\/\s*\d+\s*波/.exec(ex);
        if (mW) S.stats.waves += num(mW[1]);
        var mM = /试炼丰碑伤害\s*(\d+)/.exec(ex);
        if (mM) {
          S.stats.monumentDmg += num(mM[1]);
          /* 官方那条任务是「在 IG-S-5 中试炼丰碑伤害达到 1000 点」（单场），所以另存单场最大值 */
          S.stats.monumentBest = Math.max(num(S.stats.monumentBest), num(mM[1]));
        }

        S.stamps[meta.id] = Math.max(S.stamps[meta.id] || 0, r.seals);
        S.cert += r.cert || 0;
        S.heat.exp += r.cert || 0;
        /* 逐级扣减：每级所需热度按官方分段（60/70/80/90/100/110/120），原来固定按 60 会算高等级。 */
        while (S.heat.level < (w.CR.HEAT_MAX || 60)) {
          var hneed = w.CR.heatNeed ? w.CR.heatNeed(S.heat.level) : 60;
          if (!hneed || S.heat.exp < hneed) break;
          S.heat.exp -= hneed; S.heat.level++;
        }
        // 官方：「超出等级上限的参赛认证将被丢弃」
        if (S.heat.level >= (w.CR.HEAT_MAX || 60)) S.heat.exp = 0;
        var seals = 0; for (var k in S.stamps) seals += S.stamps[k];
        var wantGuides = Math.floor(seals / 10);
        if (wantGuides > (S.guides || 0)) S.guides = wantGuides;

        /* ---- ② 选手影集：3 枚嘉奖印章完赛出镜 ---- */
        if ((r.seals || 0) >= 3) {
          var ph = makePhoto(r, meta, b);
          if (ph) S.photos.push(ph);
        }
      }
      w.Store.save();
    }

    return {
      el: el, theme: 'light',
      onEnter: function () { step = 1; commit(); render(); }
    };
  }

  w.Router.register('result', build);
})(window);
