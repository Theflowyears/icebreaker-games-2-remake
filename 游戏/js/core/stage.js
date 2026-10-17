/* ==========================================================================
   促融共竞 #2 · 复刻  core/stage.js
   舞台缩放 + 屏幕路由
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, clear = w.K.clear;

  /* ============================ 舞台 ============================ */
  var Stage = {
    el: null, scale: 1,
    init: function () {
      this.el = document.getElementById('stage');
      var self = this;
      function fit() {
        var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
        self.scale = s;
        self.el.style.transform = 'scale(' + s + ')';
      }
      window.addEventListener('resize', fit);
      fit();
      // 调试：允许 ?scale=1 固定缩放
      var m = /[?&]scale=([\d.]+)/.exec(location.search);
      if (m) { var v = parseFloat(m[1]); this.scale = v; this.el.style.transform = 'scale(' + v + ')'; }
      return this;
    },
    setTheme: function (light) { this.el.classList.toggle('theme-light', !!light); }
  };

  /* ============================ 路由 ============================ */
  var screens = {};      // name -> { factory, inst, theme }
  var stack = [];
  var cur = null;
  var listeners = [];

  function register(name, factory) {
    if (typeof factory === 'function') screens[name] = { factory: factory, inst: null, theme: null };
    else screens[name] = { factory: null, inst: factory, theme: null };
  }
  /** 由工厂创建一个屏幕实例；返回 {el, onEnter, onLeave, theme, ...} */
  function getInst(name) {
    var s = screens[name];
    if (!s) return null;
    if (!s.inst) {
      var api = s.factory();
      s.inst = api;
      api.el.classList.add('screen');
      api.el.dataset.screen = name;
      Stage.el.appendChild(api.el);
    }
    return s.inst;
  }
  function go(name, params, opts) {
    opts = opts || {};
    var inst = getInst(name);
    if (!inst) { console.warn('[router] unknown screen', name); return; }
    if (cur && cur.name === name && !opts.force) { return; }
    /* 加载页是「跳板」而不是可停留的页面：重复进入会把进度条和内部定时器清零重来。
       备赛页的 advanceIfBoth（延迟 700ms）与 net.onStart（服务器 start 帧）都可能把路由
       推到 loading，两者叠加时 loading 会被自己重置，加载条永远走不完 —— 房主因此卡在
       route=loading 进不了 battle（本轮 __lan2 实测）。这里统一拦住重入（opts.force 可绕过）。 */
    if (cur && cur.name === 'loading' && name === 'loading' && !opts.force) { return; }
    if (cur && stack[stack.length - 1] !== name) stack.push(cur.name);
    if (cur && cur.name !== name) {
      var old = getInst(cur.name);
      if (old && old.onLeave) old.onLeave();
      if (old) old.el.classList.remove('on');
      if (old && old.el) old.el.classList.remove('anim');
    }
    cur = { name: name, params: params || {} };
    if (inst.theme) Stage.setTheme(inst.theme === 'light');
    else Stage.setTheme(!!(inst.theme === 'light'));
    if (inst.onEnter) inst.onEnter(params || {});
    inst.el.classList.add('on');
    void inst.el.offsetWidth;
    if (!opts.noAnim) inst.el.classList.add('anim');
    listeners.forEach(function (f) { f(name, params); });
    return inst;
  }
  function back(fallback) {
    var prev = stack.pop();
    if (!prev) prev = fallback || 'home';
    if (cur) { var old = getInst(cur.name); if (old && old.onLeave) old.onLeave(); if (old) old.el.classList.remove('on'); }
    cur = null;
    go(prev, {}, { noStack: true, noAnim: false });
    // go() 会重新 push 当前，这里清掉
    stack.pop();
    return prev;
  }
  function current() { return cur ? cur.name : null; }
  function params() { return cur ? cur.params : {}; }
  function onChange(fn) { listeners.push(fn); }

  w.Stage = Stage;
  w.Router = {
    register: register, go: go, back: back, current: current, params: params,
    onChange: onChange,
    get: function (n) { return getInst(n); },
    stackLen: function () { return stack.length; }
  };
})(window);
