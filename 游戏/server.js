/* 促融共竞 #2 · 局域网联机服务器（协议 v4）
   用法：node server.js [端口]                     默认 8787
         node server.js --port=9000 --host=0.0.0.0 --root=./public
   功能：静态文件托管 + WebSocket 房间同步（共享地图/部署/费用请求/标记/聊天）
   零依赖：只用 node 内置模块。

   —— 云部署预留（第 97 轮 · W3）——
   全部可配置，且**不依赖本机绝对路径**（默认根目录 = 本文件所在目录，可用 CR_ROOT 指到别处）：
     CR_PORT / --port=<n>      监听端口（默认 8787；端口 0 = 让系统分配）
     CR_HOST / --host=<addr>   监听地址（默认 0.0.0.0；云上可用 127.0.0.1 只给反代访问）
     CR_ROOT / --root=<dir>    静态根目录（默认 = server.js 所在目录）
     CR_STRICT_PORT=1          指定端口被占用时直接失败，不再自动换端口（云上推荐）
     CR_HTTP_PREFIX=/cr        联机自测端点（/__lanproto 等）的前缀，配合反向代理子路径
     CR_OPEN=1                 启动后打开浏览器（默认**不打开**；本机自测才需要）
     CR_NO_OPEN=1（旧变量）    等价于不打开浏览器
     CR_BASE_URL=http://x/     启动横幅里显示的对外地址（容器/反代后面日志更准确）
     CR_PREVIEW / --preview    启动后打开 ?preview=1 的「干净版」（隐藏一切开发/调试件，工程模式自动关）
   站点本身可以**纯静态**部署（云主机 / 对象存储 / CDN）：html/js/css 全部相对路径，
   放根目录或任意子目录都能跑；没有 WS 时游戏自动单机运行（见 文档/100）。

   —— 联机模块重做（第 87 轮）新增，全部零依赖，只用 node 内置模块 ——
   · 协议版本协商：hello{v} 与 welcome{v,min}；版本低于 PROTO_MIN 明确回 VERSION 错误码；
   · 帧校验：C2S 表逐字段校验，非法帧回 error{BAD_MSG,detail}，不再静默丢弃；
   · 序号 / ack / 重传：relay 帧由服务器盖单调递增的 n，回 ack{c:业务seq}；
     服务器按 (side, 业务seq) 去重，重传不会重复投递；客户端可用 resync{from} 补帧；
   · 心跳 / 超时：每 HEARTBEAT_MS 发 WS ping（浏览器自动回 pong），IDLE_TIMEOUT_MS 无任何帧即判死；
   · 断线重连：每个席位发一张 token，掉线后席位保留 GRACE_MS；resume{code,token} 原地认领；
   · 时钟同步：welcome/pong/start 都带服务器时间戳；
   · 快照 / 观战位：snap{data} 转发并留档，重连时随 resumed 下发。
   —— 第 97 轮 · W3 追加 ——
   · lineup{lineup,style}：服务端权威保存上场阵容，resumed 原样回发（刷新后不重抽）；
   · emote{id}：表情 / 快捷喊话，RATE 令牌桶限流后广播；
   · snap{data} 现在会算一份摘要（干员 / 敌人 / 装置条数）随 state 与 resumed 下发。
   —— 第 101 轮 · W4 追加 ——
   · chat{text}：局内聊天（≤200 字），服务端先清洗（抹平换行 / 控制字符）再限流（RATE）后广播；
     与 emote 一样是**控制帧**、不进 relay 序号，因此不占用 m.n，也不改变任何已有帧的语义。
   —— 第 104 轮 · W5 追加（表情系统重做，对齐参考项目 Stronghold-Protocol 的 g.emote 语义）——
   · emote{id,grp}：id **必须在官方白名单里**（不在 = BAD_MSG 'unknown emote'，与参考项目
     server/match/match/intents.js 的 EMOTES.includes(id) 同一条规则），保留原有的 5 秒/4 条令牌桶，
     并补上官方 chatCD = 1 秒的最小间隔（RATE）；广播时把 grp（表情套组）一起带上。
     grp 不在白名单里就当没填 —— 服务端不把客户端字符串当可信数据。
   所有时间参数可用环境变量覆盖（自测用）：CR_HB_MS / CR_IDLE_MS / CR_GRACE_MS / CR_HELLO_MS。
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ---------------- 运行参数：参数 > 环境变量 > 默认值 ---------------- */
function argVal(name) {
  const hit = process.argv.slice(2).find(a => a === '--' + name || a.indexOf('--' + name + '=') === 0);
  if (!hit) return undefined;
  if (hit.indexOf('=') >= 0) return hit.slice(hit.indexOf('=') + 1);
  const i = process.argv.indexOf(hit);
  const nxt = process.argv[i + 1];
  return (nxt && nxt.indexOf('--') !== 0) ? nxt : '1';
}
/** 位置参数（老用法 node server.js 8899） */
function positionalPort() {
  const a = process.argv.slice(2).find(x => /^[0-9]+$/.test(x));
  return a ? parseInt(a, 10) : undefined;
}
const PORT = (function () {
  const v = argVal('port');
  if (v !== undefined && v !== '1') return parseInt(v, 10);
  if (process.env.CR_PORT) return parseInt(process.env.CR_PORT, 10);
  const pp = positionalPort();
  return Number.isFinite(pp) ? pp : 8787;
})();
const HOST = argVal('host') || process.env.CR_HOST || '0.0.0.0';
/* 静态根目录：默认 = 本文件所在目录；相对路径按**当前工作目录**解析（云上用绝对路径亦可） */
const ROOT = path.resolve(argVal('root') || process.env.CR_ROOT || __dirname);
const STRICT_PORT = argVal('strict-port') !== undefined || !!process.env.CR_STRICT_PORT;
const HTTP_PREFIX = String(argVal('prefix') || process.env.CR_HTTP_PREFIX || '').replace(/\/+$/, '');
const OPEN_BROWSER = argVal('open') !== undefined || !!process.env.CR_OPEN;
/* 第 98 轮 · 集成：--preview / CR_PREVIEW=1 —— 启动即打开 ?preview=1 的干净版（隐藏一切开发件、工程模式自动关） */
const PREVIEW = argVal('preview') !== undefined || !!process.env.CR_PREVIEW;
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
  '.webp':'image/webp', '.gif':'image/gif', '.ico':'image/x-icon', '.svg':'image/svg+xml', '.woff2':'font/woff2' };

let LAST_CODE = '';   // /__lancode：联机自测用的房间号中转（GET 读 / POST 写）

/* ==========================================================================
   一、协议常量 / 错误码 / 字段校验
   ========================================================================== */
const PROTO_VERSION = 4;          // 本服务器实现的协议版本
const PROTO_MIN = 3;              // 可接受的最低客户端协议版本（低于此值明确报错）
const MAX_FRAME = 256 * 1024;     // 单帧上限（超出直接断开，防止内存放大）
function envMs(name, def) { const v = parseInt(process.env[name] || '', 10); return (v > 0) ? v : def; }
const HEARTBEAT_MS   = envMs('CR_HB_MS',    8000);    // WS ping 间隔
const IDLE_TIMEOUT_MS= envMs('CR_IDLE_MS',  20000);   // 这么久收不到任何帧/pong → 判死
const HELLO_TIMEOUT_MS = envMs('CR_HELLO_MS', 8000);  // 连上后多久没 hello → 断开
const GRACE_MS       = envMs('CR_GRACE_MS', 30000);   // 掉线席位保留时长（重连窗口）
const SWEEP_MS       = 2000;
const ROOM_TTL_MS    = 6 * 3600 * 1000;
const JOURNAL_MAX    = 4000;      // relay 日志条数上限（重连补发 / 缺失重传用）
const SEEN_MAX       = 512;       // 每侧业务 seq 去重窗口
const MAX_ROOMS      = 200;

const ERR = {
  BAD_MSG:'BAD_MSG', VERSION:'VERSION', RATE:'RATE', HELLO_REQUIRED:'HELLO_REQUIRED',
  ROOM_NOT_FOUND:'ROOM_NOT_FOUND', ROOM_FULL:'ROOM_FULL', ROOM_STARTED:'ROOM_STARTED',
  NOT_IN_ROOM:'NOT_IN_ROOM', NOT_HOST:'NOT_HOST', NO_SEAT:'NO_SEAT', TOKEN_BAD:'TOKEN_BAD',
  SERVER_FULL:'SERVER_FULL', KICKED:'KICKED', INTERNAL:'INTERNAL'
};
const ERR_TEXT = {
  BAD_MSG:'无效的联机请求', VERSION:'协议版本不一致', RATE:'操作过于频繁', HELLO_REQUIRED:'请先完成握手',
  ROOM_NOT_FOUND:'房间不存在或已关闭', ROOM_FULL:'房间已满', ROOM_STARTED:'比赛已经开始，无法加入',
  NOT_IN_ROOM:'你不在房间中', NOT_HOST:'只有房主可以执行该操作', NO_SEAT:'该席位不存在或已被释放',
  TOKEN_BAD:'房间凭证无效，无法恢复席位', SERVER_FULL:'服务器房间数已达上限，请稍后再试',
  KICKED:'你已被房主请离房间', INTERNAL:'服务器内部错误'
};
function errFrame(code, rid, detail) {
  const known = Object.prototype.hasOwnProperty.call(ERR_TEXT, code) ? code : ERR.INTERNAL;
  const m = { t:'error', code: known, msg: ERR_TEXT[known] };
  if (detail) m.detail = String(detail).slice(0, 160);
  if (Number.isInteger(rid)) m.rid = rid;
  return m;
}

/* --- 字段校验小工具（与参考项目 shared/protocol.js 的 validateC2S 同思路） --- */
const isStr  = (max, min) => (v) => typeof v === 'string' && v.length >= (min || 0) && v.length <= max;
const isBool = (v) => typeof v === 'boolean';
const isInt  = (lo, hi) => (v) => Number.isInteger(v) && v >= lo && v <= hi;
const isPlain= (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const opt    = (chk) => (v) => v === undefined || chk(v);
const isCode = (v) => typeof v === 'string' && v.length >= 4 && v.length <= 12 && /^[A-Za-z0-9_-]+$/.test(v);
const isRoster = (v) => isPlain(v) && (v.high === undefined || Array.isArray(v.high)) && (v.low === undefined || Array.isArray(v.low));
const isRoomCfg = (v) => isPlain(v);
const isU32 = isInt(0, 4294967295);
const isMs  = isInt(0, Number.MAX_SAFE_INTEGER);
/* 上场阵容：最多 10 名，每项至少要有 charId（技能 / 专精 / 模组可选） */
const isLineup = (v) => Array.isArray(v) && v.length <= 10 && v.every((x) => isPlain(x) && isStr(32, 1)(x.charId));

/* 第 104 轮 · W5：官方「促融共竞」表情白名单 + 套组名
   文案出处：PRTS「表情套组」页原文 —— 赛前互动使用带文字表情，且可使用 7 个通用表情；
   组队参赛模式额外追加【再见！】【换换项目！】【换换模式！】3 个；
   匹配参赛模式额外追加【？？？】【你请先选！】【我想先选！】3 个；
   局内互动时使用仅图像表情，且仅可使用【合作愉快！】【谢谢！】【对不起！】3 个。
   【第 115 轮更新】官方 36 张表情图已经进仓库（游戏/assets/ui/emoticon/，从参考项目复制），
   所以局内也是**图像**表情，不再是文案；下面这张白名单同时登记了 6 套组的线上 id。 */
const EMOTE_GROUPS = {
  /* 第 104 轮那 13 个短 id：保持兼容（老客户端/老存档仍能发） */
  common: ['hi', 'cooperate', 'thanks', 'sorry', 'start', 'hurry', 'very_soon'],
  team:   ['bye', 'swap_stage', 'swap_mode'],
  match:  ['distrust', 'you_first', 'me_first'],
  /* 第 115 轮：官方 36 张表情图（6 套组 × 6，来源参考项目 shared/constants.js 的 EMOTE_THEMES，
     图已复制到 游戏/assets/ui/emoticon/<dir>/<picId>.png）。线上 id 一律 <= 16 字符，
     因为 js/core/net.js 的 CR.lan.emote() 会 String(id).slice(0, 16)。
     与老 id 语义相同的 6 条直接复用（cooperate/thanks/sorry/bye/distrust/very_soon），
     余下 30 条在这里登记；客户端 js/ui/lan.js 的 WIRE_LIVE 与本表一一对应。 */
  basic:     ['basic_happy', 'basic_scared', 'basic_thinking'],
  slug:      ['slug_nice_work', 'slug_thanks', 'slug_sorry'],
  basic2:    ['b2_noproblem', 'b2_respect', 'b2_call', 'b2_cool', 'b2_sad', 'b2_dying'],
  fooldoctor: ['fooldoctor_01', 'fooldoctor_02', 'fooldoctor_03', 'fooldoctor_04', 'fooldoctor_05', 'fooldoctor_06'],
  foolamiya:  ['foolamiya_01', 'foolamiya_02', 'foolamiya_03', 'foolamiya_04', 'foolamiya_05', 'foolamiya_06'],
  foolwisdel: ['foolwisdel_01', 'foolwisdel_02', 'foolwisdel_03', 'foolwisdel_04', 'foolwisdel_05', 'foolwisdel_06']
};
const EMOTE_IDS = (function () {
  const s = Object.create(null);
  Object.keys(EMOTE_GROUPS).forEach(function (g) { EMOTE_GROUPS[g].forEach(function (id) { s[id] = g; }); });
  return s;
})();
/** 官方 chatCD：两次表情之间至少 1 秒（activity_table autoChessData.constData.chatCD = 1s） */
const EMOTE_CD_MS = 1000;
const isEmoteId = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(EMOTE_IDS, v);
const isEmoteGrp = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(EMOTE_GROUPS, v);

/* 第 101 轮 · W4：聊天文本上限（与 js/core/net.js 的 CHAT_MAX 保持一致） */
const CHAT_MAX = 200;
/** 聊天文本清洗：控制字符（含换行 / 回车 / Tab）一律换成空格，压掉连续空格，截断到 CHAT_MAX。
    与客户端同规则，服务端再做一次 —— 不能相信对端发来的字符串。 */
function cleanChat(t) {
  return String(t == null ? '' : t)
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^\s+|\s+$/g, '')
    .slice(0, CHAT_MAX);
}

/** 客户端 → 服务器控制帧表；未列出的字段被忽略，缺失的必填字段 → BAD_MSG。 */
const C2S = {
  /* hello：握手的正式名字；hi 是旧客户端的别名，二者同表 */
  hello:  { v: opt(isInt(0, 1e6)), min: opt(isInt(0, 1e6)), token: opt(isStr(64)), name: opt(isStr(24)), rid: opt(isInt(0, 2 ** 31)) },
  hi:     { v: opt(isInt(0, 1e6)), min: opt(isInt(0, 1e6)), token: opt(isStr(64)), name: opt(isStr(24)), rid: opt(isInt(0, 2 ** 31)) },
  ping:   { c: opt(isMs), time: opt(isMs) },                       // time 是旧字段名，继续支持
  create: { code: opt(isCode), state: opt(isPlain), roster: opt(isRoster), name: opt(isStr(24)), style: opt(isStr(16)), seed: opt(isU32) },
  join:   { code: isCode, roster: opt(isRoster), name: opt(isStr(24)), style: opt(isStr(16)) },
  resume: { code: isCode, token: isStr(64, 8) },
  room:   { room: isRoomCfg },
  state:  {},
  profile:{ name: opt(isStr(24)), style: opt(isStr(16)), ready: opt(isBool), inPrep: opt(isBool), roster: opt(isRoster) },
  roster: { roster: isRoster },
  ready:  { ready: isBool, deadline: opt(isMs), auto: opt(isBool) },
  prep:   { inPrep: opt(isBool) },
  kick:   { target: isStr(64, 1) },
  list:   {},
  leave:  {},
  resync: { from: opt(isInt(0, 2 ** 31)) },
  snap:   { data: isPlain },
  /* 第 97 轮 · W3：服务端存 lineup —— 刷新 / 重连后「上场阵容」不再重抽 */
  lineup: { lineup: opt(isLineup), style: opt(isStr(16)), side: opt(isStr(1)), roster: opt(isRoster) },
  /* 第 97 轮 · W3：表情 / 快捷喊话（用上预留的 RATE 错误码做限流）
     第 104 轮 · W5：id 走官方白名单（不在 = BAD_MSG），新增可选字段 grp（表情套组，同样走白名单） */
  emote:  { id: isEmoteId, grp: opt(isEmoteGrp) },
  /* 第 101 轮 · W4：局内聊天（单行纯文本；换行由客户端与服务端各清洗一次） */
  chat:   { text: isStr(CHAT_MAX, 1) },
  relay:  { d: opt(isPlain), data: opt(isPlain) },                 // data 是旧字段名
  level:  { state: opt(isPlain), level: opt(isStr(24)) }           // 旧客户端兼容
};
/** 校验一条客户端消息。返回 null 合法，否则返回简短原因。 */
function validateC2S(m) {
  if (!isPlain(m)) return 'not an object';
  if (typeof m.t !== 'string' || !Object.prototype.hasOwnProperty.call(C2S, m.t)) {
    return 'unknown type ' + String(m.t).slice(0, 32);
  }
  const spec = C2S[m.t];
  for (const k in spec) if (!spec[k](m[k])) return 'bad field ' + k;
  if (m.rid !== undefined && !Number.isInteger(m.rid)) return 'bad rid';
  return null;
}

/* ==========================================================================
   二、房间 / 席位模型
   --------------------------------------------------------------------------
   room = { code, clients:[conn], seats:{token:seat}, state:{project,diff,stageId,mode},
            seed, startedAt, createdAt, seq, journal:[], snap, seen:{A:{set,order},B:{...}} }
   seat = { cid, token, name, role, side, style, roster, ready, inPrep, conn, offlineAt }
   · clients 只放「在线」连接；离线席位留在 seats 里等 GRACE_MS 内的 resume。
   · mkState 只统计在线席位 —— 掉线 = 房间状态里不再出现，对端立刻看到「已断开」。
   ========================================================================== */
const rooms = new Map();

function rid(n) { return crypto.randomBytes(n || 4).toString('hex'); }
function newToken() { return crypto.randomBytes(16).toString('hex'); }
function cname(seat) { return (seat && seat.name) || (seat && seat.role === 'host' ? '房主' : '协作者'); }

/* ---------- 第 97 轮 · W3：服务端权威的上场阵容（刷新 / 重连后不重抽） ---------- */
/** 规范化一份上场阵容（只保留服务端会回发的字段，防止客户端塞进无关数据） */
function normLineup(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return list.slice(0, 10).map(function (x) {
    return {
      charId: String(x.charId).slice(0, 32),
      skillIdx: Number.isInteger(x.skillIdx) ? x.skillIdx : 0,
      mastery: Number.isInteger(x.mastery) ? x.mastery : 3,
      module: (typeof x.module === 'string' && x.module) ? x.module.slice(0, 48) : null,
      level: Number.isInteger(x.level) ? x.level : 90
    };
  });
}
function lineupIds(seat) { return (seat && seat.lineup) ? seat.lineup.map(function (x) { return x.charId; }) : null; }
/** 快照摘要（只统计条数，不回传整份 payload：state 帧要小） */
function snapMeta(d) {
  d = d || {};
  return { v: d.v || 0, snapV: d.snapV || 0, tick: d.tick || 0, time: d.time || 0, at: d.at || 0,
    ops: (d.ops || []).length, enemies: (d.enemies || []).length, devices: (d.devices || []).length };
}
/** 表情限流：官方 chatCD = 1 秒最小间隔；另加 5 秒内最多 4 条、60 秒内最多 24 条
    （都用预留的 RATE 错误码回话）。返回 '' = 放行，否则返回一句给客户端看的原因。 */
function emoteAllow(conn) {
  const now = Date.now();
  if (!conn.emoteAt) conn.emoteAt = [];
  conn.emoteAt = conn.emoteAt.filter(function (t) { return now - t < 60000; });
  const last = conn.emoteAt.length ? conn.emoteAt[conn.emoteAt.length - 1] : 0;
  if (last && now - last < EMOTE_CD_MS) return '表情冷却中（官方 1 秒）';
  const last5 = conn.emoteAt.filter(function (t) { return now - t < 5000; }).length;
  if (last5 >= 4) return '表情发送过快（5 秒内最多 4 条）';
  if (conn.emoteAt.length >= 24) return '表情发送过快（1 分钟内最多 24 条）';
  conn.emoteAt.push(now);
  return '';
}
/** 聊天限流：5 秒内最多 8 条、60 秒内最多 60 条（比表情宽松：聊天是主要交流手段） */
function chatAllow(conn) {
  const now = Date.now();
  if (!conn.chatAt) conn.chatAt = [];
  conn.chatAt = conn.chatAt.filter(function (t) { return now - t < 60000; });
  const last5 = conn.chatAt.filter(function (t) { return now - t < 5000; }).length;
  if (last5 >= 8 || conn.chatAt.length >= 60) return false;
  conn.chatAt.push(now);
  return true;
}

/** 对外广播的房间状态（两端看到同一份；只含在线席位） */
function mkState(room) {
  const pl = { A: null, B: null };
  room.clients.forEach(function (c) { if (c.seat && (c.seat.side === 'A' || c.seat.side === 'B')) pl[c.seat.side] = c.seat; });
  function one(s, side) {
    if (!s) return null;
    return {
      id: s.cid, side: side, role: s.role, name: cname(s),
      ready: !!s.ready, inPrep: !!s.inPrep, style: s.style || 'basic',
      roster: (s.roster && ((s.roster.high || []).length || (s.roster.low || []).length)) ? s.roster : null,
      lineupIds: lineupIds(s), lineupAt: s.lineupAt || 0
    };
  }
  const st = {
    v: PROTO_VERSION,
    project: room.state.project, diff: room.state.diff, stageId: room.state.stageId, mode: room.state.mode,
    count: room.clients.length, started: !!room.startedAt,
    players: { A: one(pl.A, 'A'), B: one(pl.B, 'B') },
    offline: offlineSeats(room).map(function (s) { return { id: s.cid, side: s.side, role: s.role, name: cname(s), since: s.offlineAt }; })
  };
  st.hostName = st.players.A ? st.players.A.name : '';
  st.guestName = st.players.B ? st.players.B.name : '';
  st.ready = { host: st.players.A ? st.players.A.ready : false, guest: st.players.B ? st.players.B.ready : false };
  st.inPrep = { host: st.players.A ? st.players.A.inPrep : false, guest: st.players.B ? st.players.B.inPrep : false };
  st.styles = { host: st.players.A ? st.players.A.style : 'basic', guest: st.players.B ? st.players.B.style : 'basic' };
  st.canResume = st.offline.length > 0;
  st.snapMeta = room.snap ? { at: room.snap.at, from: room.snap.from, n: room.snap.n, meta: room.snap.meta || null } : null;
  return st;
}
function offlineSeats(room) {
  const out = [];
  Object.keys(room.seats).forEach(function (tk) { const s = room.seats[tk]; if (s && !s.conn) out.push(s); });
  return out;
}
function seatList(room) {
  const out = [];
  room.clients.forEach(function (c) { if (c.seat) out.push(c.seat); });
  return out;
}
function seatOf(room, side) { const l = seatList(room); for (let i = 0; i < l.length; i++) if (l[i].side === side) return l[i]; return null; }

/** 广播给房内所有在线连接 */
function broadcast(room, obj) { room.clients.forEach(function (c) { c.send(obj); }); }
function syncState(room) { broadcast(room, { t: 'state', state: mkState(room) }); }

/** 双方都准备好 → 服务器统一下发开赛时刻（两端拿到同一个绝对时间戳） */
function maybeStart(room) {
  if (room.startedAt) return;
  if (room.clients.length !== 2) return;
  if (!room.clients.every(function (c) { return c.seat && c.seat.ready; })) return;
  room.startedAt = Date.now() + 800;
  broadcast(room, { t: 'start', at: room.startedAt, serverNow: Date.now(), seed: room.seed, state: mkState(room) });
  console.log('[房间] ' + room.code + ' 双方已准备 → 统一下发开赛 @' + new Date(room.startedAt).toISOString());
}

/** 释放一个席位（GRACE 到期 / 被踢 / 主动离开） */
function releaseSeat(room, seat, reason, opts) {
  opts = opts || {};
  resetSeen(room, seat && seat.side);          // 席位释放 → 去重窗口一并作废（可能是换人）
  if (room.seats[seat.token] === seat) delete room.seats[seat.token];
  if (seat.conn) { const i = room.clients.indexOf(seat.conn); if (i >= 0) room.clients.splice(i, 1); seat.conn.seat = null; seat.conn.room = null; seat.conn = null; }
  if (seat.role === 'host' && !opts.keepRoom) {
    room.clients.forEach(function (x) { x.seat = null; x.room = null; x.send({ t:'closed', reason: reason || '房主已离开，房间已解散' }); });
    rooms.delete(room.code);
    console.log('[房间] ' + room.code + ' 房主席位释放，房间已销毁');
    return;
  }
  broadcast(room, { t: 'peer-gone', reason: reason || '对端的席位已释放', side: seat.side, id: seat.cid, state: mkState(room) });
  syncState(room);
  if (!room.clients.length && !Object.keys(room.seats).length) { rooms.delete(room.code); console.log('[房间] ' + room.code + ' 已回收'); }
}

/** 连接掉线：席位离线（保留 grace），广播明确的掉线状态 */
function detach(room, conn, reason, opts) {
  opts = opts || {};
  if (!conn) return;                            // 离线席位（grace 中）没有连接：不该在这里抛 TypeError
  const seat = conn.seat;
  if (!seat || seat.conn !== conn) { conn.room = null; conn.seat = null; return; }
  const wasOnline = room.clients.indexOf(conn);
  if (wasOnline >= 0) room.clients.splice(wasOnline, 1);
  seat.conn = null; seat.offlineAt = Date.now();
  conn.room = null; conn.seat = null;
  if (opts.purge) { releaseSeat(room, seat, reason); return; }
  const left = (seat.role === 'host' ? '房主' : '协作者');
  broadcast(room, {
    t: 'peer-left', side: seat.side, id: seat.cid, grace: true, graceMs: GRACE_MS,
    reason: reason || (left + '连接已中断，' + Math.round(GRACE_MS / 1000) + ' 秒内可重连'),
    state: mkState(room)
  });
  syncState(room);
  if (!room.clients.length) console.log('[房间] ' + room.code + ' 已无在线玩家（席位保留 ' + Math.round(GRACE_MS / 1000) + 's）');
}

/** 只改自己那份字段（昵称 / 比赛风格 / 准备 / 是否进备赛 / 编队） */
function applyProfile(seat, m) {
  if (typeof m.name === 'string' && m.name.trim()) seat.name = m.name.trim().slice(0, 24);
  if (typeof m.style === 'string' && m.style) seat.style = m.style.slice(0, 16);
  if (m.ready !== undefined) seat.ready = !!m.ready;
  if (m.inPrep !== undefined) seat.inPrep = !!m.inPrep;
  if (m.roster && (m.roster.high || m.roster.low)) seat.roster = m.roster;
}

/** 改共享的房间配置：只有房主能改，非房主一律拒绝并回 NOT_HOST */
function applyRoomCfg(room, seat, r) {
  if (!r) return false;
  if (!seat || seat.role !== 'host') return false;
  ['project', 'diff', 'stageId', 'mode'].forEach(function (k) {
    if (typeof r[k] === 'string' && r[k]) room.state[k] = r[k];
  });
  return true;
}

/* 客户端 ST.seq 是**纯内存计数器**，刷新后从 1 重新开始。去重窗口如果跨重连不清零，
   重连方（或换人后新加入的一方）发出的 seq=1..N 会命中上一次记录下来的旧 seq，
   被判成"重复帧"：服务器既不转发、还回 ack{dup:true}，客户端见 ack 就删 OUTBOX、永不重传
   → 对端静默丢指令。所以每次席位认领 / 释放 / 新加入都要把这一侧的窗口清空。 */
function resetSeen(room, side) {
  if (!room || !room.seen) return;
  room.seen[side === 'B' ? 'B' : 'A'] = { set: new Set(), order: [] };
}
/** 业务帧去重（重传安全）：同一侧同一个业务 seq 只转发一次 */
function seenTake(room, side, seq) {
  const s = room.seen[side === 'B' ? 'B' : 'A'];
  if (typeof seq !== 'number') return true;          // 旧客户端没有 seq：不去重
  if (s.set.has(seq)) return false;
  s.set.add(seq); s.order.push(seq);
  while (s.order.length > SEEN_MAX) s.set.delete(s.order.shift());
  return true;
}

/** 转发一条业务帧：盖服务器序号、写日志、回 ack */
function relayBusiness(room, fromConn, d) {
  const from = fromConn && fromConn.seat ? fromConn.seat.side : '?';
  const fresh = seenTake(room, from, d && d.seq);
  const n = ++room.seq;
  if (fresh) {
    room.journal.push({ n: n, from: from, d: d });
    if (room.journal.length > JOURNAL_MAX) room.journal.splice(0, room.journal.length - JOURNAL_MAX);
    room.clients.forEach(function (x) { if (x !== fromConn) x.send({ t: 'relay', n: n, from: from, d: d }); });
  }
  if (fromConn) fromConn.send({ t: 'ack', n: n, c: (d && typeof d.seq === 'number') ? d.seq : null, dup: !fresh });
}

/* ---------- 连接对象 ---------- */
const CONNS = new Set();
function makeConn(socket) {
  const conn = {
    id: rid(3), socket: socket, dead: false,
    lastSeen: Date.now(), lastApp: Date.now(), lastPingAt: Date.now(), helloAt: 0,
    proto: 0, greeted: false, room: null, seat: null,
    send: function (obj) { if (conn.dead) return false; try { socket.write(encodeFrame(JSON.stringify(obj))); return true; } catch (e) { return false; } },
    sendRaw: function (buf) { if (conn.dead) return false; try { socket.write(buf); return true; } catch (e) { return false; } },
    close: function (reason, code) {
      if (conn.dead) return;
      try { socket.write(encodeClose(code || 1000, reason || '')); } catch (e) { }
      setTimeout(function () { try { socket.end(); } catch (e) { } }, 120);
      setTimeout(function () { try { socket.destroy(); } catch (e) { } }, 700);
    }
  };
  return conn;
}

/* ---------- 掉线 / 超时 / 回收 ---------- */
function connCleanup(conn) {
  if (conn.dead) return;
  conn.dead = true;
  CONNS.delete(conn);
  const room = conn.room ? rooms.get(conn.room) : null;
  if (!room) { conn.seat = null; return; }
  if (conn.seat) detach(room, conn, null);
  else conn.room = null;
}

function sweep() {
  const now = Date.now();
  /* 1) 心跳超时：太久没收到任何帧（含 pong）→ 判死 */
  CONNS.forEach(function (conn) {
    if (conn.dead) return;
    /* 两级判活：
       · lastSeen —— 任何入站帧（含 WS pong，浏览器自动回）；TCP 断了才会停 → 保底 2 倍 IDLE 判死；
       · lastApp  —— 任何**应用层**帧（含 net.js 每 3 秒一次的 ping）；页面卡死/脚本挂掉时才停
                     → 超过 IDLE 就按「应用层心跳超时」断开，这才是真正代替「15 秒猜」的那一条。 */
    if (!conn.greeted && conn.helloAt && now - conn.helloAt > HELLO_TIMEOUT_MS) {
      console.log('[心跳] 连接 ' + conn.id + ' 未握手超时 → 断开');
      conn.close('握手超时'); connCleanup(conn); return;
    }
    if (now - conn.lastSeen > IDLE_TIMEOUT_MS * 2) {
      console.log('[心跳] 连接 ' + conn.id + ' 无任何入站帧 ' + (now - conn.lastSeen) + 'ms → 判定掉线');
      conn.close('心跳超时'); connCleanup(conn); return;
    }
    if (now - conn.lastApp > IDLE_TIMEOUT_MS) {
      console.log('[心跳] 连接 ' + conn.id + ' 应用层静默 ' + (now - conn.lastApp) + 'ms → 判定掉线');
      conn.close('心跳超时'); connCleanup(conn); return;
    }
    if (now - conn.lastPingAt >= HEARTBEAT_MS) { conn.lastPingAt = now; conn.sendRaw(encodeRaw(0x9, Buffer.alloc(0))); }
  });
  /* 2) 席位 grace 到期 → 释放；房间回收 */
  rooms.forEach(function (room) {
    Object.keys(room.seats).forEach(function (tk) {
      const s = room.seats[tk];
      if (!s || s.conn) return;
      if (s.offlineAt && now - s.offlineAt > GRACE_MS) {
        console.log('[房间] ' + room.code + ' 席位 ' + s.side + ' 保留超时（' + GRACE_MS + 'ms）→ 释放');
        releaseSeat(room, s, '对端未能及时重连，席位已释放');
      }
    });
    if (rooms.get(room.code) !== room) return;
    if (!room.clients.length && !Object.keys(room.seats).length) { rooms.delete(room.code); return; }
    if (now - room.createdAt > ROOM_TTL_MS) {
      room.clients.forEach(function (c) { c.send({ t:'closed', reason:'房间闲置过久已回收' }); c.room = null; c.seat = null; });
      rooms.delete(room.code);
    }
  });
}
const sweepTimer = setInterval(sweep, SWEEP_MS);
if (sweepTimer.unref) sweepTimer.unref();

/* ==========================================================================
   三、HTTP（静态托管 + 自测端点）
   ========================================================================== */
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  /* 反向代理子路径：CR_HTTP_PREFIX=/cr 时，/cr/xxx 与 /xxx 都按 /xxx 处理
     （站点资源全是相对路径，所以放到 /cr/ 下也能直接跑；这里只是让自测端点也跟得上） */
  if (HTTP_PREFIX && (p === HTTP_PREFIX || p.indexOf(HTTP_PREFIX + '/') === 0)) {
    p = p.slice(HTTP_PREFIX.length) || '/';
  }
  if (p === '/__health') {                                    // 云上探活（反代 / 容器健康检查）
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, name: 'cuorong-server', proto: PROTO_VERSION,
      rooms: rooms.size, conns: CONNS.size, uptime: Math.round(process.uptime()), root: ROOT, host: HOST, prefix: HTTP_PREFIX }));
  }
  if (p === '/__lancode') {
    if (req.method === 'POST') {
      let b = '';
      req.on('data', c => { b += c; if (b.length > 512) req.destroy(); });
      req.on('end', () => { LAST_CODE = String(b || '').trim().slice(0, 40); res.writeHead(200, {'Content-Type':'text/plain; charset=utf-8'}); res.end('ok:' + LAST_CODE); });
    } else {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(LAST_CODE);
    }
    return;
  }
  /* 协议自测用：把服务器协议版本与房间表暴露成 JSON */
  if (p === '/__lanproto') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({
      proto: PROTO_VERSION, min: PROTO_MIN, rooms: rooms.size, conns: CONNS.size,
      uptime: Math.round(process.uptime()), t: Date.now(),
      limits: { hb: HEARTBEAT_MS, idle: IDLE_TIMEOUT_MS, grace: GRACE_MS, hello: HELLO_TIMEOUT_MS, frame: MAX_FRAME }
    }));
  }
  // 端到端握手自测页（零依赖，内联生成，不落盘）
  if (p === '/__lantest') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(LANTEST_HTML); }
  if (p === '/__lantest2') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(LANTEST2_HTML); }
  if (p === '/__lantest-frame') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(LANTEST_FRAME_HTML); }
  if (p === '/' || p === '') p = '/index.html';
  const file = path.resolve(ROOT, path.normalize(p).replace(/^([/\\])+/, ''));
  /* 目录穿越防护：解析后的绝对路径必须仍在 ROOT 内（ROOT 本身也是 resolve 过的绝对路径） */
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}); return res.end('404'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control':'no-store, no-cache, must-revalidate', 'Content-Length': st.size });
    fs.createReadStream(file).pipe(res);
  });
});

/* ==========================================================================
   四、极简 WebSocket（RFC6455，无第三方依赖）
   ========================================================================== */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function acceptKey(key) { return crypto.createHash('sha1').update(key + GUID).digest('base64'); }
function encodeRaw(op, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length;
  let head;
  if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
  else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6); }
  head[0] = 0x80 | (op & 0x0f);
  return Buffer.concat([head, data]);
}
const encodeFrame = (str) => encodeRaw(0x1, Buffer.from(str, 'utf8'));
function encodeClose(code, reason) {
  const r = Buffer.from(String(reason || '').slice(0, 100), 'utf8');
  const b = Buffer.alloc(2 + r.length); b.writeUInt16BE(code || 1000, 0); r.copy(b, 2);
  return encodeRaw(0x8, b);
}
/** 解帧：返回 { frames:[{op,payload}], rest, bad } */
function decodeFrames(buf) {
  const out = []; let off = 0; let bad = false;
  while (off + 2 <= buf.length) {
    const b1 = buf[off], b2 = buf[off + 1];
    const op = b1 & 0x0f, masked = (b2 & 0x80) !== 0;
    let len = b2 & 0x7f, hl = 2;
    if (len === 126) { if (off + 4 > buf.length) break; len = buf.readUInt16BE(off + 2); hl = 4; }
    else if (len === 127) { if (off + 10 > buf.length) break; len = Number(buf.readBigUInt64BE(off + 2)); hl = 10; }
    if (len > MAX_FRAME) { bad = true; break; }
    const maskOff = off + hl;
    if (masked && maskOff + 4 > buf.length) break;
    const dataOff = maskOff + (masked ? 4 : 0);
    if (dataOff + len > buf.length) break;
    let payload = buf.slice(dataOff, dataOff + len);
    if (masked) { const mask = buf.slice(maskOff, maskOff + 4); const d = Buffer.alloc(len);
      for (let i = 0; i < len; i++) d[i] = payload[i] ^ mask[i % 4]; payload = d; }
    out.push({ op: op, payload: payload });
    off = dataOff + len;
  }
  return { frames: out, rest: buf.slice(off), bad: bad };
}

/* ---------- 升级 ---------- */
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  socket.setNoDelay(true);
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acceptKey(key) + '\r\n\r\n');
  let buf = Buffer.alloc(0);
  const conn = makeConn(socket);
  conn.helloAt = Date.now();
  CONNS.add(conn);
  socket.on('data', chunk => {
    if (conn.dead) return;
    conn.lastSeen = Date.now();
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > MAX_FRAME * 2) { console.log('[协议] 帧过大，断开连接 ' + conn.id); conn.close('帧过大'); connCleanup(conn); return; }
    const res = decodeFrames(buf); buf = res.rest;
    if (res.bad) { conn.send(errFrame(ERR.BAD_MSG, undefined, 'frame too large')); conn.close('帧过大'); connCleanup(conn); return; }
    for (const f of res.frames) {
      if (f.op === 0x8) { conn.close('bye'); connCleanup(conn); try { socket.end(); } catch (e) { } return; }
      if (f.op === 0x9) { conn.sendRaw(encodeRaw(0xA, f.payload)); continue; }   // ping → pong
      if (f.op === 0xA) { continue; }                                           // pong：lastSeen 已更新
      if (f.op !== 0x1) { conn.send(errFrame(ERR.BAD_MSG, undefined, 'unsupported opcode ' + f.op)); continue; }
      conn.lastApp = Date.now();                                  // 应用层心跳：任何一条真消息都算
      let msg; try { msg = JSON.parse(f.payload.toString('utf8')); }
      catch (e) { conn.send(errFrame(ERR.BAD_MSG, undefined, 'invalid json')); continue; }
      const why = validateC2S(msg);
      if (why) { conn.send(errFrame(ERR.BAD_MSG, msg && msg.rid, why)); continue; }
      try { handle(conn, msg); } catch (e) { console.error('[协议] 处理帧出错', e); conn.send(errFrame(ERR.INTERNAL, msg && msg.rid, String(e && e.message || e))); }
    }
  });
  socket.on('error', () => connCleanup(conn));
  socket.on('close', () => connCleanup(conn));
});

/* ==========================================================================
   五、控制帧处理
   ========================================================================== */
/** 握手：回协议版本 + 服务器时间 + 局域网地址 + 房间数 */
function boot(conn, m) {
  const cv = (m && typeof m.v === 'number') ? m.v : PROTO_MIN;   // 没带版本 = 旧客户端
  conn.proto = cv;
  conn.greeted = true;
  if (cv < PROTO_MIN) {
    conn.send({ t: 'error', code: ERR.VERSION, msg: ERR_TEXT.VERSION,
      detail: '服务器协议 v' + PROTO_VERSION + '，客户端 v' + cv + ' 过旧（最低 v' + PROTO_MIN + '）',
      need: PROTO_VERSION, min: PROTO_MIN });
    conn.close('协议版本过旧');
    console.log('[协议] 拒绝旧版本客户端 v' + cv);
    return;
  }
  conn.send({
    t: 'welcome', v: PROTO_VERSION, min: PROTO_MIN, protoOk: true,
    token: m && typeof m.token === 'string' ? m.token : null,
    rooms: rooms.size, port: PORT, ips: LAN_IPS(), serverNow: Date.now(),
    limits: { hb: HEARTBEAT_MS, idle: IDLE_TIMEOUT_MS, grace: GRACE_MS }
  });
  /* 旧客户端（v3）认的是 {t:'hi'}，它读 m.v / m.rooms / m.ips —— 那些字段 welcome 里都有 */
}

function roomList() {
  const out = [];
  rooms.forEach(function (room) {
    out.push({
      code: room.code, count: room.clients.length, capacity: 2,
      project: room.state.project, diff: room.state.diff, stageId: room.state.stageId, mode: room.state.mode,
      host: (seatOf(room, 'A') || {}).name || '', started: !!room.startedAt,
      joinable: !room.startedAt && room.clients.length < 2 && !seatOf(room, 'B'),
      offline: offlineSeats(room).length, age: Date.now() - room.createdAt
    });
  });
  out.sort(function (a, b) { return b.count - a.count || a.age - b.age; });
  return out.slice(0, 40);
}

function doCreate(conn, m) {
  /* 连点两次「创建房间」时 lan.active 还没置位、第二次 create 已经发出去了：
     原来只在 conn.room/conn.seat 上改指向，旧房间的 clients/seats 仍留着这个连接
     （seat.conn 非空 → sweep 的 GRACE 判死分支永不触发），只能等 6 小时 TTL。 */
  if (conn.room && rooms.get(conn.room)) {
    return conn.send(errFrame(ERR.BAD_MSG, m.rid, '本连接已在房间 ' + conn.room + ' 中，请先关闭房间'));
  }
  if (rooms.size >= MAX_ROOMS) return conn.send(errFrame(ERR.SERVER_FULL));
  let code = String(m.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{4,12}$/.test(code) || rooms.has(code)) {
    do { code = String(Math.floor(100000 + Math.random() * 900000)); } while (rooms.has(code));
  }
  const room = {
    code: code, clients: [], seats: {}, state: { project:'normal', diff:'novice', stageId:'IG-2', mode:'normal' },
    seed: ((m.seed >>> 0) || ((Math.random() * 0x7fffffff) | 0) || 7) >>> 0,
    startedAt: 0, createdAt: Date.now(), seq: 0, journal: [], snap: null,
    seen: { A: { set: new Set(), order: [] }, B: { set: new Set(), order: [] } }
  };
  const init = m.state || {};
  ['project', 'diff', 'stageId', 'mode'].forEach(k => { if (typeof init[k] === 'string' && init[k]) room.state[k] = init[k]; });
  const seat = {
    cid: rid(4), token: newToken(), name: String(m.name || '房主').slice(0, 24), role: 'host', side: 'A',
    style: (typeof m.style === 'string' && m.style) ? m.style.slice(0, 16) : 'basic',
    roster: (m.roster && (m.roster.high || m.roster.low)) ? m.roster : null,
    lineup: normLineup(m.lineup), lineupAt: m.lineup ? Date.now() : 0,
    ready: false, inPrep: false, conn: conn, offlineAt: 0
  };
  room.seats[seat.token] = seat;
  room.clients.push(conn);
  conn.room = code; conn.seat = seat;
  rooms.set(code, room);
  conn.send({ t:'created', code: code, id: seat.cid, token: seat.token, seed: room.seed,
    state: room.state, roster: m.roster || null, lineup: seat.lineup, room: mkState(room), serverNow: Date.now(), proto: PROTO_VERSION });
  syncState(room);
  console.log('[房间] 创建 ' + code + ' 关卡=' + room.state.stageId + ' 房主=' + seat.name);
}

function doJoin(conn, m) {
  if (conn.room && rooms.get(conn.room)) {
    return conn.send(errFrame(ERR.BAD_MSG, m.rid, '本连接已在房间 ' + conn.room + ' 中，请先关闭房间'));
  }
  const room = rooms.get(String(m.code || '').trim().toUpperCase());
  if (!room) return conn.send(errFrame(ERR.ROOM_NOT_FOUND));
  if (room.startedAt) return conn.send(errFrame(ERR.ROOM_STARTED));   // 先判「已开赛」：比「房间已满」更能说明问题
  if (seatOf(room, 'B') || Object.keys(room.seats).some(t => room.seats[t].side === 'B')) return conn.send(errFrame(ERR.ROOM_FULL));
  const seat = {
    cid: rid(4), token: newToken(), name: String(m.name || '协作者').slice(0, 24), role: 'guest', side: 'B',
    style: (typeof m.style === 'string' && m.style) ? m.style.slice(0, 16) : 'basic',
    roster: (m.roster && (m.roster.high || m.roster.low)) ? m.roster : null,
    lineup: normLineup(m.lineup), lineupAt: m.lineup ? Date.now() : 0,
    ready: false, inPrep: false, conn: conn, offlineAt: 0
  };
  room.seats[seat.token] = seat;
  room.clients.push(conn);
  conn.room = room.code; conn.seat = seat;
  resetSeen(room, 'B');                        // 新协作者的 seq 从 1 开始，上一任的窗口必须先清
  const hostSeat = seatOf(room, 'A');
  conn.send({ t:'joined', code: room.code, id: seat.cid, token: seat.token, host: hostSeat ? hostSeat.cid : '',
    seed: room.seed, state: room.state, level: room.state.stageId, room: mkState(room),
    roster: (hostSeat && hostSeat.roster) || null, side: 'B', isHost: false,
    lineup: seat.lineup, peerLineup: (hostSeat && hostSeat.lineup) || null,
    serverNow: Date.now(), proto: PROTO_VERSION });
  broadcast(room, { t:'peer-joined', side: 'B', state: mkState(room) });
  syncState(room);
  console.log('[房间] ' + room.code + ' 加入成功 ' + seat.name + '，人数 ' + room.clients.length);
}

/** 重连：用房间号 + 席位 token 原地认领自己的席位，并下发权威状态 / 快照 / 未送达的业务帧 */
function doResume(conn, m) {
  const room = rooms.get(String(m.code || '').trim().toUpperCase());
  if (!room) return conn.send(errFrame(ERR.ROOM_NOT_FOUND, m.rid, '房间已关闭或已回收'));
  const seat = room.seats[m.token];
  if (!seat) return conn.send(errFrame(ERR.NO_SEAT, m.rid, '席位已释放（超过重连窗口 ' + Math.round(GRACE_MS / 1000) + 's）'));
  if (seat.conn && seat.conn !== conn) {                 // 旧连接还挂着（半开）：顶掉它
    const old = seat.conn;
    old.send({ t:'closed', reason:'该席位已在其他页面重新连接' });
    old.seat = null; old.room = null; old.close('席位被接管');
    const i = room.clients.indexOf(old); if (i >= 0) room.clients.splice(i, 1);
  }
  seat.conn = conn; seat.offlineAt = 0;
  /* 刷新后的页面 ST.seq 从 1 重开，而这一侧的去重窗口还记着重连前的 seq —— 不清就会
     把重连后的所有业务帧判成重复（实测：房主收不到协作者刷新后的 battleInit）。 */
  resetSeen(room, seat.side);
  if (room.clients.indexOf(conn) < 0) room.clients.push(conn);
  conn.room = room.code; conn.seat = seat;
  const wasOffline = Date.now();
  conn.send({
    t:'resumed', code: room.code, id: seat.cid, token: seat.token, role: seat.role, side: seat.side,
    seed: room.seed, state: room.state, room: mkState(room),
    roster: seat.roster, style: seat.style, name: seat.name, ready: !!seat.ready, inPrep: !!seat.inPrep,
    lineup: seat.lineup, lineupAt: seat.lineupAt || 0,
    peerLineup: (function () { const o = seatList(room).filter(function (s2) { return s2 !== seat; })[0]; return (o && o.lineup) || null; })(),
    startedAt: room.startedAt, serverNow: wasOffline, proto: PROTO_VERSION,
    snap: room.snap, snapMeta: room.snap ? room.snap.meta : null,
    journalFrom: room.journal.length ? room.journal[0].n : 0, journalLast: room.seq,
    presence: (room.startedAt && Date.now() > room.startedAt) ? 'battle' : (seat.inPrep ? 'prep' : 'room')
  });
  broadcast(room, { t:'peer-rejoin', side: seat.side, id: seat.cid, name: cname(seat), state: mkState(room) });
  syncState(room);
  console.log('[房间] ' + room.code + ' 席位 ' + seat.side + ' 重连成功（' + cname(seat) + '）');
}

function handle(conn, m) {
  /* --- 握手 / 心跳：不需要先 hello --- */
  if (m.t === 'hello' || m.t === 'hi') return boot(conn, m);
  if (m.t === 'ping') {
    const pong = { t: 'pong', s: Date.now() };
    if (typeof m.c === 'number') pong.c = m.c;
    if (typeof m.time === 'number') pong.time = m.time;      // 旧自测页兼容
    return conn.send(pong);
  }
  /* 建房 / 加入 / 重连：允许不带 hello（旧客户端兼容），但会按 PROTO_MIN 记账 */
  if (m.t === 'create') { if (!conn.greeted) boot(conn, { v: PROTO_MIN }); return doCreate(conn, m); }
  if (m.t === 'join')   { if (!conn.greeted) boot(conn, { v: PROTO_MIN }); return doJoin(conn, m); }
  if (m.t === 'resume') { if (!conn.greeted) boot(conn, { v: PROTO_MIN }); return doResume(conn, m); }
  if (m.t === 'list')   return conn.send({ t: 'rooms', list: roomList(), serverNow: Date.now() });

  const room = conn.room ? rooms.get(conn.room) : null;
  const seat = conn.seat;

  if (m.t === 'state') { if (room) syncState(room); else conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid)); return; }

  if (m.t === 'room') {                                              // 选图 / 项目 / 模式（仅房主）
    if (!room) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    if (!applyRoomCfg(room, seat, m.room)) return conn.send(errFrame(ERR.NOT_HOST, m.rid));
    conn.send({ t:'room', room: room.state });                       // 兼容旧自测页（回给发起人）
    syncState(room);
    return;
  }

  if (m.t === 'profile') { if (room && seat) { applyProfile(seat, m); syncState(room); maybeStart(room); } return; }

  if (m.t === 'roster') {
    if (room && seat) { seat.roster = m.roster; broadcast(room, { t:'roster', roster: m.roster, from: seat.side }); syncState(room); }
    return;
  }

  /* 第 97 轮 · W3：上场阵容上报 —— 服务端存进席位，刷新 / 重连后原样回发（不重抽） */
  if (m.t === 'lineup') {
    if (!room || !seat) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    if (m.lineup) { seat.lineup = normLineup(m.lineup); seat.lineupAt = Date.now(); }
    if (typeof m.style === 'string' && m.style) seat.style = m.style.slice(0, 16);
    if (m.roster && (m.roster.high || m.roster.low)) seat.roster = m.roster;
    broadcast(room, { t:'lineup', side: seat.side, lineup: seat.lineup, style: seat.style, at: seat.lineupAt || 0, state: mkState(room) });
    syncState(room);
    return;
  }

  /* 第 97 轮 · W3：表情 / 快捷喊话 —— 服务端限流（ERR.RATE，原来是预留码）后广播给房内所有人 */
  if (m.t === 'emote') {
    if (!room || !seat) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    const why = emoteAllow(conn);
    if (why) return conn.send(errFrame(ERR.RATE, m.rid, why));
    /* grp 只回发白名单里的值；id 已在 C2S 表里核过白名单（BAD_MSG 'unknown emote'）。 */
    const grp = isEmoteGrp(m.grp) ? m.grp : EMOTE_IDS[m.id];
    broadcast(room, { t:'emote', side: seat.side, id: m.id, grp: grp, name: cname(seat), at: Date.now(), serverNow: Date.now() });
    return;
  }

  /* 第 101 轮 · W4：局内聊天 —— 清洗 → 限流（ERR.RATE）→ 广播给房内所有人（发送方也收到回执，
     所以界面只在收到广播时显示，天然不会出现「自己发的一条显示两遍」） */
  if (m.t === 'chat') {
    if (!room || !seat) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    const text = cleanChat(m.text);
    if (!text) return conn.send(errFrame(ERR.BAD_MSG, m.rid, 'chat text empty'));
    if (!chatAllow(conn)) return conn.send(errFrame(ERR.RATE, m.rid, '聊天发送过快（5 秒内最多 8 条）'));
    broadcast(room, { t:'chat', side: seat.side, name: cname(seat), text: text, at: Date.now(), serverNow: Date.now() });
    return;
  }

  if (m.t === 'ready') {
    if (!room || !seat) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    seat.ready = !!m.ready;
    broadcast(room, { t:'ready', side: seat.side, ready: seat.ready, state: mkState(room) });
    syncState(room);
    maybeStart(room);
    return;
  }

  if (m.t === 'prep') { if (room && seat) { seat.inPrep = !!m.inPrep; syncState(room); } return; }

  if (m.t === 'kick') {                                              // 房主请离另一位玩家
    if (!room || !seat) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    if (seat.role !== 'host') return conn.send(errFrame(ERR.NOT_HOST, m.rid));
    const target = seatList(room).filter(function (s) { return s !== seat && (s.cid === m.target || s.token === m.target); })[0];
    if (!target) return conn.send(errFrame(ERR.NO_SEAT, m.rid));
    const tc = target.conn;
    if (tc) {
      tc.send({ t:'kicked', reason: ERR_TEXT.KICKED, code: ERR.KICKED });
      /* detach(..., {purge:true}) 内部已经 releaseSeat（广播一次 peer-gone）。
         原来紧接着又显式调了一次 releaseSeat → peer-gone 发两遍，
         客户端重复 toast、战斗层"AI 接管"走两遍。离线席位（无连接）才需要单独释放。 */
      detach(room, tc, '协作者已被房主请离房间', { purge: true });
    } else {
      releaseSeat(room, target, '协作者已被房主请离房间', { keepRoom: true });
    }
    broadcast(room, { t:'peer-left', side: target.side, id: target.cid, kicked: true, grace: false,
      reason: '协作者已被房主请离房间', state: mkState(room) });
    syncState(room);
    return;
  }

  if (m.t === 'resync') {                                            // 缺失重传：补发 n > from 的业务帧
    if (!room) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    const from = typeof m.from === 'number' ? m.from : 0;
    const items = room.journal.filter(function (r) { return r.n > from; })
      .map(function (r) { return { n: r.n, from: r.from, d: r.d }; });
    conn.send({ t:'replay', from: from, lastN: room.seq, items: items, serverNow: Date.now() });
    return;
  }

  if (m.t === 'snap') {                                              // host 快照：留档 + 转发
    if (!room || !seat) return conn.send(errFrame(ERR.NOT_IN_ROOM, m.rid));
    /* snap 不进 journal、也不以 relay 下发，却和业务帧共用一个 room.seq：
       对端只在 relay 里推进 ST.lastN，于是每 5 秒一次的快照必然让它看到 m.n > lastN+1
       → gaps++ 且 requestResync（面板"补帧"虚高、每次多一个往返）。改用独立计数器。 */
    const n = room.snapSeq = (room.snapSeq || 0) + 1;
    room.snap = { from: seat.side, at: Date.now(), n: n, data: m.data, meta: snapMeta(m.data) };
    room.clients.forEach(function (x) { if (x !== conn) x.send({ t:'snap', from: seat.side, at: room.snap.at, n: n, data: m.data, meta: room.snap.meta }); });
    conn.send({ t:'ack', n: n, c: null, dup: false });
    syncState(room);      // 让面板上的「最近快照：干员 N · 敌人 M · 装置 K」能实时更新
    return;
  }

  if (m.t === 'leave') { if (room && seat) detach(room, conn, seat.role === 'host' ? '房主已离开，房间已解散' : '协作者已离开房间', { purge: true }); return; }

  if (m.t === 'level') {                                             // 兼容旧客户端
    if (room && applyRoomCfg(room, seat, m.state)) { if (m.level) room.state.stageId = m.level; syncState(room); }
    return;
  }

  /* 业务帧：服务器只做透明转发（盖序号 / 去重 / ack / 记日志），信封 { t:'relay', d:{ t, seq, data } } */
  if (m.t === 'relay') { if (room) relayBusiness(room, conn, m.d || m.data); return; }
}

/* ==========================================================================
   六、局域网地址
   ========================================================================== */
/** 本机可用于局域网访问的 IPv4 地址（给协作者看该打开哪个网址） */
function LAN_IPS() {
  const out = [];
  try {
    const ni = require('os').networkInterfaces();
    Object.keys(ni).forEach(k => (ni[k] || []).forEach(a => {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }));
  } catch (e) { }
  if (!out.length) out.push('127.0.0.1');
  return out;
}

/* ---------- 端到端握手自测页（/__lantest）---------- */
const LANTEST_HTML = [
  "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>LAN 握手自测</title>",
  "<style>body{font-family:Consolas,monospace;background:#111;color:#ddd;padding:20px;font-size:14px}",
  ".ok{color:#5df09a}.bad{color:#ff7b7b}h1{font-size:18px}div.row{border-bottom:1px solid #222;padding:3px 0}</style></head><body>",
  "<h1>促融共竞 · 局域网握手自测 <span id=\"verdict\"></span></h1>",
  "<p>A 端自动创建房间，B 端自动加入；双方互相 relay 往返 + ping/pong + room 广播，验证 WebSocket 链路端到端可用。</p>",
  "<div id=\"log\"></div>",
  "<script>",
  "var logEl=document.getElementById(\"log\"),verdict=document.getElementById(\"verdict\"),pass=0,fail=0,t0=Date.now(),ended=false;",
  "function log(s,cls){var d=document.createElement(\"div\");d.className=\"row \"+(cls||\"\");d.textContent=(Date.now()-t0)+\"ms  \"+s;logEl.appendChild(d);}",
  "function ok(s){pass++;log(\"[OK]   \"+s,\"ok\");}",
  "function bad(s){fail++;log(\"[FAIL] \"+s,\"bad\");}",
  "function done(){if(ended)return;ended=true;verdict.textContent=fail?(\"  失败 \"+fail+\" 项\"):(\"  全部通过（\"+pass+\" 项）\");verdict.className=fail?\"bad\":\"ok\";window.__lantest={pass:pass,fail:fail,done:true};}",
  "function mk(tag){try{var s=new WebSocket((location.protocol===\"https:\"?\"wss://\":\"ws://\")+location.host+\"/\");",
  "  s.onerror=function(e){if(!ended)log(\"[err] \"+tag+\" WebSocket onerror readyState=\"+s.readyState);};",
  "  s.onclose=function(e){if(!ended&&tag===\"B\"){bad(\"B 端连接被关闭 code=\"+e.code);done();}};",
  "  return s;}catch(e){bad(tag+\" WebSocket 构造失败：\"+e.message);return null;}}",
  "var code=\"T\"+String(Math.floor(100000+Math.random()*900000));",
  "var A=mk(\"A\"),B=null,gotEcho=false,gotRoom=false,gotPong=false,gotPeerJoined=false;",
  "function maybeFinish(){if(gotEcho&&gotRoom&&gotPong&&gotPeerJoined){ok(\"全部关键帧均已收到\");try{A.close();}catch(e){}try{if(B)B.close();}catch(e){}done();}}",
  "A.onopen=function(){ok(\"A 端 WebSocket 已连接 \"+location.host);A.send(JSON.stringify({t:\"create\",code:code,seed:424242,state:{project:\"normal\",diff:\"novice\",stageId:\"IG-2\",mode:\"normal\"}}));};",
  "A.onerror=function(){if(!ended)log(\"[err] A 端 WebSocket onerror\");};",
  "A.onmessage=function(ev){var m;try{m=JSON.parse(ev.data);}catch(e){bad(\"A 端收到非法 JSON\");return;}",
  "  if(m.t===\"created\"){ok(\"服务器 created，房间号 \"+m.code+(m.code===code?\"（沿用客户端房间号）\":\"（冲突，服务器改号）\"));",
  "    B=mk(\"B\");",
  "    B.onopen=function(){ok(\"B 端 WebSocket 已连接\");B.send(JSON.stringify({t:\"join\",code:m.code}));};",
  "    B.onerror=function(){if(!ended)log(\"[err] B 端 WebSocket onerror\");};",
  "    B.onmessage=function(ev2){var m2;try{m2=JSON.parse(ev2.data);}catch(e){bad(\"B 端收到非法 JSON\");return;}",
  "      if(m2.t===\"joined\"){ok(\"B 端 joined，side=\"+m2.side+\" seed=\"+m2.seed+\" room=\"+JSON.stringify(m2.room));",
  "        ok(\"B 端拿到了房主初始 state（选图同步）\");",
  "        B.send(JSON.stringify({t:\"relay\",d:{t:\"hello\",seq:1,data:{v:1}}}));}",
  "      else if(m2.t===\"relay\"){if(m2.d&&m2.d.t===\"echo\"){gotEcho=true;ok(\"B 端收到 A 端 echo 回包 \"+JSON.stringify(m2.d.data));maybeFinish();}}",
  "      else if(m2.t===\"ack\"){}",
  "      else if(m2.t===\"room\"){gotRoom=true;ok(\"B 端收到 room 广播 \"+JSON.stringify(m2.room));maybeFinish();}",
  "      else if(m2.t===\"pong\"){gotPong=true;ok(\"B 端收到 pong \"+(Date.now()-m2.time)+\"ms\");maybeFinish();}",
  "      else if(m2.t===\"error\"){bad(\"B 端收到服务器错误：\"+m2.msg);done();}",
  "    };",
  "  }",
  "  else if(m.t===\"peer-joined\"){gotPeerJoined=true;ok(\"A 端收到 peer-joined\");A.send(JSON.stringify({t:\"relay\",d:{t:\"echo\",seq:9,data:{back:true}}}));}",
  "  else if(m.t===\"relay\"){if(m.d&&m.d.t===\"hello\"){ok(\"A 端收到 B 端 relay:hello\");A.send(JSON.stringify({t:\"room\",room:{stageId:\"IG-3\"}}));A.send(JSON.stringify({t:\"ping\",time:Date.now()}));}}",
  "  else if(m.t===\"pong\"){gotPong=true;ok(\"A 端 ping/pong 往返 RTT=\"+(Date.now()-m.time)+\"ms\");maybeFinish();}",
  "  else if(m.t===\"error\"){bad(\"服务器错误：\"+m.msg);done();}",
  "};",
  "A.onclose=function(){if(!ended){bad(\"A 端连接提前关闭\");done();}};",
  "setTimeout(function(){if(!ended){bad(\"超时：8 秒内未完成握手（pass=\"+pass+\" fail=\"+fail+\"，A.readyState=\"+(A&&A.readyState)+\" B=\"+(B?B.readyState:\"null\")+\"）\");done();}},8000);",
  "setTimeout(function(){if(!ended)log(\"[3s] A.readyState=\"+(A&&A.readyState)+\" B=\"+(B?B.readyState:\"null\"));},3000);",
  "</script></body></html>"
].join('\n');

/* ---------- 端到端自测用的「游戏页 + 测试脚本」 ----------
   index.html 原样返回，只在 </body> 前插入一个 defer 的 __lantest-boot.js，
   这样 iframe 里跑的就是真实的游戏页面（真实 net.js / prep.js / engine.js）。 */
const LANTEST_FRAME_HTML = (() => {
  let html = '';
  try { html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'); }
  catch (e) { return '<!DOCTYPE html><html><body>index.html 读取失败</body></html>'; }
  const tag = '<scr' + 'ipt defer src="/_dev/__lantest-boot.js"></scr' + 'ipt>';
  return html.indexOf('</body>') >= 0 ? html.replace('</body>', tag + '\n</body>') : html + tag;
})();

/* ---------- 端到端自测页（/__lantest2）：在真实游戏页面上跑完整联机流程 ---------- */
const LANTEST2_HTML = [
  '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>LAN 端到端自测</title>',
  '<style>body{margin:0;font-family:Consolas,monospace;background:#111;color:#ddd;font-size:14px}',
  '#frames{position:fixed;left:0;top:0;width:1920px;height:1080px;z-index:-1}',
  '#panel{position:fixed;right:0;top:0;width:720px;max-height:100vh;overflow:auto;padding:14px;box-sizing:border-box;background:#151515}',
  '.ok{color:#5df09a}.bad{color:#ff7b7b;font-weight:700}.info{color:#8a8a8a}.title{color:#ffd76a;margin-top:6px}',
  'h1{font-size:16px}#verdict{font-size:20px;margin:6px 0}#json{color:#555;font-size:11px;word-break:break-all}',
  'iframe{border:0}</style></head><body>',
  '<div id="panel"><h1>促融共竞 · 联机端到端自测</h1><div id="verdict"></div><div id="log"></div><div id="json"></div></div>',
  '<div id="frames">',
  '  <iframe id="hostFrame" src="/__lantest-frame?screen=home&stage=IG-2&role=host"></iframe>',
  '  <iframe id="guestFrame" src="/__lantest-frame?screen=home&stage=IG-2&role=follower"></iframe>',
  '  <script>',
  'var WAIT=4200;',
  'function drive(id){var f=document.getElementById(id);',
  '  if(!f)return;try{f.contentWindow.postMessage({t:"e2e-go"},"*");}catch(e){console.log("postMessage 失败",e);}}',
  'setTimeout(function(){drive("hostFrame");},WAIT);',
  'setTimeout(function(){drive("guestFrame");},WAIT+150);',
  '<\/script>',
  '</div>',
  '<footer style="padding:10px 16px;color:#666">自测页：两个隐藏 iframe 分别扮演房主(A)与协作者(B)，脚本见 <code>/_dev/__lantest-boot.js</code>。</footer>',
  '<\/body><\/html>'
].join('\n');

/* ==========================================================================
   七、启动
   关键：Windows 上若别的程序已监听 127.0.0.1:PORT，我们绑 0.0.0.0:PORT 仍会「成功」，
   但 localhost 的请求会被对方接走（用户就会打开到别的项目）。所以先真实探测一次。
   ========================================================================== */
const net = require('net');
function portBusy(port, cb) {
  if (!port) return cb(false);
  const sock = net.connect({ host: '127.0.0.1', port: port });
  let done = false;
  const fin = (busy) => { if (done) return; done = true; try { sock.destroy(); } catch (e) {} cb(busy); };
  sock.on('connect', () => fin(true));
  sock.on('error', () => fin(false));
  sock.setTimeout(600, () => fin(false));
}

/* 端口候选：显式指定的端口排第一（CR_PORT / --port / 位置参数），其余是「本机自测」用的备选。
   云端把 CR_STRICT_PORT=1 打开就不会再换端口（换端口会让反代指向空气）。 */
const EXPLICIT_PORT = !!(argVal('port') || process.env.CR_PORT || positionalPort() !== undefined);
const CANDIDATES = [PORT].concat(STRICT_PORT ? [] : [8787, 8899, 8917, 9021, 9123, 18987, 0].filter(function (x) { return x !== PORT; }));
let idx = 0, opened = false;

function banner(port) {
  const ips = [];
  Object.values(require('os').networkInterfaces()).forEach(list => (list || []).forEach(n => { if (n.family === 'IPv4' && !n.internal) ips.push(n.address); }));
  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║   促融共竞 #2 · 本地复刻 已启动              ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
  const base = (process.env.CR_BASE_URL || '').replace(/\/+$/, '');
  const local = base || ('http://' + ((HOST === '0.0.0.0' || HOST === '::') ? '127.0.0.1' : HOST) + ':' + port);
  console.log('  监听     :  ' + HOST + ':' + port + '（静态根 ' + ROOT + '）');
  console.log('  本机地址 :  ' + local + (HTTP_PREFIX || ''));
  if (!base) ips.forEach(ip => console.log('  局域网   :  http://' + ip + ':' + port + (HTTP_PREFIX || '') + '   ← 把这个发给你的协作者'));
  console.log('');
  console.log('  联机方式 :  打开页面 → 「局域网联机」→ 一方创建房间，另一方输入房间号加入');
  console.log('  联机协议 :  v' + PROTO_VERSION + '（最低 v' + PROTO_MIN + '）· 心跳 ' + HEARTBEAT_MS + 'ms · 超时 ' + IDLE_TIMEOUT_MS + 'ms · 重连窗口 ' + GRACE_MS + 'ms');
  console.log('  联机探针 :  ' + local + (HTTP_PREFIX || '') + '/__lanproto');
  console.log('  健康检查 :  ' + local + (HTTP_PREFIX || '') + '/__health');
  if (PREVIEW) console.log('  预览版   :  ' + local + (HTTP_PREFIX || '') + '/index.html?preview=1   ← 给外部看的干净版（工程模式关）');
  else console.log('  预览版   :  ' + local + (HTTP_PREFIX || '') + '/index.html?preview=1');
  console.log('');
  console.log('  关闭本窗口即可结束服务。');
  console.log('');
  return local + '/';
}

function openBrowser(url) {
  if (opened) return; opened = true;
  try {
    const cp = require('child_process');
    if (process.platform === 'win32') cp.exec('start "" "' + url + '"', { shell: 'cmd.exe' });
    else if (process.platform === 'darwin') cp.exec('open "' + url + '"');
    else cp.exec('xdg-open "' + url + '"');
  } catch (e) {}
}

function next() {
  if (idx >= CANDIDATES.length) { console.error('  [错误] 没有可用端口，请手动指定：node server.js --port=9527'); process.exit(1); }
  const port = CANDIDATES[idx++];
  portBusy(port, (busy) => {
    if (busy) { console.log('  端口 ' + port + ' 已被其他程序占用，换一个...'); return next(); }
    listen(port);
  });
}

function listen(port) {
  const onError = (e) => {
    if (e.code === 'EADDRINUSE') {
      if (STRICT_PORT && idx >= CANDIDATES.length) { console.error('  [错误] 端口 ' + port + ' 已被占用（CR_STRICT_PORT 已开启，不再自动换端口）'); process.exit(1); }
      console.log('  端口 ' + port + ' 绑定失败，换一个...'); setTimeout(next, 30);
    }
    else { console.error('  [错误] ' + e.message); process.exit(1); }
  };
  const onListen = () => {
    server.removeListener('error', onError);
    const real = server.address().port;
    const url = banner(real);
    const openUrl = PREVIEW ? url + 'index.html?preview=1' : url;
    if (OPEN_BROWSER && !process.env.CR_NO_OPEN) setTimeout(() => openBrowser(openUrl), 350);
  };
  server.once('error', onError);
  server.once('listening', onListen);
  server.listen(port, HOST);
}
next();
