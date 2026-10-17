/* ==========================================================================
   促融共竞 · 赛事外壳（房间编号条 / 席位卡 / 跑马灯 / 顶栏 / 玩家名片）
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, $ = w.K.$, clear = w.K.clear;
  var CR = w.CR = w.CR || {};

  /* 玩家身份（本机 = 玩家；协作者 = AI 或联机方） */
  CR.me = { name: '平凡的博士', tag: '#2101', id: '10743352', lv: 120, ready: false, mastery: {}, style: 'basic', modules: {} };
  CR.mate = { name: '沙丁鱼罐头', tag: '#3945', id: '935600424', lv: 120, ready: false, style: 'basic', isAI: true, mastery: {}, modules: {} };

  CR.room = {
    code: '', project: 'normal', diff: 'novice', stageId: 'IG-2', mode: 'normal',
    alive: 15 * 60, // 房间 15 分钟
    isHost: true
  };

  /* ---------------- 工程模式（第 97 轮：W3 定义 / W2 消费） ----------------
     ?eng=1（默认开）→ 解锁全部关卡 / 封印 / 功能，供验收；?eng=0 → 回到正式口径。
     权威值优先取 W3 定义的 window.CR.engineerMode；W3 尚未落地时按 URL 兜底
     （兜底只在"上游没给值"时生效，不会覆盖 W3 的判定）。 */
  CR.engOn = function () {
    var v = w.CR && w.CR.engineerMode;
    if (v !== undefined && v !== null) return !!v;
    try { return !/[?&]eng=(0|off|false|no)\b/i.test(location.search); } catch (e) { return true; }
  };
  /** 工程模式角标（?eng=0 时不渲染任何东西） */
  CR.engBadge = function () {
    if (!CR.engOn()) return null;
    return h('span.ef-eng', { title: '工程模式：全部关卡 / 封印 / 功能已解锁（?eng=0 回到正式口径）' }, 'ENGINEER MODE');
  };

  /* 活动时间窗：官方活动的"活动期间 / 作战结束时间 / 剩余时间"是活的，
     这里在首次运行时按安装时刻生成一个窗口并存档（活动结束后自动续期），避免界面写死日期。 */
  CR.activityWindow = function () {
    var KEY = 'cuorong_actwin', now = Date.now(), win = null;
    try { win = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { win = null; }
    if (!win || !win.start || !win.end || win.end < now) {
      win = { start: now - 3 * 864e5, end: now + 12 * 864e5 + 3 * 36e5 + 59 * 6e4 };
      try { localStorage.setItem(KEY, JSON.stringify(win)); } catch (e) { }
    }
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    function fmt(ts, withYear) {
      var t = new Date(ts);
      return (withYear ? t.getFullYear() + '/' : '') + p2(t.getMonth() + 1) + '/' + p2(t.getDate()) + ' ' + p2(t.getHours()) + ':' + p2(t.getMinutes());
    }
    var left = Math.max(0, win.end - now);
    var d = Math.floor(left / 864e5), h = Math.floor(left % 864e5 / 36e5), m = Math.floor(left % 36e5 / 6e4);
    return {
      start: win.start, end: win.end,
      endText: fmt(win.end, true),
      periodText: fmt(win.start).replace('/', '.') + ' — ' + fmt(win.end).replace('/', '.'),
      remainText: d + ' 天 ' + p2(h) + ':' + p2(m)
    };
  };

  /* ---------------- 赛事热度等级需求（官方口径） ----------------
     官方「活动里程碑2」给出的是「等级(所需热度)」60 级链，每级的所需热度不是常数：
       1–5 级 60 / 6–10 级 70 / 11–15 级 80 / 16–20 级 90 / 21–30 级 100 / 31–40 级 110 / 41–60 级 120
     证据：文档/04-PRTS资料.md 第 74–102 行的完整奖励链。
     我方 heat.level 语义是「当前已达成的等级」（起始 1 级），exp 是本级内进度，
     因此从 level 升到 level+1 所需的参赛认证 = 官方第 (level+1) 级的所需热度。 */
  var HEAT_NEED = [];   // HEAT_NEED[lv] = 达到 lv 级所需热度（下标从 1 开始）
  (function () {
    var bands = [[1, 5, 60], [6, 10, 70], [11, 15, 80], [16, 20, 90], [21, 30, 100], [31, 40, 110], [41, 60, 120]];
    bands.forEach(function (b) { for (var lv = b[0]; lv <= b[1]; lv++) HEAT_NEED[lv] = b[2]; });
  })();
  CR.HEAT_MAX = 60;
  /** 从 level 级升到 level+1 级所需的参赛认证；已满级返回 0。 */
  CR.heatNeed = function (level) {
    var lv = Math.max(1, Math.floor(Number(level) || 1));
    return lv >= CR.HEAT_MAX ? 0 : (HEAT_NEED[lv + 1] || 60);
  };
  /** 达到 lv 级这一档奖励所需的参赛认证（官方表里的「所需热度」）。 */
  CR.heatNeedOfLevel = function (lv) {
    var n = Math.max(1, Math.min(CR.HEAT_MAX, Math.floor(Number(lv) || 1)));
    return HEAT_NEED[n] || 60;
  };

  function randCode() {
    var c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 6; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  }
  CR.newCode = randCode;

  /* ---------------- 顶部：房间编号 + 复制 ---------------- */
  function roomBar(opts) {
    opts = opts || {};
    var codeEl = h('b.code', { style: 'letter-spacing:.16em' }, CR.room.code);
    var bar = h('div.roombar', { style: 'position:absolute;' + (opts.style || 'right:60px;top:22px') },
      h('span.lbl', '房间编号'), codeEl,
      h('button.ak-pill.tealbtn', { onclick: function () { copy(CR.room.code); } }, '复制'));
    return bar;
  }
  function copy(t) {
    try { navigator.clipboard.writeText(t); } catch (e) {}
    w.K.toast('已复制：' + t);
  }

  /* ---------------- 席位卡 ---------------- */
  function seatCard(p, opts) {
    opts = opts || {};
    var isMe = !!opts.me;
    var check = opts.checked ? h('div.prepcheck', h('span.pc-ico'), h('span.pc-txt', '准备完成')) : null;
    /* .is-collab = 这个队友位是**单机 AI 协作**流程里的 AI 队友（玩家在匹配流程里自己选的）。
       联机房间在无对端时不会渲染资料卡，而是渲染「等待协作者加入」的空席位（见 room.js mateSeat）。
       探针 __uichk 用这两个类名区分「AI 队友」与「空席位」，互不混淆。 */
    var card = h('div.seatcard' + (isMe ? '.me' : '') + (opts.isCollabTeam ? '.is-collab' : ''),
      h('div.sc-lv', h('i', 'LV'), h('b', String(p.lv))),
      h('div.sc-face', { style: 'background-image:url(' + (isMe ? 'assets/captain.png' : 'assets/civil.png') + ')' }),
      h('div.sc-avatar', { style: 'background-image:url(' + (isMe ? w.K.opIcon('阿米娅') : w.K.opIcon('陈')) + ')' }),
      h('div.sc-online'),
      h('div.sc-info',
        h('div.sc-name', p.name + p.tag),
        h('div.sc-title', '平凡的博士'),
        h('div.sc-id', 'ID ' + p.id)),
      /* 联机时本机可能是协作者：由调用方通过 opts.role 指定身份文案 */
      isMe ? h('div.sc-role.host', opts.role || '房主') : (opts.role ? h('div.sc-role', opts.role) : null),
      !isMe && opts.onKick ? h('button.sc-btn.red', { onclick: opts.onKick }, '请离房间') : null,
      !isMe && opts.onChat ? h('button.sc-btn.ghost', { onclick: opts.onChat }, '交流') : null,
      check
    );
    return card;
  }

  /* ---------------- 底部跑马灯 ---------------- */
  var MARQUEE = 'Streaming Exclusively on BTUBE: Rhodes Island Icebreaker Games—RHODES ISLAND CHAMPS, TOGETHER WE FIGHT!  Sponsored by: RHODES ISLAND ICEBREAKER GAMES /// ';
  function marquee(text) {
    var t = (text || MARQUEE);
    return h('div.marquee', h('div.mq-track', h('span', t + t)));
  }

  /* ---------------- 顶部赛事条 ---------------- */
  function topStrip(left, right) {
    return h('div.topstrip',
      h('div.ts-left', left || ''),
      h('div.ts-right', right || ''));
  }

  /* ---------------- 玩家名片（结算用） ---------------- */
  function nameCard(p, side) {
    return h('div.namecard.' + side,
      h('div.nc-lv', h('i', 'LV'), h('b', String(p.lv))),
      h('div.nc-avatar', { style: 'background-image:url(' + w.K.opIcon('阿米娅') + ')' }),
      h('div.nc-body',
        h('div.nc-name', p.name + p.tag),
        h('div.nc-id', 'ID ' + p.id)),
      h('div.nc-deco', { style: 'background-image:url(' + (side === 'me' ? 'assets/captain.png' : 'assets/civil.png') + ')' })
    );
  }

  /* ---------------- 主行动按钮（红底白字 + 白边 + 水印） ---------------- */
  function actionBtn(label, onClick, opts) {
    opts = opts || {};
    return h('button.ak-action' + (opts.cls ? '.' + opts.cls : ''), { onclick: onClick },
      h('span.aa-ic', opts.icon || ''),
      h('span.aa-t', label),
      h('span.aa-mark', 'Rhodes Island'));
  }

  /* ==========================================================================
     引导系统（第 97 轮重做）
     --------------------------------------------------------------------------
     三个层次，**每一处都自带「关闭 / 不再提示」**：
       · CR.Guide.tour(steps)   新手引导：聚光灯分步引导（上一步 / 下一步 / 跳过 / 不再提示 / ×）
       · CR.Guide.empty(o)      空态引导：没有内容时的行动指引（右上角 × / 不再提示）
       · CR.Guide.tip(o)        操作提示：就地提示条（× / 不再提示）
       · CR.Guide.helpBtn(o)    速查入口「?」：列出本屏所有引导，可重放 / 一键重置
     记忆 localStorage['cr_guide_v97']：{ off:[id…] = 不再提示, seen:[id…] = 已看过 }
     「不再提示」是**每一条引导各自**的，不是全局静音 —— 关掉一条不影响别的。
     ========================================================================== */
  var GUIDE_KEY = 'cr_guide_v97';
  function guideState() { try { return JSON.parse(localStorage.getItem(GUIDE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function guideSave(s) { try { localStorage.setItem(GUIDE_KEY, JSON.stringify(s)); } catch (e) { } }
  function guideMark(kind, id) {
    if (!id) return;
    var s = guideState(); s[kind] = s[kind] || [];
    if (s[kind].indexOf(id) < 0) s[kind].push(id);
    guideSave(s);
  }
  function guideHas(kind, id) { var s = guideState(); return !!(id && (s[kind] || []).indexOf(id) >= 0); }
  function guideUnmark(kind, id) {
    var s = guideState(); s[kind] = (s[kind] || []).filter(function (x) { return x !== id; }); guideSave(s);
  }

  /* ---- 操作提示：钴蓝淡底提示条 + 「不再提示」 + 「×」 ---- */
  function guideTip(o) {
    o = o || {};
    if (o.id && guideHas('off', o.id)) return null;
    var tx = h('div.ti-tx');
    tx.innerHTML = (o.html != null ? o.html : String(o.text || ''));   /* 文案由本文件写死，含 <b>/<kbd> 等标注 */
    var root = h('div' + ('.ef-tip' + (o.plain ? '.plain' : '') + (o.cls ? '.' + o.cls : '')),
      { 'data-guide': 'tip', 'data-guide-id': o.id || '' },
      h('span.ti-ic', o.ic || 'i'),
      tx,
      h('div.ti-acts',
        o.never === false ? null : h('button.ef-never', {
          type: 'button', title: '以后不再显示这条提示',
          onclick: function () { guideMark('off', o.id); if (root.parentNode) root.parentNode.removeChild(root); }
        }, '不再提示'),
        h('button.ef-x', {
          type: 'button', title: '关闭这条提示', 'aria-label': '关闭提示',
          onclick: function () { guideMark('seen', o.id); if (root.parentNode) root.parentNode.removeChild(root); }
        }, '×')));
    return root;
  }

  /* ---- 空态引导：虚线框 + 图标 + 标题 + 说明 + 动作；关掉后留一行「重新显示」 ---- */
  function guideEmpty(o) {
    o = o || {};
    var off = o.id && guideHas('off', o.id);
    var acts = (off ? [] : (o.actions || [])).map(function (a) {
      return h('button.ef-btn.sm' + (a.signal ? '.signal' : '.ghost'), { type: 'button', onclick: a.onclick }, a.label);
    });
    var root = h('div.ef-empty' + (o.compact || off ? '.is-compact' : ''),
      { role: 'status', 'data-guide': 'empty', 'data-guide-id': o.id || '', 'data-guide-off': off ? '1' : '0' },
      !off && o.icon ? h('img.ee-ic', { src: o.icon, alt: '', 'aria-hidden': 'true' }) : null,
      h('div.ee-t', o.title || '暂无内容'),
      !off && o.en ? h('div.ee-en', o.en) : null,
      !off && o.hint ? h('div.ee-h', o.hint) : null,
      acts.length ? h('div.ee-acts', acts) : null,
      off ? h('button.ef-never', {
        type: 'button', style: 'margin-top:4px',
        onclick: function () {
          guideUnmark('off', o.id);
          var fresh = guideEmpty(o);
          if (root.parentNode) root.parentNode.replaceChild(fresh, root);
          if (o.restore) o.restore();
        }
      }, '重新显示这条引导') : null,
      h('button.ef-x.is-corner', {
        type: 'button', title: off ? '已设为不再提示' : '不再显示这条引导',
        onclick: function () { if (o.id) guideMark('off', o.id); if (o.restore) o.restore(); }
      }, '×'));
    return root;
  }

  /* ---- 新手引导：聚光灯 + 教练卡（Esc 关闭 / ←→ 翻页 / 跳过 / 不再提示） ---- */
  function guideTour(steps, o) {
    steps = (steps || []).filter(function (s) { return s && s.sel; });
    o = o || {};
    if (!steps.length) return null;
    if (o.id && !o.force && guideHas('off', o.id)) return null;
    var host = document.getElementById('stage') || document.body;
    var idx = 0;
    var hole = h('div.tv-hole');
    var card = h('div.tv-card');
    var root = h('div.ef-tour', { 'data-guide': 'tour', 'data-guide-id': o.id || 'tour' }, hole, card);
    function sc() { return (w.Stage && w.Stage.scale) || 1; }
    function rectOf(sel) {
      var el = (sel === 'body' || sel === ':root') ? null : document.querySelector(sel);
      if (!el) return null;
      var hr = host.getBoundingClientRect(), r = el.getBoundingClientRect(), k = sc();
      if (r.width < 2 || r.height < 2) return null;
      return { left: (r.left - hr.left) / k, top: (r.top - hr.top) / k, width: r.width / k, height: r.height / k };
    }
    var closed = false;
    function done(never) {
      if (closed) return;
      closed = true;
      if (o.id) { if (never) guideMark('off', o.id); else guideMark('seen', o.id); }
      if (root.parentNode) root.parentNode.removeChild(root);
      w.removeEventListener('keydown', onKey);
      if (offRoute) { try { offRoute(); } catch (e) { } }
      if (o.onDone) o.onDone();
    }
    var offRoute = null;
    function paint() {
      var st = steps[idx];
      var box = rectOf(st.sel);
      if (!box) {                       // 目标不存在 → 跳过这一步，避免死胡同
        if (idx < steps.length - 1) { idx++; return paint(); }
        return done(false);
      }
      var pad = 6;
      hole.style.left = (box.left - pad) + 'px'; hole.style.top = (box.top - pad) + 'px';
      hole.style.width = (box.width + pad * 2) + 'px'; hole.style.height = (box.height + pad * 2) + 'px';
      var dots = h('div.tv-dots', steps.map(function (s, i2) { return h('i' + (i2 === idx ? '.on' : '')); }));
      var prev = h('button.ef-btn.sm.ghost', { type: 'button', onclick: function () { if (idx > 0) { idx--; paint(); } } }, '‹ 上一步');
      var next = h('button.ef-btn.sm.signal', { type: 'button', onclick: function () { if (idx < steps.length - 1) { idx++; paint(); } else done(false); } },
        idx < steps.length - 1 ? '下一步 ›' : '开始使用 ✓');
      if (idx === 0) { prev.disabled = true; prev.style.opacity = '.45'; }
      clear(card);
      card.appendChild(h('div.tv-h',
        h('b', o.head || '新手引导 · HOW TO PLAY'),
        h('span.tv-num', (idx + 1) + ' / ' + steps.length),
        h('div.grow'),
        h('button.ef-x', { type: 'button', title: '关闭引导（Esc）', onclick: function () { done(false); } }, '×')));
      card.appendChild(h('div.tv-b',
        h('div.tv-t', st.title || ''),
        st.en ? h('div.tv-en', st.en) : null,
        h('div.tv-d', st.desc || '')));
      card.appendChild(h('div.tv-f',
        prev, next,
        h('button.ef-never', { type: 'button', onclick: function () { done(true); } }, '不再提示'),
        dots));
      /* 卡片位置：优先放目标右侧，放不下放下面，再放不下居中 */
      var W = 1920, H = 1080, CW = 440, CH = card.offsetHeight || 250;
      var x = box.left + box.width + 24, y = box.top + box.height / 2 - CH / 2;
      if (x + CW > W - 40) x = box.left - CW - 24;
      if (x < 40) { x = Math.min(Math.max(40, box.left), W - CW - 40); y = box.top + box.height + 20; }
      if (y + CH > H - 60) y = Math.max(90, H - 60 - CH);
      if (y < 90) y = 90;
      card.style.left = Math.round(x) + 'px'; card.style.top = Math.round(y) + 'px';
    }
    function onKey(e) {
      if (e.key === 'Escape') { done(false); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { if (idx < steps.length - 1) { idx++; paint(); } else done(false); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') { if (idx > 0) { idx--; paint(); } e.preventDefault(); }
    }
    host.appendChild(root);
    w.addEventListener('keydown', onKey);
    /* 切屏时自动收起（引导是「本屏」的东西，不该跟着跨屏漂浮） */
    try { offRoute = w.Router.onChange(function (name) { if (!o.screen || name !== o.screen) done(false); }); } catch (e) { }
    try { paint(); } catch (e) { if (w.console) w.console.warn('[guide] tour paint failed:', e && e.message); done(false); }
    return { el: root, close: function () { done(false); }, next: function () { if (idx < steps.length - 1) { idx++; paint(); } } };
  }

  /** 只在「第一次」（没看过、也没关过）时弹；headless 验收可强制 */
  function guideAutoTour(id, steps, o) {
    if (guideHas('off', id) || guideHas('seen', id)) return null;
    return guideTour(steps, Object.assign({ id: id }, o || {}));
  }

  /* ---- 速查入口「?」：列出本屏引导，可重放；也能一键重置全部 ---- */
  function guideHelpBtn(o) {
    o = o || {};
    return h('button.ef-help', {
      type: 'button', title: o.title || '查看操作指引 / 重放新手引导', 'aria-label': '操作指引',
      onclick: function () {
        var list = h('div.ef-guide-list');
        (o.items || []).forEach(function (it) {
          list.appendChild(h('button', { type: 'button', onclick: function () { w.K.closeModal && w.K.closeModal(); if (it.run) it.run(); } },
            h('span', { style: 'flex:1' }, it.label), h('i', it.en || '')));
        });
        list.appendChild(h('button', { type: 'button', onclick: function () { CR.Guide.reset(); if (o.onReset) o.onReset(); } },
          h('span', { style: 'flex:1' }, '重置全部引导（新手引导 / 空态 / 提示都会重新出现）'), h('i', 'RESET')));
        var body = h('div', null,
          guideTip({ id: 'help-modal', plain: true, text: '下面每一条都可以重放；「重置全部引导」会清掉本机记录的「不再提示」。' }),
          h('div', { style: 'height:12px' }),
          list);
        w.K.modal({ title: '操作指引 · GUIDE', width: 760, body: body, buttons: [{ label: '关闭', kind: 'primary' }] });
      }
    }, '?');
  }

  CR.Guide = {
    tip: guideTip, empty: guideEmpty, tour: guideTour, autoTour: guideAutoTour, helpBtn: guideHelpBtn,
    off: function (id) { guideMark('off', id); },
    show: function (id) { guideUnmark('off', id); },
    isOff: function (id) { return guideHas('off', id); },
    reset: function () { guideSave({}); w.K.toast('引导已重置：下次进入各屏会重新出现'); }
  };

  /* ==========================================================================
     玩法说明（HOW TO PLAY）· 第 97 轮补全：2 页 → 14 页
     --------------------------------------------------------------------------
     来源：**素材工程里热更包解包产物**
       素材工程/coop_outer_unpack/arts/guidebookpages/[pack]multiv3/
       entry_1/2 · team_1/2 · match_1..6 · squad_1/2 · manual_1/2  —— 共 14 张官方整页
       （第 94 轮只接了 manual_1/2 两页；其余 12 页一直躺在解包目录里没人用）
     这 14 张已随包放在 游戏/assets/ui/multi/（文件名逐一对应，**未作任何改写 / 裁切**）。
     官方把 16:9 的整页压成 1024²，展示时拉回 16:9（见参考项目 ui/guide.js 顶部注释）。
     ========================================================================== */
  CR.GUIDE_SRC = '素材工程/coop_outer_unpack/arts/guidebookpages/[pack]multiv3';
  CR.GUIDE_PAGES = [
    { key: 'entry-1', ch: '入门',     cn: '罗德健将，协力共竞',  en: 'HOW TO PLAY',       src: 'assets/ui/multi/entry_1.png' },
    { key: 'entry-2', ch: '入门',     cn: '赛场大厅',            en: 'LOBBY',             src: 'assets/ui/multi/entry_2.png' },
    { key: 'team-1',  ch: '组队参赛', cn: '组队参赛通道',        en: 'ASSEMBLE TEAM',     src: 'assets/ui/multi/team_1.png' },
    { key: 'team-2',  ch: '组队参赛', cn: '房间内',              en: 'IN ROOM',           src: 'assets/ui/multi/team_2.png' },
    { key: 'match-1', ch: '匹配参赛', cn: '匹配参赛通道',        en: 'FIND MATCH',        src: 'assets/ui/multi/match_1.png' },
    { key: 'match-2', ch: '匹配参赛', cn: '项目的解锁',          en: 'UNLOCK',            src: 'assets/ui/multi/match_2.png' },
    { key: 'match-3', ch: '匹配参赛', cn: '游玩身份 · 互选模式', en: 'IDENTITY / EXCHANGE', src: 'assets/ui/multi/match_3.png' },
    { key: 'squad-1', ch: '编队准备', cn: '如何配置合适的队伍',  en: 'SQUAD',             src: 'assets/ui/multi/squad_1.png' },
    { key: 'squad-2', ch: '编队准备', cn: '比赛风格指南',        en: 'PLAYING STYLE',     src: 'assets/ui/multi/squad_2.png' },
    { key: 'prep-1',  ch: '赛前准备', cn: '① 干员协调',          en: 'PREP 1 · OPERATOR', src: 'assets/ui/multi/match_4.png' },
    { key: 'prep-2',  ch: '赛前准备', cn: '② 组建阵容',          en: 'PREP 2 · LINEUP',   src: 'assets/ui/multi/match_5.png' },
    { key: 'prep-3',  ch: '赛前准备', cn: '最终确认',            en: 'PREP FINAL',        src: 'assets/ui/multi/match_6.png' },
    { key: 'mileage', ch: '赛季手册', cn: '共竞里程 · 称号',     en: 'SEASON MANUAL',     src: 'assets/ui/multi/manual_1.png' },
    { key: 'photo',   ch: '赛季手册', cn: '选手影集',            en: 'PLAYER ALBUM',      src: 'assets/ui/multi/manual_2.png' }
  ];
  CR.guideIndexOf = function (key) {
    for (var i = 0; i < CR.GUIDE_PAGES.length; i++) if (CR.GUIDE_PAGES[i].key === key) return i;
    return -1;
  };
  CR.openManual = function (key) {
    var pages = CR.GUIDE_PAGES, n = pages.length;
    var i = CR.guideIndexOf(key); if (i < 0) i = 0;
    var img = h('img', { alt: '', draggable: 'false', style: 'display:block;width:100%;height:auto;background:#fff' });
    var stage = h('div', { style: 'position:relative;width:100%;aspect-ratio:16/9;background:#fff;overflow:hidden;border:1px solid var(--ef-ink)' }, img);
    var kicker = h('div.ef-kicker');
    var title = h('div', { style: 'font-size:27px;font-weight:800;color:var(--ef-ink);line-height:1.25' });
    var note = h('div', { style: 'font-size:12px;color:var(--ef-ink-3);margin-top:5px' });
    var num = h('div.ef-num', { style: 'font-size:22px;font-weight:800;color:var(--ef-ink)' });
    var dots = h('div', { style: 'display:flex;gap:5px;flex-wrap:wrap;align-items:center' });
    var chapters = [];
    pages.forEach(function (p) { if (chapters.indexOf(p.ch) < 0) chapters.push(p.ch); });
    var chList = h('div', { style: 'display:flex;flex-direction:column;gap:5px;width:186px;flex:none' });
    var chBtns = [];
    chapters.forEach(function (c) {
      var first = CR.guideIndexOf(pages.filter(function (p) { return p.ch === c; })[0].key);
      var b = h('button.ef-btn.sm.ghost', {
        type: 'button', style: 'justify-content:flex-start;letter-spacing:.04em;text-transform:none;font-size:14px',
        onclick: function () { i = first; paint(); }
      }, c);
      chBtns.push({ el: b, ch: c });
      chList.appendChild(b);
    });
    var prev = h('button.ef-btn.sm.ghost', { type: 'button', 'aria-label': '上一页', onclick: function () { i = (i - 1 + n) % n; paint(); } }, '‹ 上一页');
    var next = h('button.ef-btn.sm.signal', { type: 'button', 'aria-label': '下一页', onclick: function () { i = (i + 1) % n; paint(); } }, '下一页 ›');
    /* 操作提示（可关闭 / 不再提示）：键盘翻页说明 */
    var tip = guideTip({ id: 'manual-reader', text: '← → 翻页，Esc 关闭；左侧按章节跳转。全部 14 页均为官方原页，未作改写。' });
    var body = h('div', { 'data-manual-reader': '1', style: 'background:var(--ef-paper-2);color:var(--ef-ink);padding:18px 20px' },
      h('div', { style: 'display:flex;align-items:flex-end;gap:16px;padding-bottom:10px;border-bottom:1px solid var(--ef-ink)' },
        h('div', { style: 'flex:1 1 auto;min-width:0' }, kicker, title, note),
        h('div', { style: 'text-align:right;flex:none' }, num, h('div.ef-kicker', 'OFFICIAL PAGES'))),
      h('div', { style: 'display:flex;gap:16px;margin-top:16px' }, chList, h('div', { style: 'flex:1 1 auto;min-width:0' }, stage)),
      h('div', { style: 'display:flex;align-items:center;gap:12px;margin-top:14px' }, prev, dots, h('div.grow'), next),
      tip ? h('div', { style: 'margin-top:12px' }, tip) : null);
    function paint() {
      var p = pages[i];
      if (img.getAttribute('src') !== p.src) img.setAttribute('src', p.src);
      img.alt = p.cn;
      kicker.textContent = p.ch + ' · ' + p.en;
      title.textContent = p.cn;
      note.textContent = '官方玩法说明原页 · 来源 ' + CR.GUIDE_SRC + ' · 页面 ' + (i + 1) + ' / ' + n;
      num.textContent = (i + 1) + ' / ' + n;
      clear(dots);
      for (var k = 0; k < n; k++) {
        dots.appendChild(h('i', {
          style: 'display:block;width:' + (k === i ? '26px' : '18px') + ';height:5px;background:' +
            (k === i ? 'var(--ef-signal)' : 'var(--ef-line-2)') + ';cursor:pointer',
          title: pages[k].cn,
          onclick: (function (kk) { return function () { i = kk; paint(); }; })(k)
        }));
      }
      chBtns.forEach(function (c) {
        var on = c.ch === p.ch;
        c.el.style.background = on ? 'var(--ef-signal)' : 'transparent';
        c.el.style.color = on ? 'var(--ef-signal-ink)' : 'var(--ef-ink)';
        c.el.style.boxShadow = on ? 'inset 0 0 0 1px var(--ef-ink)' : 'inset 0 0 0 1px var(--ef-line-2)';
      });
    }
    paint();
    w.K.modal({ title: '玩法说明 · HOW TO PLAY（14 页官方原页）', width: 1240, body: body, buttons: [{ label: '关闭', kind: 'primary' }] });
    function onKey(e) {
      if (e.key === 'Escape') { done(); }
      else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { i = (i - 1 + n) % n; paint(); }
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { i = (i + 1) % n; paint(); }
      else return;
      e.preventDefault();
    }
    var done = function () { w.removeEventListener('keydown', onKey); };
    w.addEventListener('keydown', onKey);
    var mo = new MutationObserver(function () {
      if (!document.getElementById('modal') || !document.getElementById('modal').classList.contains('on')) { done(); mo.disconnect(); }
    });
    mo.observe(document.getElementById('modal') || document.body, { attributes: true, attributeFilter: ['class'] });
  };

  /* ---------------- 干员立绘/头像 辅助 ---------------- */
  function opHalfBody(name) { return w.K.opArt(name); }
  function opPortrait(name) { return w.K.opIcon(name); }

  w.UICommon = {
    roomBar: roomBar, seatCard: seatCard, marquee: marquee, topStrip: topStrip,
    nameCard: nameCard, actionBtn: actionBtn, copy: copy,
    opHalfBody: opHalfBody, opPortrait: opPortrait,
    tip: function (o) { return CR.Guide.tip(o); },
    empty: function (o) { return CR.Guide.empty(o); },
    helpBtn: function (o) { return CR.Guide.helpBtn(o); }
  };
})(window);
