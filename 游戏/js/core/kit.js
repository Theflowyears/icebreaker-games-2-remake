/* ==========================================================================
   促融共竞 #2 · 复刻  core/kit.js
   极简 hyperscript + DOM 工具 + 官方精灵索引 + Toast/Modal
   ========================================================================== */
(function (w) {
  'use strict';

  /* ---------------- hyperscript ---------------- */
  // h('div.cls#id', {attrs}, child, child...)
  function h(spec, attrs) {
    var children = Array.prototype.slice.call(arguments, 2);
    if (spec == null) spec = 'div';
    if (typeof spec === 'function') { return spec.apply(null, [{}, attrs].concat(children)); }
    var tag = 'div', cls = [], id = null, m;
    if (typeof spec === 'string') {
      var s = spec;
      // 支持 'div.a.b#c'
      var hashAt = s.indexOf('#');
      if (hashAt >= 0) { id = s.slice(hashAt + 1); s = s.slice(0, hashAt); }
      var parts = s.split('.');
      tag = parts.shift() || 'div';
      cls = parts;
    }
    var e = document.createElement(tag);
    if (id) e.id = id;
    if (cls.length) e.className = cls.join(' ');
    if (attrs && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) {
      children.unshift(attrs); attrs = null;
    }
    if (attrs) {
      for (var k in attrs) {
        var v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class' || k === 'className') { e.className = (e.className ? e.className + ' ' : '') + v; }
        else if (k === 'style') {
          if (typeof v === 'string') e.style.cssText += ';' + v;
          else for (var sk in v) { if (v[sk] != null) e.style.setProperty(sk, String(v[sk])); }
        }
        else if (k === 'html') { e.innerHTML = v; }
        else if (k === 'text') { e.textContent = v; }
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') { e.addEventListener(k.slice(2).toLowerCase(), v); }
        else if (k === 'dataset') { for (var dk in v) e.dataset[dk] = v[dk]; }
        else if (k === 'bg') { e.style.backgroundImage = 'url("' + v + '")'; }
        else { e.setAttribute(k, v === true ? '' : String(v)); }
      }
    }
    (function add(list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c == null || c === false || c === true) continue;
        if (Array.isArray(c)) { add(c); continue; }
        e.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
      }
    })(children);
    return e;
  }
  function frag() {
    var f = document.createDocumentFragment();
    for (var i = 0; i < arguments.length; i++) {
      var a = arguments[i];
      if (a == null || a === false) continue;
      if (Array.isArray(a)) { for (var j = 0; j < a.length; j++) if (a[j] != null && a[j] !== false) f.appendChild(a[j].nodeType ? a[j] : document.createTextNode(String(a[j]))); }
      else f.appendChild(a.nodeType ? a : document.createTextNode(String(a)));
    }
    return f;
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); return el; }
  function on(el, ev, fn, opt) { el.addEventListener(ev, fn, opt); return fn; }
  function off(el, ev, fn) { el.removeEventListener(ev, fn); }

  /* ---------------- 官方精灵 ---------------- */
  var ASSET = 'assets/';
  // UI 分类：coop 协作战斗UI / battle 常规战斗UI / multiv3 比赛风格 / common 通用 / charcommon 干员通用 / battlefinish 结算 / pc PC端
  function ui(cat, name) { return ASSET + 'ui/' + cat + '/' + name + '.png'; }
  // 干员立绘 / 头像 / 敌人图
  function safeName(n) { return String(n == null ? '' : n).replace(/[\\/:*?"<>|]/g, '_'); }
  function opArt(n) { return ASSET + 'ops/' + safeName(n) + '_art.png'; }
  function opIcon(n) { return ASSET + 'ops/' + safeName(n) + '_icon.png'; }
  function opHalf(n) { return ASSET + 'ops/' + safeName(n) + '_half.png'; }
  function enArt(n) { return ASSET + 'enemies/' + safeName(n) + '.png'; }
  function mapArt(n) { return ASSET + 'maps/' + n; }

  function bgImg(url) { return { backgroundImage: 'url("' + url + '")', backgroundSize: 'contain', backgroundRepeat: 'no-repeat', backgroundPosition: 'center' }; }
  function bgCover(url, pos) { return { backgroundImage: 'url("' + url + '")', backgroundSize: 'cover', backgroundRepeat: 'no-repeat', backgroundPosition: pos || '50% 50%' }; }

  /* ---------------- 职业 ---------------- */
  var CLS = {
    '先锋': { key: 'pioneer', icon: 'icon_profession_pioneer', color: '#e8622c' },
    '近卫': { key: 'warrior', icon: 'icon_profession_warrior', color: '#f6d61f' },
    '重装': { key: 'tank', icon: 'icon_profession_tank', color: '#4fc3f7' },
    '狙击': { key: 'sniper', icon: 'icon_profession_sniper', color: '#a5d6a7' },
    '术师': { key: 'caster', icon: 'icon_profession_caster', color: '#1192cb' },
    '医疗': { key: 'medic', icon: 'icon_profession_medic', color: '#8fc41e' },
    '辅助': { key: 'support', icon: 'icon_profession_support', color: '#b39ddb' },
    '特种': { key: 'special', icon: 'icon_profession_special', color: '#e0e0e0' }
  };
  function clsInfo(c) { return CLS[c] || { key: 'token', icon: 'icon_profession_token', color: '#bdbdbd' }; }
  function clsIcon(c) { return ui('battle', clsInfo(c).icon); }

  /* ---------------- 稀有度 ---------------- */
  var RCOL = { 6: '#f4c430', 5: '#b39ddb', 4: '#4fc3f7', 3: '#a5d6a7', 2: '#e0e0e0', 1: '#bdbdbd' };
  function rarColor(r) { return RCOL[r] || '#bdbdbd'; }

  /* ---------------- 格式化 ---------------- */
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtTime2(sec) {
    sec = Math.max(0, Math.floor(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function pct(a, b) { return b > 0 ? Math.max(0, Math.min(1, a / b)) : 0; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ---------------- Toast ----------------
     参考项目 ui/toasts.js 的三件事：**同文案合并计数（×N）**、**排队而不是互相覆盖**、
     容器带 aria-live 让读屏软件播报。原实现只有单槽 —— 快速连点会丢消息（L3 自检时列出的真缺陷）。 */
  var TQ = [], TQ_HOST = null;
  function tqHost() {
    if (!TQ_HOST) {
      TQ_HOST = $('#toasts');
      if (!TQ_HOST) { TQ_HOST = h('div#toasts'); TQ_HOST.setAttribute('aria-live', 'polite'); TQ_HOST.setAttribute('aria-atomic', 'false'); document.body.appendChild(TQ_HOST); }
    }
    return TQ_HOST;
  }
  function tqRender() {
    if (!TQ.length) { if (TQ_HOST) { clear(TQ_HOST); TQ_HOST.classList.remove('on'); } return; }
    var host = tqHost();
    clear(host);
    TQ.forEach(function (it) {
      host.appendChild(h('div.tst', {}, it.msg, it.n > 1 ? h('b.tst-n', {}, '×' + it.n) : null));
    });
    host.classList.add('on');
  }
  function tqPop(it) {
    var i = TQ.indexOf(it);
    if (i >= 0) TQ.splice(i, 1);
    tqRender();
  }
  function toast(msg, ms) {
    msg = String(msg == null ? '' : msg);
    var last = TQ[TQ.length - 1];
    if (last && last.msg === msg) {                    // 同文案（连续重复）→ 合并计数并续时
      last.n++;
      clearTimeout(last.timer);
      last.timer = setTimeout(function () { tqPop(last); }, ms || last.ms);
      tqRender();
      return;
    }
    var it = { msg: msg, n: 1, ms: ms || 2400 };
    it.timer = setTimeout(function () { tqPop(it); }, it.ms);
    TQ.push(it);
    if (TQ.length > 4) { var drop = TQ.shift(); clearTimeout(drop.timer); }   // 同屏最多 4 条
    tqRender();
  }

  /* ---------------- Modal ---------------- */
  function modal(opts) {
    var host = $('#modal');
    if (!host) { host = h('div#modal'); document.body.appendChild(host); }
    /* BUG（已修）：这里原来是直接 clear(host) 把上一个弹窗的 DOM 丢掉，但**从不调用它的 close()** ——
       于是上一个弹窗在 document 上注册的**捕获阶段** keydown（Esc 关闭）监听永远留了下来：
         · 它的 close() 清的是同一个 #modal，会把后开的新弹窗一起清掉；
         · 它还 stopPropagation 掉 Esc，把冒泡阶段需要处理 Esc 的组件（例如战斗内的表情面板）一起吞掉。
       连续开两个弹窗（「玩法说明」→ 再开别的）就能复现。现在先正规地关掉上一个。 */
    if (CUR_MODAL) { try { CUR_MODAL.close(); } catch (e) { } CUR_MODAL = null; }
    clear(host);
    var box = h('div.box');
    if (opts.width) box.style.width = opts.width + 'px';
    if (opts.title) {
      box.appendChild(h('div', { style: 'padding:22px 30px;border-bottom:1px solid var(--dk-line)' }, h('b', { style: 'font-size:26px' }, opts.title)));
    }
    var body = h('div', { style: 'padding:26px 30px;max-height:640px;overflow:auto' });
    if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.appendChild(opts.body);
    box.appendChild(body);
    if (opts.buttons && opts.buttons.length) {
      var row = h('div', { style: 'display:flex;gap:12px;justify-content:flex-end;padding:0 30px 24px' });
      opts.buttons.forEach(function (b) {
        row.appendChild(h('button.ak-btn' + (b.kind ? '.' + b.kind : ''), {
          onclick: function () { if (!b.keep) close(); b.onClick && b.onClick(); }
        }, b.label));
      });
      box.appendChild(row);
    }
    /* 无障碍（参考项目 components.js/guide.js 的通行做法）：
       role=dialog + aria-modal + Esc 关闭 + 打开时把焦点移进弹窗、关闭时还给原来的元素。
       注意：本项目的界面是「一屏一屏换 DOM」，所以焦点管理要容错（元素可能已被移除）。 */
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    if (opts.title) box.setAttribute('aria-label', opts.title);
    var prevFocus = document.activeElement;
    host.appendChild(h('div.mask', { onclick: opts.maskClose === false ? null : close }));
    host.appendChild(box);
    host.classList.add('on');
    function onKey(ev) {
      if (ev.key !== 'Escape' || opts.escClose === false) return;
      ev.stopPropagation();
      close();
    }
    document.addEventListener('keydown', onKey, true);
    function close() {
      document.removeEventListener('keydown', onKey, true);
      host.classList.remove('on');
      clear(host);
      if (CUR_MODAL && CUR_MODAL.close === close) CUR_MODAL = null;
      try { if (prevFocus && prevFocus.focus && document.body.contains(prevFocus)) prevFocus.focus(); } catch (e) { }
    }
    setTimeout(function () {
      try {
        var f = box.querySelector('button.ak-btn.primary, button.ak-btn, button');
        if (f) f.focus();
      } catch (e) { }
    }, 0);
    var api = { close: close, box: box, body: body };
    CUR_MODAL = api;                       // 供 K.closeModal() 用（见下）
    return api;
  }
  /* 关闭当前弹窗。ui/common.js 的「操作指引」列表项一直在调 K.closeModal()，
     但 K 上从来没有这个方法 —— 由于调用处写了短路保护（w.K.closeModal && …），
     它不报错，只是**点了菜单项弹窗不关**，会在新页面上盖住半屏。
     这里补上实现；弹窗自己关掉时也要把引用清掉，避免关到已经销毁的弹窗。 */
  var CUR_MODAL = null;
  function closeModal() { if (CUR_MODAL) { try { CUR_MODAL.close(); } catch (e) { } CUR_MODAL = null; } }
  function confirm(title, text, onOk, okLabel) {
    return modal({
      title: title, width: 620,
      body: h('div', { style: 'font-size:22px;line-height:1.8;color:var(--dk-text-2)' }, text),
      buttons: [{ label: '取消', kind: 'ghost' }, { label: okLabel || '确认', kind: 'primary', onClick: onOk }]
    });
  }

  /* ---------------- 图片预加载 ---------------- */
  var imgCache = {};
  function preload(list) {
    var arr = Array.isArray(list) ? list : [list];
    var n = 0;
    return new Promise(function (res) {
      if (!arr.length) return res(0);
      arr.forEach(function (u) {
        if (imgCache[u]) { n++; if (n === arr.length) res(n); return; }
        var im = new Image();
        im.onload = im.onerror = function () { imgCache[u] = 1; n++; if (n === arr.length) res(n); };
        im.src = u;
      });
    });
  }
  function loaded(url) { return !!imgCache[url]; }

  /* ---------------- 简易事件总线 ---------------- */
  var bus = {};
  function emit(ev, data) { (bus[ev] || []).forEach(function (f) { try { f(data); } catch (e) { console.error(e); } }); }
  function listen(ev, fn) { (bus[ev] = bus[ev] || []).push(fn); return function () { bus[ev] = bus[ev].filter(function (f) { return f !== fn; }); }; }

  w.K = {
    h: h, frag: frag, $: $, $$: $$, clear: clear, on: on, off: off,
    ui: ui, opArt: opArt, opIcon: opIcon, opHalf: opHalf, enArt: enArt, mapArt: mapArt,
    bgImg: bgImg, bgCover: bgCover,
    CLS: CLS, clsInfo: clsInfo, clsIcon: clsIcon, RCOL: RCOL, rarColor: rarColor,
    fmtTime: fmtTime, fmtTime2: fmtTime2, pct: pct, clamp: clamp,
    toast: toast, modal: modal, closeModal: closeModal, confirm: confirm, preload: preload, loaded: loaded,
    emit: emit, listen: listen, safeName: safeName
  };
})(window);
