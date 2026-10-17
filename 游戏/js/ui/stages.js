/* 促融共竞 · 关卡 / 项目一览 */
(function (w) {
  'use strict';
  var h = w.K.h, clear = w.K.clear, CR = w.CR, C = w.UICommon;
  w.Router.register('stages', function () {
    var el = h('div');
    var host = h('div', { style: 'position:absolute;inset:0' });
    el.appendChild(host);
    var tab = 'novice';
    var TABS = [
      { k: 'novice', cn: '初级赛', p: null }, { k: 'advanced', cn: '高级赛', p: null },
      { k: 'expert', cn: '特级赛', p: null }, { k: 'train', cn: '训练场', p: null },
      { k: 'boating', cn: '障碍漂航', p: 'boating', sealed: true }, { k: 'fortress', cn: '堡垒守御', p: 'fortress' },
      { k: 'soccer', cn: '阵地足球', p: 'soccer', sealed: true }
    ];
    function render() {
      clear(host);
      host.appendChild(h('div.raceBG'));
      var list = w.CR_LEVELS.filter(function (l) {
        /* 未放出关卡（本仓库已备好完整数据与元数据，diff='s1' + unreleased:true，可用 ?stage=<id> 直接开打）
           不进任何页签 —— 用户口径是「可以不发布，但要保证功能完善」。 */
        if (l.unreleased) return false;
        if (tab === 'train') return l.diff === 'train';
        if (tab === 'boating') return l.project === 'boating';
        if (tab === 'fortress') return l.project === 'fortress';
        if (tab === 'soccer') return l.project === 'soccer';
        return l.diff === tab && l.project === 'normal';
      });
      var strip = h('div.topstrip',
        h('img.ts-logo', { src: 'assets/logo02.png' }),
        h('span.live', 'LIVE'),
        h('b', '项目一览'), h('span.dim', 'STAGES'),
        h('div.grow'),
        h('span.dim', '共 ' + w.CR_LEVELS.filter(function (l) { return !l.unreleased; }).length + ' 关 · 不消耗理智'),
        h('button.ak-pill.tealbtn', { onclick: function () { w.Router.go('home'); } }, '返回大厅'),
        C.helpBtn({
          title: '操作指引',
          items: [
            { label: '玩法说明（14 页官方原页）', en: 'MANUAL', run: function () { CR.openManual('entry-1'); } },
            { label: '回到大厅重放新手引导', en: 'TOUR', run: function () { w.Router.go('home'); } }
          ]
        }));
      var eb = CR.engBadge ? CR.engBadge() : null;
      if (eb) strip.appendChild(eb);
      host.appendChild(strip);
      var nav = h('div', { role: 'tablist', 'aria-label': '项目分类',
        style: 'position:absolute;left:0;top:72px;bottom:44px;width:232px;background:var(--ef-ink);padding:20px 0' });
      TABS.forEach(function (t) {
        var n = w.CR_LEVELS.filter(function (l) {
          if (l.unreleased) return false;              // 与上方列表同一口径，计数不能把未放出关卡算进去
          if (t.k === 'train') return l.diff === 'train';
          if (t.p) return l.project === t.p;
          return l.diff === t.k && l.project === 'normal';
        }).length;
        nav.appendChild(h('button', {
          type: 'button', role: 'tab', 'aria-selected': tab === t.k ? 'true' : 'false',
          'data-tab': t.k, title: t.cn + '（' + n + ' 关）' + (t.sealed && !(CR.engOn && CR.engOn()) ? ' · 开发中' : ''),
          /* 第 94 轮：选中态用信号黄实心 + 墨字（原来是品牌品红 #e6004c，与终末地纸/墨/黄三色不是一套） */
          style: 'display:flex;align-items:center;gap:8px;width:100%;text-align:left;padding:16px 24px;border:0;font-family:inherit;font-size:19px;cursor:pointer;' +
            'border-left:4px solid ' + (tab === t.k ? 'var(--ef-signal)' : 'transparent') + ';' +
            'background:' + (tab === t.k ? 'var(--ef-signal)' : 'transparent') + ';color:' + (tab === t.k ? 'var(--ef-signal-ink)' : 'rgba(255,255,255,.62)') + ';font-weight:' + (tab === t.k ? '800' : '500'),
          onclick: function () { tab = t.k; render(); }
        }, h('span', { style: 'flex:1' }, t.cn),
          h('span', { style: 'font-size:12px;opacity:.75' }, String(n)),
          t.sealed && !(CR.engOn && CR.engOn()) ? h('span', { style: 'font-size:12px;color:' + (tab === t.k ? 'rgba(255,255,255,.72)' : 'rgba(255,255,255,.42)') }, '开发中') : null));
      });
      host.appendChild(nav);
      var body = h('div', { style: 'position:absolute;left:232px;right:0;top:72px;bottom:44px;padding:24px 34px;overflow:auto' });
      body.appendChild(h('div.ef-sec',
        h('b', TABS.filter(function (x) { return x.k === tab; })[0].cn),
        h('i', '共 ' + list.length + ' 关'),
        h('span.ef-kicker', 'Stages · ' + String(tab).toUpperCase())));
      var op = C.tip({
        id: 'stages-op', plain: true, ic: 'i',
        text: '本活动不消耗理智、COST 上限 99；点任意一张卡片直接进入<b>选图</b>，选图页可再切难度与模式。'
      });
      if (op) body.appendChild(h('div', { style: 'margin-bottom:16px' }, op));
      var grid = h('div', { style: 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px' });
      if (!list.length) {
        /* 空态引导（可关闭 / 不再提示）：某页签一关都没有时的行动指引 */
        var emp = C.empty({
          id: 'stages-empty', title: '该分类下暂无关卡', en: 'No Stage',
          hint: '换一个左侧分类，或点右上角<b>返回大厅</b>。训练场（IG-TR）随时开放，可用来熟悉操作。',
          actions: [{ label: '看训练场', signal: true, onclick: function () { tab = 'train'; render(); } },
                    { label: '返回大厅', onclick: function () { w.Router.go('home'); } }]
        });
        body.appendChild(emp);
      }
      list.forEach(function (l) {
        var locked = CR.levelLocked(l);
        var sealed = !!(CR.levelSealed && CR.levelSealed(l));      // 障碍漂航 / 阵地足球：暂时封存
        var best = w.Store.S.stamps[l.id] || 0;
        var prev = CR.mapPreview ? CR.mapPreview(l) : null;
        var state = sealed ? '开发中' : (locked ? '未解锁' : '可挑战');
        /* 第 115 轮：难度 / 推荐等级 / 实战口径全部由 CR_LEVELS 字段驱动，界面里不再写死。
           lifeEff / mulEff 是构建期从官方 runes 算出的「进关后真正生效」的耐久与敌方倍率
           （高级赛目标点耐久会被 runes 改成 5，敌方三围 ×1.2 之类），只有与展示值不同时才单独一行。 */
        var dl = (CR.diffInfo ? CR.diffInfo(l.diff) : { cn: '' }) || { cn: '' };
        var eff = [];
        if (l.lifeEff != null && l.lifeEff !== l.life) eff.push('耐久 ' + l.lifeEff);
        var mul = l.mulEff || [];
        if (mul.length && mul.some(function (v) { return v !== 1; })) {
          var fx = function (v) { return (Math.round(v * 100) / 100) + '×'; };
          eff.push('敌方 攻' + fx(mul[0]) + ' 防' + fx(mul[1]) + ' 血' + fx(mul[2]) + (mul[3] !== 1 ? ' 速' + fx(mul[3]) : ''));
        }
        var card = h('button', {
          type: 'button',
          'data-stage': l.id, 'data-state': state,
          'aria-label': l.id + ' ' + l.name + ' · ' + state + ' · 最佳 ' + best + ' / 3 枚嘉奖印章',
          style: 'position:relative;display:block;text-align:left;padding:0;font-family:inherit;color:inherit;background:#fff;border:1px solid #d2d2d2;cursor:' + ((locked || sealed) ? 'not-allowed' : 'pointer') + ';opacity:' + ((locked || sealed) ? .55 : 1) + ';overflow:hidden',
          onclick: function () {
            if (sealed) { CR.sealedNotice(CR.SEALED[l.project]); return; }
            if (locked) { w.K.toast('需累计嘉奖印章解锁'); return; }
            CR.room.stageId = l.id; CR.room.project = l.project; CR.room.diff = l.diff;
            w.Router.go('room', { view: 'pick' });
          }
        },
          sealed ? h('div', { style: 'position:absolute;left:0;right:0;top:0;z-index:3;background:rgba(20,20,20,.88);color:var(--ef-signal-lit);font-size:14px;text-align:center;padding:5px 0;letter-spacing:.16em' }, '开发中 · 敬请期待') : null,
          h('div', { style: 'height:150px;background:#1b1b1b center/cover no-repeat' + (prev ? ';background-image:url(' + prev + ')' : '') }),
          h('div', { style: 'padding:12px 16px' },
            h('div', { style: 'display:flex;align-items:center;gap:10px' },
              h('b', { style: 'font-size:22px' }, l.id),
              h('span', { style: 'font-size:19px;color:var(--ef-ink)' }, l.name),
              h('div.grow'),
              h('div', { style: 'display:flex;gap:4px', title: '最佳成绩：' + best + ' / 3 枚嘉奖印章' },
                [0, 1, 2].map(function (i) { return h('div.seal' + (best > i ? '.on' : ''), { style: 'width:20px;height:23px' }); }))),
            h('div', { style: 'font-size:13px;color:var(--ef-ink-3);margin-top:6px' },
              (dl.cn ? dl.cn + ' · ' : '') + '推荐 ' + (l.rec || '—') + ' · ' + l.size),
            h('div', { style: 'font-size:13px;color:var(--ef-ink-3);margin-top:2px' },
              '部署上限 ' + l.limit + ' · 初始COST ' + l.initCost + ' · 耐久 ' + l.life + ' · 敌人 ' + l.enemies),
            eff.length ? h('div', { style: 'font-size:13px;color:var(--ef-oxblood);margin-top:2px' }, '实战：' + eff.join('　·　')) : null,
            h('div', { style: 'font-size:13px;color:var(--ef-ink-2);margin-top:6px' },
              ((l.objectives || []).map(function (o) { return o.text; }).join(' → ') || '暂无作战目标数据')
              + (l.objApprox ? '　［近似］' : ''))));
        grid.appendChild(card);
      });
      body.appendChild(grid);
      host.appendChild(body);
      host.appendChild(C.marquee());
    }
    return { el: el, theme: 'light', onEnter: render };
  });
})(window);
