/* ==========================================================================
   促融共竞 · 赛前准备全流程
   干员协调(高/低顺位) → 组建上场阵容 → 技能 → 模组 → 准备就绪
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, $ = w.K.$, clear = w.K.clear;
  var CR = w.CR, C = w.UICommon, S = w.Store.S;

  /* ==========================================================================
     联机钩子接线（第 88 轮：备赛刷新恢复）
     --------------------------------------------------------------------------
     与 battle-screen 同理：net.js 的 'resumed' 是服务器控制帧事件，刷新页面后它在
     「路由还停在 room、prep 界面还没 build()」的时候就发出来，而控制帧事件没有补投机制
     —— 在 build() 里注册监听，刷新场景必然错过。所以模块级先接住（PREP_RESUME），
     build() 执行时再把本页的处理挂到 PREP_HOOK，并在 onEnter 里消费。
     window.__prepHooks 报告钩子**真实生效**的次数。
     ========================================================================== */
  var PREP_RESUME = { data: null, at: 0, seen: 0, applied: 0, replays: 0, reinits: 0, initRecv: 0, lateSel: 0, ttl: 120000 };
  var PREP_HOOK = { onResumed: null };
  var PEND_SEL = [];              // 早到的对端选人帧（本页还没建好 P 时先排队）
  w.__prepHooks = PREP_RESUME;


  /* ============================ 干员档案 ============================ */
  var BY_ID = {}, BY_NAME = {};
  (w.GD_OPS || []).forEach(function (o) { BY_ID[o.id] = o; BY_NAME[o.name] = o; });
  CR.opById = function (id) { return BY_ID[id]; };
  CR.opByName = function (n) { return BY_NAME[n]; };
  CR.allOps = function () { return w.GD_OPS || []; };

  /** 干员可用技能（最多 3） */
  /** 技能档位：0-6 = 等级 1-7，7/8/9 = 专一/专二/专三 */
  CR.MASTERY_LABEL = ['Lv1', 'Lv2', 'Lv3', 'Lv4', 'Lv5', 'Lv6', 'Lv7', '专一', '专二', '专三'];
  /* 专精角标：PRTS 素材（96x87 大图 / 22x20 角标），mi = 0..3（0 = 未专精） */
  CR.masteryIconUrl = function (mi, big) {
    if (!(mi >= 1 && mi <= 3)) return null;
    return 'assets/ui/mastery/mastery_' + mi + (big ? '' : '_small') + '.png';
  };
  CR.opSkills = function (op, mastery) {
    if (!op) return [];
    var mi = (mastery == null ? 3 : mastery);
    var list = (op.skills || []).slice(0, 3);
    return list.map(function (s, i) {
      var sd = (w.GD_SKILLS || {})[s.sid] || {};
      var lv = (sd.levels && sd.levels[Math.min(6 + mi, sd.levels.length - 1)]) || null;
      var use = lv || sd;
      return {
        sid: s.sid, idx: s.idx || (i + 1), name: use.name || sd.name || ('技能' + (i + 1)),
        desc: use.desc || sd.desc || '', raw: sd.raw || '',
        spCost: use.spCost, initSp: use.initSp, dur: use.dur,
        charge: use.charge || sd.charge, trig: use.skillType || sd.trig,
        rangeId: use.rangeId || sd.rangeId,
        bb: use.bb || sd.bb || {}, eff: use.eff || sd.eff || {},
        level: 6 + mi, mastery: mi, levels: sd.levels || []
      };
    });
  };
  /** 干员模组（ORIGINAL + 专属） */
  CR.opModules = function (op) {
    var list = (w.GD_MODULES || {})[op && op.id] || [];
    return list;
  };
  /* ---------------- 官方技能 / 模组图标 ---------------- */
  var ICON_OK = null, ICON_FILE = {}, MOD_FILE = {};
  function loadIconIndex() {
    if (ICON_OK !== null) return ICON_OK;
    ICON_OK = false;
    try {
      var a = new XMLHttpRequest(); a.open('GET', 'assets/skills/by-skill.json', false); a.send();
      if (a.status === 200 || a.status === 0) ICON_FILE = JSON.parse(a.responseText) || {};
      var b = new XMLHttpRequest(); b.open('GET', 'assets/modules/index.json', false); b.send();
      if (b.status === 200 || b.status === 0) MOD_FILE = JSON.parse(b.responseText) || {};
      ICON_OK = true;
    } catch (e) { ICON_OK = false; }
    return ICON_OK;
  }
  /** 技能图标 URL（官方素材；缺失返回 null） */
  CR.skillIconUrl = function (sid, idx) {
    if (!loadIconIndex()) return null;
    var k1 = sid + '[' + (idx || 1) + ']';
    var f = ICON_FILE[k1] || ICON_FILE[sid];
    return f ? 'assets/skills/' + f : null;
  };
  /** 模组图标 URL */
  CR.moduleIconUrl = function (iconName) {
    if (!iconName || iconName === 'original') return null;
    if (!loadIconIndex()) return null;
    var f = MOD_FILE[iconName];
    return f ? 'assets/modules/' + f : null;
  };

  /** 技能图标：优先官方素材，缺失时用确定性几何图形 */
  var GLYPH = ['◎', '✦', '◈', '▲', '❖', '◆', '✚', '⬢', '☰', '✧', '◉', '⬟'];
  var HUES = [10, 200, 45, 280, 150, 330, 25, 190, 90, 240];
  function skillIcon(op, sk, i) {
    var seed = 0, s = (op.id + (sk ? sk.sid : i));
    for (var k = 0; k < s.length; k++) seed = (seed * 31 + s.charCodeAt(k)) >>> 0;
    var hue = HUES[seed % HUES.length], g = GLYPH[(seed >> 3) % GLYPH.length];
    return h('div.sl-icon', {
      style: 'background:radial-gradient(circle at 34% 30%, hsl(' + hue + ',85%,72%), hsl(' + hue + ',78%,44%) 62%, hsl(' + hue + ',70%,26%));' +
        'border-radius:' + ((seed % 2) ? '50%' : '6px') + ';display:flex;align-items:center;justify-content:center;' +
        'color:#fff;font-size:30px;text-shadow:0 1px 4px rgba(0,0,0,.5);width:68%;height:68%'
    }, g);
  }
  CR.skillIcon = skillIcon;

  /* ============================ 编队（高/低顺位） ============================ */
  var OPMAP = {};
  (w.GD_OPS || []).forEach(function (o) { if (o && o.id) OPMAP[o.id] = o; });
  function opScore(o) { return (o.rar || 1) * 10 - (o.cost || 20) * 0.1; }
  CR.defaultRoster = function (project) {
    var pool = (w.GD_OPS || []).filter(function (o) {
      if (!o.id || !o.name) return false;
      if (/^char_\d+_token/.test(o.id)) return false;
      if (w.CR_HAS_ART && !w.CR_HAS_ART[o.id]) return false;   // 排除无立绘干员
      return true;
    });
    pool = pool.slice().sort(function (a, b) { return opScore(b) - opScore(a); });
    var high = pool.slice(0, 10).map(function (o) { return o.id; });
    var low = pool.slice(10, 30).map(function (o) { return o.id; });
    return { high: high, low: low };
  };
  /** 老存档里可能有已删除/无立绘的干员（例如 Misery），读取时统一剔除 */
  function sanitizeRoster(r) {
    if (!r) return r;
    var fix = function (arr) {
      return (arr || []).filter(function (id) {
        if (!id) return false;
        if (!OPMAP[id]) return false;
        if (w.CR_HAS_ART && !w.CR_HAS_ART[id]) return false;
        return true;
      });
    };
    var h0 = fix(r.high), l0 = fix(r.low);
    if (h0.length !== (r.high || []).length || l0.length !== (r.low || []).length) {
      r.high = h0; r.low = l0;
      w.Store.save();
    }
    return r;
  }
  CR.sanitizeRoster = sanitizeRoster;
  CR.getRoster = function (project) {
    if (!S.squads[project] || (!S.squads[project].high.length && !S.squads[project].low.length)) {
      S.squads[project] = CR.defaultRoster(project);
      w.Store.save();
    }
    return sanitizeRoster(S.squads[project]);
  };

  /* ============================ 准备流程状态 ============================ */
  CR.prep = CR.prep || {};
  CR.beginPrep = function () {
    var project = CR.room.project;
    var mine = CR.getRoster(project);
    var lan = CR.lan;
    var netOn = !!(lan && lan.active);
    // 联机：对端编队来自服务器上报；等待期间先用确定性派生占位，收到后重建
    if (netOn && lan.peerRoster && (lan.peerRoster.high || []).length) {
      CR.mateRoster = {
        _p: project, _net: true,
        high: lan.peerRoster.high.slice(),
        low: (lan.peerRoster.low || []).slice()
      };
    } else if (netOn && (!CR.mateRoster || CR.mateRoster._p !== project || !CR.mateRoster._net)) {
      CR.mateRoster = { _p: project, _net: true, _wait: true,
        high: mine.high.slice(), low: mine.low.slice() };
    }
    // 协作者编队（AI：与玩家有部分重叠，用于演示协调机制）
    /* shuffled 必须在外层声明：下面生成候选池时还要用它，只在 if 里 var 会变成 undefined（会抛 slice 错误） */
    var shuffled = (CR.mateRoster && CR.mateRoster._shuffled) || null;
    if (!netOn && (!CR.mateRoster || CR.mateRoster._p !== project)) {
      var pool = (w.GD_OPS || []).filter(function (o) { return o.id; });
      /* 第 111 轮 · 重做干员逻辑：AI 阵容与玩家**零重复**（用户口径：两方干员不能重复）。
         不再制造高顺位重复来演示协调 —— 场上唯一由引擎硬校验兜底，AI 也不浪费选位。 */
      var takenMine = {};
      (mine.high || []).concat(mine.low || []).forEach(function (id) { takenMine[id] = 1; });
      shuffled = pool.filter(function (o) { return !takenMine[o.id]; }).slice().sort(function () { return Math.random() - 0.5; });
      var mateHigh = shuffled.slice(0, 10).map(function (o) { return o.id; });
      CR.mateRoster = { _p: project, high: mateHigh, low: shuffled.slice(10, 30).map(function (o) { return o.id; }), _shuffled: shuffled };
    }
    if (!shuffled) {
      shuffled = (w.GD_OPS || []).filter(function (o) { return o.id; }).slice().sort(function () { return Math.random() - 0.5; });
    }
    var dupHigh = mine.high.filter(function (id) { return CR.mateRoster.high.indexOf(id) >= 0; });
    // 联机时断线/迟到也不卡住：没有可协调项就直接进编排
    if (netOn && CR.mateRoster._wait && dupHigh.length) dupHigh = [];
    var P = {
      project: project,
      net: netOn,
      step: dupHigh.length ? 'coordinate' : 'lineup',
      dupHigh: dupHigh,
      rounded: {},
      myHigh: mine.high.slice(),
      mateHigh: CR.mateRoster.high.slice(),
      remain: dupHigh.slice(),
      /* 出手权：单机恒为「我」；联机必须按绝对阵营分派，否则两端同时以为轮到自己 →
         同时点同一张卡、互相等对方，协调步直接死锁（本轮 __lan2 实测）。 */
      turn: (netOn && (CR.lan && CR.lan.side) === 'B') ? 'mate' : 'me',
      pickLog: [],
      lineup: [],
      candidates: [],
      skillSel: {}, mastery: {}, modules: {},
      ready: false,
      turnSide: 'A',        // 联机：出手权先给房主（A），两端一致
      countdown: 90
    };
    // 低顺位池：抽一半 + 2~6 名临时招募
    var lowPool = mine.low.filter(function (id) { return CR.mateRoster.low.indexOf(id) < 0; });
    var half = lowPool.slice().sort(function () { return Math.random() - 0.5; }).slice(0, Math.max(1, Math.ceil(lowPool.length / 2)));
    var extra = shuffled.slice(40, 40 + 2 + Math.floor(Math.random() * 5)).map(function (o) {
      return { id: o.id, temp: true };
    });
    P.candidates = extra.concat(half.map(function (id) { return { id: id, temp: false }; }));
    // 默认取前 6 名组成上场阵容
    P.lineup = P.candidates.slice(0, 6).map(function (c) { return c.id; });
    if (P.lineup.length < 6) {
      mine.high.slice(0, 6 - P.lineup.length).forEach(function (id) { if (P.lineup.indexOf(id) < 0) P.lineup.push(id); });
    }
    P.candidates.forEach(function (c) {
      if (P.skillSel[c.id] == null) {
        var o0 = CR.opById(c.id);
        var n0 = o0 ? Math.min(3, (o0.skills || []).length) : 1;
        P.skillSel[c.id] = Math.max(0, n0 - 1);       // 默认携带最后一个技能
      }
      if (P.mastery[c.id] == null) P.mastery[c.id] = 3;   // 默认专三
      /* 默认带上该干员的第一个模组（官方：有模组就用，没有就空着） */
      if (P.modules[c.id] == null) {
        var _ms = CR.opModules(CR.opById(c.id) || {}) || [];
        P.modules[c.id] = (_ms[0] && (_ms[0].key || _ms[0].id)) || null;
      }
    });
    CR.prep = P;
    return P;
  };

  /* ============================ 界面 ============================ */
  function build() {
    var el = h('div');
    el.appendChild(h('div.raceBG'));                 // 官方斜纹底（原来漏了，所以备赛页看起来光秃秃）
    el.appendChild(h('div.watermark', { style: 'right:-30px;bottom:120px;font-size:120px;transform:rotate(-4deg)' }, 'ICEBREAKER GAMES'));
    var P = null;
    var top = h('div.prepTop');
    var body = h('div.prepBody');
    var cdEl = h('div.prepCountdown');
    /* 倒计时容器（第 5C 轮）：原来 cdEl 直接挂在屏根上，用的是
       .prepCountdown{left:50%;top:14px} —— 正正压在 72px 高的顶栏中间，
       看上去就是顶栏里悬着一个方块（用户报的「最终准备 UI 错位」）。
       这里包一层定位容器挪到 hero 横幅右端，并补一个「备赛倒计时」小标签。 */
    var cdWrap = h('div.prepCdWrap', h('span.pcd-lab', '备赛倒计时'), cdEl);
    var timer = null, tutorial = 0;

    function tick() {
      if (!P) return;
      if (tutorial) return;
      if (RS.deadline) P.countdown = Math.max(0, Math.round((RS.deadline - Date.now()) / 1000));
      P.countdown = Math.max(0, P.countdown - 1);
      cdEl.textContent = String(P.countdown);
      if (P.countdown === 0 && !P.ready) doReady(true);
      /* 自愈兜底（第 5C 轮）：单机局里只要我方已经 ready，就必须推进到 loading。
         它挡住「toast / 重绘 / 浏览器把隐藏页定时器降频」等任何可能让
         setTimeout(goLoading) 丢失的情况 —— 用户原话是「准备了但是游戏没有开始」，
         这条兜底保证「双方 ready → loading → battle」在单机下是必然的。 */
      if (!netOn() && P.ready && !RS.advanced) advanceIfBoth();
    }

    /* 干员默认配置：技能取最后一个、专精专三、模组取该干员的第一个（没有模组就留空） */
    function ensureOpDefaults(id) {
      if (!id) return;
      var o = CR.opById(id);
      if (P.skillSel[id] == null) {
        var n0 = o ? Math.min(3, (o.skills || []).length) : 1;
        P.skillSel[id] = Math.max(0, n0 - 1);
      }
      if (P.mastery[id] == null) P.mastery[id] = 3;
      if (P.modules[id] === undefined) {
        var ms = CR.opModules(o || {}) || [];
        P.modules[id] = (ms[0] && (ms[0].key || ms[0].id)) || null;
      }
    }

    function render() {
      clear(top); clear(body);
      /* 每次渲染都补齐默认值：阵容/协作者阵容里任何还没配置过的干员都补上 */
      (P.lineup || []).forEach(ensureOpDefaults);
      ((CR.mateRoster && CR.mateRoster.high) || []).forEach(ensureOpDefaults);
      var meta = w.CR_LEVEL_BY_ID[CR.room.stageId];
      var dl = CR.diffInfo(CR.room.diff);
      top.appendChild(h('button.pt-back', { onclick: function () { if (P.step === 'lineup') { w.Router.go('room', { view: 'pick' }); } else if (P.step === 'config') { P.step = 'lineup'; render(); } else if (P.step === 'final') { P.step = 'config'; render(); } else { w.Router.go('room', { view: 'pick' }); } } }, '‹ 上一步'));
      top.appendChild(h('div.pt-sep'));
      /* 图标与选图页统一（第 5C 轮）：emoji 🔍 换成纯 CSS 放大镜 .ef-magnifier（见 kit.css 5C.1） */
      top.appendChild(h('button.pt-map', { type: 'button', title: '查看关卡详情',
        onclick: function () { if (CR.openStageDetail) CR.openStageDetail(meta.id, el); else w.K.toast(meta.id + ' ' + meta.name); } },
        h('i.ef-magnifier', { 'aria-hidden': 'true' }), '查看地图'));
      top.appendChild(h('div.pt-sep'));
      top.appendChild(h('span.stagebar', { style: 'height:52px;font-size:20px' }, meta.id + ' ' + meta.name));
      /* 第 94 轮：难度色做底 + 白字在纸面上只有 2.4:1，统一交样式表（墨底 + 黄点） */
      top.appendChild(h('span.league', dl.cn));
      top.appendChild(h('div.grow'));
      top.appendChild(h('span', { style: 'font-size:15px;color:var(--ef-ink-3)' }, '当前延迟 15ms'));
      top.appendChild(C.helpBtn({
        title: '操作指引',
        items: [
          { label: '官方：① 干员协调', en: 'PREP 1', run: function () { CR.openManual('prep-1'); } },
          { label: '官方：② 组建阵容', en: 'PREP 2', run: function () { CR.openManual('prep-2'); } },
          { label: '官方：最终确认', en: 'FINAL', run: function () { CR.openManual('prep-3'); } }
        ]
      }));
      var _eb = CR.engBadge ? CR.engBadge() : null;
      if (_eb) top.appendChild(_eb);

      var side = h('div.prepSide');
      ['◈', '☰', '✦', '▤', '⚙'].forEach(function (g, i) {
        side.appendChild(h('div.ps' + (i === (P.step === 'coordinate' ? 0 : P.step === 'lineup' ? 1 : P.step === 'config' ? 2 : 3) ? '.on' : ''), g));
      });
      body.appendChild(side);
      // 备赛页 hero 横幅：让每个步骤都有统一的视觉锚点
      /* hero 底图：原来用 assets/banner02.jpg（**自带活动日期文字**，压在暗底上像没做完的图），
         97 轮换成官网无字 KV（assets/ui/endfield/ef-kv-nature.jpg）。 */
      body.appendChild(h('div.prepHero',
        h('div.ph-bg', { style: 'background-image:url(assets/ui/endfield/ef-kv-nature.jpg)' }),
        h('div.ph-tx',
          h('b', meta.id + ' ' + meta.name),
          h('span', CR.projInfo(CR.room.project).cn + ' · ' + dl.cn + ' · ' +
            ({ coordinate: '第一步 · 高优先干员协调', lineup: '第二步 · 组建上场阵容', config: '第三步 · 干员技能与模组', final: '最后准备' }[P.step] || '备赛')))));

      if (P.step === 'coordinate') renderCoordinate();
      else if (P.step === 'lineup') renderLineup();
      else if (P.step === 'config') renderConfig();
      else renderFinal();
    }

    var prepMain = null;
    function main() { prepMain = h('div.prepMain'); body.appendChild(prepMain); return prepMain; }

    /* ---------- 干员协调 ---------- */
    function renderCoordinate() {
      /* 兜底：remain 已空却还停在协调步（例如对端编队帧迟到/丢失）时直接跳到编排，别把页面留在死状态 */
      if (P && !(P.remain || []).length && (P.dupHigh || []).length) { P.step = 'lineup'; renderLineup(); return; }
      var m = main();
      m.appendChild(h('div.prepTitle', '高优先干员协调'));
      m.appendChild(h('div', { style: 'font-size:18px;color:var(--ef-ink-2);margin-top:10px' },
        '为了双方使用不同阵容合作参赛，需要对重复的干员进行协调。'));
      var info = h('div', { style: 'display:flex;align-items:center;gap:20px;margin-top:20px;background:var(--ef-paper-2);padding:18px 24px;border:1px solid var(--ef-line)' },
        h('span', { style: 'font-size:22px;font-weight:800;color:var(--ef-ink);background:var(--ef-signal);padding:0 10px' }, '剩余 ' + P.remain.length + ' 名待协调'),
        netOn() ? h('span', { style: 'font-size:18px;font-weight:700;color:' + (isMyTurn() ? 'var(--ef-ink)' : 'var(--ef-ink-3)') },
          isMyTurn() ? '● 轮到你出手' : '○ 等待协作者出手…') : null,
        h('span', { style: 'font-size:18px;color:var(--ef-ink-2)' }, '双方轮流选取希望保留的干员；轮到自己时可选择「让对方先选」。'),
        netOn() ? h('span', { style: 'font-size:20px;font-weight:700;color:' + (isMyTurn() ? 'var(--ef-ink)' : 'var(--ef-ink-3)') },
          isMyTurn() ? '▶ 轮到你选择' : '等待协作者选择…') : null);
      m.appendChild(info);

      /* 两栏：左边待协调卡片（放大、居中），右边双方归属一览
         —— 原来只有几张小卡贴在左上角，整屏空得像坏页面 */
      var wrap = h('div', { style: 'display:flex;gap:26px;margin-top:22px;align-items:flex-start' });
      var gridHost = h('div', { style: 'flex:1 1 auto;background:var(--ef-paper-2);border:1px solid var(--ef-line);padding:22px 26px;min-height:430px' });
      gridHost.appendChild(h('div', { style: 'font-size:19px;font-weight:800;color:var(--ef-ink)' }, '待协调干员 ' + P.remain.length + ' 名'));
      var grid = h('div', { style: 'display:flex;flex-wrap:wrap;gap:18px;margin-top:20px;justify-content:center' });
      P.dupHigh.forEach(function (id) {
        var o = CR.opById(id); if (!o) return;
        var owner = P.rounded[id];
        var card = h('div.pcard' + (owner ? '.sel' : ''), { style: 'width:176px;height:268px' });
        card.appendChild(h('div.pc-handle'));
        card.appendChild(h('div.pc-art', { style: 'background-image:url(' + w.K.opIcon(o.name) + ')' }));
        card.appendChild(h('div.pc-name', o.name));
        card.appendChild(h('div.pc-bar', { style: 'background:' + (owner === 'me' ? 'var(--ef-ink)' : owner === 'mate' ? 'var(--ef-oxblood)' : 'var(--ef-line-2)') }));
        if (owner) card.appendChild(h('div', { style: 'position:absolute;left:0;top:0;right:0;background:' + (owner === 'me' ? 'var(--ef-ink)' : 'var(--ef-oxblood)') + ';color:#fff;font-size:13px;text-align:center;padding:2px 0;z-index:3' }, owner === 'me' ? '已归我方' : '协作者保留'));
        else card.appendChild(h('div', { style: 'position:absolute;left:0;top:0;right:0;background:var(--ef-ink);color:var(--ef-signal-lit);font-size:13px;text-align:center;padding:2px 0;z-index:3' }, '点击选择'));
        if (!owner) {
          if (!netOn() || isMyTurn()) card.addEventListener('click', function () { pickOp(id); });
          else card.style.opacity = '.5';
        }
        grid.appendChild(card);
      });
      if (!P.dupHigh.length) {
        /* 空态引导（可关闭 / 不再提示）：没有重复干员时给一条明确的下一步 */
        grid.appendChild(h('div', { style: 'width:100%;max-width:640px;margin:40px auto 0' }, C.empty({
          id: 'prep-nodup', title: '没有重复的高优先干员', en: 'No Duplicate',
          hint: '双方高顺位没有撞车，无需协调，直接进入下一步即可。',
          actions: [{ label: '组建上场阵容 →', signal: true, onclick: function () { P.step = 'lineup'; render(); } }],
          restore: function () { render(); }
        })));
      }
      gridHost.appendChild(grid);
      wrap.appendChild(gridHost);

      var right = h('div', { style: 'width:392px;flex:none;display:flex;flex-direction:column;gap:14px' });
      right.appendChild(ownerPanel('我方保留', 'me', 'var(--ef-ink)'));
      right.appendChild(ownerPanel('协作者保留', 'mate', 'var(--ef-oxblood)'));
      right.appendChild(h('div', { style: 'background:var(--ef-paper-2);border:1px solid var(--ef-line);padding:16px 18px;font-size:14.5px;line-height:1.95;color:var(--ef-ink-2)' },
        h('b', { style: 'display:block;font-size:17px;color:var(--ef-ink);margin-bottom:8px' }, '协调规则'),
        '· 双方轮流从重复干员中选取希望保留的；',
        h('br'), '· 轮到自己时可选择「让对方先选」；',
        h('br'), '· 全部协调完成后进入「组建上场阵容」。'));
      wrap.appendChild(right);
      m.appendChild(wrap);
      /* 主按钮放进右栏末尾（原来绝对定位在右下角，会压住「协调规则」卡片） */
      if (!P.remain.length) {
        var b = C.actionBtn('组建上场阵容', function () { P.step = 'lineup'; render(); });
        b.style.cssText += ';width:100%;height:96px;font-size:32px';
        right.appendChild(b);
      } else {
        var bb = C.actionBtn(netOn() && !isMyTurn() ? '等待协作者选择…' : '让对方先选', function () { matePick(); });
        bb.style.cssText += ';width:100%;height:90px;font-size:26px' + (netOn() && !isMyTurn() ? ';opacity:.55' : '');
        right.appendChild(bb);
      }
    }
    /** 协调页右栏：某一方已保留的干员一览 */
    function ownerPanel(title, who, color) {
      var ids = Object.keys(P.rounded || {}).filter(function (k) { return P.rounded[k] === who; });
      return h('div', { style: 'background:#fff;box-shadow:0 3px 12px rgba(0,0,0,.10);border-top:4px solid ' + color + ';padding:16px 18px;min-height:170px' },
        h('div', { style: 'font-size:18px;font-weight:700;color:' + color }, title + ' · ' + ids.length + ' 名'),
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:10px;margin-top:14px' },
          ids.length ? ids.map(function (id) {
            var o = CR.opById(id) || {};
            return h('span', { style: 'display:inline-flex;align-items:center;gap:8px;background:#f2f2f2;padding:4px 12px 4px 5px;font-size:15px;color:#2b2b2b' },
              h('i', { style: 'width:28px;height:28px;background:url(' + w.K.opIcon(o.name || id) + ') center/cover' }), o.name || id);
          }) : [h('span', { style: 'font-size:15px;color:var(--ef-ink-3)' }, '（暂无）')]));
    }
    function netOn() { return !!(CR.lan && CR.lan.active); }
    /** 联机时本机阵营（'A' 房主 / 'B' 协作者）；单机恒为 'A' */
    function mySide() { return (CR.lan && CR.lan.side) || 'A'; }
    function peerSide() { return mySide() === 'A' ? 'B' : 'A'; }
    /** 现在轮到哪个**绝对阵营**出手。联机用 P.turnSide（服务器两端一致），单机恒为「我」 */
    function turnSideOf() { return netOn() ? (P.turnSide || 'A') : mySide(); }
    function isMyTurn() { return turnSideOf() === mySide(); }
    /** 本地点击：把「谁选了哪个干员」同步给对端，对端据此更新 CR.prep.rounded */
    function pickOp(id) {
      if (P.remain.indexOf(id) < 0) return;
      if (netOn() && !isMyTurn()) { w.K.toast('还没轮到你选，等待协作者…'); return; }
      applyPick(mySide(), id);
      render();
      if (netOn()) { CR.lan.send('select', { id: id, side: mySide() }); return; }  // 等对端在对面选
      setTimeout(function () { if (P.remain.length) matePick(); }, 420);
    }
    /** 让协作者先选：联机时把自己的出手权让给对端（绝对阵营翻转） */
    function matePick() {
      if (!P.remain.length) { render(); return; }
      if (netOn()) {
        if (!isMyTurn()) { w.K.toast('还没轮到你，等待协作者选择…'); return; }
        P.turnSide = peerSide();
        P.turn = (P.turnSide === mySide()) ? 'me' : 'mate';
        CR.lan.send('selectHint', { side: mySide() });
        w.K.toast('已让协作者先选，等待对方选择…');
        render();
        return;
      }
      applyPick('mate', P.remain[0]);
      render();
    }
    /** 应用一次选择。who 传**绝对阵营**（'A'/'B'）时两边状态严格一致；
        兼容旧的 'me'/'mate' 相对写法（单机 AI 走这条），单机行为与改动前完全相同。
        联机下还额外维护 P.turnSide：出手权在绝对阵营间轮流，两端据此各自判断「轮到我了吗」。 */
    function applyPick(who, id) {
      if (!id || P.remain.indexOf(id) < 0) return false;
      var side;
      if (who === 'B' || who === 'mate') side = 'B';
      else if (who === 'A' || who === 'me') side = 'A';
      else side = mySide();
      if (!netOn()) side = (who === 'me') ? mySide() : 'B';   // 单机：'me'=本机、'mate'=协作者
      var rel = (side === mySide()) ? 'me' : 'mate';
      P.remain.splice(P.remain.indexOf(id), 1);
      P.rounded[id] = rel;
      P.pickLog.push([side, id]);
      P.turnSide = side === 'A' ? 'B' : 'A';
      P.turn = (P.turnSide === mySide()) ? 'me' : 'mate';
      finishCoordinate();
      return true;
    }
    /** 协调步收尾：待协调干员全部选完（P.remain 空）时立刻进入「组建上场阵容」。
        原来这一步只在 applyPeerRoster（对端编队帧）里推进，正常对局中最后一手选完后
        两端都没人再动它 → 协调步永久停住，备赛页卡在第一步（本轮 __lan2 实测：
        H/G 两端 remain=0 但 step 恒为 'coordinate'，随后只能靠 90 秒倒计时自动 ready 蒙过去）。 */
    function finishCoordinate() {
      if (!P || P.step !== 'coordinate') return false;
      if (P.remain && P.remain.length) return false;
      P.step = 'lineup';
      render();
      return true;
    }
    /** 把排队的对端选人帧按序补上（刷新/重连后状态重建完成时调用） */
    function drainPendSel() {
      if (!PEND_SEL.length) return 0;
      var q = PEND_SEL.splice(0, PEND_SEL.length), n = 0;
      for (var i = 0; i < q.length; i++) {
        if (!P || P.step !== 'coordinate') break;
        var d = q[i];
        var side = (d && d.side) || peerSide();
        if (side === mySide()) continue;
        if (applyPick(side, d.id)) n++;
      }
      if (n) render();
      return n;
    }
    // 对端选择 → 本地镜像（联机时始终挂上，按当前状态判断是否生效）
    if (CR.lan) {
      CR.lan.on('select', function (d) {
        if (!d) return;
        /* 刷新/重连：本页还没 build 或 P 还没建好，帧就到了（服务器补帧 / PENDING_BIZ 补投）——
           不能直接丢，先排队，等 onEnter 建好状态后再按序补，否则选人状态永远对不上。 */
        if (!P || P.step !== 'coordinate') { if (PEND_SEL.length < 40) { PEND_SEL.push(d); PREP_RESUME.lateSel++; } return; }
        var side = d.side || peerSide();
        if (side === mySide()) return;                 // 自己的回环广播，忽略
        if (applyPick(side, d.id)) render();
      });
      CR.lan.on('selectHint', function (d) {
        if (!P || P.step !== 'coordinate') return;
        var side = (d && d.side) || peerSide();
        if (side === mySide()) return;
        P.turnSide = mySide();                          // 对端把出手权让给了我
        P.turn = 'me';
        w.K.toast('协作者把先选权让给了你');
        render();
      });
    }

    /* ---------- 我的上场阵容 ---------- */
    function renderLineup() {
      var m = main();
      m.style.paddingBottom = '240px';
      m.appendChild(h('div', {},
        h('span.prepTitle', '我的上场阵容'),
        h('span.lineupHint', '编队至少 6 人')));
      var grid = h('div.lineupGrid', { style: '--cols:8' });
      for (var i = 0; i < 8; i++) {
        var id = P.lineup[i];
        if (!id) { grid.appendChild(h('div.pcard.empty')); continue; }
        grid.appendChild(opCard(id, { onclick: function (ix) { return function () { P.lineup.splice(ix, 1); render(); }; }(i) }));
      }
      m.appendChild(grid);
      m.appendChild(h('div.candHint', { style: 'position:static;margin-top:26px' }, '▼ 从下方选择正式上场的干员'));
      var strip = h('div.candStrip');
      P.candidates.forEach(function (c) {
        var o = CR.opById(c.id); if (!o) return;
        var card = opCard(c.id, { temp: c.temp, lv: c.temp ? 80 : 90 });
        if (P.lineup.indexOf(c.id) >= 0) card.classList.add('sel');
        card.addEventListener('click', function () {
          var ix = P.lineup.indexOf(c.id);
          if (ix >= 0) P.lineup.splice(ix, 1);
          else { if (P.lineup.length >= 10) { w.K.toast('上场阵容最多 10 名'); return; } P.lineup.push(c.id); }
          render();
        });
        strip.appendChild(card);
      });
      body.appendChild(strip);
      var btn = h('button.nextBtn' + (P.lineup.length < 6 ? '.grey' : ''), { style: 'top:110px;bottom:250px', onclick: function () {
        if (P.lineup.length < 6) { w.K.toast('上场阵容至少需要 6 名干员'); return; }
        P.step = 'config'; render();
      } }, h('b', '下一步'), h('span', '调整配置'));
      body.appendChild(btn);
    }

    function opCard(id, o2) {
      o2 = o2 || {};
      var o = CR.opById(id);
      var card = h('div.pcard');
      card.appendChild(h('div.pc-handle'));
      if (o) {
        card.appendChild(h('div.pc-art', { style: 'background-image:url(' + w.K.opIcon(o.name) + ')' }));
        card.appendChild(h('div.pc-prof', h('img', { src: w.K.clsIcon(o.cls) })));
        card.appendChild(h('div.pc-lv', 'LV ' + (o2.lv || 90)));
        /* 名字与星级排进同一行（第 5C 轮）：
           原来 .pc-name 是 left:0;right:0 的整宽居中块、.pc-star 绝对定位在 left:4，
           长名字（如「预备干员-狙击」）会直接压到星级上 —— 用户报的「元素叠在一起」。
           现在星级作为名字行的内联前缀，两者永不重叠。 */
        card.appendChild(h('div.pc-name',
          h('i.pc-stars', { 'aria-hidden': 'true' }, '★'.repeat(Math.min(6, o.rar || 3))),
          o.name));
      }
      if (o2.temp) card.appendChild(h('div.pc-temp', '临时招募'));
      card.appendChild(h('div.pc-bar'));
      if (o2.onclick) card.addEventListener('click', o2.onclick);
      return card;
    }

    /* ---------- 调整配置（技能 / 模组） ---------- */
    var cfgTab = 'skill';
    function renderConfig() {
      var m = main();
      m.style.paddingBottom = '0';
      m.appendChild(h('div.prepTitle', '调整干员配置'));
      m.appendChild(h('div', { style: 'font-size:17px;color:var(--ef-ink-2);margin-top:8px' }, '为上场干员选择携带的技能与模组。选择会对协作者公开。'));
      var wrap = h('div.cfgOps', { style: 'margin-top:20px' });
      P.lineup.forEach(function (id) {
        var o = CR.opById(id); if (!o) return;
        var unit = h('div.cfgUnit');
        var cv = opCard(id); cv.style.transform = 'scale(.92)'; cv.style.transformOrigin = 'left top';
        unit.appendChild(h('div', { style: 'width:112px;flex:none' }, cv));
        var col = h('div.slotCol');
        if (cfgTab === 'skill') {
          var mi = (P.mastery[id] == null ? 3 : P.mastery[id]);
          var sks = CR.opSkills(o, mi);
          if (!sks.length) col.appendChild(h('div.slot.empty'));
          sks.forEach(function (sk, i) {
            var mst = (P.skillSel[id] == null ? sks.length - 1 : P.skillSel[id]) === i;
            var url = CR.skillIconUrl(sk.sid, sk.idx || (i + 1));
            var face = url
              ? h('div.sl-icon', { style: 'background-image:url(' + url + ');width:86%;height:86%;border-radius:4px' })
              : skillIcon(o, sk, i);
            var sl = h('div.slot' + (mst ? '.on' : ''), {
              title: (sk.name || '') + '\n' + (sk.desc || '') + '\n技力 ' + (sk.spCost || 0) + ' / 初始 ' + (sk.initSp || 0)
                + (sk.dur ? ' / 持续 ' + sk.dur + 's' : '') + '\n档位 ' + CR.MASTERY_LABEL[6 + mi],
              onclick: function () { P.skillSel[id] = i; render(); }
            },
              h('div.sl-mastery', { title: '技能等级 ' + CR.MASTERY_LABEL[6 + mi] },
                CR.masteryIconUrl(mi)
                  ? h('img.mst-ico', { src: CR.masteryIconUrl(mi), alt: CR.MASTERY_LABEL[6 + mi] })
                  : h('span.mst-txt', CR.MASTERY_LABEL[6 + mi])), face);
            col.appendChild(sl);
          });
          var mrow = h('div', { style: 'display:flex;gap:2px;margin-top:5px;width:112px' });
          for (var mi2 = 0; mi2 <= 3; mi2++) {
            mrow.appendChild(h('div', {
              style: 'flex:1;text-align:center;font-size:10px;padding:3px 0;cursor:pointer;border-radius:2px;white-space:nowrap;' +
                ((mi === mi2) ? 'background:#18b7f0;color:#fff;font-weight:700' : 'background:#e6e6e6;color:#555'),
              title: '专精档位 ' + CR.MASTERY_LABEL[6 + mi2],
              onclick: (function (m3) { return function (ev) { ev.stopPropagation(); P.mastery[id] = m3; render(); }; })(mi2)
            }, CR.masteryIconUrl(mi2)
                 ? h('img.mst-ico.pill', { src: CR.masteryIconUrl(mi2), alt: CR.MASTERY_LABEL[6 + mi2] })
                 : h('span', { style: 'font-size:10px;line-height:15px' }, CR.MASTERY_LABEL[6 + mi2])));
          }
          col.appendChild(mrow);
        } else {
          var mods = CR.opModules(o);
          var list = [];
          list.push({ kind: 'original', key: 'original', txt: 'ORIGINAL' });
          mods.forEach(function (md) {
            if (md.type === 'INITIAL') return;
            list.push({ kind: 'mod', key: md.id, md: md });   // 默认全解锁
          });
          list.forEach(function (it) {
            var sel = (P.modules[id] || 'original') === it.key;
            if (it.kind === 'original') {
              col.appendChild(h('div.slot.original' + (sel ? '.on' : ''), { onclick: function () { P.modules[id] = 'original'; render(); } },
                h('div.sl-box'), h('div.sl-txt', 'ORIGINAL')));
            } else if (it.kind === 'mod') {
              var murl = CR.moduleIconUrl(it.md.icon);
              var lv = Math.max(1, it.md.maxLevel || 1);
              var desc = (it.md.phases && it.md.phases[lv - 1] && it.md.phases[lv - 1].talent && it.md.phases[lv - 1].talent[0] && it.md.phases[lv - 1].talent[0].up)
                || (it.md.phases && it.md.phases[lv - 1] && it.md.phases[lv - 1].trait && it.md.phases[lv - 1].trait[0] && it.md.phases[lv - 1].trait[0].desc) || '';
              col.appendChild(h('div.slot.mod' + (sel ? '.on' : ''), {
                title: it.md.name + '\n' + desc,
                onclick: function () { P.modules[id] = it.key; render(); }
              },
                murl ? h('img', { src: murl, style: 'position:absolute;inset:6px;width:auto;height:auto;max-width:calc(100% - 12px);max-height:calc(100% - 12px);object-fit:contain' })
                     : h('div.sl-emblem'),
                h('div.sl-lv', String(lv)),
                h('div.sl-abbr', (it.md.short || 'MOD').slice(0, 3)), h('div.sl-x', 'X')));
            }
          });
        }
        unit.appendChild(col);
        wrap.appendChild(unit);
      });
      m.appendChild(wrap);
      body.appendChild(h('div.tabPills',
        h('button.tabPill' + (cfgTab === 'skill' ? '.on' : ''), { onclick: function () { cfgTab = 'skill'; render(); } }, '技能'),
        h('button.tabPill' + (cfgTab === 'module' ? '.on' : ''), { onclick: function () { cfgTab = 'module'; render(); } }, '模组')));
      var btn = h('button.nextBtn', { style: 'top:110px;bottom:60px', onclick: function () {
        if (cfgTab === 'skill') { cfgTab = 'module'; render(); }
        else { P.step = 'final'; render(); }
      } }, h('b', '下一步'), h('span', '确认配置'));
      body.appendChild(btn);
    }

    /* ---------- 最终准备 ---------- */
    function renderFinal() {
      var m = main();
      m.style.paddingBottom = '0';
      // 席位栏
      /* 第 113 轮：席位卡原来 top:90（= 正好压在 hero 横幅第二行「常规项目 · 初级赛 · 90 秒」上，
         那行字被卡片盖掉一半）。hero 高 112px，席位区整体下移到 200 / 580，两行字都不再被压。 */
      body.appendChild(C.seatCard(CR.me, { me: true, checked: P.ready }));
      var c1 = body.querySelector('.seatcard'); c1.style.top = '200px'; c1.style.width = '330px';
      body.appendChild(C.seatCard(CR.mate, { checked: !!CR.mate.ready, onChat: function () { w.K.toast('交流'); } }));
      var c2 = body.querySelectorAll('.seatcard')[1]; c2.style.top = '580px'; c2.style.width = '330px';

      /* 右边界原来只留 250px —— 与 .nextBtn（right:36 + 宽 300）只差几十像素，窄窗口下就会压字。
         这里把内容区收到 right:420，与按钮列之间留出固定 84px 空档。 */
      var panel = h('div', { style: 'position:absolute;left:400px;right:420px;top:200px;bottom:24px' });
      /* 先挂上面板再量宽度：下面 rowOf 要按实测内容宽反算卡宽（见 rowOf 注释） */
      body.appendChild(panel);
      panelW = panel.clientWidth || 1100;
      panel.appendChild(h('div.prepTitle', { style: 'font-size:40px' }, '最终准备'));
      panel.appendChild(h('div', { style: 'font-size:17px;color:var(--ef-ink-2);margin-top:8px' },
        (CR.lan && CR.lan.active)
          ? '双方编队信息（干员、顺位、技能、模组）已互相公开。两人都点「准备就绪」后进入比赛（联机实时同步）。'
          : '双方编队信息（干员、顺位、技能、模组）已互相公开。双方都点击「准备就绪」后进入比赛。'));

      function skillMiniChip(o, si, mi) {
        var sks = CR.opSkills(o, mi == null ? 3 : mi);
        var sk = sks[si] || sks[0];
        var url = sk ? CR.skillIconUrl(sk.sid, sk.idx || (si + 1)) : null;
        return h('div', { style: 'width:28px;height:28px;background:#2b2b2b;position:relative;overflow:hidden' },
          url ? h('img', { src: url, style: 'width:100%;height:100%;object-fit:cover' }) : h('div', { style: 'color:#fff;font-size:10px;display:flex;align-items:center;justify-content:center;height:100%' }, String(7 + (si % 2))));
      }
      function moduleMiniChip(o, modId) {
        var url = null, md = null;
        (CR.opModules(o) || []).forEach(function (m2) { if (m2.id === modId) md = m2; });
        if (md) url = CR.moduleIconUrl(md.icon);
        return h('div', { style: 'width:28px;height:28px;background:var(--ef-ink);position:relative;overflow:hidden' },
          url ? h('img', { src: url, style: 'width:100%;height:100%;object-fit:contain' })
              : h('div', { style: 'color:#fff;font-size:10px;display:flex;align-items:center;justify-content:center;height:100%' }, modId ? 'X' : 'O'));
      }

      /* 阵容行（第 5C 轮修）：
         原来固定 104×172 且 flex-wrap:nowrap + overflow:hidden —— 满编 10 人时
         10×104+9×12=1148 > 面板内容宽 1100，最后一张被直接裁掉（用户口径「错位 / 超出容器」）。
         现在按行内张数反算卡宽（不超过 104），任何张数都正好排在容器里，不裁切也不换行。 */
      var ROW_GAP = 12;
      var panelW;       // 只声明：实际值在本函数靠前处（面板挂到 DOM 之后）就已赋好
      function rowOf(title, ids, tag) {
        panel.appendChild(h('div', { style: 'font-size:19px;font-weight:700;margin:18px 0 8px;color:var(--ef-ink)' }, title + '（' + ids.length + '）'));
        var row = h('div', { style: 'display:flex;gap:' + ROW_GAP + 'px;flex-wrap:nowrap' });
        var list = ids.slice(0, 10);
        var n = Math.max(1, list.length);
        var cw = Math.min(104, Math.floor(((panelW || 1100) - (n - 1) * ROW_GAP) / n));
        list.forEach(function (id) {
          var o = CR.opById(id); if (!o) return;
          var c = opCard(id); c.style.width = cw + 'px'; c.style.height = Math.round(cw * 172 / 104) + 'px';
          row.appendChild(h('div', {},
            c,
            h('div', { style: 'display:flex;gap:4px;margin-top:6px' },
              skillMiniChip(o, P.skillSel[id] == null ? 0 : P.skillSel[id], P.mastery[id] == null ? 3 : P.mastery[id]),
              moduleMiniChip(o, P.modules[id]))));
        });
        panel.appendChild(row);
      }
      /* 协作者阵容与「我方上场阵容」同样取 6 名：双方各自的上场阵容是公开信息，
         原来这里写死 slice(0,6) 而标题按 ids.length 计数 —— 两边口径已经一致，保持。 */
      var MR = CR.mateRoster || {};                    // mateRoster 在 beginPrep() 之前是 undefined
      rowOf('我方上场阵容', P.lineup);
      rowOf('协作者上场阵容', (MR.high || []).slice(0, 6));

      var lanOn2 = netOn();
      var peerTxt = !P.ready ? '双方确认后开赛'
        : (lanOn2 ? (RS.peer ? '协作者已准备，正在进入比赛…' : '等待协作者准备…')
                  : '协作者（AI）已准备，正在进入比赛…');
      /* 「准备就绪 / 已准备」按钮：原来是 top:120 + bottom:120 顶满整条右栏（150px 宽 × 657px 高，
         标题还会折成两行），并且和底部所有文字挤在同一条带上。
         第 113 轮改成右下角一个 300×120 的规整按钮，bottom:36 —— 与页面上任何文字节点都不相交
         （探针在 ?screen=prep&pstep=final 下逐文本节点实测 0 相交）。 */
      var btn = h('button.nextBtn.is-final' + (P.ready ? '.grey' : ''), {
        type: 'button',
        style: 'top:auto;bottom:36px;width:300px;height:120px;font-size:34px',
        'aria-label': P.ready ? '已准备，等待协作者' : '准备就绪，开始比赛',
        onclick: function () { if (!P.ready) doReady(false); }
      },
        h('b', P.ready ? '已准备' : '准备就绪'),
        h('span', { style: 'font-size:15px;line-height:1.35;white-space:normal;max-width:260px' }, peerTxt));
      body.appendChild(btn);
    }

    function doReady(auto) {
      setReady(auto);
    }

    /* ---- 联机：准备状态 + 倒计时同步 ---- */
    var RS = { self: false, peer: false, advanced: false, entered: false, deadline: 0 };
    function setReady(auto) {
      var lanOn = netOn();
      RS.self = true;
      P.ready = true; CR.me.ready = true;
      if (lanOn) {
        // 业务帧：让对端界面立刻变成「已准备」
        CR.lan.send('ready', { ready: true, auto: !!auto, deadline: RS.deadline, side: CR.lan.side });
        // 控制帧：服务器记录本机 ready，双方都 ready 时由服务器统一下发 start
        if (CR.lan.sendReady) CR.lan.sendReady(true, { deadline: RS.deadline, auto: !!auto });
        /* 顺带提前广播「我要上场的那份阵容（含技能/模组）+ 比赛风格」：
           对端进 battle 时要按**世界视角**装配 A/B 两路，必须拿到我方真实阵容。
           只靠 battleInit 握手会有竞态（对端可能还没注册监听就发了，见 net.js PENDING_BIZ 注释）。 */
        try { CR.lan.send('lineupForBattle', { lineup: CR.myLineupForBattle(), style: (S.styles[CR.room.project] || 'basic'), side: CR.lan.side }); } catch (eL) { }
        if (auto) w.K.toast('倒计时结束，已自动准备');
        else w.K.toast('已准备就绪，等待协作者…');
      } else {
        CR.mate.ready = true;
        w.K.toast(auto ? '超时，系统已自动组队' : '已准备就绪');
      }
      render();
      advanceIfBoth();
    }
    /* ==========================================================================
       开局门控（第 5C 轮修）
       --------------------------------------------------------------------------
       用户报：「AI 长期存在显示准备了但是游戏没有开始」。
       根因两层，缺一层都复现：
         1) RS 是 build() 闭包里的对象，而 Router 只创建**一次**屏幕实例
            （core/stage.js getInst 会把工厂结果缓存下来）—— 第一局跑完后
            RS.advanced 永远是 true，第二局点「准备就绪」时本函数直接 return，
            路由永远停在 prep；而 CR.mate.ready 也是上一局留下的 true，
            席位卡照旧显示「已准备」。
         2) 单机的 both 原本写死为 true（不看本机是否真的准备），语义是错的 ——
            单人时协作者（AI）的 ready 应当由**我方 ready**驱动。
       现在：单机看 RS.self（我方准备）→ 同步置 CR.mate.ready（AI 队友跟随），
       再进 loading；联机仍是双方 ready。RS 在 onEnter 里按「新一局」复位。
       ========================================================================== */
    function advanceIfBoth() {
      var lanOn = netOn();
      var both = lanOn ? (RS.self && RS.peer) : RS.self;
      if (!both) return;
      if (!lanOn) CR.mate.ready = true;          // 单机 AI 队友：我方准备即视为协作者已准备
      if (RS.advanced) return;
      RS.advanced = true;
      w.K.toast('双方均已准备，比赛即将开始');
      setTimeout(goLoading, 700);
    }
    function goLoading() {
      /* 已经在 loading/battle 就不要再跳一次：Router.go 会对 loading 重新 onEnter，
         把加载进度清零重来。若此时 net.onStart 也刚把路由推到 loading，两边会互相
         重置 → 加载条永远走不完（__lan2 实测：host 被 loading.js 自己重置，
         卡在 route=loading 直到协作者关页面）。 */
      var cur = w.Router && w.Router.current ? w.Router.current() : null;
      if (cur === 'loading' || cur === 'battle' || cur === 'result') return;
      w.Router.go('loading');
    }
    if (CR.lan) {
      CR.lan.on('ready', function (d) {
        if (!netOn() || !d) return;
        if (d.side && d.side === CR.lan.side) { RS.self = !!d.ready; return; }   // 自己的回环，只同步自己那份
        RS.peer = !!d.ready;
        CR.mate.ready = RS.peer;
        if (RS.self && RS.peer) { render(); advanceIfBoth(); }
        else { render(); w.K.toast('协作者已准备就绪，等待你确认'); }
      });
      // 服务器控制帧（K.emit('lan')）也会带 ready / start：作为兜底，保证两端判定一致
      w.K.listen('lan', function (d) {
        if (!d || !netOn()) return;
        if (d.t === 'ready' && d.side) {
          if (d.side === CR.lan.side) { RS.self = !!d.ready; CR.me.ready = !!d.ready; P.ready = !!d.ready; }
          else { RS.peer = !!d.ready; CR.mate.ready = !!d.ready; }
          if (RS.self && RS.peer) { render(); advanceIfBoth(); } else render();
          return;
        }
        if (d.t === 'start') { if (RS.self && RS.peer) advanceIfBoth(); return; }
      });
      /* 钩子 (g)：prepInit 原来**只有发送方、没有接收方**（一条死帧）。这里补上接收端：
         让两端用同一个绝对倒计时截止时刻（与发送端注释里的意图一致）。 */
      CR.lan.on('prepInit', function (d) {
        if (!netOn() || !d) return;
        if (d.side && d.side === CR.lan.side) return;      // 自己的回环
        PREP_RESUME.initRecv++;
        if (typeof d.deadline === 'number' && d.deadline > Date.now()) {
          RS.deadline = d.deadline;
          if (P && !P.ready) P.countdown = Math.max(0, Math.round((d.deadline - Date.now()) / 1000));
        }
      });
      /* 钩子 (f)：刷新/掉线重连回来 → 用服务器权威的 ready 重建 RS.self / RS.peer；
         两端都已准备就直接推进（否则刷新回来会永久卡在「最终准备」）。
         钩子 (g)：同时重发一次 prepInit，让对端知道这一席位回来了。 */
      PREP_HOOK.onResumed = function () {
        PREP_RESUME.data = null;              // 用完即弃（避免 onEnter 再消费一次）
        if (!netOn()) return;
        PREP_RESUME.applied++;
        var meReady = !!(CR.lan.readyOf && CR.lan.readyOf(CR.lan.side));
        var peerReady = !!(CR.lan.readyOf && CR.lan.readyOf(CR.lan.peerSide));
        RS.self = meReady; RS.peer = peerReady; RS.advanced = false;
        CR.me.ready = meReady; CR.mate.ready = peerReady;
        if (P) { P.ready = meReady; try { render(); } catch (eR) { } }
        /* 备赛协调的选人状态重建：服务器日志里的对端选人帧按序补一遍 */
        if (w.Router.current() !== 'battle') { try { CR.lan.requestReplay(0); PREP_RESUME.replays++; } catch (eP) { } }
        try {
          CR.lan.send('prepInit', { deadline: RS.deadline, project: CR.room.project, side: CR.lan.side, resume: true });
          PREP_RESUME.reinits++;
        } catch (e2) { }
        if (meReady && peerReady) { try { advanceIfBoth(); } catch (e3) { } }
      };
      /* 自测 / 排查入口 */
      w.__prepLanDbg = function () {
        return { applied: PREP_RESUME.applied, replays: PREP_RESUME.replays, reinits: PREP_RESUME.reinits,
                 initRecv: PREP_RESUME.initRecv, lateSel: PREP_RESUME.lateSel, pend: PEND_SEL.length,
                 self: RS.self, peer: RS.peer, advanced: RS.advanced, step: P && P.step,
                 srvSelf: !!(CR.lan && CR.lan.readyOf && CR.lan.readyOf(CR.lan.side)),
                 srvPeer: !!(CR.lan && CR.lan.readyOf && CR.lan.readyOf(CR.lan.peerSide)) };
      };
    }

    /* ---------- 教学浮层（干员调配方式） ---------- */
    function tutPanel(step) {
      var done = step === 2;
      var isFirst = step === 1;
      var mask = h('div.tutMask', { onclick: function () { advanceTut(); } });
      var panel = h('div.tutPanel',
        h('div.tutLeft',
          h('div', { style: 'font-size:13px;letter-spacing:.18em;color:var(--ef-ink-3)' }, 'RHODES ISLAND ICEBREAKER GAMES'),
          h('div.tutSteps',
            h('div.tutStep' + (done ? '.done' : '.cur'), done ? '✔' : '1'),
            h('div.tutStep' + (done ? '.cur' : ''), '2')),
          h('div.tutCap', '高优先干员协调'),
          h('div.tutLive', 'LIVE')),
        h('div.tutRight',
          h('div.tutIcon', h('div', { style: 'width:110px;height:130px;background:var(--ef-ink);clip-path:polygon(50% 0,100% 22%,100% 100%,0 100%,0 22%)' })),
          h('div.tutText',
            h('div.tutEn', isFirst ? 'FIRST PICK' : 'SET YOUR LINEUP'),
            h('div.tutTitle', isFirst ? '无需协调' : '组建上场阵容'),
            isFirst ? h('div.tutSub', '双方阵容无重叠') : h('div.tutSub', '为了提高队伍完整度，随机分配了以下干员'))),
        h('div', { style: 'position:absolute;right:60px;top:60px;font-size:12px;color:var(--ef-ink-3)' }, 'Rhodes Island Icebreaker Games'));
      body.appendChild(mask); body.appendChild(panel);
      /* 这里原来又 addEventListener('click', advanceTut) 一次，而 mask 的内联 onclick 已经是它了。
         点一下触发两次 → tutorial 直接 0→2，第 2 步「组建上场阵容」永远看不到。已删除重复绑定。 */
    }
    function advanceTut() {
      tutorial++;
      var m = body.querySelector('.tutMask'), p = body.querySelector('.tutPanel');
      if (m) m.remove(); if (p) p.remove();
      if (tutorial === 1) { render(); tutPanel(2); }
      else { tutorial = 0; render(); }
    }

    return {
      el: el,
      theme: 'light',
      onEnter: function () {
        var lanOn = !!(CR.lan && CR.lan.active);
        /* 第 5C 轮：RS 必须在**每次进入备赛页**时按「新一局」复位。
           它是 build() 闭包里的对象，而屏幕实例只会被创建一次（core/stage.js getInst 缓存），
           不复位的话 RS.advanced 在第一局之后恒为 true —— 第二局点「准备就绪」
           advanceIfBoth() 立刻 return，界面显示已准备、路由却永远停在 prep。
           这正是用户报的「AI 显示准备了但游戏不开始」（复现见 _r5C body-aiflow2.js）。 */
        RS.advanced = false;
        RS.entered = false;
        var resumeLan = !!(lanOn && CR.prep && CR.prep.net && CR.prep.project === CR.room.project && CR.prep.step !== 'final');
        if (resumeLan) {
          P = CR.prep;                       // 联机重入：复用进度，避免把两边状态推倒重来
          /* 准备状态以服务器为准：刷新 / 迟到的一方回来时不能凭空丢掉对端的 ready */
          var srvSelf = !!(CR.lan.readyOf && CR.lan.readyOf(CR.lan.side));
          var srvPeer = !!(CR.lan.readyOf && CR.lan.readyOf(CR.lan.peerSide));
          RS.self = srvSelf || !!P.ready;
          RS.peer = srvPeer;
          CR.me.ready = RS.self; CR.mate.ready = RS.peer;
        } else {
          P = CR.beginPrep();
          /* 新的一局：本机与协作者都还没准备。
             CR.mate / CR.me 是跨屏幕共享对象，上一局的 ready 会残留 ——
             单机 AI 流程里它会让房间与备赛页一直显示「AI 队友已准备」，
             而开局判定却不会再触发（用户报的同一现象）。这里连同 beginPrep 一起清干净。 */
          RS.self = false; RS.peer = false;
          CR.me.ready = false; CR.mate.ready = false;
          P.ready = false;
          // 联机：把倒计时截止时间广播出去，两边用同一个绝对时刻，避免主机快/慢导致进度不一致
          RS.deadline = Date.now() + 90 * 1000;
          if (lanOn) CR.lan.send('prepInit', { deadline: RS.deadline, project: CR.room.project });
        }
        clear(el); el.appendChild(top); el.appendChild(body); el.appendChild(cdWrap);
        var qp = /[?&]pstep=([a-z]+)/.exec(location.search);
        if (qp && qp[1]) { P.step = qp[1]; P.countdown = 90; }
        var qc = /[?&]cfg=(skill|module)/.exec(location.search);
        if (qc) cfgTab = qc[1];
        var qt = /[?&]tut=(\d)/.exec(location.search);
        if (qt) { tutorial = parseInt(qt[1], 10); render(); if (tutorial) tutPanel(tutorial); }
        else { tutorial = 0; render(); }
        /* 刷新恢复（钩子 f/g）：状态建好之后才消费 'resumed' 恢复包；顺便补上早到的选人帧 */
        drainPendSel();
        if (PREP_RESUME.data && (Date.now() - PREP_RESUME.at) < PREP_RESUME.ttl) {
          PREP_RESUME.data = null;
          if (PREP_HOOK.onResumed) PREP_HOOK.onResumed();
        }
        clearInterval(timer);
        timer = setInterval(tick, 1000);
        cdEl.textContent = String(P.countdown);
      },
      /** 联机：对端编队更新后重绘当前步骤 */
      refresh: function () { if (P) render(); },
      onLeave: function () { clearInterval(timer); }
    };
  }

  /* ============================ 供战斗使用 ============================ */
  function pad6(list, proj) {
    var L = (list || []).slice(0, 6);
    if (L.length < 6) {
      CR.defaultRoster(proj).high.slice(0, 6 - L.length).forEach(function (id) {
        if (!L.some(function (u) { return u.charId === id; })) L.push({ charId: id, skillIdx: 0, module: null, level: 90 });
      });
    }
    return L;
  }
  /** 本机操作方的真实上场阵容（含技能 / 模组）；联机时整份广播给对端 */
  CR.myLineupForBattle = function () {
    var P = CR.prep || {};
    var proj = CR.room.project;
    var ids = (P.lineup && P.lineup.length) ? P.lineup : CR.getRoster(proj).high.slice(0, 6);
    return pad6(ids.map(function (id) {
      return { charId: id, skillIdx: (P.skillSel && P.skillSel[id]) || 0, mastery: (P.mastery && P.mastery[id] != null ? P.mastery[id] : 3), module: (P.modules && P.modules[id]) || null, level: 90 };
    }), proj);
  };
  /** 对端的上场阵容：联机时来自 battle-init 广播（含对方的技能 / 模组选择） */
  CR.peerLineupForBattle = function () {
    var proj = CR.room.project;
    if (CR._peerLineup && CR._peerLineup.length) return pad6(CR._peerLineup, proj);
    var R = CR.mateRoster || {};
    var list = (R.high || []).map(function (id) { return { charId: id, skillIdx: 0, mastery: 3, module: null, level: 90 }; });
    if (!list.length) {
      /* 兜底路径（调试直进战斗、老存档、跳过备赛）：原来直接回落到 defaultRoster，
         于是**双方拿到同一份阵容**。而引擎对「双方同一干员」是硬拒绝的（第 111 轮口径，
         见 engine.canDeploy：死于「该干员已在场上（对方正在使用）」），谁先落地谁独占 ——
         单机时 AI 每 1.6 秒落一个，玩家很快一个都放不下去。
         这里改成：从默认池（高顺位 10 + 低顺位 20）里挑出与玩家**当前实际阵容**不重复的 6 个。
         注意用的是 myLineupForBattle 而不是 getRoster：玩家真正带进图的就是前者。 */
      var mine = {};
      try {
        (CR.myLineupForBattle() || []).forEach(function (u) { if (u && u.charId) mine[u.charId] = 1; });
      } catch (e) { }
      var pool = CR.defaultRoster(proj);
      list = (pool.high || []).concat(pool.low || []).filter(function (id) { return !mine[id]; })
        .slice(0, 6).map(function (id) { return { charId: id, skillIdx: 0, mastery: 3, module: null, level: 90 }; });
    }
    return pad6(list, proj);
  };
  /* 编队 → 战斗。**联机必须是「世界视角」**：sides.A 恒为房主、sides.B 恒为协作者，
     两端据此构造出完全相同的 Battle（关卡 / seed / 双方阵容 / 风格 / 部署上限全部一致）。
     之前这里在协作者端把 A/B 互换（「本机固定扮演 CR.lan.side」），是从旧的单机客户端视角
     出发的：那样协作者收到的 b.sides.A 其实是自己的阵容，两端快照刚好左右颠倒。
     联机不需要这种互换 —— 本机是哪一方由 CR.mySide / CR.lan.side 表达，渲染层据此着色，
     引擎本身 A/B 完全对称。互选模式是单机的「玩家恒为 A」约定，联机下也按世界视角走。 */
  CR.lineupsForBattle = function () {
    var A = CR.myLineupForBattle();
    var B = CR.peerLineupForBattle();
    var lanOn = !!(CR.lan && CR.lan.active);
    if (lanOn) {
      if (CR.lan.side === 'B') { var t2 = A; A = B; B = t2; }   // 把「我的 / 对端的」还原成「A 的 / B 的」
      return { A: A, B: B };
    }
    // 单机：本机恒为 A；互选模式下交换编队与比赛风格
    if (CR.room.mode === 'mutual') { var t = A; A = B; B = t; }
    return { A: A, B: B };
  };
  /* 比赛风格也要按**世界视角**取：A 恒为房主、B 恒为协作者。
     之前这里只认「本机 = A」，于是协作者端 styles.A/B 与房主端刚好相反
     （__lan2 实测：host{A:basic,B:roaming} vs guest{A:roaming,B:basic}）。 */
  CR.styleOf = function (side) {
    var proj = CR.room.project;
    var mine = S.styles[proj] || 'basic';
    var peer = CR.mateStyle || 'basic';
    if (CR.lan && CR.lan.active) {
      /* 服务器是唯一权威：本地 store 里的风格没进 localStorage，刷新后会回到默认 basic
         （本轮实测：协作者刷新后备赛页 S.styles 丢了，两端 b.styles 一个 roaming 一个 basic）。 */
      if (CR.lan.styleOf) {
        var srv = CR.lan.styleOf(side);
        if (srv) return srv;
      }
      var iAmA = (CR.lan.side === 'A');
      if (side === 'A') return iAmA ? mine : peer;
      return iAmA ? peer : mine;
    }
    // 单机：本机恒为 A；互选模式下交换比赛风格
    if (side === 'A') return CR.room.mode === 'mutual' ? peer : mine;
    return CR.mateStyle || mine;
  };

  /* ============================ 编队实时上报（全局一份） =============================
     对端上报编队后立刻刷新本地 prep 状态；只要备赛屏幕正在显示就重绘。
     放在模块底部，避免「进入备赛页之前对端消息就到了」而没有人监听。 */
  function applyPeerRoster(roster) {
    if (!roster || !(roster.high || []).length) return false;
    CR.mateRoster = { _p: CR.room.project, _net: true, high: roster.high.slice(), low: (roster.low || []).slice() };
    var P = CR.prep;
    if (!P || !P.net || P.step === 'final') return true;
    P.mateHigh = CR.mateRoster.high.slice();
    P.dupHigh = (P.myHigh || []).filter(function (id) { return P.mateHigh.indexOf(id) >= 0; });
    P.remain = P.dupHigh.filter(function (id) { return !P.rounded[id]; });
    if (P.step === 'coordinate' && !P.remain.length) P.step = 'lineup';
    return true;
  }
  CR.applyPeerRoster = applyPeerRoster;
  if (w.CR.lan) {
    w.CR.lan.on('lineupForBattle', function (d) {
  if (!d) return;
  if (d.side && CR.lan && d.side === CR.lan.side) return;      // 自己的回环，忽略
  if (d.lineup && d.lineup.length) CR._peerLineup = d.lineup;
  if (d.style) CR.mateStyle = d.style;
});
w.CR.lan.on('roomRoster', function (d) {
      if (!applyPeerRoster(d && d.roster)) return;
      if (w.Router.current() === 'prep') {
        var inst = w.Router.get('prep');
        if (inst && inst.refresh) inst.refresh();
        w.K.toast('已收到协作者编队');
      }
    });
  }

  w.Router.register('prep', build);

  /* 钩子注册点（模块级）：'resumed' 在「路由还没走到 prep」时就发出，必须在模块级先接住 */
  if (w.CR && w.CR.lan && w.CR.lan.on) {
    w.CR.lan.on('resumed', function (d) {
      PREP_RESUME.data = d || {}; PREP_RESUME.at = Date.now(); PREP_RESUME.seen++;
      if (PREP_HOOK.onResumed) { try { PREP_HOOK.onResumed(d || {}); } catch (e) { console.error('[prep] resumed 处理失败', e); } }
    });
  }
})(window);
