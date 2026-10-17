/* ==========================================================================
   促融共竞 #2 · 复刻  js/ui/lan.js
   联机连接体验层（第 87 轮「联机模块重做」新增）
   ---------------------------------------------------------------------------
   照抄参考项目 Stronghold-Protocol 的这几件事，落到本项目（零依赖 / 纯 DOM）：
     · public/js/ui/connBanner.js   → 连接中 / 已连接 / 掉线重连中 / 已断开 四态横幅
     · public/js/ui/matchStatus.js  → ping、对局状态条、服务器时钟偏移
     · public/js/ui/resumeMatch.js  → 「刷新 / 关掉页面后恢复对局」入口
     · server/lobby.js 的 kick      → 房主请离（这里是它的入口按钮）
     · ERR_TEXT 错误码表            → 每个错误码对应一句人话
   对外只暴露 window.LANUI；不碰 CR.lan 的内部状态（只读它的 ST / conn）。
   自测与截图入口：?lanhud=1 常显横幅；LANUI.demo('connecting'|'online'|'reconnecting'|'closed')
   ========================================================================== */
(function (w) {
  'use strict';
  if (!w.CR || !w.CR.lan) { if (w.console) console.warn('[lanui] CR.lan 未就绪，连接界面未加载'); return; }
  var LAN = w.CR.lan;
  var doc = w.document;

  var qs = function (n) { var m = new RegExp('[?&]' + n + '=([^&]*)').exec(w.location.search); return m ? decodeURIComponent(m[1]) : null; };
  /* ==========================================================================
     零·一、表情系统（第 105 轮 · 线 D：换成参考项目的 36 张官方表情图）
     --------------------------------------------------------------------------
     上一轮（104 · W5）把套组 / 分页 / 冷却 / 气泡这套**机制**对齐了参考项目
     （_参考项目/Stronghold-Protocol 的 ui/emotes.js EmoteWheel），但当时仓库里一张表情脸图都没有，
     于是每一格拿官方文案当脸 —— 人工验收的原话是「不是让你做文字表情包」。本轮把缺的那一半补上：
       · 6 个套组 × 6 张 = 36 条；套组名、每条 id / picId / label **逐条照抄**参考项目
         shared/constants.js 的 EMOTE_THEMES（生成物 data/emotes.json 同源），没有自己编对应关系；
       · 图片本体从 参考项目/public/assets/ui/emoticon/<dir>/<picId>.png **复制**到
         assets/ui/emoticon/<dir>/<picId>.png（只复制，没有改动参考项目里的任何文件）；
       · 官方表情是**纯图片**（参考项目 ui/emotes.js 顶部注释：never renders an emote's text，
         label 永远只当 aria-label），所以面板格子里、气泡里都不再出现表情文案。

     机制原样保留：分页 / 页码点 / 拖动滑动 / 滚轮 / ←→ / 官方 1 秒冷却（chatCD）/ 发送后关面板 /
     点面板外部关闭 / 气泡 3 秒（chatTime）后淡出 / 气泡按发送方阵营贴左右并带 A/B 徽标与昵称。
     官方规则：局内互动时使用仅图像表情，且**仅可使用【合作愉快】【谢谢】【对不起】3 个**，
     其余 33 格在战斗里盖官方 lock_btn；战前房间 / 备赛页没有这条数量限制（线上 id 的约束见下）。
     ========================================================================== */

  /* ---- 线上 id：**不改联机协议**，只加一层映射 ---------------------------------
     emote{id,grp} 两个字段、服务器白名单、官方 1 秒冷却、令牌桶全部照旧 ——
     server.js 由另一条线负责，本文件一个字都不碰。官方那套 id 进不了当前的线，有两个硬约束：
       · js/core/net.js 的 CR.lan.emote() 会做 String(id).slice(0, 16)，而官方 id 最长 30 字符；
       · 当前 server.js 的白名单只有第 104 轮那 13 个短 id（已用运行中的 8899 实测：
         官方 id 一律 BAD_MSG，老的短 id 放行）。
     所以每条官方表情都带一个 ≤16 字符的线上 id（wire）：
       · 与第 104 轮已有 id 语义完全相同的 6 条**直接复用**：cooperate / thanks / sorry /
         bye / distrust / very_soon —— 这 6 条今天就能真发出去（局内那 3 条正好都在里面）；
       · 其余 30 条用新的短 id（清单写在报告里，需要 server.js 的白名单同步扩表）。
         扩表之前界面把它们显示成「待开放」（锁定 + tooltip 说明），而不是让你点完没有任何反应。
     grp 字段：server.js 的 isEmoteGrp 只认第 104 轮那三个组名（common / team / match），
     **发套组目录名会让整帧被拒**（实测 BAD_MSG 'bad field grp'，连白名单里的 id 都发不出去）。
     所以只在复用了老 id 的那 6 条上按老口径带 grp（见 WIRE_GRP），新 id 一律不带 ——
     服务端会自己按它的业务表回填；套组身份由 id 反查（接收端最准），不依赖 grp。
     ---------------------------------------------------------------------------- */
  /** 线上 id → 老的组名（只覆盖第 104 轮存在的那 6 个 id；其余不带 grp） */
  var WIRE_GRP = Object.create(null);
  WIRE_GRP.cooperate = 'common'; WIRE_GRP.thanks = 'common'; WIRE_GRP.sorry = 'common';
  WIRE_GRP.very_soon = 'common'; WIRE_GRP.bye = 'team'; WIRE_GRP.distrust = 'match';
  var EMOTE_THEMES = [
    { id: 'emoticon_autochess_basic', dir: 'basic', sortId: 100000, isBasic: true, name: '表情套组：卫戍协议', emotes: [
      { id: 'autochess_battle_happy',          sortId: 1001, pic: 'pic_happy_battle',     label: '开心',     wire: 'basic_happy' },
      { id: 'autochess_battle_scared',         sortId: 1002, pic: 'pic_scared_battle',    label: '害怕',     wire: 'basic_scared' },
      { id: 'autochess_battle_sorry',          sortId: 1003, pic: 'pic_sorry_battle',     label: '对不起',   wire: 'sorry' },
      { id: 'autochess_battle_thanks',         sortId: 1004, pic: 'pic_thanks_battle',    label: '谢谢',     wire: 'thanks' },
      { id: 'autochess_battle_thinking',       sortId: 1005, pic: 'pic_thinking_battle',  label: '思考',     wire: 'basic_thinking' },
      { id: 'autochess_battle_nice_cooperate', sortId: 1006, pic: 'pic_cooperate_battle', label: '合作愉快', wire: 'cooperate' }
    ] },
    { id: 'emoticon_originium_slug', dir: 'slug', sortId: 1001, isBasic: false, name: '表情套组：虫动', emotes: [
      { id: 'slug_autochess_battle_nice_work', sortId: 2001, pic: 'pic_nice_work_battle', label: '合作愉快！', wire: 'slug_nice_work' },
      { id: 'slug_autochess_battle_thanks',    sortId: 2002, pic: 'pic_thanks_battle',    label: '谢谢！',     wire: 'slug_thanks' },
      { id: 'slug_autochess_battle_sorry',     sortId: 2003, pic: 'pic_sorry_battle',     label: '对不起！',   wire: 'slug_sorry' },
      { id: 'slug_autochess_battle_bye',       sortId: 2004, pic: 'pic_bye_battle',       label: '再见！',     wire: 'bye' },
      { id: 'slug_autochess_battle_distrust',  sortId: 2005, pic: 'pic_distrust_battle',  label: '？？？',     wire: 'distrust' },
      { id: 'slug_autochess_battle_very_soon', sortId: 2006, pic: 'pic_very_soon_battle', label: '很快就好！', wire: 'very_soon' }
    ] },
    { id: 'emoticon_autochess_basic_2', dir: 'basic_2', sortId: 100001, isBasic: true, name: '表情套组：卫戍协议', emotes: [
      { id: 'autochess_battle_noproblem',   sortId: 1007, pic: 'pic_noproblem_battle',   label: '没问题！', wire: 'b2_noproblem' },
      { id: 'autochess_battle_respect',     sortId: 1008, pic: 'pic_respect_battle',     label: '敬礼！',   wire: 'b2_respect' },
      { id: 'autochess_battle_call',        sortId: 1009, pic: 'pic_call_battle',        label: '欢呼！',   wire: 'b2_call' },
      { id: 'autochess_battle_playingcool', sortId: 1010, pic: 'pic_playingcool_battle', label: '酷！',     wire: 'b2_cool' },
      { id: 'autochess_battle_sad',         sortId: 1011, pic: 'pic_sad_battle',         label: '伤心',     wire: 'b2_sad' },
      { id: 'autochess_battle_dying',       sortId: 1012, pic: 'pic_dying_battle',       label: '快死了',   wire: 'b2_dying' }
    ] },
    { id: 'emoticon_foolsday_doctor', dir: 'fooldoctor', sortId: 1002, isBasic: false, name: '表情套组：博士士', emotes: [
      { id: 'autochess_battle_fooldoctor_01', sortId: 1020, pic: 'pic_fooldoctor_01_battle', label: '博士士 1', wire: 'fooldoctor_01' },
      { id: 'autochess_battle_fooldoctor_02', sortId: 1021, pic: 'pic_fooldoctor_02_battle', label: '博士士 2', wire: 'fooldoctor_02' },
      { id: 'autochess_battle_fooldoctor_03', sortId: 1022, pic: 'pic_fooldoctor_04_battle', label: '博士士 3', wire: 'fooldoctor_03' },
      { id: 'autochess_battle_fooldoctor_04', sortId: 1023, pic: 'pic_fooldoctor_05_battle', label: '博士士 4', wire: 'fooldoctor_04' },
      { id: 'autochess_battle_fooldoctor_05', sortId: 1024, pic: 'pic_fooldoctor_06_battle', label: '博士士 5', wire: 'fooldoctor_05' },
      { id: 'autochess_battle_fooldoctor_06', sortId: 1025, pic: 'pic_fooldoctor_08_battle', label: '博士士 6', wire: 'fooldoctor_06' }
    ] },
    { id: 'emoticon_foolsday_amiya', dir: 'foolamiya', sortId: 1003, isBasic: false, name: '表情套组：米米子', emotes: [
      { id: 'autochess_battle_foolamiya_01', sortId: 1040, pic: 'pic_foolamiya_01_battle', label: '米米子 1', wire: 'foolamiya_01' },
      { id: 'autochess_battle_foolamiya_02', sortId: 1041, pic: 'pic_foolamiya_02_battle', label: '米米子 2', wire: 'foolamiya_02' },
      { id: 'autochess_battle_foolamiya_03', sortId: 1042, pic: 'pic_foolamiya_03_battle', label: '米米子 3', wire: 'foolamiya_03' },
      { id: 'autochess_battle_foolamiya_04', sortId: 1043, pic: 'pic_foolamiya_04_battle', label: '米米子 4', wire: 'foolamiya_04' },
      { id: 'autochess_battle_foolamiya_05', sortId: 1044, pic: 'pic_foolamiya_05_battle', label: '米米子 5', wire: 'foolamiya_05' },
      { id: 'autochess_battle_foolamiya_06', sortId: 1045, pic: 'pic_foolamiya_06_battle', label: '米米子 6', wire: 'foolamiya_06' }
    ] },
    { id: 'emoticon_foolsday_wisdel', dir: 'foolwisdel', sortId: 1004, isBasic: false, name: '表情套组：维维美', emotes: [
      { id: 'autochess_battle_foolwisdel_01', sortId: 1060, pic: 'pic_foolwisdel_01_battle', label: '维维美 1', wire: 'foolwisdel_01' },
      { id: 'autochess_battle_foolwisdel_02', sortId: 1061, pic: 'pic_foolwisdel_02_battle', label: '维维美 2', wire: 'foolwisdel_02' },
      { id: 'autochess_battle_foolwisdel_03', sortId: 1062, pic: 'pic_foolwisdel_03_battle', label: '维维美 3', wire: 'foolwisdel_03' },
      { id: 'autochess_battle_foolwisdel_04', sortId: 1063, pic: 'pic_foolwisdel_04_battle', label: '维维美 4', wire: 'foolwisdel_04' },
      { id: 'autochess_battle_foolwisdel_05', sortId: 1064, pic: 'pic_foolwisdel_05_battle', label: '维维美 5', wire: 'foolwisdel_05' },
      { id: 'autochess_battle_foolwisdel_06', sortId: 1065, pic: 'pic_foolwisdel_06_battle', label: '维维美 6', wire: 'foolwisdel_06' }
    ] }
  ];
  /** 扁平目录（顺序 = 面板顺序）：每条补上所属套组、图片路径、线上 id */
  var EMOTES = [], EMOTE_BY_ID = Object.create(null), EMOTE_BY_WIRE = Object.create(null);
  EMOTE_THEMES.forEach(function (th, ti) {
    th.index = ti;
    th.emotes.forEach(function (e) {
      e.themeIndex = ti; e.themeId = th.id; e.dir = th.dir; e.grp = WIRE_GRP[e.wire] || '';
      e.art = 'assets/ui/emoticon/' + th.dir + '/' + e.pic + '.png';
      EMOTES.push(e);
      EMOTE_BY_ID[e.id] = e;
      EMOTE_BY_WIRE[e.wire] = e;
    });
  });
  /** 官方规则：局内互动仅可使用这 3 条（其余在局内被官方 lock_btn 锁住），按**官方 id**认 */
  var IN_BATTLE_OK = { autochess_battle_nice_cooperate: 1, autochess_battle_thanks: 1, autochess_battle_sorry: 1 };
  /* 服务器白名单里与本表 wire 一一对应的线上 id（第 115 轮起 server.js 已全部登记：
     复用的老 6 条 + 新登记的 30 条），所以默认**全部可用**。
     仍保留 markWireLive：万一与更老的服务器通信（对端发不出来的 id），
     界面把它标成「待开放」，而不是让你点了没反应。 */
  var WIRE_LIVE = Object.create(null);
  ['cooperate', 'thanks', 'sorry', 'bye', 'distrust', 'very_soon',
    'basic_happy', 'basic_scared', 'basic_thinking',
    'slug_nice_work', 'slug_thanks', 'slug_sorry',
    'b2_noproblem', 'b2_respect', 'b2_call', 'b2_cool', 'b2_sad', 'b2_dying',
    'fooldoctor_01', 'fooldoctor_02', 'fooldoctor_03', 'fooldoctor_04', 'fooldoctor_05', 'fooldoctor_06',
    'foolamiya_01', 'foolamiya_02', 'foolamiya_03', 'foolamiya_04', 'foolamiya_05', 'foolamiya_06',
    'foolwisdel_01', 'foolwisdel_02', 'foolwisdel_03', 'foolwisdel_04', 'foolwisdel_05', 'foolwisdel_06'
  ].forEach(function (k) { WIRE_LIVE[k] = 1; });
  /** 这条线上 id 服务器认不认（认 → 现在就能真发出去） */
  function wireLive(w) { return !!WIRE_LIVE[String(w == null ? '' : w)]; }
  function markWireLive(w) {
    w = String(w == null ? '' : w);
    if (!w || WIRE_LIVE[w]) return false;
    WIRE_LIVE[w] = 1;
    return true;
  }
  /** 官方 id 或线上 id → 目录项。都不认识（旧版本对端 / 手搓帧）：不画图、只留一个占位。 */
  function emoteOf(id) {
    var k = String(id == null ? '' : id);
    return EMOTE_BY_ID[k] || EMOTE_BY_WIRE[k] ||
      { id: k, wire: k, pic: '', art: '', label: '（未知表情）', themeIndex: -1, themeId: '', dir: '', grp: '', unknown: true };
  }
  /* 第 104 轮那三个旧组名 → 官方套组下标（老存档 / 老对端发来的 grp 仍然认得） */
  var LEGACY_GROUP = { common: 0, team: 1, match: 1 };
  /** 套组 → 下标。参数可以是 themeId / 目录名 / 线上 grp / 旧组名。 */
  function themeIndex(id) {
    var k = String(id == null ? '' : id);
    if (Object.prototype.hasOwnProperty.call(LEGACY_GROUP, k)) return LEGACY_GROUP[k];
    for (var i = 0; i < EMOTE_THEMES.length; i++) {
      if (EMOTE_THEMES[i].id === k || EMOTE_THEMES[i].dir === k) return i;
    }
    return 0;
  }
  /* ---- 参考项目 ui/emotes.js 的同名常量与纯函数（照抄语义，落到本项目） ---- */
  var EMOTE_CD_MS = 1000;      // 官方 chatCD：发送后按钮灰 1 秒
  var EMOTE_BUBBLE_MS = 3000;  // 官方 chatTime：气泡停留 3 秒
  var SWIPE_PX = 40;           // 拖动超过这个距离才算翻页
  var DRAG_SLOP_PX = 8;        // 小于它 = 点击，不是拖动
  var WHEEL_STEP_PX = 60;      // 滚轮累计多少像素翻一页
  var WHEEL_GAP_MS = 180;      // 两次滚轮间隔超过它 = 新手势（触控板惯性尾巴不再连续翻页）
  var LS_GROUP = 'cr.lan.emoteGroup';
  function clampGroup(i) {
    i = Math.trunc(Number(i)) || 0;
    return Math.max(0, Math.min(EMOTE_THEMES.length - 1, i));
  }
  /** 结束一次横向拖动后翻几页：-1 上一组 / +1 下一组 / 0 不动 */
  function swipeStep(dx, threshold) {
    var th = threshold == null ? SWIPE_PX : threshold;
    return dx <= -th ? 1 : dx >= th ? -1 : 0;
  }
  /** 滚轮增量：横向为主用 deltaX，否则用 deltaY（普通鼠标竖滚也能翻页，同 Unity 的横向 ScrollRect） */
  function wheelDelta(ev, pagePx) {
    var x = Number(ev && ev.deltaX) || 0, y = Number(ev && ev.deltaY) || 0;
    var d = Math.abs(x) >= Math.abs(y) ? x : y;
    var unit = (ev && ev.deltaMode) === 1 ? 16 : (ev && ev.deltaMode) === 2 ? (pagePx || 300) : 1;
    return d * unit;
  }
  /** 一次手势最多翻一页（触控板惯性的尾巴被吃掉） */
  function wheelStep(acc, d, t) {
    if (!(t - acc.t < WHEEL_GAP_MS) || t < acc.t) { acc.x = 0; acc.spent = false; }
    acc.t = t;
    if (acc.spent || !d) return 0;
    acc.x += d;
    if (Math.abs(acc.x) < WHEEL_STEP_PX) return 0;
    acc.spent = true;
    return acc.x > 0 ? 1 : -1;
  }
  /** 发送冷却还剩多少毫秒（时钟往回走时绝不解锁） */
  function cooldownLeft(sentAt, t, cd) {
    var left = sentAt + (cd == null ? EMOTE_CD_MS : cd) - t;
    return left > 0 && left <= (cd == null ? EMOTE_CD_MS : cd) ? left : 0;
  }
  /** 一条气泡已经存在多久（挂载晚了就接着原时间线走，而不是重新弹一次） */
  function bubbleAge(at, t, ttl) {
    var age = (typeof at === 'number' && isFinite(at) && isFinite(t)) ? t - at : 0;
    return age > 0 ? Math.min(age, Math.max(0, ttl == null ? EMOTE_BUBBLE_MS : ttl)) : 0;
  }
  function readGroup() {
    try { var v = w.localStorage.getItem(LS_GROUP); return v ? clampGroup(themeIndex(v)) : 0; } catch (e) { return 0; }
  }
  function rememberGroup(id) {
    /* 存官方 themeId。第 104 轮存的是 'common' 这类旧组名，themeIndex 仍然认 → 老存档不会丢。 */
    try { var th = EMOTE_THEMES[themeIndex(id)]; if (th) w.localStorage.setItem(LS_GROUP, th.id); } catch (e) { }
  }

  /* ==========================================================================
     零、官方 UI 图集：切片表 + 运行时合成
     --------------------------------------------------------------------------
     素材（全部是仓库里已有的官方贴图，来自热更新包 cooperate_battle_ui_plugin）：
       assets/ui/coop/actmultiv3_emoticon_panel#0.png / #0a.png   表情面板 + 气泡
       assets/ui/coop/chat_emoji_hub#0.png / #0a.png             聊天条
     这两张是 Unity 的「RGB + 分离 alpha」图集：颜色在 #0，透明度是 #0a 的**灰度亮度**，
     两边各自的 alpha 通道都是满值 —— 直接当图片用会带出黑底。
     所以启动时在 canvas 里把 alpha 合成回去，再转 data URL 交给 CSS：
     **不新增任何文件**，也没有任何自绘图形。
     切片矩形出自官方 prefab 的 _sprites.rect（Unity y 轴向上，这里已换算成 CSS 的 y 轴向下）。
     ========================================================================== */
  var ART_SRC = 'assets/ui/coop/';
  var ART_FILES = { emoticon: 'actmultiv3_emoticon_panel', chat: 'chat_emoji_hub' };
  var RECT = {
    /* actmultiv3_emoticon_panel */
    ePanel:  [0, 328, 173, 184],    // actmultiv3_emoticon_expand_bg_battle
    ePopMe:  [0, 155, 178, 171],    // actmultiv3_emoticon_popup_self_battle
    ePopYou: [175, 341, 178, 171],  // actmultiv3_emoticon_popup_other_battle
    eItem:   [180, 159, 165, 167],  // actmultiv3_emoticon_item_bg_battle
    eLock:   [0, 66, 152, 87],      // actmultiv3_emoticon_lock_btn_battle
    eBtnBg:  [180, 70, 152, 87],    // actmultiv3_emoticon_btn_bg
    eBtn:    [355, 425, 152, 87],   // actmultiv3_emoticon_btn_battle
    eDots:   [0, 38, 39, 26],       // actmultiv3_emoticon_btn_dots
    /* chat_emoji_hub */
    cPanel:  [0, 288, 219, 224],    // chat_panel_bg
    cBubble: [0, 197, 230, 89],     // chat_bubble_light
    cTheme:  [221, 484, 56, 28],    // theme_name
    cArrow:  [221, 444, 23, 38],    // arrow
    cDot:    [221, 427, 16, 15]     // pager_dot
  };
  var ART = {};       // key -> dataURL（'' = 合成失败，界面退回纯 CSS 底色）
  var ART_WAIT = [];  // 等素材就位的元素：{ el, key, rect, w, h }
  var ART_READY = {}; // key -> [回调]

  /** 给元素铺一块官方图集切片：目标显示尺寸 w×h（按切片等比/指定缩放） */
  function artOf(e, key, rect, w, h) {
    if (!e || !rect) return;
    if (h == null) h = Math.round(w * rect[3] / rect[2]);
    var sx = w / rect[2], sy = h / rect[3];
    e.style.backgroundRepeat = 'no-repeat';
    e.style.backgroundSize = (512 * sx) + 'px ' + (512 * sy) + 'px';
    e.style.backgroundPosition = (-rect[0] * sx) + 'px ' + (-rect[1] * sy) + 'px';
    if (w) e.style.width = w + 'px';
    if (h) e.style.height = h + 'px';
    if (ART[key]) { e.style.backgroundImage = url0(ART[key]); e.setAttribute('data-lan-art', 'ok'); return; }
    if (!e.__lanArtWait) {                       // 同一元素只排队一次（artOf 可能被反复调用）
      e.__lanArtWait = 1;
      e.setAttribute('data-lan-art', 'pending');
      ART_WAIT.push({ el: e, key: key, rect: rect, w: w, h: h });
    }
    if (!(key in ART)) loadArt(key, 0);
  }
  function url0(u) { return 'url("' + u + '")'; }
  function flushArt(key) {
    for (var i = ART_WAIT.length - 1; i >= 0; i--) {
      var it = ART_WAIT[i];
      if (it.key !== key) continue;
      ART_WAIT.splice(i, 1);
      it.el.__lanArtWait = 0;
      if (ART[key]) { it.el.style.backgroundImage = url0(ART[key]); it.el.setAttribute('data-lan-art', 'ok'); }
      else { it.el.setAttribute('data-lan-art', 'failed'); }   // 彻底失败 → CSS 兜底色，功能照常
    }
    var cbs = ART_READY[key] || [];
    ART_READY[key] = [];
    for (var j = 0; j < cbs.length; j++) { try { cbs[j](ART[key]); } catch (e) { } }
  }
  /** 需要「素材就位后再做一次」的地方（例如面板重排）用它挂回调 */
  function artThen(key, fn) {
    if (ART[key]) { try { fn(ART[key]); } catch (e) { } return; }
    (ART_READY[key] = ART_READY[key] || []).push(fn);
    if (!(key in ART)) loadArt(key, 0);
  }
  var ART_TRIES = 3;
  /** 载入并合成一张官方图集。attempt 用于重试：资源偶发加载失败（并发抢连接 / 缓存半途）
      时换一个带 query 的 URL 重来 —— 失败**不 flush**，等成功或彻底失败再统一交给等待者。 */
  function loadArt(key, attempt) {
    attempt = attempt || 0;
    ART[key] = null;                                  // 占位：避免重复发起
    var base = ART_SRC + ART_FILES[key];
    var bust = attempt ? ('?r=' + attempt) : '';
    var col = new Image(), alp = new Image(), n = 0, bad = false;
    function step() {
      if (++n < 2) return;
      var url = '';
      if (!bad) {
        try {
          var w = col.naturalWidth || col.width, h = col.naturalHeight || col.height;
          if (w > 0 && h > 0) {
            var c1 = doc.createElement('canvas'); c1.width = w; c1.height = h;
            var g1 = c1.getContext('2d', { willReadFrequently: true });
            g1.drawImage(col, 0, 0);
            var d1 = g1.getImageData(0, 0, w, h);
            var c2 = doc.createElement('canvas'); c2.width = w; c2.height = h;
            var g2 = c2.getContext('2d', { willReadFrequently: true });
            g2.drawImage(alp, 0, 0);
            var d2 = g2.getImageData(0, 0, w, h).data;
            var p1 = d1.data;
            for (var i = 0; i < p1.length; i += 4) p1[i + 3] = d2[i];   // 官方 alpha = #0a 的灰度亮度
            g1.putImageData(d1, 0, 0);
            url = c1.toDataURL('image/png');
          }
        } catch (e) { url = ''; }                     // 读像素失败（跨域等）→ 退回纯 CSS 底色
      }
      /* 偶发失败（战斗开场同时抢几十个资源，单张图被中断）→ 换个 URL 重来。
         重试期间**不 flush**，否则排队中的元素会被提前标成 failed 而永远拿不到图。 */
      if (!url && attempt + 1 < ART_TRIES) {
        setTimeout(function () { loadArt(key, attempt + 1); }, 250 + attempt * 400);
        return;
      }
      ART[key] = url;
      flushArt(key);
    }
    col.onload = step; alp.onload = step;
    col.onerror = function () { bad = true; step(); };
    alp.onerror = function () { bad = true; step(); };
    /* 文件名里的 # 必须转义成 %23，否则会被浏览器当成 URL 片段 */
    col.src = base + '%230.png' + bust;
    alp.src = base + '%230a.png' + bust;
  }
  var FORCE_HUD = qs('lanhud');                  // ?lanhud=1 常显 / ?lanhud=reconnecting 直接摆出该状态（截图用）
  var DEMO = (FORCE_HUD && FORCE_HUD !== '1') ? FORCE_HUD : null;
  var route = function () { try { return w.Router.current(); } catch (e) { return ''; } };
  var inBattle = function () { var r = route(); return r === 'battle'; };

  /* 样式自带（不往 css/*.css 里加，避免和别的线冲突）。
     第 101 轮 · W4 追加：战斗 HUD 里的表情按钮 / 表情面板 / 表情气泡 / 局内聊天条。
     这些坐标全部按 1920×1080 设计稿下笔 —— 容器挂在 .hud 里，会跟着 #stage 一起等比缩放。 */
  function injectStyle() {
    if (doc.getElementById('lan-style-101')) return;
    var st = doc.createElement('style');
    st.id = 'lan-style-101';
    st.textContent = [
      /* ================= 战斗 HUD：本层容器（挂在 .hud 里，末尾追加 → 画在 HUD 其它件之上） =============
         层级说明：.hud 自身 z-index:10，暂停/任务卡/休整这些大遮罩在 .hud 内部有 34~46 的 z-index，
         仍然盖得住本层（本层 z-index:12 只是个局部层）。
         pointer-events：battle.css 里有 `.hud>*{pointer-events:auto}`（特异性 0,1,1），
         所以必须用 `.hud>.lan-bhud`（0,2,0）把它压回 none，否则整块 HUD 会被这层透明壳挡住点击。
         第 104 轮 · W5：表情相关的**全部样式**（交流按钮 / 分页面板 / 页码点 / 锁 / 气泡 / 非战斗浮条）
         已移到 css/endfield.css 末尾那段明确标注的「表情系统」小节 —— 本文件不再重复定义，
         否则同一批选择器两处定义、后注入的本表永远压过 endfield.css，改了 css 却看不到效果。 */
      '.hud>.lan-bhud{position:absolute;inset:0;pointer-events:none;z-index:12;font-family:inherit}',
      '.lan-bhud>*{pointer-events:auto}',
      /* 官方图集万一彻底拿不到（连重试都失败）：聊天按钮也要有兜底底色，功能不因为一张图挂掉 */
      '.lan-chatbtn[data-lan-art="failed"]{background:rgba(18,22,28,.88);border:1px solid rgba(150,180,220,.45);border-radius:22px}',

      /* ================= 战斗 HUD：局内聊天条（第 101 轮 · W4） ===================
         收起时只有「聊天」按钮（官方 chat_bubble_light 230×89 → 115×44），
         展开时同一行右侧长出输入框、消息流长在**上方**（bottom 固定 + 高度自适应 → 只往上长），
         因此任何时候都压不到手牌（bottom:0 height:212）与费用（right:38 bottom:212）。
         水平位置 x540..940 在干员技能面板（left:0 width:520）右侧，两者也不重叠。 */
      '.lan-chat{position:absolute;left:540px;bottom:240px;width:400px;display:flex;flex-direction:column;gap:6px;pointer-events:auto}',
      '.lan-chatrow{display:flex;align-items:center;gap:8px;height:44px}',
      '.lan-chatbtn{flex:0 0 auto;border:0;padding:0;margin:0;background-color:transparent;background-repeat:no-repeat;cursor:pointer;',
      'display:flex;align-items:center;justify-content:center;gap:5px;font-family:inherit;font-size:15px;',
      'color:#eaf1fb;text-shadow:0 1px 4px #000}',
      '.lan-chatbtn:hover{filter:brightness(1.25)}',
      '.lan-chatbtn u{text-decoration:none;display:inline-block;min-width:18px;padding:0 4px;border-radius:9px;',
      'background:#e6004c;color:#fff;font-size:12px;line-height:15px;text-shadow:none}',
      '.lan-chatinput{flex:1 1 auto;min-width:0;height:32px;box-sizing:border-box;background:rgba(8,10,14,.86);color:#eef3fb;',
      'border:1px solid rgba(150,180,220,.34);border-radius:4px;padding:0 10px;font:14px/30px inherit;outline:none}',
      '.lan-chatinput:focus{border-color:rgba(120,180,255,.85)}',
      '.lan-chatsend{flex:0 0 auto;height:32px;padding:0 12px;border:1px solid rgba(150,180,220,.4);border-radius:4px;',
      'background:rgba(28,34,44,.9);color:#eaf1fb;font:14px inherit;cursor:pointer}',
      '.lan-chatsend:hover{background:rgba(46,58,74,.95)}',
      '.lan-chatlog{display:none;height:170px;overflow-y:auto;box-sizing:border-box;padding:8px 10px;border-radius:6px;',
      'background:rgba(6,8,12,.92);border:1px solid rgba(150,180,220,.28);color:#dbe3ee;font-size:14px;line-height:1.6;',
      'box-shadow:0 6px 20px rgba(0,0,0,.5)}',
      '.lan-chat.on .lan-chatlog{display:block}',
      '.lan-chat:not(.on) .lan-chatinput,.lan-chat:not(.on) .lan-chatsend{display:none}',
      '.lan-cline{white-space:pre-wrap;word-break:break-word}',
      '.lan-cline .lan-cw{color:#8fb6ff;font-weight:700;margin-right:4px}',
      '.lan-cline.sys{color:#8fd8bd}',
      '.lan-cline.mine .lan-cw{color:#ffd76a}',
      '.lan-cline.err{color:#ff9a9a}',
      '.lan-chatpeek{position:absolute;left:0;bottom:50px;max-width:400px;padding:5px 10px;border-radius:5px;',
      'background:rgba(8,10,14,.88);border:1px solid rgba(150,180,220,.3);color:#dfe7f2;font-size:13px;',
      'opacity:0;transition:opacity .2s ease;pointer-events:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.lan-chatpeek.on{opacity:1}',
      '.lan-chat[data-lan="0"] .lan-chatbtn{opacity:.72}'
    ].join('\n');
    (doc.head || doc.documentElement).appendChild(st);
  }
  function el(tag, cls, text) {
    var d = doc.createElement(tag);
    if (cls) d.className = cls;
    if (text !== undefined && text !== null) d.textContent = text;
    return d;
  }
  /** 一个官方表情图（<img>）：draggable=false + aria-hidden —— 无障碍名称留在外层按钮 / 气泡上，
      图本身不该被读出第二遍，也不该能被拖成一张系统图片。图 404 时给外层挂 is-noart，由 CSS 退回文字。 */
  function emoteArt(src, cls) {
    var box = el('span', cls || 'lan-eart-box');
    var im = doc.createElement('img');
    im.className = 'lan-eart';
    im.alt = '';
    im.draggable = false;
    im.setAttribute('aria-hidden', 'true');
    im.src = src;
    im.onerror = function () { box.classList.add('is-noart'); };
    box.appendChild(im);
    return box;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function human(code) { return LAN.errText ? LAN.errText(code) : (code || '联机出错'); }

  /* ==========================================================================
     一、连接状态横幅（connBanner.js 的四态）
     ========================================================================== */
  var banner = null, bDot = null, bText = null, bSub = null, bAct = null, bActRun = null;

  function buildBanner() {
    banner = el('div', 'lan-banner');
    banner.setAttribute('role', 'status');
    banner.id = 'lan-banner';
    bDot = el('span', 'lan-dot');
    bText = el('span', 'lan-text');
    bSub = el('span', 'lan-sub');
    bAct = el('button', 'lan-act');
    bAct.type = 'button';
    bAct.onclick = function () { if (bActRun) bActRun(); };
    banner.appendChild(bDot); banner.appendChild(bText); banner.appendChild(bSub); banner.appendChild(bAct);
    banner.style.display = 'none';
    doc.body.appendChild(banner);
  }

  /** 当前该显示什么（纯函数，方便自测直接断言） */
  function bannerModel() {
    var c = LAN.conn;
    if (DEMO) return demoModel(DEMO);
    var pend = LAN.pendingResume;
    if (pend && c.status !== 'reconnecting') {
      return { show: true, kind: 'resume', text: '发现未结束的对局：房间 ' + pend.code,
        sub: '（' + (pend.role === 'host' ? '房主' : '协作者') + '）', act: '恢复对局',
        run: function () { LAN.resumeNow(); } };
    }
    if (c.status === 'reconnecting') {
      var secs = Math.max(0, Math.ceil((c.retryAt - Date.now()) / 1000));
      return { show: true, kind: 'reconnecting', text: '与服务器的连接已中断，正在重连',
        sub: '第 ' + c.attempts + ' 次 · ' + secs + 's', act: '立即重连', run: function () { LAN.retryNow(); } };
    }
    if (c.status === 'closed') {
      var ver = c.lastErrCode === 'VERSION';
      return { show: true, kind: 'closed', text: ver ? '联机协议版本不一致' : '连接已断开',
        sub: c.lastError ? String(c.lastError).slice(0, 46) : '',
        act: ver ? '刷新页面' : '重新连接',
        run: ver ? function () { w.location.reload(); } : function () { LAN.retryNow(); } };
    }
    if (c.status === 'connecting') {
      return { show: true, kind: 'connecting', text: '正在连接服务器…', sub: c.url || '', act: '', run: null };
    }
    if (c.status === 'online') {
      /* 已连接：正常情况下不打扰；只有「正在同步对局状态」时才显示 */
      var r = LAN.ST.resumed && LAN.ST.presence && Date.now() - (LAN.ST.resumeAt || 0) < 4000;
      if (FORCE_HUD) return demoModel('online');
      return { show: !!r, kind: 'online', text: '已连接服务器 · 正在同步对局状态…', sub: '协议 v' + (c.proto || '?'), act: '', run: null };
    }
    if (FORCE_HUD) return demoModel('connecting');
    return { show: false };
  }
  function demoModel(kind) {
    var map = {
      connecting: { text: '正在连接服务器…', sub: 'ws://192.168.1.100:8899/' },
      online: { text: '已连接服务器', sub: '协议 v4 · 延迟 18ms · 房间 704388' },
      reconnecting: { text: '与服务器的连接已中断，正在重连', sub: '第 2 次 · 3s' },
      closed: { text: '连接已断开', sub: '重连失败：已尝试 8 次' }
    };
    var m = map[kind] || map.connecting;
    return { show: true, kind: kind, text: m.text, sub: m.sub,
      act: kind === 'online' ? '' : (kind === 'closed' ? '重新连接' : '立即重连'),
      run: function () { LAN.retryNow(); } };   // 原来两个分支完全相同（死三元）
  }

  function paintBanner() {
    if (!banner) return;
    var m = bannerModel();
    if (!m.show) { banner.style.display = 'none'; return; }
    banner.style.display = '';
    banner.className = 'lan-banner lan-banner--' + m.kind + (inBattle() ? ' lan-banner--battle' : '');
    bText.textContent = m.text;
    bSub.textContent = m.sub || '';
    bSub.style.display = m.sub ? '' : 'none';
    bAct.textContent = m.act || '';
    bAct.style.display = m.act ? '' : 'none';
    bActRun = m.run;
  }

  /* ==========================================================================
     二、常驻状态条（房间号 + 身份 + 延迟 + 对端在线）
     ========================================================================== */
  var chip = null, cDot = null, cText = null, cPing = null;

  function buildChip() {
    chip = el('div', 'lan-chip');
    chip.id = 'lan-chip';
    chip.title = '点击打开联机面板';
    cDot = el('span', 'lan-dot');
    cText = el('b', 'lan-chip-t');
    cPing = el('em', 'lan-chip-p');
    chip.appendChild(cDot); chip.appendChild(cText); chip.appendChild(cPing);
    chip.onclick = function () { LANUI.openPanel(); };
    chip.style.display = 'none';
    doc.body.appendChild(chip);
  }

  function paintChip() {
    if (!chip) return;
    var c = LAN.conn;
    var r = route();
    var show = (LAN.active && r !== 'room') || (FORCE_HUD && (c.status === 'online' || LAN.active));
    if (!show) { chip.style.display = 'none'; return; }
    chip.style.display = '';
    var ps = LAN.peerState;
    chip.className = 'lan-chip' + (ps === 'online' ? ' is-on' : ps === 'offline' ? ' is-warn' : ' is-idle')
      + (LAN.ST.desync ? ' is-bad' : '');
    cText.textContent = (LAN.isHost ? '房主 A' : '协作者 B') + ' · ' + LAN.ST.code;
    cPing.textContent = (LAN.ping() > 0 ? LAN.ping() + 'ms' : '--ms') +
      (ps === 'online' ? ' · 对端在线' : ps === 'offline' ? ' · 对端掉线' : ' · 等待对端');
  }

  /* ==========================================================================
     二·五、表情互动（第 104 轮 · W5 重做，机制对齐参考项目 Stronghold-Protocol）
     --------------------------------------------------------------------------
     链路（与参考项目一致）：面板点一下 → CR.lan.emote(id, grp) → 控制帧 emote{id,grp}
     → 服务器**白名单核对**（不在表里 = BAD_MSG 'unknown emote'）+ 官方 1 秒冷却 + 令牌桶
     → 广播 {t:'emote',side,id,grp,name,at} 给房内所有人（**发送方也收到回执**）。
     因此两端都只在「收到广播」时渲染：不会自己那条显示两遍，也不会出现
     「本地先画出来、服务端其实拒了」的假象（参考项目 gameActions.js 也是 quiet 发送、等广播）。
     单机 / 对端离线（CR.lan 不活跃）：**一个网络帧都不发**，只在本机演示一次并说明是单机；
     所有函数对 LAN 的内部状态只读，缺接口时按 false 处理，绝不抛异常。
     ========================================================================== */
  var LAST_EMOTE = null;
  var EMOTE_KEEP = 20;                 // 参考项目 main.js 的 EMOTE_KEEP：只留最近 20 条
  var EMOTE_LOG = [];                  // {seq, side, id, grp, name, mine, at}
  var EMOTE_SEQ = 0;
  var lastSentAt = -Infinity;          // 与参考项目同名的模块级发送时刻（面板重建也保得住冷却）

  /** 冷却还剩多少毫秒（客户端这一道；服务端另有一道，被拒会回 RATE） */
  function emoteCooling() { return cooldownLeft(lastSentAt, Date.now()) > 0; }

  /** 一条表情进日志；返回它（含自增 seq，供气泡按 seq 换新） */
  function pushEmoteLog(r) {
    r.seq = ++EMOTE_SEQ;
    EMOTE_LOG.push(r);
    while (EMOTE_LOG.length > EMOTE_KEEP) EMOTE_LOG.shift();
    return r;
  }
  /** 参考项目 activeBubbles()：每个发送方只留**最新**那条还活着的表情（map: side → 记录） */
  function activeBubbles(t, ttl) {
    var life = ttl == null ? EMOTE_BUBBLE_MS : ttl, out = {};
    for (var i = 0; i < EMOTE_LOG.length; i++) {
      var e = EMOTE_LOG[i];
      if (!(t - e.at < life) || e.at > t + 1000) continue;
      var cur = out[e.side];
      if (!cur || cur.seq < e.seq) out[e.side] = e;
    }
    return out;
  }

  /* ---- 非战斗界面（房间 / 备赛）：右下角浮条，同一套分页面板 ---- */
  var ebar = null, barPage = null;
  function buildEmoteBar() {
    ebar = el('div', 'lan-ebar');
    ebar.id = 'lan-ebar';
    ebar.setAttribute('aria-label', '表情面板');
    barPage = buildPager('bar', sendEmote);
    ebar.appendChild(barPage.root);
    ebar.style.display = 'none';
    doc.body.appendChild(ebar);
  }
  /** 浮条只在「非战斗 + 联机在线」时出现（战斗里用 HUD 面板，避免两个表情入口叠在一起） */
  function paintEmoteBar() {
    if (!ebar) return;
    ebar.style.display = (LAN.active && LAN.conn.status === 'online' && !inBattle()) ? '' : 'none';
    /* 局内 / 局外的可用范围不同（官方：局内仅 3 个）→ 每次刷新按当前场景重算锁定态 */
    if (barPage && ebar.style.display !== 'none') barPage.sync();
  }

  /** 发一个表情。单机 → 不发网络帧，只在本机演示一次（并诚实标注是单机）。
      参数 id 收**官方 id**（面板按钮上的就是它），上线时换成 e.wire（≤16 字符的现有线上 id 体系）。 */
  function sendEmote(id, btn) {
    var e = emoteOf(id);
    if (e.unknown) return false;
    /* 官方：局内互动仅可使用【合作愉快】【谢谢】【对不起】—— 其余在局内被锁住（lock_btn） */
    if (inBattle() && !IN_BATTLE_OK[e.id]) { w.K.toast('官方规则：局内只能发「合作愉快 / 谢谢 / 对不起」', 2600); return false; }
    /* 战斗外唯一会锁住的情况：这条的线上 id 还没进服务器白名单（见文件头「线上 id」那段）。
       与其让你点了没有任何反应，不如直接说清楚缺什么。 */
    if (!e.unknown && !wireLive(e.wire)) {
      w.K.toast('这条官方表情的线上 id「' + e.wire + '」还没进服务器白名单（server.js 归另一条线扩表）', 3000);
      return false;
    }
    var now = Date.now();
    if (cooldownLeft(lastSentAt, now) > 0) { w.K.toast('表情冷却中（官方 1 秒）', 1600); return false; }
    if (LAN.active) {
      if (!LAN.emote || !LAN.emote(e.wire, e.grp)) { w.K.toast('表情没发出去：不在房间里，或发得太快', 2200); return false; }
      lastSentAt = now;
      rememberGroup(e.themeId);
      if (eOpen) eOpen.classList.add('is-cooling');
      setTimeout(function () { if (eOpen && !emoteCooling()) eOpen.classList.remove('is-cooling'); }, EMOTE_CD_MS + 30);
      if (btn) { btn.classList.add('off'); setTimeout(function () { btn.classList.remove('off'); }, 300); }
      playSfx(false);                              // 参考项目：发送也有音效（gameActions 'g.emote' → sfx 'emote'）
      toggleEmotePanel(false);                     // 参考项目：发送后关闭面板
      if (barPage) barPage.sync();
      paintEmoteLive();
      return true;
    }
    /* 单机：本机演示一次，不发任何网络帧 */
    lastSentAt = now;
    showEmote({ id: e.wire, grp: e.grp, side: LAN.side || 'A', name: '本机', mine: true, at: now });
    w.K.toast('单机模式：表情只在联机对局里发给协作者', 2600);
    return false;
  }

  /** 对端表情提示音（参考项目 game.js：队友的表情放 sfx('emote')，自己那条不放）。
      本项目没有 emote 音效样本，用官方 UI 弹窗样本（sfx.js 的 'click' → b_ui_popup.wav）代替。 */
  function playSfx(mine) {
    try { if (!mine && w.SFX && w.SFX.play) w.SFX.play('click'); } catch (e) { }
  }

  /** 收到一条表情（含自己的回执）→ 进日志；战斗里按「发送方阵营」贴左右边，其它界面用浮泡 */
  function showEmote(m) {
    if (!m) return null;
    /* m.id 是**线上 id**（服务器原样回发），emoteOf 同时认官方 id 与线上 id → 拿回图片与套组 */
    var e = emoteOf(m.id);
    var side = m.side === 'B' ? 'B' : 'A';
    var who = m.name || (LAN.nameOf ? LAN.nameOf(side) : '') || (side === 'A' ? '房主' : '协作者');
    /* 收到就说明服务器认这个 id（自己的回执也算）→ 把它记成「已开放」，面板下次刷新自动解锁。
       服务器白名单扩表后，这一条就是自愈路径：不用改任何常量。 */
    if (!e.unknown && markWireLive(e.wire)) paintEmoteLive();
    LAST_EMOTE = pushEmoteLog({ id: e.id, wire: e.wire, art: e.art, label: e.label,
      grp: e.themeId || m.grp || '', side: side, name: who, mine: !!m.mine, at: m.at || Date.now(), unknown: !!e.unknown });
    if (LAST_EMOTE.grp) rememberGroup(LAST_EMOTE.grp);
    if (!LAST_EMOTE.mine) playSfx(false);
    if (battleMounted()) showBattleBubble(LAST_EMOTE);
    else showFloatBubble(LAST_EMOTE);
    return LAST_EMOTE;
  }

  var ebub = null, ebubT = 0;
  function showFloatBubble(r) {
    if (!ebub) { ebub = el('div', 'lan-emote'); ebub.id = 'lan-emote'; doc.body.appendChild(ebub); }
    clear(ebub);
    ebub.appendChild(el('span', 'le-w', (r.side === 'B' ? 'B 位' : 'A 位') + ' · ' + r.name + (r.mine ? '（你）' : '')));
    /* 官方表情是纯图片。不认识的 id（旧版本对端）才退回一行文字，别留一个空白气泡。 */
    if (r.art) ebub.appendChild(emoteArt(r.art, 'le-art'));
    else ebub.appendChild(el('span', 'le-t', r.label || '（未知表情）'));
    ebub.style.right = '14px'; ebub.style.bottom = '104px';
    ebub.classList.add('on');
    clearTimeout(ebubT);
    ebubT = setTimeout(function () { if (ebub) ebub.classList.remove('on'); }, EMOTE_BUBBLE_MS - 200);
  }

  /* ==========================================================================
     二·六、战斗 HUD 层：表情面板 + 表情气泡 + 局内聊天条
     --------------------------------------------------------------------------
     容器 .lan-bhud 追加在战斗 HUD 的 .hud **末尾**，于是：
       · 跟着 #stage 的 1920×1080 等比缩放一起走（挂在 body 上的浮条不会缩放）；
       · 画在 HUD 其它元件之上，但仍在暂停 / 任务卡 / 休整这些大遮罩（z-index 34~46）之下。
     HUD 每次重建（BHUD.build 会 clear 宿主）都会把本层一起清掉，所以 500ms 的 paint()
     里会重新挂一次 —— 只做「父节点不对就 appendChild」，绝不重建 DOM（否则输入框会被打断）。
     ========================================================================== */
  var bhud = null, eOpen = null, ePanel = null;
  var panelPage = null;            // 战斗 HUD 里的分页面板
  /* 官方给了**两张**气泡图（popup_self 尾巴朝右下 / popup_other 尾巴朝左下），说明两边可以同时在场上：
     所以这里也是两个独立节点（me = 我的 / you = 对端的），各自由「发送方阵营」决定贴左（A）还是贴右（B），
     互不顶掉；底板按阵营选，两端的尾巴才都朝屏幕中心。 */
  var eBub = { me: null, you: null };
  var chatWrap = null, chatLog = null, chatInput = null, chatBtn = null, chatSend = null, chatBadge = null, chatPeek = null, peekT = 0;

  function battleMounted() { return !!(bhud && doc.contains(bhud)); }
  /** 自测用：某个气泡当前的样子（含 seq / 阵营 / 残留透明度） */
  function bubbleInfo(k) {
    var b = eBub && eBub[k];
    if (!b) return null;
    var cs = null;
    try { cs = w.getComputedStyle(b); } catch (e) { }
    var im = b.querySelector('img.lan-eart');
    return {
      side: b.getAttribute('data-side'), seq: b.getAttribute('data-seq') || '',
      on: b.classList.contains('on'), visible: !!cs && cs.display !== 'none' && cs.visibility !== 'hidden',
      opacity: cs ? Number(cs.opacity) : null,
      text: b.textContent || '', who: b.getAttribute('data-who') || '',
      /* 第 105 轮：气泡里是官方表情**图**（src 供探针断言），文字只剩阵营/昵称那一行 */
      src: im ? im.getAttribute('src') : '', img: !!im && !!im.complete && im.naturalWidth > 0
    };
  }

  function buildBattleUi() {
    bhud = el('div', 'lan-bhud');
    bhud.id = 'lan-bhud';
    bhud.setAttribute('aria-label', '联机表情与聊天');

    /* ---------- 表情：官方「交流」按钮 + 分页面板（官方 expand_bg / item_bg / lock_btn / 页码点） ----------
       官方 prefab multiv3_emoticon_panel_battle 的结构就是「面板 + scroll_pager（viewport/content）
       + dot_content（页码点）+ theme_item（套组）」—— 与参考项目 EmoteWheel 的「一页一套组 + 页码点」
       完全同构，所以这里照参考项目做：3 列网格、一套组一页、页码点 + ‹ › + 滑动/滚轮/方向键换页。 */
    eOpen = el('button', 'lan-eopen');
    eOpen.id = 'lan-eopen';
    eOpen.type = 'button';
    eOpen.title = '交流 · 表情（联机时发给房内所有人）';
    eOpen.setAttribute('aria-label', '交流');
    eOpen.setAttribute('aria-expanded', 'false');
    eOpen.setAttribute('aria-haspopup', 'dialog');
    eOpen.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); toggleEmotePanel(); };
    /* 官方给了两片：btn_bg（浅色空底板）+ btn_dots（深色三点图标）。
       旧代码用的是 btn_battle（底板里已经烤进了三点），再叠一个 btn_dots 子节点 → 三点画了两遍。
       这里按官方的拆法用：底板 btn_bg + 图标 btn_dots。 */
    artOf(eOpen, 'emoticon', RECT.eBtnBg, 112, 64);
    var dots = el('i', 'lan-edots');
    dots.id = 'lan-edots';
    artOf(dots, 'emoticon', RECT.eDots, 30, 20);
    eOpen.appendChild(dots);
    bhud.appendChild(eOpen);

    ePanel = el('div', 'lan-epanel');
    ePanel.id = 'lan-epanel';
    ePanel.setAttribute('role', 'dialog');
    ePanel.setAttribute('aria-label', '交流 · 表情');
    /* 官方面板底板 expand_bg 是 173×184（≈1:0.94）——按等比铺满 190×202，不再横向拉伸 */
    artOf(ePanel, 'emoticon', RECT.ePanel, 240, 255);
    panelPage = buildPager('hud', sendEmote);
    ePanel.appendChild(panelPage.root);
    bhud.appendChild(ePanel);

    /* ---------- 表情气泡（两个槽：me = 我的 / you = 对端的；位置按发送方阵营 A 贴左 / B 贴右） ---------- */
    ['me', 'you'].forEach(function (k) {
      var b = mkBubble(k, 'A');
      eBub[k] = b;
      bhud.appendChild(b);
    });

    /* ---------- 局内聊天 ---------- */
    chatWrap = el('div', 'lan-chat');
    chatWrap.id = 'lan-chat';
    chatLog = el('div', 'lan-chatlog');
    chatLog.id = 'lan-chatlog';
    chatLog.setAttribute('role', 'log');
    chatLog.setAttribute('aria-live', 'polite');
    var row = el('div', 'lan-chatrow');
    chatBtn = el('button', 'lan-chatbtn');
    chatBtn.id = 'lan-chatbtn';
    chatBtn.type = 'button';
    chatBtn.title = '局内聊天（回车发送，最多 200 字）';
    artOf(chatBtn, 'chat', RECT.cBubble, 115, 44);
    chatBtn.appendChild(el('span', null, '聊天'));
    chatBadge = el('u', null, '');
    chatBadge.style.display = 'none';
    chatBtn.appendChild(chatBadge);
    chatBtn.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); setChatOpen(!CHAT.open); };
    chatInput = el('input', 'lan-chatinput');
    chatInput.id = 'lan-chatinput';
    chatInput.type = 'text';
    chatInput.maxLength = 200;
    chatInput.placeholder = '回车发送 · 最多 200 字';
    chatInput.setAttribute('aria-label', '聊天输入');
    /* 回车发送 / Esc 收起；贴进来的多行文本立刻被压成单行（cleanText 与服务器同规则） */
    chatInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); doSendChat(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); setChatOpen(false); }
    });
    chatInput.addEventListener('input', function () {
      var c = cleanText(chatInput.value);
      if (c !== chatInput.value) chatInput.value = c;
    });
    chatSend = el('button', 'lan-chatsend', '发送');
    chatSend.id = 'lan-chatsend';
    chatSend.type = 'button';
    chatSend.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); doSendChat(); };
    row.appendChild(chatBtn); row.appendChild(chatInput); row.appendChild(chatSend);
    chatPeek = el('div', 'lan-chatpeek');
    chatPeek.id = 'lan-chatpeek';
    chatWrap.appendChild(chatLog);
    chatWrap.appendChild(row);
    chatWrap.appendChild(chatPeek);
    bhud.appendChild(chatWrap);
    renderChat();
  }

  /** 把战斗 HUD 层挂到 .hud 末尾（没有 .hud 就什么也不做）。返回是否在位。
      HUD 每次重建（BHUD.build 会 clear 宿主）都会把本层连气泡一起摘下来，所以
      **只在真的重新挂载时**把还在寿命内的气泡按原时间线摆回去（等价参考项目的 bubbleAge）。 */
  function mountBattle() {
    if (!bhud) buildBattleUi();
    var hud = doc.querySelector('.battleRoot .hud') || doc.querySelector('.hud');
    if (!hud) return false;
    if (bhud.parentNode !== hud) { hud.appendChild(bhud); paintBubbles(); }
    return true;
  }

  function toggleEmotePanel(force) {
    if (!ePanel) return false;
    var on = (force === undefined) ? !ePanel.classList.contains('on') : !!force;
    ePanel.classList.toggle('on', on);
    if (eOpen) {
      eOpen.classList.toggle('on', on);
      eOpen.setAttribute('aria-expanded', on ? 'true' : 'false');
    }
    /* 参考项目：面板重开时回到「上一次发的那一组」（localStorage） */
    if (on && panelPage) { panelPage.go(readGroup()); panelPage.sync(); }
    if (on) playSfx(true);       // 开面板也有声音反馈（参考项目发送 / 收表情都走 emote 音效）
    return on;
  }

  /* ==========================================================================
     二·六·一、分页面板（参考项目 ui/emotes.js 的 EmoteWheel 面板部分）
     --------------------------------------------------------------------------
     · 一套组一页（官方 multiv3_emoticon_panel_battle 的 scroll_pager + theme_item 同构）；
     · 3 列网格、页码点、‹ › 翻页、拖动 / 滑动（SWIPE_PX / DRAG_SLOP_PX）、
       滚轮（WHEEL_STEP_PX + WHEEL_GAP_MS，一次手势只翻一页）、← → 换页（在 mount 里统一接管）；
     · 每格 = 官方格子底板 + 官方表情图（assets/ui/emoticon/<dir>/<picId>.png）；文案只进 aria-label / title；
     · 局内（战斗里）官方只允许【合作愉快】【谢谢】【对不起】→ 其余格用官方 lock_btn 锁住；
     · 战斗外只有一种锁定：「线上 id 还没进服务器白名单」（is-pending，tooltip 说清是哪一条）；
     · 冷却中所有格 disabled（官方 chatCD = 1 秒）。
     ========================================================================== */
  function buildPager(where, onSend) {
    var root = el('div', 'lan-epager ' + (where === 'bar' ? 'is-bar' : 'is-hud'));
    root.setAttribute('data-where', where);
    var viewport = el('div', 'lan-eviewport');
    var navPrev = el('button', 'lan-enav is-prev');
    var navNext = el('button', 'lan-enav is-next');
    navPrev.type = 'button'; navNext.type = 'button';
    navPrev.setAttribute('aria-label', '上一组表情');
    navNext.setAttribute('aria-label', '下一组表情');
    navPrev.textContent = '‹'; navNext.textContent = '›';
    var dots = el('div', 'lan-ppdots');
    dots.setAttribute('role', 'tablist');
    dots.setAttribute('aria-label', '表情套组');
    var label = el('div', 'lan-eglabel');
    root.appendChild(viewport); root.appendChild(navPrev); root.appendChild(navNext);
    root.appendChild(dots); root.appendChild(label);

    var page = -1, pageEl = null, drag = null, swallow = 0, acc = { x: 0, t: -Infinity, spent: false };
    var api = { root: root, where: where, current: '', locked: false };

    var dotEls = EMOTE_THEMES.map(function (th, i) {
      var d = el('button', 'lan-ppdot');
      d.type = 'button';
      d.setAttribute('role', 'tab');
      d.setAttribute('aria-label', th.name + ' ' + (i + 1) + '/' + EMOTE_THEMES.length);
      d.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); api.go(i); };
      dots.appendChild(d);
      return d;
    });

    /** 一页 = 一个官方套组（6 格）。格子宽高与 CSS 网格一致（46×46），底板不拉伸、表情图 4px 内缩。 */
    function buildPage(th) {
      var pg = el('div', 'lan-epage');
      pg.setAttribute('data-group', th.id);
      pg.setAttribute('data-dir', th.dir);
      pg.setAttribute('role', 'group');
      pg.setAttribute('aria-label', th.name + '表情套组');
      th.emotes.forEach(function (e) {
        var b = el('button', 'lan-ebtn');
        b.type = 'button';
        b.setAttribute('data-emote', e.id);     // 官方 id（DOM 上的身份，探针与自测都用它）
        b.setAttribute('data-wire', e.wire);    // 真正上线的那个 id（≤16 字符）
        b.setAttribute('data-group', th.id);
        b.setAttribute('aria-label', e.label);  // 官方表情没有文字，label 只当无障碍名称
        /* 官方格子底板 actmultiv3_emoticon_item_bg_battle（165×167 → 46×46，和 CSS 网格同尺寸） */
        artOf(b, 'emoticon', RECT.eItem, 46, 46);
        b.appendChild(emoteArt(e.art, 'lan-eart-box'));
        /* 图万一拿不到（离线）：退回官方 label 那一行字，功能不因为一张图挂掉 */
        b.appendChild(el('b', 'lan-ebtn-txt', e.label));
        /* 官方锁按钮 actmultiv3_emoticon_lock_btn_battle：不可用的表情盖一把锁 */
        var lk = el('i', 'lan-elock');
        lk.setAttribute('aria-hidden', 'true');
        artOf(lk, 'emoticon', RECT.eLock, 34, 20);
        b.appendChild(lk);
        b.onclick = function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (swallow) return;
          onSend(e.id);                          // 交给 sendEmote：由它换成 e.wire 上线
        };
        pg.appendChild(b);
      });
      return pg;
    }

    function setX(x) {
      if (!pageEl) return;
      if (x) { pageEl.classList.add('is-dragging'); pageEl.style.transform = 'translateX(' + Math.round(x) + 'px)'; }
      else { pageEl.classList.remove('is-dragging'); pageEl.style.transform = ''; }
    }

    api.go = function (i) {
      var n = clampGroup(i);
      if (n === page && pageEl) return;
      var dir = n > page ? 1 : -1;
      page = n;
      if (pageEl && pageEl.parentNode) pageEl.parentNode.removeChild(pageEl);
      pageEl = buildPage(EMOTE_THEMES[page]);
      pageEl.classList.add(dir > 0 ? 'is-from-right' : 'is-from-left');
      viewport.appendChild(pageEl);
      /* 官方第 1、3 套组同名（都是「卫戍协议」），所以页码一起写出来，翻页时能分清 */
      label.textContent = EMOTE_THEMES[page].name + ' ' + (page + 1) + '/' + EMOTE_THEMES.length;
      dotEls.forEach(function (d, k) {
        d.classList.toggle('is-on', k === page);
        d.setAttribute('aria-selected', k === page ? 'true' : 'false');
      });
      navPrev.disabled = page <= 0;
      navNext.disabled = page >= EMOTE_THEMES.length - 1;
      api.current = EMOTE_THEMES[page].id;
      api.sync();
    };
    api.step = function (d) { api.go(page + d); };
    api.page = function () { return page; };
    api.goRead = function () { api.go(readGroup()); };
    /** 按当前场景（局内 / 局外）+ 冷却，重算每一格的锁定与禁用 */
    api.sync = function (cooling) {
      if (!pageEl) return;
      var c = (cooling == null) ? (cooldownLeft(lastSentAt, Date.now()) > 0) : !!cooling;
      var battle = inBattle();
      var cells = pageEl.querySelectorAll('.lan-ebtn');
      for (var i = 0; i < cells.length; i++) {
        var b = cells[i], e = emoteOf(b.getAttribute('data-emote'));
        var ruleLock = battle && !IN_BATTLE_OK[e.id];          // 官方的局内规则：只留 3 个
        var pending = !battle && !wireLive(e.wire);            // 服务器白名单还没覆盖这条线上 id
        var locked = ruleLock || pending;
        b.classList.toggle('is-locked', locked);
        b.classList.toggle('is-pending', pending);
        b.classList.toggle('is-cooling', c);
        b.disabled = locked || c;
        b.title = ruleLock ? (e.label + '（官方：局内互动仅可使用「合作愉快 / 谢谢 / 对不起」）')
          : pending ? (e.label + '（待开放：线上 id ' + e.wire + ' 还没进服务器白名单）')
            : (e.label + (LAN.active ? '（联机时发给房内所有人）' : '（单机：不会发给别人）'));
      }
      api.locked = battle;
    };

    navPrev.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); api.step(-1); };
    navNext.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); api.step(1); };

    /* ---- 拖动 / 滑动换页（参考项目：鼠标、触摸、笔都走 pointer 事件） ---- */
    viewport.addEventListener('pointerdown', function (ev) {
      if (ev.button != null && ev.button !== 0) return;
      drag = { id: ev.pointerId, x0: ev.clientX, moved: false };
      swallow = 0;
    });
    viewport.addEventListener('pointermove', function (ev) {
      if (!drag || drag.id !== ev.pointerId) return;
      if (ev.pointerType === 'mouse' && !(ev.buttons & 1)) { drag = null; setX(0); return; }
      var off = ev.clientX - drag.x0;
      if (!drag.moved && Math.abs(off) < DRAG_SLOP_PX) return;
      if (!drag.moved) { drag.moved = true; try { viewport.setPointerCapture(ev.pointerId); } catch (e) { } }
      var edge = (off > 0 && page === 0) || (off < 0 && page === EMOTE_THEMES.length - 1);
      setX(edge ? off / 3 : off);       // 首尾橡皮筋
    });
    function endDrag(ev, cancelled) {
      if (!drag || drag.id !== ev.pointerId) return;
      var d = drag;
      drag = null;
      if (!d.moved) return;
      swallow = 1;                       // 拖动结束后的那次 click 不算发送
      setTimeout(function () { swallow = 0; }, 0);
      setX(0);
      if (!cancelled) { var s = swipeStep(ev.clientX - d.x0); if (s) api.step(s); }
    }
    viewport.addEventListener('pointerup', function (ev) { endDrag(ev, false); });
    viewport.addEventListener('pointercancel', function (ev) { endDrag(ev, true); });
    /* ---- 滚轮换页：一次手势最多翻一页（参考项目 wheelStep / WHEEL_GAP_MS） ---- */
    viewport.addEventListener('wheel', function (ev) {
      var d = wheelDelta(ev, viewport.clientWidth || 300);
      if (!d) return;
      ev.preventDefault();
      var t = (w.performance && w.performance.now) ? w.performance.now() : Date.now();
      var s = wheelStep(acc, d, t);
      if (s) api.step(s);
    }, { passive: false });

    api.go(0);
    return api;
  }

  /** HUD 重建后把还活着的气泡按原时间线摆回去（参考项目把到达时刻 at 传下去的做法） */
  function paintBubbles() {
    if (!battleMounted()) return;
    var act = activeBubbles(Date.now());
    var mySide = LAN.side === 'B' ? 'B' : 'A';
    ['A', 'B'].forEach(function (s) {
      var e = act[s];
      var mine = (s === mySide);
      if (!e) {
        /* 这一侧的表情已经过期：把重建后残留的旧盒子摘掉（动画 forwards 已经让它透明，
           但留着一个死节点会让探针/无障碍读到「还有一条气泡」） */
        var dead = eBub[mine ? 'me' : 'you'];
        if (dead && dead.parentNode) dead.parentNode.removeChild(dead);
        eBub[mine ? 'me' : 'you'] = null;
        return;
      }
      e.mine = mine;
      showBattleBubble(e);
    });
  }

  /** 造一个空气泡节点（两个槽共用）。**每次收到表情都造新的** —— 等价参考项目「按 seq 重新挂载
      EmoteBubble」：CSS 动画挂在 .lan-ebub 这个盒子上，复用同一个盒子时动画不会重跑
      （上一次的 forwards 结束态会一直盖着），新盒子才会从头弹一次。 */
  function mkBubble(k, side) {
    var b = el('div', 'lan-ebub');
    b.id = 'lan-ebub-' + k;
    b.setAttribute('data-bub', k);
    b.setAttribute('data-side', side === 'B' ? 'B' : 'A');
    b.setAttribute('role', 'status');
    b.setAttribute('aria-live', 'polite');
    return b;
  }

  /** 战斗内表情气泡（参考项目 ui/emotes.js 的 EmoteBubble 呈现方式）：
      · 官方 popup 底板（178×171 → 134×129）按**发送方阵营**选：A 贴左用 popup_self（尾巴朝右下）、
        B 贴右用 popup_other（尾巴朝左下）—— 两端的尾巴都朝屏幕中心，不会甩出屏幕外；
      · 弹出 240ms（过冲回弹）→ 停留 EMOTE_BUBBLE_MS（3 秒）→ 最后 300ms 淡出缩小；
      · 每次收到都换一个新盒子（同一个槽位 me / you）→ 动画重弹一次；
        CSS 变量 --lan-ebub-age 让「挂载晚了」的气泡接着原时间线走，而不是重新弹一遍；
      · 盘面里是**官方表情图**（纯图片，参考项目 ui/emotes.js 的 EmoteBubble 同款），
        上面一行是发送者阵营徽标 A/B + 来源昵称（+「（你）」）——
        官方表情没有文字，所以气泡里也不再出现表情文案；只有不认识的 id 才退回一行占位文字。
      CSS 动画自带 forwards 结束态，所以不再用 setTimeout 收尾（参考项目同样靠 CSS 时间线）。 */
  function showBattleBubble(r) {
    var mine = !!r.mine;
    var k = mine ? 'me' : 'you';
    if (!bhud) return;
    var side = r.side === 'B' ? 'B' : 'A';
    var age = bubbleAge(r.at, Date.now());
    var old = eBub[k];
    var box = mkBubble(k, side);
    box.setAttribute('data-seq', String(r.seq || ''));
    box.setAttribute('data-who', (side === 'A' ? 'A 位' : 'B 位') + ' ' + (r.name || ''));
    artOf(box, 'emoticon', side === 'A' ? RECT.ePopMe : RECT.ePopYou, 134, 129);
    var inn = el('div', 'leb-in');
    var who = el('div', 'leb-who');
    who.appendChild(el('b', null, (side === 'A' ? 'A 位' : 'B 位')));            // 发送者阵营标识
    who.appendChild(el('span', null, (r.name || '协作者') + (mine ? '（你）' : ''))); // 来源昵称
    inn.appendChild(who);
    if (r.art) inn.appendChild(emoteArt(r.art, 'leb-art'));
    else inn.appendChild(el('div', 'leb-t', r.label || '（未知表情）'));
    box.appendChild(inn);
    box.style.setProperty('--lan-ebub-ttl', EMOTE_BUBBLE_MS + 'ms');
    box.style.setProperty('--lan-ebub-age', Math.round(age) + 'ms');
    box.classList.add('on');
    if (old && old.parentNode) old.parentNode.replaceChild(box, old);
    else bhud.appendChild(box);
    eBub[k] = box;
  }

  /** 500ms 循环里的轻量刷新：冷却态（按钮 + 所有格）与提示文案，不重建 DOM */
  /** 当前**可见**的那个分页面板：战斗里是 HUD 面板，战斗外是右下角浮条。
      探针 / 截图要走真实的那一个，不然在房间里调 emoteGo 会作用到还没挂载的战斗面板上。 */
  function activePager() {
    if (inBattle() && panelPage) return panelPage;
    if (ebar && ebar.style.display !== 'none' && barPage) return barPage;
    return panelPage || barPage || null;
  }

  /** js/core/kit.js 的弹窗是否正开着（它自己维护 CUR_MODAL，但没有对外暴露查询；
      关窗时会摘掉 #modal 的 .on，读这个类就够了，不去碰它的内部状态）。 */
  function modalOpen() {
    var m = doc.getElementById('modal');
    return !!(m && m.classList && m.classList.contains('on'));
  }

  function paintEmoteLive() {
    var cooling = cooldownLeft(lastSentAt, Date.now()) > 0 ||
      !!(LAN.emoteCooldownLeft && LAN.emoteCooldownLeft() > 0);
    if (eOpen) {
      eOpen.classList.toggle('is-cooling', cooling);
      eOpen.title = cooling ? '交流 · 表情（冷却中：官方 1 秒）'
        : (LAN.active ? '交流 · 表情（联机时发给房内所有人）' : '交流 · 表情（单机：不会发给别人）');
    }
    if (panelPage) panelPage.sync(cooling);
    if (barPage) barPage.sync(cooling);
  }

  /* ==========================================================================
     二·七、局内聊天
     --------------------------------------------------------------------------
     · 联机：CR.lan.chat(text) → 控制帧 chat{text} → 服务器清洗 + 限流后广播回房内所有人，
       所以界面**只在收到广播时**入流（自己那条也来自广播），两端看到的内容与顺序一致。
     · 单机：不发任何网络帧，只在本机聊天流入一条并注明「单机：未发送」。
     · 渲染一律 textContent（lan-cline 里的每一段都是独立文本节点），没有任何 innerHTML 拼接。
     ========================================================================== */
  var CHAT = { log: [], open: false, unread: 0, max: 120 };
  var CHAT_MAX = 200;
  function cleanText(t) {
    if (LAN.cleanChat) return LAN.cleanChat(t);
    return String(t == null ? '' : t)
      .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/^\s+|\s+$/g, '')
      .slice(0, CHAT_MAX);
  }
  function myTag() { return (LAN.side === 'B' ? 'B 位' : 'A 位'); }

  function chatPush(kind, who, text, side) {
    CHAT.log.push({ k: kind, who: who || '', t: String(text == null ? '' : text), side: side || '', at: Date.now() });
    while (CHAT.log.length > CHAT.max) CHAT.log.shift();
    if (kind === 'them' && !CHAT.open) { CHAT.unread++; peekChat(text, who); }
    renderChat();
  }
  function renderChat() {
    if (!chatLog) return;
    clear(chatLog);
    for (var i = 0; i < CHAT.log.length; i++) {
      var L = CHAT.log[i];
      var d = el('div', 'lan-cline' + (L.k === 'sys' ? ' sys' : '') + (L.k === 'mine' ? ' mine' : '') + (L.k === 'err' ? ' err' : ''));
      if (L.who) d.appendChild(el('span', 'lan-cw', L.who + '：'));
      d.appendChild(el('span', null, L.t));           // ← textContent，绝不拼 innerHTML（防 XSS）
      chatLog.appendChild(d);
    }
    chatLog.scrollTop = chatLog.scrollHeight;
    if (chatWrap) chatWrap.classList.toggle('on', !!CHAT.open);
    if (chatBadge) {
      chatBadge.textContent = CHAT.unread > 99 ? '99+' : String(CHAT.unread);
      chatBadge.style.display = CHAT.unread ? '' : 'none';
    }
  }
  function setChatOpen(v) {
    CHAT.open = !!v;
    if (CHAT.open) CHAT.unread = 0;
    renderChat();
    if (CHAT.open && chatInput) { try { chatInput.focus(); } catch (e) { } }
    return CHAT.open;
  }
  function peekChat(text, who) {
    if (!chatPeek) return;
    chatPeek.textContent = (who ? who + '：' : '') + text;
    chatPeek.classList.add('on');
    clearTimeout(peekT);
    peekT = setTimeout(function () { if (chatPeek) chatPeek.classList.remove('on'); }, 4200);
  }
  function doSendChat() {
    if (!chatInput) return false;
    var t = chatInput.value;
    chatInput.value = '';
    return chatSay(t);
  }
  /** 发一条聊天。联机走 chat{text}；单机不发帧，只在本机留一条并注明。 */
  function chatSay(raw) {
    var text = cleanText(raw);
    if (!text) return false;
    if (LAN.active) {
      if (LAN.chat && LAN.chat(text)) return true;      // 真正的显示等服务器广播回来
      w.K.toast('消息没发出去：连接已断开或发得太快', 2400);
      chatPush('err', '系统', '（这条消息没发出去：连接已断开或发送过快）');
      return false;
    }
    chatPush('mine', myTag() + ' 本机', text + '（单机：未发送）', LAN.side || 'A');
    w.K.toast('单机模式：聊天只在联机对局里发给协作者', 2400);
    return true;
  }
  /** 收到服务器广播的聊天（自己发的那条也走这里 → 端内只有一份，不会重复） */
  function onChatFrame(d) {
    if (!d || typeof d.text !== 'string') return null;
    var side = d.side === 'B' ? 'B' : 'A';
    var who = (side === 'B' ? 'B 位' : 'A 位') + ' ' + (d.name || (side === 'A' ? '房主' : '协作者'));
    chatPush(d.mine ? 'mine' : 'them', who + (d.mine ? '（你）' : ''), d.text, side);
    return { side: side, name: d.name || '', text: d.text, mine: !!d.mine };
  }
  /** 系统消息也进聊天流（对端加入 / 掉线 / 重连 / 房间关闭…） */
  function chatSys(text) { if (text) chatPush('sys', '系统', text); }
  function sysFromEvent(d) {
    var r = '';
    if (d.t === 'peerJoined') r = '协作者已加入房间';
    else if (d.t === 'peerRejoin') r = '协作者已重连';
    else if (d.t === 'peerLeft') r = d.grace ? '协作者掉线了，正在等待重连…' : (d.reason || '协作者已断开连接');
    else if (d.t === 'peerGone') r = (d.reason || '协作者席位已释放') + '，其阵营由 AI 接管';
    else if (d.t === 'resumed') r = '已重新连接到房间 ' + (d.code || '');
    else if (d.t === 'closed') r = '房间已关闭' + (d.reason ? '：' + d.reason : '');
    else if (d.t === 'kicked') r = '你已被请离房间';
    if (r) chatSys(r);
    return r;
  }

  /* ==========================================================================
     三、联机面板（房间号可复制 / 最近房间 / 房间列表 / 请离 / 离开）
     ========================================================================== */
  function statusLine() {
    var c = LAN.conn, S = LAN.ST;
    var box = el('div', 'lan-box');
    var ok = c.status === 'online';
    box.appendChild(el('div', 'lan-k', ok ? '● 已连接服务器' : (c.status === 'reconnecting' ? '◌ 重连中…' : '✕ 未连接服务器')));
    var rows = [
      ['服务器', c.url || '-'],
      ['协议', c.proto ? ('v' + c.proto + '（本页面 v' + LAN.PROTO + '）') : '未握手'],
      ['延迟', ok ? (LAN.ping() > 0 ? LAN.ping() + 'ms（最低 ' + (LAN.pingMin() || '-') + 'ms）' : '测量中…') : '-'],
      ['时钟偏移', ok ? ((c.clockOffset > 0 ? '+' : '') + c.clockOffset + 'ms') : '-']
    ];
    if (S.retrans || S.gaps || S.dupDropped) rows.push(['链路重传', '重传 ' + S.retrans + ' · 补帧 ' + S.gaps + ' · 丢弃重复 ' + S.dupDropped]);
    rows.forEach(function (kv) {
      var r = el('div', 'lan-row');
      r.appendChild(el('span', 'lan-rk', kv[0]));
      r.appendChild(el('span', 'lan-rv', String(kv[1])));
      box.appendChild(r);
    });
    if (c.lastError) box.appendChild(el('div', 'lan-err', c.lastError));
    if (S.lanIps && S.lanIps.length) {
      var hp = S.lanPort || (parseInt(w.location.port || '8899', 10));
      box.appendChild(el('div', 'lan-hint', '同一 Wi-Fi 下让协作者打开：' +
        S.lanIps.map(function (ip) { return 'http://' + ip + ':' + hp; }).join(' 或 ') + '（不是 127.0.0.1）'));
    }
    if (w.location.protocol === 'file:') {
      box.appendChild(el('div', 'lan-err', '当前是 file:// 直接打开，联机一定连不上：请双击「启动.bat」从它给出的 http 地址进入。'));
    }
    return box;
  }

  function recentBlock(onPick) {
    var list = LAN.recentRooms();
    if (!list.length) return null;
    var box = el('div', 'lan-box');
    box.appendChild(el('div', 'lan-k', '最近房间'));
    list.slice(0, 5).forEach(function (r) {
      var row = el('div', 'lan-row lan-recent');
      row.appendChild(el('span', 'lan-rk', r.code));
      row.appendChild(el('span', 'lan-rv', (r.role === 'host' ? '我开的' : '我加入的') + ' · ' + new Date(r.ts).toLocaleTimeString()));
      var b = el('button', 'lan-mini', '加入');
      b.type = 'button';
      b.onclick = function () { if (onPick) onPick(r.code); };
      row.appendChild(b);
      var cp = el('button', 'lan-mini', '复制');
      cp.type = 'button';
      cp.onclick = function () { copy(r.code); };
      row.appendChild(cp);
      box.appendChild(row);
    });
    return box;
  }

  function roomListBlock(onPick) {
    var box = el('div', 'lan-box');
    var head = el('div', 'lan-k');
    head.appendChild(el('span', null, '房间列表'));
    var rf = el('button', 'lan-mini', '刷新');
    rf.type = 'button';
    rf.onclick = function () { LAN.listRooms(); setTimeout(paint, 350); };
    head.appendChild(rf);
    box.appendChild(head);
    var list = LAN.roomList || [];
    if (!list.length) box.appendChild(el('div', 'lan-hint', '暂时没有公开的房间（点「刷新」再试）。'));
    list.forEach(function (r) {
      var row = el('div', 'lan-row');
      row.appendChild(el('span', 'lan-rk', r.code));
      row.appendChild(el('span', 'lan-rv', r.stageId + ' · ' + (r.host || '-') + ' · ' + r.count + '/' + r.capacity + (r.started ? ' · 已开赛' : '')));
      if (r.joinable && onPick) {
        var b = el('button', 'lan-mini', '加入');
        b.type = 'button';
        b.onclick = function () { onPick(r.code); };
        row.appendChild(b);
      }
      box.appendChild(row);
    });
    return box;
  }

  var panelMeta = null;   // { box, actions }
  var panelT = 0;

  function paint() {
    paintBanner();
    paintChip();
    paintEmoteBar();
    /* 战斗 HUD 重建（BHUD.build 会 clear 宿主）会把本层一起清掉 → 这里按需重新挂上。
       只判断父节点，不重建 DOM，所以正在输入的聊天框不会被 500ms 的循环打断。 */
    if (inBattle()) mountBattle();
    else if (ePanel && ePanel.classList.contains('on')) toggleEmotePanel(false);   // 离开战斗时收起表情面板
    paintChatLive();
    paintEmoteLive();      // 第 104 轮 · W5：冷却态 / 局内锁定态（只改属性，不重建 DOM）
  }
  /** 500ms 一次的轻量刷新：只改属性，不重建节点 */
  function paintChatLive() {
    if (chatWrap) chatWrap.setAttribute('data-lan', LAN.active ? '1' : '0');
    if (chatBtn) chatBtn.title = LAN.active
      ? '局内聊天（回车发送，最多 200 字）'
      : '局内聊天（单机：不会发给别人）';
  }
  /** 面板按需重绘（不放进 500ms 循环：否则输入框会被反复重建、还会请求风暴） */
  function paintPanelSoon(ms) {
    if (!panelMeta) return;
    if (panelT) return;
    panelT = setTimeout(function () {
      panelT = 0;
      if (!panelMeta || !panelMeta.box || !doc.body.contains(panelMeta.box)) return;
      var ae = doc.activeElement;
      if (ae && panelMeta.box.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
      paintPanel();
    }, ms || 300);
  }

  function paintPanel() {
    var box = panelMeta.box;
    clear(box);
    var S = LAN.ST;
    if (LAN.inRoom) {
      var s = LAN.state();
      var me = s && s.players ? s.players[LAN.side] : null;
      var peer = s && s.players ? s.players[LAN.peerSide] : null;
      var head = el('div', 'lan-box');
      head.appendChild(el('div', 'lan-k', '已进入房间 —— 你是' + (LAN.isHost ? '房主（A 位）' : '协作者（B 位）')));
      var codeRow = el('div', 'lan-coderow');
      codeRow.appendChild(el('span', 'lan-code', S.code));
      var cp = el('button', 'lan-btn', '复制房间号');
      cp.type = 'button'; cp.onclick = function () { copy(S.code); };
      codeRow.appendChild(cp);
      var cpUrl = el('button', 'lan-btn', '复制邀请链接');
      cpUrl.type = 'button';
      cpUrl.onclick = function () { copy(w.location.origin + w.location.pathname + '?code=' + S.code + '&lan=1'); };
      codeRow.appendChild(cpUrl);
      head.appendChild(codeRow);
      head.appendChild(el('div', 'lan-hint', '把房间号发给同一 Wi-Fi 下的协作者，让对方在「局域网联机 → 加入房间」里输入。'));
      box.appendChild(head);
      box.appendChild(statusLine());

      var tb = el('div', 'lan-box');
      tb.appendChild(el('div', 'lan-k', '席位'));
      [['我方', me, LAN.isHost ? '房主' : '协作者'], ['对端', peer, LAN.isHost ? '协作者' : '房主']].forEach(function (t) {
        var p = t[1];
        var row = el('div', 'lan-row');
        row.appendChild(el('span', 'lan-rk', t[0] + '（' + t[2] + '）'));
        row.appendChild(el('span', 'lan-rv', p ? (p.name + ' · ' + (p.ready ? '已准备' : '未准备') + (p.inPrep ? ' · 已在备赛' : '') + ' · 风格 ' + (p.style || '-')) : '—'));
        tb.appendChild(row);
      });
      var ps = LAN.peerState;
      var pRow = el('div', 'lan-row');
      pRow.appendChild(el('span', 'lan-rk', '对端连接'));
      pRow.appendChild(el('span', 'lan-rv ' + (ps === 'online' ? 'ok' : ps === 'offline' ? 'warn' : 'dim'),
        ps === 'online' ? '在线' : ps === 'offline' ? '已掉线（30 秒内可重连）' : '尚未加入'));
      tb.appendChild(pRow);
      var dRow = el('div', 'lan-row');
      dRow.appendChild(el('span', 'lan-rk', '同步摘要'));
      dRow.appendChild(el('span', 'lan-rv ' + (S.desync ? 'bad' : 'ok'),
        String(LAN.configDigest()) + (S.desync ? '（检测到 ' + S.desync + ' 次不同步）' : ' · 一致')));
      tb.appendChild(dRow);

      /* 第 97 轮 · W3：服务端权威的上场阵容（刷新 / 重连后原样回发，不再重抽） */
      function lineupText(l) { return (l && l.length) ? l.map(function (x) { return x.charId; }).join(' / ') : '未上报'; }
      var mineL = LAN.myLineup ? LAN.myLineup() : null;
      var peerL = LAN.peerLineup ? LAN.peerLineup() : null;
      var lMine = el('div', 'lan-row');
      lMine.appendChild(el('span', 'lan-rk', '我方阵容'));
      lMine.appendChild(el('span', 'lan-rv' + (mineL && mineL.length ? ' ok' : ' dim'), lineupText(mineL)));
      tb.appendChild(lMine);
      var lPeer = el('div', 'lan-row');
      lPeer.appendChild(el('span', 'lan-rk', '对端阵容'));
      lPeer.appendChild(el('span', 'lan-rv' + (peerL && peerL.length ? ' ok' : ' dim'), lineupText(peerL)));
      tb.appendChild(lPeer);
      /* 最近一份 host 快照的摘要（含本轮新增的敌人 / 装置条数） */
      var sm = LAN.snapMeta;
      var sRow = el('div', 'lan-row');
      sRow.appendChild(el('span', 'lan-rk', '最近快照'));
      sRow.appendChild(el('span', 'lan-rv' + (sm ? ' ok' : ' dim'),
        sm ? ('干员 ' + sm.ops + ' · 敌人 ' + sm.enemies + ' · 装置 ' + sm.devices + ' · tick ' + sm.tick)
           : '暂无（房主进战斗后每 5 秒留档一次）'));
      tb.appendChild(sRow);
      box.appendChild(tb);

      /* 交流（面板里也能发，浮条被挡住时用这里）：按官方 6 个套组分行，每行 6 张官方表情图。
         这里用的是**同一份目录**（EMOTE_THEMES）与**同一条发送路径**（sendEmote → wire id），
         所以面板里能发什么、这里就能发什么，不会出现两套口径。 */
      var eb = el('div', 'lan-box');
      eb.appendChild(el('div', 'lan-k', '交流 · 表情'));
      EMOTE_THEMES.forEach(function (th) {
        var row = el('div', 'lan-coderow');
        row.appendChild(el('span', 'lan-rk', th.name.replace('表情套组：', '')));
        th.emotes.forEach(function (e) {
          var b = el('button', 'lan-mini');
          b.type = 'button';
          b.setAttribute('data-emote', e.id);
          b.setAttribute('data-wire', e.wire);
          b.title = e.label;
          b.setAttribute('aria-label', e.label);
          b.appendChild(emoteArt(e.art, 'lan-mini-art'));
          if (!wireLive(e.wire)) b.classList.add('is-pending');   // 线上 id 还没进白名单 → 视觉上标出来
          b.onclick = function () { sendEmote(e.id, b); };
          row.appendChild(b);
        });
        eb.appendChild(row);
      });
      eb.appendChild(el('div', 'lan-hint',
        '官方冷却 1 秒；官方「促融共竞」局内互动仅可使用「合作愉快 / 谢谢 / 对不起」，其余 33 条是赛前用的。'
        + '房内所有人都会看到。带蓝点的表情，其线上 id 还没进服务器白名单（点它会明说）。'));
      box.appendChild(eb);

      var rt = recentBlock(function (code) { closePanel(); join(code); });
      if (rt) box.appendChild(rt);

      panelMeta.actions = function (btns) {
        if (LAN.isHost && peer) {
          btns.push({ label: '请离房间', kind: 'red', keep: true, onClick: function () { kickConfirm(peer); } });
        }
        btns.push({ label: '刷新状态', kind: 'ghost', keep: true, onClick: function () { LAN.refresh(); setTimeout(paintPanel, 200); } });
        btns.push({ label: '离开房间', kind: 'red', onClick: function () { LAN.leave(); w.K.toast('已离开联机房间'); } });
        btns.push({ label: '关闭', kind: 'primary' });
        return btns;
      };
      return;
    }

    box.appendChild(statusLine());
    var form = el('div', 'lan-box');
    var input = el('input', 'lan-input');
    input.placeholder = '输入房间号'; input.value = '';
    input.maxLength = 12;
    var joinBtn = el('button', 'lan-btn primary', '加入房间');
    joinBtn.type = 'button';
    joinBtn.onclick = function () { var c = (input.value || '').trim(); if (c.length < 4) { w.K.toast('房间号看起来不正确'); return; } closePanel(); join(c); };
    var createBtn = el('button', 'lan-btn', '创建房间');
    createBtn.type = 'button';
    createBtn.onclick = function () { closePanel(); create(); };
    var fr = el('div', 'lan-coderow');
    fr.appendChild(input); fr.appendChild(joinBtn); fr.appendChild(createBtn);
    form.appendChild(fr);
    var retry = el('button', 'lan-btn', '重试连接');
    retry.type = 'button';
    retry.onclick = function () { LAN.retryNow(); setTimeout(paintPanel, 600); };
    form.appendChild(retry);
    if (LAN.pendingResume) {
      var rr = LAN.pendingResume;
      var warn = el('div', 'lan-warn', '检测到未结束的对局（房间 ' + rr.code + '），但它可能还在另一个标签页里。若你已经关掉了那个窗口，点右边恢复。');
      var rb = el('button', 'lan-btn primary', '恢复房间 ' + rr.code);
      rb.type = 'button';
      rb.onclick = function () { closePanel(); LAN.resumeNow(); };
      warn.appendChild(rb);
      form.appendChild(warn);
    }
    box.appendChild(form);
    box.appendChild(roomListBlock(function (code) { closePanel(); join(code); }));
    var rt2 = recentBlock(function (code) { closePanel(); join(code); });
    if (rt2) box.appendChild(rt2);

    panelMeta.actions = function (btns) {
      btns.push({ label: '刷新房间列表', kind: 'ghost', keep: true, onClick: function () { LAN.listRooms(); setTimeout(paintPanel, 300); } });
      btns.push({ label: '关闭', kind: 'primary' });
      return btns;
    };
  }

  var panelBox = null;
  function closePanel() { if (panelBox) { try { panelBox.close(); } catch (e) { } panelBox = null; panelMeta = null; } }

  function openPanel() {
    closePanel();
    var box = el('div', 'lan-panel');
    panelMeta = { box: box, actions: null };
    paintPanel();
    if (!LAN.inRoom) LAN.listRooms();
    var btns = panelMeta.actions ? panelMeta.actions([]) : [{ label: '关闭', kind: 'primary' }];
    panelBox = w.K.modal({ title: '局域网联机', width: 760, body: box, buttons: btns });
    return panelBox;
  }

  function copy(t) { try { w.navigator.clipboard.writeText(t); } catch (e) { } w.K.toast('已复制：' + t); }

  function join(code) {
    w.K.toast('正在加入房间 ' + code + '…');
    LAN.joinRoom(code, {
      onError: function (m) {
        w.K.modal({ title: '加入失败', width: 620,
          body: el('div', 'lan-dialogmsg', m),
          buttons: [{ label: '好的', kind: 'primary' }] });
      }
    });
  }
  function create() {
    w.K.toast('正在创建房间…');
    LAN.createRoom({
      onError: function (m) {
        w.K.modal({ title: '创建失败', width: 660,
          body: el('div', 'lan-dialogmsg', m + '　请确认已运行「启动.bat」，并且当前页面就是从那台服务器打开的。'),
          buttons: [{ label: '好的', kind: 'primary' }] });
      }
    });
  }
  function kickConfirm(peer) {
    w.K.confirm('请离房间', '确定把「' + (peer.name || '协作者') + '」请离这个房间吗？对方会立刻断开，房间保留给你。', function () {
      if (LAN.kick(peer.id)) w.K.toast('已请离 ' + (peer.name || '协作者'));
    }, '请离');
  }

  /* ==========================================================================
     四、错误码 → 人话 的统一提示（除核心连接类错误外的交互失败）
     ========================================================================== */
  w.K.listen('lan', function (d) {
    if (!d) return;
    if (d.t === 'error' && d.code === 'VERSION') { /* net.js 已经弹了大窗 */ return; }
    if (d.t === 'error' && d.code && d.code !== 'RECONNECT' && d.code !== 'REFUSED' && d.code !== 'TIMEOUT') {
      /* net.js 已经 toast 过一次；这里只在横幅上留个印记，避免刷屏 */
      if (w.CR.lan.ST) w.CR.lan.ST.lastErrCode = d.code;
    }
    if (d.t === 'emote') { showEmote(d); return; }
    /* 第 101 轮 · W4：局内聊天；以及把已有的对端事件顺手写进聊天流（系统消息） */
    if (d.t === 'chat') { onChatFrame(d); return; }
    if (d.t === 'peerJoined' || d.t === 'peerRejoin' || d.t === 'peerLeft' || d.t === 'peerGone' ||
        d.t === 'resumed' || d.t === 'closed' || d.t === 'kicked') {
      try { sysFromEvent(d); } catch (eSys) { }
    }
    if (d.t === 'lineup' || d.t === 'snap') { paintPanelSoon(200); return; }
    if (d.t === 'closed' || d.t === 'kicked' || d.t === 'peerLeft' || d.t === 'peerGone' || d.t === 'peerRejoin' ||
        d.t === 'resumed' || d.t === 'conn' || d.t === 'replay' || d.t === 'desync' || d.t === 'resumeBlocked' ||
        d.t === 'state' || d.t === 'ready' || d.t === 'peerJoined' || d.t === 'rooms' || d.t === 'resuming') {
      paint();
      paintPanelSoon(250);
    }
  });

  /* ==========================================================================
     五、启动
     ========================================================================== */
  function mount() {
    if (!doc.body) { setTimeout(mount, 60); return; }
    if (doc.getElementById('lan-banner')) return;
    injectStyle();
    buildBanner();
    buildChip();
    buildEmoteBar();
    /* ==========================================================================
       五·一、关闭路径：表情面板 + 局内聊天（人工验收原话：「聊天选择框也关不掉」）
       --------------------------------------------------------------------------
       三条路都要能关，而且**只注册两个 document 级监听**（都在这里，mount 时一次），
       绝不随开合增删 —— 捕获阶段的监听一旦泄漏出去，就会一直吞掉别人的 Esc
       （js/core/kit.js 的弹窗当初就是这么坏的：注释见那边 modal() 里的「BUG（已修）」）。
       1) 再点一次触发键（表情/聊天各自的按钮）；
       2) 点面板外部（capture 阶段的 mousedown，避免被战斗操作先吃掉事件）；
       3) Esc（capture 阶段。kit.js 的弹窗也挂在 document 捕获阶段，所以：
          弹窗开着时我们**不接** Esc，让 kit 先关它；我们接了就在同一步 stopPropagation，
          不让 battle-screen 的窗口级 Esc（取消落位 / 暂停）再跟着执行一次）。
       焦点在输入控件里时一律不管（聊天输入框的 Esc / 回车由它自己处理）。 */
    doc.addEventListener('mousedown', function (ev) {
      try {
        var t = ev.target;
        if (ePanel && ePanel.classList.contains('on') && !ePanel.contains(t) && !(eOpen && eOpen.contains(t))) {
          toggleEmotePanel(false);
        }
        if (CHAT.open && chatWrap && !chatWrap.contains(t)) setChatOpen(false);
      } catch (e) { }
    }, true);
    doc.addEventListener('keydown', function (ev) {
      try {
        if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
        var t = ev.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        var open = !!(ePanel && ePanel.classList.contains('on'));
        if (ev.key === 'Escape') {
          if (modalOpen()) return;                       // 弹窗在上：Esc 归 kit.js，别抢
          if (open) { ev.preventDefault(); ev.stopPropagation(); toggleEmotePanel(false); return; }
          if (CHAT.open) { ev.preventDefault(); ev.stopPropagation(); setChatOpen(false); return; }
          return;                                        // 什么都没开：Esc 原样留给战斗（取消落位 / 暂停）
        }
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
          var pg = open ? panelPage : ((ebar && ebar.style.display !== 'none') ? barPage : null);
          if (!pg) return;
          ev.preventDefault();
          pg.step(ev.key === 'ArrowRight' ? 1 : -1);
        }
      } catch (e) { }
    }, true);
    paint();
    setInterval(paint, 500);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount);
  else mount();

  var LANUI = w.LANUI = {
    openPanel: openPanel,
    closePanel: closePanel,
    bannerText: function () { var m = bannerModel(); return m.show ? m.text : ''; },
    bannerKind: function () { var m = bannerModel(); return m.show ? m.kind : ''; },
    /** 截图 / 自测用：强制摆出某个横幅状态（不改真实连接） */
    demo: function (kind) { DEMO = kind || null; paintBanner(); paintChip(); return bannerModel(); },
    clearDemo: function () { DEMO = null; paintBanner(); },
    isDemo: function () { return !!DEMO; },
    paint: paint,
    copy: copy,
    /** 探针 / 截图用：直接摆一条表情气泡 */
    showEmote: showEmote,
    emotes: function () { return EMOTES.slice(); },

    /* ---- 第 101 轮 · W4：表情互动 / 局内聊天 的自测入口 ---- */
    /** 挂一次战斗 HUD 层（battle-screen.js 在 BHUD.build 之后会主动调，省掉最多 500ms 的空窗） */
    mountBattle: mountBattle,
    /** 手动收起 / 展开表情面板；不传参 = 切换 */
    emotePanel: toggleEmotePanel,
    /** 面板是否开着（battle-screen 的 Esc 要让表情面板优先，与参考项目 game.js 同序） */
    emotePanelOpen: function () { return !!(ePanel && ePanel.classList.contains('on')); },
    /** 点一下某个表情按钮（真实路径：按钮 → sendEmote → CR.lan.emote） */
    emoteSend: function (id) { return sendEmote(String(id || ''), null); },
    /** 面板里那个表情的真实 DOM（探针点它，而不是直接调函数）。
        不在当前页就先翻到它所属的套组（探针要的是「真实路径」，不是绕过 UI）。 */
    emoteBtn: function (id) {
      var e = emoteOf(String(id || ''));
      var pg = activePager();
      var host = (pg && pg.where === 'bar') ? '#lan-ebar' : '.lan-epanel';
      var sel = host + ' .lan-ebtn[data-emote="' + e.id + '"]';
      var b = doc.querySelector(sel);
      if (!b && pg && e.themeIndex >= 0) {
        if (host === '.lan-epanel' && ePanel && !ePanel.classList.contains('on')) toggleEmotePanel(true);
        pg.go(e.themeIndex);
        b = doc.querySelector(sel);
      }
      return b || null;
    },
    /* ---- 第 104 轮 · W5：分页 / 套组 / 冷却 的自测入口（第 105 轮起按官方套组口径） ---- */
    /** 官方 6 个套组（照抄参考项目 EMOTE_THEMES 的 id / dir / name / 每条 wire / 图片路径） */
    emoteThemes: function () {
      return EMOTE_THEMES.map(function (th) {
        return { id: th.id, dir: th.dir, name: th.name, isBasic: !!th.isBasic,
          emotes: th.emotes.map(function (e) {
            return { id: e.id, wire: e.wire, pic: e.pic, label: e.label, art: e.art, live: wireLive(e.wire) };
          }) };
      });
    },
    /** 扁平表情目录（每条含 wire / 图片路径 / 是否已被服务器白名单覆盖） */
    emoteCatalog: function () {
      return EMOTES.map(function (e) {
        return { id: e.id, wire: e.wire, pic: e.pic, label: e.label, art: e.art, themeId: e.themeId, dir: e.dir, live: wireLive(e.wire) };
      });
    },
    /** 服务器白名单里「已经能发」的线上 id（探测/截图用；'all' = 当作全开） */
    emoteWhitelist: function (v) {
      if (v === 'all') { for (var i = 0; i < EMOTES.length; i++) markWireLive(EMOTES[i].wire); }
      else if (Object.prototype.toString.call(v) === '[object Array]') { for (var j = 0; j < v.length; j++) markWireLive(v[j]); }
      paintEmoteLive();
      return EMOTES.filter(function (e) { return !wireLive(e.wire); }).map(function (e) { return e.wire; });
    },
    /** 还没进白名单的线上 id（= 战斗外会被锁住的那批；扩容后应为空数组） */
    emotePending: function () {
      return EMOTES.filter(function (e) { return !wireLive(e.wire); }).map(function (e) { return e.wire; });
    },
    /** 当前**可见**面板停在哪个官方套组（返回 themeId） */
    emoteGroup: function () { var pg = activePager(); return pg ? pg.current : ''; },
    /** 翻到某个套组（themeId / 目录名 / 旧组名 / 下标；也可 step:+1/-1）。
        战斗里作用于 HUD 面板（顺带把它打开），战斗外作用于右下角浮条。 */
    emoteGo: function (v) {
      var pg = activePager();
      if (!pg) return '';
      if (inBattle() && ePanel && !ePanel.classList.contains('on')) toggleEmotePanel(true);
      if (v && typeof v === 'object' && v.step != null) pg.step(Number(v.step) || 0);
      else if (typeof v === 'number') pg.go(v);
      else pg.go(themeIndex(String(v)));
      return pg.current;
    },
    /** 官方冷却还剩多少毫秒（面板自己的那一份，与服务端同值） */
    emoteCooldown: function () { return cooldownLeft(lastSentAt, Date.now()); },
    /** 面板里的页码点 / 翻页箭头（探针点真实 DOM 用；战斗外取浮条那一份） */
    emoteDots: function () {
      var pg = activePager();
      var host = (pg && pg.where === 'bar') ? '#lan-ebar' : '.lan-epanel';
      var n = doc.querySelectorAll(host + ' .lan-ppdot');
      return Array.prototype.slice.call(n).map(function (d, i) { return { i: i, on: d.classList.contains('is-on') }; });
    },
    emoteNav: function (dir) {
      var pg = activePager();
      var host = (pg && pg.where === 'bar') ? '#lan-ebar' : '.lan-epanel';
      return doc.querySelector(host + ' .lan-enav.' + (dir < 0 ? 'is-prev' : 'is-next'));
    },
    /** 当前页所有格（探针断言用）：官方 id / 线上 id / 套组 / 图片 src / 锁定原因 / 禁用 */
    emoteCells: function () {
      var pg = activePager();
      var host = (pg && pg.where === 'bar') ? '#lan-ebar' : '.lan-epanel';
      var n = doc.querySelectorAll(host + ' .lan-ebtn');
      return Array.prototype.slice.call(n).map(function (b) {
        var e = emoteOf(b.getAttribute('data-emote'));
        var im = b.querySelector('img.lan-eart');
        return { id: b.getAttribute('data-emote'), wire: b.getAttribute('data-wire'), group: b.getAttribute('data-group'),
          label: e.label, src: im ? im.getAttribute('src') : '',
          locked: b.classList.contains('is-locked'), pending: b.classList.contains('is-pending'),
          disabled: !!b.disabled, title: b.title };
      });
    },
    /** 表情日志（最近 20 条，含 seq / 阵营 / 套组） */
    emoteLog: function () { return EMOTE_LOG.slice(); },
    /** 聊天：发一条（等价于输入框回车） */
    chatSend: function (t) { return chatSay(t); },
    chatOpen: setChatOpen,
    chatToggle: function () { return setChatOpen(!CHAT.open); },
    chatState: function () {
      return {
        open: !!CHAT.open, unread: CHAT.unread, lines: CHAT.log.length,
        lan: !!LAN.active, side: LAN.side || '',
        last: CHAT.log.length ? CHAT.log[CHAT.log.length - 1] : null,
        log: CHAT.log.slice(-8)
      };
    },
    emoteState: function () {
      return {
        mounted: battleMounted(),
        panel: !!(ePanel && ePanel.classList.contains('on')),
        group: panelPage ? panelPage.current : '',
        page: panelPage ? panelPage.page() : -1,
        dots: doc.querySelectorAll('.lan-epanel .lan-ppdot').length,
        cells: doc.querySelectorAll('.lan-epanel .lan-ebtn').length,
        barGroup: barPage ? barPage.current : '',
        active: (function () { var pg = activePager(); return pg ? pg.where : ''; })(),
        inBattleLock: !!(panelPage && panelPage.locked),
        cooling: cooldownLeft(lastSentAt, Date.now()),
        cooldownServer: (LAN.emoteCooldownLeft ? LAN.emoteCooldownLeft() : 0),
        bar: !!(ebar && ebar.style.display !== 'none'),
        barCells: doc.querySelectorAll('.lan-ebar .lan-ebtn').length,
        barDots: doc.querySelectorAll('.lan-ebar .lan-ppdot').length,
        unknown: !!(LAST_EMOTE && LAST_EMOTE.unknown),
        chat: !!CHAT.open,
        pending: EMOTES.filter(function (e) { return !wireLive(e.wire); }).length,
        art: { emoticon: ART.emoticon === undefined ? 'not-started' : (ART.emoticon ? 'ready' : 'failed') ,
               chat: ART.chat === undefined ? 'not-started' : (ART.chat ? 'ready' : 'failed') },
        last: LAST_EMOTE,
        bubble: bubbleInfo('you') || bubbleInfo('me'),
        bubbles: { me: bubbleInfo('me'), you: bubbleInfo('you') }
      };
    },
    /** 布局自检：本层各件与 HUD 既有元件的位置（1920×1080 舞台坐标） */
    layout: function () {
      function r(sel) {
        var e = doc.querySelector(sel);
        if (!e) return null;
        var b = e.getBoundingClientRect();
        var st = doc.getElementById('stage');
        var sb = st ? st.getBoundingClientRect() : { left: 0, top: 0, width: 1920, height: 1080 };
        var k = sb.width ? 1920 / sb.width : 1;
        return { x: Math.round((b.left - sb.left) * k), y: Math.round((b.top - sb.top) * k),
                 w: Math.round(b.width * k), h: Math.round(b.height * k) };
      }
      return {
        eopen: r('#lan-eopen'), epanel: r('#lan-epanel'), chat: r('#lan-chat'),
        chatBtn: r('#lan-chatbtn'), chatLog: r('#lan-chatlog'),
        ebar: r('#lan-ebar'), epage: r('#lan-epanel .lan-epage'), edots: r('#lan-epanel .lan-ppdots'),
        ebubMe: r('#lan-ebub-me'), ebubYou: r('#lan-ebub-you'),
        deck: r('.hud-deck'), cost: r('.hud-cost'), reqcost: r('.hud-reqcost'),
        mark: r('.hud-mark'), item: r('.hud-item'), speed: r('.hud-speed'),
        pause: r('.hud-pausebtn'), oppanel: r('.hud-oppanel'), speedlights: r('.hud-speedlights')
      };
    }
  };
})(window);
