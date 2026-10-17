/* ==========================================================================
   促融共竞 #2 · 复刻  core/mode.js
   运行模式（W3 / 第 97 轮）：
     · 工程模式  —— ?eng=1 开（**默认开**）/ ?eng=0 回正式；CR.engineerMode
     · 预览模式  —— ?preview=1 隐藏一切开发/调试件，给外部看干净版；?preview=0 默认
     · 部署配置  —— CR.config（联机地址同源优先 + 可配置覆盖），见 文档/100
   ---------------------------------------------------------------------------
   本文件只做三件事：**解析 URL / 落一个权威布尔值 / 把状态挂到 DOM 与事件上**。
   「房间 / 关卡 / 封印的放行」由消费方决定（W2 的 room.js 读 CR.engineerMode），
   这里不代替它做任何放行判断。
   ========================================================================== */
(function (w) {
  'use strict';
  var CR = w.CR = w.CR || {};
  var doc = w.document;

  function qs(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(w.location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }
  function ssGet(k) { try { return w.sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { v === null ? w.sessionStorage.removeItem(k) : w.sessionStorage.setItem(k, v); } catch (e) { } }
  function lsGet(k) { try { return w.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { v === null ? w.localStorage.removeItem(k) : w.localStorage.setItem(k, v); } catch (e) { } }

  /* ==========================================================================
     一、参数解析
     --------------------------------------------------------------------------
     ?eng=1 / ?eng=0 / 缺省       —— 缺省 = **开**（方案第 97 轮第 10 条：?eng=1 默认开）
     ?preview=1 / ?preview=0 / 缺省 —— 缺省 = 关
     预览版一律按「正式口径」：即使没写 ?eng，也不要带着全解锁的工程态给外人看；
     只有**显式** ?eng=1 才在预览版里也保持全开（这样两个开关互不埋雷）。
     ========================================================================== */
  var SS_ENG = 'cr.eng';          // 运行时用 CR.setEngineerMode() 改过之后的记忆（仅本标签页）
  var engArg = qs('eng');
  var prevArg = qs('preview');
  var previewMode = (prevArg === '1' || prevArg === 'true' || prevArg === 'on');

  var engMode, engSource;
  if (engArg === '1' || engArg === 'true' || engArg === 'on') { engMode = true; engSource = 'url'; }
  else if (engArg === '0' || engArg === 'false' || engArg === 'off') { engMode = false; engSource = 'url'; }
  else if (ssGet(SS_ENG) === '1' || ssGet(SS_ENG) === '0') { engMode = ssGet(SS_ENG) === '1'; engSource = 'session'; }
  else { engMode = true; engSource = 'default'; }
  if (previewMode && engArg === null) { engMode = false; engSource = 'preview'; }

  CR.MODE = {
    eng: engMode, preview: previewMode,
    engSource: engSource, engArg: engArg, previewArg: prevArg
  };
  CR.engineerMode = engMode;          // ← 消费方（room.js / stages.js / 任何封印判定）读这个
  CR.previewMode = previewMode;

  /* 事件：K.emit('mode') / K.emit('eng') —— 消费方在开关变化后重绘 */
  var MODE_FNS = [];
  function notify(what) {
    var payload = { eng: !!CR.engineerMode, preview: !!CR.previewMode, what: what || '', source: CR.MODE.engSource };
    try { if (w.K && w.K.emit) { w.K.emit('mode', payload); w.K.emit('eng', payload); } } catch (e) { }
    var list = MODE_FNS.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](payload); } catch (e2) { console.error('[mode] 监听器出错', e2); } }
  }
  /** 注册模式变化监听；返回解绑函数。 */
  CR.onMode = function (fn) { MODE_FNS.push(fn); return function () { MODE_FNS = MODE_FNS.filter(function (f) { return f !== fn; }); }; };

  /* ==========================================================================
     二、工程模式开关（对外唯一入口：CR.setEngineerMode()）
     ========================================================================== */
  /**
   * 打开 / 关闭工程模式。
   * @param {boolean} on            true = 全开，false = 正式口径
   * @param {object} [opts]         { persist:false 不写 sessionStorage, silent:true 不派发事件 }
   * @returns {boolean} 生效后的值
   * 消费方约定（W2）：读 CR.engineerMode 决定「关卡是否解锁 / 玩法封印是否放行 / 功能入口是否显示」；
   * 收到 K.listen('eng') 后重绘自己那一屏即可。
   */
  CR.setEngineerMode = function (on, opts) {
    opts = opts || {};
    on = !!on;
    CR.engineerMode = on;
    CR.MODE.eng = on;
    CR.MODE.engSource = opts.source || 'api';
    if (opts.persist !== false) ssSet(SS_ENG, on ? '1' : '0');
    paintDom();
    if (!opts.silent) notify('eng');
    return on;
  };
  CR.toggleEngineerMode = function (opts) { return CR.setEngineerMode(!CR.engineerMode, opts); };

  /* ==========================================================================
     三、预览模式（?preview=1）：隐藏一切开发 / 调试件
     --------------------------------------------------------------------------
     覆盖的东西（全部由本文件处理，不改 W1/W2 的文件）：
       · 探针/调试读数：#diagout（battle-screen 的 ?diag 读数）、document.title 里的 DIAG 前缀
       · 自测输出框：   #lantestout（boot.js 的 ?lantest 文本框）
       · 运行时报错浮层：window.__errToast 只进数组不弹窗（探针读 window.__errs 不受影响）
       · 占位文案：    「开发中」「施工中 / Under Construction」一类未完成标记
       · 其它带 dev/probe/diag 语义的节点：[data-dev] / .dev-only / .lan-debug
     实现：一次性扫描 + MutationObserver 兜底（界面是一屏一屏重建 DOM 的）。
     ========================================================================== */
  var DEV_SEL = ['#diagout', '#lantestout', '#devbar', '#__errtoast', '[data-dev]', '.dev-only', '.lan-debug', '.debugbar',
    '.ef-eng'];   // .ef-eng = W2 顶栏的「ENGINEER MODE」角标（工程态凭证，预览版也一并盖住）
  var PLACEHOLDER = ['开发中', '施工中', 'Under Construction', '敬请期待'];
  var BASE_TITLE = doc && doc.title ? doc.title : '';

  function hide(el, why) {
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute('data-preview-hidden') === '1') return false;
    el.setAttribute('data-preview-hidden', '1');
    el.setAttribute('data-preview-why', why || 'dev');
    el.style.display = 'none';
    return true;
  }
  function isPlaceholderText(s) {
    s = String(s || '').trim();
    if (!s || s.length > 24) return false;
    for (var i = 0; i < PLACEHOLDER.length; i++) if (s.indexOf(PLACEHOLDER[i]) >= 0) return true;
    return false;
  }
  /** 扫描并隐藏开发件；返回隐藏了几个。导出给探针直接调用/断言。 */
  function sanitize(root) {
    if (!CR.previewMode) return 0;
    var n = 0;
    root = root || doc;
    if (!root || !root.querySelectorAll) return 0;
    DEV_SEL.forEach(function (sel) {
      var list;
      try { list = root.querySelectorAll(sel); } catch (e) { return; }
      for (var i = 0; i < list.length; i++) if (hide(list[i], sel)) n++;
    });
    /* 占位文案：只看「没有元素子节点」的那个元素自己的文字，避免把整段正文一起藏掉 */
    var all;
    try { all = root.querySelectorAll('span,b,div,em,i,button,p,small'); } catch (e2) { all = []; }
    for (var j = 0; j < all.length; j++) {
      var el = all[j];
      if (el.children && el.children.length) continue;
      if (isPlaceholderText(el.textContent)) { if (hide(el, 'placeholder')) n++; continue; }
      /* 页签那种把「· 开发中」写在 title 上的，去掉后缀即可（不要整个 tab 藏掉） */
      var t = el.getAttribute && el.getAttribute('title');
      if (t && t.indexOf('开发中') >= 0) el.setAttribute('title', t.replace(/\s*·?\s*开发中\s*$/, ''));
    }
    return n;
  }
  CR.previewSanitize = sanitize;

  /* 预览版：报错仍然进 window.__errs（探针要读），但不弹给外人看的那一层浮层 */
  function muteErrorToast() {
    if (!CR.previewMode) return;
    if (w.__errToast && !w.__errToast.__previewMuted) {
      var wrapped = function (msg) {
        try { (w.__errs = w.__errs || []).push(String(msg)); } catch (e) { }
        try { if (w.console) w.console.warn('[preview] ' + msg); } catch (e2) { }
        return undefined;
      };
      wrapped.__previewMuted = true;
      w.__errToast = wrapped;
    }
    var host = doc.getElementById('__errtoast');
    if (host) hide(host, 'errtoast');
  }
  /* 预览版：battle-screen 的 ?diag 会把读数写进 document.title —— 立刻改回去 */
  function guardTitle() {
    if (!CR.previewMode || !doc || !doc.querySelector) return;
    var t = doc.querySelector('title');
    if (!t || t.__previewGuarded) return;
    t.__previewGuarded = 1;
    try {
      new MutationObserver(function () {
        if (doc.title.indexOf('DIAG') === 0 || doc.title.indexOf('DIAGERR') === 0 || doc.title.indexOf('LANTEST') === 0) {
          doc.title = BASE_TITLE;
        }
      }).observe(t, { childList: true, characterData: true, subtree: true });
    } catch (e) { }
  }

  var sweepT = 0;
  function sweepSoon() {
    if (!CR.previewMode) return;
    if (sweepT) return;
    sweepT = setTimeout(function () { sweepT = 0; try { sanitize(doc); } catch (e) { } }, 60);
  }
  function startPreview() {
    sanitize(doc);
    muteErrorToast();
    guardTitle();
    try {
      new MutationObserver(function () { sweepSoon(); }).observe(doc.documentElement, { childList: true, subtree: true });
    } catch (e) { }
    sweepSoon();
    /* 界面是「一屏一屏换 DOM」，再补几拍（不引入常驻定时器，避免和现有 500ms 轮询叠负担） */
    [200, 700, 1600, 3000].forEach(function (ms) { setTimeout(function () { try { sanitize(doc); } catch (e) { } }, ms); });
  }

  /* ==========================================================================
     四、DOM 标记（css/探针都读它）
     ========================================================================== */
  function paintDom() {
    if (!doc || !doc.documentElement) return;
    var c = doc.documentElement.classList;
    if (!c) return;
    c.toggle('eng-mode', !!CR.engineerMode);
    c.toggle('preview-mode', !!CR.previewMode);
    doc.documentElement.setAttribute('data-eng', CR.engineerMode ? '1' : '0');
    doc.documentElement.setAttribute('data-preview', CR.previewMode ? '1' : '0');
  }
  CR.paintModeDom = paintDom;

  /* ==========================================================================
     五、部署配置（静态云主机 / 云服务器）
     --------------------------------------------------------------------------
     资源路径：本项目的 html/js/css 全部是**相对路径**，放在站点根目录或任意子目录都能跑。
     联机地址：net.js 按下面的优先级解析（同源优先 + 可配置覆盖），这里只提供配置与查询。
       1) ?lanhost= / ?lanport=       （单次 URL 覆盖，探针用）
       2) window.CR_LAN_URL           （部署方在 index.html 之前注入一行脚本即可）
       3) <meta name="cr-lan-url">    （纯静态托管最省事的覆盖方式）
       4) localStorage['cr.lan.url']  （运行期用 CR.setLanUrl() 写的）
       5) CR.config.wsUrl
       6) 同源： location.host（https 页面自动 wss://）
       7) file:// 打开时退回 127.0.0.1:8899（本机自测）
     ========================================================================== */
  CR.config = {
    wsUrl: null,          // 完整地址或仅主机，例：'ws://192.168.1.9:8899/' 或 'game.example.com/ws'
    wsPath: '/',          // 同源时的 WS 路径（反代到子路径时用）
    apiPrefix: '',        // 联机自测端点的前缀（server.js 的 CR_HTTP_PREFIX 与之对应）
    deploy: 'auto',       // 'auto' | 'static' | 'node'：'static' = 明确声明本机没有 WS 服务
    hostedInSubdir: false // 只做记录：页面是否部署在子目录（由 location.pathname 自动推断）
  };
  CR.config.hostedInSubdir = /\//.test(String(w.location.pathname || '/').replace(/^\/[^/]*$/, ''));

  function metaLanUrl() {
    try {
      var m = doc.querySelector('meta[name="cr-lan-url"]');
      return m ? (m.getAttribute('content') || null) : null;
    } catch (e) { return null; }
  }
  /** 当前生效的联机地址（net.js 也调它；没有覆盖时返回 null = 同源） */
  CR.lanOverrideUrl = function () {
    var u = qs('lanhost');
    if (u) {
      var port = qs('lanport');
      if (port && u.indexOf(':') < 0) u = u + ':' + port;
      return u;
    }
    if (typeof w.CR_LAN_URL === 'string' && w.CR_LAN_URL) return w.CR_LAN_URL;
    var meta = metaLanUrl();
    if (meta) return meta;
    var ls = lsGet('cr.lan.url');
    if (ls) return ls;
    if (CR.config.wsUrl) return CR.config.wsUrl;
    return null;
  };
  /** 运行期设置联机地址（null = 回到同源）；persist 默认写 localStorage */
  CR.setLanUrl = function (url, persist) {
    if (persist === false) CR.config.wsUrl = url || null;
    else lsSet('cr.lan.url', url || null);
    try { if (w.CR && w.CR.lan && w.CR.lan.ST) w.CR.lan.ST.url = ''; } catch (e) { }
    notify('lanurl');
    return CR.lanOverrideUrl();
  };
  /** 页面是本地自测 / 局域网 / 公网（决定「连不上时」该说人话还是提示起服务器） */
  CR.deployKind = function () {
    if (CR.config.deploy === 'static') return 'static';
    if (CR.config.deploy === 'node') return 'node';
    if (w.location.protocol === 'file:') return 'file';
    var hn = String(w.location.hostname || '');
    if (hn === 'localhost' || hn === '127.0.0.1' || hn === '::1' || hn === '') return 'local';
    if (/^10\./.test(hn) || /^192\.168\./.test(hn) || /^172\.(1[6-9]|2\d|3[01])\./.test(hn) || /\.local$/.test(hn)) return 'lan';
    if (CR.lanOverrideUrl()) return 'node';     // 公网但有显式联机地址 → 认为有服务器
    return 'static';                            // 公网同源 + 没有覆盖 → 静态托管，单机玩
  };

  /* ==========================================================================
     六、启动
     ========================================================================== */
  paintDom();
  if (CR.previewMode) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', startPreview);
    else startPreview();
  }
  /* 探针 / 控制台入口（与 CR.setEngineerMode 等价，便于 CDP 直接调） */
  w.__mode = {
    eng: function (on) { return CR.setEngineerMode(on === undefined ? true : on); },
    preview: function (on) {
      CR.previewMode = !!on; CR.MODE.preview = !!on; paintDom();
      if (CR.previewMode) startPreview();
      notify('preview');
      return CR.previewMode;
    },
    info: function () {
      return { eng: CR.engineerMode, preview: CR.previewMode, kind: CR.deployKind(), lanUrl: CR.lanOverrideUrl(),
        subdir: CR.config.hostedInSubdir, source: CR.MODE.engSource, title: doc && doc.title };
    },
    sanitize: sanitize
  };
})(window);
