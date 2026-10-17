/* 促融共竞 · 赛事热度
   ---------------------------------------------------------------------------
   官方口径（文档/04-PRTS资料.md 第 74–102 行「#2 赛事热度 60 级完整奖励链」）：
   奖励链本身与官方逐条一致；但每级的「所需热度」不是常数，官方是
   1–5 级 60 / 6–10 级 70 / 11–15 级 80 / 16–20 级 90 / 21–30 级 100 / 31–40 级 110 / 41–60 级 120。
   所需热度与等级换算见 common.js 的 CR.heatNeed / CR.heatNeedOfLevel（result.js 结算升级也共用）。
   --------------------------------------------------------------------------- */
(function (w) {
  'use strict';
  var h = w.K.h, clear = w.K.clear, CR = w.CR, C = w.UICommon, S = w.Store.S;
  var REWARDS = ('龙门币×10000,聚酸酯组×3,中级作战记录×16,凝胶×3,技巧概要·卷2×10,提纯源岩×2,龙门币×10000,转质盐组×3,高级作战记录×8,聚酸酯组×3,' +
    '技巧概要·卷3×5,晶体电子单元×1,家具零件×200,凝胶×3,龙门币×10000,转质盐组×3,中级作战记录×16,聚合凝胶×2,技巧概要·卷2×10,「助威团成员」头像×1,' +
    '龙门币×10000,聚酸酯组×3,高级作战记录×8,提纯源岩×2,技巧概要·卷3×5,凝胶×3,家具零件×200,转质盐组×3,龙门币×10000,聚合凝胶×2,' +
    '中级作战记录×16,聚酸酯组×3,技巧概要·卷2×10,凝胶×3,模组数据块×1,龙门币×10000,提纯源岩×2,高级作战记录×8,转质盐组×3,技巧概要·卷3×5,' +
    '聚酸酯组×3,家具零件×200,晶体电子单元×1,龙门币×10000,时装【一人车队】贾维×1,中级作战记录×16,凝胶×3,技巧概要·卷2×10,聚合凝胶×2,龙门币×10000,' +
    '转质盐组×3,高级作战记录×8,聚酸酯组×3,技巧概要·卷3×5,凝胶×3,提纯源岩×2,家具零件×200,转质盐组×3,龙门币×10000,聚合凝胶×2').split(',');
  w.Router.register('heat', function () {
    var el = h('div'); var host = h('div', { style: 'position:absolute;inset:0' }); el.appendChild(host);
    function render() {
      clear(host);
      host.appendChild(h('div.raceBG'));
      var win = CR.activityWindow();
      host.appendChild(h('div.topstrip', h('img.ts-logo', { src: 'assets/logo02.png' }), h('span.live', 'LIVE'),
        h('b', '赛事热度'), h('span.dim', 'HEAT'), h('div.grow'),
        /* 原来这里是写死的 '10.21 16:00 — 11.14 03:59'，与大厅 CR.activityWindow() 算出来的
           「活动期间 10.10 19:43 — 10.25 23:42」自相矛盾（同一活动两个时间窗）。改为同一数据源。 */
        h('span.dim', '活动期间 ' + win.periodText),
        h('span.dim', '作战结束时间 ' + win.endText),
        h('button.ak-pill.tealbtn', { type: 'button', onclick: function () { w.Router.go('home'); } }, '返回大厅'),
        C.helpBtn({
          title: '操作指引',
          items: [
            { label: '玩法说明（14 页官方原页）', en: 'MANUAL', run: function () { CR.openManual('entry-1'); } },
            { label: '官方：共竞里程 · 称号', en: 'MILESTONE', run: function () { CR.openManual('mileage'); } }
          ]
        }),
        (CR.engBadge && CR.engBadge()) || null));
      var body = h('div', { style: 'position:absolute;inset:72px 0 44px 0;padding:24px 40px;overflow:auto' });
      body.appendChild(h('div.ef-sec',
        h('b', '赛事热度'), h('i', '限时活动开启'), h('span.ef-kicker', 'Heat · Lv.' + S.heat.level)));
      var htip = C.tip({
        id: 'heat-rule', plain: true, ic: 'i',
        text: '通过参与联机活动关卡、完成共鸣里程及每日活跃任务获取【参赛认证-S2】；每级所需热度不固定：1–5 级各 60，6–10 级各 70，11–15 级各 80，16–20 级各 90，21–30 级各 100，31–40 级各 110，41–60 级各 120。'
      });
      if (htip) body.appendChild(h('div', { style: 'margin-bottom:16px' }, htip));

      var lv = Math.min(CR.HEAT_MAX, Math.max(1, S.heat.level | 0));
      var need = CR.heatNeed(lv);
      var maxed = lv >= CR.HEAT_MAX;
      var gotN = 0; for (var qi = 1; qi <= lv; qi++) gotN++;
      body.appendChild(h('div', { style: 'display:flex;align-items:center;gap:18px;background:#fff;padding:16px 22px;margin-bottom:18px' },
        h('b', { style: 'font-size:26px' }, 'Lv.' + lv),
        h('div.ak-track', { role: 'progressbar', 'aria-label': '赛事热度进度',
          'aria-valuemin': '0', 'aria-valuemax': String(maxed ? 1 : need), 'aria-valuenow': String(maxed ? 1 : Math.min(need, S.heat.exp)),
          style: 'flex:1;height:12px;background:#e2e2e2' },
          h('i', { style: 'width:' + (maxed ? 100 : Math.min(100, S.heat.exp / need * 100)) + '%' })),
        h('span', { style: 'font-size:16px;color:var(--ef-ink-3)' }, maxed ? '已达等级上限' : (S.heat.exp + ' / ' + need + '（下一级）')),
        h('span', { style: 'font-size:16px;color:var(--ef-ink);font-weight:700' }, '持有参赛认证 ' + S.cert),
        h('span', { style: 'font-size:16px;color:var(--ef-ink);font-weight:700' }, '已达成 ' + gotN + ' / ' + CR.HEAT_MAX)));

      /* 每日活跃奖励：官方原文（文档/04 第 64 行）——每日完成比赛时参赛认证累计活跃进度，
         累计 150 点当次结算额外 +200 参赛认证（每日一次，4:00 重置）。当前我方未实现，这里如实标注而不是假装有。 */
      body.appendChild(h('div', { style: 'background:#fff;border-left:4px solid #f0c451;padding:12px 18px;margin-bottom:18px;font-size:14px;color:var(--ef-ink-2);line-height:1.8' },
        h('b', { style: 'color:var(--ef-ink)' }, '每日活跃奖励　'),
        '每日首次完成比赛的参赛认证同时累计活跃进度，累计 150 点时当次结算额外获得 200 点参赛认证（每日一次，4:00 重置）。',
        h('span', { style: 'color:var(--ef-oxblood);font-weight:700' }, '　※ 本项尚未实现，本页只展示赛事热度等级奖励。')));

      /* 分组：所需热度变化处分段，与官方「第 7 日开放后续热度等级」的节奏一致 */
      var bands = [[1, 5], [6, 10], [11, 15], [16, 20], [21, 30], [31, 40], [41, 60]];
      bands.forEach(function (b) {
        var lo = b[0], hi = b[1], bandNeed = CR.heatNeedOfLevel(lo);
        var doneIn = Math.max(0, Math.min(hi, lv) - lo + 1);
        body.appendChild(h('div', { style: 'display:flex;align-items:baseline;gap:12px;margin:18px 0 10px' },
          h('b', { style: 'font-size:20px' }, 'Lv.' + lo + ' – ' + hi),
          h('span', { style: 'font-size:14px;color:var(--ef-ink-3)' }, '每级需 ' + bandNeed + ' 点参赛认证'),
          h('span', { style: 'font-size:14px;color:var(--ef-ink);font-weight:700' }, '已达成 ' + doneIn + ' / ' + (hi - lo + 1)),
          h('div', { style: 'flex:1;height:1px;background:linear-gradient(90deg,#cfcfcf,transparent)' })));
        var grid = h('div', { style: 'display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px' });
        for (var n = lo; n <= hi; n++) {
          /* 差一档已修：热度等级是「当前已达成的等级」（起始 1 级），所以 Lv.1 的奖励在 Lv.1 就已达成。
             原来写的是 S.heat.level > n，导致 Lv.1 那一档永远显示「未达成」，第一份奖励拿不到也看不出来。 */
          var got = lv >= n;
          var rw = REWARDS[n - 1] || '—';
          grid.appendChild(h('div', { 'data-heat': String(n), 'data-state': got ? '已达成' : '未达成',
            title: 'Lv.' + n + '：需累计达到第 ' + n + " 级（该级所需热度 " + CR.heatNeedOfLevel(n) + '）',
            style: 'background:#fff;border:1px solid ' + (got ? 'var(--ef-ink)' : 'var(--ef-line)') + ';padding:12px;text-align:center' + (got ? '' : ';opacity:.75') },
            h('div', { style: 'font-size:22px;font-weight:800;color:' + (got ? 'var(--ef-ink)' : 'var(--ef-ink-3)') }, 'Lv.' + n),
            h('div', { style: 'font-size:14px;color:var(--ef-ink-2);margin-top:6px;min-height:40px' }, rw),
            h('div', { style: 'font-size:12px;color:var(--ef-ink-3)' }, '需热度 ' + CR.heatNeedOfLevel(n)),
            h('div', { style: 'font-size:12px;font-weight:700;color:' + (got ? 'var(--ef-ink)' : 'var(--ef-ink-3)') + ';margin-top:4px' }, got ? '已达成' : '未达成')));
        }
        body.appendChild(grid);
      });
      body.appendChild(h('div', { style: 'font-size:13px;color:var(--ef-ink-3);margin:18px 0 4px;line-height:1.8' },
        '※ 官方说明：部分热度等级将在后续开放，超出等级上限的参赛认证将被丢弃。'));
      host.appendChild(body);
      host.appendChild(C.marquee());
    }
    return { el: el, theme: 'light', onEnter: render };
  });
})(window);
