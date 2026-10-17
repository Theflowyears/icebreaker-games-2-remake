/* ==========================================================================
   构建：官方 Q 版小人「动画数据」提取器（事件轨 / 晕眩片段 / 包围盒 / 角色映射差异）
   --------------------------------------------------------------------------
   产物：
     1. 游戏/data/chibi-anim-data.js   window.CR_ANIMDATA  —— 引擎/渲染层直接消费的紧凑表
     2. 游戏/_dev/__animdata_out.json  全量原始档（含每个片段的时长与全部事件）
     3. 游戏/_dev/__animdata_stats.json 统计汇总（干员 vs 敌人、事件名分布、时间点分布）
   运行：node 构建/build_chibi_animdata.js [--limit N] [--only op|enemy]
   解析器：素材工程/spine/spine-core.js + spine-skeleton-binary.js
           （与 游戏/js/vendor/spine-canvas.js 内联的同一份 spine-ts 3.8 代码，逐行同源）
   ========================================================================== */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = 'F:/DSHtemporary/促融共竞复刻';
const SP = ROOT + '/素材工程/spine/';
const OP_SRC = ROOT + '/游戏/assets/chibi_battle';
const EN_SRC = ROOT + '/游戏/assets/chibi';
const OUT_JS = ROOT + '/游戏/data/chibi-anim-data.js';
const OUT_JSON = ROOT + '/游戏/data/chibi-anim-data.json';
const OUT_RAW = ROOT + '/游戏/_dev/__animdata_out.json';
const OUT_STATS = ROOT + '/游戏/_dev/__animdata_stats.json';

const argv = process.argv.slice(2);
function argVal(n, d) { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; }
const LIMIT = +argVal('--limit', 0) || 0;
const ONLY = argVal('--only', '');

/* ---- spine 解析器（与浏览器同一份源码） ---- */
const src = fs.readFileSync(SP + 'spine-core.js', 'utf8') + '\n' + fs.readFileSync(SP + 'spine-skeleton-binary.js', 'utf8');
const fn = new Function('module', 'exports', src + '\nreturn typeof spine !== "undefined" ? spine : null;');
const sp = fn({ exports: {} }, {});
function fakeTexture() { return { width: 2048, height: 2048, setFilters() { }, setWraps() { }, dispose() { }, getImage() { return {}; } }; }

/* ---- 角色候选表：与 构建/build_chibi.js 完全一致（差异表要按同一套规则比） ---- */
const ROLES = {
  idle:   ['Idle', 'Default', 'Relax'],
  move:   ['Move', 'Run', 'Move_Loop', 'Walk'],
  attack: ['Attack', 'Attack_Loop', 'Attack_Begin', 'Attack_End'],
  skill:  ['Skill_3_Loop', 'Skill_3_Begin', 'Skill_2_Loop', 'Skill_2_Begin', 'Skill_1_Loop', 'Skill_1_Begin', 'Skill', 'Skill_Loop', 'Skill_Begin', 'Skill_Down'],
  die:    ['Die', 'Death', 'Die_Loop'],
  start:  ['Start', 'Appear', 'Deploy'],
  stun:   ['Stun', 'Stun_Begin']
};
function pickRole(anims, cands) {
  for (let i = 0; i < cands.length; i++) if (anims.indexOf(cands[i]) >= 0) return cands[i];
  for (let j = 0; j < cands.length; j++) {
    const hit = anims.filter(n => n.indexOf(cands[j]) === 0)[0];
    if (hit) return hit;
  }
  return null;
}
/* 兜底链——和 游戏/js/battle/anim.js 的 clipOf() 逐条对齐：roles 缺了才走这里。
   用来判定「这个角色位是不是拿兜底片段顶的」。 */
const CHAIN = {
  idle: ['idle'], move: ['move', 'idle'], attack: ['attack', 'idle'],
  skill: ['skill', 'attack', 'idle'], die: ['die', 'idle'], start: ['start', 'idle'], stun: ['stun', 'idle']
};

function findSet(dir) {
  const files = fs.readdirSync(dir);
  const skels = files.filter(f => /\.skel$/.test(f)).sort();
  if (!skels.length) return null;
  const skel = skels[0];
  const stem = skel.replace(/\.skel$/, '');
  const base = stem.replace(/\$[0-9]+$/, '');
  const atlases = files.filter(f => /\.atlas$/.test(f));
  const atlas = atlases.indexOf(stem + '.atlas') >= 0 ? stem + '.atlas'
    : (atlases.filter(f => f.indexOf(base) === 0)[0] || atlases[0]);
  if (!atlas) return null;
  const pngs = files.filter(f => /\.png$/.test(f));
  const png = pngs.filter(f => f.indexOf(stem) === 0)[0]
    || pngs.filter(f => f.indexOf(atlas.replace(/\.atlas$/, '')) === 0)[0] || pngs[0];
  if (!png) return null;
  return { skel, stem, atlas, png };
}

const RE_HITNAME = /hit|atk|attack|muzzle|fire|shoot|point|weapon|damage|hurt|_h$|^h_/i;

/* 解析一个目录 → 侧别记录 */
function parseDir(dir) {
  const set = findSet(dir);
  if (!set) throw new Error('无 skel/atlas');
  const atlas = new sp.TextureAtlas(fs.readFileSync(path.join(dir, set.atlas), 'utf8'), fakeTexture, false);
  const data = new sp.SkeletonBinary(new sp.AtlasAttachmentLoader(atlas))
    .readSkeletonData(new Uint8Array(fs.readFileSync(path.join(dir, set.skel))));

  const anims = [], animsByName = {};
  let hasEvTimeline = 0;
  (data.animations || []).forEach(a => {
    const rec = { n: a.name, d: +a.duration.toFixed(4), ev: [] };
    (a.timelines || []).forEach(t => {
      const evs = t && t.events;      // 与 游戏/js/battle/anim.js scanHits() 同一判定
      if (!evs || !evs.length) return;
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i];
        rec.ev.push([+e.time.toFixed(4), (e.data && e.data.name) || '?']);
      }
    });
    rec.ev.sort((x, y) => x[0] - y[0]);
    anims.push(rec); animsByName[a.name] = rec;
  });
  const dataEvents = (data.events || []).map(e => e.name);
  const animNames = anims.map(a => a.n);

  /* 命中事件：所有事件名里凡是「像命中」的都收，不只 OnAttack。
     同时把原始事件名全量留档，供报告统计。 */
  const evIndex = {};                       // 事件名 -> { clip -> [t...] }
  anims.forEach(a => a.ev.forEach(pair => {
    const nm = pair[1];
    ((evIndex[nm] || (evIndex[nm] = {}))[a.n] || (evIndex[nm][a.n] = [])).push(pair[0]);
  }));
  const hitClips = {};                      // 命中判定用的片段 -> [t...]
  Object.keys(evIndex).forEach(nm => {
    if (!/^on.?attack$/i.test(nm)) return;
    Object.keys(evIndex[nm]).forEach(c => { hitClips[c] = evIndex[nm][c].slice(); });
  });
  /* 无 OnAttack 的骨架：退化候选（OnHit / Hit / Atk …）—— 只做「候补标记」，不冒充官方命中帧 */
  const altHit = {};
  Object.keys(evIndex).forEach(nm => {
    if (/^on.?attack$/i.test(nm)) return;
    if (!/^(on)?(hit|atk|attack|damage)$/i.test(nm)) return;
    Object.keys(evIndex[nm]).forEach(c => { (altHit[c] || (altHit[c] = [])).push([evIndex[nm][c], nm]); });
  });

  /* 骨架结构：命中相关骨骼 / 附件 / 插槽 */
  const bones = (data.bones || []).map(b => b.name);
  const slots = (data.slots || []).map(s => s.name);
  const skins = (data.skins || []).map(s => s.name);
  const hitBones = bones.filter(n => RE_HITNAME.test(n));
  const hitSlots = slots.filter(n => RE_HITNAME.test(n));
  const hitAtts = [];
  (data.skins || []).forEach(sk => {
    (sk.attachments || []).forEach((map, si) => {
      if (!map) return;
      Object.keys(map).forEach(k => { if (RE_HITNAME.test(String(k))) hitAtts.push(slots[si] + '/' + k); });
    });
  });

  /* 包围盒（setup pose） */
  const sk = new sp.Skeleton(data); sk.setToSetupPose(); sk.updateWorldTransform();
  const off = new sp.Vector2(), size = new sp.Vector2();
  sk.getBounds(off, size);

  const roles = {};
  Object.keys(ROLES).forEach(r => { const p = pickRole(animNames, ROLES[r]); if (p) roles[r] = p; });

  /* 兜底判定：roles 没有该角色位时，anim.js 会沿 CHAIN 退到哪个片段 */
  const fallback = {};
  ['idle', 'move', 'attack', 'skill', 'die', 'start', 'stun'].forEach(r => {
    if (roles[r]) return;
    const c = CHAIN[r] || ['idle'];
    let got = null;
    for (let i = 0; i < c.length; i++) if (roles[c[i]]) { got = roles[c[i]]; break; }
    if (!got && animNames.length) got = animNames[0];
    fallback[r] = got || null;
  });

  return {
    stem: set.stem, skel: set.skel, atlas: set.atlas, png: set.png,
    anims, evIndex, hitClips, altHit, dataEvents,
    hitBones, hitSlots, hitAtts: hitAtts.slice(0, 40), skins,
    bbox: { offX: +off.x.toFixed(2), offY: +off.y.toFixed(2), w: +size.x.toFixed(2), h: +size.y.toFixed(2) },
    roles, fallback
  };
}

/* ---- 遍历 ---- */
const result = { op: {}, enemy: {} };
const fail = [];
let okN = 0;
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };
const t0 = Date.now();

function each(srcDir, filterFn, put) {
  let ids = fs.readdirSync(srcDir).filter(d => isDir(path.join(srcDir, d)) && filterFn(d)).sort();
  if (LIMIT) ids = ids.slice(0, LIMIT);
  ids.forEach(gid => put(gid));
  return ids.length;
}

if (ONLY !== 'enemy') {
  each(OP_SRC, () => true, gid => {
    const rec = {};
    ['front', 'back'].forEach(side => {
      const dir = path.join(OP_SRC, gid, side);
      if (!isDir(dir)) return;
      try { rec[side] = parseDir(dir); okN++; }
      catch (e) { fail.push(gid + '/' + side + ': ' + e.message); }
    });
    if (rec.front || rec.back) result.op[gid] = rec;
  });
}
if (ONLY !== 'op') {
  each(EN_SRC, d => d.indexOf('enemy_') === 0, gid => {
    try { result.enemy[gid] = parseDir(path.join(EN_SRC, gid)); okN++; }
    catch (e) { fail.push(gid + ': ' + e.message); }
  });
}
const ms = Date.now() - t0;

/* ---- 统计 ---- */
function analyze(bucket, label) {
  const ids = Object.keys(bucket);
  const sides = [];
  ids.forEach(id => {
    const r = bucket[id];
    if (r.anims) sides.push({ id, side: '-', r });
    else ['front', 'back'].forEach(s => { if (r[s]) sides.push({ id, side: s, r: r[s] }); });
  });
  const st = {
    label, models: ids.length, sides: sides.length,
    withAnyEvent: 0, withOnAttack: 0, withAltHitOnly: 0, noHitAtAll: 0,
    eventNameHist: {}, hitTimeHist: {}, clipsWithHit: {},
    attackClipNoHit: [], stunClips: {}, noAttackClip: [], noStun: 0
  };
  sides.forEach(({ id, side, r }) => {
    const key = id + (side === '-' ? '' : '/' + side);
    let anyEv = false;
    Object.keys(r.evIndex).forEach(nm => { anyEv = true; st.eventNameHist[nm] = (st.eventNameHist[nm] || 0) + 1; });
    if (anyEv) st.withAnyEvent++;
    const hc = Object.keys(r.hitClips);
    if (hc.length) {
      st.withOnAttack++;
      hc.forEach(c => {
        st.clipsWithHit[c] = (st.clipsWithHit[c] || 0) + 1;
        r.hitClips[c].forEach(t => {
          const d = r.anims.find(a => a.n === c);
          const rel = d && d.d > 0 ? +(t / d.d).toFixed(2) : 0;
          const b = (Math.floor(rel * 20) / 20).toFixed(2);
          st.hitTimeHist[b] = (st.hitTimeHist[b] || 0) + 1;
        });
      });
    } else if (Object.keys(r.altHit).length) st.withAltHitOnly++;
    else st.noHitAtAll++;
    /* 攻击片段有没有命中事件 */
    const atk = r.roles.attack;
    if (!atk) st.noAttackClip.push(key);
    else if (!r.hitClips[atk]) st.attackClipNoHit.push(key + '→' + atk);
    /* 晕眩片段 */
    let hasStun = false;
    r.anims.forEach(a => { if (/^Stun/i.test(a.n)) { hasStun = true; st.stunClips[a.n] = (st.stunClips[a.n] || 0) + 1; } });
    if (!hasStun) st.noStun++;
  });
  return st;
}
const stats = {
  generated: new Date().toISOString(),
  source: { op: '游戏/assets/chibi_battle/<gid>/{front,back}', enemy: '游戏/assets/chibi/enemy_*/' },
  parser: '素材工程/spine/spine-core.js + spine-skeleton-binary.js (spine-ts 3.8, 与 js/vendor/spine-canvas.js 同源)',
  parseMs: ms, ok: okN, fail: fail.length, failSample: fail.slice(0, 20),
  op: analyze(result.op, 'op'), enemy: analyze(result.enemy, 'enemy')
};

/* ---- 落盘 ---- */
fs.mkdirSync(path.dirname(OUT_RAW), { recursive: true });
fs.writeFileSync(OUT_RAW, JSON.stringify(result));
fs.writeFileSync(OUT_STATS, JSON.stringify(stats, null, 1));

/* 引擎面向的紧凑表：只留渲染层真正要用的东西 */
const slim = { v: 1, note: '由 构建/build_chibi_animdata.js 生成；命中帧 = 官方 .skel 事件轨 OnAttack 的时间(秒)', op: {}, enemy: {} };
function slimRec(r) {
  const o = {};
  const hc = r.hitClips;
  if (Object.keys(hc).length) o.hit = hc;
  const ev = {};
  Object.keys(r.evIndex).forEach(nm => { ev[nm] = Object.keys(r.evIndex[nm]); });
  if (Object.keys(ev).length) o.ev = ev;
  const stun = {}, stunNames = [];
  r.anims.forEach(a => { if (/^Stun/i.test(a.n)) { stun[a.n] = a.d; stunNames.push(a.n); } });
  if (stunNames.length) {
    o.stun = stun;
    /* 该循环播的那一段：roles.stun 常被指到 Stun_Begin（build_chibi.js 的候选表只列了 Stun/Stun_Begin），
       而骨架里真正能循环的是 Stun / Stun_Loop。这里给出显式建议，运行期不用再猜。 */
    o.stunLoop = stunNames.indexOf('Stun') >= 0 ? 'Stun'
      : (stunNames.indexOf('Stun_Loop') >= 0 ? 'Stun_Loop'
      : (stunNames.filter(n => /^Stun(_[0-9A-Za-z]+)?$/.test(n))[0] || stunNames[0]));
  }
  const atkClip = r.roles.attack;
  o.atk = { clip: atkClip || null, dur: atkClip && (r.anims.find(a => a.n === atkClip) || {}).d || 0,
            hit: (atkClip && hc[atkClip] && hc[atkClip][0]) != null ? hc[atkClip][0] : null };
  if (Object.keys(r.fallback).length) o.fb = r.fallback;
  if (r.hitBones.length) o.hitBones = r.hitBones;
  if (r.hitSlots.length) o.hitSlots = r.hitSlots;
  return o;
}
Object.keys(result.op).forEach(gid => {
  const rec = result.op[gid]; const o = {};
  ['front', 'back'].forEach(s => { if (rec[s]) o[s] = slimRec(rec[s]); });
  if (Object.keys(o).length) slim.op[gid] = o;
});
Object.keys(result.enemy).forEach(gid => { slim.enemy[gid] = slimRec(result.enemy[gid]); });

const payload = JSON.stringify(slim);
const js = '/* 自动生成，请勿手改：由 构建/build_chibi_animdata.js 解析官方 .skel 事件轨得到 */\n' +
  'window.CR_ANIMDATA=' + payload + ';\n';
fs.writeFileSync(OUT_JS, js);
/* 同一份数据的 .json 孪生体：index.html 的加载清单不用改，运行期 fetch('data/chibi-anim-data.json') 即可 */
fs.writeFileSync(OUT_JSON, payload);

console.log('耗时 ' + (ms / 1000).toFixed(1) + 's  解析 ' + okN + ' 失败 ' + fail.length);
console.log('干员 ' + stats.op.models + ' 模型 / ' + stats.op.sides + ' 侧   敌人 ' + stats.enemy.models + ' 模型');
console.log('OP  带OnAttack ' + stats.op.withOnAttack + '  仅退化事件 ' + stats.op.withAltHitOnly + '  无任何命中 ' + stats.op.noHitAtAll + '  无Stun ' + stats.op.noStun);
console.log('EN  带OnAttack ' + stats.enemy.withOnAttack + '  仅退化事件 ' + stats.enemy.withAltHitOnly + '  无任何命中 ' + stats.enemy.noHitAtAll + '  无Stun ' + stats.enemy.noStun);
console.log('事件名(干员): ' + JSON.stringify(stats.op.eventNameHist));
console.log('事件名(敌人): ' + JSON.stringify(stats.enemy.eventNameHist));
console.log('产物 ' + OUT_JS + ' ' + (js.length / 1024).toFixed(0) + 'KB / ' + OUT_RAW + ' ' + (fs.statSync(OUT_RAW).size / 1024).toFixed(0) + 'KB');
if (fail.length) console.log('失败样例: ' + fail.slice(0, 8).join(' | '));
