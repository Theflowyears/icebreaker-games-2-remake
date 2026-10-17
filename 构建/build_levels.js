const fs=require('fs'), path=require('path');
const R='./gd', OUT='F:/DSHtemporary/促融共竞复刻/游戏/gd';
// 输出目标：游戏/gd（旧位置，保留兼容） + 游戏/data/gd-levels.js（网页工程实际加载位置）
const OUT2='F:/DSHtemporary/促融共竞复刻/游戏/data';
const DATA='F:/DSHtemporary/促融共竞复刻/游戏/data/';
// 可复现随机（AK_SEED 环境变量；不设则真随机）
let __seed = process.env.AK_SEED ? (parseInt(process.env.AK_SEED,10)>>>0) : (Date.now()>>>0);
const __rng = () => { __seed = (__seed*1664525 + 1013904223) >>> 0; return __seed / 4294967296; };

/* ==========================================================================
   第 116 轮（W5）· 出怪包抽样的「目标可达」硬约束
   --------------------------------------------------------------------------
   问题（见 文档/115 §5.3）：官方每波从若干 randomSpawnGroupPackKey 包里**按权重随机选 1 个**，
   构建期与运行期都照这个规则抽；于是会出现「关卡目标要求击倒某类敌人 N 个，而抽到的包里一个都没有」：
     · IG-S-1（act2multi_hard-01）阶段一「渗透 18 密探」：密探全在 wave1 的 a1 包里（30 只），
       而 a1 的权重是 1、a4/a5 各 50 ⇒ 绝大多数局一个密探都不出，目标永远不可达；
     · act1multi_rm06（黑夜留形）阶段二/进阶「突击 75% / 所有 领袖」：领袖全在 wave3 的部分包里，
       而其余候选包（g5_ / g4_ 系列，带 hg=raid）在本关的开局分组里会被整包过滤掉 ⇒ 抽到它们就是 0 领袖。
   本轮口径（W5 文档 §2）：**目标按类型计数时，出怪包必须保证该类型数量 ≥ 目标 n**。
     · 约束来源不是手抄表，而是直接读上一次生成的 游戏/data/levels-meta.js 的 objectives
       （assault → 至少 1 名领袖；infiltrate 且 target 是敌人名 → 该名字的敌人 ≥ n，取三档最大值）；
     · 判定按**运行期真规则**算：每波候选包逐个算数量，取「最坏组合」（每波取最小贡献之和）；
       同时按 hiddenGroup（hg）与关卡 runes 的 grpOn 做难度分组过滤，规则与 engine.buildSpawns 逐条一致；
     · 不满足时**剔除**那些达不到要求的候选包（weights 置 0，groups 保留以便排查），
       直到「最坏组合也够」；剔除后 runTotal / runMin / runMax 按存活候选重算。
   为什么必须动数据而不是改引擎：运行期 engine.buildSpawns 会用本局 rnd 重新抽包，
   所以只改构建期抽样等于没改 —— 必须让 data 里的候选集合本身满足约束。
   ========================================================================== */
function loadWinFS(p){ const w={}; new Function('window', fs.readFileSync(p,'utf8') + '; return window;')(w); return w; }
function tryWin(p, pick){ try { return pick(loadWinFS(p)); } catch (e) { return null; } }
const METAS   = tryWin(DATA+'levels-meta.js', w => w.CR_LEVELS) || [];
const ENEMIES = tryWin(DATA+'gd-enemies.js',  w => w.GD_ENEMIES) || {};
const EFLAG   = tryWin(DATA+'enemy-flags.js', w => w.CR_EFLAG) || {};
const __RUNES  = tryWin(DATA+'level-runes.js', w => ({ r: w.CR_RUNES || {}, b: w.CR_BRANCHES || {} })) || { r:{}, b:{} };
const RUNES = __RUNES.r, BRANCHES = __RUNES.b;
if (!METAS.length) console.log('（WARN 读不到 levels-meta.js：本轮跳过「目标可达」约束，出怪包沿用纯加权抽样）');

function enemyName(k){ const a=ENEMIES[k]; return (a && a[0] && a[0].name) ? a[0].name : ''; }
function rankOf(k){ const f=EFLAG[k]; return f ? f[1] : 0; }
/* 目标 target 是不是「怪物名」（只在 GD_ENEMIES 里出现过才算按类型计；平民/留声机这类不算） */
const ENNAME_CACHE = {};
function isEnemyTarget(word){
  if (!word) return false;
  if (ENNAME_CACHE.hasOwnProperty(word)) return ENNAME_CACHE[word];
  let hit = false;
  for (const k in ENEMIES) { if (enemyName(k).indexOf(word) >= 0) { hit = true; break; } }
  return (ENNAME_CACHE[word] = hit);
}
/* 与 游戏/js/ui/room.js / 构建/build_levelsmeta.js 的 codeCands 逐条一致 */
function codeCands(code){
  const base=String(code).replace(/-/g,'_'); const o=[code, base];
  const add=c=>{ if(c && o.indexOf(c)<0) o.push(c); };
  add(base);
  add(base.replace(/_rm_ex(\d)/,'_rm$1')); add(base.replace(/_ex_(.+)$/,'_$1')); add(base.replace(/_ex(\d+)$/,'_$1'));
  add(base.replace(/_fortress_ex_/,'_fortress_')); add(base.replace(/_hard_raft$/,'_raft')); add(base.replace(/_ex_raft$/,'_raft'));
  add(base.replace(/_hard_football$/,'_football')); add(base.replace(/_ex_football$/,'_football')); add(base.replace(/_tr(\d+)$/,'_tr$1'));
  add(base+'_normal_basic'); add(base.replace(/_raft$/,'_raft_normal_basic')); add(base.replace(/_ex_raft$/,'_raft_ex_basic'));
  add(base.replace(/_hard_raft$/,'_raft_hard_basic')); add(base.replace(/_tr02$/,'_raft_tr_basic'));
  add(base.replace(/^act2multi_raft$/,'act2multi_raft_normal_basic'));
  o.slice().forEach(c=>add(c.replace(/_/g,'-')));
  return o;
}
const MASK_OF = { novice:'NORMAL', advanced:'FOUR_STAR', expert:'FOUR_STAR', train:'NORMAL', s1:'NORMAL' };
const FB_OF   = { novice:'normal', advanced:'fstar', expert:'raid' };
/* 与 engine.buildSpawns 一致：难度分组 = runes.ALL.grpOn + runes[mask].grpOn；都没有才按难度名兜底 */
function groupSetOf(gdId, meta){
  const r = RUNES[gdId] || null; const g = {}; let any = false;
  const mask = MASK_OF[meta.diff] || 'NORMAL';
  if (r) {
    [((r.ALL||{}).grpOn)||[], ((r[mask]||{}).grpOn)||[]].forEach(arr => (arr||[]).forEach(x => { if (x) { g[x]=1; any=true; } }));
  }
  if (!any) { const fb = FB_OF[meta.diff]; if (fb) g[fb]=1; }
  return g;
}
function countIn(arr, req, grp){
  let n = 0;
  (arr||[]).forEach(s => {
    if (s.hg && !grp[s.hg]) return;                     // 运行期按难度分组过滤
    if (req.kind === 'leader') { if (rankOf(s.id) === 2) n += s.n; }
    else if (enemyName(s.id).indexOf(req.name) >= 0) n += s.n;
  });
  return n;
}
/* 某关卡「按类型计」的目标要求：直接来自上一次生成的元数据，避免和 build_levelsmeta 的 OBJ 表两处漂移 */
/* 元数据 code → 候选官方关卡 id 列表（一个关卡可能被多份元数据引用：同上图不同难度） */
const META_INDEX = METAS.map(meta => ({ meta: meta, cands: codeCands(meta.code) }));
function metasOf(gdId){
  const norm = gdId.replace(/-/g, '_');
  return META_INDEX.filter(rec => rec.cands.indexOf(gdId) >= 0 || rec.cands.some(c => c.replace(/-/g, '_') === norm))
    .map(rec => rec.meta);
}
/* 关卡需要满足的要求（合并同关卡的多份元数据：同类型取最大值，难度分组各自保留） */
function reqsOf(gdId){
  const metas = metasOf(gdId);
  if (!metas.length) return [];
  const map = {}, out = [];
  metas.forEach(meta => {
    (meta.objectives || []).forEach(o => {
      let key = null, min = 0;
      if (o.type === 'assault') { key = 'leader'; min = 1; }
      else if (o.type === 'infiltrate' && isEnemyTarget(o.target)) { key = 'name:' + o.target; min = Number(o.n) || 0; }
      if (!key) return;
      let r = map[key];
      if (!r) { r = map[key] = { kind: key === 'leader' ? 'leader' : 'name', name: o.target || '领袖', min: 0 }; out.push(r); }
      if (min > r.min) r.min = min;
    });
  });
  out.forEach(r => {
    r.diffs = metas.map(m => ({ diff: m.diff, mask: MASK_OF[m.diff] || 'NORMAL', groups: groupSetOf(gdId, m) }));
    r.stageIds = metas.map(m => m.id);
  });
  return out;
}
function branchCountOf(gdId, req){
  const br = (BRANCHES[gdId] || {}).br || {};
  let n = 0;
  Object.keys(br).forEach(name => {
    (br[name] || []).forEach(a => {
      if (a.a !== 'SPAWN' || !a.k) return;
      if (req.kind === 'leader') { if (rankOf(a.k) === 2) n += (a.n || 1); }
      else if (enemyName(a.k).indexOf(req.name) >= 0) n += (a.n || 1);
    });
  });
  return n;
}
/* 最坏组合：每波「存活候选包里该类型的最小数量」之和（= 任何一局都至少能拿到的数量） */
function worstOf(waves, req){
  let worst = 0; const per = [];
  waves.forEach(wv => {
    let soloF = Infinity;
    req.diffs.forEach(d => { const c = countIn(wv.groups['_solo'] || [], req, d.groups); if (c < soloF) soloF = c; });
    if (!isFinite(soloF)) soloF = 0;
    const cands = Object.keys(wv.groups).filter(k => k !== '_solo' && (wv.weights[k] || 0) > 0);
    let minF = 0, maxF = 0;
    if (cands.length) {
      minF = Infinity; maxF = 0;
      cands.forEach(k => {
        let f = Infinity;
        req.diffs.forEach(d => { const c = countIn(wv.groups[k], req, d.groups); if (c < f) f = c; });
        if (f < minF) minF = f; if (f > maxF) maxF = f;
      });
    }
    per.push({ wi: wv.wi, minF: minF, maxF: maxF, cands: cands });
    worst += soloF + minF;
  });
  return { worst: worst, per: per };
}
const candGuarantee = (wv, req, k) => {   // 某个候选包在**所有可达难度**下都至少能给的该类型数量
  let f = Infinity;
  req.diffs.forEach(d => { const c = countIn(wv.groups[k], req, d.groups); if (c < f) f = c; });
  return f;
};
/* 让「最坏组合」≥ 目标：只剔除必要的候选包（保留仍能满足目标的最多样式） */
function satisfyReq(waves, req){
  const st = worstOf(waves, req);
  const dropped = [];
  if (st.worst >= req.min) return { ok: true, worst: st.worst, dropped: dropped, total: st.worst };
  if (!st.per.some(x => x.maxF > x.minF)) {
    /* 出怪包里根本没有这类敌人：看看是不是走官方分支（装置/虫卵触发）生成的 */
    const bn = branchCountOf(req.gid, req);
    return { ok: bn >= req.min, worst: st.worst, dropped: dropped, total: bn, byBranch: bn };
  }
  let total = st.worst;
  st.per.slice().sort((a, b) => (b.maxF - b.minF) - (a.maxF - a.minF)).forEach(x => {
    if (total >= req.min) return;
    if (x.maxF <= x.minF) return;
    const wv = waves.filter(q => q.wi === x.wi)[0]; if (!wv) return;
    /* 这一波至少要贡献 need 个；取「能满足 need 的最小可保证值 t」，只剔掉 f < t 的候选包，
       这样仍保留尽量多的出怪包组合（而不是一律收敛到 maxF）。 */
    const need = req.min - (total - x.minF);
    const fs = x.cands.map(k => ({ k: k, f: candGuarantee(wv, req, k) }));
    const ts = fs.map(q => q.f).filter(v => v >= Math.max(x.minF, need)).sort((a, b) => a - b);
    if (!ts.length) return;
    const t = ts[0];
    fs.forEach(q => { if (q.f < t) { wv.weights[q.k] = 0; dropped.push('wave' + x.wi + ':' + q.k + '(f=' + q.f + ')'); } });
    total = total - x.minF + t;
  });
  const st2 = worstOf(waves, req);
  return { ok: st2.worst >= req.min, worst: st2.worst, dropped: dropped, total: st2.worst };
}

const levels=[];
const FILES = fs.readdirSync(R).filter(x=>x.startsWith('levels__'));
const idOfFile = f => f.replace('levels__activities__','').replace('__','/').replace('level_','').replace('.json','').split('/').pop();
for(const f of FILES){
  let j; try{ j=JSON.parse(fs.readFileSync(path.join(R,f),'utf8')); }catch(e){ continue; }
  if(!j.mapData) continue;
  const md=j.mapData, tiles=md.tiles;
  /* 官方地块 blackboard（tile_mire 层面的额外参数：活性源石的 damage/atk/attack_speed/duration、
     防御符文的 def、医疗符文的 HP_RECOVERY_RATIO_BY_MAX_HP …）。
     同一关里同名地块可能有不同参数（IG-7 的活性源石按左/上/右三套数值），
     所以按「格子」记录：cell[4] = tileBB 数组下标。 */
  const tileBB=[], bbIdx={};
  /* 官方 mapData 里两套行序是**相反**的（本轮查证）：
       · mapData.tiles 是行主序、row 0 = 地图上边缘（与 routes 的 row 同序）；
       · mapData.map 的行是"自下而上"排的（row 0 = 地图下边缘），它的数值是自下而上的格子序号。
     所以按 map 展开成 grid 时必须把行序翻回来，否则整张地图相对路线上下颠倒。 */
  const rowsTopDown = md.map.slice().reverse();
  const grid=rowsTopDown.map(row=>row.map(i=>{ const t=tiles[i]||{};
    const cell=[ (t.tileKey||'').replace('tile_',''),
      t.heightType==='HIGHLAND'?1:0,
      t.buildableType==='NONE'?0:(t.buildableType==='ALL'?3:(t.buildableType==='MELEE'?1:2)),
      t.passableMask==='FLY_ONLY'?0:1 ];
    if(t.blackboard && t.blackboard.length){
      const bbo={};
      t.blackboard.forEach(b=>{ bbo[b.key]=(b.valueStr!=null&&b.valueStr!=='')?b.valueStr:b.value; });
      if(Object.keys(bbo).length){
        const sig=JSON.stringify(bbo);
        let ix=bbIdx[sig]; if(ix==null){ ix=tileBB.length; tileBB.push(bbo); bbIdx[sig]=ix; }
        cell[4]=ix;
      }
    }
    return cell; }));
  const routes=(j.routes||[]).map(rt=>{
    const pts=[]; const push=p=>{ if(p&&typeof p.row==='number'&&(p.row||p.col)) pts.push([p.col,p.row]); };
    push(rt.startPosition);
    (rt.checkpoints||[]).forEach(c=>{ if(c&&c.position) push(c.position); });
    push(rt.endPosition);
    const sp=rt.startPosition||{}, ep=rt.endPosition||{};
    const hasMove=(rt.checkpoints||[]).some(c=>c&&c.type==='MOVE'&&c.position&&(c.position.row||c.position.col));
    // 起点=终点且没有 MOVE 检查点 -> 驻守单位（原地不动，如留声机守军）
    const stat = pts.length>0 && !hasMove && sp.row===ep.row && sp.col===ep.col;
    const fly = rt.motionMode==='FLY';
    return { pts, fly, stat };
  });

  /* 官方的 randomSeed 决定每波随机出怪包的选择；这里把构建期的"抽样"也用它播种，
     这样：①同一关每次构建得到同一份 spawns/敌人总数（可复现）；②与运行期（引擎同样用该 seed）一致。 */
  if (typeof j.randomSeed === 'number' && j.randomSeed > 0) __seed = j.randomSeed >>> 0;
  // ---- 出怪：官方 randomSpawnGroupPackKey 机制（每波按包权重随机选 1 个整包，战斗开始时投掷）----
  let t0=0;
  const waveStructs=[];
  (j.waves||[]).forEach((w,wi)=>{
    let maxEnd=0;
    let struct = null;
    (w.fragments||[]).forEach(fr=>{
      /* 【第五十四轮修正】原来这里直接把 "count>=8 且 interval<=10" 的动作**丢掉**，
         本意是"官方『敌人数量』不含加时增援"，但那只是**显示口径**，丢掉就等于关卡里真的不出这些敌人了：
         实测 48 关里被丢掉 38 条动作、586 个敌人（IG-14 的天桩-乙×155、IG-1 的游击队战士×24…）。
         现在改为：动作全部保留（加 ot:1 标记），只有"关卡敌人总数"的统计把它们排除在外。 */
      const actsAll=(fr.actions||[]).filter(a=>a.actionType==='SPAWN'&&a.key&&!a.key.startsWith('trap_')&&!a.key.startsWith('token_'))
        .map(a=>Object.assign({}, a, ((a.count||1)>=8 && (a.interval||1)<=10) ? { ot:1 } : {}));
      const solo=[], packs={};
      actsAll.forEach(a=>{ const k=a.randomSpawnGroupPackKey; if(k){ (packs[k]=packs[k]||[]).push(a); } else solo.push(a); });
      const keys=Object.keys(packs);
      const mk = a => { const n=a.count||1, iv=a.interval||1, pre=(a.preDelay||0);
        const start=t0+(w.preDelay||0)+(fr.preDelay||0)+pre;
        maxEnd=Math.max(maxEnd,(w.preDelay||0)+(fr.preDelay||0)+pre+Math.max(0,n-1)*iv);
        /* hiddenGroup = 官方难度分组：normal=初级赛 / fstar=高级赛 / raid=特级赛；为空表示各难度都出。 */
        const rec = { w:wi, t:+start.toFixed(2), id:a.key, n, iv, ri:a.routeIndex||0 };
        if (a.ot) rec.ot = 1;
        if (a.hiddenGroup) rec.hg = String(a.hiddenGroup);
        return rec; };
      // 官方权重只看带 randomSpawnGroupKey 的动作（同包其余动作 weight=0 不参与选择）
      const grpW = arr => Math.max.apply(null, arr.map(a=>Number(a.weight)||0).concat([0]));
      if (!struct) struct = { wi: wi, groups: {}, weights: {}, maxEnd: 0 };
      const soloArr = solo.map(mk);
      if (soloArr.length) { struct.groups['_solo'] = (struct.groups['_solo']||[]).concat(soloArr); struct.weights['_solo'] = 0; }
      keys.forEach(k=>{
        const recs = packs[k].map(mk);
        struct.groups[k] = (struct.groups[k]||[]).concat(recs);
        struct.weights[k] = Math.max(1, grpW(packs[k]));
      });
    });
    /* 只有真的有出怪动作的波才进 packWaves（原来只在 solo/包非空时 push，波次总数影响堡垒守御的 wavesTotal） */
    if (struct && Object.keys(struct.groups).length) { struct.maxEnd = maxEnd; waveStructs.push(struct); }
    t0 += maxEnd + (w.postDelay||0) + 0.6;
  });

  /* ---- 第 116 轮（W5）：把「目标按类型计」的硬约束落到候选包集合上 ---- */
  const gdId = idOfFile(f);
  const goalFix = [];
  const reqs = reqsOf(gdId);
  reqs.forEach(req => {
    req.gid = gdId;
    const r = satisfyReq(waveStructs, req);
    const rec = { k: (req.kind === 'leader' ? '领袖' : req.name), need: req.min, worst: (r.byBranch != null ? r.byBranch : r.worst), ok: !!r.ok };
    if (r.byBranch != null) { rec.branch = r.byBranch; rec.packWorst = r.worst; }
    if (r.dropped && r.dropped.length) rec.dropped = r.dropped;
    goalFix.push(rec);
    if (!r.ok) console.log('  [WARN 目标不可达] ' + gdId + ' 需要 ' + rec.k + ' ≥ ' + req.min + '，最坏只有 ' + r.worst +
      (r.byBranch != null ? '（出怪包 0，官方分支可给 ' + r.byBranch + ' —— 需装置/分支在运行期真的触发）' : ''));
    else if (r.dropped && r.dropped.length) console.log('  [目标可达] ' + gdId + ' ' + rec.k + ' ≥ ' + req.min + '（最坏 ' + r.worst + '）剔除候选包：' + r.dropped.join(', '));
    else if (r.byBranch != null) console.log('  [目标可达·官方分支] ' + gdId + ' ' + rec.k + ' ≥ ' + req.min + '（出怪包不含该敌人，官方分支可给 ' + r.byBranch + ' 名）');
  });

  // ---- 构建期抽样：只在存活候选包里按权重抽（与运行期规则相同，保证 spawns == 一局真实出怪）----
  let spawns=[], packWaves=[];
  const chosenPush = arr => { for (const s of arr) spawns.push(s); };
  waveStructs.forEach(wv => {
    const groups = wv.groups, weights = wv.weights;
    const soloArr = groups['_solo'] || [];
    const keys = Object.keys(groups).filter(k => k !== '_solo' && (weights[k] || 0) > 0);
    if (keys.length) {
      const tot = keys.reduce((s2,k)=>s2+weights[k],0);
      let r=__rng()*tot, pick=keys[keys.length-1];
      for(const k of keys){ r-=weights[k]; if(r<=0){ pick=k; break; } }
      chosenPush(soloArr); chosenPush(groups[pick]);
    } else {
      chosenPush(soloArr);
    }
    packWaves.push({ wi: wv.wi, groups: groups, weights: weights });
  });
  spawns.sort((a,b2)=>a.t-b2.t);
  // 各波不同包组合的出怪总数区间（用于关卡预览显示）
  let runMin=0, runMax=0;
  packWaves.forEach(pw=>{
    const cnt = arr => (arr||[]).filter(s2=>!s2.ot).reduce((a,s2)=>a+s2.n,0);   // ot（加时增援）不计入官方「敌人数量」
    const solo=cnt(pw.groups['_solo']||[]);   // solo 恒定触发
    let mn=1e9, mx=0;
    Object.keys(pw.groups).forEach(k=>{ if(k==='_solo') return; if((pw.weights[k]||0)<=0) return;
      const c=cnt(pw.groups[k]); if(c<mn)mn=c; if(c>mx)mx=c; });
    if(mn===1e9){ mn=mx=0; }
    runMin += solo+mn; runMax += solo+mx;
  });

  // ---- 关卡级官方覆盖 / 敌人等级 ----
  const refLevel={}, enemyOverrides={};
  (j.enemyDbRefs||[]).forEach(r=>{
    refLevel[r.id]=r.level||0;
    const ov0=r.overwrittenData||{};
    const ov=ov0.attributes||ov0, out={};   // 注意：官方把属性放在 overwrittenData.attributes 下
    ['maxHp','atk','def','magicResistance','moveSpeed','baseAttackTime','blockCnt','weight','lifePointReduce','rangeRadius'].forEach(k=>{
      const f2=ov[k]; if(f2 && f2.m_defined && f2.m_value!=null) out[k]=f2.m_value;
    });
    if(Object.keys(out).length) enemyOverrides[r.id]={ level:r.level||0, attrs:out };
  });

  const rec = { id: gdId, runTotal: spawns.reduce((a,s2)=>a+s2.n,0), runTotalMin: runMin, runTotalMax: runMax, packWaves, enemyOverrides, refLevel,
    seed:(typeof j.randomSeed==='number'&&j.randomSeed>0)?(j.randomSeed>>>0):undefined,
    options:j.options, w:md.map[0].length, h:md.map.length, grid, routes, spawns,
    tileBB: tileBB.length ? tileBB : undefined };
  if (goalFix.length) rec.goalFix = goalFix;   // 只记录「按类型计目标」的关卡，便于探针/排查
  levels.push(rec);
}
levels.sort((a,b2)=>a.id.localeCompare(b2.id));
const JS='window.GD_LEVELS='+JSON.stringify(levels)+';\n';
// 旧位置（游戏/gd）只在它本来就存在时才写：网页工程实际加载的是 游戏/data/gd-levels.js，
// 游戏/gd 只是历史遗留目录（_legacy-v1 有自己的 gd/），不主动创建以免重复占用 3.6MB。
if (fs.existsSync(OUT)) {
  fs.writeFileSync(path.join(OUT,'levels.js'), JS);
  fs.writeFileSync(path.join(OUT,'levels.json'), JSON.stringify(levels));
} else {
  console.log('（跳过旧位置输出：'+OUT+' 不存在）');
}
if(!fs.existsSync(OUT2)) fs.mkdirSync(OUT2,{recursive:true});
fs.writeFileSync(path.join(OUT2,'gd-levels.js'), JS);                   // 网页工程加载：window.GD_LEVELS
fs.writeFileSync(path.join(OUT2,'gd-levels.json'), JSON.stringify(levels));
console.log('BUILD3 关卡'+levels.length);
console.log('  -> '+path.join(OUT2,'gd-levels.js'));
console.log('关卡 id 列表:');
levels.forEach(L=>console.log('  ['+L.id+']  '+L.w+'x'+L.h+'  waves='+(L.packWaves?L.packWaves.length:0)+'  本局出怪='+L.runTotal + (L.goalFix?'  目标约束='+L.goalFix.map(g=>g.k+'≥'+g.need+'(最坏'+g.worst+')').join(' '):'')));
