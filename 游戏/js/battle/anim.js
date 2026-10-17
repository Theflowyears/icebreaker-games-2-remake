/* ==========================================================================
   促融共竞 · 官方战斗小人（干员 + 敌人）唯一加载与播放实现
   —— 旧的 js/chibi.js 与 render.js 里的 drawChibi/ensureInst/drawUnitSpine/modelScale
      已整体删除，这里是**完全重做**的版本。

   设计要点（照搬参考项目 Stronghold-Protocol 的踩坑结论）：
   1. 「图标不是降级终点」：模型加载失败会**有界重试**（2s/6s/15s/30s），
      只有清单里根本没有这个模型时才永久用图标。
   2. 角色（idle/attack/skill/die…）→ 真实片段名的映射在**构建期**就算好了
      （data/chibi-anims.js），运行期零名字猜测。
   3. 干员有正面/背面两套；官方反面模型多数**没有 Die**，倒地时必须换回正面。
   4. fexli 的 atlas 缺 size: 行，必须用真实贴图尺寸补上，否则 UV 会变成 Infinity。
   ========================================================================== */
(function (w) {
  'use strict';

  var DIR_OP = 'assets/chibi_battle/';
  var DIR_EN = 'assets/chibi/';
  var RETRY_MS = [2000, 6000, 15000, 30000];
  /* 状态切换的交叉淡入时长（秒）——参考项目 render/spine.js 用的同一组数：
     攻击 0.06 / 技能 0.08 / 倒地 0.05 / 部署 0（落地是硬切入） */
  var MIX_ATK = 0.06, MIX_SKILL = 0.08, MIX_DIE = 0.05, MIX_DEPLOY = 0;
  var DEFAULT_MIX = 0.10;      // 其余（idle↔move↔stun）走这个默认值
  /* 技能"起手段"的时长上限：官方有些干员的 Skill_x_Begin 其实是 4 秒左右的变身演出
     （浊心斯卡蒂 S3 = 4.4s，48 名干员属于这一类），拿它当前摇会把 1 秒的技能演成 4 秒变身。
     参考项目 anim-roles 里 begin 的语义就是"前摇"，这里按同一语义加了一条时长上限。 */
  var SKILL_BEGIN_MAX = 0.8;

  var CACHE = {};      // key -> rec
  var PENDING = {};    // key -> [cb]
  var POOL = {};       // key -> [inst]

  function man() { return w.CR_CHIBI || { op: {}, enemy: {} }; }
  function kindOf(gid) { return /^enemy_/.test(gid) ? 'enemy' : 'op'; }

  /* 敌人 id 的逐级回退。
     原来的 replace(/_\d+$/,'') 只认"纯数字后缀"，而关卡里真实存在：
       enemy_1025_reveng_2a  → 资产是 enemy_1025_reveng      （结尾是 2a）
       enemy_1397_dhtsxt_2_a → 资产是 enemy_1397_dhtsxt_2    （结尾是 _a）
     这两条原来都找不到模型，只能掉图标。现在按 _<数字><字母>? → _<字母> → _<数字> 逐级剥。 */
  function enemyIds(gid) {
    var out = [String(gid)], cur = String(gid);
    for (var i = 0; i < 3; i++) {
      var next = null;
      if (/_[0-9]+[a-z]?$/.test(cur)) next = cur.replace(/_[0-9]+[a-z]?$/, '');
      else if (/_[a-z]$/.test(cur)) next = cur.replace(/_[a-z]$/, '');
      else if (/_[0-9]+$/.test(cur)) next = cur.replace(/_[0-9]+$/, '');
      if (!next || next === cur || next.length < 8) break;
      out.push(next); cur = next;
    }
    return out;
  }
  /** 敌人登记项：返回 { id: 资产真实 id, inf: 清单项 } 或 null */
  function enemyEntry(gid) {
    var m = man(), ids = enemyIds(gid);
    for (var i = 0; i < ids.length; i++) if (m.enemy[ids[i]]) return { id: ids[i], inf: m.enemy[ids[i]] };
    return null;
  }

  /** 清单里登记的信息（没登记 = 这个单位根本没有官方模型，直接走图标） */
  function info(gid, side) {
    var m = man();
    if (kindOf(gid) === 'enemy') {
      var e0 = enemyEntry(gid);
      return e0 ? e0.inf : null;
    }
    var rec = m.op[gid];
    if (!rec) return null;
    if (side === 'back' && rec.back) return rec.back;
    return rec.front || rec.back || null;
  }
  function key(gid, side) {
    var k = kindOf(gid);
    if (k === 'enemy') return 'enemy:' + gid;
    var inf = info(gid, side);
    var useBack = (side === 'back' && man().op[gid] && man().op[gid].back && inf === man().op[gid].back);
    return 'op:' + gid + ':' + (useBack ? 'back' : 'front');
  }
  function paths(gid, side) {
    var k = kindOf(gid);
    if (k === 'enemy') {
      var e0 = enemyEntry(gid);
      if (!e0) return null;
      return { dir: DIR_EN + e0.id + '/', inf: e0.inf, pma: false, eid: e0.id };
    }
    var rec = man().op[gid];
    if (!rec) return null;
    var useBack = (side === 'back' && rec.back);
    var inf2 = useBack ? rec.back : (rec.front || rec.back);
    if (!inf2) return null;
    var sd = useBack && rec.back ? 'back' : 'front';
    return { dir: DIR_OP + gid + '/' + sd + '/', inf: inf2, pma: false };
  }

  /* ==========================================================================
     构建期动画数据（方案 B：运行期 fetch，不动 index.html）
     --------------------------------------------------------------------------
     data/chibi-anim-data.json 由 构建/build_chibi_animdata.js 解析官方 .skel 事件轨得到，
     比运行期 scanHits() 多修了两处：On_Attack 事件名、11 个敌人的 stunLoop。
     加载策略：**异步、失败静默降级**到现有行为（scanHits + roles），绝不阻塞出模型；
     数据迟到时对已经建好的骨架补一次 applyData()。
     ========================================================================== */
  var ANIMDATA = null, ANIMDATA_FAILED = false, ANIMDATA_URL = 'data/chibi-anim-data.json';

  /** 把构建期数据套到一条骨架记录上（命中帧 / 晕眩循环段 / 兜底表） */
  function applyData(rec) {
    if (!ANIMDATA || !rec || !rec.ready) return false;
    var node = null;
    if (rec.kind === 'enemy') {
      var e = rec.eid && ANIMDATA.enemy && ANIMDATA.enemy[rec.eid];
      node = e || (ANIMDATA.enemy && ANIMDATA.enemy[rec.gid]);
    } else if (ANIMDATA.op && ANIMDATA.op[rec.gid]) {
      var o = ANIMDATA.op[rec.gid];
      node = o[rec.side] || o.front || null;
    }
    if (!node) return false;
    /* 构建期命中帧覆盖运行期扫描结果（前者多认 On_Attack，且与 .skel 逐条交叉校验过） */
    if (node.hit && Object.keys ? Object.keys(node.hit).length : false) rec.hits = node.hit;
    /* 晕眩循环段：构建期把 Stun_Begin/Stun_1/Stun_A 纠成真正的循环段 */
    var sl = node.stunLoop;
    rec.stunLoop = (sl && rec.anims && rec.anims.indexOf(sl) >= 0) ? sl : null;
    rec.atkInfo = node.atk || null;
    rec.hitBones = node.hitBones || null;
    rec.dataApplied = true;
    return true;
  }

  function loadAnimData() {
    if (ANIMDATA || ANIMDATA_FAILED) return;
    try {
      if (typeof w.fetch !== 'function') { ANIMDATA_FAILED = true; return; }
      w.fetch(ANIMDATA_URL, { cache: 'force-cache' }).then(function (res) {
        if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
        return res.json();
      }).then(function (j) {
        if (!j || !j.op || !j.enemy) throw new Error('payload 结构不对');
        ANIMDATA = j;
        /* 数据比骨架晚到：把已经建好的记录补一遍 */
        Object.keys(CACHE).forEach(function (k) {
          var rec = CACHE[k];
          if (rec && rec.ready) applyData(rec);
        });
      })['catch'](function (e) {
        ANIMDATA_FAILED = true;    // 静默降级：继续用 scanHits + chibi-anims.js 的角色表
        if (w.console && w.console.info) w.console.info('[anim] 动画数据未加载，按 .skel 事件轨降级（' + (e && e.message) + '）');
      });
    } catch (e) { ANIMDATA_FAILED = true; }
  }

  /* ---- atlas 修补 ----
     fexli 的图集**不写 size:** 行，缺了它 UV 会算成 Infinity；
     多页图集每页尺寸不同，必须**逐页**用自己的贴图尺寸补，不能所有页都套第一页的尺寸。 */
  function fixAtlas(text, pageImgs) {
    var lines = text.split('\n');
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var L = lines[i];
      if (L && !/^\s/.test(L)) {
        var m = /^(.+\.png)\s*$/.exec(L.trim());
        if (m) {
          var im = pageImgs[m[1]];
          var hasSize = false;
          for (var j = i + 1; j < lines.length && j < i + 4; j++) {
            /* size: 官方图集里**顶格**写（fexli 干脆不写），所以这里不能要求缩进 */
            if (/^\s*size\s*:/.test(lines[j])) { hasSize = true; break; }
            if (lines[j] && !/^\s/.test(lines[j])) break;
          }
          out.push(L);
          if (!hasSize && im && im.naturalWidth) out.push('size: ' + im.naturalWidth + ',' + im.naturalHeight);
          continue;
        }
      }
      out.push(L);
    }
    return out.join('\n');
  }

  function reqText(url, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.onload = function () { cb((x.status === 200 || x.status === 0) ? x.responseText : null); };
    x.onerror = function () { cb(null); };
    x.send();
  }
  function reqBin(url, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.responseType = 'arraybuffer';
    x.onload = function () { cb((x.status === 200 || x.status === 0) ? x.response : null); };
    x.onerror = function () { cb(null); };
    x.send();
  }

  function load(gid, side, cb) {
    var p = paths(gid, side);
    if (!p) { if (cb) cb(null); return; }            // 清单里没有 → 永久图标
    var k = key(gid, side);
    var rec = CACHE[k];
    if (rec && rec.ready) { if (cb) cb(rec); return; }
    if (rec && rec.fatal) { if (cb) cb(null); return; }
    if (PENDING[k]) { if (cb) PENDING[k].push(cb); return; }
    PENDING[k] = cb ? [cb] : [];
    /* 多页图集：一页一张贴图。旧实现把所有页都指向同一张 Image，页 2 及以后的附件 UV 全错。 */
    var tex = null;                  // 首页贴图（rec.tex 兼容字段）
    var pageImgs = null;             // 页名 -> Image
    var atlasText = null, skelBuf = null, failed = false;
    function done(r) {
      applyData(r);
      CACHE[k] = r;
      var l = PENDING[k] || []; delete PENDING[k];
      l.forEach(function (f) { try { f(r.ready ? r : null); } catch (e) { console.error(e); } });
    }
    /** 图集文本里的页名（每页一行、顶格、以 .png 结尾） */
    function parsePages(text) {
      var out = [], lines = String(text).split('\n');
      for (var i = 0; i < lines.length; i++) {
        var L = lines[i];
        if (!L || /^\s/.test(L)) continue;
        var m = /^(.+\.png)\s*$/.exec(L.trim());
        if (m && out.indexOf(m[1]) < 0) out.push(m[1]);
      }
      return out;
    }
    function startPages() {
      if (pageImgs || !atlasText) return;
      var names = parsePages(atlasText);
      if (!names.length) names = [fPng];
      pageImgs = {};
      names.forEach(function (n) {
        var im = new Image();
        im.onload = function () { tryBuild(); };
        im.onerror = function () {
          if (names.length === 1) { failed = true; scheduleRetry(gid, side, 'png 404 ' + p.dir + n); }
          else if (w.console) w.console.warn('[anim] 贴图页缺失 ' + p.dir + n + '（该页附件将不显示）');
          tryBuild();
        };
        pageImgs[n] = im;
        im.src = p.dir + n;
        if (!tex) tex = im;
      });
    }
    function pagesState() {
      if (!pageImgs) return 'wait';
      var ns = Object.keys(pageImgs), anyOk = false;
      for (var i = 0; i < ns.length; i++) {
        var im = pageImgs[ns[i]];
        if (!im.complete) return 'wait';
        if (im.naturalWidth) anyOk = true;
      }
      return anyOk ? 'ok' : 'dead';
    }
    function tryBuild() {
      if (failed) return;
      var st = pagesState();
      if (st === 'wait' || !atlasText || !skelBuf) return;
      if (st === 'dead') { failed = true; scheduleRetry(gid, side, '全部贴图页 404 ' + p.dir); return; }
      try {
        var sp = w.spine;
        var fixed = fixAtlas(atlasText, pageImgs);
        var atlas = new sp.TextureAtlas(fixed, function (name) {
          var im = (pageImgs && pageImgs[name]) || tex;
          return (sp.canvas && sp.canvas.CanvasTexture) ? new sp.canvas.CanvasTexture(im) : im;
        }, false);
        var data = new sp.SkeletonBinary(new sp.AtlasAttachmentLoader(atlas))
          .readSkeletonData(new Uint8Array(skelBuf));
        var anims = data.animations.map(function (a) { return a.name; });
        done({ ready: true, gid: gid, eid: p.eid || null, kind: kindOf(gid), side: side,
               data: data, anims: anims,
               roles: p.inf.roles || {}, durMap: p.inf.dur || {}, hits: scanHits(data),
               h: p.inf.h, offY: p.inf.offY,
               atlas: atlas, tex: tex, pages: Object.keys(pageImgs) });
      } catch (e) {
        scheduleRetry(gid, side, 'parse: ' + (e && e.message));
      }
    }
    function scheduleRetry(gid2, side2, why) {
      var k2 = key(gid2, side2);
      var old = CACHE[k2] || {};
      var tries = (old.tries || 0);
      if (tries >= RETRY_MS.length) {
        CACHE[k2] = { ready: false, fatal: true, tries: tries, err: why, gid: gid2, side: side2 };
        var l = PENDING[k2] || []; delete PENDING[k2];
        l.forEach(function (f) { try { f(null); } catch (e) { } });
        if (w.console) console.warn('[anim] 放弃 ' + k2 + '：' + why);
        return;
      }
      var rec2 = { ready: false, err: why, tries: tries + 1, gid: gid2, side: side2 };
      CACHE[k2] = rec2;
      setTimeout(function () { retry(k2, gid2, side2); }, RETRY_MS[tries]);
    }
    function retry(k2, gid2, side2) {
      delete CACHE[k2];
      var cbs = PENDING[k2]; delete PENDING[k2];
      load(gid2, side2, function (r) { (cbs || []).forEach(function (f) { try { f(r); } catch (e) { } }); });
    }
    // 三个文件名不一定同名（例如 skel/png 是 xxx$0，atlas 是 xxx），清单里记的是真实名字
    var fSkel = p.inf.skel || (p.inf.stem + '.skel');
    var fAtlas = p.inf.atlas || (p.inf.stem + '.atlas');
    var fPng = p.inf.png || (p.inf.stem + '.png');
    reqText(p.dir + fAtlas, function (t) {
      if (t == null) { failed = true; scheduleRetry(gid, side, 'atlas 404 ' + p.dir + fAtlas); return; }
      atlasText = t; startPages(); tryBuild();
    });
    reqBin(p.dir + fSkel, function (b) { if (b == null) { failed = true; scheduleRetry(gid, side, 'skel 404 ' + p.dir + fSkel); return; } skelBuf = b; tryBuild(); });
  }

  /** 取一个骨架实例（一个单位一个，从池里复用） */
  function instance(gid, side) {
    var k = key(gid, side);
    var rec = CACHE[k];
    if (!rec || !rec.ready) return null;
    var pool = POOL[k] || (POOL[k] = []);
    var inst = pool.pop();
    if (inst) { inst.rec = rec; return inst; }
    var sp = w.spine;
    var sd = new sp.AnimationStateData(rec.data);
    sd.defaultMix = DEFAULT_MIX;     // 原来默认 0 = 硬切；idle↔move↔stun 现在会交叉淡入
    return { gid: gid, side: side, rec: rec, cur: null, curRole: null, entry: null,
             skeleton: new sp.Skeleton(rec.data),
             state: new sp.AnimationState(sd) };
  }
  function release(inst) {
    if (!inst) return;
    var k = key(inst.gid, inst.side);
    (POOL[k] || (POOL[k] = [])).push(inst);
  }

  /** 没有 idle 角色位时的兜底顺序（93 个敌人连 Idle 都没有，anims[0] 常常是 Attack 片段，
      直接兜过去的表现是"站着不动却在循环挥砍"）：
      Default → Idle* → *_Default → 第一个不像动作的片段 → 最后才 anims[0] */
  function preferIdle(rec) {
    var A = (rec && rec.anims) || [], i;
    for (i = 0; i < A.length; i++) if (/^Default$/i.test(A[i])) return A[i];
    for (i = 0; i < A.length; i++) if (/^Idle/i.test(A[i])) return A[i];
    for (i = 0; i < A.length; i++) if (/_Default$/i.test(A[i])) return A[i];
    for (i = 0; i < A.length; i++) if (!/Attack|Combat|Die|Down|Skill|Stun|Move|Start|Jump|Run/i.test(A[i])) return A[i];
    return A.length ? A[0] : null;
  }
  /** 角色 → 片段名（构建期已算好，这里只做兜底链） */
  function clipOf(rec, role) {
    if (!rec) return null;
    var R = rec.roles || {};
    /* 晕眩在 anim.js 里是**当循环播**的，而构建期的 roles.stun 有 11 个敌人被指到了
       Stun_Begin/Stun_1/Stun_A（起手段）→ 表现是"反复播起手"。用构建期数据里的显式
       stunLoop（Stun → Stun_Loop 优先）纠正。 */
    if (role === 'stun' && rec.stunLoop) return rec.stunLoop;
    if (role === 'idle' && !R.idle) {
      var fi = preferIdle(rec);
      if (fi) return fi;
    }
    if (R[role]) return R[role];
    var CHAIN = {
      idle: ['idle'], move: ['move', 'idle'], attack: ['attack', 'idle'],
      skill: ['skill', 'attack', 'idle'], die: ['die', 'idle'], start: ['start', 'idle'], stun: ['stun', 'idle']
    };
    var c = CHAIN[role] || ['idle'];
    for (var i = 0; i < c.length; i++) if (R[c[i]]) return R[c[i]];
    return rec.anims && rec.anims.length ? rec.anims[0] : null;
  }

  /* ==========================================================================
     攻击动作相位对齐（移植自参考项目 render/spine.js）
     --------------------------------------------------------------------------
     参考项目：`attack(interval, once)` + `windUpPlan()` + `_hitTime()`
       · 引擎判定命中的那一刻，挥砍动作必须**正好走到命中帧**；
       · 片段整体按 `timeScale = 片段时长 / 攻击间隔` 播放，快慢跟着攻速走；
       · 没有命中帧数据时退回"片段中点"（参考项目的同一个兜底）。
     差别（为什么这样适配本项目）：
       本项目的引擎在**结算伤害的同一 tick** 才置 actionTimer / 重置 cd，渲染层拿不到
       "若干毫秒后要攻击"的前瞻（参考项目的快照缓冲有）。所以这里不做 `windUp` 的提前
       起手，而是直接把片段**从命中帧起播** —— 参考项目在"批次迟到、没来得及起手"时
       也是这么做的（spine.js:417 `start: hit`），效果就是挥砍与伤害数字/命中火花同帧。
     ========================================================================== */
  /** 骨架里 Extras/事件轨上的 OnAttack 时间 = 官方命中帧（参考 tools/assets/skel.mjs parseSkel） */
  function scanHits(data) {
    var hits = {};
    var anims = (data && data.animations) || [];
    for (var i = 0; i < anims.length; i++) {
      var a = anims[i], tl = a.timelines || [];
      for (var j = 0; j < tl.length; j++) {
        var ev = tl[j] && tl[j].events;
        if (!ev || !ev.length) continue;
        for (var k = 0; k < ev.length; k++) {
          var e = ev[k];
          var nm = e && e.data && e.data.name;
          /* 命中事件名：OnAttack / On_Attack（enemy_10110_mjcsdw 用的是带下划线的写法，语义完全相同）。
             不能放宽成 /attack/ —— AnimeAttack / BeastOnAttack 是另两个语义不同的事件，
             而这两个模型本来就另有正常的 OnAttack。 */
          if (!/^on[\s_\-]?attack$/i.test(String(nm || ''))) continue;
          (hits[a.name] || (hits[a.name] = [])).push(e.time);
        }
      }
      if (hits[a.name]) hits[a.name].sort(function (x, y) { return x - y; });
    }
    return hits;
  }
  /** 这个骨架真正用来"挥砍"的片段名；没有就返回 null（不要拿 Idle 去当攻击动作）。
      构建期 roles 缺 attack 时按片段名兜底挑一个 —— 与参考项目 anim-roles.mjs 的
      attackAny 优先级同源：先精确 Attack / Attack_A，再退到第一个非起手/收招的 Attack*。 */
  function attackClipOf(rec) {
    if (!rec) return null;
    var R = rec.roles || {};
    if (R.attack) return R.attack;
    var A = rec.anims || [], i;
    for (i = 0; i < A.length; i++) if (/^Attack(_[A-Za-z0-9]+)?$/.test(A[i])) return A[i];
    for (i = 0; i < A.length; i++) if (/^Attack/.test(A[i]) && !/_(Begin|Start|End)$/.test(A[i])) return A[i];
    return null;
  }
  /** 片段时长（构建期固化的 dur 表；缺失时回退到骨架自身） */
  function durOf(rec, name) {
    var d = rec && rec.durMap && rec.durMap[name];
    if (d > 0) return d;
    try {
      var a = rec.data.findAnimation(name);
      if (a && a.duration > 0) return a.duration;
    } catch (e) { }
    return 0;
  }
  /** 命中帧秒数：骨架 OnAttack 事件优先，其次片段中点（与参考项目 _hitTime 完全一致） */
  function hitOf(rec, name, dur) {
    var h = rec && rec.hits && rec.hits[name];
    if (h && h.length && isFinite(h[0])) return Math.max(0, Math.min(h[0], dur));
    return dur * 0.5;
  }

  /* ==========================================================================
     动作相位链：起手 / 循环 / 收招（移植自参考项目 render/spine.js 的 roles Clip 结构）
     --------------------------------------------------------------------------
     参考项目在构建期就把 roles 解析成 `{ begin, loop, end }`（tools/assets/anim-roles.mjs）；
     本项目的 data/chibi-anims.js 只固化了**一个**片段名（例如干员技能给的是
     `Skill_2_Begin`、普攻给的是 `Attack`）。这里在**运行期**把同一套动作的兄弟片段
     补出来 —— 官方 .skel 里它们本来就是同名前缀加后缀，所以这一步不需要改数据。
     效果：技能不再是「只播 0.13 秒起手就回 Idle」，而是 起手 → 循环 → 收招。
     ========================================================================== */
  function phases(rec, name) {
    if (!name) return null;
    var A = rec.anims || [];
    function has(n) { return !!n && A.indexOf(n) >= 0; }
    var pre = String(name).replace(/_(Begin|Start|Loop|End)$/, '');
    var begin = has(pre + '_Begin') ? pre + '_Begin' : (has(pre + '_Start') ? pre + '_Start' : null);
    var loop = has(pre) ? pre : (has(pre + '_Loop') ? pre + '_Loop' : null);
    var end = has(pre + '_End') ? pre + '_End' : null;
    if (!loop) loop = name;                       // 没有同族循环段：就用构建期给的那一段
    return { begin: begin, loop: loop, end: end };
  }

  function nowSec() { return ((w.performance && w.performance.now) ? w.performance.now() : Date.now()) / 1000; }
  /** 该实例正处在"不能被普攻打断"的过渡里（技能收招段 / 技能起手段）。
      渲染层的攻击分派会绕过 play()，所以必须有一个显式窗口，否则收招会被普攻一帧切掉。 */
  function busy(inst) {
    if (!inst || !inst.busyUntil) return false;
    if (inst.busyUntil > nowSec()) return true;
    inst.busyUntil = 0;
    return false;
  }

  /** 播放一个角色；返回是否真的播了。
      过渡用交叉淡入（参考 spine.js _play 的 mix 参数）：技能 0.08 / 倒地 0.05 /
      其余走 AnimationStateData.defaultMix = 0.10；只有**换模型补播**时才用 0 硬切。 */
  function play(inst, role, loopOverride) {
    if (!inst || !inst.rec) return false;
    var rec = inst.rec;
    var name = clipOf(rec, role);
    if (!name) return false;
    /* 同一个角色**不重播**：渲染层每帧都会调 play(role)。
       注意这里只看 curRole、不看 cur —— 起手段播完后，真正在循环的是排队接上的循环段，
       inst.cur 仍停在起手段的名字上；按片段名比较会让起手段每隔几百毫秒重播一次。 */
    if (inst.curRole === role) return true;
    var ph = phases(rec, name);
    var mix = (role === 'skill') ? MIX_SKILL : (role === 'die' ? MIX_DIE : (role === 'start' ? MIX_DEPLOY : undefined));
    var back = clipOf(rec, 'idle');
    /* 技能关闭：先播技能收招段，再回 idle（参考 spine.js setSkill(false) 的 skillEnd） */
    if (inst.curRole === 'skill' && role !== 'skill') {
      var sph = phases(rec, clipOf(rec, 'skill'));
      if (sph && sph.end && sph.end !== name) {
        if (setAnim(inst, sph.end, false, MIX_SKILL)) {
          if (back && back !== sph.end) queue(inst, back, true, 0);
          inst.curRole = role;
          inst.busyUntil = nowSec() + Math.max(0.08, durOf(rec, sph.end));
          return true;
        }
      }
    }
    /* 起手段：技能/眩晕的 Begin 先播一遍，循环段排队接上（只认真正的短前摇） */
    var bDur = (ph && ph.begin) ? durOf(rec, ph.begin) : 0;
    var bMax = (role === 'skill') ? SKILL_BEGIN_MAX : 1.5;
    if (ph && ph.begin && ph.begin !== name && ph.begin !== back && role !== 'die' &&
        bDur > 0 && bDur <= bMax) {
      if (setAnim(inst, ph.begin, false, mix)) {
        queue(inst, ph.loop, true, 0);
        inst.curRole = role;
        inst.busyUntil = nowSec() + Math.max(0.05, bDur);
        return true;
      }
    }
    var loop = (loopOverride != null) ? loopOverride
             : (role === 'idle' || role === 'move' || role === 'stun' || role === 'skill');
    if (!setAnim(inst, name, loop, mix)) return false;
    inst.curRole = role;
    if (!loop && back && back !== name && role !== 'die') queue(inst, back, true, 0.06);
    return true;
  }
  /** 真正下一次 setAnimation（带 mix），并记账 cur/entry；curRole 由调用方负责 */
  function setAnim(inst, name, loop, mix) {
    if (!inst || !inst.rec) return null;
    var e = null;
    try { e = inst.state.setAnimation(0, name, loop); } catch (err) { return null; }
    if (e && mix != null) e.mixDuration = mix;
    inst.cur = name;
    inst.entry = e;
    return e;
  }
  function queue(inst, name, loop, delay) {
    if (!inst || !inst.rec) return null;
    try { return inst.state.addAnimation(0, name, loop, delay || 0); } catch (e) { return null; }
  }
  function restart(inst, role, loopOverride) {
    if (!inst) return false;
    inst.curRole = null; inst.cur = null; inst.busyUntil = 0;
    return play(inst, role, loopOverride);
  }

  /* ==========================================================================
     落地动作（移植自参考项目 render/units.js 的 deploy() / _pendingDeployElapsed）
     --------------------------------------------------------------------------
     参考项目的坑（docs/history/0.2.3.md §28.22）：onDeploy 事件常常**早于**模型加载完成，
     朴素实现会让"落地动作"整段丢失。它的做法是把已流逝的演出时间记下来，模型到了
     再从那一刻续播，并且**已经播完的片段不重播**。这里原样搬过来。
     ========================================================================== */
  /**
   * 播落地动作，并快进到 elapsed 秒处。
   * @returns 是否真的播了（没有 Start 片段 / 已经播完 → false，调用方回落到 idle）
   */
  function deploy(inst, elapsed) {
    if (!inst || !inst.rec) return false;
    var rec = inst.rec;
    var name = clipOf(rec, 'start');
    if (!name || name === clipOf(rec, 'idle')) return false;
    var d = durOf(rec, name);
    var el = +elapsed || 0;
    if (d > 0 && el >= d) return false;                 // 落地动作已经演完了，不重播
    var at = Math.max(0, Math.min(el, Math.max(0, d - 1e-3)));
    var e = setAnim(inst, name, false, MIX_DEPLOY);      // 落地是硬切入（参考项目 mix: 0）
    if (!e) return false;
    /* 顺序要紧：先 seek 再排队 idle —— 队列的 delay 是按 last.trackTime 算的，
       seek 之后再 addAnimation，Idle 才会在"剩下的那段时间"之后接上。 */
    e.trackTime = at;
    e.timeScale = 1;
    var back = clipOf(rec, 'idle');
    if (back && back !== name) queue(inst, back, true, 0);
    inst.curRole = 'start';
    return true;
  }

  var MAX_TS = 4, MIN_TS = 0.35;
  /**
   * 一次攻击**刚刚发生**（引擎已在同一 tick 结算完伤害）。
   * @param inst  骨架实例
   * @param opts  { interval: 攻击间隔秒, loop: 持续交战循环挥砍, role: 默认 attack, whole: 从头整段播 }
   * @returns 是否成功驱动
   */
  function attack(inst, opts) {
    if (!inst || !inst.rec) return false;
    opts = opts || {};
    var rec = inst.rec;
    var role = opts.role || 'attack';
    var name = (role === 'attack') ? attackClipOf(rec) : clipOf(rec, role);
    /* 骨架根本没有攻击片段（例如构建期就没导出 attack 的干员）：交给 idle 继续演，
       绝不把 Idle 拖到"命中帧"上重播 —— 参考项目 _attackClip() 返回 null 时同理直接放弃 */
    if (!name) return false;
    var dur = durOf(rec, name) || 0.4;
    var hit = hitOf(rec, name, dur);
    var iv = +opts.interval > 0 ? +opts.interval : dur;
    var ts;
    if (opts.per) {
      /* 敌人：参考项目 render/units.js 里 `this.clipPerAttack = this.isEnemy` ——
         敌人是"每次攻击把片段**完整播一遍、按片段自己的速度**"，只有攻击间隔比片段还短时才加速
         （spine.js:402 `clampN(loopDur / Math.min(interval, loopDur), 1, 4)`）。
         本项目原来把干员那条 dur/interval 无条件套到敌人身上，而数据侧（583 个关卡实际用到的敌人）
         的片段时长平均只有官方攻击间隔的 53.5% → 25% 的敌人被压到下限 0.35，
         等于挥砍放慢近 3 倍（enemy_1082_soticn：片段 1.2s / 间隔 4.8s → ts 0.35，一刀演 3.4 秒）。
         改成 per 之后这些敌人 ts=1.0（原速），只有间隔 < 片段时才加速。 */
      ts = Math.max(1, Math.min(MAX_TS, dur / Math.min(iv, dur)));
    } else {
      ts = Math.max(MIN_TS, Math.min(MAX_TS, dur / Math.max(0.08, iv)));
    }
    var looping = !!opts.loop;
    var wholeStart = false;                 // 由下面的 entry 块定；回 Idle 的延迟要用它
    var e0 = inst.state.tracks ? inst.state.tracks[0] : null;
    /* 持续交战（被阻挡的近战敌人）：片段已经在循环挥砍，就别硬重播 ——
       只更新速度，并把相位**轻轻**拨回命中帧（参考 spine.js:421-430 的 80% 回拨）。 */
    if (looping && inst.cur === name && inst.curRole === role && e0) {
      e0.timeScale = ts;
      var t = e0.trackTime % dur, dd = hit - t;
      if (dd > dur / 2) dd -= dur; else if (dd < -dur / 2) dd += dur;
      e0.trackTime += dd * 0.8;
      return true;
    }
    var entry = null;
    try { entry = inst.state.setAnimation(0, name, looping); } catch (err) { return false; }
    if (entry) {
      entry.timeScale = ts;
      entry.mixDuration = MIX_ATK;
      /* 从命中帧起播：伤害已经结算完了，画面必须**立刻**是挥砍到位的那一帧。
         例外：命中帧贴在片段末尾时（例如老鲤 Attack 0.5s / 命中 0.467s，只剩 1 帧），
         起播就等于"挥砍只闪一帧"，观感反而更差 —— 这种情况整段从头播（参考项目
         spine.js:415 的 whole 分支：宁可晚一点点打中，也要把整段动作演完）。 */
      var rest = dur - hit;
      wholeStart = !!(opts.whole || rest < 0.12);
      entry.trackTime = wholeStart ? 0 : Math.max(0, Math.min(hit, dur - 1e-4));
    }
    inst.cur = name; inst.curRole = role; inst.entry = entry;
    if (!looping) {
      var back = clipOf(rec, 'idle');
      /* 整段起播（攻击前瞻：whole）时，回 Idle 必须**等这一段演完**。
         官方 spine 的 addAnimation(track,name,loop,delay) 里 delay 是「相对本段起播时刻的
         绝对阈值」—— vendor/spine-canvas.js:1383 的 nextTime = current.trackLast - next.delay
         （1386 行也是在 current.trackLast 上算），不是「上一段结束后再等几秒」。
         所以旧值 0.06 会在起播 0.06s 后就把挥砍换成 Idle：对「命中帧起播」的旧口径它只是
         「命中那一帧闪一下就收」，无害；但前瞻起手是从片段头起播，0.06s 还远没到官方命中帧，
         挥砍会被这一刀切掉、命中帧上看到的反而是站姿。
         传 0 ⇒ vendor:1809-1819 用「上一段时长 - 混合」算延迟 = 片段演完再回 Idle。
         非整段起播（命中帧起播的旧口径）仍用 0.06，观感与改动前逐帧一致。 */
      var qDelay = wholeStart ? 0 : 0.06;
      if (back && back !== name) { try { inst.state.addAnimation(0, back, true, qDelay); } catch (e2) { } }
    }
    return true;
  }

  function has(gid, side) { var r = CACHE[key(gid, side)]; return !!(r && r.ready); }
  function hasModel(gid, side) { return !!info(gid, side); }
  function anims(gid, side) { var r = CACHE[key(gid, side)]; return r && r.ready ? r.anims : (info(gid, side) || {}).anims || []; }
  function roles(gid, side) { return (info(gid, side) || {}).roles || {}; }
  /** 该侧是否有某个角色的真实片段（用来判断「反面没有 Die 要换正面」） */
  function hasRole(gid, side, role) { return !!roles(gid, side)[role]; }
  function dur(gid, side, role) {
    var inf = info(gid, side); if (!inf) return 0;
    var name = clipOf({ roles: inf.roles, anims: inf.anims }, role);
    return (inf.dur && inf.dur[name]) || 0;
  }
  function count() {
    var n = 0, ready = 0;
    Object.keys(CACHE).forEach(function (k) { n++; if (CACHE[k].ready) ready++; });
    return { total: n, ready: ready };
  }
  /* --------------------------------------------------------------------------
     第九十八轮（W1）：加载状态查询 —— 渲染层的**干员降级判定**只读这里
       'none'    清单里没有这个模型 → 永久用头像（不是失败，不提示）
       'loading' 正在下载 / 有界重试中 → 这一帧用头像（**暂时**降级）
       'ready'   已就绪 → 画官方小人（**进化**，只发生一次）
       'failed'  重试次数用尽 → 永久头像 + 必须提示玩家（不许静默）
     -------------------------------------------------------------------------- */
  function loadState(gid, side) {
    if (!hasModel(gid, side)) return 'none';
    var r = CACHE[key(gid, side)];
    if (r && r.ready) return 'ready';
    if (r && r.fatal) return 'failed';
    return 'loading';
  }
  function failInfo(gid, side) {
    var r = CACHE[key(gid, side)];
    if (!r) return { state: 'loading', err: null, tries: 0 };
    return { state: r.ready ? 'ready' : (r.fatal ? 'failed' : 'loading'), err: r.err || null, tries: r.tries || 0 };
  }
  /** 全场：已经"重试到上限"的模型清单（含敌人），用来决定要不要弹"刷新"提示 */
  function failedList() {
    var out = [];
    Object.keys(CACHE).forEach(function (k) {
      var r = CACHE[k];
      if (r && r.fatal) out.push({ key: k, gid: r.gid || '', side: r.side || '', err: r.err || '', tries: r.tries || 0 });
    });
    return out;
  }
  function preload(list, cb) {
    var q = (list || []).filter(function (x) { return x && hasModel(x.gid || x, x.side); });
    var i = 0, running = 0;
    function pump() {
      while (running < 4 && i < q.length) {
        var it = q[i++]; running++;
        var gid = it.gid || it, side = it.side || 'front';
        load(gid, side, function () { running--; if (i >= q.length && running === 0) { if (cb) cb(); } else pump(); });
      }
    }
    if (!q.length) { if (cb) cb(); return; }
    pump();
  }

  w.BAnim = {
    __cache: CACHE,
    load: load, instance: instance, release: release, play: play, restart: restart, attack: attack, deploy: deploy, busy: busy,
    hitOf: hitOf, durOf: durOf, scanHits: scanHits, phases: phases,
    enemyIds: enemyIds, enemyEntry: enemyEntry, applyData: applyData, loadAnimData: loadAnimData,
    animData: function () { return ANIMDATA; }, animDataState: function () { return ANIMDATA ? 'ready' : (ANIMDATA_FAILED ? 'failed' : 'loading'); },
    has: has, hasModel: hasModel, hasRole: hasRole, clipOf: clipOf,
    anims: anims, roles: roles, dur: dur, count: count, preload: preload,
    info: info, key: key,
    /* 第九十八轮（W1）：降级判定 / 失败清单 */
    loadState: loadState, failInfo: failInfo, failedList: failedList
  };
  loadAnimData();     // 异步；未就绪时全部走 scanHits + chibi-anims.js 的老逻辑
})(window);
