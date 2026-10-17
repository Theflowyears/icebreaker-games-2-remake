/* ==========================================================================
   促融共竞 #2 · 复刻  core/net.js
   局域网联机（零依赖 WebSocket）—— 协议 v4（第 87 轮「联机模块重做」）

   设计要点
   ---------------------------------------------------------------------------
   · 每局只有一条 WebSocket：「建房 / 加入 / 重连」在服务器握手时一次性完成，
     之后所有同步都走 relay 信封 { t:'relay', n, from, d:{ t, seq, data } }；不会重复建连。
   · **服务器是房间状态的唯一权威**：昵称 / 比赛风格 / 准备状态 / 所选关卡 /
     项目 / 难度 / 模式 / 编队改动都先发给服务器，服务器更新后广播 { t:'state' }
     给房内所有人（含发起方），两端因此永远看到同一份状态。
   · 协议（客户端 → 服务器）v4
       hello   {v, min, token?}                      握手（旧名 hi 仍兼容）
       ping    {c}                                   应用层心跳 + 时钟同步（每 3 秒）
       create  {code,state,roster,name,style,seed}   建房（房主）
       join    {code,roster,name,style}              加入（协作者）
       resume  {code,token}                          **掉线/刷新后原地认领席位**
       room    {room:{project,diff,stageId,mode}}    改房间配置 —— **仅房主生效**
       profile {name?,style?,ready?,inPrep?,roster?} 改自己那一份
       roster  {roster} / ready {ready} / prep {inPrep}
       kick    {target}                              房主请离（target = 对端 cId / token）
       list    {}                                    房间列表
       resync  {from}                                缺失重传：补发服务器序号 > from 的业务帧
       snap    {data}                                host 快照（战斗恢复用；服务器留档）
       lineup  {lineup,style,roster}                **上报本机权威上场阵容**（第 97 轮 · W3：
                                                     刷新 / 重连后 resumed 原样回发，备赛页不再重抽）
       emote   {id,grp?}                            表情（官方白名单 id + 套组名；服务端 1 秒冷却 + 令牌桶 → RATE）
       chat    {text}                               局内聊天（≤200 字；换行在客户端与服务端都被抹平）
       leave   {} / state {} / relay {d}
     协议（服务器 → 客户端）v4
       welcome {v,min,serverNow,ips,port,limits}     握手应答（版本协商）
       error   {code,msg,detail}                     **错误码 + 人话**（非法帧不再静默）
       pong    {c,s} / created / joined / resumed / peer-joined / peer-left / peer-rejoin /
       peer-gone / kicked / closed / state / room / roster / ready / start / relay / ack / replay / snap / rooms
       lineup  {side,lineup,style,state}            服务器权威阵容广播（自己的那份是回执）
       emote   {side,id,grp,name,at}                表情广播（含发送方回执）
       chat    {side,name,text,at}                  聊天广播（含发送方回执）
   · 序号 / ack / 重传：本地每个业务帧带递增 seq 并进 OUTBOX，服务器回 ack{c:seq}
     （重复投递时 dup:true）；1.2 秒没 ack 就重传，最多 3 次。服务器按 (side,seq) 去重，
     所以重传绝不会被对端重复应用。收到 relay 时用服务器序号 n 检测缺口 → resync 补帧。
   · 心跳 / 超时：每 3 秒发 ping{c}；服务器侧 20 秒收不到任何应用层帧即判死（不再是客户端 15 秒猜）。
   · 断线重连：席位 token 存在 localStorage；socket 断开后自动退避重连 + resume，
     恢复到原房间 / 原席位 / 原编队 / 原选图 / 原 seed；房间级状态由服务器权威下发。
   · 时钟同步：welcome/pong/resumed/start/replay 都带服务器时间戳 → ST.clockOffset，
     serverTime() 给出「服务器现在几点」，两端按同一时刻开赛。
   · 不同步检测：房间级配置摘要自动互校（configDigest）；战斗层可用
     LAN.reportFingerprint(tick, 值) 上报逐 tick 指纹，不一致时触发 'desync' 事件。
   · 联机地址（云部署）：**同源优先 + 可配置覆盖** —— CR.lanOverrideUrl() 依次看
     ?lanhost=/?lanport= → window.CR_LAN_URL → <meta name="cr-lan-url"> →
     localStorage['cr.lan.url'] → CR.config.wsUrl；都没有就用同源（https 自动 wss://）。
     公网同源且没有覆盖时判定为「静态托管」：单机照玩，不去连空气（见 文档/100）。
   · 各自本地模拟：两边用相同的关卡数据、相同的 seed、相同的指令序列；随机出怪包
     由房主抽取的 seed 固定，两端 buildSpawns 结果一致。
   · 本机恒为「自己那一侧」：房主 = A、协作者 = B。
   · 未联机（CR.lan.active === false）时所有调用都是 no-op，单机行为不变。
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h;

  var PROTO = 4;          // 本客户端实现的协议版本
  var PROTO_MIN = 3;      // 能接受的最低服务器协议版本
  var PING_MS = 3000;     // 应用层心跳间隔
  var ACK_TIMEOUT = 1200; // 业务帧多少毫秒没 ack 就重传
  var ACK_TRIES = 3;      // 最多重传几次
  var OUTBOX_MAX = 96;
  var RECONNECT_MAX = 8;
  var LS_SESSION = 'cr.lan.session';
  var LS_LEASE = 'cr.lan.lease.';
  var LS_RECENT = 'cr.lan.recent';
  var SS_TAB = 'cr.lan.tab';

  /** 服务器错误码 → 人话（与 server.js 的 ERR_TEXT 对齐，多一条 VERSION 的场景说明） */
  var ERR_TEXT = {
    BAD_MSG: '无效的联机请求', VERSION: '服务器与本页面的联机协议版本不一致',
    RATE: '操作过于频繁，请稍后再试', HELLO_REQUIRED: '请先完成握手',
    ROOM_NOT_FOUND: '房间不存在或已关闭（可能是房间号打错了，或对方的房间已经关闭）',
    ROOM_FULL: '房间已满（一个房间只能有两名玩家）',
    ROOM_STARTED: '比赛已经开始，无法再加入这个房间',
    NOT_IN_ROOM: '你已不在这个房间中', NOT_HOST: '联机中：项目 / 地图 / 模式由房主决定',
    NO_SEAT: '原席位已被释放，无法恢复到刚才的对局', TOKEN_BAD: '房间凭证无效，无法恢复席位',
    SERVER_FULL: '服务器房间数已达上限，请稍后再试', KICKED: '你已被房主请离房间',
    INTERNAL: '服务器内部错误', NO_SERVER: '本站是静态部署（没有联机服务器）：单机玩法正常，联机请自备服务器'
  };

  /* ============================ 状态 ============================ */
  var ST = {
    ws: null,
    connected: false,      // WS 已打开
    inRoom: false,         // 已在房间里（创建成功 / 加入成功 / 重连成功）
    connecting: false,
    role: null,            // 'host' | 'guest'
    side: 'A',             // 本机在战斗中的阵营
    code: '',              // 服务器下发的真实房间号（= CR.room.code）
    token: '',             // 本机席位 token（重连用）
    peerId: null,
    me: { inPrep: false },
    peer: { joined: false, side: 'B', name: '协作者', inPrep: false, offline: false },
    seed: 0,
    ping: 0,
    pingMin: 0,
    lastError: '',
    lastErrCode: '',
    url: '',
    debug: false,
    seq: 0,
    startAt: 0,            // 服务器下发的开赛时刻（服务器时钟）
    state: null,           // 最近一次权威房间状态
    lastPeerSeq: undefined,
    /* --- v4 新增 --- */
    status: 'idle',        // idle | connecting | online | reconnecting | closed
    everOnline: false,
    attempts: 0,
    retryAt: 0,
    serverV: 0,
    serverMin: 0,
    clockOffset: 0,        // 服务器时间 - 本地时间
    lastN: 0,              // 最近收到的服务器序号（缺口检测）
    gaps: 0,               // 检测到的缺口次数
    dupDropped: 0,         // 明确丢弃的重复帧
    retrans: 0,            // 重传次数
    resyncAt: 0,
    journalLast: 0,
    replay: [],            // 最近一次 resync 补回来的业务帧
    snap: null,            // 最近一次 host 快照
    presence: '',
    resumed: false,
    rooms: 0,
    roomList: [],
    lanIps: [],
    lanPort: 0,
    myFp: null,
    peerFp: null,
    desync: 0,
    started: false,        // 本机是否已响应过服务器的 start
    pendingResume: null,   // 有会话但被别的标签页占着 → 交给 lan.js 显示「恢复」按钮
    /* --- 第 97 轮 · W3 --- */
    myLineup: null,        // 服务器权威的「我方上场阵容」（含技能 / 专精 / 模组）
    peerLineup: null,      // 服务器权威的「对端上场阵容」
    lineupAt: 0,
    lineupFromServer: false,
    snapMeta: null,        // 最近一份快照的摘要（干员 / 敌人 / 装置条数）
    emotes: 0,
    lastEmote: null,
    lastEmoteAt: 0,
    lastEmoteGrp: '',      // 第 104 轮 · W5：最近一次发 / 收的表情套组（面板重开时回到那一组）
    emoteBlocked: 0,       // 第 104 轮 · W5：被本地 1 秒冷却挡下的次数（探针用）
    /* --- 第 101 轮 · W4 --- */
    chats: 0,              // 收到过多少条聊天广播
    lastChat: null,
    lastChatAt: 0
  };

  var HAND = {};           // 业务消息 handler 表
  var PENDING_BIZ = [];    // 早到的业务帧：对端先发、本机 handler 还没注册（注册时补投，只补一次）
  var PENDING_MAX = 400;   // 重连补帧可能一次来很多，容量比原来的 24 大得多
  var HB = 0;              // 心跳定时器
  var RT = 0;              // 重传定时器
  var PINGS = {};          // 待回包的时间戳集合（算真实 ping / 时钟偏移）
  var OUTBOX = {};         // 未确认的业务帧
  var RECONNECT_T = 0;
  var LEASE_T = 0;
  var TABID = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  var cbErr = null;        // 建房 / 加入 / 重连失败的回调
  var cbErrCode = null;    // 只回调与这次请求相关的错误码

  function qs(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }
  /* 联机地址：**同源优先 + 可配置覆盖**（云部署要求，见 文档/100）
     覆盖优先级（CR.lanOverrideUrl() 统一解析）：?lanhost=/?lanport= → window.CR_LAN_URL →
     <meta name="cr-lan-url"> → localStorage['cr.lan.url'] → CR.config.wsUrl。
     没有覆盖时：同源（https 页面自动 wss://；子路径部署用 CR.config.wsPath 指定 WS 路径）；
     file:// 直接打开时退回本机 127.0.0.1:8899（老自测习惯不变）。 */
  function wsURL() {
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var over = (w.CR && w.CR.lanOverrideUrl) ? w.CR.lanOverrideUrl() : qs('lanhost');
    if (over) {
      var u = String(over).trim();
      if (/^wss?:\/\//i.test(u) || /^https?:\/\//i.test(u)) return u.replace(/^http/i, 'ws').replace(/\/+$/, '') + '/';
      return proto + u.replace(/\/+$/, '') + '/';
    }
    if (location.protocol === 'file:') return proto + '127.0.0.1:' + (qs('lanport') || 8899) + '/';
    var wp = (w.CR && w.CR.config && w.CR.config.wsPath) || '/';
    wp = String(wp);
    if (wp.charAt(0) !== '/') wp = '/' + wp;
    wp = wp.replace(/\/+$/, '');
    return proto + location.host + wp + '/';
  }
  /** 当前页面到底是不是「静态托管、没有联机服务器」（云端纯静态站：单机照玩，不去连空气） */
  function staticHost() {
    try { return !!(w.CR && w.CR.deployKind && w.CR.deployKind() === 'static' && !(w.CR.lanOverrideUrl && w.CR.lanOverrideUrl())); }
    catch (e) { return false; }
  }
  function autoWant() {
    var v = qs('lan');
    return v === '1' || v === 'true' || v === 'on' || !!qs('lanhost');
  }
  function now() { return Date.now(); }
  /** 服务器时间（本地时间 + 时钟偏移）—— 两端用它做倒计时/开赛判定 */
  function serverTime() { return now() + ST.clockOffset; }
  function errText(code, fallback) { return ERR_TEXT[code] || fallback || '联机出错'; }
  var CHAT_MAX = 200;
/* 第 104 轮 · W5：官方 chatCD = 1 秒（activity_table autoChessData.constData.chatCD） */
var EMOTE_CD_MS = 1000;
  var CHAT_GAP = 250;     // 本地防抖窗口（毫秒）：只推迟，不丢弃
  /** 聊天文本清洗（唯一入口，客户端与服务端同规则）：
      去掉换行 / 制表 / 其它控制字符（一律换成空格），压掉连续空格，首尾 trim，截断到 200 字。
      这样「一条聊天」永远是单行纯文本，渲染端只要 textContent 就不会有 XSS 或换行破坏布局。 */
  function cleanChat(t) {
    if (t == null) return '';
    return String(t)
      .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')   // 换行 / 回车 / Tab / 其余控制字符
      .replace(/\s{2,}/g, ' ')
      .replace(/^\s+|\s+$/g, '')
      .slice(0, CHAT_MAX);
  }

  /* ============================ 本地存储（重连凭证 / 最近房间） ============================ */
  function lsGet(k, def) { try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : def; } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { } }
  function sessKey(code, role) { return String(code) + '|' + String(role); }
  function saveSession() {
    if (!ST.code || !ST.token || !ST.role) return;
    var all = lsGet(LS_SESSION, {}) || {};
    all[sessKey(ST.code, ST.role)] = { code: ST.code, token: ST.token, role: ST.role, side: ST.side,
      name: meName(), ts: now(), stageId: (w.CR.room && w.CR.room.stageId) || '' };
    lsSet(LS_SESSION, all);
    ssSet(SS_TAB, sessKey(ST.code, ST.role));
  }
  function dropSession(code, role) {
    var all = lsGet(LS_SESSION, {}) || {};
    delete all[sessKey(code || ST.code, role || ST.role)];
    lsSet(LS_SESSION, all);
    if (ssGet(SS_TAB) === sessKey(code || ST.code, role || ST.role)) ssSet(SS_TAB, null);
  }
  /** 找一个可恢复的会话（同一标签页优先；否则按 URL 里的 code / 角色筛选，取最新） */
  function pickSession() {
    var all = lsGet(LS_SESSION, {}) || {};
    var keys = Object.keys(all);
    var tabKey = ssGet(SS_TAB);
    if (tabKey && all[tabKey]) return all[tabKey];
    var urlCode = (qs('code') || '').trim().toUpperCase();
    var role = (qs('lanrole') || '').toLowerCase();
    var lt = (qs('lantest') || '').toLowerCase();
    if (!role && (lt === 'host' || lt === 'guest')) role = lt;
    var cands = keys.map(function (k) { return all[k]; }).filter(function (r) { return r && r.code && r.token; });
    if (urlCode) { var f = cands.filter(function (r) { return r.code === urlCode; }); if (f.length) cands = f; }
    if (role) { var f2 = cands.filter(function (r) { return r.role === role; }); if (f2.length) cands = f2; }
    cands.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return cands[0] || null;
  }
  /** 标签页租约：避免「另一个标签页还活着」时被新标签页抢席位 */
  function leaseKeyOf(rec) { return LS_LEASE + sessKey(rec.code, rec.role); }
  function readLease(rec) { return lsGet(leaseKeyOf(rec), null); }
  function writeLease() {
    if (!ST.code || !ST.role) return;
    try { localStorage.setItem(leaseKeyOf({ code: ST.code, role: ST.role }), JSON.stringify({ tab: TABID, at: now() })); } catch (e) { }
  }
  function clearLease() {
    if (!ST.code || !ST.role) return;
    try { localStorage.removeItem(leaseKeyOf({ code: ST.code, role: ST.role })); } catch (e) { }
  }
  function startLease() {
    stopLease();
    writeLease();
    LEASE_T = setInterval(writeLease, 1200);
  }
  function stopLease() { if (LEASE_T) { clearInterval(LEASE_T); LEASE_T = 0; } clearLease(); }
  /** 最近房间（房间号可复制 + 一键重进） */
  function pushRecent(rec) {
    try {
      var list = (lsGet(LS_RECENT, []) || []).filter(function (x) { return x && x.code !== rec.code; });
      list.unshift({ code: rec.code, role: rec.role, name: rec.name, ts: now(), stageId: rec.stageId || '' });
      lsSet(LS_RECENT, list.slice(0, 8));
    } catch (e) { }
  }

  /* ============================ 底层收发 ============================ */
  function raw(obj) {
    if (!ST.ws || ST.ws.readyState !== 1) return false;
    try { ST.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  }
  function toServer(obj) { return raw(obj); }
  /** 发给对端（业务帧）：带递增 seq、进 OUTBOX 等 ack、没 ack 会自动重传 */
  function emit(t, data) {
    ST.seq++;
    var d = { t: t, seq: ST.seq, data: data || {} };
    OUTBOX[ST.seq] = { d: d, at: now(), tries: 0 };
    var ks = Object.keys(OUTBOX);
    if (ks.length > OUTBOX_MAX) { delete OUTBOX[ks[0]]; }
    raw({ t: 'relay', d: d });
    /* 第 97 轮 · W3：上场阵容除了走业务帧（对端即时拿到技能 / 模组），**同时**作为控制帧上报服务器留档。
       这样刷新 / 重连时 resumed.lineup 能原样回发，备赛页不再重新随机抽阵容（见 文档/100）。
       只在「确实是自己那一侧」时才上报，避免把对端的阵容顶掉。 */
    if (t === 'lineupForBattle' && data && data.lineup && data.lineup.length && (!data.side || data.side === ST.side)) {
      adoptLineup(data.lineup, false);
      toServer({ t: 'lineup', lineup: data.lineup, style: data.style || myStyle(), roster: myRoster() });
    }
    return true;
  }
  function onAck(m) {
    if (m && typeof m.c === 'number') { if (OUTBOX[m.c]) delete OUTBOX[m.c]; }
  }
  function retransmitTick() {
    if (!ST.connected || !ST.inRoom) return;
    var t = now();
    Object.keys(OUTBOX).forEach(function (k) {
      var o = OUTBOX[k];
      if (o.tries >= ACK_TRIES || t - o.at < ACK_TIMEOUT) return;
      o.tries++; o.at = t; ST.retrans++;
      raw({ t: 'relay', d: o.d });
      if (ST.debug) console.log('[lan] 重传 seq=' + k + ' 第 ' + o.tries + ' 次');
    });
  }
  /** 缺失重传：请求服务器把序号 > from 的业务帧补发回来 */
  function requestResync(from) {
    if (!ST.inRoom) return false;
    if (now() - ST.resyncAt < 1500) return false;
    ST.resyncAt = now();
    return toServer({ t: 'resync', from: Math.max(0, from | 0) });
  }

  /* ============================ 连接 ============================ */
  function setStatus(s) {
    if (ST.status === s) return;
    ST.status = s;
    w.K.emit('lan', { t: 'conn', status: s, code: ST.code, attempts: ST.attempts });
  }
  function connect(cb) {
    /* 回调只能兑现一次：连上之后回调已经在 onopen 里给了 true，若 onclose 再给一次 false，
       任何一次断线（服务器重启 / 网络抖动）都会弹「创建失败 / 加入失败」——而实际上
       席位还在 GRACE 里、客户端正在自动退避重连。声明必须放在最前（下面的 staticHost 分支会用到）。 */
    var settled = false;
    var cbOnce = function (ok) {
      if (settled) return;
      settled = true;
      if (cb) cb(ok);
    };
    if (ST.ws && ST.ws.readyState === 1) { if (cb) cb(true); return; }
    /* 正在连接时把回调排队：否则 boot.js 的 createRoom / 面板的 joinRoom 会「连上了但没发出去」 */
    if (ST.connecting) { if (cb) ST._q.push(cb); return; }
    /* 云端纯静态托管：没有联机服务器就不要去连（连不上会弹一堆吓人的窗）。
       单机路径完全不依赖联机，所以这里直接明确地告诉用户「本站在单机模式」。 */
    if (staticHost()) {
      ST.url = wsURL();
      ST.lastErrCode = 'NO_SERVER';
      ST.lastError = '本站是静态部署，没有联机服务器：单机玩法完全正常；联机请自备服务器并在页面里配置地址（见 文档/100）。';
      setStatus('closed');
      w.K.emit('lan', { t: 'error', msg: ST.lastError, code: 'NO_SERVER' });
      cbOnce(false);
      return;
    }
    ST.connecting = true;
    ST._q = ST._q || [];
    ST.url = wsURL();
    ST.lastError = '';
    ST.lastErrCode = '';
    setStatus(ST.everOnline ? 'reconnecting' : 'connecting');
    var ws;
    try { ws = new WebSocket(ST.url); }
    catch (e) {
      ST.connecting = false;
      setStatus('closed');
      ST.lastError = '无法创建 WebSocket：' + e.message + '（地址 ' + ST.url + '）';
      w.K.emit('lan', { t: 'error', msg: ST.lastError, code: 'SOCKET' });
      cbOnce(false); return;
    }
    ST.ws = ws;
    if (ST._ct) clearTimeout(ST._ct);
    /* 连接超时：8 秒还没打开就明确报错，并给出地址（v4 之前是 15 秒且只有一句「超时」） */
    ST._ct = setTimeout(function () {
      if (ST.connected || !ST.connecting) return;
      ST.connecting = false;
      setStatus('closed');
      ST.lastError = '连接超时：' + ST.url + '　请确认已运行「启动.bat」（服务器窗口不要关）';
      try { ws.close(); } catch (e) { }
      w.K.emit('lan', { t: 'error', msg: ST.lastError, code: 'TIMEOUT' });
      cbOnce(false);
      var q0 = ST._q; ST._q = [];
      for (var i0 = 0; i0 < q0.length; i0++) { try { q0[i0](false); } catch (e0) { } }
    }, 8000);
    ws.onopen = function () {
      if (ST._ct) { clearTimeout(ST._ct); ST._ct = 0; }
      ST.connecting = false; ST.connected = true; ST.everOnline = true; ST.lastError = '';
      setStatus('online');
      startHeartbeat();
      hello();
      w.K.emit('lan', { t: 'open' });
      if (ST.debug) console.log('[lan] 已连接 ' + ST.url);
      cbOnce(true);
      var q = ST._q; ST._q = [];
      for (var i = 0; i < q.length; i++) { try { q[i](true); } catch (e) { console.error('[lan] 排队回调出错', e); } }
    };
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      onServer(m);
    };
    ws.onerror = function () {
      ST.connecting = false;
      if (!ST.everOnline) {
        ST.lastError = '连接失败：' + ST.url + '　请确认「启动.bat」的服务器窗口还开着，且地址端口与它打印的一致';
        w.K.emit('lan', { t: 'error', msg: ST.lastError, code: 'REFUSED' });
      }
    };
    ws.onclose = function () {
      ST.connecting = false;
      var was = ST.connected;
      ST.connected = false;
      stopHeartbeat();
      OUTBOX = {};
      w.K.emit('lan', { t: 'close' });
      if (ST.debug) console.log('[lan] 连接关闭');
      /* 房间里的席位会在服务器保留 GRACE，所以这里自动退避重连 + resume */
      if (ST.inRoom && ST.token && ST.status !== 'closed') scheduleReconnect();
      else setStatus(ST.everOnline ? 'closed' : 'idle');
      if (was && !ST.inRoom) w.K.toast('与服务器的连接已断开', 3000);
      cbOnce(false);
    };
  }
  function scheduleReconnect() {
    if (RECONNECT_T) clearTimeout(RECONNECT_T);
    ST.attempts++;
    if (ST.attempts > RECONNECT_MAX) {
      setStatus('closed');
      ST.lastError = '重连失败：已尝试 ' + RECONNECT_MAX + ' 次。可以点「重新连接」再试，或让房主重开房间。';
      w.K.emit('lan', { t: 'error', msg: ST.lastError, code: 'RECONNECT' });
      return;
    }
    var delay = Math.min(5000, 600 * Math.pow(1.7, ST.attempts - 1));
    ST.retryAt = now() + delay;
    setStatus('reconnecting');
    if (ST.debug) console.log('[lan] ' + Math.round(delay) + 'ms 后第 ' + ST.attempts + ' 次重连');
    RECONNECT_T = setTimeout(function () { RECONNECT_T = 0; connect(function (ok) { if (ok) resumeCurrent(); }); }, delay);
  }
  /** 用手上的 code+token 认领原席位 */
  function resumeCurrent() {
    if (!ST.code || !ST.token) return false;
    return toServer({ t: 'resume', code: ST.code, token: ST.token });
  }
  /** 强制立刻重连（横幅上的「立即重连」按钮） */
  function retryNow() {
    if (RECONNECT_T) { clearTimeout(RECONNECT_T); RECONNECT_T = 0; }
    ST.attempts = 0;
    if (ST.connected) { resumeCurrent(); return true; }
    connect(function (ok) { if (ok) resumeCurrent(); });
    return true;
  }
  function disconnect(silent) {
    stopHeartbeat();
    stopLease();
    if (RECONNECT_T) { clearTimeout(RECONNECT_T); RECONNECT_T = 0; }
    if (ST.ws) { try { ST.ws.close(); } catch (e) { } }
    ST.ws = null; ST.connected = false; ST.inRoom = false;
    if (!silent) setStatus('closed');
  }

  function hello() {
    toServer({ t: 'hello', v: PROTO, min: PROTO_MIN, token: ST.token || undefined, name: meName() });
  }
  function startHeartbeat() {
    stopHeartbeat();
    pingOnce();
    HB = setInterval(pingOnce, PING_MS);
    if (RT) clearInterval(RT);
    RT = setInterval(retransmitTick, 400);
  }
  function pingOnce() {
    if (!ST.connected) return;
    var t = now();
    PINGS[t] = 1;
    for (var k in PINGS) { if (t - (k | 0) > 15000) delete PINGS[k]; }
    raw({ t: 'ping', c: t });
  }
  function stopHeartbeat() { if (HB) { clearInterval(HB); HB = 0; } if (RT) { clearInterval(RT); RT = 0; } }

  /* ============================ 本机身份（上报给服务器） ============================ */
  function meName() {
    try { return (w.CR.me && w.CR.me.name) || '博士'; } catch (e) { return '博士'; }
  }
  function myStyle() {
    try { return (w.Store.S.styles || {})[w.CR.room.project] || 'basic'; } catch (e) { return 'basic'; }
  }
  function myRoster() {
    var proj = w.CR.room.project;
    var r = null;
    try { if (w.CR.getRoster) r = w.CR.getRoster(proj); } catch (e) { }
    if (!r) { try { r = (w.Store.S.squads || {})[proj]; } catch (e2) { } }
    try { return JSON.parse(JSON.stringify(r || { high: [], low: [] })); }
    catch (e3) { return { high: [], low: [] }; }
  }
  function roomState() {
    var R = w.CR.room;
    return { project: R.project, diff: R.diff, stageId: R.stageId, mode: R.mode };
  }
  function pushProfile(extra) {
    var o = { t: 'profile', name: meName(), style: myStyle() };
    if (extra) for (var k in extra) o[k] = extra[k];
    return toServer(o);
  }

  /* ============================ 上场阵容（服务端权威，第 97 轮 · W3） ============================
     文档 88 §5.5 的欠账：服务端只存 {high,low} 编队，不存**上场阵容**，所以刷新回来的备赛页
     会重新随机抽候选，那一份上场阵容与刷新前不同。本轮服务端把阵容存进席位，
     客户端在 resumed 时用它把本地备赛状态回填（P.lineup / skillSel / mastery / modules）。 */
  function applyIntoPrep(P, list) {
    if (!P || !list || !list.length) return false;
    P.lineup = list.map(function (x) { return x.charId; });
    P.skillSel = P.skillSel || {}; P.mastery = P.mastery || {}; P.modules = P.modules || {};
    P.candidates = P.candidates || [];
    list.forEach(function (x) {
      if (!x || !x.charId) return;
      if (x.skillIdx != null) P.skillSel[x.charId] = x.skillIdx;
      if (x.mastery != null) P.mastery[x.charId] = x.mastery;
      P.modules[x.charId] = (x.module == null ? null : x.module);
      var has = P.candidates.some(function (c) { return c && c.id === x.charId; });
      if (!has) P.candidates.unshift({ id: x.charId, temp: false });   // 回填进来的干员也要能在候选池里看到
    });
    P.__lanAdopted = true;
    return true;
  }
  /** 备赛页可能还没 build（resumed 先到）—— 等 CR.prep 一出现就回填，最多等 4 秒 */
  function writeBackPrep(list) {
    var tries = 0;
    (function tick() {
      tries++;
      var P = w.CR && w.CR.prep;
      /* 只要备赛状态属于当前项目就回填：页面可能在「还没联机」时就 build 过 prep（P.net=false），
         那也照样要以服务器权威阵容为准（否则刷新回来就是随机抽的那一份）。 */
      if (P && (!w.CR.room || !P.project || P.project === w.CR.room.project)) { applyIntoPrep(P, list); return; }
      if (tries < 12) setTimeout(tick, 350);
    })();
  }
  /** 采用一份权威阵容（fromServer=true 表示来自服务器 resumed） */
  function adoptLineup(list, fromServer) {
    if (!list || !list.length) return false;
    try { ST.myLineup = JSON.parse(JSON.stringify(list)); } catch (e) { ST.myLineup = list.slice(); }
    ST.lineupAt = now();
    if (fromServer) ST.lineupFromServer = true;
    var proj = (w.CR.room && w.CR.room.project) || 'normal';
    try {
      if (w.Store && w.Store.S) {
        w.Store.S.lineups = w.Store.S.lineups || {};
        w.Store.S.lineups[proj] = ST.myLineup.slice();
        w.Store.save();
      }
    } catch (e2) { }
    writeBackPrep(ST.myLineup);
    return true;
  }

  /* ============================ 服务器消息 ============================ */
  function onServer(m) {
    if (!m || !m.t) return;
    switch (m.t) {
      case 'welcome': onWelcome(m); break;
      case 'created':
        ST.role = 'host'; ST.side = 'A'; ST.code = m.code; ST.token = m.token || ST.token; ST.inRoom = true;
        if (typeof m.seed === 'number' && m.seed) ST.seed = m.seed >>> 0;
        ST.peerId = null;
        w.CR.room.code = m.code; w.CR.room.isHost = true;
        ST.peer.joined = false; ST.peer.side = 'B'; ST.peer.offline = false;
        ST.attempts = 0;
        if (m.room) applyRoomFrame(m.room);
        saveSession(); startLease(); pushRecent({ code: m.code, role: 'host', name: meName(), stageId: (m.state || {}).stageId });
        if (cbErr) { cbErr = null; cbErrCode = null; }
        if (ST.debug) console.log('[lan] 房间已创建 ' + m.code);
        w.K.emit('lan', { t: 'created', code: m.code });
        fireLocal('created', { code: m.code });
        pushProfile();
        break;
      case 'joined':
        ST.role = 'guest'; ST.side = 'B'; ST.code = m.code; ST.token = m.token || ST.token; ST.inRoom = true;
        if (typeof m.seed === 'number' && m.seed) ST.seed = m.seed >>> 0;
        ST.peerId = m.host;
        w.CR.room.code = m.code; w.CR.room.isHost = false;
        ST.peer.joined = true; ST.peer.side = 'A'; ST.peer.offline = false;
        ST.attempts = 0;
        if (m.roster && w.CR.lan) w.CR.lan.peerRoster = m.roster;
        if (m.room) applyRoomFrame(m.room);
        else if (m.state) applyRoom(m.state);
        saveSession(); startLease(); pushRecent({ code: m.code, role: 'guest', name: meName() });
        if (cbErr) { cbErr = null; cbErrCode = null; }
        w.K.emit('lan', { t: 'joined', code: m.code });
        fireLocal('joined', { code: m.code });
        pushProfile();
        break;
      case 'resumed': onResumed(m); break;
      case 'peer-joined':
        ST.peer.joined = true; ST.peer.side = 'B'; ST.peer.offline = false;
        /* 旧协作者离开后房间仍在，新人加入时它的业务帧 seq 从 1 重新开始；
           闸门（onBusiness 里 d.seq <= ST.lastPeerSeq 就丢）不清零会把新人的
           prepInit / 阵容 / 战斗指令全部丢掉。peer-rejoin 已经清了，这里同样要清。 */
        ST.lastPeerSeq = undefined;
        if (m.state) applyRoom(m.state);
        w.K.emit('lan', { t: 'peerJoined', state: m.state });
        fireLocal('peer-joined', { side: m.side, state: m.state });
        fireLocal('peerJoined', { side: m.side, state: m.state });
        w.K.toast('协作者已加入房间');
        break;
      case 'peer-rejoin':
        ST.peer.joined = true; ST.peer.offline = false;
        /* 对端很可能是**刷新过的新页面**：它的业务帧 seq 从 1 重新开始。本机的「对端序号闸门」
           （onBusiness 里 d.seq <= ST.lastPeerSeq 就丢）如果不清零，会把它之后的帧全部丢掉
           —— 本轮实测：协作者刷新回战斗后它的 battleInit 被房主丢弃，房主侧 LANB.sides.B 恒为 null。 */
        ST.lastPeerSeq = undefined;
        if (m.state) applyRoom(m.state);
        w.K.emit('lan', { t: 'peerRejoin', side: m.side, name: m.name });
        fireLocal('peerRejoin', { side: m.side, name: m.name, state: m.state });
        w.K.toast((m.name || '对端') + ' 已重新连接，对局继续', 3200);
        break;
      case 'peer-left':
        ST.peer.joined = false;
        ST.peer.offline = !!(m.grace);
        ST.battleStarted = false;
        ST.started = false;
        if (ST.startTimer) { clearTimeout(ST.startTimer); ST.startTimer = 0; }
        if (m.state) applyRoom(m.state);
        w.K.emit('lan', { t: 'peerLeft', reason: m.reason, side: m.side, grace: !!m.grace, kicked: !!m.kicked, graceMs: m.graceMs || 0, state: m.state });
        /* grace 窗口内的掉线不派发给业务层：对端还有机会回来，不该立刻切成 AI 接管。
           只有席位真正释放（peer-gone）才触发 battle-screen 的「AI 接管」路径。 */
        if (!m.grace) fireLocal('peerLeft', { reason: m.reason, side: m.side, kicked: !!m.kicked });
        break;
      case 'peer-gone':
        ST.peer.offline = false;
        if (m.state) applyRoom(m.state);
        w.K.emit('lan', { t: 'peerGone', side: m.side, reason: m.reason, state: m.state });
        fireLocal('peerGone', { side: m.side, reason: m.reason });
        fireLocal('peerLeft', { reason: m.reason || '协作者已断开连接', side: m.side, gone: true });
        w.K.toast(m.reason || '对端的席位已释放', 3600);
        break;
      case 'state':
        applyRoom(m.state);
        w.K.emit('lan', { t: 'state', state: m.state });
        fireLocal('state', { state: m.state });
        break;
      case 'room':
        applyRoomSlim(m.room);
        mergeCfgIntoState(m.room);
        w.K.emit('lan', { t: 'room', room: m.room });
        fireLocal('room', { room: m.room });
        break;
      case 'roster':
        if (w.CR.lan) w.CR.lan.peerRoster = m.roster;
        w.K.emit('lan', { t: 'roomRoster', roster: m.roster });
        fireLocal('roomRoster', { roster: m.roster });
        break;
      case 'ready':
        markReady(m.side, !!m.ready);
        if (m.state) applyRoom(m.state);
        w.K.emit('lan', { t: 'ready', side: m.side, ready: !!m.ready });
        fireLocal('ready', { side: m.side, ready: !!m.ready });
        break;
      case 'start': onStart(m); break;
      case 'relay': onRelay(m); break;
      case 'ack': onAck(m); break;
      case 'replay': onReplay(m); break;
      case 'snap':
        ST.snap = { from: m.from, at: m.at, data: m.data };
        ST.snapMeta = m.meta || null;
        w.K.emit('lan', { t: 'snap', from: m.from, at: m.at, data: m.data, meta: m.meta || null });
        break;
      /* 第 97 轮 · W3：服务器权威阵容广播（自己的那一份是回执，对端那一份用来对齐） */
      case 'lineup':
        if (m.side && m.side !== ST.side) {
          if (m.lineup) { ST.peerLineup = m.lineup; try { w.CR._peerLineup = m.lineup; } catch (eL) { } }
          if (m.style) w.CR.mateStyle = m.style;
        } else if (m.lineup) {
          ST.myLineup = m.lineup; ST.lineupAt = m.at || now(); ST.lineupFromServer = true;
        }
        if (m.state) applyRoom(m.state);
        w.K.emit('lan', { t: 'lineup', side: m.side, lineup: m.lineup, style: m.style });
        fireLocal('lineup', { side: m.side, lineup: m.lineup, style: m.style });
        break;
      /* 第 97 轮 · W3：表情 / 快捷喊话（服务器限流后广播给房内所有人，含发送方） */
      case 'emote':
        ST.emotes++;
        if (m.grp) ST.lastEmoteGrp = m.grp;
        ST.lastEmote = { side: m.side, id: m.id, grp: m.grp || '', at: m.at || now(), mine: m.side === ST.side };
        w.K.emit('lan', { t: 'emote', side: m.side, id: m.id, grp: m.grp || '', name: m.name, at: m.at, mine: m.side === ST.side });
        fireLocal('emote', { side: m.side, id: m.id, grp: m.grp || '', name: m.name, at: m.at, mine: m.side === ST.side });
        break;
      /* 第 101 轮 · W4：局内聊天（服务器限流 + 截断后广播给房内所有人，含发送方） */
      case 'chat':
        ST.chats++;
        ST.lastChat = { side: m.side, name: m.name || '', text: m.text || '', at: m.at || now(), mine: m.side === ST.side };
        w.K.emit('lan', { t: 'chat', side: m.side, name: m.name, text: m.text, at: m.at, mine: m.side === ST.side });
        fireLocal('chat', { side: m.side, name: m.name, text: m.text, at: m.at, mine: m.side === ST.side });
        break;
      case 'rooms':
        ST.roomList = m.list || [];
        w.K.emit('lan', { t: 'rooms', list: ST.roomList });
        break;
      case 'kicked':
        ST.inRoom = false; ST.peer.joined = false; ST.started = false;
        stopLease(); dropSession();
        w.K.emit('lan', { t: 'kicked', reason: m.reason || errText('KICKED') });
        fireLocal('kicked', { reason: m.reason || errText('KICKED') });
        w.K.toast('房间：' + (m.reason || errText('KICKED')), 4200);
        break;
      case 'pong': onPong(m); break;
      case 'error': onError(m); break;
      case 'closed':
        ST.inRoom = false; ST.peer.joined = false; ST.started = false;
        stopLease(); dropSession();
        if (ST.startTimer) { clearTimeout(ST.startTimer); ST.startTimer = 0; }
        w.K.emit('lan', { t: 'closed', reason: m.reason });
        fireLocal('closed', { reason: m.reason });
        w.K.toast('房间已关闭：' + (m.reason || ''), 3600);
        break;
      default: break;
    }
  }

  /** 把一条【服务器控制帧】也派发给 CR.lan.on(name) 注册的处理器。
      老版本只把控制帧丢到 K.emit('lan') 总线上，导致 CR.lan.on('created'/'peerJoined'/'ready'/'peerLeft')
      这些注册全是死代码（房间已创建弹窗、房主推送配置、AI 接管都没生效）——这里统一成一份事件。 */
  function fireLocal(t, data, meta) {
    var list = HAND[t];
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      try { list[i](data || {}, meta || { t: t }); } catch (e) { console.error('[lan] 本地事件出错 ' + t, e); }
    }
  }

  function onWelcome(m) {
    ST.serverV = m.v || 1;
    ST.serverMin = m.min || 1;
    ST.rooms = m.rooms;
    ST.lanIps = m.ips || [];
    ST.lanPort = m.port || 0;
    if (typeof m.serverNow === 'number') ST.clockOffset = m.serverNow - now();
    /* 服务器比本页面新：明确提示刷新，而不是诡异行为 */
    if (ST.serverV > PROTO) {
      ST.lastError = '服务器已更新到协议 v' + ST.serverV + '，本页面还是 v' + PROTO + '。请按 Ctrl+F5 强制刷新页面。';
      w.K.emit('lan', { t: 'error', msg: ST.lastError, code: 'VERSION' });
    }
    w.K.emit('lan', { t: 'welcome', v: ST.serverV, min: ST.serverMin, serverNow: m.serverNow, limits: m.limits });
  }
  function onPong(m) {
    var t = now();
    var c = (typeof m.c === 'number') ? m.c : m.time;
    if (typeof c !== 'number') return;
    if (PINGS[c]) delete PINGS[c];
    var rtt = t - c;
    if (rtt >= 0 && rtt < 15000) {
      var half = Math.round(rtt / 2);
      ST.ping = ST.ping ? Math.round(ST.ping * 0.6 + half * 0.4) : half;
      if (!ST.pingMin || half < ST.pingMin) ST.pingMin = half;
    }
    if (typeof m.s === 'number') ST.clockOffset = m.s - Math.round((c + t) / 2);
  }
  function onError(m) {
    ST.lastErrCode = m.code || 'INTERNAL';
    ST.lastError = (m.detail ? errText(m.code, m.msg) : (m.msg || errText(m.code))) +
      (m.detail ? '（' + m.detail + '）' : '');
    var human = errText(m.code, m.msg);
    w.K.emit('lan', { t: 'error', msg: human, code: m.code, detail: m.detail });
    if (cbErr && (!cbErrCode || cbErrCode.indexOf(m.code) >= 0)) {
      var f = cbErr; cbErr = null; cbErrCode = null; f(human + (m.detail ? '　' + m.detail : ''));
      return;
    }
    /* 断线重连失败会自己弹，这里只对「交互失败」给一句人话 */
    if (m.code !== 'RECONNECT') w.K.toast('联机：' + human, 3600);
  }

  /** 服务器统一下发开赛：两端用同一个绝对时间戳切到 loading，时间差只有网络延迟 */
  function onStart(m) {
    if (!ST.inRoom) return;
    PENDING_BIZ.length = 0;     // 新一局开始：清掉上一局的暂存帧
    if (typeof m.serverNow === 'number') ST.clockOffset = m.serverNow - now();
    ST.startAt = (m && m.at) || (serverTime() + 800);
    if (m && typeof m.seed === 'number' && m.seed) ST.seed = m.seed >>> 0;
    if (m && m.state) applyRoom(m.state);
    w.K.emit('lan', { t: 'start', at: ST.startAt, seed: ST.seed, state: m && m.state });
    if (ST.started) return;
    ST.started = true;
    var wait = Math.max(0, ST.startAt - serverTime());
    if (ST.startTimer) clearTimeout(ST.startTimer);
    ST.startTimer = setTimeout(function () {
      ST.startTimer = 0;
      var cur = w.Router && w.Router.current ? w.Router.current() : null;
      if (cur === 'loading' || cur === 'battle') return;       // 已经走了，别打断
      try { w.Router.go('loading'); } catch (e) { }
    }, wait);
  }

  /** 重连成功：把权威状态、席位、seed、快照、未送达帧全部对齐 */
  function onResumed(m) {
    ST.role = m.role === 'host' ? 'host' : 'guest';
    ST.side = m.side === 'B' ? 'B' : 'A';
    ST.code = m.code; ST.token = m.token || ST.token; ST.inRoom = true;
    ST.attempts = 0; ST.resumed = true; ST.presence = m.presence || 'room';
    ST.resumeAt = now();        // lan.js 的「正在同步对局状态」横幅按它算 4s 窗口 —— 原来从没人赋值，该状态永不显示
    if (typeof m.seed === 'number' && m.seed) ST.seed = m.seed >>> 0;
    if (typeof m.serverNow === 'number') ST.clockOffset = m.serverNow - now();
    if (typeof m.journalLast === 'number') ST.journalLast = m.journalLast;
    ST.snap = m.snap || ST.snap;
    ST.lastPeerSeq = undefined;         // 新的一页：对端序号从头对齐
    ST.lastN = 0;
    PENDING_BIZ.length = 0;
    w.CR.room.code = m.code; w.CR.room.isHost = (ST.role === 'host');
    ST.peer.joined = !!(m.room && m.room.count === 2);
    ST.peer.side = ST.side === 'A' ? 'B' : 'A';
    ST.peer.offline = false;
    if (m.room) applyRoomFrame(m.room);
    else if (m.state) applyRoomSlim(m.state);
    if (m.name) { if (ST.side === 'A') w.CR.me.name = w.CR.me.name || m.name; }
    if (m.roster) ST._myRoster = m.roster;
    /* 第 97 轮 · W3：服务端权威的上场阵容原样回发 —— 刷新后不再重抽 */
    if (m.lineup && m.lineup.length) adoptLineup(m.lineup, true);
    if (m.peerLineup && m.peerLineup.length) { ST.peerLineup = m.peerLineup; try { w.CR._peerLineup = m.peerLineup; } catch (ePL) { } }
    ST.snapMeta = m.snapMeta || (m.snap && m.snap.meta) || ST.snapMeta || null;
    saveSession(); startLease(); pushRecent({ code: m.code, role: ST.role, name: m.name, stageId: (m.state || {}).stageId });
    ST.pendingResume = null;
    fireLocal('resumed', { code: m.code, role: ST.role, side: ST.side, state: m.room || m.state, seed: ST.seed, startedAt: m.startedAt || 0, snap: m.snap || null,
      lineup: ST.myLineup, peerLineup: ST.peerLineup, snapMeta: ST.snapMeta });
    w.K.emit('lan', { t: 'resumed', code: m.code, role: ST.role, side: ST.side, presence: ST.presence,
      seed: ST.seed, startedAt: m.startedAt || 0, snap: m.snap || null, journalLast: ST.journalLast,
      lineup: ST.myLineup, peerLineup: ST.peerLineup, snapMeta: ST.snapMeta,
      state: m.room || m.state, style: m.style, ready: !!m.ready, inPrep: !!m.inPrep });
    applyPresence(m);
  }
  /** 重连后把界面带回原来那一步（房间大厅 / 备赛 / 战斗） */
  function applyPresence(m) {
    if (m.ready !== undefined) { try { w.CR.me.ready = !!m.ready; if (w.CR.prep) w.CR.prep.ready = !!m.ready; } catch (e) { } }
    if (m.style) { try { w.CR.me.style = m.style; } catch (e2) { } }
    var startedAt = m.startedAt || 0;
    try {
      if (startedAt && serverTime() > startedAt) {
        /* 战斗已经开着：回到 loading → battle（本机按同一 seed / 同一编队重建），
           同时把服务器留档的 host 快照与业务帧日志交给上层（见 LAN.snapshot()/LAN.replay()）。 */
        ST.startAt = startedAt; ST.started = true;
        var cur = w.Router && w.Router.current ? w.Router.current() : null;
        if (cur !== 'battle' && cur !== 'loading') { w.Router.go('loading'); }
        w.K.emit('lan', { t: 'start', at: startedAt, seed: ST.seed, resume: true });
        return;
      }
      var r = w.Router && w.Router.current ? w.Router.current() : null;
      if (m.presence === 'prep') { if (r !== 'prep') w.Router.go('prep'); return; }
      if (r !== 'room') w.Router.go('room');
    } catch (e3) { console.error('[lan] 重连路由失败', e3); }
  }

  /* ============================ 业务帧 ============================ */
  function onRelay(m) {
    /* 服务器序号：缺口 → 请求补帧；重复 → 明确丢弃（不再默默丢） */
    if (typeof m.n === 'number') {
      if (m.n <= ST.lastN) { ST.dupDropped++; if (ST.debug) console.log('[lan] 丢弃重复帧 n=' + m.n); return; }
      if (ST.lastN && m.n > ST.lastN + 1) {
        ST.gaps++;
        w.K.emit('lan', { t: 'gap', from: ST.lastN, to: m.n });
        requestResync(ST.lastN);
      }
      ST.lastN = m.n;
    }
    onBusiness(m.d);
  }
  function onReplay(m) {
    var items = (m.items || []).filter(function (it) { return it && it.from !== ST.side; });
    ST.journalLast = m.lastN || ST.journalLast;
    ST.replay = items.slice(-PENDING_MAX);
    w.K.emit('lan', { t: 'replay', from: m.from, lastN: m.lastN, count: items.length, items: ST.replay });
    for (var i = 0; i < items.length; i++) onBusiness(items[i].d);
  }
  /** 把房间配置合并进最近一次权威状态：否则「房间配置回包」先于「state 广播」到达时，
      CR.lan.state() 还是旧的，界面上的 render() 会把刚改的选图/项目冲回去（__lan2 实测过的竞态）。 */
  function mergeCfgIntoState(cfg) {
    if (!cfg || !ST.state) return;
    ['project', 'diff', 'stageId', 'mode'].forEach(function (k) {
      if (typeof cfg[k] === 'string' && cfg[k]) ST.state[k] = cfg[k];
    });
  }

  function onBusiness(d) {
    if (!d || !d.t) return;
    if (d.t === 'room') mergeCfgIntoState(d.data);
    if (typeof d.seq === 'number' && typeof ST.lastPeerSeq === 'number' && d.seq <= ST.lastPeerSeq) {
      if (ST.debug) console.log('[lan] 丢弃乱序/重复帧', d.t, d.seq);
      return;
    }
    if (typeof d.seq === 'number') ST.lastPeerSeq = d.seq;
    var list = HAND[d.t];
    if (!list || !list.length) {
      /* 两端刚进 battle 时对端可能**先于**本机监听器注册就把 battleInit 发来了；
         重连补帧更是一次来很多。先存起来，等 on() 注册同类 handler 时补投。 */
      PENDING_BIZ.push({ t: d.t, data: d.data || {} });
      while (PENDING_BIZ.length > PENDING_MAX) PENDING_BIZ.shift();
      if (ST.debug) console.log('[lan] 暂存早到帧：' + d.t);
      return;
    }
    for (var i = 0; i < list.length; i++) {
      try { list[i](d.data || {}, d); } catch (e) { console.error('[lan] handler 出错 ' + d.t, e); }
    }
  }

  /* ============================ 房间状态应用 ============================ */
  function applyPlayer(p, isMe) {
    if (!p) return;
    var side = p.side === 'B' ? 'B' : 'A';
    var tgt = isMe ? w.CR.me : w.CR.mate;
    if (p.name) tgt.name = String(p.name);
    if (p.style) tgt.style = String(p.style);
    tgt.ready = !!p.ready;
    tgt.side = side;
    var slot = isMe ? ST.me : ST.peer;
    if (slot) slot.inPrep = !!p.inPrep;
    if (!isMe) {
      ST.peer.name = p.name || ST.peer.name;
      ST.peer.side = side;
      if (p.roster && w.CR.lan) w.CR.lan.peerRoster = p.roster;
    }
  }
  function applyRoomSlim(r) {
    if (!r) return false;
    var R = w.CR.room, changed = false;
    ['project', 'diff', 'stageId', 'mode'].forEach(function (k) {
      if (typeof r[k] === 'string' && r[k] && R[k] !== r[k]) { R[k] = r[k]; changed = true; }
    });
    return changed;
  }
  function markReady(side, ready) {
    var isMine = (side === ST.side);
    if (isMine) {
      w.CR.me.ready = !!ready;
      if (w.CR.prep) w.CR.prep.ready = !!ready;
    } else {
      w.CR.mate.ready = !!ready;
    }
  }
  function applyRoom(s) {
    if (!s) return false;
    if (!s.players && s.state) s = s.state;
    if (!s.players) return applyRoomSlim(s);
    ST.state = s;
    var R = w.CR.room, changed = applyRoomSlim(s);
    if (s.count === 2) ST.peer.joined = true;
    try { if (s.players.A) applyPlayer(s.players.A, s.players.A.side === ST.side); } catch (e1) { console.error('[lan] applyPlayer A', e1); }
    try { if (s.players.B) applyPlayer(s.players.B, s.players.B.side === ST.side); } catch (e2) { console.error('[lan] applyPlayer B', e2); }
    if (s.players.A && s.players.B && s.count === 2) ST.peer.joined = true;
    if (Array.isArray(s.offline)) ST.peer.offline = s.offline.some(function (o) { return o.side !== ST.side; });
    /* 快照摘要统一成**扁平**结构（服务器两处给的形状不同：snap 帧给扁平 meta，
       state.snapMeta 给 {at,from,n,meta} 包装）——面板与探针只认一种。 */
    if (s.snapMeta && s.snapMeta.meta) {
      ST.snapMeta = { at: s.snapMeta.at, from: s.snapMeta.from, n: s.snapMeta.n };
      for (var sk in s.snapMeta.meta) ST.snapMeta[sk] = s.snapMeta.meta[sk];
    }
    try {
      var peerStyle = LAN.styleOf(LAN.peerSide);
      if (peerStyle) w.CR.mateStyle = peerStyle;
    } catch (e3) { console.error('[lan] styleOf', e3); }
    checkConfigDigest();
    return changed;
  }
  function applyRoomFrame(s) { return applyRoom(s); }

  /* ============================ 不同步检测 ============================ */
  function digest(str) {
    var hh = 2166136261;
    for (var i = 0; i < str.length; i++) { hh ^= str.charCodeAt(i); hh = (hh * 16777619) >>> 0; }
    return hh >>> 0;
  }
  /** 房间级配置摘要（选图 / 项目 / 难度 / 模式 / seed / 双方风格与编队规模） */
  function configDigest() {
    var s = ST.state;
    var R = w.CR.room || {};
    var parts = [R.project, R.diff, R.stageId, R.mode, ST.seed | 0];
    if (s && s.players) {
      ['A', 'B'].forEach(function (k) {
        var p = s.players[k];
        parts.push(p ? (k + ':' + (p.style || '-') + ':' + ((p.roster && (p.roster.high || []).length) || 0)) : (k + ':-'));
      });
    }
    return digest(parts.join('|'));
  }
  var _lastDigestSent = 0;
  function checkConfigDigest() {
    if (!ST.inRoom || !ST.connected) return;
    var d = configDigest();
    ST.myFp = { kind: 'room', hash: d, at: now() };
    if (now() - _lastDigestSent < 1500) return;
    _lastDigestSent = now();
    emit('__fp', { kind: 'room', hash: d, t: ST.myFp.at });
  }
  /** 战斗层可以调用：上报逐 tick 状态指纹，两端不一致时触发 'desync' */
  function reportFingerprint(tick, values) {
    var h = digest(String(tick) + '|' + (Array.isArray(values) ? values.join(',') : String(values)));
    ST.myFp = { kind: 'tick', tick: tick, hash: h, at: now() };
    emit('__fp', { kind: 'tick', tick: tick, hash: h, t: ST.myFp.at });
    return h;
  }
  function onFingerprint(d) {
    if (!d || !d.hash) return;
    ST.peerFp = d;
    var mine = ST.myFp;
    if (!mine || mine.kind !== d.kind) return;
    if (d.kind === 'room' && d.hash !== mine.hash) {
      ST.desync++;
      w.K.emit('lan', { t: 'desync', kind: 'room', mine: mine.hash, theirs: d.hash });
    } else if (d.kind === 'tick' && d.tick === mine.tick && d.hash !== mine.hash) {
      ST.desync++;
      w.K.emit('lan', { t: 'desync', kind: 'tick', tick: d.tick, mine: mine.hash, theirs: d.hash });
    }
  }

  /* ============================ 对外 API ============================ */
  var LAN = w.CR.lan = {
    ST: ST,
    PROTO: PROTO,
    get online() { return ST.connected; },
    get inRoom() { return ST.inRoom; },
    get isHost() { return ST.role === 'host'; },
    get isGuest() { return ST.role === 'guest'; },
    get peerOnline() { return !!(ST.inRoom && ST.peer.joined); },
    get side() { return ST.side; },
    get peerSide() { return ST.side === 'A' ? 'B' : 'A'; },
    get myRole() { return ST.role === 'host' ? '房主' : (ST.role === 'guest' ? '协作者' : '未联机'); },
    get peerRole() { return ST.role === 'host' ? '协作者' : '房主'; },
    get room() { return ST.state || null; },
    get startAt() { return ST.startAt; },
    /** 连接状态对象（lan.js 的横幅直接读它） */
    get conn() {
      return { status: ST.status, attempts: ST.attempts, retryAt: ST.retryAt, everOnline: ST.everOnline,
        url: ST.url, lastError: ST.lastError, lastErrCode: ST.lastErrCode, proto: ST.serverV, clockOffset: ST.clockOffset };
    },
    /** 对端在线状态：'online' | 'offline' | 'none' */
    get peerState() {
      if (!ST.inRoom) return 'none';
      if (ST.peer.joined) return 'online';
      return ST.peer.offline ? 'offline' : 'none';
    },
    nameOf: function (side) {
      var s = ST.state;
      var p = s && s.players ? s.players[(side === 'B' ? 'B' : 'A')] : null;
      if (p && p.name) return p.name;
      if ((side === 'B' ? 'B' : 'A') === ST.side) return meName();
      return (w.CR.mate && w.CR.mate.name) || '协作者';
    },
    styleOf: function (side) {
      var s = ST.state;
      var p = s && s.players ? s.players[(side === 'B' ? 'B' : 'A')] : null;
      if (p && p.style) return p.style;
      if ((side === 'B' ? 'B' : 'A') === ST.side) return myStyle();
      return (w.CR.mate && w.CR.mate.style) || 'basic';
    },
    readyOf: function (side) {
      var s = ST.state;
      var p = s && s.players ? s.players[(side === 'B' ? 'B' : 'A')] : null;
      return !!(p && p.ready);
    },
    get peerInPrep() { return !!(ST.peer && ST.peer.inPrep); },
    get peerRoster() { return this._peerRoster || null; },
    set peerRoster(v) { this._peerRoster = v; },

    /* ---- 事件 ---- */
    on: function (t, fn) {
      (HAND[t] = HAND[t] || []).push(fn);
      if (PENDING_BIZ.length) {
        var keep = [];
        for (var i = 0; i < PENDING_BIZ.length; i++) {
          var p = PENDING_BIZ[i];
          if (p.t === t) { try { fn(p.data, p); } catch (e) { console.error('[lan] 补投出错 ' + t, e); } }
          else keep.push(p);
        }
        PENDING_BIZ = keep;
      }
      return LAN;
    },
    off: function (t, fn) { if (HAND[t]) HAND[t] = HAND[t].filter(function (f) { return f !== fn; }); return LAN; },

    /* ---- 房间 ---- */
    createRoom: function (opts) {
      opts = opts || {};
      cbErr = opts.onError || null;
      cbErrCode = ['ROOM_NOT_FOUND', 'ROOM_FULL', 'ROOM_STARTED', 'SERVER_FULL', 'BAD_MSG', 'INTERNAL', 'VERSION'];
      ST.seed = opts.seed || (Math.floor(Math.random() * 0x7fffffff) || 1);
      w.CR.lan._pendingCreate = opts;
      connect(function (ok) {
        if (!ok) { if (opts.onError) opts.onError(ST.lastError || '无法连接服务器'); cbErr = null; return; }
        toServer({
          t: 'create', code: w.CR.room.code, state: roomState(),
          roster: myRoster(), seed: ST.seed, name: meName(), style: myStyle()
        });
      });
    },
    joinRoom: function (code, opts) {
      opts = opts || {};
      cbErr = opts.onError || null;
      cbErrCode = ['ROOM_NOT_FOUND', 'ROOM_FULL', 'ROOM_STARTED', 'SERVER_FULL', 'BAD_MSG', 'INTERNAL', 'VERSION', 'NO_SEAT'];
      connect(function (ok) {
        if (!ok) { if (opts.onError) opts.onError(ST.lastError || '无法连接服务器'); cbErr = null; return; }
        toServer({ t: 'join', code: String(code || '').trim().toUpperCase(), roster: myRoster(), name: meName(), style: myStyle() });
      });
    },
    /** 用房间号 + 凭证恢复席位（LAN.tryAutoResume 会自动调用一次） */
    resume: function (code, token, opts) {
      opts = opts || {};
      cbErr = opts.onError || null;
      cbErrCode = ['ROOM_NOT_FOUND', 'NO_SEAT', 'TOKEN_BAD', 'BAD_MSG', 'INTERNAL', 'VERSION'];
      ST.code = String(code || '').toUpperCase();
      ST.token = String(token || '');
      connect(function (ok) {
        if (!ok) { if (opts.onError) opts.onError(ST.lastError || '无法连接服务器'); cbErr = null; return; }
        resumeCurrent();
      });
    },
    /** 页面加载时尝试恢复上一局（同标签页刷新 / 关掉再开 / 短暂断网都走这里） */
    tryAutoResume: function (force) {
      if (ST.inRoom || ST.connecting || ST.connected) return false;
      var rec = pickSession();
      if (!rec || !rec.code || !rec.token) return false;
      var age = now() - (rec.ts || 0);
      var limit = (ST.pendingResumeWindow || 45000);
      if (age > limit) { dropSession(rec.code, rec.role); return false; }
      var lease = readLease(rec);
      if (!force && lease && lease.tab && lease.tab !== TABID && (now() - (lease.at || 0)) < 3000) {
        /* 另一个标签页正拿着这个席位：不抢，交给 UI 让用户点「恢复」 */
        ST.pendingResume = rec;
        w.K.emit('lan', { t: 'resumeBlocked', rec: rec, lease: lease });
        return false;
      }
      ST.role = rec.role; ST.side = rec.side === 'B' ? 'B' : 'A';
      w.K.emit('lan', { t: 'resuming', rec: rec });
      LAN.resume(rec.code, rec.token, {
        onError: function (msg) {
          dropSession(rec.code, rec.role);
          w.K.emit('lan', { t: 'resumeFailed', msg: msg, rec: rec });
        }
      });
      return true;
    },
    /** 主动离开房间：先告诉服务器（让对端立刻收到 peer-left），再断开连接 */
    leave: function () {
      var code = ST.code, role = ST.role;
      try { toServer({ t: 'leave' }); } catch (e) { }
      emit('bye', {});
      ST.inRoom = false; ST.peer.joined = false; ST.state = null;
      PENDING_BIZ.length = 0;
      ST.started = false; ST.attempts = 0;
      ST.lastN = 0; ST.lastPeerSeq = undefined; ST.replay = []; ST.snap = null;
      stopLease(); dropSession(code, role);
      var self = ST.ws;
      ST.ws = null;
      setStatus('closed');
      setTimeout(function () { try { if (self) self.close(); } catch (e) { } }, 120);
    },

    /* ---- 业务收发 ---- */
    send: emit,
    roomUpdate: function () { toServer({ t: 'room', room: roomState() }); emit('room', roomState()); },
    profile: pushProfile,
    sendRoster: function () { var r = myRoster(); toServer({ t: 'roster', roster: r }); emit('roster', r); return r; },
    sendPrep: function (on) { toServer({ t: 'prep', inPrep: on !== false }); },
    sendReady: function (on, extra) {
      var o = extra || {};
      toServer({ t: 'ready', ready: !!on, deadline: o.deadline || 0, auto: !!o.auto });
    },
    /** 房主请离对端（target = 对端 cId，界面从权威状态里取） */
    kick: function (target) {
      if (!ST.inRoom) return false;
      if (ST.role !== 'host') { w.K.toast(errText('NOT_HOST'), 3000); return false; }
      var s = ST.state, peer = s && s.players ? s.players[ST.side === 'A' ? 'B' : 'A'] : null;
      var id = target || (peer && peer.id);
      if (!id) { w.K.toast('对端不在房间里', 2600); return false; }
      return toServer({ t: 'kick', target: id });
    },
    /** host 快照（战斗恢复用；服务器留档，重连时随 resumed 下发）
        · core/lansnap.js 会在这之前把「存活敌人 / 场上装置」富化进同一份 data（第 97 轮 · W3） */
    sendSnapshot: function (data) { return ST.inRoom ? toServer({ t: 'snap', data: data || {} }) : false; },
    get snapshot() { return ST.snap; },
    get snapMeta() { return ST.snapMeta; },

    /* ---- 上场阵容（服务端权威，第 97 轮 · W3） ---- */
    /** 本机权威上场阵容（刷新 / 重连后由服务器回发，含技能 / 专精 / 模组）；没有则 null */
    myLineup: function () { return ST.myLineup || null; },
    /** 对端的权威上场阵容（服务器广播回来的那一份） */
    peerLineup: function () { return ST.peerLineup || null; },
    /** 按阵营取阵容（世界视角：A 恒为房主） */
    lineupOf: function (side) {
      var k = (side === 'B') ? 'B' : 'A';
      if (k === ST.side) return ST.myLineup || ST.peerLineup || null;
      return ST.peerLineup || ST.myLineup || null;
    },
    /** 主动上报一份上场阵容（备赛页通常已经通过 lineupForBattle 自动上报） */
    sendLineup: function (list) {
      if (!list || !list.length) return false;
      adoptLineup(list, false);
      return ST.inRoom ? toServer({ t: 'lineup', lineup: list, style: myStyle(), roster: myRoster() }) : false;
    },

    /* ---- 表情 / 快捷喊话（第 97 轮 · W3；第 104 轮 · W5 起带套组名与官方 1 秒冷却） ---- */
    /** 发一个表情。id 是官方短标识（'hi' / 'cooperate' / 'thanks' …），grp 可给套组名。
        冷却 1 秒（官方 chatCD）；服务端另有一道 1 秒 + 令牌桶，被拒会回 RATE。
        返回 false = 本机就没发出去（不在房间 / 未连接 / 冷却中），界面据此提示。 */
    emote: function (id, grp) {
      id = String(id == null ? '' : id).slice(0, 16);
      if (!id || !ST.inRoom || !ST.connected) return false;
      if (now() - (ST.lastEmoteAt || 0) < EMOTE_CD_MS) { ST.emoteBlocked++; return false; }   // 客户端也挡一道
      const msg = { t: 'emote', id: id };
      if (grp) msg.grp = String(grp).slice(0, 16);
      if (!toServer(msg)) return false;
      ST.lastEmoteAt = now();
      if (grp) ST.lastEmoteGrp = String(grp).slice(0, 16);
      return true;
    },
    get emotes() { return ST.emotes; },
    get lastEmote() { return ST.lastEmote; },
    /** 最近一次表情的套组名（面板重开时回到这一组；单机时为 ''） */
    get lastEmoteGroup() { return ST.lastEmoteGrp || ''; },
    /** 本地 1 秒冷却还剩多少毫秒（界面灰按钮 / 禁用格用） */
    emoteCooldownLeft: function () { const left = (ST.lastEmoteAt || 0) + EMOTE_CD_MS - now(); return left > 0 ? left : 0; },

    /* ---- 局内聊天（第 101 轮 · W4） ---- */
    /** 发一条聊天；返回 true 表示已交给服务器（真正的显示以服务器广播回来为准）。
        文本先本地清洗：抹平换行 / 控制字符、压掉连续空格、截断到 200 字。 */
    chat: function (text) {
      text = cleanChat(text);
      if (!text || !ST.inRoom || !ST.connected) return false;
      /* 本地防抖只防「回车连点」，**不丢消息**：落在窗口内的那一条推迟到窗口外再发，
         顺序仍由 net.js 的递增 seq + 服务器的 (side,seq) 去重保证。 */
      var gap = now() - (ST.lastChatAt || 0);
      if (gap < CHAT_GAP) {
        var wait = CHAT_GAP - gap + 10;
        ST.lastChatAt = now() + wait;          // 占住未来这一格：后面的连点继续往后排
        setTimeout(function () {
          try {
            var t2 = cleanChat(text);
            if (t2 && ST.inRoom && ST.connected) toServer({ t: 'chat', text: t2 });
          } catch (eFC) { console.error('[lan] 延迟发送聊天失败', eFC); }
        }, wait);
        return true;
      }
      if (!toServer({ t: 'chat', text: text })) return false;
      ST.lastChatAt = now();
      return true;
    },
    /** 文本清洗（lan.js 的聊天条也用它做输入预检 / 字数统计） */
    cleanChat: cleanChat,
    get chats() { return ST.chats; },
    get lastChat() { return ST.lastChat; },
    /** 请求服务器补发业务帧日志（战斗恢复的「同一 seed + 同一输入序列重放」用料） */
    requestReplay: function (from) { ST.resyncAt = 0; return requestResync(typeof from === 'number' ? from : 0); },
    get replay() { return ST.replay; },
    reportFingerprint: reportFingerprint,
    configDigest: configDigest,

    /* ---- 房间状态 ---- */
    state: function () { return ST.state; },
    players: function () { return (ST.state && ST.state.players) || { A: null, B: null }; },
    refresh: function () { return toServer({ t: 'state' }); },
    listRooms: function () { return toServer({ t: 'list' }); },
    get roomList() { return ST.roomList; },
    recentRooms: function () { return lsGet(LS_RECENT, []) || []; },
    forgetRecent: function (code) { lsSet(LS_RECENT, (lsGet(LS_RECENT, []) || []).filter(function (x) { return x.code !== code; })); },
    get session() { return pickSession(); },
    get pendingResume() { return ST.pendingResume; },
    forgetSession: function (code, role) { dropSession(code, role); },

    /* ---- 面板 ---- */
    panel: function () { if (w.LANUI && w.LANUI.openPanel) return w.LANUI.openPanel(); openPanel(); },
    connect: connect,
    disconnect: disconnect,
    retryNow: retryNow,
    resumeNow: function () { var r = ST.pendingResume || pickSession(); if (!r) return false; ST.pendingResume = null; return LAN.resume(r.code, r.token); },
    cancelReconnect: function () { if (RECONNECT_T) { clearTimeout(RECONNECT_T); RECONNECT_T = 0; } ST.attempts = 0; setStatus('closed'); },

    /* ---- 工具 ---- */
    ping: function () { return ST.ping; },
    pingMin: function () { return ST.pingMin; },
    serverTime: serverTime,
    clockOffset: function () { return ST.clockOffset; },
    errText: errText,
    label: function () {
      if (!ST.connected) return '未联机';
      if (!ST.inRoom) return '已连接服务器';
      return (ST.role === 'host' ? '房主' : '协作者') + ' · ' + ST.code + ' · ' +
        (ST.peer.joined ? '对端在线' : (ST.peer.offline ? '对端掉线重连中' : '等待对端'));
    }
  };
  Object.defineProperty(LAN, 'active', { get: function () { return !!(ST.inRoom && ST.connected); }, enumerable: true });

  /* ============================ 兜底联机面板（lan.js 没加载时仍然可用） ============================ */
  function openPanel() {
    var body = h('div', { style: 'font-size:19px;line-height:2;color:#cfcfcf' });
    var statusEl = h('div', { style: 'font-size:16px;margin-top:8px;padding:8px 12px;background:rgba(0,0,0,.35);border-left:3px solid #555' });
    function refreshStatus() {
      var ok = ST.connected;
      var v = ST.serverV ? ('v' + ST.serverV) : '未握手';
      statusEl.style.borderLeftColor = ok ? '#1fb894' : '#e8404a';
      var lanHint = '';
      if (ok && ST.lanIps && ST.lanIps.length) {
        var hp = ST.lanPort || (parseInt((location.port || '8899'), 10));
        var list = ST.lanIps.map(function (ip) { return 'http://' + ip + ':' + hp; });
        lanHint = '<br><span style="color:#9fd8ff">同一 Wi-Fi 下，让协作者用浏览器打开：<b>' + list.join('</b> 或 <b>') + '</b>（不是 127.0.0.1）</span>';
      }
      if (location.protocol === 'file:') {
        lanHint += '<br><span style="color:#ffb3b3"><b>当前是本地文件方式打开的（file://），联机一定连不上。</b>'
          + '请改为双击「启动.bat」，从它给出的 http://地址 进入游戏。</span>';
      }
      statusEl.innerHTML = (ok ? '<b style="color:#7fe3c4">● 已连接服务器</b>' : '<b style="color:#ff9a9a">✕ 未连接服务器</b>')
        + '　地址 ' + wsURL() + '　' + v
        + lanHint
        + (ST.lastError ? '<br><span style="color:#ffb3b3">' + ST.lastError + '</span>' : '');
    }
    refreshStatus();
    if (!ST.connected) connect(function () { refreshStatus(); });
    var stTimer = setInterval(refreshStatus, 500);
    setTimeout(function () { clearInterval(stTimer); }, 20000);

    if (ST.inRoom) {
      var s = ST.state;
      var meP = s && s.players ? s.players[ST.side] : null;
      var peerP = s && s.players ? s.players[LAN.peerSide] : null;
      body.appendChild(h('div', { style: 'color:#7fe3c4' },
        '已进入房间 ' + ST.code + '　你是 ' + (ST.role === 'host' ? '房主（A 位）' : '协作者（B 位）')));
      body.appendChild(h('div', { style: 'margin-top:6px;font-size:16px;color:#9a9a9a' },
        '我方 ' + (meP ? meP.name : meName()) + ' · ' + (meP && meP.ready ? '已准备' : '未准备')
        + '　|　对端 ' + (peerP ? peerP.name : '等待加入') + ' · ' + (peerP && peerP.ready ? '已准备' : '未准备')));
      body.appendChild(h('div', { style: 'margin-top:8px;font-size:16px;color:#9a9a9a' },
        '延迟 ' + ST.ping + 'ms · 房间号请分享给协作者：' + ST.code));
      w.K.modal({
        title: '局域网联机', width: 700, body: body,
        buttons: [
          { label: '复制房间号', kind: 'ghost', keep: true, onClick: function () { w.UICommon.copy(ST.code); } },
          { label: '离开房间', kind: 'red', onClick: function () { LAN.leave(); w.K.toast('已离开联机房间'); } },
          { label: '关闭', kind: 'primary' }
        ]
      });
      return;
    }

    body.appendChild(h('div', '房主创建房间后会得到一个 6 位房间号，把它发给同一个 Wi-Fi 下的协作者；协作者输入房间号加入。'));
    body.appendChild(statusEl);
    body.appendChild(h('button', {
      style: 'margin-top:10px;padding:8px 20px;border:1px solid #666;background:#242424;color:#ddd;font-family:inherit;font-size:16px;cursor:pointer',
      onclick: function () { ST.lastError = ''; connect(function () { refreshStatus(); }); }
    }, '重试连接'));
    body.appendChild(h('div', { style: 'margin-top:8px;font-size:14px;color:#8a8a8a' },
      '提示：必须用「启动.bat」或 node server.js 起服务器，并且两端打开的是同一个地址（如 http://192.168.x.x:8899）。'));
    var codeInput = h('input', {
      placeholder: '输入房间号', value: '',
      style: 'margin-top:14px;width:320px;padding:10px 14px;font-family:inherit;font-size:22px;letter-spacing:.16em;' +
        'background:#1b1b1b;color:#fff;border:1px solid #444'
    });
    body.appendChild(h('div', { style: 'display:flex;gap:14px;align-items:center;margin-top:14px' },
      h('span', { style: 'font-size:16px;color:#9a9a9a' }, '已有房间号：'), codeInput));

    var box = w.K.modal({
      title: '局域网联机', width: 760, body: body, maskClose: false,
      buttons: [
        { label: '取消', kind: 'ghost' },
        { label: '创建房间', kind: 'primary', keep: true, onClick: function () { startCreate(box); } },
        {
          label: '加入房间', kind: 'teal', keep: true, onClick: function () {
            var code = (codeInput.value || '').trim();
            if (!code) { w.K.toast('请输入房间号'); return; }
            if (code.length < 4) { w.K.toast('房间号看起来不正确'); return; }
            box.close();
            w.K.toast('正在连接服务器…');
            LAN.joinRoom(code, {
              onError: function (m) {
                w.K.modal({ title: '加入失败', width: 620, body: h('div', { style: 'font-size:20px;line-height:1.9;color:#cfcfcf' }, m), buttons: [{ label: '好的', kind: 'primary' }] });
              }
            });
          }
        }
      ]
    });
  }
  function startCreate(box) {
    if (box) box.close();
    w.K.toast('正在连接服务器…');
    LAN.createRoom({
      onError: function (m) {
        w.K.modal({
          title: '创建失败', width: 660,
          body: h('div', { style: 'font-size:20px;line-height:1.9;color:#cfcfcf' },
            m, h('br'),
            '请确认已运行「启动.bat」或 node server.js，并且当前页面就是从那台服务器打开的。'),
          buttons: [{ label: '好的', kind: 'primary' }]
        });
      }
    });
  }

  /* ============================ 全局联机反馈 ============================ */
  var _lastModalAt = 0;
  w.K.listen('lan', function (d) {
    if (!d) return;
    if (d.t === 'resumed') { w.K.toast('已恢复到房间 ' + d.code + '（' + (d.role === 'host' ? '房主' : '协作者') + '）', 3600); return; }
    if (d.t === 'desync') {
      w.K.toast('检测到与对端状态不同步' + (d.kind === 'tick' ? '（tick ' + d.tick + '）' : '') + '，请以房主的画面为准', 5000);
      return;
    }
    if (d.t !== 'error') return;
    /* 只有「连不上 / 版本不符 / 服务器满」这种需要用户动手的错误才弹大窗，其余走小提示 */
    var big = ['VERSION', 'SERVER_FULL', 'REFUSED', 'TIMEOUT', 'RECONNECT', 'SOCKET'].indexOf(d.code) >= 0;
    if (!big) return;
    if (now() - _lastModalAt < 4000) return;
    _lastModalAt = now();
    w.K.modal({
      title: d.code === 'VERSION' ? '联机协议不一致' : '联机失败', width: 700,
      body: h('div', { style: 'font-size:19px;line-height:1.95;color:#cfcfcf' },
        d.msg || '未知错误',
        h('br'), h('br'),
        h('span', { style: 'color:#9a9a9a;font-size:16px' },
          d.code === 'VERSION'
            ? '两端协议版本必须一致：请按 Ctrl+F5 强制刷新本页面；如果还是不行，说明服务器（启动.bat 窗口）与页面不是同一份代码，请关掉服务器窗口重新双击「启动.bat」。'
            : '联机需要本机服务器：双击项目根目录「启动.bat」（或在本目录运行 node server.js 8899），'
              + '并让两台设备都从同一个地址打开页面（例如 http://192.168.x.x:8899，而不是 127.0.0.1）。')),
      buttons: [{ label: '知道了', kind: 'primary' }]
    });
  });
  LAN.on('created', function () {
    if (w.Router.current() !== 'room') { try { w.Router.go('room'); } catch (e) { } }
    w.K.modal({
      title: '房间已创建', width: 720,
      body: h('div', { style: 'font-size:20px;line-height:2;color:#cfcfcf' },
        '赛事 ID：', h('b', { style: 'color:#7fe3c4;letter-spacing:.16em' }, ST.code), h('br'),
        '你是房主（A 位）：项目 / 地图 / 模式都由你决定，改动会实时同步给协作者。', h('br'),
        '把这个号码发给同一个 Wi-Fi 下的协作者，让对方在「局域网联机 → 加入房间」里输入。', h('br'),
        h('span', { style: 'color:#8a8a8a;font-size:16px' }, '掉线或刷新页面后，凭本机保存的凭证可在 30 秒内自动回到这个席位。')),
      buttons: [
        { label: '复制房间号', kind: 'ghost', keep: true, onClick: function () { w.UICommon.copy(ST.code); } },
        { label: '知道了', kind: 'primary' }
      ]
    });
  });
  LAN.on('joined', function () {
    if (w.Router.current() !== 'room') { try { w.Router.go('room'); } catch (e) { } }
    w.K.toast('已加入房间 ' + ST.code + '，等待房主选择地图', 3800);
  });

  /* ============================ 对端事件 → 路由/提示 ============================ */
  LAN.on('peerLeft', function (d) {
    var g = d && d.grace;
    if (w.Router.current() === 'battle') w.K.toast(g ? '协作者掉线了，正在等待重连…' : '协作者已断开连接，战斗将交由 AI 接管', 4000);
    else w.K.toast((d && d.reason) || '协作者已离开房间', 3600);
  });
  LAN.on('peerGone', function () { });
  LAN.on('error', function () { });
  LAN.on('__fp', onFingerprint);          // 不同步检测（房间级摘要 / 战斗层逐 tick 指纹）

  /* 页面加载：先看有没有「上一局没打完」的凭证 —— 刷新 / 关掉再开 / 断网回来都靠它；
     没有才按 ?lan=1 / ?lanhost= 做一次裸连接（建房 / 加入由 boot.js 的 ?lantest= 或用户点击触发）。 */
  setTimeout(function () {
    if (ST.inRoom || ST.connected || ST.connecting) return;
    if (LAN.tryAutoResume()) return;
    if (autoWant()) connect();
  }, 0);
  w.addEventListener('pagehide', function () { stopLease(); });

  /* ============================ 备赛页回填（第 97 轮 · W3） ============================
     刷新回到备赛页时，prep.js 的 beginPrep() 会重新随机抽候选 —— 每次路由进入 prep 都把
     服务器权威的阵容再回填一次（比固定重试窗口可靠：用户在房间里待多久都行）。 */
  function armLineupWriteBack() {
    if (!w.Router || !w.Router.onChange || armLineupWriteBack.__on) return;
    armLineupWriteBack.__on = 1;
    w.Router.onChange(function (name) {
      if (name !== 'prep' || !ST.myLineup || !ST.myLineup.length) return;
      setTimeout(function () { writeBackPrep(ST.myLineup); }, 150);
    });
  }
  armLineupWriteBack();

  /* ============================ 调试入口 ============================ */
  w.__lan = LAN;
  if (qs('lan') === 'debug' || qs('lanDebug') === '1') ST.debug = true;

})(window);
