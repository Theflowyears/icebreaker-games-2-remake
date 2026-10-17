/* 促融共竞 · 关卡 BGM 事件表
   来源：① 构建/gd + 构建/gd-extra 的 levels__activities__**.json 的 bgmEvent 字段（官方关卡数据）
         ② 构建/_data/_stage_table.json 的 stageId → levelId（官方写明"这一关用的是哪个关卡文件"）
         ③ 游戏/data/gd-levels.js 的 GD_LEVELS[].refLevel（若它是"参考关卡 id"字符串，就用它继承）
   输出：游戏/data/level-bgm.js → window.CR_LEVEL_BGM[关卡code] = bgmEvent
   用途：战斗开始时按 official bgmEvent 选曲（映射见 data/bgm.js）

   【继承规则】官方关卡自己没有 bgmEvent 时（IG-EX-1..14 / IG-DF-1..6 / FT-2 / FT-S 共 22 关），
   用它的"参考关卡"的 bgmEvent：先查 refLevel，再查 stage_table 的 levelId 指向的关卡；
   参考关卡自己也没有再往上追一层（最多 8 层，防环），都查不到就留空（运行期回退 fallback）。

   【关于 gd-levels.js 的 refLevel】实测当前 GD_LEVELS[].refLevel 是官方 enemyDbRefs 展开的
   {敌人id: 数据库等级} 映射，**不是**关卡 id（见 构建/build_levels.js:113-122），所以它在这里
   基本不生效；真正"这一关派生自哪个官方关卡"的权威字段是 stage_table 的 levelId，
   本脚本以它为主。两者都按"参考关卡 id"处理，谁给得出答案就用谁。
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '游戏', 'data', 'level-bgm.js');
const dirs = [path.join(ROOT, '构建', 'gd'), path.join(ROOT, '构建', 'gd-extra')];

/* ---- ① 官方关卡文件：基础关卡 id → bgmEvent ---- */
const byLevel = {};                 // 官方关卡 id（level_xxx 里的 xxx）→ bgmEvent
let nFile = 0;
dirs.forEach(function (D) {
  if (!fs.existsSync(D)) return;
  fs.readdirSync(D).filter(function (f) { return /^levels__activities.*\.json$/.test(f); }).forEach(function (f) {
    let L; try { L = JSON.parse(fs.readFileSync(path.join(D, f), 'utf8')); } catch (e) { return; }
    const m = /level_(.+)\.json$/.exec(f);
    if (!m) return;
    nFile++;
    if (L.bgmEvent) byLevel[m[1]] = L.bgmEvent;
  });
});

/* ---- ② 官方 stage 表：stageId → 参考关卡 id（levelId 的文件名） ---- */
const refLevel = {};                // 关卡 code → 它参考的官方关卡 id
const stageIds = [];
(function () {
  const p = path.join(ROOT, '构建', '_data', '_stage_table.json');
  if (!fs.existsSync(p)) { console.log('[bgm] 警告：缺 ' + p + '，跳过 stage_table 继承'); return; }
  let st; try { st = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { console.log('[bgm] 警告：_stage_table.json 解析失败 ' + e.message); return; }
  const S = st.stages || {};
  Object.keys(S).forEach(function (id) {
    const lv = S[id] && S[id].levelId; if (!lv) return;
    const m = /level_(.+)$/.exec(String(lv).split('/').pop() || ''); if (!m) return;
    refLevel[id] = m[1];
    stageIds.push(id);
  });
})();

/* ---- ③ gd-levels.js 的 GD_LEVELS[].refLevel（若为字符串则视为参考关卡 id） ---- */
let nGdRef = 0;
(function () {
  const p = path.join(ROOT, '游戏', 'data', 'gd-levels.js');
  if (!fs.existsSync(p)) return;
  let arr = null;
  try { const w = {}; new Function('window', fs.readFileSync(p, 'utf8'))(w); arr = w.GD_LEVELS; } catch (e) { return; }
  (arr || []).forEach(function (L) {
    if (L && typeof L.refLevel === 'string' && L.refLevel) { refLevel[L.id] = L.refLevel; nGdRef++; }
  });
})();

/* ---- 汇总 ---- */
const out = {}, from = {};
Object.keys(byLevel).forEach(function (id) { out[id] = byLevel[id]; from[id] = 'official'; });

function inherit(code) {                       // code → 参考关卡的 bgmEvent（追链，防环）
  let cur = code, seen = {};
  for (let i = 0; i < 8; i++) {
    const ref = refLevel[cur];
    if (!ref || seen[ref]) return '';
    seen[ref] = 1;
    if (byLevel[ref]) return byLevel[ref];
    cur = ref;
  }
  return '';
}
let nInherit = 0, nEmpty = [];
stageIds.forEach(function (id) {
  if (out[id]) return;
  const ev = inherit(id);
  if (ev) { out[id] = ev; from[id] = 'refLevel:' + (refLevel[id] || ''); nInherit++; }
  else nEmpty.push(id);
});
/* ---- 剪枝：只保留**运行期真会被查到**的键 ----------------------------------
   运行期唯一的查表点是 js/ui/battle-screen.js 的 CR_LEVEL_BGM[b.L.id]，
   而 b.L.id 只可能是 GD_LEVELS 里真实存在的关卡文件 id（或 CR_LEVELS 的 code）。
   stage_table 里那些本工程根本不构建的 stage —— #1 赛季残留的 act1multi_ex01~07 /
   act1multi_rm-ex01~07 / act1multi_fortress-*、拼错的 act2multi_tr02、以及
   "课程伪键" act2multi_raft / act2multi_ex-raft / act2multi_hard-raft ——
   只会给这张表加上二十多个永远查不到的键（其中还有
   act1multi_fortress_hard-01 与 act1multi_fortress-hard-01 这种连字符/下划线双写）。 */
const keep = {};
(function () {
  const gd = path.join(ROOT, '游戏', 'data', 'gd-levels.js');
  if (fs.existsSync(gd)) {
    try {
      const w = {}; new Function('window', fs.readFileSync(gd, 'utf8'))(w);
      Object.keys(w.GD_LEVELS || {}).forEach(function (k) { keep[k] = 1; });
    } catch (e) { console.log('[bgm] 警告：gd-levels.js 解析失败，跳过剪枝 ' + e.message); }
  }
  const lm = path.join(ROOT, '游戏', 'data', 'levels-meta.js');
  if (fs.existsSync(lm)) {
    try {
      const w = {}; new Function('window', fs.readFileSync(lm, 'utf8'))(w);
      (w.CR_LEVELS || []).forEach(function (L) { if (L.code) keep[L.code] = 1; if (L.id) keep[L.id] = 1; });
    } catch (e) { console.log('[bgm] 警告：levels-meta.js 解析失败，跳过剪枝 ' + e.message); }
  }
})();
let nPruned = 0;
const prunedKeys = [];
if (Object.keys(keep).length) {
  Object.keys(out).forEach(function (k) {
    if (keep[k]) return;
    prunedKeys.push(k); delete out[k]; nPruned++;
  });
}

/* ---- 自检：网页工程实际用到的 48 关（levels-meta.js）是否每关都有事件 ---- */
const noEvent = [];
(function () {
  const p = path.join(ROOT, '游戏', 'data', 'levels-meta.js');
  if (!fs.existsSync(p)) return;
  let arr = null;
  try { const w = {}; new Function('window', fs.readFileSync(p, 'utf8'))(w); arr = w.CR_LEVELS; } catch (e) { return; }
  (arr || []).forEach(function (L) {
    if (!out[L.code] && !out[L.id]) noEvent.push(L.id + '(' + L.code + ')');
  });
})();

fs.writeFileSync(OUT, '/* 自动生成，勿手改：node 构建/build_level_bgm.js\n' +
  '   关卡 code -> 官方 bgmEvent\n' +
  '   官方关卡自己没有 bgmEvent 的（IG-EX-* / IG-DF-* / FT-2 / FT-S 等），\n' +
  '   按它的参考关卡（stage_table 的 levelId，其次 gd-levels.js 的 refLevel）继承 bgmEvent。\n' +
  '   本次：官方关卡文件 ' + nFile + ' 个，继承得到事件的关卡 ' + nInherit + ' 个。 */\n' +
  'window.CR_LEVEL_BGM=' + JSON.stringify(out) + ';\n', 'utf8');

const cnt = {};
Object.keys(out).forEach(function (k) { cnt[out[k]] = (cnt[out[k]] || 0) + 1; });
console.log('[bgm] ' + Object.keys(out).length + ' 个关卡 code，' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
console.log('[bgm] 官方关卡文件 ' + nFile + ' 个；stage_table 关卡 ' + stageIds.length + ' 个；其中靠参考关卡继承到 bgmEvent 的 ' + nInherit + ' 个');
console.log('[bgm] gd-levels.js 里可直接用的 refLevel(字符串) 条目 ' + nGdRef + ' 条');
console.log('[bgm] 事件分布: ' + JSON.stringify(cnt));
console.log('[bgm] 剪枝掉 ' + nPruned + ' 个运行期查不到的键: ' + prunedKeys.join(', '));
console.log('[bgm] stage_table 里没有 bgmEvent 也继承不到的 stage: ' + nEmpty.length + " 个（与本工程 48 关无关的关卡，如主线/其他活动）");
if (noEvent.length) console.log('[bgm] !! 本工程 48 关里仍无事件的: ' + noEvent.join(', '));
else console.log('[bgm] 本工程 48 关（levels-meta.js）全部拿到 bgmEvent');
