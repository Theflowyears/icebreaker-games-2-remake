/* ==========================================================================
   促融共竞 #2 · 复刻  core/lansnap.js
   战场快照的**公共序列化 / 反序列化**（W3 / 第 97 轮；不碰 js/ui/battle-screen.js）
   ---------------------------------------------------------------------------
   背景（文档 87 §5 / 88 §5 的遗留清单第 1、2 条）：
     原来 host 的 makeSnapshot() 只带「还活着的干员 + 出怪指针 + 费用/生命」，
     战场上已经刷出来的**敌人**与**装置 / 携带物**不会进快照，重连方按快照重建后：
       · 已经站在场上的敌人凭空消失（后续波次照旧）；
       · 装置 / 携带物（kind:'item'）也一个都回不来。
   本轮做法（把「最后一公里」放在 core 里，而不是改 W1 的 battle-screen.js）：
     1) 出口富化：包一层 CR.lan.sendSnapshot()，房主发快照前把 __game.b 上的
        存活敌人 / 场上装置按**世界视角**序列化进同一份 payload（v:2）；
     2) 入口恢复：收到 resumed.snap 后监视 __game.b —— battle-screen 重建完 Battle
        （并把 __game.b 指过去、按快照恢复完干员）之后，本模块把敌人/装置补出来。
   约定：
     · 快照里多了 enemies[] / devices[] / snapV 三个字段，老页面读到不认识的字段会忽略；
     · 恢复是**近似**：位置 / 血量 / 路径进度 / 停顿回填，技能冷却、buff、阻挡关系不回溯；
     · 只在「本机不是房主、且确实拿到了 host 快照」时补，双端不会各补一份；
     · 任何一步失败都只记账（w.__lanSnapHooks.errors），绝不抛到主循环里。
   ========================================================================== */
(function (w) {
  'use strict';
  var CR = w.CR = w.CR || {};
  if (!CR.lan) { if (w.console) console.warn('[lansnap] CR.lan 未就绪'); return; }

  var HOOKS = w.__lanSnapHooks = {
    enrich: 0,          // 富化过几次快照
    armed: 0,           // 收到带单位快照、开始等新 Battle 的次数
    applied: 0,         // 真正补进战场的次数
    enemies: 0,         // 补出来的敌人总数
    devices: 0,         // 补出来的装置总数
    lastAt: 0,
    failed: 0,
    errors: []
  };
  function note(e) { HOOKS.failed++; if (HOOKS.errors.length < 8) HOOKS.errors.push(String((e && e.message) || e)); }

  /* ---------------- 一、序列化（host 侧出口） ---------------- */
  function serializeEnemy(e) {
    return {
      uid: e.uid, key: e.key, name: e.name, side: e.side,
      routeId: e.routeId, wpIdx: e.wpIdx, x: +(+e.x).toFixed(3), y: +(+e.y).toFixed(3),
      fx: e.fx, fy: e.fy, hp: Math.round(e.hp || 0), maxHp: Math.round(e.maxHp || 0),
      spd: e.spd, flying: !!e.flying, blocked: !!e.blocked, blockedBy: e.blockedBy || 0,
      stun: +(e.stun || 0).toFixed(2), slow: +(e.slow || 0).toFixed(2),
      moveProgress: e.moveProgress || 0, neutral: !!e.neutral, friendly: !!e.friendly
    };
  }
  function serializeDevice(o) {
    return { uid: o.uid, kind: 'item', side: o.side, name: o.name, x: o.x, y: o.y, facing: o.facing || 1 };
  }
  /** 把当前战场里的敌人 / 装置塞进快照（已有就不覆盖，方便探针手工构造） */
  function enrich(data) {
    try {
      var b = w.__game && w.__game.b;
      if (!b || !data || typeof data !== 'object') return data;
      if (data.enemies === undefined && b.enemies) {
        data.enemies = b.enemies.filter(function (e) { return e && !e.dead && !e.reachedEnd; }).map(serializeEnemy);
        data.snapV = 2;
        HOOKS.enrich++;
      }
      if (data.devices === undefined && b.ops) {
        data.devices = b.ops.filter(function (o) { return o && !o.dead && o.kind === 'item'; }).map(serializeDevice);
        data.snapV = 2;
      }
      if (data.spawnQueueLen === undefined && b.spawnQueue) data.spawnQueueLen = b.spawnQueue.length;
    } catch (e) { note(e); }
    return data;
  }
  if (typeof CR.lan.sendSnapshot === 'function') {
    var origSnap = CR.lan.sendSnapshot;
    CR.lan.sendSnapshot = function (data) { return origSnap.call(CR.lan, enrich(data || {})); };
  }

  /* ---------------- 二、反序列化（重连侧入口） ---------------- */
  /** 把快照里的敌人补回一局已经重建好的 Battle；返回 {ok, enemies, devices, failed} */
  function applyUnits(b, data) {
    var out = { ok: false, enemies: 0, devices: 0, failed: 0 };
    if (!b || !data) return out;
    var list = Array.isArray(data.enemies) ? data.enemies : [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      try {
        var route = (b.routes && (b.routes[r.routeId] || b.routes[0])) || null;
        if (!route || !route.pts || !route.pts.length) { out.failed++; continue; }
        var e = b.spawnUnit(r.key, r.routeId || 0, (r.side === 'B' ? 'B' : 'A'), route);
        if (!e) { out.failed++; continue; }
        if (typeof r.maxHp === 'number' && r.maxHp > e.maxHp) e.maxHp = r.maxHp;
        e.hp = Math.max(1, Math.min(typeof r.hp === 'number' ? r.hp : e.hp, e.maxHp));
        if (typeof r.wpIdx === 'number') e.wpIdx = r.wpIdx;
        e.fx = (typeof r.fx === 'number') ? r.fx : e.fx;
        e.fy = (typeof r.fy === 'number') ? r.fy : e.fy;
        e.x = (typeof r.x === 'number') ? r.x : e.x;
        e.y = (typeof r.y === 'number') ? r.y : e.y;
        e.px = e.x; e.py = e.y;
        e.stun = r.stun || 0; e.slow = r.slow || 0;
        if (typeof r.moveProgress === 'number') e.moveProgress = r.moveProgress;
        b.enemies.push(e);
        out.enemies++;
      } catch (e2) { note(e2); out.failed++; }
    }
    /* 装置 / 携带物：从卡组里找同名（或第一个）item 槽，用 deploy 走正规流程，
       再把「不是重新花一次钱」这一点补回来（battle-screen 的干员恢复是同款做法） */
    var dl = Array.isArray(data.devices) ? data.devices : [];
    for (var j = 0; j < dl.length; j++) {
      var d = dl[j];
      try {
        var sd = b.sides && b.sides[d.side === 'B' ? 'B' : 'A'];
        if (!sd || !sd.deck) { out.failed++; continue; }
        var slot = null;
        for (var k = 0; k < sd.deck.length; k++) { if (sd.deck[k].kind === 'item' && (!d.name || sd.deck[k].name === d.name)) { slot = sd.deck[k]; break; } }
        if (!slot) { for (var k2 = 0; k2 < sd.deck.length; k2++) { if (sd.deck[k2].kind === 'item') { slot = sd.deck[k2]; break; } } }
        if (!slot) { out.failed++; continue; }
        var keep = sd.cost; sd.cost = 999;
        var rr = null;
        try { rr = b.deploy(d.side === 'B' ? 'B' : 'A', slot, d.x, d.y, d.facing || 1, d.uid); } catch (eD) { rr = null; }
        sd.cost = keep;
        if (rr && rr.ok) out.devices++; else out.failed++;
      } catch (e3) { note(e3); out.failed++; }
    }
    /* 补完单位后按快照把资源数值再钉一次（deploy 会动费用；顺序上本模块晚于 battle-screen） */
    try {
      ['A', 'B'].forEach(function (s) {
        var ss = b.sides && b.sides[s]; if (!ss) return;
        if (data.cost && typeof data.cost[s] === 'number') ss.cost = data.cost[s];
        if (data.life && typeof data.life[s] === 'number') ss.life = data.life[s];
      });
    } catch (e4) { note(e4); }
    out.ok = true;
    return out;
  }

  /* 等待 battle-screen 重建出**新的** Battle（它按快照恢复干员是同步做完的；
     敌人 / 装置只能等它把 __game.b 指向新实例之后再补，否则会被整份丢弃）。 */
  var pend = null;
  function arm(data) {
    if (!data || (!(data.enemies && data.enemies.length) && !(data.devices && data.devices.length))) return false;
    pend = { data: data, at: Date.now(), base: (w.__game && w.__game.b) || null };
    HOOKS.armed++;
    return true;
  }
  setInterval(function () {
    if (!pend) return;
    if (Date.now() - pend.at > 90000) { pend = null; return; }        // 90 秒还没等到新战场：放弃
    var b = w.__game && w.__game.b;
    if (!b || b === pend.base) return;
    if (!b.started || !b.sides) return;                              // 还没真正开打
    if (pend.data.seed && b.seed && (pend.data.seed >>> 0) !== (b.seed >>> 0)) { pend = null; return; }  // 不是同一局
    var r = applyUnits(b, pend.data);
    HOOKS.applied++; HOOKS.enemies += r.enemies; HOOKS.devices += r.devices;
    HOOKS.lastAt = Date.now(); HOOKS.last = { enemies: r.enemies, devices: r.devices, failed: r.failed };
    pend = null;
  }, 300);   // 空转成本：pend 为 null 时立刻 return（每 300ms 一次布尔判断）

  if (CR.lan.on) {
    CR.lan.on('resumed', function (d) {
      var s = d && d.snap;
      if (!s || !s.data) return;
      if (d.side === 'A' || d.role === 'host') return;               // 房主自己不需要（它就是快照的来源）
      arm(s.data);
    });
  }
  /* 探针 / 排查入口 */
  CR.lanSnap = {
    enrich: enrich, apply: applyUnits, arm: arm,
    pending: function () { return !!pend; },
    hooks: function () { return HOOKS; },
    serializeEnemy: serializeEnemy,
    canApply: function () { return !!(w.__game && w.__game.b && w.__game.b.started); }
  };
  w.__lanSnap = CR.lanSnap;
})(window);
