/* 促融共竞 · 加载页（OPERATION）
   ---------------------------------------------------------------------------
   与参考项目对照（_参考项目/public/js/screens/game.js 的 viewKind==='loading' 覆盖层 +
   ui/components.js Spinner）：参考项目只用「标签 + 进度」两件东西，把「正在加载什么」写清楚；
   我方的 OPERATION / 关卡代号 / 关卡名 层级更完整，保留。
   本轮改掉两处实际缺陷：
     1) .loadingLogo 把 multi_logo_color.png 塞进菱形 clip-path 并垫了一层品红底
        ——截图里就是「品红菱形 + 被切掉一半的官方 logo」，像渲染坏掉；改为官方 logo 原样方块呈现。
     2) 进度条 / Loading.. 没有 role，读屏读不到；「Loading..」两个点是写死的，不会动。
   --------------------------------------------------------------------------- */
(function (w) {
  'use strict';
  var h = w.K.h, C = w.UICommon;
  w.Router.register('loading', function () {
    var el = h('div', { style: 'position:absolute;inset:0;background:#f5f5f5;overflow:hidden' });
    var inner = h('div.loadingWrap', { role: 'status', 'aria-live': 'polite', 'aria-label': '关卡加载中' });
    var meta = w.CR_LEVEL_BY_ID[w.CR.room.stageId] || { id: w.CR.room.stageId || '—', name: '' };
    inner.appendChild(h('div.loadingLogo', { 'aria-hidden': 'true' }));
    inner.appendChild(h('div.loadingEn', 'RHODES ISLAND ICEBREAKER GAMES'));
    inner.appendChild(h('div.loadingOp', 'OPERATION'));
    inner.appendChild(h('div.loadingCode', meta.id));
    inner.appendChild(h('div.loadingName', meta.name));
    inner.appendChild(h('div.loadingBarWrap', { role: 'progressbar', 'aria-label': '关卡加载进度',
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, h('i', { style: 'width:0%' })));
    inner.appendChild(h('div.loadingTip', '费用不足时，可以试试向协作者请求费用'));
    inner.appendChild(h('div.loadingDots', h('span', null, 'Loading'), h('i.d1', '.'), h('i.d2', '.'), h('i.d3', '.')));
    el.appendChild(inner);
    el.appendChild(C.marquee());
    return {
      el: el, theme: 'light',
      onEnter: function () {
        var bar = el.querySelector('.loadingBarWrap>i');
        var wrap = el.querySelector('.loadingBarWrap');
        var t0 = Date.now();
        /* 加载时长按「墙上时钟」算，不按定时器触发次数算。
           浏览器会把隐藏页面的定时器降频（headless/CDP 自测里房主页面就是隐藏页），
           按次数累加的进度条会被拖到十几秒甚至更久 —— 联机对局里这会让房主迟迟进不了 battle。
           这里用真实经过时间推进，定时器再稀疏也能在 LOAD_MS 内走完。 */
        var LOAD_MS = 1500;
        var done = false;
        function step() {
          if (done) return;
          var p = Math.min(1, (Date.now() - t0) / LOAD_MS);
          if (bar) bar.style.width = (p * 100) + '%';
          if (wrap) wrap.setAttribute('aria-valuenow', String(Math.round(p * 100)));
          if (p >= 1) {
            done = true;
            stop();
            setTimeout(function () { w.Router.go('battle'); }, 420);
          }
        }
        var iv = 0, raf = 0;
        function stop() {
          if (iv) { clearInterval(iv); iv = 0; }
          if (raf && w.cancelAnimationFrame) { w.cancelAnimationFrame(raf); raf = 0; }
        }
        /* 双保险：定时器 + requestAnimationFrame，任意一个还能跑就能把进度推完 */
        iv = setInterval(step, 250);
        if (w.requestAnimationFrame) {
          var loop = function () { raf = 0; step(); if (!done && w.requestAnimationFrame) raf = w.requestAnimationFrame(loop); };
          raf = w.requestAnimationFrame(loop);
        }
        this._stop = stop;
        step();
      },
      onLeave: function () { if (this._stop) this._stop(); }
    };
  });
})(window);
