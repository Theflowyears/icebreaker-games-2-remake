/* 促融共竞 · 障碍漂航（boating）官方子关卡构建
   来源：构建/gd-extra/levels__activities__act2multi__raftlevels__*.json（48 个子关卡）
   输出：游戏/data/gd-raft.js → window.GD_LEVELS_RAFT = [...]
        结构与 gd-levels.js 完全一致（id / options / w / h / grid / routes / packWaves / spawns）

   背景：正式玩法里障碍漂航是把 raftlevels 下的「航段」拼成一条航线
   （start-r-* 起点段 → mid-lr-* / mid-lu-* / mid-dr-* 中段 → end-l-* 终点段），
   每个航段都是一张 40×40 的海图（tile_codpsea + 12 格 tile_road 航道），
   自带 35~42 条路线、1 波敌人（定点浮标 / 红宝石飞翼 / 火盆浮标 / 术师快艇 / 潜水员 /
   不法分子 / 沉水物资箱 / 物资浮板 / 盐水健身客 / 终点信标塔 / 控潮术师 …）。
   容器关卡 act2multi_raft_*_basic 里放的是漂流艇本身（全手动推进器 ×8~10、基础浮板 ×2~4、涨潮控制 ×1）。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, '构建', 'gd-extra');
const OUT = path.join(ROOT, '游戏', 'data', 'gd-raft.js');

function convert(f, j) {
  const md = j.mapData; if (!md || !md.map) return null;
  const tiles = md.tiles || [];
  const grid = md.map.map(function (row) {
    return row.map(function (i) {
      const t = tiles[i] || {};
      return [(t.tileKey || '').replace('tile_', ''),
        t.heightType === 'HIGHLAND' ? 1 : 0,
        t.buildableType === 'NONE' ? 0 : (t.buildableType === 'ALL' ? 3 : (t.buildableType === 'MELEE' ? 1 : 2)),
        t.passableMask === 'FLY_ONLY' ? 0 : 1];
    });
  });
  const routes = (j.routes || []).map(function (rt) {
    const pts = [];
    const push = function (p) { if (p && typeof p.row === 'number') pts.push([p.col, p.row]); };
    push(rt.startPosition);
    (rt.checkpoints || []).forEach(function (c) { if (c && c.position) push(c.position); });
    push(rt.endPosition);
    const sp = rt.startPosition || {}, ep = rt.endPosition || {};
    const hasMove = (rt.checkpoints || []).some(function (c) { return c && c.type === 'MOVE' && c.position && (c.position.row || c.position.col); });
    return { pts: pts, fly: rt.motionMode === 'FLY', stat: pts.length > 0 && !hasMove && sp.row === ep.row && sp.col === ep.col };
  });

  let spawns = [], t0 = 0, packWaves = [];
  const rnd = function () { return Math.random(); };
  (j.waves || []).forEach(function (w, wi) {
    let maxEnd = 0;
    (w.fragments || []).forEach(function (fr) {
      const acts = (fr.actions || []).filter(function (a) {
        return a.actionType === 'SPAWN' && a.key && !/^trap_/.test(a.key) && !/^token_/.test(a.key);
      }).filter(function (a) { return !((a.count || 1) >= 8 && (a.interval || 1) <= 10); });
      const solo = [], packs = {};
      acts.forEach(function (a) { const k = a.randomSpawnGroupPackKey; if (k) (packs[k] = packs[k] || []).push(a); else solo.push(a); });
      const keys = Object.keys(packs);
      const mk = function (a) {
        const n = a.count || 1, iv = a.interval || 1, pre = (a.preDelay || 0);
        const start = t0 + (w.preDelay || 0) + (fr.preDelay || 0) + pre;
        maxEnd = Math.max(maxEnd, (w.preDelay || 0) + (fr.preDelay || 0) + pre + Math.max(0, n - 1) * iv);
        return { w: wi, t: +start.toFixed(2), id: a.key, n: n, iv: iv, ri: a.routeIndex || 0 };
      };
      const grpW = function (arr) { return Math.max.apply(null, arr.map(function (a) { return Number(a.weight) || 0; }).concat([0])); };
      if (keys.length) {
        const groups = {}, weights = {};
        const soloArr = solo.map(mk);
        if (soloArr.length) { groups['_solo'] = soloArr; weights['_solo'] = 0; }
        keys.forEach(function (k) { groups[k] = packs[k].map(mk); weights[k] = Math.max(1, grpW(packs[k])); });
        packWaves.push({ wi: wi, groups: groups, weights: weights });
        soloArr.forEach(function (s) { spawns.push(s); });
        const tot = keys.reduce(function (s2, k) { return s2 + weights[k]; }, 0);
        let r = rnd() * tot, pick = keys[0];
        for (let i = 0; i < keys.length; i++) { r -= weights[keys[i]]; if (r <= 0) { pick = keys[i]; break; } }
        (groups[pick] || []).forEach(function (s) { spawns.push(s); });
      } else {
        const arr = solo.map(mk);
        if (arr.length) packWaves.push({ wi: wi, groups: { '_solo': arr }, weights: { '_solo': 1 } });
        arr.forEach(function (s) { spawns.push(s); });
      }
    });
    t0 += maxEnd + (w.postDelay || 0) + 0.6;
  });
  spawns.sort(function (a, b) { return a.t - b.t; });
  let runMin = 0, runMax = 0;
  packWaves.forEach(function (pw) {
    const solo = (pw.groups['_solo'] || []).reduce(function (a, s) { return a + s.n; }, 0);
    let mn = 1e9, mx = 0;
    Object.keys(pw.groups).forEach(function (k) {
      if (k === '_solo') return;
      const c = pw.groups[k].reduce(function (a, s) { return a + s.n; }, 0);
      if (c < mn) mn = c; if (c > mx) mx = c;
    });
    if (mn === 1e9) { mn = mx = 0; }
    runMin += solo + mn; runMax += solo + mx;
  });

  const enemyOverrides = {};
  (j.enemyDbRefs || []).forEach(function (r) {
    const ov0 = r.overwrittenData || {};
    const ov = ov0.attributes || ov0, out = {};
    ['maxHp', 'atk', 'def', 'magicResistance', 'moveSpeed', 'baseAttackTime', 'blockCnt', 'weight', 'lifePointReduce', 'rangeRadius'].forEach(function (k) {
      const f2 = ov[k]; if (f2 && f2.m_defined && f2.m_value != null) out[k] = f2.m_value;
    });
    if (Object.keys(out).length) enemyOverrides[r.id] = { level: r.level || 0, attrs: out };
  });

  // id：文件名里的最后一段，统一加 act2multi_raft_ 前缀，避免和主关卡表冲突
  // 文件名形如 ...__raftlevels__[hard__|training__]level_act2multi_raft_<seg>.json
  const seg = f.replace(/\.json$/, '').split('__').pop().replace(/^level_act2multi_raft_/, '');
  const id = 'act2multi_raft_' + seg;
  return { id: id, seg: seg, runTotal: spawns.reduce(function (a, s) { return a + s.n; }, 0), runTotalMin: runMin, runTotalMax: runMax,
    packWaves: packWaves, enemyOverrides: enemyOverrides,
    options: j.options, w: md.map[0].length, h: md.map.length, grid: grid, routes: routes, spawns: spawns };
}

const out = [];
fs.readdirSync(SRC).filter(function (f) { return /\.json$/.test(f); }).forEach(function (f) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8')); } catch (e) { return; }
  const rec = convert(f, j);
  if (rec) out.push(rec);
});
out.sort(function (a, b) { return a.id.localeCompare(b.id); });
/* ---------- 航线（course） ----------
   官方航线由 start-r-* → mid-* → end-l-* 拼成；具体的分段顺序官方没有公开数据表，
   这里按「起点段 → 若干中段（含分支）→ 终点段」的结构给每个比赛项目定一条固定航线，
   段号取自官方航段池。高级赛用 hard__ 系列，教学用 training__ 系列。 */
const COURSE = {
  'IG-OR-1': ['act2multi_raft_start-r-1', 'act2multi_raft_mid-lr-1', 'act2multi_raft_mid-lr-2', 'act2multi_raft_end-l-1'],
  'IG-OR-2': ['act2multi_raft_start-r-2', 'act2multi_raft_mid-lr-3', 'act2multi_raft_mid-lr-b-1', 'act2multi_raft_mid-lr-4', 'act2multi_raft_end-l-2'],
  'IG-S-4': ['act2multi_raft_hard_start-r-1', 'act2multi_raft_hard_mid-lr-1', 'act2multi_raft_hard_mid-lr-b-1',
    'act2multi_raft_hard_mid-lr-2', 'act2multi_raft_hard_end-l-1'],
  'IG-TR-2': ['act2multi_raft_tr_start-r', 'act2multi_raft_tr_end-l']
};
const have = {};
out.forEach(function (L) { have[L.id] = 1; });
Object.keys(COURSE).forEach(function (k) {
  COURSE[k] = COURSE[k].filter(function (c) { return have[c]; });
  if (!COURSE[k].length) delete COURSE[k];
});
fs.writeFileSync(OUT, '/* 自动生成，勿手改：node 构建/build_raft_levels.js\n' +
  '   障碍漂航官方航段（48 个），结构与 gd-levels.js 相同 */\n' +
  'window.GD_LEVELS_RAFT=' + JSON.stringify(out) + ';\n' +
  '/* 每个比赛项目的航线（航段 id 序列） */\n' +
  'window.CR_RAFT_COURSE=' + JSON.stringify(COURSE) + ';\n', 'utf8');
console.log('[raft] 航线: ' + JSON.stringify(Object.keys(COURSE).map(function (k) { return k + '=' + COURSE[k].length + '段'; })));
console.log('[raft] ' + out.length + ' 个航段，' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
out.forEach(function (L) {
  console.log('  ' + L.id.padEnd(34) + L.w + 'x' + L.h + '  route=' + L.routes.length + '  wave=' + L.packWaves.length + '  出怪=' + L.runTotal + '(' + L.runTotalMin + '~' + L.runTotalMax + ')');
});
