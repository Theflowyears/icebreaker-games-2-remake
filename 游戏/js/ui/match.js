/* ==========================================================================
   促融共竞 · 匹配参赛（三段流程 + 参赛身份 + 互选模式）
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, clear = w.K.clear, CR = w.CR, C = w.UICommon, S = w.Store.S;
  w.Router.register('match', function () {
    var el = h('div');
    var host = h('div', { style: 'position:absolute;inset:0' });
    el.appendChild(host);
    var step = 0, t = 0, iv = null;
    var identity = 'normal', mutual = false;

    function identityOf(k) {
      var l = w.CR.meta.identities;
      for (var i = 0; i < l.length; i++) if (l[i].key === k) return l[i];
      return l[0];
    }
    function seals() { var n = 0; for (var k in S.stamps) n += S.stamps[k] || 0; return n; }

    function render() {
      clear(host);
      host.appendChild(h('div.raceBG'));
      host.appendChild(h('div.watermark', { style: 'left:-30px;bottom:80px;font-size:150px;transform:rotate(-4deg)' }, 'MATCHMAKING'));
      host.appendChild(h('div.topstrip', h('img.ts-logo', { src: 'assets/logo02.png' }), h('span.live', 'LIVE'),
        h('b', '匹配参赛'), h('span.dim', 'MATCHMAKING'), h('div.grow'),
        h('span.dim', '已累计嘉奖印章 ' + seals()),
        h('button.ak-pill.tealbtn', { onclick: function () { w.Router.go('home'); } }, '返回大厅'),
        C.helpBtn({
          title: '操作指引',
          items: [
            { label: '官方：匹配参赛通道', en: 'MATCH', run: function () { CR.openManual('match-1'); } },
            { label: '官方：项目的解锁', en: 'UNLOCK', run: function () { CR.openManual('match-2'); } },
            { label: '官方：游玩身份 · 互选模式', en: 'IDENTITY', run: function () { CR.openManual('match-3'); } }
          ]
        }),
        (CR.engBadge && CR.engBadge()) || null));

      var body = h('div', { style: 'position:absolute;inset:72px 0 44px 0;display:flex' });

      /* 左：参赛身份 + 互选模式 */
      var left = h('div', { style: 'width:560px;padding:30px 40px;display:flex;flex-direction:column;gap:14px' });
      left.appendChild(h('div', { style: 'font-size:30px;font-weight:800' }, '参赛身份'));
      left.appendChild(h('div', { style: 'font-size:14px;color:var(--ef-ink-3);margin-bottom:6px' }, '设定参赛时的身份，这将影响可以匹配到的玩家身份类型。'));
      w.CR.meta.identities.forEach(function (id) {
        var locked = id.locked && seals() < 40;
        var on = identity === id.key;
        left.appendChild(h('div', {
          style: 'background:#fff;border:2px solid ' + (on ? '#e6004c' : '#d2d2d2') + ';padding:14px 18px;cursor:pointer;opacity:' + (locked ? .55 : 1),
          onclick: function () { if (locked) { w.K.toast('在【高级赛】的任意 4 个关卡以 3 枚嘉奖印章完赛后解锁'); return; } identity = id.key; render(); }
        },
          h('div', { style: 'display:flex;align-items:center;gap:10px' },
            h('b', { style: 'font-size:21px' }, id.cn),
            on ? h('span.ak-pill.red', '已选中') : null,
            locked ? h('span.ak-pill.grey', '未解锁') : null),
          h('div', { style: 'font-size:14px;color:var(--ef-ink-2);margin-top:6px;line-height:1.7' }, id.desc)));
      });
      left.appendChild(h('div', { style: 'font-size:30px;font-weight:800;margin-top:18px' }, '特殊参赛设置'));
      left.appendChild(h('div', {
        style: 'background:#fff;border:2px solid ' + (mutual ? '#e6004c' : '#d2d2d2') + ';padding:14px 18px;cursor:pointer',
        onclick: function () { mutual = !mutual; render(); }
      },
        h('div', { style: 'display:flex;align-items:center;gap:10px' },
          h('b', { style: 'font-size:21px' }, '互选模式'), mutual ? h('span.ak-pill.red', '已开启') : null),
        h('div', { style: 'font-size:14px;color:var(--ef-ink-2);margin-top:6px;line-height:1.7' },
          '在【高级赛】难度获得 18 枚嘉奖印章后解锁。互选模式下，将在游戏开始后与协作者交换编队及比赛风格。※互选模式不影响奖励。'),
        h('div', { style: 'font-size:13px;color:' + (seals() >= 18 ? 'var(--ef-ink)' : 'var(--ef-oxblood)') + ';margin-top:6px' },
          '进度：' + seals() + ' / 18（使用【学员】身份可无视解锁条件启用）')));
      body.appendChild(left);

      /* 右：三段流程 */
      var right = h('div', { style: 'flex:1;padding:30px 60px 30px 20px;display:flex;flex-direction:column;justify-content:center;gap:30px' });
      var STEPS = [
        { n: 1, t: '匹配参赛通道', en: 'MATCHING CHANNEL', ic: '🏆' },
        { n: 2, t: '匹配协作者', en: 'FIND PARTNER', ic: '🤝' },
        { n: 3, t: '进行赛前准备', en: 'PREPARE', ic: 'GO' }
      ];
      var row = h('div', { style: 'display:flex;align-items:center;gap:24px;justify-content:center' });
      STEPS.forEach(function (s, i) {
        var done = step >= s.n, cur = step === s.n - 1;
        row.appendChild(h('div', { style: 'text-align:center;width:280px' },
          h('div', {
            style: 'width:120px;height:120px;margin:0 auto;display:flex;align-items:center;justify-content:center;font-size:44px;' +
              'background:' + (cur ? 'var(--ef-ink)' : done ? 'var(--ef-oxblood)' : 'var(--ef-line)') + ';color:#fff;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)'
          }, done && !cur ? '✔' : s.ic),
          h('b', { style: 'display:block;font-size:22px;margin-top:14px;color:' + (cur ? 'var(--ef-ink)' : 'var(--ef-ink-3)') }, s.t),
          h('i', { style: 'font-style:normal;font-size:11px;letter-spacing:.2em;color:var(--ef-ink-3)' }, s.en)));
        if (i < 2) row.appendChild(h('div', { style: 'font-size:30px;color:var(--ef-line-2)' }, '▶'));
      });
      right.appendChild(h('div', { style: 'font-size:34px;font-weight:800;text-align:center' },
        step >= 3 ? '已找到协作者' : '正在匹配…'));
      right.appendChild(row);
      right.appendChild(h('div', { style: 'text-align:center;font-size:17px;color:var(--ef-ink-2);min-height:26px' },
        step === 0 ? '正在接入参赛通道…' : step === 1 ? '正在寻找意向相近的协作者…' : step === 2 ? '协作者已就位，正在进入备战休息室…' : '准备就绪'));

      var btns = h('div', { style: 'display:flex;gap:16px;justify-content:center' });
      var b1 = C.actionBtn(step >= 3 ? '进入备战休息室' : '取消匹配', function () {
        if (step >= 3) { CR.mate.isAI = true; CR.room.mode = mutual ? 'mutual' : 'normal'; w.Router.go('room'); }
        else { w.Router.go('home'); }
      });
      b1.style.cssText += ';width:440px;height:92px;font-size:32px';
      btns.appendChild(b1);
      right.appendChild(btns);
      body.appendChild(right);
      host.appendChild(body);
      host.appendChild(C.marquee());
    }

    return {
      el: el, theme: 'light',
      onEnter: function () {
        step = 0;
        /* 第 5C 轮：一次「快速匹配」= 一局全新比赛。CR.me / CR.mate 是跨屏幕共享对象，
           上一局的 ready 会残留到这一局（房间里显示「AI 队友已准备」、备赛页席位直接打勾），
           而开局门控却不会因此触发 —— 用户报的「AI 显示准备了但游戏不开始」里那一半脏状态。
           这里在匹配入口把双方 ready 归零。 */
        if (CR.me) CR.me.ready = false;
        if (CR.mate) CR.mate.ready = false;
        render();
        clearInterval(iv);
        iv = setInterval(function () {
          step++;
          if (step > 3) { clearInterval(iv); return; }
          render();
        }, 1100);
      },
      onLeave: function () { clearInterval(iv); }
    };
  });
})(window);
