/* ==========================================================================
   促融共竞 · 房间大厅(界面1) + 选图(界面2) + 关卡详情弹窗(界面3)
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, $ = w.K.$, clear = w.K.clear;
  var CR = w.CR, C = w.UICommon;

  /* ==========================================================================
     局域网联机：房间状态读取 / 房主标识
     ========================================================================== */
  /** 角色标识样式（就地注入 <style>，不改 css/*.css 避免与并行改动冲突） */
  var ROLE_CSS = '@keyframes crHostPulse{0%,100%{box-shadow:0 0 0 0 rgba(26,62,200,.65)}'
    + '50%{box-shadow:0 0 0 6px rgba(26,62,200,0)}}';
  if (typeof document !== 'undefined' && !document.getElementById('crRoleCss')) {
    var stEl = document.createElement('style');
    stEl.id = 'crRoleCss'; stEl.textContent = ROLE_CSS;
    document.head.appendChild(stEl);
  }
  /** 联机房主徽章：亮蓝 + 呼吸光晕 */
  function hostChip(txt, small) {
    return h('span', {
      title: '房主：项目 / 地图 / 模式的改动会同步给协作者',
      style: 'display:inline-flex;align-items:center;gap:6px;background:var(--ef-signal);color:var(--ef-signal-ink);'
        + 'font-weight:800;border-radius:0;letter-spacing:.14em;box-shadow:inset 0 0 0 1px var(--ef-ink);'
        + (small ? 'font-size:13px;padding:2px 9px;' : 'font-size:15px;padding:4px 13px;')
        + ';animation:crHostPulse 1.8s ease-out infinite'
    }, '房主 ' + (txt || ''));
  }
  /** 联机协作者徽章：中性灰 */
  function guestChip(txt, small) {
    return h('span', {
      title: '协作者：项目 / 地图 / 模式由房主决定',
      style: 'display:inline-flex;align-items:center;gap:6px;background:var(--ef-ink);color:#fff;font-weight:700;'
        + 'border-radius:0;letter-spacing:.14em;'
        + (small ? 'font-size:13px;padding:2px 9px;' : 'font-size:15px;padding:4px 13px;')
    }, '协作者 ' + (txt || ''));
  }
  /** 联机对局中（房间里有两个人）；单机时恒为 false */
  function lanOn() { return !!(CR.lan && CR.lan.active); }
  /** 本机是否可以改项目 / 地图 / 模式（单机恒为真） */
  function canEdit() { return !lanOn() || !!CR.lan.isHost; }
  /** 非房主试图改图时的统一提示 */
  function denyEdit() { w.K.toast('联机中：项目 / 地图 / 模式由房主决定，请等待房主选择', 3200); return false; }
  /** 服务器权威的房间配置；未联机时用本机 CR.room 兜底（此时没有任何「等待房主」文案） */
  function lanRoom() {
    var st = (CR.lan && CR.lan.state && CR.lan.state()) || null;
    if (st && st.players) return st;
    return { project: CR.room.project, diff: CR.room.diff, stageId: CR.room.stageId, mode: CR.room.mode,
             players: { A: null, B: null } };
  }
  /** 服务器推来的选图 / 项目 / 模式改动 → 刷新界面（不需要刷新页面） */
  CR.roomCfgChanged = function (room) {
    var s = (room && room.players) ? room : ((CR.lan && CR.lan.state && CR.lan.state()) || room);
    if (!s) return false;
    var changed = false;
    ['project', 'diff', 'stageId', 'mode'].forEach(function (k) {
      if (typeof s[k] === 'string' && s[k] && CR.room[k] !== s[k]) { CR.room[k] = s[k]; changed = true; }
    });
    return changed;
  };
  /** 上一次已绘制的「房间里有哪些人」签名：人数 / 身份 / 昵称变了也必须重绘 */
  var _playersSig = '';
  function playersSig(st) {
    if (!st || !st.players) return '';
    return ['A', 'B'].map(function (k) {
      var p = st.players[k];
      return p ? (k + ':' + p.id + ':' + p.role + ':' + p.name + ':' + (p.ready ? 1 : 0) + ':' + (p.inPrep ? 1 : 0)) : (k + ':-');
    }).join('|');
  }
  if (CR.lan && CR.lan.on) {
    /* 服务器权威状态变了（选图 / 有人加入 / 昵称 / 准备）→ 就地重绘当前房间界面，不需要刷新页面 */
    w.K.listen('lan', function (d) {
      if (!d) return;
      if (d.t !== 'state' && d.t !== 'peerJoined' && d.t !== 'peerLeft' && d.t !== 'ready') return;
      var st = (d.state || (CR.lan.state && CR.lan.state()));
      var cfgChanged = CR.roomCfgChanged(st);
      var sig = playersSig(st);
      var pChanged = (sig !== _playersSig);
      _playersSig = sig;
      if (!cfgChanged && !pChanged) return;
      var inst = w.Router.get && w.Router.get('room');
      if (inst && inst.refresh && w.Router.current() === 'room') inst.refresh();
    });
  }

  /* ---------------- 关卡数据访问 ---------------- */
  /** PRTS 关卡代号 → 官方关卡文件 id 的候选集合
     （官方 stage_table 把 ex / rm-ex / fortress-ex 等难度关卡指回同名普通关卡文件） */
  function codeCands(code) {
    var base = String(code).replace(/-/g, '_');
    var out = [code, base];
    function add(c) { if (c && out.indexOf(c) < 0) out.push(c); }
    add(base);
    add(base.replace(/_rm_ex(\d)/, '_rm$1'));
    add(base.replace(/_ex_(.+)$/, '_$1'));
    add(base.replace(/_ex(\d+)$/, '_$1'));
    add(base.replace(/_fortress_ex_/, '_fortress_'));
    add(base.replace(/_fortress_/, '_fortress_'));
    add(base.replace(/_hard_raft$/, '_raft'));
    add(base.replace(/_ex_raft$/, '_raft'));
    add(base.replace(/_hard_football$/, '_football'));
    add(base.replace(/_ex_football$/, '_football'));
    add(base.replace(/_tr(\d+)$/, '_tr$1'));
    // 障碍漂航：官方把玩法地图拆成 raftlevels 子关卡
    add(base + '_normal_basic');
    add(base.replace(/_raft$/, '_raft_normal_basic'));
    add(base.replace(/_ex_raft$/, '_raft_ex_basic'));
    add(base.replace(/_hard_raft$/, '_raft_hard_basic'));
    add(base.replace(/_tr02$/, '_raft_tr_basic'));
    add(base.replace(/^act2multi_raft$/, 'act2multi_raft_normal_basic'));
    // 再对每个候选做一次 '-' 还原
    out.slice().forEach(function (c) { add(c.replace(/_/g, '-')); });
    return out;
  }
  CR.codeCands = codeCands;
  CR.LevelData = function (stageId) {
    var meta = w.CR_LEVEL_BY_ID[stageId];
    if (!meta) meta = w.CR_LEVELS[0];
    var raw = null;
    // 障碍漂航的官方航段单独放在 data/gd-raft.js（48 个 40×40 海图），与主关卡表合并查找
    if (w.GD_LEVELS || w.GD_LEVELS_RAFT) {
      if (!w.GD_LEVELS_ALL) w.GD_LEVELS_ALL = (w.GD_LEVELS || []).concat(w.GD_LEVELS_RAFT || []);
      var ALL = w.GD_LEVELS_ALL;
      var cands = codeCands(meta.code);
      // 精确命中优先，其次按下划线归一化比较
      for (var k = 0; k < cands.length && !raw; k++) {
        for (var i = 0; i < ALL.length; i++) {
          if (ALL[i].id === cands[k]) { raw = ALL[i]; break; }
        }
      }
      if (!raw) {
        for (var k2 = 0; k2 < cands.length && !raw; k2++) {
          var norm = cands[k2].replace(/-/g, '_');
          for (var j = 0; j < ALL.length; j++) {
            if (ALL[j].id.replace(/-/g, '_') === norm) { raw = ALL[j]; break; }
          }
        }
      }
    }
    /* 【第 52 轮修正】这里原来对 routes 做了一次 y 翻转，依据是"翻转后终点落在 end 方块、路径点落在
       可通行格的命中率都大幅上升"。但那是在**旧的 grid 行序是错的（上下颠倒）**时测的 —— 当时翻转
       routes 是为了去迁就错误的 grid。第 50 轮已把 grid / goals 校正为官方行序（逐格 100% 一致、
       目标点 135/135 落在官方 end 格），原始 routes 本身就是官方行序（路径点落在官方可通行格 98.4%），
       再翻就反而与地图错位了，因此这里不再翻转。 */
    if (raw) raw.__flipY = 1;   // 仅作标记，说明"已确认无需翻转"
    return { meta: meta, raw: raw };
  };
  /** 按**关卡 code** 取关卡数据（障碍漂航的官方航段用 id 直接寻址）
      meta 不参与查找，调用方沿用当前比赛项目的 meta */
  CR.LevelDataByCode = function (code) {
    if (!w.GD_LEVELS_ALL) w.GD_LEVELS_ALL = (w.GD_LEVELS || []).concat(w.GD_LEVELS_RAFT || []);
    var ALL = w.GD_LEVELS_ALL, raw = null;
    var cands = codeCands(code);
    for (var k = 0; k < cands.length && !raw; k++) {
      for (var i = 0; i < ALL.length; i++) if (ALL[i].id === cands[k]) { raw = ALL[i]; break; }
    }
    if (!raw) {
      for (var k2 = 0; k2 < cands.length && !raw; k2++) {
        var norm = cands[k2].replace(/-/g, '_');
        for (var j = 0; j < ALL.length; j++) {
          if (ALL[j].id.replace(/-/g, '_') === norm) { raw = ALL[j]; break; }
        }
      }
    }
    /* 同上：不再翻转 routes（原始数据已是官方行序）。这里原本还有一份同样的补偿性翻转，
       第 52 轮地图行序校正后一并移除。 */
    if (raw) raw.__flipY = 1;
    return { meta: null, raw: raw };
  };
  /** 该关卡在本地是否真的有关卡数据 */
  CR.hasLevelData = function (stageId) {
    var d = CR.LevelData(stageId); return !!(d.raw && d.raw.grid);
  };
  /** 按项目/难度筛选关卡 */
  CR.levelsOf = function (project, diff) {
    return w.CR_LEVELS.filter(function (l) { return l.project === project && l.diff === diff; });
  };
  CR.diffInfo = function (k) {
    var d = w.CR.meta.diffs; for (var i = 0; i < d.length; i++) if (d[i].key === k) return d[i];
    return { key: k, cn: '训练场', color: '#7a7a7a' };
  };
  CR.projInfo = function (k) {
    var d = w.CR.meta.projects; for (var i = 0; i < d.length; i++) if (d[i].key === k) return d[i];
    return d[0];
  };
  /** 关卡解锁（第 7 日 + 嘉奖印章门槛）
      第 97 轮：**工程模式（?eng=1，默认开）下全部放行**，供验收逐关进入；
      ?eng=0 时回到正式口径（下面的印章门槛原样生效）。 */
  CR.levelLocked = function (l) {
    if (CR.engOn && CR.engOn()) return false;
    if (l.diff === 'train') return false;
    var S = w.Store.S;
    var seals = 0;
    for (var k in S.stamps) seals += S.stamps[k] || 0;
    if (l.project === 'normal') {
      if (l.diff === 'advanced') return seals < 9;
      if (l.diff === 'expert') return seals < 18;
    }
    if (l.project === 'boating') {
      if (l.diff === 'advanced') return seals < 3;
      if (l.diff === 'expert') return seals < 6;
    }
    if (l.project === 'fortress') {
      if (l.diff === 'advanced') return seals < 6;
      if (l.diff === 'expert') return seals < 12;
    }
    return false;
  };

  /* ---------------- 暂未启用的玩法（数据全部保留，只禁止进入） ----------------
     用户验收反馈：障碍漂航 / 阵地足球 手感与规则仍有大问题，本轮先封存，
     关卡数据、玩法代码、素材一律不删；选到这两个玩法的关卡时给统一弹窗。 */
  CR.SEALED = { boating: '障碍漂航', soccer: '阵地足球' };
  /** 封存玩法（障碍漂航 / 阵地足球）：工程模式下同样放行，方便一并验收 */
  CR.levelSealed = function (l) {
    if (CR.engOn && CR.engOn()) return false;
    return !!(l && CR.SEALED[l.project]);
  };
  CR.sealedNotice = function (cn) {
    var name = cn || '该玩法';
    w.K.modal({
      title: '正在开发，敬请期待',
      width: 640,
      body: h('div', { style: 'font-size:20px;line-height:1.9;color:var(--dk-text-2)' },
        h('div', { style: 'font-size:26px;font-weight:800;color:#e6004c;margin-bottom:10px' }, name + ' · 暂未开放'),
        h('div', null, '该玩法的规则与手感仍在打磨中，为了避免给你不完整的体验，本轮暂时封存。'),
        h('div', { style: 'margin-top:8px;color:var(--ef-ink-3);font-size:17px' }, '（相关关卡数据、玩法代码与素材全部保留，不会删除，修好后原样放出。）'),
        h('div', { style: 'margin-top:14px' }, '现在可以先玩：常规项目 · 堡垒守御 · 训练场。')),
      buttons: [{ label: '知道了', kind: 'primary' }]
    });
  };

  /** 资源是否存在（同源 HEAD，结果缓存） */
  CR.assetExists = function (url) {
    if (!w.__PREVIEW_OK) w.__PREVIEW_OK = {};
    if (w.__PREVIEW_OK[url] !== undefined) return w.__PREVIEW_OK[url] === 1;
    try {
      var x = new XMLHttpRequest(); x.open('HEAD', url, false); x.send();
      w.__PREVIEW_OK[url] = (x.status === 200 || x.status === 0) ? 1 : 0;
    } catch (e) { w.__PREVIEW_OK[url] = 0; }
    return w.__PREVIEW_OK[url] === 1;
  };

  /** 官方地图缩略图（小图）：multi_v3_<赛季>-<后缀>_preview */
  CR.mapPreview = function (meta) {
    if (!meta || !meta.code) return null;
    var m = /^act(\d)multi_(.+)$/.exec(meta.code);
    if (!m) return null;
    var season = m[1] === '2' ? '02' : '01';
    var suffix = m[2];
    var cands = [suffix];
    if (suffix.indexOf('rm-ex') === 0) cands.push('rm' + suffix.slice(5));
    else if (suffix.indexOf('fortress-ex-') === 0) cands.push('fortress-' + suffix.slice(11));
    else if (suffix.indexOf('ex-') === 0) cands.push(suffix.slice(3));
    else if (suffix.indexOf('ex') === 0) cands.push(suffix.slice(2));
    /* 官方缩略图里缺失的几张（漂流艇 / 堡垒守御 / 足球）：用同类地图的高清底图顶上。
       否则这些卡片会退化成 canvas 手绘的深色块，看上去就是"全黑"。 */
    var ext = [];
    if (/^raft_tr/.test(suffix)) {
      var mt = /^IG-TR-(\d+)$/.exec(meta.id || '');
      if (mt) ext.push('tr0' + mt[1]);
    }
    if (/^raft_/.test(suffix)) { if (/hard/.test(suffix)) ext.push('hard-raft'); ext.push('raft'); }
    if (/^fortress-ex-/.test(suffix)) ext.push(suffix.replace(/^fortress-ex-/, 'fortress-'));
    if (/football/.test(suffix)) ext.push('football');
    ext.forEach(function (e) { if (e && cands.indexOf(e) < 0) cands.push(e); });
    var i;
    for (i = 0; i < cands.length; i++) {
      var url = 'assets/ui/multi/multi_v3_' + season + '-' + cands[i] + '_preview.png';
      if (CR.assetExists(url)) return url;
    }
    for (i = 0; i < cands.length; i++) {
      var hd0 = 'assets/maps/hd/multi_v3_' + season + '-' + cands[i] + '.png';
      if (CR.assetExists(hd0)) return hd0;
    }
    return null;
  };

  /** 高清底图（4x + 抠掉官方预览自带的红/绿区域标记）：
      assets/maps/hd/multi_v3_<赛季>-<后缀>.png；缺失时回退官方小图 */
  CR.mapPreviewHD = function (meta) {
    var base = CR.mapPreview(meta);
    if (/[?&]hdmap=0/.test(w.location.search)) return base;
    if (!base) return null;
    var hd = 'assets/maps/hd/' + base.split('/').pop().replace(/_preview\.png$/, '') + '.png';
    return CR.assetExists(hd) ? hd : base;
  };

  /* ==========================================================================
     地图预览：把关卡 grid 画成官方风格缩略图
     ========================================================================== */
  CR.drawPreview = function (cv, level, opt) {
    opt = opt || {};
    var g = level && level.grid;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    // 背景（官方缩略图底色：冷灰蓝）
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#e9e6e1'); bg.addColorStop(1, '#d6d2cb');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    if (!g || !g.length) {
      ctx.fillStyle = 'rgba(60,60,70,.45)';
      ctx.font = '28px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('暂无地图数据', W / 2, H / 2);
      return;
    }
    var rows = g.length, cols = g[0].length;
    var pad = 18;
    var cw = (W - pad * 2) / cols, ch = (H - pad * 2) / rows;
    var cs = Math.min(cw, ch);
    var ox = (W - cs * cols) / 2, oy = (H - cs * rows) / 2;
    for (var y = 0; y < rows; y++) for (var x = 0; x < cols; x++) {
      var c = g[y][x]; var hi = c[1] === 1, pass = c[3] !== 0;
      var col;
      if (!pass) col = '#5b6068';            // 不可通行 / 深渊
      else if (hi) col = '#f2efe9';          // 高台
      else col = '#b9b2a6';                  // 地面
      ctx.fillStyle = col;
      ctx.fillRect(ox + x * cs, oy + y * cs, cs - 0.5, cs - 0.5);
      // 地面纹理：细网格 + 随机噪点，避免大片纯色看起来像坏图
      if (pass) {
        ctx.fillStyle = hi ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.30)';
        ctx.fillRect(ox + x * cs + 1, oy + y * cs + 1, cs - 3, cs - 3);
        ctx.fillStyle = hi ? 'rgba(120,110,100,.10)' : 'rgba(90,80,70,.16)';
        var step = Math.max(3, Math.floor(cs / 5));
        for (var nx = 0; nx < 4; nx++) {
          var px2 = ox + x * cs + ((x * 7 + nx * step) % Math.max(2, Math.floor(cs - 3)));
          var py2 = oy + y * cs + ((y * 5 + nx * step * 2) % Math.max(2, Math.floor(cs - 3)));
          ctx.fillRect(px2, py2, 1.6, 1.6);
        }
      }
      if (hi) { ctx.fillStyle = 'rgba(40,40,50,.30)'; ctx.fillRect(ox + x * cs, oy + (y + 1) * cs - cs * 0.2, cs - 0.5, cs * 0.2); }
    }
    // 敌方出生点（红门）
    var spawns = level.spawns || [];
    var seenS = {};
    spawns.forEach(function (s) {
      var p = (level.routes && level.routes[s.routeIndex || 0] || {}).pts;
      if (!p || !p.length) return;
      var k = p[0].join(',');
      if (seenS[k]) return; seenS[k] = 1;
      drawDoor(ctx, ox + p[0][0] * cs + cs / 2, oy + p[0][1] * cs + cs / 2, cs * 0.9, '#e8404a');
    });
    // 我方目标点（蓝门）—— 取所有路线终点
    var seenE = {};
    (level.routes || []).forEach(function (r) {
      if (!r.pts || !r.pts.length) return;
      var e = r.pts[r.pts.length - 1]; var k = e.join(',');
      if (seenE[k]) return; seenE[k] = 1;
      drawDoor(ctx, ox + e[0] * cs + cs / 2, oy + e[1] * cs + cs / 2, cs * 0.9, '#3fc8f5');
    });
    // 网格细缝
    ctx.strokeStyle = 'rgba(40,40,50,.16)'; ctx.lineWidth = 1;
    for (var i2 = 0; i2 <= cols; i2++) { ctx.beginPath(); ctx.moveTo(ox + i2 * cs, oy); ctx.lineTo(ox + i2 * cs, oy + rows * cs); ctx.stroke(); }
    for (var j2 = 0; j2 <= rows; j2++) { ctx.beginPath(); ctx.moveTo(ox, oy + j2 * cs); ctx.lineTo(ox + cols * cs, oy + j2 * cs); ctx.stroke(); }
  };
  function drawDoor(ctx, cx, cy, s, color) {
    var hw = s * 0.5, hh = s * 0.42;
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, s * 0.10);
    ctx.shadowColor = color; ctx.shadowBlur = s * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy + hh * 0.25);
    ctx.lineTo(cx - hw, cy - hh * 0.55);
    ctx.lineTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy - hh * 0.55);
    ctx.lineTo(cx + hw, cy + hh * 0.25);
    ctx.lineTo(cx, cy + hh * 0.7);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy + hh * 0.25); ctx.lineTo(cx, cy - hh * 0.18); ctx.lineTo(cx + hw, cy + hh * 0.25);
    ctx.moveTo(cx, cy - hh * 0.18); ctx.lineTo(cx, cy + hh * 0.7);
    ctx.stroke();
    ctx.restore();
  }

  /* ==========================================================================
     房间大厅 / 选图
     ========================================================================== */
  function build() {
    var el = h('div');
    var view = 'lobby';
    var host = h('div', { style: 'position:absolute;inset:0' });
    el.appendChild(host);

    var topstrip = h('div.topstrip');
    el.appendChild(topstrip);
    el.appendChild(C.marquee());

    function renderTop() {
      clear(topstrip);
      var lan = CR.lan;
      var lanOn = !!(lan && lan.active);
      var left = [];
      if (view === 'pick') {
        left.push(h('span', { style: 'color:#fff' }, fmtCd() + ' 后赛事自动关闭'));
        left.push(h('span', { style: 'color:var(--ef-ink-3)' }, '· 当前地图 ' + lanRoom().stageId));
        left.push(h('span.dim', lan && lan.online
          ? ('当前延迟 ' + (lan.ping() > 0 ? lan.ping() + 'ms' : '--ms'))
          : '当前延迟 15ms'));
      } else {
        left.push(h('img.ts-logo', { src: 'assets/logo02.png' }));
        left.push(h('span.live', 'LIVE'));
        left.push(h('b', 'PRIVATE ROOM'));
      }
      left.push(h('div.grow'));
      // 联机身份徽章（房主 / 协作者）：单机时不显示，保持原样
      if (lanOn) left.push(lan.isHost ? hostChip('A 位') : guestChip('B 位'));
      // 工程模式角标（?eng=0 时不渲染）
      if (view === 'pick' && CR.engBadge) {
        left.push(h('button.ak-pill', {
          style: 'cursor:pointer;border:0;font-family:inherit;background:var(--ef-signal);color:var(--ef-signal-ink);box-shadow:inset 0 0 0 1px var(--ef-ink)',
          title: '返回项目选择（休息室）', onclick: function () { view = 'lobby'; render(); }
        }, '‹ 返回项目选择'));
      }
      var eb = CR.engBadge ? CR.engBadge() : null;
      if (eb) left.push(eb);
      // 局域网联机入口 / 状态
      left.push(h('button.ak-pill' + (lanOn ? '' : '.grey'), {
        style: 'cursor:pointer;border:0;font-family:inherit;' + (lanOn ? 'background:var(--ef-signal);color:var(--ef-signal-ink);box-shadow:inset 0 0 0 1px var(--ef-ink);' : ''),
        onclick: function () { lan && lan.panel(); },
        title: '局域网联机：创建房间 / 输入房间号加入'
      }, lanOn ? ('● 联机中 · ' + lan.ST.code + ' · ' + (lan.isHost ? '房主A' : '协作者B')) : '⇄ 局域网联机'));
      left.push(h('span.dim', '房间编号'));
      left.push(h('b', { style: 'letter-spacing:.16em' }, CR.room.code));
      left.push(h('button.ak-pill.tealbtn', { onclick: function () { C.copy(CR.room.code); } }, '复制'));
      // 关闭房间：断开联机、换房间号并回大厅（原版右上角的 ✕）
      left.push(h('button.ak-pill', {
        style: 'cursor:pointer;border:0;font-family:inherit;background:#e6004c;color:#fff;margin-left:6px',
        title: '关闭房间并返回大厅',
        onclick: function () { leaveRoom(); }
      }, '✕ 关闭房间'));
      left.forEach(function (x) { topstrip.appendChild(x); });
    }
    function fmtCd() {
      var s = Math.max(0, CR.room.alive | 0);
      return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
    }

    function render() {
      renderTop();
      clear(host);
      if (view === 'lobby') renderLobby(); else renderPick();
      if (lanOn()) CR.roomCfgChanged(CR.lan.state());   // 每次重绘都与服务器权威状态对齐
    }

  /* ==========================================================================
     席位显示（第 94 轮修正）
     --------------------------------------------------------------------------
     缺陷：无论联机与否，房间都无条件渲染 CR.mate 那一张席位卡；而 CR.mate 的初值
     是一份写死的 AI 资料（common.js: isAI:true「沙丁鱼罐头」）。于是「刚进房间、
     房间里根本没有对端」时，界面也在假装有个队友在座。
     规则（与本轮验收一致）：
       · 只有**单机 AI 协作**流程（match.js 三段匹配成功后置 CR.mate.isAI=true 再进房间）
         才允许显示 AI 队友；此时席位卡带 .is-collab，便于探针区分。
       · 其余情况若房间里没有对端（CR.lan 未激活 / 未联机 / 对端未加入），
         队友席位必须是**空态**：显示「等待协作者加入」+ 邀请方式（房间号 / 复制 / 邀请）。
       · 联机且对端在线时显示真实对端资料（服务器权威 state 已写进 CR.mate）。
     单机 AI 流程不受影响：把 isAI 清掉即回到空态。
     ========================================================================== */
  /** 当前是否处于「单机 AI 协作」流程 */
  function isAiMate() { return !!(CR.mate && CR.mate.isAI); }
  /** 房间里是否真的有对端 */
  function hasPeer() {
    if (!lanOn()) return false;
    if (CR.lan.peerOnline) return true;
    var st = CR.lan.state && CR.lan.state();
    return !!(st && st.count === 2);
  }
  /** 联机入口：能连服务器就直接建房，否则退回落地的联机面板 */
  CR.lanInviteThen = function (after) {
    var lan = CR.lan;
    if (!lan) { w.K.toast('联机模块未加载', 2600); return false; }
    function done() { if (typeof after === 'function') after(); }
    try {
      if (lan.active) { lan.panel(); done(); return true; }
      lan.createRoom({ onError: function (msg) { w.K.toast('建房失败：' + (msg || '未知原因'), 3600); lan.panel(); done(); } });
      setTimeout(done, 1200);      // 服务器回包由 lan 的 'created' 事件触发重绘
      return true;
    } catch (e) { lan.panel(); done(); return true; }
  };
  /** 重绘当前房间界面（空席位里的引导按钮用） */
  function refreshRoom() { var r = w.Router.get && w.Router.get('room'); if (r && r.refresh) r.refresh(); }
  /** 空席位：等待协作者加入 + 邀请方式（绝不出现 AI / 人机字样） */
  function emptyMateSeat(title) {
    var card = h('div.seatcard.seat-empty', { 'data-mate-seat': 'empty', 'aria-label': '队友席位：等待协作者加入' });
    var invite = h('div.se-invite',
      h('div', { style: 'flex:1 1 auto;min-width:0' },
        h('div.iv-lbl', 'Invite Code'),
        h('div.iv-code', String(CR.room.code || '——————'))),
      h('button.ef-btn.sm.signal', {
        type: 'button', title: '复制房间号发给协作者（局域网：同一 Wi-Fi 打开同一地址）',
        onclick: function (e) { if (e && e.stopPropagation) e.stopPropagation(); C.copy(CR.room.code); }
      }, '复制'));
    var inviteBtn = h('button.ef-btn.sm.ghost', {
      type: 'button', title: '创建联机房间并打开联机面板',
      onclick: function (e) { if (e && e.stopPropagation) e.stopPropagation(); CR.lanInviteThen(); }
    }, '⇄ 邀请协作者');
    /* 邀请三步 = 空态引导：自带「不再提示」（关掉后只留一行「显示邀请步骤」可随时恢复） */
    var stepsOff = CR.Guide && CR.Guide.isOff('room-empty-steps');
    var stepsEl = stepsOff
      ? h('button.ef-never', { type: 'button', id: 'room-empty-steps-show',
          onclick: function (e) { if (e && e.stopPropagation) e.stopPropagation(); CR.Guide.show('room-empty-steps'); refreshRoom(); } }, '显示邀请步骤')
      : h('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:7px;width:100%' },
          h('div.se-steps',
            h('div', null, '1. 点「邀请协作者」建房（或用上面的房间号）'),
            h('div', null, '2. 让对方打开本机地址 → 输入房间号加入'),
            h('div', null, '3. 对端加入后这里会自动显示对方资料')),
          h('button.ef-never', { type: 'button', id: 'room-empty-steps-never',
            title: '以后不再显示邀请步骤（房间号与按钮会保留）',
            onclick: function (e) { if (e && e.stopPropagation) e.stopPropagation(); CR.Guide.off('room-empty-steps'); refreshRoom(); } },
            '不再提示邀请步骤'));
    card.appendChild(h('div.se-body',
      h('img.se-ic', { src: 'assets/ui/multi/char_empty_state.png', alt: '', 'aria-hidden': 'true' }),
      h('div.se-t', title || '等待协作者加入'),
      h('div.se-en', 'Waiting for co-operator'),
      invite,
      stepsEl,
      inviteBtn));
    return card;
  }
  /** 队友席位：单机 AI → 资料卡（.is-collab）；联机有对端 → 资料卡；否则 → 空态 */
  function mateSeat(opts) {
    opts = opts || {};
    if (isAiMate()) return C.seatCard(CR.mate, { role: opts.role, isCollabTeam: true, checked: !!opts.checked, onChat: opts.onChat });
    if (hasPeer()) {
      var p = CR.mate;
      try {
        var st = CR.lan && CR.lan.state && CR.lan.state();
        var pp = st && st.players && st.players[CR.lan.peerSide];
        if (pp) { p = { name: pp.name || '协作者', tag: '', id: pp.id || '—', lv: CR.mate.lv || 120, ready: !!pp.ready }; }
      } catch (e) { }
      return C.seatCard(p, { role: opts.role, checked: !!opts.checked, onChat: opts.onChat, onKick: opts.onKick });
    }
    return emptyMateSeat(opts.title);
  }

    /* ---------- 界面1：房间大厅 ---------- */
    function renderLobby() {
      host.appendChild(h('div.raceBG'));
      host.appendChild(h('div.watermark', { style: 'left:120px;top:220px;font-size:130px;transform:rotate(-4deg)' }, 'ICEBREAKER GAMES'));
      /* 左栏：席位区标题条（97 轮：原来两张席位卡直接贴在左上角，没有任何栏目标题与节奏） */
      host.appendChild(h('div.rm-seats-head',
        h('b', '出战席位'),
        h('span.ef-kicker', 'Squad Seats')));
      host.appendChild(C.seatCard(CR.me, { me: true, role: (lanOn() ? (CR.lan.isHost ? '房主' : '协作者') : undefined) }));
      var s1 = host.querySelector('.seatcard');
      s1.style.top = '128px';
      host.appendChild(mateSeat({
        role: lanOn() ? (CR.lan.isHost ? '协作者' : '房主') : undefined,
        onKick: kickPeer, onChat: chat,
        title: '等待协作者加入'
      }));
      var s2 = host.querySelectorAll('.seatcard')[1];
      s2.style.top = '498px';
      /* 操作提示（就地、可关闭 / 可不再提示）——房间左栏的两条引导 */
      var tipHost = h('div', { style: 'position:absolute;left:640px;top:912px;width:1080px;display:flex;gap:12px;z-index:3' });
      [C.tip({
        id: 'room-invite', plain: true, ic: '↗',
        text: '把房间号发给协作者，对方在本机地址里输入即可加入。'
      }), C.tip({
        id: 'room-pick', ic: '⇄',
        text: '「选择项目」进选图；选图页可随时 <b>返回项目选择</b>。'
      })].forEach(function (t) { if (t) { t.style.flex = '1 1 0'; t.style.minWidth = '0'; tipHost.appendChild(t); } });
      if (tipHost.children.length) host.appendChild(tipHost);

      /* 项目选择主面板（第 94 轮：原「蓝色大屏」是纯色 #2e9be8 大块，与终末地的
         「纸 + 墨 + 一条信号黄」完全不是一套；这里换成官方官网式标题块：
         墨黑 header + 宽字距拉丁小标签 + 大号中文标题 + 细黑分隔线 + 直角按钮）。 */
      var proj = CR.projInfo(CR.room.project);
      var lane = lanOn() ? (CR.lan.isHost ? 'A' : 'B') : '—';
      var panel = h('div', { id: 'room-project-panel', 'data-project': CR.room.project, style:
        'position:absolute;left:640px;top:150px;width:1080px;height:620px;background:var(--ef-paper-2);' +
        'border:1px solid var(--ef-ink);overflow:hidden' },
        /* header：墨黑底 + 信号黄底线 */
        h('div', { style: 'height:72px;background:var(--ef-ink);display:flex;align-items:center;gap:18px;padding:0 26px;' +
          'border-bottom:3px solid var(--ef-signal)' },
          h('div', { style: 'width:44px;height:44px;background:var(--ef-signal);color:var(--ef-signal-ink);display:flex;' +
            'align-items:center;justify-content:center;font-weight:800;font-size:22px' }, '共'),
          h('b', { style: 'color:#fff;font-size:23px;letter-spacing:.04em' }, '备战休息室 · 项目选择'),
          h('span', { style: 'color:rgba(255,255,255,.5);font-size:12px;letter-spacing:.34em;text-transform:uppercase' }, 'Select Project'),
          h('div.grow'),
          h('span', { style: 'color:rgba(255,255,255,.62);font-size:12px;letter-spacing:.2em;text-transform:uppercase' },
            'LANE ' + lane + '　/　' + String(CR.room.code || '——'))),
        /* body */
        h('div', { style: 'position:absolute;inset:72px 0 0 0;padding:34px 40px;display:flex;flex-direction:column' },
          /* 技术标注：项目编号 / 地图 / 模式 */
          h('div', { style: 'display:flex;align-items:center;gap:26px;font-size:11px;letter-spacing:.2em;' +
            'text-transform:uppercase;color:var(--ef-ink-3)' },
            h('span', null, 'Project / ' + String(proj.key || '').toUpperCase()),
            h('span', null, 'Map / ' + String(CR.room.stageId || '—')),
            h('span', null, 'Mode / ' + (CR.room.mode === 'mutual' ? 'Mutual' : 'Normal'))),
          h('div', { style: 'height:1px;background:var(--ef-ink);margin:14px 0 26px' }),
          h('div', { style: 'font-size:14px;letter-spacing:.34em;text-transform:uppercase;color:var(--ef-ink-3)' }, 'Selected'),
          h('div', { style: 'font-size:78px;font-weight:900;line-height:1.06;color:var(--ef-ink);margin-top:4px' }, proj.cn),
          h('div', { style: 'font-size:19px;line-height:1.95;color:var(--ef-ink-2);margin-top:16px;max-width:860px' }, proj.desc),
          h('div.grow'),
          h('div', { style: 'display:flex;align-items:center;gap:12px;flex-wrap:wrap' },
            w.CR.meta.projects.map(function (p) {
              var on = (p.key === CR.room.project);
              return h('button', {
                type: 'button', 'data-proj': p.key, 'aria-pressed': on ? 'true' : 'false',
                style: 'font-family:inherit;font-size:18px;font-weight:700;letter-spacing:.1em;height:46px;padding:0 24px;' +
                  'cursor:' + (canEdit() ? 'pointer' : 'not-allowed') + ';opacity:' + (canEdit() ? 1 : .45) + ';border-radius:0;' +
                  (on ? 'background:var(--ef-signal);color:var(--ef-signal-ink);border:1px solid var(--ef-ink);'
                      : 'background:transparent;color:var(--ef-ink);border:1px solid var(--ef-ink);'),
                onclick: function () { if (!canEdit()) return denyEdit(); CR.room.project = p.key; syncStage(); pushRoom(); render(); }
              }, p.cn);
            })),
          h('div', { style: 'margin-top:18px;display:flex;align-items:center;gap:12px;font-size:12px;color:var(--ef-ink-3)' },
            h('span', { style: 'width:26px;height:1px;background:var(--ef-ink-3);display:inline-block' }),
            h('span', null, 'Rhodes Island Icebreaker Games',
              h('span', { 'data-dev': '1' }, ' · 施工中 / Under Construction')))));
      host.appendChild(panel);

      var btn = C.actionBtn('选择项目', function () { view = 'pick'; render(); }, { icon: '⇄' });
      btn.id = 'room-pick-btn';
      btn.style.cssText += ';position:absolute;left:640px;top:800px;width:560px;height:96px;font-size:32px';
      host.appendChild(btn);
      var back = C.actionBtn('返回大厅', function () { w.Router.go('home'); }, { cls: 'dark' });
      back.id = 'room-back-btn';
      back.style.cssText += ';position:absolute;left:1220px;top:800px;width:500px;height:96px;font-size:26px';
      host.appendChild(back);
    }

    /** 选图 / 项目 / 模式变更 → 上报服务器，由服务器广播给房内所有人（单机时是 no-op） */
    function pushRoom() {
      if (!lanOn()) return;
      if (!CR.lan.isHost) { denyEdit(); return; }
      CR.lan.roomUpdate();
      CR.roomCfgChanged(CR.lan.state());
    }
    function syncStage() {
      var list = CR.levelsOf(CR.room.project, CR.room.diff);
      if (!list.length) { CR.room.diff = 'novice'; list = CR.levelsOf(CR.room.project, 'novice'); }
      if (!list.some(function (l) { return l.id === CR.room.stageId; })) CR.room.stageId = list[0].id;
    }

    /** 席位卡上的「请离房间」：只有房主能请离，且真的发给服务器（原来只弹一句提示） */
    function kickPeer() {
      if (!lanOn()) { w.K.toast('单机模式没有可请离的玩家'); return; }
      if (!CR.lan.isHost) return denyEdit();
      var peer = (CR.lan.players && CR.lan.players())[CR.lan.peerSide];
      if (!peer) { w.K.toast('对端不在房间里'); return; }
      w.K.confirm('请离房间', '确定把「' + (peer.name || '协作者') + '」请离这个房间吗？对方会立刻断开，房间保留给你。', function () {
        if (CR.lan.kick(peer.id)) w.K.toast('已请离 ' + (peer.name || '协作者'));
      }, '请离');
    }

    /* ==========================================================================
       选图快速筛选（第 113 轮 · 本轮新增）
       --------------------------------------------------------------------------
       筛选状态放在 build() 的闭包里（切项目 / 切模式 / 联机同步重绘都不丢）：
         filt.q    搜索词：关卡编号或名称混输（「IG-1」「无声」「TR」都能命中）
         filt.diff 难度：'' 全部 / train 训练 / novice 初级 / advanced 高级 / expert 特级
         filt.proj 项目：默认跟随 CR.room.project；点项目段按钮会真的切项目（与休息室同一套写法）
       硬规则：l.unreleased === true 的关卡**任何情况下都不进列表**（上一轮刚加的过滤，原样保留）。
       列表同时供「选图页卡片轨」与「全部地图一览」弹窗使用，两处读数一致。
       ========================================================================== */
    var filt = { q: '', diff: '', proj: null };
    var DIFF_ORDER = [
      { key: '', cn: '全部' },
      { key: 'train', cn: '训练' },
      { key: 'novice', cn: '初级' },
      { key: 'advanced', cn: '高级' },
      { key: 'expert', cn: '特级' }
    ];
    var DIFF_CN = { train: '训练场', novice: '初级赛', advanced: '高级赛', expert: '特级赛', s1: '第一赛季' };
    function diffCn(k) { return DIFF_CN[k] || (CR.diffInfo(k) || {}).cn || k; }
    /** 去掉连字符与空格的归一化键：「ig1」也能命中「IG-1」 */
    function normKey(s) { return String(s == null ? '' : s).toLowerCase().split('-').join('').split(' ').join(''); }
    function projOf() { return filt.proj || CR.room.project; }
    /** 该项目「全部已放出地图」（未放出关卡永远不在其中） */
    function projectLevels() {
      var p = projOf();
      return w.CR_LEVELS.filter(function (l) { return !l.unreleased && l.project === p; });
    }
    /** 叠加搜索 + 难度后的命中列表 */
    function filterLevels() {
      var q = String(filt.q || '').trim().toLowerCase();
      var q2 = normKey(q);
      return projectLevels().filter(function (l) {
        if (filt.diff && l.diff !== filt.diff) return false;
        if (!q) return true;
        var hay = (String(l.id) + ' ' + String(l.name || '') + ' ' + String(l.code || '')).toLowerCase();
        if (hay.indexOf(q) >= 0) return true;
        return !!q2 && normKey(hay).indexOf(q2) >= 0;
      });
    }

    /* ---------- 界面2：选图 ---------- */
    function renderPick() {
      /* 第 113 轮修：renderPick 也会被「切项目 / 换地图 / 点卡片」这些**不经 render()** 的地方直接调用，
         原来不清屏 → 每点一次就多出一整套筛选条 + 卡片轨（实测点两次后卡片数 32→40→72）。
         这里自己先 clear(host)；render() 调用时再清一次是无害的空操作。 */
      clear(host);
      host.appendChild(h('div.raceBG'));
      /* 水印挪到左下空白带（原来 right:60/top:150 正好横穿新的筛选条与卡片轨；
         它是 .watermark 装饰底纹，指针对事件穿透，但**压在任何控件下面**看着还是脏） */
      host.appendChild(h('div.watermark', { style: 'left:16px;top:900px;font-size:64px;transform:rotate(-3deg)' }, 'TOGETHER WE FIGHT'));
      host.appendChild(C.seatCard(CR.me, { me: true, checked: true }));
      host.querySelector('.seatcard').style.top = '120px';
      host.appendChild(mateSeat({ onChat: chat, checked: !!CR.mate.ready, title: '等待协作者加入' }));
      var cards = host.querySelectorAll('.seatcard');
      cards[1].style.top = '520px';

      var meta = w.CR_LEVEL_BY_ID[CR.room.stageId];
      var ld = CR.LevelData(CR.room.stageId);

      /* ---- 快速筛选条：搜索框 + 难度段 + 项目段 + 「全部地图一览」 ---- */
      var countEl = h('span.rm-count', { id: 'room-map-count', 'aria-live': 'polite' });
      var search = h('input.rm-search', {
        type: 'search', id: 'room-map-search', autocomplete: 'off',
        'aria-label': '搜索地图关卡：输入关卡编号或名称，例如 IG-1、无声、TR',
        placeholder: '搜索关卡：IG-1 / 无声 / TR'
      });
      search.value = filt.q || '';
      search.addEventListener('input', function () { filt.q = search.value; paintResults(); });
      search.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { search.value = ''; filt.q = ''; paintResults(); }
      });

      var diffSeg = h('div.rm-seg', { role: 'group', 'aria-label': '按难度筛选地图' });
      DIFF_ORDER.forEach(function (d) {
        diffSeg.appendChild(h('button.rm-seg-btn' + (filt.diff === d.key ? '.on' : ''), {
          type: 'button', 'data-diff': d.key || 'all',
          'aria-pressed': filt.diff === d.key ? 'true' : 'false',
          'aria-label': '难度筛选：' + d.cn,
          onclick: function () {
            filt.diff = d.key;
            Array.prototype.slice.call(diffSeg.children).forEach(function (b) {
              var on = b.getAttribute('data-diff') === (d.key || 'all');
              b.classList.toggle('on', on);
              b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            paintResults();
          }
        }, d.cn));
      });

      var projSeg = h('div.rm-seg', { role: 'group', 'aria-label': '按项目切换地图' });
      (w.CR.meta.projects || []).forEach(function (p) {
        var on = projOf() === p.key;
        projSeg.appendChild(h('button.rm-seg-btn' + (on ? '.on' : ''), {
          type: 'button', 'data-proj': p.key,
          'aria-pressed': on ? 'true' : 'false',
          title: '切换到「' + p.cn + '」',
          style: canEdit() ? '' : 'opacity:.5;cursor:not-allowed',
          onclick: function () {
            if (!canEdit()) return denyEdit();
            filt.proj = p.key;
            CR.room.project = p.key;
            syncStage();
            pushRoom();
            renderPick();
          }
        }, p.cn));
      });

      var galleryBtn = h('button.ef-btn.ghost.sm.rm-gallery', {
        type: 'button', id: 'room-map-gallery',
        'aria-label': '打开全部地图一览（按当前筛选过滤）',
        onclick: function () { openGallery(); }
      }, '▦ 全部地图一览');
      /* 搜索框左侧的放大镜（第 5C 轮）：原来是空的输入框，用户找不到「这是搜索」；
         这里用纯 CSS 图标（.ef-magnifier）钉在输入框左内边距上，并把输入框左内边距让出来。
         包一层 .rm-searchwrap 只是为了定位，input 本身（含 id / aria / 事件）完全没动。 */
      var searchWrap = h('div.rm-searchwrap', h('i.ef-magnifier.rm-search-ico', { 'aria-hidden': 'true' }), search);
      host.appendChild(h('div.rm-filter', { id: 'room-map-filter' },
        h('span.ef-kicker.rm-fl', 'Map Filter'),
        searchWrap,
        diffSeg,
        h('span.rm-vline'),
        projSeg,
        h('div.grow'),
        countEl,
        galleryBtn));

      /* ---- 命中结果卡片轨：筛选一变就重画（点卡片直接选图） ---- */
      var rail = h('div.rm-rail', { id: 'room-map-rail', role: 'list', 'aria-label': '筛选后的地图列表' });
      host.appendChild(rail);

      function stageCard(l) {
        var locked = CR.levelLocked(l);
        var best = w.Store.S.stamps[l.id] || 0;
        var prev = CR.mapPreview ? CR.mapPreview(l) : null;
        var cur = (l.id === CR.room.stageId);
        return h('button.rm-card' + (cur ? '.on' : '') + (locked ? '.locked' : ''), {
          type: 'button', role: 'listitem', 'data-stage': l.id,
          'aria-pressed': cur ? 'true' : 'false',
          'aria-label': '选择地图 ' + l.id + ' ' + l.name + '（' + diffCn(l.diff) + '）' + (locked ? ' · 未解锁' : ''),
          onclick: function () {
            if (locked) { w.K.toast('需累计嘉奖印章解锁'); return; }
            CR.room.stageId = l.id; CR.room.diff = l.diff;
            pushRoom(); renderPick();
          }
        },
          h('div.rm-card-img', { style: prev ? 'background-image:url(' + prev + ')' : '' }),
          h('div.rm-card-tx',
            h('b.rm-card-id', l.id),
            h('span.rm-card-nm', l.name),
            h('span.rm-card-df', diffCn(l.diff) + (best > 0 ? ' · ★' + best : ''))));
      }

      function paintResults() {
        var list = filterLevels(), all = projectLevels();
        countEl.textContent = list.length + ' / ' + all.length + ' 张';
        galleryBtn.setAttribute('aria-label',
          '打开全部地图一览：当前筛选命中 ' + list.length + ' / ' + all.length + ' 张');
        clear(rail);
        if (!list.length) {
          rail.appendChild(h('div.rm-empty', '没有匹配的地图 · 换个编号，或把难度切回「全部」'));
          return;
        }
        var frag2 = document.createDocumentFragment();
        list.forEach(function (l) { frag2.appendChild(stageCard(l)); });
        rail.appendChild(frag2);
      }

      var frame = h('div.mapFrame', { style: 'top:300px;bottom:380px' });
      var prev = CR.mapPreviewHD ? CR.mapPreviewHD(meta) : CR.mapPreview(meta);
      var cv = h('canvas', { width: 1400, height: 700, style: 'width:100%;height:100%;display:block' });
      if (prev) {
        frame.appendChild(h('img', { src: prev, style: 'width:100%;height:100%;object-fit:cover;display:block' }));
      } else {
        frame.appendChild(cv);
      }
      /* 放大镜按钮（第 5C 轮）：
         · 原来写的是 onclick: openDetail —— 浏览器把 MouseEvent 当 stageId 传进去，
           CR.room.stageId 被赋成事件对象，紧接着读 meta.id 抛 TypeError，弹窗永远打不开
           （实测报错：Cannot read properties of undefined (reading 'id') @ room.js:925），
           而且把当前选图污染成 [object PointerEvent]。这里显式吞掉事件并阻止冒泡。
         · 图标原来是 emoji 🔍（设计规范里界面不用 emoji，且字体缺字会变豆腐块），
           改用 .ef-magnifier：纯 CSS 画的「镜片 + 手柄」，跟纸面墨线是一套。 */
      frame.appendChild(h('button.zoom', {
        type: 'button', title: '关卡详情', 'aria-label': '查看关卡详情',
        onclick: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); openDetail(); }
      }, h('i.ef-magnifier.ef-magnifier-lg', { 'aria-hidden': 'true' })));
      frame.style.cursor = 'pointer';
      frame.addEventListener('click', function (e) { if (e.target.tagName !== 'BUTTON') openDetail(); });
      host.appendChild(frame);
      if (!prev) setTimeout(function () { CR.drawPreview(cv, ld.raw); }, 0);
      paintResults();          /* 首次绘制命中卡片轨 + 「X / Y 张」读数 */

      var dl = CR.diffInfo(CR.room.diff);
      /* 关卡信息条（第 94 轮）：官方官网式「墨黑标题块 + 黄侧条 + 等宽编号」，
         原来是一条灰底 .stagebar 加两颗彩色胶囊，与纸面完全不是一套。 */
      var statusText = lanOn()
        ? (CR.lan.isHost ? '联机中 · 你是房主(A位) · 改动实时同步给协作者'
                         : '联机中 · 你是协作者(B位) · 等待房主选择…')
        : (isAiMate() ? (CR.mate.ready ? 'AI 队友已准备' : '单机 AI 协作 · 等待队友准备…')
                      : '队友席位空闲 · 等待协作者加入');
      var bottom = h('div', { id: 'room-stage-strip', style:
        'position:absolute;left:400px;right:70px;bottom:206px;display:flex;align-items:stretch;gap:0;' +
        'border:1px solid var(--ef-ink);background:var(--ef-paper-2)' },
        h('div', { style: 'width:8px;background:var(--ef-signal);border-right:1px solid var(--ef-ink);flex:none' }),
        h('div', { style: 'display:flex;align-items:center;gap:22px;padding:14px 22px;flex:1 1 auto;min-width:0' },
          h('div', { style: 'display:flex;flex-direction:column;gap:2px;flex:none' },
            h('span', { style: 'font-size:10px;letter-spacing:.3em;color:var(--ef-ink-3);text-transform:uppercase' }, 'Stage'),
            h('b.stagebar', { style: 'background:none;color:var(--ef-ink);padding:0;font-size:26px;height:auto' },
              meta.id + ' ' + meta.name)),
          h('span', { style: 'width:1px;align-self:stretch;background:var(--ef-line)' }),
          h('div', { style: 'display:flex;flex-direction:column;gap:2px;flex:none' },
            h('span', { style: 'font-size:10px;letter-spacing:.3em;color:var(--ef-ink-3);text-transform:uppercase' }, 'League'),
            h('b', { style: 'font-size:22px' }, dl.cn)),
          h('span', { style: 'width:1px;align-self:stretch;background:var(--ef-line)' }),
          h('div', { style: 'display:flex;flex-direction:column;gap:2px;flex:none' },
            h('span', { style: 'font-size:10px;letter-spacing:.3em;color:var(--ef-ink-3);text-transform:uppercase' }, 'Mode'),
            h('b', { style: 'font-size:22px' }, CR.room.mode === 'mutual' ? '互选模式' : '常规模式')),
          h('div.grow'),
          h('div', { style: 'font-size:13px;color:var(--ef-ink-2);max-width:520px;line-height:1.7' }, statusText),
          h('button.ef-btn.ghost.sm', {
            type: 'button', id: 'room-back-to-project', title: '回到「项目选择」面板（休息室）',
            onclick: function () { view = 'lobby'; render(); }
          }, '‹ 返回项目选择'),
          h('button.ef-btn.ghost.sm', {
            type: 'button', style: canEdit() ? '' : 'opacity:.5;cursor:not-allowed',
            onclick: function () { if (!canEdit()) return denyEdit(); cycleMap(); }
          }, '⟳ 切换地图')));
      host.appendChild(bottom);

      var pickTip = C.tip({
        id: 'room-pick-2', plain: true, ic: 'i',
        text: '左边是当前关卡；<b>‹ 返回项目选择</b> 回项目面板，<b>⟳ 切换地图</b> 只在当前项目内换图。'
      });
      if (pickTip) {
        /* 第 113 轮：提示条上移，给「进入备赛」按钮让出底部一整条（原来按钮压着它露一半字） */
        pickTip.style.cssText += ';position:absolute;left:400px;bottom:284px;width:900px;z-index:3';
        host.appendChild(pickTip);
      }
      var modeTabs = h('div.modeTabs',
        h('button.modeTab' + (CR.room.mode === 'normal' ? '.on' : ''), { style: canEdit() ? '' : 'opacity:.5;cursor:not-allowed', onclick: function () { if (canEdit()) { CR.room.mode = 'normal'; pushRoom(); renderPick(); } else denyEdit(); } }, '▤ 常规模式'),
        h('button.modeTab' + (CR.room.mode === 'mutual' ? '.on' : ''), { style: canEdit() ? '' : 'opacity:.5;cursor:not-allowed', onclick: function () { if (canEdit()) { CR.room.mode = 'mutual'; pushRoom(); renderPick(); } else denyEdit(); } }, '⇄ 互选模式'));
      host.appendChild(modeTabs);

      var hostInPrep = false;
      if (lanOn()) {
        var _cfg0 = lanRoom();
        hostInPrep = !!(_cfg0.players && _cfg0.players.A && _cfg0.players.A.inPrep);
      }
      var _guestWait = lanOn() && !CR.lan.isHost && !hostInPrep;
      var go = C.actionBtn(_guestWait ? '等待房主进入备赛…' : '进入备赛', function () {
        if (_guestWait) { w.K.toast('等待房主进入备赛后再开始', 3000); return; }
        var meta = w.CR_LEVEL_BY_ID[CR.room.stageId];
        if (CR.levelSealed(meta)) { CR.sealedNotice(CR.SEALED[meta.project]); return; }   // 封存玩法兜底
        // 进备赛前：把自己的编队与「我已进备赛」上报服务器，双方在备赛页互相可见
        if (lanOn()) { CR.lan.sendRoster(); CR.lan.roomUpdate(); CR.lan.sendPrep(true); }
        w.Router.go('prep');
      });
      if (_guestWait) go.style.cssText += ';opacity:.55';
      if (lanOn() && !CR.lan.isHost) {
        host.appendChild(h('div', {
          style: 'position:absolute;left:400px;bottom:340px;font-size:19px;color:' + (hostInPrep ? '#1a9c6b' : 'var(--ef-ink-3)')
        }, hostInPrep ? '房主已进入备赛，可以开始了' : '你是协作者：等待房主选择 / 进入备赛…'));
      }
      /* 第 113 轮：按钮从 bottom:80 移到 60 并单独占一条底线 ——
         它与底部信息条 / 提示条 / 模式页签的矩形**零相交**（探针实测）。 */
      go.style.cssText += ';position:absolute;right:70px;bottom:60px;width:460px;height:96px;font-size:36px';
      host.appendChild(go);
    }

    function cycleMap() {
      if (!canEdit()) { denyEdit(); return; }
      var list = CR.levelsOf(CR.room.project, CR.room.diff).filter(function (l) { return !CR.levelLocked(l) && !CR.levelSealed(l); });
      if (!list.length) return;
      var i = list.map(function (l) { return l.id; }).indexOf(CR.room.stageId);
      CR.room.stageId = list[(i + 1) % list.length].id;
      pushRoom();
      renderPick();
    }

    /* ---------- 界面3：关卡详情弹窗 ---------- */
    CR.openStageDetail = function (stageId, parent) { return openDetail(stageId, parent); };
    function openDetail(stageId, parent) {
      /* 只接受字符串 stageId：openDetail 既是「点击当前图」（无参）也是「打开指定图」的 API，
         签名里第一个参数很容易被事件对象顶掉（见上面放大镜按钮的注释）。
         非字符串一律忽略，并且补一道 meta 兜底 —— 缺数据时给一句人话，不要抛异常。 */
      if (typeof stageId === 'string' && stageId) CR.room.stageId = stageId;
      var meta = w.CR_LEVEL_BY_ID[CR.room.stageId];
      if (!meta) { w.K.toast('关卡数据缺失：' + CR.room.stageId); return; }
      var ld = CR.LevelData(meta.id);
      var dl = CR.diffInfo(meta.diff);
      var best = w.Store.S.stamps[meta.id] || 0;

      var dlg = h('div.akDialog', { style: 'left:60px;top:120px;width:1800px;height:780px' },
        h('div.dlg-head',
          h('div.dh-icon', '👥'),
          h('b', meta.id + ' ' + (meta.project === 'normal' ? '常规项目' : CR.projInfo(meta.project).cn)),
          /* 第 94 轮：联赛胶囊原来用难度色（dl.color）做底 + 白字，在纸面上只有 2.4:1。
             统一交给样式表：墨底 + 信号黄标记点，颜色信息由文字承担。 */
          h('span.league', dl.cn),
          h('span', { style: 'margin-left:auto;font-size:15px;color:var(--ef-ink-3)' }, '推荐等级 ' + meta.rec),
          h('button.dlg-close', { onclick: closeDlg }, '✕')),
        h('div.dlg-body',
          h('div.sd-col.left',
            h('div.sd-h', '关卡详情'),
            h('div.sd-desc', { html: w.Wiki.render(meta.desc) }),
            meta.info ? h('div', { style: 'margin-top:18px;padding:12px 14px;background:#fff3f6;border-left:4px solid #e6004c;font-size:15px;color:var(--ef-ink);line-height:1.9', html: w.Wiki.render(meta.info) }) : null,
            h('div', { style: 'margin-top:22px;display:grid;grid-template-columns:repeat(2,1fr);gap:10px 20px;font-size:15px;color:var(--ef-ink-2)' },
              row('部署上限', meta.limit), row('初始COST', meta.initCost), row('COST上限', meta.maxCost),
              row('目标点耐久', meta.life), row('敌人数量', meta.enemies), row('地图大小', meta.size))),
          h('div.sd-col.mid'),
          h('div.sd-col.right',
            h('div.sd-h', '关卡目标'),
            h('div', { style: 'font-size:14px;color:var(--ef-ink-3);margin-bottom:12px' }, '在规定时间内达成以下目标！'),
            meta.objectives.map(function (o, i) {
              return h('div', {},
                h('div.sd-obj',
                  h('div.oi', { style: 'background:' + (o.adv ? '#a81f34' : '#e6004c') }, o.cn.slice(0, 1)),
                  h('div.ot', o.text),
                  h('div.ow', '+' + meta.cert[i])),
                i < 2 ? h('div.sd-arrow', '▼') : null);
            }),
            h('div.sd-record',
              h('span.lbl', '最高纪录'),
              h('div', { style: 'display:flex;gap:8px' },
                [0, 1, 2].map(function (i) { return h('div.seal' + (best > i ? '.on' : '')); }))))));
      function row(k, v) { return h('div', h('span', { style: 'color:var(--ef-ink-3)' }, k + '：'), h('b', { style: 'color:var(--ef-ink);margin-left:6px' }, String(v))); }

      var mid = dlg.querySelector('.sd-col.mid');
      var cv = h('canvas', { width: 900, height: 700, style: 'position:absolute;inset:0;width:100%;height:100%' });
      mid.appendChild(cv);
      setTimeout(function () { CR.drawPreview(cv, ld.raw); }, 0);

      var mask = h('div', { style: 'position:absolute;inset:0;background:rgba(0,0,0,.42);z-index:55', onclick: closeDlg });
      var root = parent || host;
      root.appendChild(mask); root.appendChild(dlg);
      function closeDlg() { mask.remove(); dlg.remove(); }
    }

    function leaveRoom() {
      w.K.confirm('关闭房间', '关闭房间后将断开联机并返回活动大厅。', function () {
        try { if (w.CR.lan && w.CR.lan.leave) w.CR.lan.leave(); } catch (e) { }
        CR.mate.ready = false; CR.me.ready = false;
        CR.room.code = CR.newCode();
        w.Router.go('home');
      }, '关闭房间');
    }

    /* ---------- 全部地图一览（第 113 轮：跟着选图页的快速筛选一起筛） ----------
       未放出关卡不进「全部地图一览」（否则 fortress 8→13、boating 4→8、soccer 4→5）。
       仍然可以用 ?stage=<id> 或 CR.room.stageId=<id> 直接开打 —— 功能是完整的，只是不入口。
       标题里的「X / Y 张」与选图页筛选条上的读数同源（filterLevels / projectLevels）。 */
    function openGallery() {
      var list = filterLevels();
      var all = projectLevels();
      var dlg = h('div.akDialog', { style: 'left:40px;top:100px;width:1840px;height:860px' },
        h('div.dlg-head',
          h('div.dh-icon', '▦'),
          h('b', { id: 'gallery-title', 'data-count': list.length + '/' + all.length },
            CR.projInfo(projOf()).cn + ' · 全部地图（' + list.length + ' / ' + all.length + ' 张）'),
          h('span', { style: 'margin-left:16px;font-size:14px;color:var(--ef-ink-3)' },
            (filt.q ? '搜索「' + filt.q + '」' : '未搜索') + ' · ' + (filt.diff ? diffCn(filt.diff) : '全部难度')),
          h('span', { style: 'margin-left:auto;font-size:15px;color:var(--ef-ink-3)' }, '点击任意地图直接选用'),
          h('button.dlg-close', { type: 'button', 'aria-label': '关闭全部地图一览',
            onclick: function () { mask.remove(); dlg.remove(); } }, '✕')),
        h('div', { style: 'flex:1;overflow:auto;padding:18px 22px' }));
      var grid = h('div.rm-gallery-grid', { role: 'list', 'aria-label': '全部地图（已筛选）' });
      if (!list.length) grid.appendChild(h('div.rm-empty', '当前筛选下没有匹配的地图 · 回选图页清空搜索或把难度切回「全部」'));
      list.forEach(function (l) {
        var locked = CR.levelLocked(l);
        var best = w.Store.S.stamps[l.id] || 0;
        var prev = CR.mapPreview ? CR.mapPreview(l) : null;
        var cur = (l.id === CR.room.stageId);
        grid.appendChild(h('button.rm-gcard' + (cur ? '.on' : '') + (locked ? '.locked' : ''), {
          type: 'button', role: 'listitem', 'data-stage': l.id,
          'aria-pressed': cur ? 'true' : 'false',
          'aria-label': '选择地图 ' + l.id + ' ' + l.name + '（' + diffCn(l.diff) + '）',
          onclick: function () {
            if (locked) { w.K.toast('需累计嘉奖印章解锁'); return; }
            CR.room.stageId = l.id; CR.room.diff = l.diff;
            mask.remove(); dlg.remove(); renderPick();
          }
        },
          h('div.rm-card-img', { style: prev ? 'background-image:url(' + prev + ')' : '' }),
          h('div.rm-gcard-tx',
            h('div.rm-gcard-h',
              h('b.rm-card-id', l.id),
              h('span.rm-card-nm', l.name),
              h('div.grow'),
              h('span.rm-card-df', diffCn(l.diff))),
            h('div.rm-gcard-o', (l.objectives && l.objectives[0] ? l.objectives[0].text : '') +
              (best > 0 ? '　·　最高 ★' + best : '')))));
      });
      dlg.lastChild.appendChild(grid);
      var mask = h('div', { style: 'position:absolute;inset:0;background:rgba(0,0,0,.45);z-index:55', onclick: function () { mask.remove(); dlg.remove(); } });
      host.appendChild(mask); host.appendChild(dlg);
    }

    function chat() {
      w.K.modal({
        title: '交流', width: 620,
        body: h('div', { style: 'font-size:19px;line-height:2;color:#cfcfcf' },
          '· 训练场可以进行单人训练来熟悉项目与赛场，训练场无法获得奖励。',
          h('br'), '· 创建备战休息室，即可自选项目发起比赛，分享赛事 ID 即可邀请其他协作者。',
          h('br'), '· 输入赛事 ID，加入指定备战休息室。'),
        buttons: [{ label: '确定', kind: 'primary' }]
      });
    }

    /* ---------------- 联机事件 → 刷新界面 ---------------- */
    if (CR.lan) {
      // 对端 / 服务器改了房间配置 → 更新本地 CR.room 并重绘
      CR.lan.on('room', function () { if (w.Router.current() === 'room') render(); });
      CR.lan.on('roomRoster', function () { if (w.Router.current() === 'room') render(); });
      // 服务器权威状态（房主/协作者身份、昵称、准备、选图、风格）→ 立即重绘
      // 注意：服务器控制帧走 K.emit('lan', ...) 事件总线（业务帧才走 CR.lan.on），下面统一在模块级订阅
      CR.lan.on('peer-joined', function () {
        if (CR.lan.state) CR.roomCfgChanged(CR.lan.state());
        CR.mate.ready = false; CR.me.ready = false;
        if (w.Router.current() === 'room') render();
      });
      CR.lan.on('peerJoined', function () {
        CR.mate.ready = false; CR.me.ready = false;
        if (CR.lan.isHost) { CR.lan.roomUpdate(); CR.lan.sendRoster(); }   // 房主把配置推给新协作者
        if (w.Router.current() === 'room') render();
      });
      CR.lan.on('peerLeft', function () {
        CR.mate.ready = false;
        if (w.Router.current() === 'room') render();
      });
      // created / joined 的弹窗与路由跳转由 core/net.js 统一处理，这里只负责重绘
      CR.lan.on('created', function () { if (w.Router.current() === 'room') render(); });
      CR.lan.on('joined', function () { if (w.Router.current() === 'room') render(); });
    }

    return {
      el: el,
      theme: 'light',
      /** 联机：权威状态变了（对端改图 / 加入 / 准备）→ 就地重绘当前视图（不刷新页面） */
      refresh: function () { if (w.Router.current() === 'room') render(); },
      onEnter: function (p) {
        view = (p && p.view) === 'pick' ? 'pick' : 'lobby';
        if (lanOn()) CR.roomCfgChanged(CR.lan.state());
        render();
        if (/[?&]lan=1/.test(location.search) && w.CR.lan) setTimeout(function () { w.CR.lan.panel(); }, 300);
      }
    };
  }

  w.Router.register('room', build);
})(window);