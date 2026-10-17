/* ==========================================================================
   促融共竞 · 战斗屏幕（引擎 + 渲染 + HUD + 操作）
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, $ = w.K.$, clear = w.K.clear, CR = w.CR;

  /** 联机重建代数：每次重建 Battle 自增，旧的延迟回调据此作废 */
  var LAN_GEN = 0;

  /* ==========================================================================
     联机钩子接线（第 88 轮：断线重连恢复）
     --------------------------------------------------------------------------
     net.js 的 'resumed' 是**服务器控制帧事件**：刷新页面后它在本机「路由还没走到 battle」
     的那一刻就发出，而战斗屏的 build() 要等第一次进入 battle 才执行 —— 如果在 build() 里
     注册监听，刷新场景下这一帧必然被错过（事件没有补投机制，业务帧才有 PENDING_BIZ）。
     所以这里在**模块级**先接住，存进 RESUME；build() 再把「当前这一局」的恢复逻辑挂到 HOOK。
     window.__lanHooks 是自测/排查用的计数器：报告钩子**真的跑了几次**，而不是「注册了监听」。
     ========================================================================== */
  var RESUME = {
    data: null, at: 0,        // 最近一次 resumed 载荷（模块级接住）
    seen: 0,                  // 收到 resumed 的次数
    hasSnap: false,           // 最近一次是否带快照
    restored: 0,              // 真正按快照重建战场的次数
    ops: 0, opsFailed: 0,     // 快照恢复出来的干员数 / 失败数
    snaps: 0,                 // 房主发出的快照次数（钩子 d）
    reinit: 0,                // 恢复后重发 battleInit 的次数（钩子 b）
    fp: 0, fpTick: -1, fpHash: 0, fpVals: null,   // 指纹上报次数与最近一次取值（钩子 c）
    replayAsked: 0,           // 没有快照时调用 requestReplay(0) 的次数
    peerGone: 0,              // peerGone → AI 接管次数（钩子 e）
    ttl: 120000
  };
  var HOOK = { onResumed: null, onPeerGone: null, onPeerBack: null };
  var SNAP_MS = 5000;         // 房主快照间隔（钩子 d）
  w.__lanHooks = RESUME;

  function build() {
    /** 当前是否处于联机对局（对端在线） */
    function lanOn() { return !!(w.CR.lan && w.CR.lan.active); }
    function lanSend(t, d) { if (lanOn()) w.CR.lan.send(t, d); }
    /** 第 101 轮 · W4：HUD 一建好就把「表情面板 + 局内聊天条」挂上去。
        lan.js 自己也会在 500ms 的 paint() 里兜底重挂，这里只是把那最多半秒的空窗去掉
        （BHUD.build 会 clear 宿主，本层是 .hud 的子节点，一起被清）。 */
    function lanMountHud() { try { if (w.LANUI && w.LANUI.mountBattle) w.LANUI.mountBattle(); } catch (e) { } }
    /** 联机时本机阵营 */
    function mySide() { return (w.CR.lan && w.CR.lan.active) ? w.CR.lan.side : 'A'; }
    /** 对端阵营（联机时取反；单机时对端永远是 B 位的 AI 协作者） */
    function peerSide() { return mySide() === 'A' ? 'B' : 'A'; }
    // 渲染层也要知道本机阵营：协作者单位画成「较黑模型 + 墨绿色描边」
    w.CR.mySide = mySide();

    var el = h('div.battleRoot');
    var cv = h('canvas#battleCanvas', { width: 1920, height: 1080 });
    el.appendChild(cv);
    el.appendChild(h('div.vignette'));
    var hudHost = h('div');
    el.appendChild(hudHost);

    /* --------------------------------------------------------------------------
       资源加载失败横幅（第九十八轮 W1）
       用户口径：「加载失败要主动弹提示让玩家刷新，不许静默」。
       渲染层（render.js / anim.js）只负责**上报**（w.BRender.reportIssue），
       这里决定怎么弹：一条**常驻**横幅（不自动消失）+ 一次 toast + 一个刷新按钮。
       地图与战斗小人各自独立上报，互不吞并（kind = 'map' / 'unit'）。
       -------------------------------------------------------------------------- */
    var ISSUE_CN = { map: '地图资源', unit: '战斗小人模型' };
    var issueSeen = {};
    var issueBar = h('div.battleIssues', {
      style: 'position:absolute;left:50%;top:118px;transform:translateX(-50%);z-index:40;display:none;' +
             'min-width:520px;max-width:1100px;padding:12px 16px;background:rgba(26,10,12,.94);' +
             'border:1px solid #e8404a;box-shadow:0 8px 30px rgba(0,0,0,.55);color:#ffd9d6;' +
             'font-size:16px;line-height:1.75;pointer-events:auto'
    });
    el.appendChild(issueBar);
    /* 每种来源（地图 / 战斗小人）在横幅里**只占一行**，后到的详情覆盖前一条
       —— 否则同一种失败反复上报会把横幅堆成一堵墙。 */
    var issueRows = {};
    var issueHead = null;
    function showIssue(kind, text) {
      var cn = ISSUE_CN[kind] || kind;
      if (!issueSeen[kind]) {
        issueSeen[kind] = 1;
        try { w.K.toast('资源加载失败：请刷新页面（' + cn + '）', '#e8404a'); } catch (e) { }
      }
      if (!issueHead) {
        issueHead = h('div', { style: 'display:flex;align-items:center;gap:10px;font-weight:700;color:#ff8f88;font-size:17px' },
          h('span', '⚠ 资源加载失败，请刷新页面'),
          h('button', {
            style: 'margin-left:auto;padding:5px 14px;border:1px solid #e8404a;background:#e8404a;color:#fff;' +
                   'font-family:inherit;font-size:14px;cursor:pointer',
            onclick: function () { location.reload(); }
          }, '刷新页面'));
        issueBar.appendChild(issueHead);
      }
      var row = issueRows[kind];
      if (!row) { row = issueRows[kind] = h('div', { style: 'font-size:14px;color:#ffc9c4;margin-top:2px' }); issueBar.appendChild(row); }
      row.textContent = cn + '：' + text;
      issueBar.style.display = 'block';
      w.__battleIssues = w.__battleIssues || [];
      w.__battleIssues.push({ kind: kind, text: text, at: Date.now() });
    }
    w.BRender.onIssue = showIssue;

    var b = null, R = null, H = null, raf = 0, last = 0, acc = 0;
    var UI = {
      battle: null, wantSpeed: 1, mateSpeed: 1, selected: 0, dragging: null, hold: false
    };
    var skillBtns = h('div', { style: 'position:absolute;inset:0;pointer-events:none' });
    el.appendChild(skillBtns);

    /* ---------------- 联机：本地操作 → 广播 / 对端指令 → 镜像执行 ----------------
       原则：本机操作先在本地执行（零延迟手感），同时把「指令」广播给对端；
             对端收到后在自己的 Battle 上执行同一条指令。
             uid 由「动作发起方」分配（A 段 1000+ / B 段 1001000+），
             与消息到达顺序无关，因此 retreat / castSkill 永远对得上。      */
    function doDeploy(side, slot, x, y, facing) {
      if (!b) return { ok: false, why: '战斗未开始' };
      var uid = b.nextOpUid();
      var res = b.deploy(side, slot, x, y, facing, uid);
      if (res.ok) lanSend('deploy', { side: side, idx: slot.idx, x: x, y: y, facing: facing, uid: uid });
      return res;
    }
    function applyRemoteDeploy(d) {
      if (!b || b.finished || !d) return;
      var sd = b.sides[d.side]; if (!sd) return;
      var slot = null;
      for (var i = 0; i < sd.deck.length; i++) { if (sd.deck[i].idx === d.idx) { slot = sd.deck[i]; break; } }
      if (!slot) { if (d.idx === 99) slot = sd.itemSlot; if (!slot) return; }
      var r = b.deploy(d.side, slot, d.x, d.y, d.facing, d.uid);
      if (!r.ok && w.CR.lan && w.CR.lan.ST.debug) console.log('[lan] 远端部署未生效：' + r.why, d);
      if (H) H.buildDeck();
      invalidate();
    }
    function doRetreat(uid) {
      if (!b) return false;
      var ok = b.retreat(uid);
      if (ok) lanSend('retreat', { uid: uid });
      invalidate();
      return ok;
    }
    function doCast(uid) {
      if (!b) return false;
      var ok = b.castSkill(uid);
      if (ok) lanSend('castSkill', { uid: uid });
      return ok;
    }
    function doRequestCost() {
      var rr = b.requestCost(mySide());
      if (!rr.ok) w.K.toast(rr.why);
      else { w.K.toast('协作者支援了 ' + rr.give + ' 点费用'); lanSend('requestCost', { side: mySide() }); }
      return rr;
    }
    function applyRemoteCost(side) {
      if (!b) return;
      var rr = b.requestCost(side);
      if (rr.ok) H.toast('队友请求费用，已划拨 ' + rr.give);
    }
    /** 把引擎里双方 wish 同步到 HUD 的两盏灯与 UI.wantSpeed / mateSpeed */
    function syncSpeedUi() {
      if (!b) return;
      var mine = mySide(), peer = mine === 'A' ? 'B' : 'A';
      UI.wantSpeed = b.sides[mine].wantSpeed;
      UI.mateSpeed = b.sides[peer].wantSpeed;
      if (H && H.update) H.update();
    }
    function doRequestSpeed() {
      if (!lanOn()) { UI.requestSpeed(); return; }
      var side = mySide();
      if (b.sides[side].wantSpeed === 2) {
        b.cancelSpeed(side); lanSend('speedCancel', { side: side });
        w.K.toast('已取消二倍速'); syncSpeedUi(); return;
      }
      var rr = b.requestSpeed(side, 2);
      lanSend('speedRequest', { side: side });
      w.K.toast(rr.on ? '双方均已确认，二倍速开启' : '已申请二倍速，等待协作者确认');
      syncSpeedUi();
    }
    function applyRemoteSpeed(side, on) {
      if (!b) return;
      var mine = mySide();
      if (on) {
        b.requestSpeed(side, 2);
        if (b.speed === 2) w.K.toast('双方均已确认，二倍速开启');
        else if (b.sides[mine].wantSpeed !== 2) w.K.toast('协作者申请二倍速，点击倍速按钮同意');
      } else {
        b.cancelSpeed(side);
        w.K.toast('协作者取消了二倍速');
      }
      syncSpeedUi();
    }
    function doTogglePause() {
      if (!b) return;
      var next = !b.paused;
      b.setPause(next);
      H.pause.style.display = next ? 'flex' : 'none';
      lanSend('pause', { paused: next });
      if (next) w.K.toast('已暂停，协作者同步暂停');
    }
    function applyRemotePauseRequest(side) { receivePauseRequest(side); }
    function applyRemotePauseAnswer(d) { receivePauseAnswer(!!(d && d.agree)); }
    function applyRemotePause(d) {
      if (!b) return;
      b.setPause(!!d.paused);
      H.pause.style.display = b.paused ? 'flex' : 'none';
      w.K.toast(b.paused ? '协作者暂停了比赛' : '协作者继续了比赛');
    }
    function doSkipRest() {
      b.skipRest(mySide());
      lanSend('skipRest', { side: mySide() });
      w.K.toast('已请求跳过休整');
    }
    function doMark(x, y) {
      b.markers = b.markers || [];
      b.markers.push({ x: x, y: y, side: mySide() });
      if (b.markers.length > 3) b.markers.shift();
      lanSend('mark', { x: x, y: y, side: mySide() });
    }

    /* ==========================================================================
       输入：官方式「选卡 → 选位置 → 选方向」三步，全程可取消
         drag  ：从手牌拖出，ghost 跟随光标
         aim   ：已落位，拖动选择朝向，松开确认；右键 / Esc 取消
         mark  ：按住左下「拖动标记」拖到地块松开
       ========================================================================== */
    function tileFromEvent(ev) {
      var r = cv.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width * cv.width;
      var y = (ev.clientY - r.top) / r.height * cv.height;
      var g = R.unproj(x, y);
      return [Math.floor(g[0]), Math.floor(g[1])];
    }
    function screenFromEvent(ev) {
      var r = cv.getBoundingClientRect();
      return [(ev.clientX - r.left) / r.width * cv.width, (ev.clientY - r.top) / r.height * cv.height];
    }
    function inBounds(x, y) { return x >= 0 && y >= 0 && x < b.W && y < b.H; }

    /* ---------------- 部署原因（逐格 + 全局） ----------------
       参考 参考项目 ui/gameLogic/placement.js 的 canPlace() / boardTargets() / dropFailureReason()：
       那里把"为什么不能放"拆成不同的 code 交给 UI，UI 再逐格着色 + 给一句人话。
       本项目原来只有 ok 布尔值 —— 玩家只看到"红的不能放"，分不清是站位不对、
       被占了、地形不行，还是费用/部署位不够。 */
    function deployReason(slot, x, y) {
      var mside = mySide(), s = b.sides[mside];
      if (!s || s.dead) return { k: 'other', why: '当前无法部署' };
      if (!slot.ready) return { k: 'other', why: '再部署中 ' + Math.ceil(slot.cd) + 's' };
      var isMelee = slot.kind === 'item' ? false : (slot.pos === 'MELEE');
      /* 玩法自带地形判定（障碍漂航：可部署位来自漂流艇甲板） */
      var bypass = !!(b.modeObj && b.modeObj.terrainOK && b.modeObj.terrainOK(mside, slot, x, y));
      if (!bypass) {
        var t = w.AKBattle.buildable(b.grid, x, y, isMelee);
        if (!t && slot.flexible) t = w.AKBattle.buildable(b.grid, x, y, !isMelee);
        if (!t) {
          var raw = w.AKBattle.buildable(b.grid, x, y, !isMelee);
          if (raw === 1) return { k: 'type', why: '该格只能部署近战单位' };
          if (raw === 2) return { k: 'type', why: '该格只能部署远程单位' };
          return { k: 'terrain', why: '该格不可部署' };
        }
      }
      if (b.opAt(x, y)) return { k: 'occupied', why: '该位置已有单位' };
      if (s.cost < slot.cost) {
        return { k: 'global', why: '费用不足（需 ' + slot.cost + '，现有 ' + Math.floor(s.cost) + '）' };
      }
      var lim = (b.rule.limitOverride > 0 && b.rule.limitOverride < s.limit) ? b.rule.limitOverride : s.limit;
      if (slot.kind !== 'item' && b.deployedCount(mside) >= lim &&
          !(b.modeObj && b.modeObj.noLimitAt && b.modeObj.noLimitAt(mside, slot, x, y))) {
        return { k: 'global', why: '可部署人数已达上限（' + lim + '）' };
      }
      if (b.modeObj && b.modeObj.canDeploy) {
        var mv = b.modeObj.canDeploy(mside, slot, x, y);
        if (mv && mv.ok === false) return { k: 'other', why: mv.why || '无法放置' };
      }
      return { k: 'ok', why: '' };
    }
    /** 与格子无关的原因（费用 / 再部署），渲染层每帧只问一次 */
    function deployGlobalReason(slot) {
      var mside = mySide(), s = b.sides[mside];
      if (!s || s.dead) return { k: 'other', why: '当前无法部署' };
      if (!slot.ready) return { k: 'other', why: '再部署中 ' + Math.ceil(slot.cd) + 's' };
      if (s.cost < slot.cost) {
        return { k: 'global', why: '费用不足（需 ' + slot.cost + '，现有 ' + Math.floor(s.cost) + '）' };
      }
      return null;
    }

    function beginSession(kind, slot, idx) {
      var mside = mySide();
      var sd = b.sides[mside];
      var isItem = kind === 'item';
      UI.sel = {
        kind: kind, idx: idx, slot: slot, side: mside, isItem: isItem,
        x: -99, y: -99, facing: 1, placed: false
      };
      R.preview = {
        x: -99, y: -99, facing: 1,
        rangeId: isItem ? '0-1' : (slot.op ? slot.op.rangeId : '0-1'),
        isMelee: isItem ? false : (slot.pos === 'MELEE'),
        name: isItem ? null : (slot.op ? slot.op.name : (slot.name || null)),
        okAt: function (x, y) { return b.canDeploy(mside, slot, x, y).ok; },
        global: function () { return deployGlobalReason(slot); },
        cellAt: function (x, y) { return deployReason(slot, x, y).k; },
        cellWhy: function (x, y) { return deployReason(slot, x, y).why; }
      };
      UI.mode = kind === 'mark' ? 'mark' : 'drag';
      document.body.style.cursor = 'crosshair';
    }
    function endSession() {
      UI.mode = 'idle'; UI.sel = null; R.preview = null;
      document.body.style.cursor = '';
      invalidate();
    }
    function confirmDeploy() {
      var S2 = UI.sel; if (!S2 || !S2.placed) { endSession(); return; }
      var res = doDeploy(S2.side, S2.slot, S2.x, S2.y, S2.facing);
      if (!res.ok) { w.K.toast(res.why || '无法放置'); return; }   // 失败保持原位，允许改
      UI.selected = res.op ? res.op.uid : 0;
      endSession();
    }

    function onDown(ev) {
      if (!b || b.finished) return;
      if (ev.button === 2) {                       // 右键：取消 / 撤退
        if (UI.mode !== 'idle') { endSession(); return; }
        var t2 = tileFromEvent(ev);
        var o2 = b.opAt(t2[0], t2[1]);
        if (o2 && o2.side === mySide()) doRetreat(o2.uid);
        return;
      }
      if (ev.button === 0 && UI.mode === 'idle') beginPan(ev);   // 拖地面 = 平移相机（未拖动时不影响下面的点击选中）
      var t = tileFromEvent(ev);
      /* 阵地足球：守门员挡下的球进入我方待部署区，5 秒内点击场地即可重新开球 */
      if (UI.mode === 'idle' && b.modeObj && b.modeObj.ballInHand &&
          b.modeObj.ballInHand() === mySide()) {
        if (inBounds(t[0], t[1]) && b.modeObj.throwBall && b.modeObj.throwBall(t[0], t[1])) {
          w.K.toast('开球！');
          lanSend('ballThrow', { x: t[0], y: t[1] });
          return;
        }
      }
      if (UI.mode === 'drag') return;              // 由 window 上的 move/up 处理
      if (UI.mode === 'aim') {
        // 选向阶段仍可改格子，但只接受合法格（否则会把干员挪到不能放的地方，确认必然失败）
        if (inBounds(t[0], t[1]) && (t[0] !== UI.sel.x || t[1] !== UI.sel.y)) {
          var chk2 = b.canDeploy(UI.sel.side, UI.sel.slot, t[0], t[1]);
          if (chk2.ok) {
            UI.sel.x = t[0]; UI.sel.y = t[1];
            R.preview.x = t[0]; R.preview.y = t[1];
          }
        }
        confirmDeploy();
        return;
      }
      if (UI.mode === 'place') {
        if (!inBounds(t[0], t[1])) { endSession(); return; }
        // 官方手感：先选位置（落位后仍可改格），再选朝向，最后点击确认；右键全程可取消
        UI.sel.x = t[0]; UI.sel.y = t[1];
        UI.sel.facing = suggestFacing(t[0], t[1]);
        UI.sel.placed = true;
        R.preview.x = t[0]; R.preview.y = t[1]; R.preview.facing = UI.sel.facing;
        UI.mode = 'aim';
        document.body.style.cursor = 'crosshair';
        /* 点到的格子如果不能放，立刻说明原因，不必等到"确认"才失败 */
        var rz = deployReason(UI.sel.slot, t[0], t[1]);
        w.K.toast(rz.k === 'ok' ? '移动鼠标选择朝向，点击确认部署；右键取消'
                                : ('无法部署：' + rz.why));
        invalidate();
        return;
      }
      // idle：选中 / 取消选中已部署干员
      var op = b.opAt(t[0], t[1]);
      if (op) { UI.selected = op.uid; invalidate(); return; }
      UI.selected = 0;
    }
    cv.addEventListener('mousedown', onDown);
    // 点选式操作（点手牌 → 点地块 → 选方向）：鼠标移动时 ghost 与朝向要跟着走
    cv.addEventListener('mousemove', function (ev) {
      if (!b || b.finished) return;
      if (UI.mode === 'place' || UI.mode === 'aim') moveDrag(ev);
    });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    /* ==========================================================================
       战场拖动平移（官方与参考项目都有：按住地面拖 = 相机沿地面平移）
         · 只在 idle（没有正在落位/选向/标记）时生效；按下点在 HUD 上时事件根本到不了 canvas
         · 拖动超过阈值才算平移，否则仍是一次「点击选中」
         · 相机平移写进同一个相机矩阵，所以 project()/unproject()/tileQuad()/tileSize()/depth()
           自动一起跟着走（点击落点、技能按钮、部署 ghost、标记都不会错位）
         · 夹取范围见 Camera.panLimit()（目标点不得跑出地图外扩半格 → 地图不可能被拖出视野）
         · 回到中心：双击战场 / 快捷键 0 或 Home
       ========================================================================== */
    var PAN = { on: false, moved: false, sx: 0, sy: 0, anchor: null };
    var PAN_TH = 5;                       // 画布像素：小于它算点击，不算拖动
    function canvasPt(ev) {
      var r = cv.getBoundingClientRect();
      return [(ev.clientX - r.left) / r.width * cv.width, (ev.clientY - r.top) / r.height * cv.height];
    }
    function panAllowed() { return !!(b && R && !b.finished && UI.mode === 'idle'); }
    function beginPan(ev) {
      if (!panAllowed()) return;
      PAN.on = true; PAN.moved = false;
      PAN.sx = ev.clientX; PAN.sy = ev.clientY;
      var p = canvasPt(ev);
      PAN.anchor = R.cam.unproject(p[0], p[1], 0);   // 按下时「抓住」的那块地面
      window.addEventListener('mousemove', panMove);
      window.addEventListener('mouseup', panEnd);
    }
    function panMove(ev) {
      if (!PAN.on) return;
      if (!PAN.moved) {
        if (Math.hypot(ev.clientX - PAN.sx, ev.clientY - PAN.sy) < PAN_TH) return;
        PAN.moved = true;
        cv.style.cursor = 'grabbing';
        if (UI.selected) { UI.selected = 0; invalidate(); }   // 拖动即取消选中
      }
      if (!PAN.anchor) return;
      var p = canvasPt(ev);
      var g = R.cam.unproject(p[0], p[1], 0);
      if (!g) return;
      /* 闭环：目标点 += (按下时抓住的地面点 − 当前光标下的地面点)。
         由 u_T(s) = u_0(s) + T（T = 相机目标点）可知这一步是**精确**的：
         抓住的那一点始终贴在光标下，也不会因为逐帧累加而漂移。 */
      R.cam.panTo(R.cam.px + (PAN.anchor[0] - g[0]), R.cam.py + (PAN.anchor[1] - g[1]));
      R._tex = null;
    }
    function panEnd() {
      window.removeEventListener('mousemove', panMove);
      window.removeEventListener('mouseup', panEnd);
      PAN.on = false; PAN.moved = false;
      cv.style.cursor = '';
    }
    /** 回到中心（双击 / 快捷键）；返回是否真的动过 */
    function recenterCamera(quiet) {
      if (!R || !R.cam) return false;
      var was = !R.cam.isCentered();
      R.recenter();
      if (was && !quiet) w.K.toast('相机已回到地图中心');
      return was;
    }
    cv.addEventListener('dblclick', function (ev) {
      if (!panAllowed()) return;
      recenterCamera();
      ev.preventDefault();
    });
    window.addEventListener('keydown', function (ev) {
      if (!b || b.finished) return;
      if (ev.key === 'Home' || ev.key === '0' || ev.key === 'Numpad0' || ev.code === 'Numpad0') {
        if (recenterCamera()) ev.preventDefault();
      }
    });
    // ESC 取消当前落位/选向（官方：随时可以取消）
    window.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && UI.mode !== 'idle' && b && !b.finished) { endSession(); ev.preventDefault(); }
    });

    /* 手牌：拖出 → 落位 → 选向 */
    function startDragFromCard(idx, ev) {
      var s0 = b.sides[mySide()].deck[idx];
      if (!s0) return;
      if (!s0.ready || b.sides[mySide()].cost < s0.cost) {
        w.K.toast(!s0.ready ? ('再部署中 ' + Math.ceil(s0.cd) + 's') : '费用不足');
        return;
      }
      UI._tapStart = ev ? { x: ev.clientX, y: ev.clientY } : null;
      UI._moved = false;
      beginSession('op', s0, idx);
      moveDrag(ev);
      window.addEventListener('mousemove', moveDrag);
      window.addEventListener('mouseup', endDrag);
    }
    function moveDrag(ev) {
      if (UI.mode !== 'drag' && UI.mode !== 'place' && UI.mode !== 'aim') return;
      if (UI._tapStart && ev && Math.hypot(ev.clientX - UI._tapStart.x, ev.clientY - UI._tapStart.y) > 6) UI._moved = true;
      var t = tileFromEvent(ev);
      if (UI.mode === 'aim') {
        // 已落位：根据光标相对干员中心的方向决定朝向
        var sc = screenFromEvent(ev);
        var pc = R.proj(UI.sel.x + .5, UI.sel.y + .5, R.heightAt(UI.sel.x, UI.sel.y));
        // 透视下纵向被压缩，用该格的实际高宽比还原成"格子空间"的方向
        var q = Math.max(0.35, Math.min(1, (R.tileSize(UI.sel.x + .5, UI.sel.y + .5, R.heightAt(UI.sel.x, UI.sel.y)) || 1) * 0.8));
        var dx = sc[0] - pc[0], dy = (sc[1] - pc[1]) / q;
        if (Math.hypot(dx, dy) > 18) {
          UI.sel.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 4);
          R.preview.facing = UI.sel.facing;
        }
        if (inBounds(t[0], t[1]) && (t[0] !== UI.sel.x || t[1] !== UI.sel.y)) {
          var chk = b.canDeploy(UI.sel.side, UI.sel.slot, t[0], t[1]);
          if (chk.ok) { UI.sel.x = t[0]; UI.sel.y = t[1]; R.preview.x = t[0]; R.preview.y = t[1]; }
        }
        return;
      }
      if (!inBounds(t[0], t[1])) { R.preview.x = -99; R.preview.y = -99; return; }
      R.preview.x = t[0]; R.preview.y = t[1];
      // 官方手感：光标在格子里偏向哪一侧，就朝哪一侧（没偏就用「朝向最近出怪口」的默认值）
      var f2 = facingFromCursor(t[0], t[1], screenFromEvent(ev));
      R.preview.facing = f2 || suggestFacing(t[0], t[1]);
      UI.sel.facing = R.preview.facing;
    }
    /** 光标相对格心的方向 → 朝向（1右 2下 3左 4上）；偏得不够多则返回 0 */
    function facingFromCursor(x, y, sc) {
      var c = R.tileRect(x, y, R.heightAt(x, y));
      var dx = sc[0] - (c[0] + c[2] / 2), dy = sc[1] - (c[1] + c[3] / 2);
      var nx = dx / (c[2] / 2), ny = dy / (c[3] / 2);
      if (Math.abs(nx) < 0.30 && Math.abs(ny) < 0.30) return 0;
      if (Math.abs(nx) >= Math.abs(ny)) return nx > 0 ? 1 : 3;
      return ny > 0 ? 2 : 4;
    }
    function endDrag(ev) {
      window.removeEventListener('mousemove', moveDrag);
      window.removeEventListener('mouseup', endDrag);
      if (!UI.sel) return;
      var t = tileFromEvent(ev);
      if (ev.button === 2) { endSession(); return; }              // 右键取消
      // 只是「点了一下手牌」没拖动 → 进入放置模式，等玩家点地块（官方点选式操作）
      if (!UI._moved) {
        UI._moved = false;
        UI.mode = 'place';
        if (R.preview) { R.preview.x = -99; R.preview.y = -99; }
        document.body.style.cursor = 'copy';
        w.K.toast('点击战场选择位置，右键取消');
        return;
      }
      UI._moved = false;
      if (!inBounds(t[0], t[1]) || !R.preview || R.preview.x < 0) {
        /* 丢在不能放的地方：必须当场说清为什么（参考项目 dropFailureReason()）。
           原来这里是静默 endSession()，玩家只觉得"拖过去松手什么都没发生"。 */
        if (inBounds(t[0], t[1]) && UI.sel && UI.sel.slot) {
          var rw = deployReason(UI.sel.slot, t[0], t[1]);
          if (rw.why) w.K.toast('无法部署：' + rw.why);
        }
        endSession(); return;
      }
      UI.sel.x = t[0]; UI.sel.y = t[1]; UI.sel.placed = true;
      UI.sel.facing = R.preview.facing;
      UI.mode = 'aim';                                            // 进入选向阶段
      R.preview.x = t[0]; R.preview.y = t[1];
      /* 落点不合法就当场说明原因（参考项目 dropFailureReason()）——
         原来一律提示"移动鼠标选择朝向…"，玩家要等到点确认才知道放不下。 */
      var rz0 = deployReason(UI.sel.slot, t[0], t[1]);
      w.K.toast(rz0.k === 'ok' ? '移动鼠标选择朝向，点击确认部署；右键取消'
                               : ('无法部署：' + rz0.why));
    }
    /** 单击手牌（未拖动）：进入放置模式，ghost 跟随光标 */
    function clickCardToPlace(idx) {
      var s0 = b.sides[mySide()].deck[idx];
      if (!s0) return;
      if (!s0.ready || b.sides[mySide()].cost < s0.cost) {
        w.K.toast(!s0.ready ? ('再部署中 ' + Math.ceil(s0.cd) + 's') : '费用不足'); return;
      }
      beginSession('op', s0, idx);
      UI.mode = 'place';
      document.body.style.cursor = 'copy';
      w.K.toast('点击战场选择位置，右键取消');
    }
    /** 单击携带物：进入放置模式 */
    function clickItemToPlace() {
      var it = b.sides[mySide()].itemSlot;
      if (!it || !it.ready) { w.K.toast('携带物冷却中'); return; }
      beginSession('item', it, 99);
      UI.mode = 'place';
      w.K.toast('点击战场放置携带物，右键取消');
    }
    function suggestFacing(x, y) {
      var best = 1, bestD = 1e9;
      (b.routes || []).forEach(function (r) {
        if (!r.pts || !r.pts.length) return;
        var s0 = r.pts[0];
        var dx = s0[0] - x, dy = s0[1] - y;
        var d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 4); }
      });
      return best;
    }
    function invalidate() { if (H) { H.buildDeck(); if (H.updateDeckSel) H.updateDeckSel(UI.sel); } }

    /* 携带物：拖拽放置 */
    function bindItem() {
      if (!H.itemSlot) return;
      H.itemSlot.addEventListener('click', function (ev) { if (UI.mode === 'idle') clickItemToPlace(); });
      H.itemSlot.onmousedown = function (ev) {
        if (ev.button === 2) return;
        if (!b || b.finished) return;                      // 先判空：b 还没建好时原来会直接抛 TypeError
        var it = b.sides[mySide()].itemSlot; if (!it || !it.ready) { w.K.toast('携带物冷却中'); return; }
        UI._tapStart = { x: ev.clientX, y: ev.clientY }; UI._moved = false;
        beginSession('item', it, 99);
        moveDrag(ev);
        window.addEventListener('mousemove', moveDrag);
        window.addEventListener('mouseup', endDrag);
        ev.preventDefault();
      };
    }

    /* 拖动标记：按住 → 拖到地块 → 松开 */
    function bindMark() {
      if (!H.markBtn) return;
      H.markBtn.addEventListener('mousedown', function (ev) {
        if (ev.button === 2) return;
        if (!b || b.finished) return;                      // 守卫必须在前：原来先读 b.markerCd，b 为空时这里就抛了
        if (b.markerCd > 0) { w.K.toast('标记冷却中 ' + Math.ceil(b.markerCd) + 's'); return; }
        UI.mode = 'mark';
        document.body.style.cursor = 'crosshair';
        var ghost = h('div', { style: 'position:absolute;width:56px;height:56px;border:4px solid #18b7f0;' +
          'transform:translate(-50%,-50%);pointer-events:none;z-index:60;box-shadow:0 0 18px rgba(24,183,240,.8)' });
        el.appendChild(ghost);
        var move = function (e2) {
          var r2 = el.getBoundingClientRect();
          ghost.style.left = ((e2.clientX - r2.left) / r2.width * 1920) + 'px';
          ghost.style.top = ((e2.clientY - r2.top) / r2.height * 1080) + 'px';
        };
        var up = function (e2) {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
          ghost.remove();
          document.body.style.cursor = '';
          UI.mode = 'idle';
          var t = tileFromEvent(e2);
          if (inBounds(t[0], t[1])) {
            doMark(t[0], t[1]);
            b.markerCd = 6;
            w.K.toast('已标记 (' + t[0] + ',' + t[1] + ')');
          }
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        move(ev);
        ev.preventDefault();
      });
    }

    /* 暂停请求：单机时 AI 会在片刻后同意；联机时发给对端 */
    function requestPause() {
      if (!b || b.finished) return;
      if (b.paused) { UI.togglePause(); return; }
      if (lanOn()) { b.pendingPause = mySide(); lanSend('pauseRequest', { side: mySide() }); w.K.toast('已发送暂停申请，等待协作者同意'); return; }
      w.K.toast('已发送暂停申请…');
      setTimeout(function () {
        if (!b || b.finished) return;
        b.setPause(true); H.pause.style.display = 'flex';
        w.K.toast('协作者已同意暂停');
      }, 600);
    }
    function receivePauseRequest(side) {
      if (!b || b.finished) return;
      b.pendingPause = side;
      H.showPauseRequest(side, function (agree) {
        H.hidePauseRequest();
        lanSend('pauseAnswer', { agree: agree, side: mySide() });
        if (agree) { b.setPause(true); H.pause.style.display = 'flex'; }
      });
    }
    function receivePauseAnswer(agree) {
      if (!b) return;
      if (agree) { b.setPause(true); H.pause.style.display = 'flex'; w.K.toast('协作者已同意暂停'); }
      else w.K.toast('协作者拒绝了暂停申请');
    }

    /* 原来这里还有第二个 window keydown（escCancel）与上面 445 行的 Escape 监听重复：
       两个都从不 removeEventListener（onLeave 只摘了 onKey），每重进一次战斗就多叠两个监听，
       一次 Esc 会被处理 N 次，旧闭包还会继续 endSession() 已经废弃的那一局。已删除。 */

    /* ---------------- UI 回调 ---------------- */
    UI.togglePause = function () {
      if (!b) return;
      if (b.paused) { b.setPause(false); H.pause.style.display = 'none'; lanSend('pause', { paused: false }); return; }
      if (b.pauseCd > 0) { w.K.toast('暂停冷却中'); return; }
      requestPause();
    };
    UI.setSpeed = function (v) {
      if (lanOn()) {                                  // 联机：二倍速需要双方确认
        var side = mySide();
        if (v === 2) { if (b.sides[side].wantSpeed !== 2) doRequestSpeed(); }
        else { b.cancelSpeed(side); lanSend('speedCancel', { side: side }); syncSpeedUi(); }
        return;
      }
      UI.wantSpeed = v; b.setSpeed(UI.mateSpeed === 2 && v === 2 ? 2 : 1);
    };
    UI.requestSpeed = function () {
      if (lanOn()) { doRequestSpeed(); return; }
      UI.mateSpeed = 2; UI.wantSpeed = UI.wantSpeed === 2 ? 1 : 2;
      b.setSpeed(UI.wantSpeed === 2 && UI.mateSpeed === 2 ? 2 : 1);
      w.K.toast(UI.wantSpeed === 2 ? '已开启二倍速，等待协作者确认' : '已关闭二倍速');
    };
    UI.requestCost = function () {
      if (lanOn()) { doRequestCost(); return; }
      var r = b.requestCost('A');
      if (!r.ok) w.K.toast(r.why);
      else w.K.toast('协作者支援了 ' + r.give + ' 点费用');
    };
    UI.beginMark = function () {
      w.K.toast('拖动标记：在地图上点击目标地块');
      var once = function (ev) {
        var t = tileFromEvent(ev);
        doMark(t[0], t[1]);
        cv.removeEventListener('mousedown', once, true);
        w.K.toast('已标记 (' + t[0] + ',' + t[1] + ')');
      };
      cv.addEventListener('mousedown', once, true);
    };
    UI.toggleGrid = function () { R.showGrid = !R.showGrid; };
    UI.retry = function () {
      if (lanOn() && !UI._peerGone) { w.K.toast('联机对局无法单方面重开'); return; }
      restart();
    };
    UI.quit = function () { b.paused = true; b.finish(false); lanSend('surrender', {}); showResult(); };
    UI.skipRest = function () {
      if (lanOn() && !UI._peerGone) { doSkipRest(); return; }
      b.skipRest('A'); b.skipRest('B'); w.K.toast('已请求跳过休整');
    };

    /* ---------------- 技能按钮浮层 ---------------- */
    /* 干员技能按钮（官方样式：菱形 + 技能图标 + 技力环 + READY）
       只画**本机这一侧**的干员——原来把协作者/AI 的技能按钮也画出来了 */
    /* 技能按钮**按 uid 常驻**，每帧只更新位置/状态，绝不整块重建。
       原因（__skdiag.js 实测）：原来每帧 clear+append，mousedown 与 mouseup 落在两个不同的节点上，
       Chrome 根本不会产生 click 事件 —— 表现就是「就绪图标点了没反应」。 */
    var skMap = {};
    /* 技能按钮相对地块的比例（?skratio=0.7 可调）：1 = 与地块同宽 */
    var SK_RATIO = (function () {
      var m = /[?&]skratio=([\d.]+)/.exec(location.search || '');
      var v = m ? parseFloat(m[1]) : NaN;
      return (isFinite(v) && v > 0.1 && v < 3) ? v : 0.7;
    })();
    function dropSkBtn(uid) {
      var rec = skMap[uid]; if (!rec) return;
      if (rec.box.parentNode) rec.box.parentNode.removeChild(rec.box);
      delete skMap[uid];
    }
    function renderSkillButtons() {
      var mine = mySide(), seen = {};
      b.ops.forEach(function (o) {
        if (o.dead || o.kind !== 'op' || !o.spMax || o.side !== mine) return;
        seen[o.uid] = 1;
        var hl = R.heightAt(o.x, o.y);
        var p = R.proj(o.x + .5, o.y + .5, hl);
        var T = R.tileSize(o.x + .5, o.y + .5, hl);
        var ready = b.canCast(o);
        var pct = o.spMax ? Math.max(0, Math.min(1, o.sp / o.spMax)) : 0;
        var rec = skMap[o.uid];
        if (!rec) {
          var box = h('button.skbtn', {
            style: 'position:absolute;pointer-events:auto',
            onclick: function () {                       // 点击时按 uid 重新取实体，避免持有过期对象
              var cur = b.opById ? b.opById(o.uid) : null;
              if (cur && b.canCast(cur)) doCast(cur.uid);
            }
          }, h('span.ring'), h('span.ic'), h('span.lb'));
          rec = skMap[o.uid] = { box: box, ring: box.children[0], ic: box.children[1], lb: box.children[2], icon: null };
          skillBtns.appendChild(box);
        }
        /* 第 98 轮 · 集成：技能按钮改成「跟着地块大小的固定比例」，不再用 62px 固定像素。
           原因（用户实测）：堡垒这类地图 T 只有 40 多像素，小人本身才 ~28px，
           62px 的按钮直接糊在干员身上。现在 布局盒仍是 62（CSS 不动），只用 transform 缩：
           transform-origin: 0 100% → 视觉左下角 = 锚点，永远贴在干员头顶右上方。
           比例 0.7（?skratio= 可调），下限 22px（保点击面积），上限 62px（大图不变样）。 */
        var skR = SK_RATIO, S = Math.max(22, Math.min(62, T * skR));
        rec.box.style.transform = 'scale(' + (S / 62).toFixed(3) + ')';
        rec.box.style.transformOrigin = '0 100%';
        rec.box.style.left = (p[0] + T * 0.42) + 'px';
        rec.box.style.top = ((p[1] - T * 0.13) - 62) + 'px';
        rec.box.className = 'skbtn' + (ready ? ' ready' : '') + (o.skillActive ? ' active' : '');
        rec.box.title = (o.skill && o.skill.name ? o.skill.name : '技能') + '　技力 ' + Math.floor(o.sp) + '/' + o.spMax + (ready ? '　（点击释放）' : '');
        rec.ring.style.background = 'conic-gradient(#ffd200 ' + (pct * 360).toFixed(0) + 'deg, rgba(255,255,255,.18) 0)';
        rec.lb.textContent = ready ? 'READY' : String(Math.floor(o.sp));
        if (rec.icon !== o.skillIdx) {
          rec.icon = o.skillIdx;
          var icon = null;
          try {
            if (w.CR.skillIconUrl && o.skill && o.skill.sid) icon = w.CR.skillIconUrl(o.skill.sid, (o.skillIdx || 0) + 1);
          } catch (e) { }
          rec.ic.style.backgroundImage = icon ? 'url(' + icon + ')' : 'none';
        }
      });
      Object.keys(skMap).forEach(function (uid) { if (!seen[uid]) dropSkBtn(uid); });
    }

    /* ---------------- 主循环 ---------------- */
    function loop(ts) {
      raf = requestAnimationFrame(loop);
      beginBattle();   // 兜底：演出定时器被节流也不会卡住开战与联机握手（幂等）
      // dt 上限 0.15s：即使只有 7fps 也能让战斗时间跟上现实（原来 0.05 会让 20fps 只剩一半速度）
      var dt = Math.min(0.15, (ts - last) / 1000 || 0); last = ts;
      if (!UI.hold) {
        acc += dt;
        var step = 1 / 30;
        var guard = 0;
        // 联机：只推进本地模拟（对端自己跑）；单机或对端掉线：AI 接管 B 方
        var ais = (lanOn() && !UI._peerGone) ? [] : [peerSide()];
        while (acc >= step && guard++ < 12) {
          b.tick(step);
          for (var qi = 0; qi < ais.length; qi++) aiTick(step, ais[qi]);
          acc -= step;
        }
      }
      R.draw(dt);
      H.update();
      // 干员详情面板：优先选中的已部署干员，其次正在拖动/放置的手牌
      try {
        var selOp = UI.selected ? b.opById(UI.selected) : null;
        if (selOp && selOp.dead) { selOp = null; UI.selected = 0; }
        var dSlot = (UI.sel && UI.sel.slot) ? UI.sel.slot : null;
        H.updateOpPanel(selOp, dSlot);
      } catch (e) { }
      renderSkillButtons();
      drain();
      /* 钩子 (c)(d)：逐 tick 指纹（每 30 tick）+ 房主周期快照 */
      lanTickReport();
      lanMaybeSnap();
    }
    /* ---------------- AI 协作者（B 方） ---------------- */
    /** 最近航线的距离 + 该处「敌人行进方向」对应的朝向（1右 2下 3左 4上，见 formula.js）。
        pts 由侵入点排到目标点，所以取相邻两点的差就是敌人走过来时的方向。 */
    function routeNear(x, y) {
      var bd = 1e9, face = 1;
      var rs = b.routes || [];
      for (var i = 0; i < rs.length; i++) {
        var pts = rs[i].pts || [];
        for (var j = 0; j < pts.length; j++) {
          var d = Math.abs(pts[j][0] - x) + Math.abs(pts[j][1] - y);
          if (d >= bd) continue;
          bd = d;
          var a, c;
          if (pts[j + 1]) { a = pts[j]; c = pts[j + 1]; }
          else if (j > 0) { a = pts[j - 1]; c = pts[j]; }
          else { a = pts[j]; c = pts[j]; }
          var dx = c[0] - a[0], dy = c[1] - a[1];
          if (dx || dy) face = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 1 : 3) : (dy >= 0 ? 2 : 4);
        }
      }
      return { d: bd, face: face };
    }
    var aiT = 0;
    /** AI 协作者：单机时驱动 B 方；联机对端掉线后接管对端阵营 */
    function aiTick(dt, side) {
      side = side || peerSide();
      if (lanOn() && !UI._peerGone) return;
      /* 非掉线（单机 AI 协作）时只驱动**对端**阵营，且必须真是「AI 协作者」。
         掉线后 AI 接管的是对端阵营 —— 原来这里写死 'B'：本机是协作者（B 位）、
         房主（A 位）掉线时，AI 会去接管**自己**这一侧，A 方永远没人操作、比赛空转。 */
      if (!UI._peerGone && !(side === peerSide() && w.CR.mate.isAI)) return;
      aiT -= dt;
      if (aiT > 0) return;
      aiT = 1.6;
      var sd = b.sides[side];
      if (!sd || sd.dead) return;
      if (b.remainingSlots(side) <= 0) return;
      var slots = sd.deck.filter(function (d) { return d.ready && d.cost <= sd.cost; });
      if (!slots.length) return;
      /* 沿敌方航线找可部署格。
         第 114 轮修（用户报「AI 错位」）：
         · 原来拿 slots[0] 探格、却随机挑一张卡去落 —— 随机到的卡若放不进那一格
           （地面对空、射程图、地形限制各不相同）整轮就空转，AI 看起来在原地发呆；
         · 朝向原来是「格子在哪半场就朝哪边」猜的，常常把攻击范围甩到敌人来路的反方向。
         现在：每张可出卡各自评分，落「离航线最近」的那张；朝向取最近航段的**行进方向**
         （pts 从侵入点排到目标点），即敌人先经过的方向 —— 近战正好挡在正面，
         远程的射程也罩住来路。 */
      var best = null, bestSlot = null, bestScore = 1e9;
      for (var si = 0; si < slots.length; si++) {
        var cand = slots[si];
        for (var y = 0; y < b.H; y++) for (var x = 0; x < b.W; x++) {
          if (!b.canDeploy(side, cand, x, y).ok) continue;
          var nu = routeNear(x, y);
          if (nu.d < bestScore) { bestScore = nu.d; best = [x, y]; bestSlot = cand; }
        }
      }
      if (!best || !bestSlot) return;
      var ar = doDeploy(side, bestSlot, best[0], best[1], routeNear(best[0], best[1]).face);
      if (ar.ok && side !== mySide()) { /* doDeploy 已广播 */ }
      H.buildDeck();
    }

    var lastRest = false, lastDone = false, finished = false;
    function drain() {
      var evs = b.drainEvents();
      evs.forEach(function (e) {
        if (e.t === 'deckRefresh') { invalidate(); }
        else if (e.t === 'builderWork') { H.toast('设施建筑工开始维护' + (e.name || '') + '（费用 -' + (e.fee || 0) + '）', '#ffd200'); }
        else if (e.t === 'builderPoor') { H.toast('维护费用不足，建筑工返回', '#e8404a'); }
        else if (e.t === 'facilityUp') { H.toast((e.name || '设施') + ' 升级至 ' + ['', 'Ⅰ', 'Ⅱ', 'Ⅲ'][e.lv], '#7fe6c0'); }
        else if (e.t === 'ballHand') {
          H.toast((e.side === mySide() ? '我方' : '协作者') + '守门员接到球，5 秒内点击场地开球', '#ffd200');
        } else if (e.t === 'ballThrown') {
          H.toast('开球', '#7fe6c0');
        } else if (e.t === 'segment') { H.toast('进入第 ' + (e.idx + 1) + ' 航段（' + String(e.code).replace('act2multi_raft_', '') + '）', '#8fd6ff'); }
        else if (e.t === 'escortDone') { H.toast('护送目标抵达终点，推进 ' + e.dist + ' 格', '#ffb066'); }
        else if (e.t === 'supplyPhase') { H.toast('第一阶段完成！限时击倒补给员可获得额外增益', '#ffd200'); }
        else if (e.t === 'rescue') { H.toast('营救成功 ' + e.n + ' 名' + (e.name || '平民'), '#7fe6c0'); }
        else if (e.t === 'supply') { H.toast('额外增益：' + (e.buff && e.buff.cn ? e.buff.cn : ''), '#ffd200'); H.showSupply(e.buff); }
        else if (e.t === 'rest') { H.showRest(b.rest); lastRest = true; }
        else if (e.t === 'phase2') { H.hideRest(); H.showTask(2); }
        else if (e.t === 'stageClear' && e.stage === 2) { }
        else if (e.t === 'item' || e.t === 'costRequest') { H.toast(e.name || ('费用 +' + e.give)); }
        else if (e.t === 'sideDead') {
          H.toast((e.side === 'A' ? '我方' : '协作者') + '目标点沦陷：失去指挥权，干员停止行动，'
            + '该目标点成为新的侵入点', '#e8404a');
        }
        else if (e.t === 'timeout') { H.toast('阶段超时，比赛提前结束', '#e8404a'); }
      });
      if (b.finished && !finished) { finished = true; setTimeout(showResult, 900); }
      if (b.objective.p2 && !lastDone && b.finished) { }
    }

    function showResult() {
      cancelAnimationFrame(raf);
      CR.lastResult = b.result;
      // 官方「战后评价一览」：本机阵营达成的评价
      if (b.result) {
        try {
          b.result.assess = b.assess(mySide()).map(function (a) { return a.cn; });
          b.result.assessMate = b.assess(mySide() === 'A' ? 'B' : 'A').map(function (a) { return a.cn; });
        } catch (e) { b.result.assess = []; b.result.assessMate = []; }
      }
      CR.lastBattleMeta = b.meta;
      w.Router.go('result');
    }

    function start() {
      // 官方 bgmEvent → 曲目（data/bgm.js 的映射表，缺音源的曲目回退到常规项目战斗曲）
      try {
        if (w.SFX && b && b.L) {
          var ev = (w.CR_LEVEL_BGM || {})[b.L.id] || '';
          w.SFX.bgm(ev || 'warchaos');
        }
      } catch (e) { }
      var lan = CR.lan;
      var online = !!(lan && lan.active);
      var lineups = CR.lineupsForBattle();
      // 出怪包 seed：服务器建房时抽好并下发给两端（房主也不自己抽），两边同一个 seed
      var seed = online ? ((lan.ST.seed || (Math.floor(Math.random() * 0x7fffffff) || 7)) >>> 0) : 0;
      if (online) LANB.sideSeed = { side: lan.side, seed: seed };   // battleInit 握手时各自上报「我这一路的 seed」
      b = new w.AKBattle.Battle({
        stageId: CR.room.stageId,
        mode: CR.room.project,
        styles: { A: CR.styleOf('A'), B: CR.styleOf('B') },
        lineups: lineups,
        seed: seed || undefined,
        opUidBase: 1000 + (online && lan.side === 'B' ? 1000000 : 0)
      });
      UI._peerGone = false;
      UI.battle = b;
      if (!R) R = new w.BRender.Renderer(cv);
      R.showGrid = /[?&]grid=1/.test(location.search);   // 调试：强网格 + 可部署格 + 出怪路线
      R.setBattle(b);
      H = w.BHUD.build(hudHost, UI);
      lanMountHud();
      bindItem();
      bindMark();
      // 手牌拖拽
      H.deck.addEventListener('mousedown', onDeckDown);
      // 调试：?ff=秒 快进 + ?auto=1 自动部署（调试时跳过开场演出，直接开战）
      var qff = /[?&]ff=(\d+)/.exec(location.search);
      var qauto = /[?&]auto=1/.test(location.search);
      if (qff) b.start();
      if (qauto) autoDeploy();
      if (qff) {
        var skip = parseInt(qff[1], 10);
        for (var z = 0; z < skip * 30; z++) {
          b.tick(1 / 30);
          if (z % 150 === 0 && qauto) autoDeploy();
        }
      }
      // 调试：?sel=1 自动选中一名我方干员，便于查看立绘面板
      if (/[?&]sel=1/.test(location.search)) {
        autoDeploy();
        for (var z2 = 0; z2 < 60; z2++) b.tick(1 / 30);
        autoDeploy();
        var mine0 = b.ops.filter(function (o) { return o.side === mySide() && !o.dead; })[0];
        if (mine0) UI.selected = mine0.uid;
      }
      // 调试：?hover=x,y 选中手牌并把落位预览停在 (x,y)，用于截图核对格子对齐与朝向轮盘
      var qhov = /[?&]hover=(\d+),(\d+)/.exec(location.search);
      if (qhov) {
        clickCardToPlace(0);
        if (UI.sel) {
          var hx = parseInt(qhov[1], 10), hy = parseInt(qhov[2], 10);
          UI.sel.x = hx; UI.sel.y = hy; UI.sel.placed = true;
          UI.sel.facing = suggestFacing(hx, hy);
          UI.mode = 'aim';
          if (R.preview) { R.preview.x = hx; R.preview.y = hy; R.preview.facing = UI.sel.facing; }
        }
      }
      // 调试：?click=x,y 模拟「单击手牌 → 单击地块」部署
      var qclk = /[?&]click=(\d+),(\d+)/.exec(location.search);
      if (qclk) {
        clickCardToPlace(0);
        var cx0 = parseInt(qclk[1], 10), cy0 = parseInt(qclk[2], 10);
        if (UI.sel) {
          UI.sel.x = cx0; UI.sel.y = cy0;
          UI.sel.facing = suggestFacing(cx0, cy0);
          UI.sel.placed = true;
          if (R.preview) { R.preview.x = cx0; R.preview.y = cy0; R.preview.facing = UI.sel.facing; }
          confirmDeploy();
          H.buildDeck();
        }
      }
      // 开场
      /* 官方：开战前演出播完后才开始出怪与自动回费。
         但**演出绝不能成为开战的闸门**：演出本身的推进靠 HUD 里的 setTimeout，
         浏览器会把隐藏页面的定时器降频（headless/CDP 自测、切到后台的真实玩家），
         定时器迟迟不触发 → b.start() 与 initLanBattle() 永远不执行 →
         battle 路由已经到了却停在「一帧未走、双方阵容还是占位」的假战斗上。
         所以：回调照旧（两边几乎同时握手），另加一条「墙上时钟」兜底。 */
      beginGate = { done: false, online: online };
      /* BUG（已修）：演出期间**必须冻结战场时间**。
         原来 loop() 每帧兜底调用 beginBattle()（为了对抗浏览器对隐藏页面定时器的降频，
         这一条本身是对的），但它顺带在**第一帧**就把 b.start() 跑了 —— 于是身份组 + STAGE.1
         任务卡还在放、玩家还不能操作，怪物已经沿路线走了，开局就漏怪。
         这里把「开战 / 联机握手」与「战场时间」拆成两件事：
           · beginBattle() 仍然尽早执行（绝不能依赖会被降频的定时器）；
           · UI.hold 只冻结 tick（出怪、自动回费、移动全在 tick 里），演出播完再放开。
         UI.hold 这个标志在主循环里一直有判断，但此前**全工程没有任何地方给它赋值**。
         ?ff=N 快进是"跳过开场演出直接开战"，所以带 ff 时不冻结（自测/回归门禁行为不变）。 */
      if (!qff) introHold(true);
      H.showIdentity(function () { beginBattle(); introRelease(); });
      setTimeout(beginBattle, 3200);
      /* 兜底闸门：隐藏页面里 requestAnimationFrame 会被完全挂起、setTimeout 会被降频到分钟级，
         setInterval 仍在跑（实测 >=1 次/秒）。开战与联机握手绝不能依赖「定时器准时」。 */
      clearInterval(GATE_IV);
      GATE_IV = setInterval(beginBattle, 400);
      finished = false;
      last = performance.now(); acc = 0;
      /* 调试入口：**无条件挂载**（所有探针/性能测量都要用它；?diag=1 只额外开启标题栏实时读数） */
      w.__game = { b: b, UI: UI, H: H, R: R, el: el, cv: cv, api: UI, deploy: doDeploy, ready: function () { return !!b; },
                   __loop: { renderSkillButtons: renderSkillButtons, drain: drain } };
      if (DIAG && !w.__diagTimer) w.__diagTimer = setInterval(diagTick, 250);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(loop);
    }

    /* ---------------- 联机开战握手 ----------------
       1) 双方各自把自己那一路的 CR.lineupsForBattle() 发给对端，并带上 seed
       2) 收到对端数据后，用同一份 lineups + 同一 seed 重建 Battle
       3) 对端数据 3 秒未到则先用本地数据开打，避免卡死 */
    /** 开战闸门：演出播完 → b.start() + 联机握手。必须是**幂等**的，
        并且 loop() 每帧兜底调用 —— 隐藏页面的 setTimeout 会被浏览器降频，
        只靠演出回调 / 单次定时器会让战斗永远停在「一帧未走」的状态。 */
    var beginGate = null, GATE_IV = 0;
    function beginBattle() {
      if (!beginGate || beginGate.done) return;
      beginGate.done = true;
      try { if (b && !b.finished) b.start(); } catch (eB) { try { w.K.toast('战斗启动异常：' + (eB && eB.message), 4200); } catch (e2) { } }
      try { if (beginGate.online) initLanBattle(); } catch (eL) { try { w.K.toast('联机握手异常：' + (eL && eL.message), 4200); } catch (e3) { } }
      if (GATE_IV) { clearInterval(GATE_IV); GATE_IV = 0; }
    }

    /* ---------------- 开局演出闸门（只冻结战场时间，不影响开战与联机握手） ----------------
       · 演出 = HUD 的身份组展示（2.6s）+ STAGE.1 任务卡（3.2s），靠 setTimeout 推进；
       · 释放 = 演出回调，或 INTRO_MAX_MS 的墙上时钟兜底。
         兜底必须走 setInterval：隐藏页面里 setTimeout 会被降频到分钟级，setInterval 仍能 ~1 次/秒，
         否则玩家切到后台再切回来会一直停在冻结态（和 GATE_IV 同一个道理）。
       · 冻结期间 acc 不累积（主循环的 acc += dt 在 !UI.hold 分支内），所以放开后不会"补帧"。 */
    var INTRO_MAX_MS = 9000, introT0 = 0, INTRO_IV = 0;
    function introHold(on) {
      UI.hold = !!on;
      if (!on) { if (INTRO_IV) { clearInterval(INTRO_IV); INTRO_IV = 0; } return; }
      introT0 = Date.now();
      if (INTRO_IV) clearInterval(INTRO_IV);
      INTRO_IV = setInterval(function () {
        if (!UI.hold) { clearInterval(INTRO_IV); INTRO_IV = 0; return; }
        if (Date.now() - introT0 >= INTRO_MAX_MS) introRelease();
      }, 400);
    }
    function introRelease() {
      if (!UI.hold) return;
      UI.hold = false;
      acc = 0; last = performance.now();          // 不要把冻结期间的时间补进模拟
      if (INTRO_IV) { clearInterval(INTRO_IV); INTRO_IV = 0; }
    }
    var LANB = { synced: false, waitEl: null, want: null, t0: 0, sideSeed: null, sides: {},
                 built: false, kick: null, gen: 0, inited: false };   // gen = 本机开战的代数（旧回调据此作废）
    function initLanBattle() {
      var lan = CR.lan;
      if (LANB.inited) return;            // 开场演出与 loop 两条路径都可能触发，只初始化一次
      LANB.inited = true;
      LAN_GEN++;
      LANB.gen = LAN_GEN;
      /* LIVE() 的代数闸门：原来 LAN_REG 只在 build() 里取一次初值，而本函数随后就把 LAN_GEN
         自增了 —— 于是「本局」的 LIVE() 恒为 false，battleInit / deploy / retreat / castSkill
         等**全部联机业务回调都是死代码**（两端只是各跑各的本地模拟，看不到对方操作）。
         这里把当前代数同步给注册表，语义与注释一致：只有本局注册的回调才生效。 */
      LAN_REG = LAN_GEN;
      LANB.synced = false;
      // 只在没有「刚收到」的对端数据时清空；否则会把补投进来的 battleInit 抹掉
      if (!LANB.recvAt || (Date.now() - LANB.recvAt) > 15000) LANB.sides = {};
      /* **本端自己那一路也要放进 LANB.sides**：原来只靠对端的 battleInit 填，而服务器只把业务帧
         转给**其他人**（server.js relayBusiness: x !== fromConn），所以两边都只拿到「对方那一路」
         → 永远凑不齐 A/B，buildLanBattle 的第二阶段从来没执行过（两端其实各跑各的 start() 局，
         「两端阵容一致」只是靠 lineupForBattle 广播碰巧对上）。补上自己这一路，重建条件才可能满足。 */
      try { LANB.sides[lan.side === 'B' ? 'B' : 'A'] = CR.myLineupForBattle(); } catch (eOwn) { }
      LANB.built = false;
      LANB.t0 = Date.now();
      LANB.want = { stageId: CR.room.stageId, project: CR.room.project, diff: CR.room.diff,
                    seed: b.seed, sides: { A: null, B: null }, config: null };
      try { LANB.waitEl = showLanWait('正在与协作者同步战场数据…'); } catch (eW) { LANB.waitEl = null; }
      b.setPause(true);
      sendBattleInit(false);
      setTimeout(function () { if (!LANB.built) buildLanBattle(); }, 3500);
    }
    /** 记录对端 battleInit：A 端给 A 阵容、B 端给 B 阵容；两端都到齐才重建 */
    function notePeerInit(d) {
      LANB.recvAt = Date.now();
      if (!LANB.want) LANB.want = { sides: { A: null, B: null } };
      if (d.seed) LANB.want.seed = LANB.want.seed || d.seed;
      LANB.want.config = { stageId: d.stageId || CR.room.stageId, seed: LANB.want.seed, project: d.project, diff: d.diff };
      var hadBoth = !!(LANB.sides.A && LANB.sides.B);
      if (d.lineups && d.lineups.me) LANB.sides[d.side === 'B' ? 'B' : 'A'] = d.lineups.me;
      CR._peerLineup = (d.lineups && d.lineups.me) || CR._peerLineup;
      /* 对端 battleInit 比本机的兜底重建（阶段一 2.5 秒）还晚：那时已经用「本机权威视图」
         把缺的那一路补上并重建过了，两端阵容会不一致。这里补一次重建，把真正的对端阵容装进去。
         只补一次（LANB.rebuilt），避免来回震荡。 */
      if (LANB.built && !hadBoth && LANB.sides.A && LANB.sides.B && !LANB.rebuilt) {
        LANB.rebuilt = true;
        LANB.built = false;
        setTimeout(function () { if (!LANB.built) buildLanBattle(); }, 200);
        return;
      }
      if (!LANB.kick) LANB.kick = setTimeout(function () { LANB.kick = null; readyLanBuild(); }, 300);
    }
    /** 两端数据都到齐 → 再等一拍，让两边的重建时刻尽量靠拢 */
    function readyLanBuild() {
      if (LANB.built) return;
      if (!LANB.sides.A || !LANB.sides.B) return;
      var wait = Math.max(0, 300 - (Date.now() - LANB.t0));
      setTimeout(function () { if (!LANB.built) buildLanBattle(); }, wait);
    }
    /** 用「同一份 lineups + 同一个 seed」在**两端**重建 Battle —— 两端进入 battle 的战斗配置因此完全一致 */
    function buildLanBattle() {
      if (LANB.built) return;
      var lan = CR.lan;
      var gen = LANB.gen;
      var want = LANB.want || {};
      /* 阶段一：等到对端数据，或等够 2.5 秒（对端可能已经离开） */
      if (!LANB.synced) {
        var havePeer = !!(LANB.sides.A && LANB.sides.B);
        if (!havePeer && (Date.now() - LANB.t0) < 2500) return;
        LANB.synced = true;
        /* 对端数据没到齐也必须继续：原来这一步转给 readyLanBuild()，而它要求 A/B 都在场 →
           两边都不再推进，第二阶段永远不执行（本轮实测：guest 的 __lanHooks.builds 一直是 undefined，
           即重连恢复钩子根本没有落点）。这里直接兜底重建，用本机权威视图兜住缺的那一路。 */
        if (!LANB.kick) LANB.kick = setTimeout(function () { LANB.kick = null; if (!LANB.built) buildLanBattle(); }, 300);
        return;
      }
      LANB.built = true;
      RESUME.builds = (RESUME.builds || 0) + 1;
      if (LANB.waitEl) { LANB.waitEl.remove(); LANB.waitEl = null; }
      /* 阵容按**世界视角**装配：sides[A] 是房主那一份、sides[B] 是协作者那一份，
         与 CR.lineupsForBattle() 的约定一致（本次修正：不再按本机阵营左右互换，
         否则两端看到的 b.sides.A/B 内容相反、battle 快照对不上）。 */
      /* 钩子 (a)：重连恢复。有服务器留档的房主快照就以它为准（关卡 / seed / 阵容 / 风格 / 局面），
         没有才退回原来的 battleInit 握手 + 本机权威视图。 */
      var rs = resumeSnap();
      var A = LANB.sides.A || null, B = LANB.sides.B || null;
      if (rs && rs.lineups) { A = rs.lineups.A || A; B = rs.lineups.B || B; }
      if (!A || !B) {
        // 对端数据没到齐 → 退回本机权威视图（仍是世界视角）
        try { var loc = CR.lineupsForBattle(); A = A || loc.A; B = B || loc.B; } catch (e3) { }
      }
      var cfg = want.config || {};
      var wasStarted = !!(b && b.started);
      b = new w.AKBattle.Battle({
        stageId: (rs && rs.stageId) || cfg.stageId || CR.room.stageId,
        mode: (rs && rs.project) || CR.room.project,
        styles: (rs && rs.styles) || { A: CR.styleOf('A'), B: CR.styleOf('B') },
        lineups: { A: A, B: B },
        seed: ((rs && rs.seed) || cfg.seed || want.seed || 7) >>> 0,
        opUidBase: 1000 + (lan.side === 'B' ? 1000000 : 0)
      });
      UI.battle = b;
      /* 重建出来的是**另一份** Battle：b.start() 曾经在旧的上面调过，新的这份默认 started=false，
         于是时间不走、不出怪、不回费 —— 联机对局会停在第 0 秒（本轮实测：b.time 恒为 0）。 */
      if (wasStarted) { try { b.start(); } catch (eSt) { } }
      R.setBattle(b);
      H = w.BHUD.build(hudHost, UI);
      lanMountHud();
      bindItem();
      H.deck.addEventListener('mousedown', onDeckDown);
      /* 重建出来的这一份 Battle 才是真正在跑的那一份：必须把 __game 指向它。
         原来只换了 UI.battle，__game.b 还停在 start() 里那份局部视角的 Battle
         （协作者端 A/B 与房主端相反）——自测 / 调试读到的「战场快照」因此左右颠倒。 */
      if (w.__game) { w.__game.b = b; w.__game.UI = UI; w.__game.H = H; w.__game.R = R; }
      /* 重建出来的这一份 Battle 会**再播一遍**身份组 + 任务卡（HUD 内部定时器），
         这期间同样不能推进战场 —— 否则重建后立刻就开始走怪。 */
      introHold(true);
      H.showIdentity(introRelease);
      if (rs && restoreBattleState(b, rs)) {
        /* 钩子 (b)：恢复完成后重发一次 battleInit，让对端重新对齐 seed / 阵容 / 风格 */
        sendBattleInit(true, rs);
        H.toast('已按房主快照恢复战场（干员 ' + (RESUME.ops || 0) + ' 名）');
        RESUME.data = null;                      // 用完即弃：不让下一局误用旧快照
      } else {
        H.toast('战场同步完成');
      }
      setTimeout(function () {
        if (!b || gen !== LANB.gen) return;          // 旧一局的回调，丢弃
        try { syncSpeedUi(); } catch (eS) { }
      }, 400);
    }
    /* ================= 断线重连恢复（第 88 轮接线：钩子 a/b/c/d） =================
       · 房主每 5 秒 sendSnapshot(...) → 服务器留档 room.snap → 重连时随 resumed.snap 下发
       · 重连方：有快照就按快照重建战场；没有快照就 requestReplay(0)，
         由 net.js 的 onReplay 把服务器日志里的对端业务帧按序重放
       · 恢复完成后重发一次 battleInit（钩子 b）
       局限（见文档 88）：快照只带「还活着的干员 + 出怪指针 + 费用/生命」，敌人不回溯重建。 */
    function resumeSnap() {
      RESUME.snapProbe = (RESUME.snapProbe || 0) + 1;
      var d = RESUME.data;
      RESUME.probeNoData = d ? RESUME.probeNoData : (RESUME.probeNoData || 0) + 1;
      if (!d || (Date.now() - RESUME.at) > RESUME.ttl) return null;
      var s = d.snap || (CR.lan && CR.lan.snapshot) || null;
      var data = (s && s.data) ? s.data : null;
      if (!data) { RESUME.probeNoSnap = (RESUME.probeNoSnap || 0) + 1; return null; }
      return (typeof data === 'object' && data.v) ? data : null;
    }
    /** 从当前战场取一份「世界视角」的阵容（含技能 / 专精 / 模组） */
    function deckLineupOf(side) {
      var sd = b && b.sides && b.sides[side];
      if (!sd || !sd.deck || !sd.deck.length) return null;
      return sd.deck.map(function (d) {
        return { charId: d.charId, skillIdx: d.skillIdx || 0, mastery: (d.mastery == null ? 3 : d.mastery),
                 module: d.module || null, level: d.level || 90 };
      });
    }
    /** 房主侧战场快照（钩子 d 的载荷） */
    function makeSnapshot() {
      if (!b || !b.sides || !b.sides.A) return null;
      var ops = [];
      (b.ops || []).forEach(function (o) {
        if (!o || o.dead || o.kind !== 'op') return;      // 装置 / 携带物暂不参与恢复
        ops.push({ uid: o.uid, side: o.side, charId: o.charId, x: o.x, y: o.y, facing: o.facing,
                   hp: Math.round(o.hp || 0), sp: Math.round(o.sp || 0) });
      });
      return {
        v: 1, at: Date.now(), tick: Math.round((b.time || 0) * 30), time: +(b.time || 0).toFixed(3),
        phaseTime: +(b.phaseTime || 0).toFixed(3), spawned: b.spawned | 0, opUidSeq: b.opUidSeq | 0,
        seed: b.seed, stageId: CR.room.stageId, project: CR.room.project, diff: CR.room.diff,
        styles: { A: CR.styleOf('A'), B: CR.styleOf('B') },
        lineups: { A: deckLineupOf('A'), B: deckLineupOf('B') },
        cost: { A: b.sides.A.cost, B: b.sides.B.cost },
        life: { A: b.sides.A.life, B: b.sides.B.life },
        ops: ops
      };
    }
    /** 用快照把重建出来的 Battle 拉回房主那一局的局面（钩子 a 的落地） */
    function restoreBattleState(nb, rs) {
      if (!nb || !rs) return false;
      try {
        nb.start();
        if (typeof rs.time === 'number') { nb.time = rs.time; nb.phaseTime = rs.phaseTime || 0; }
        if (typeof rs.spawned === 'number') nb.spawned = Math.max(0, Math.min(rs.spawned, nb.spawnQueue.length));
        var placed = 0, failed = 0;
        (rs.ops || []).forEach(function (o) {
          var sd = nb.sides[o.side]; if (!sd || !sd.deck) { failed++; return; }
          var slot = null;
          for (var i = 0; i < sd.deck.length; i++) { if (sd.deck[i].charId === o.charId) { slot = sd.deck[i]; break; } }
          if (!slot) { failed++; return; }
          var keep = sd.cost; sd.cost = 999;            // 恢复不是「重新花一次钱」
          var r = null;
          try { r = nb.deploy(o.side, slot, o.x, o.y, o.facing, o.uid); } catch (eD) { r = null; }
          sd.cost = keep;
          if (r && r.ok && r.op) {
            placed++;
            if (typeof o.hp === 'number') r.op.hp = Math.max(1, o.hp);
            if (typeof o.sp === 'number') r.op.sp = o.sp;
          } else failed++;
        });
        ['A', 'B'].forEach(function (k) {
          var s = nb.sides[k]; if (!s) return;
          if (rs.cost && typeof rs.cost[k] === 'number') s.cost = rs.cost[k];
          if (rs.life && typeof rs.life[k] === 'number') s.life = rs.life[k];
        });
        if (typeof rs.opUidSeq === 'number') nb.opUidSeq = Math.max(nb.opUidSeq, rs.opUidSeq + 1);
        nb.setPause(false);
        RESUME.restored++; RESUME.ops = placed; RESUME.opsFailed = failed;
        return true;
      } catch (e) {
        console.error('[battle] 快照恢复失败', e);
        return false;
      }
    }
    /** 发 battleInit（首次握手 / 钩子 b 的恢复后重发共用） */
    function sendBattleInit(isResume, rs) {
      var lan = CR.lan;
      if (!lan || !lan.active || !b) return false;
      var lu = null;
      try { lu = { me: CR.myLineupForBattle(), peer: CR.peerLineupForBattle() }; } catch (e) { lu = null; }
      if (!lu) lu = { me: null, peer: null };
      if (isResume) {
        var snap = rs || resumeSnap();
        if (snap && snap.lineups) {
          var mineKey = (lan.side === 'B') ? 'B' : 'A';
          var peerKey = (mineKey === 'A') ? 'B' : 'A';
          if (snap.lineups[mineKey]) lu.me = snap.lineups[mineKey];
          if (snap.lineups[peerKey]) { lu.peer = snap.lineups[peerKey]; CR._peerLineup = snap.lineups[peerKey]; }
        }
      }
      try {
        lan.send('battleInit', {
          stageId: CR.room.stageId, project: CR.room.project, diff: CR.room.diff,
          seed: b.seed, side: lan.side, resume: !!isResume, lineups: lu
        });
        if (isResume) RESUME.reinit++;
        return true;
      } catch (e2) { return false; }
    }
    /* 钩子 (c)：战斗主循环每 30 tick 上报一次指纹 → 逐 tick 不同步检测才会生效。
       取值：[费用A, 费用B, 存活敌人数, A 方在场上干员数, B 方在场上干员数]。
       tick 用**战场时间**换算（b.time*30），重连方按快照恢复后与对端 tick 对齐。 */
    var fpLast = -999, fpAt = 0;
    function lanTickReport() {
      if (!lanOn() || !b || !b.started || b.finished) return;
      var tick = Math.round((b.time || 0) * 30);
      var nowMs = Date.now();
      /* 常规：每 30 tick 上报一次。
         兜底：超过 4.5 秒没有新的 tick（玩家切后台 / 暂停 —— 浏览器会把 requestAnimationFrame
         完全挂起）也补报一次「当前状态」。同 tick 同值 → 同 hash，不会因为补报而误判不同步。 */
      if (tick - fpLast < 30 && (nowMs - fpAt) < 4500) return;
      fpLast = tick; fpAt = nowMs;
      var v;
      try {
        v = [Math.floor(b.sides.A.cost), Math.floor(b.sides.B.cost),
             b.enemies.filter(function (e) { return !e.dead; }).length,
             b.ops.filter(function (o) { return !o.dead && o.side === 'A'; }).length,
             b.ops.filter(function (o) { return !o.dead && o.side === 'B'; }).length];
      } catch (e) { return; }
      RESUME.fp++; RESUME.fpTick = tick; RESUME.fpVals = v;
      RESUME.fpHash = CR.lan.reportFingerprint(tick, v);
    }
    /* 钩子 (d)：房主每 5 秒留档一份快照 → resumed.snap 才有内容 */
    var snapAt = 0;
    function lanMaybeSnap() {
      if (!lanOn() || !b || !b.started || b.finished) return;
      var lan = CR.lan;
      if (!lan.isHost) return;                          // 服务器只留档一份：由房主负责
      var t = Date.now();
      if (t - snapAt < SNAP_MS) return;
      snapAt = t;
      var s = makeSnapshot();
      if (!s) return;
      if (lan.sendSnapshot(s) !== false) RESUME.snaps++;
    }
    /* 隐藏页面（玩家切后台 / headless 自测里非活动标签）中 requestAnimationFrame 会被**完全挂起**，
       而 setInterval 仍会跑（本项目多处实测 ≥1 次/秒）—— 快照不能只挂在主循环上，否则房主一后台
       就再也不留档，resumed.snap 永远是 null。这里用定时器兜底（lanMaybeSnap 自带 5 秒节流）。 */
    var SNAP_IV = setInterval(function () {
      try { lanMaybeSnap(); } catch (e) { }
      try { lanTickReport(); } catch (e2) { }
    }, 1000);
    function showLanWait(txt) {
      var ov = h('div', { style: 'position:absolute;inset:0;z-index:60;background:rgba(0,0,0,.72);display:flex;' +
        'align-items:center;justify-content:center;flex-direction:column;gap:26px;pointer-events:none' },
        h('div.ak-spin'),
        h('div', { style: 'color:#e8e8e8;font-size:30px;letter-spacing:.06em' }, txt));
      el.appendChild(ov);
      return ov;
    }

    /* 联机：对端指令 → 本地镜像执行
       注意：battle 界面可能被多次进入，监听器是**每次进入都注册一份**的，
       因此每个回调都必须用 LIVE() 判断自己是不是「当前这一局」，否则上一局的回调会打到新战斗上。 */
    var LAN_REG = LAN_GEN;
    function LIVE() { return LAN_REG === LAN_GEN; }
    if (w.CR.lan) {
      w.CR.lan.on('battleInit', function (d) {
        if (!LIVE() || !d || !b) return;
        notePeerInit(d);
        buildLanBattle();
      });
      w.CR.lan.on('deploy', function (d) { if (LIVE()) applyRemoteDeploy(d); });
      w.CR.lan.on('retreat', function (d) { if (LIVE() && b && d) { b.retreat(d.uid); invalidate(); } });
      w.CR.lan.on('castSkill', function (d) { if (LIVE() && b && d) b.castSkill(d.uid); });
      w.CR.lan.on('requestCost', function (d) { if (LIVE()) applyRemoteCost((d && d.side) || 'B'); });
      w.CR.lan.on('speedRequest', function (d) { if (LIVE()) applyRemoteSpeed((d && d.side) || 'B', true); });
      w.CR.lan.on('speedCancel', function (d) { if (LIVE()) applyRemoteSpeed((d && d.side) || 'B', false); });
      w.CR.lan.on('pause', function (d) { if (LIVE()) applyRemotePause(d); });
      w.CR.lan.on('skipRest', function (d) { if (LIVE() && b) { b.skipRest((d && d.side) || 'B'); H.toast('协作者请求跳过休整'); } });
      w.CR.lan.on('ballThrow', function (d) {
        if (LIVE() && b && b.modeObj && d && b.modeObj.throwBall) b.modeObj.throwBall(d.x, d.y);
      });
      w.CR.lan.on('mark', function (d) {
        if (!LIVE() || !b || !d) return;
        b.markers = b.markers || [];
        b.markers.push({ x: d.x, y: d.y, side: d.side || 'B' });
        if (b.markers.length > 3) b.markers.shift();
      });
      w.CR.lan.on('peerLeft', function () {
        if (!LIVE() || !b) return;
        UI._peerGone = true;   // 对端掉线 → AI 接管其阵营，比赛可继续
        w.K.toast('协作者已断线，其阵营由 AI 接管', 4200);
      });

      /* 钩子 (a)：断线重连恢复。事件本体在**模块级**接住（见文件末尾的说明），
         这里只定义「当前这一局」怎么恢复。 */
      HOOK.onResumed = function () {
        var snap = resumeSnap();
        RESUME.hasSnap = !!snap;
        if (!snap) {
          /* 没有快照：让服务器把日志里的对端业务帧补一遍（net.js onReplay 会按序派发） */
          try { CR.lan.requestReplay(0); RESUME.replayAsked++; } catch (eR) { }
        }
        if (!b || b.finished) return;        // 战场还没建：交给 buildLanBattle() 消费
        if (snap) {
          /* socket 掉线但页面没刷新：按快照把当前这一局重建回去 */
          LANB.built = false; LANB.synced = true;
          try { buildLanBattle(); } catch (eB) { console.error('[battle] 重连重建失败', eB); }
        } else {
          sendBattleInit(true);              // 钩子 (b)
        }
      };
      /* 钩子 (e)：席位真正被服务器释放（grace 到期）→ AI 接管对端阵营。
         原来只监听 peerLeft，而 net.js 只对 grace:false 派发它 —— grace 到期这条路径没人接。 */
      HOOK.onPeerGone = function () {
        if (!b || !lanOn()) return;
        if (CR.lan.peerOnline) return;
        if (UI._peerGone) return;
        UI._peerGone = true;
        RESUME.peerGone++;
        try { w.K.toast('协作者席位已释放，其阵营由 AI 接管', 4200); } catch (e) { }
      };
      /* 对端重连回来 → 交还控制权（否则 AI 会一直替对方操作） */
      HOOK.onPeerBack = function () {
        if (!UI._peerGone) return;
        UI._peerGone = false;
        RESUME.peerBack = (RESUME.peerBack || 0) + 1;
        try { w.K.toast('协作者已重连，交还控制权', 3600); } catch (e) { }
      };
      /* 自测 / 排查入口：钩子**真实生效**计数 + 代数闸门状态 */
      w.__battleLanDbg = function () {
        return { gen: LAN_GEN, reg: LAN_REG, live: LIVE(), hasB: !!b, route: w.Router.current ? w.Router.current() : null,
                 inRoom: !!(CR.lan && CR.lan.inRoom), side: CR.lan && CR.lan.side,
                 synced: !!LANB.synced, built: !!LANB.built,
                 sides: { A: !!(LANB.sides && LANB.sides.A), B: !!(LANB.sides && LANB.sides.B) },
                 peerGone: !!UI._peerGone, hooks: RESUME };
      };
    }
    /** 手牌按下 → 开始拖拽（start 与联机重建后共用） */
    function onDeckDown(ev) {
      var card = ev.target.closest('.hud-bcard');
      if (!card) return;
      var idx = parseInt(card.dataset.idx, 10);
      startDragFromCard(idx, ev);
      ev.preventDefault();
    }
    function autoDeploy() {
      ['A', 'B'].forEach(function (side) {
        var sd = b.sides[side];
        if (!sd) return;
        var slots = sd.deck.filter(function (d) { return d.ready; });
        for (var i = 0; i < slots.length; i++) {
          var s2 = slots[i];
          if (sd.cost < s2.cost) continue;
          if (b.remainingSlots(side) <= 0) break;
          var spots = [];
          for (var y = 0; y < b.H; y++) for (var x = 0; x < b.W; x++) {
            if (b.canDeploy(side, s2, x, y).ok) {
              var d2 = Math.abs(x - b.W / 2) + Math.abs(y - b.H * 0.42);
              spots.push([x, y, d2]);
            }
          }
          spots.sort(function (p, q) { return p[2] - q[2]; });
          if (spots.length) b.deploy(side, s2, spots[0][0], spots[0][1], side === 'A' ? 4 : 2);
        }
      });
    }

    var DIAG = /[?&]diag=1/.test(location.search);
    function diagTick() {
      if (!DIAG || !b) return;
      try {
        document.title = 'DIAG ' + JSON.stringify({
          t: +b.time.toFixed(1), costA: +b.sides.A.cost.toFixed(1), costB: +b.sides.B.cost.toFixed(1),
          opsA: b.ops.filter(function (o) { return o.side === 'A' && !o.dead; }).length,
          opsB: b.ops.filter(function (o) { return o.side === 'B' && !o.dead; }).length,
          enemies: b.enemies.filter(function (e) { return !e.dead; }).length,
          mode: UI.mode, hasSel: !!UI.sel,
          selXY: UI.sel ? [UI.sel.x, UI.sel.y, UI.sel.placed, UI.sel.facing] : null,
          prevXY: R.preview ? [R.preview.x, R.preview.y] : null,
          paused: !!b.paused, errs: (w.__errs || []).slice(0, 3)
        });
      } catch (e) { document.title = 'DIAGERR ' + e.message; }
      var out = document.getElementById('diagout');
      if (!out) {
        out = document.createElement('pre');
        out.id = 'diagout';
        out.style.cssText = 'position:fixed;left:4px;top:118px;z-index:99999;color:#0f0;background:rgba(0,0,0,.78);font:13px/1.5 Consolas,monospace;padding:6px 8px;margin:0;pointer-events:none;white-space:pre-wrap;max-width:700px';
        document.body.appendChild(out);
      }
      out.textContent = document.title;
    }

    function restart() {
      cancelAnimationFrame(raf);
      clear(hudHost); clear(skillBtns); skMap = {};
      LANB.synced = false; LANB.want = null;
      start();
      if (w.__game) { w.__game.b = b; w.__game.UI = UI; }   // restart 会换一份 Battle，__game 必须跟着换
    }

    function onKey(e) {
      if (!b || b.finished) return;
      /* 第 105 轮 · 线 D：焦点在输入控件里时，战斗热键一律让路。
         否则在局内聊天框里打字会同时触发战斗操作 —— 空格会暂停、1/2 会改倍速、q 会把
         选中的干员撤退掉，Esc 还会把已经收起的聊天又推回战斗的「取消落位 / 暂停」。
         只加这一道放行判断，不改变任何战斗逻辑。 */
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.code === 'Space') { UI.togglePause(); e.preventDefault(); }
      else if (e.key === '1') UI.setSpeed(1);
      else if (e.key === '2') UI.requestSpeed();
      /* 第 104 轮 · W5：Esc **先收表情面板**，面板没开才走原来的「取消落位 / 暂停」。
         与参考项目 game.js 的 `if (L.emoteOpen) setEmoteOpen(false); else if (...)` 同序：
         Esc 只有一个含义，不会既收面板又把对局暂停掉。 */
      else if (e.key === 'Escape') {
        if (w.LANUI && w.LANUI.emotePanelOpen && w.LANUI.emotePanelOpen()) { w.LANUI.emotePanel(false); }
        else if (UI.mode !== 'idle') { endSession(); } else { UI.togglePause(); }
      }
      else if (e.key === 'q') { // 撤退选中
        if (UI.selected) b.retreat(UI.selected);
      }
    }

    return {
      el: el,
      theme: 'dark',
      onEnter: function () {
        /* force 重入（探针/重开一局）时 Router 不会先走 onLeave，
           直接 addEventListener 会把同一份 onKey 叠第二遍 —— 一次按键处理两次。
           先摘再挂，幂等。 */
        window.removeEventListener('keydown', onKey);
        window.addEventListener('keydown', onKey);
        // 联机：loading → battle 只重建一次，别把已经握手好的 Battle 推倒重来
        if (b && LANB.synced) return;
        try {
          if (b) { restart(); } else start();
        } catch (eE) {
          /* 进 battle 这一步以前是「静默失败」的：工厂里任何一个环节抛异常，
             Router 已经把 route 改成了 battle，页面却停在 loading 的 DOM 上，
             而且 __errs 里什么都没有（真实故障现场就是这样）。这里必须留痕。 */
          try { w.__errToast('battle onEnter 异常：' + ((eE && eE.stack) || eE)); } catch (e2) { }
          try { console.error('[battle] onEnter', eE); } catch (e3) { }
          throw eE;
        }
      },
      onLeave: function () {
      cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey);
      w.BRender.onIssue = null;      // 离开战斗：横幅元素随 DOM 一起消失，钩子不能留悬空引用
    }
    };
  }

  w.Router.register('battle', build);

  /* ==========================================================================
     钩子注册点（模块级，第 88 轮接线）
     --------------------------------------------------------------------------
     net.js 的 'resumed' / 'peerGone' 是**服务器控制帧事件**。刷新页面后，'resumed' 在
     「路由还停在 room、战斗屏 build() 还没执行」的时候就发出来了 —— 在 build() 里注册监听，
     刷新场景下必然错过（控制帧事件没有补投机制）。所以先在这里接住，存进 RESUME；
     build() 执行时再把本局的恢复逻辑挂到 HOOK 上，由这里转交。
     ========================================================================== */
  if (w.CR && w.CR.lan && w.CR.lan.on) {
    w.CR.lan.on('resumed', function (d) {
      RESUME.data = d || {}; RESUME.at = Date.now(); RESUME.seen++;
      if (HOOK.onResumed) { try { HOOK.onResumed(d || {}); } catch (e) { console.error('[battle] resumed 处理失败', e); } }
    });
    w.CR.lan.on('peerGone', function (d) {
      if (HOOK.onPeerGone) { try { HOOK.onPeerGone(d || {}); } catch (e) { console.error('[battle] peerGone 处理失败', e); } }
    });
    /* 对端重连回来（这条控制帧只走 K.emit('lan') 总线）：把 AI 接管交还回去 */
    if (w.K && w.K.listen) w.K.listen('lan', function (d) {
      if (d && d.t === 'peerRejoin' && HOOK.onPeerBack) { try { HOOK.onPeerBack(d); } catch (e) { } }
    });
  }
})(window);