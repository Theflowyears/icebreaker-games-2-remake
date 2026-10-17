/* 构建：促融共竞关卡元数据  ->  游戏/data/levels-meta.js
   来源：PRTS.wiki 促融共竞/02、促融共竞/01 项目一览与关卡页（raw/levels 的 wikitext 提供关卡描述） */
const fs = require('fs'), path = require('path');
const RAW2 = 'F:/DSHtemporary/促融共竞复刻/raw/levels';
const RAW1 = 'F:/DSHtemporary/促融共竞复刻/raw/levels1';
const OUTF = 'F:/DSHtemporary/促融共竞复刻/游戏/data/levels-meta.js';

/* ---------- 关卡描述：从 PRTS wikitext 提取 ---------- */
const desc = {};
function scan(dir) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(function (f) {
    if (!f.endsWith('.txt')) return;
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    const code = (s.match(/\|\s*关卡id\s*=\s*([^\n|]+)/) || [])[1];
    const name = (s.match(/\|\s*关卡名\s*=\s*([^\n|]+)/) || [])[1];
    const d = (s.match(/\|\s*关卡描述\s*=\s*([\s\S]*?)\n\s*\|/) || [])[1];
    const info = (s.match(/\|\s*情报\s*=\s*([\s\S]*?)\n\s*\|/) || [])[1];
    if (code) desc[code.trim()] = {
      name: name ? name.trim() : '',
      desc: d ? d.trim() : '',
      info: info ? info.trim() : ''
    };
  });
}
scan(RAW2); scan(RAW1);

/* ---------- 未放出关卡：从 wikitext 抽完整字段 ----------
   只喂给下面新增的条目；既有 48 条仍然只读上面的 desc[]，保证逐字段不变。 */
const WF = {};   // 关卡id（含 '-'→'_' 归一化别名）-> 完整字段
function numOf(s) { const v = parseFloat(s); return isNaN(v) ? null : v; }
function scanW(dir) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(function (f) {
    if (!f.endsWith('.txt')) return;
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    const code = (s.match(/\|\s*关卡id\s*=\s*([^\n|]+)/) || [])[1];
    if (!code) return;
    const g = function (k) { return (s.match(new RegExp('\\|\\s*' + k + '\\s*=\\s*([^\\n|]*)')) || [])[1]; };
    const name = (s.match(/\|\s*关卡名\s*=\s*([^\n|]+)/) || [])[1];
    const d = (s.match(/\|\s*关卡描述\s*=\s*([\s\S]*?)\n\s*\|/) || [])[1];
    const info = (s.match(/\|\s*情报\s*=\s*([\s\S]*?)\n\s*\|/) || [])[1];
    const rec = {
      file: f, code: code.trim(), name: name ? name.trim() : '',
      desc: d ? d.trim() : '', info: info ? info.trim() : '',
      limit: numOf(g('部署上限')), initCost: numOf(g('初始COST')), maxCost: numOf(g('COST上限')),
      life: numOf(g('目标点耐久')), enemies: (g('敌人数量') || '').trim(),
      size: (g('地图大小') || '').trim(), rec: (g('推荐等级') || '').trim()
    };
    if (!WF[rec.code]) WF[rec.code] = rec;
    const norm = rec.code.replace(/-/g, '_');
    if (!WF[norm]) WF[norm] = rec;
  });
}
scanW(RAW1);   // #1 赛季（raw/levels1）
scanW(RAW2);   // #2 赛季（raw/levels）

/* ---------- 关卡总表（PRTS 项目一览，逐字核对） ---------- */
// [关卡号, 关卡id, 关卡名, 项目, 难度, 部署上限, 初始COST, 耐久, 敌人, 地图, day7]
const T2 = [
 ['IG-1','act2multi_01','无声的默契','normal','novice',6,10,8,'101','12×8'],
 ['IG-2','act2multi_02','火热捉迷藏','normal','novice',6,10,8,'110~202','12×8'],
 ['IG-3','act2multi_03','暗夜微光','normal','novice',6,10,8,'45~72','11×8'],
 ['IG-4','act2multi_rm01','逃离火线','normal','novice',6,10,8,'77~109','12×9'],
 ['IG-5','act2multi_04','聚光灯下','normal','novice',6,10,8,'104~112','13×8'],
 ['IG-6','act2multi_05','急速撤离','normal','novice',6,10,8,'37~76','12×9'],
 ['IG-7','act2multi_06','助威团之争','normal','novice',6,15,8,'30~71','13×9'],
 ['IG-8','act2multi_rm02','当意外来敲门','normal','novice',6,10,8,'52~84','13×9',1],
 ['IG-9','act2multi_07','爆炸性新闻','normal','novice',6,15,8,'102~207','12×8',1],
 ['IG-10','act2multi_08','冰爽速递','normal','novice',6,10,8,'28~64','12×9',1],
 ['IG-11','act2multi_rm03','密探有专车接送','normal','novice',6,10,8,'72~97','12×8',1],
 ['IG-12','act2multi_09','大巴扎巡礼','normal','novice',6,10,8,'47~58','13×8',1],
 ['IG-13','act2multi_10','踏浪匪盗','normal','novice',6,10,8,'68~112','15×9',1],
 ['IG-14','act2multi_rm04','移动靶射击练习','normal','novice',6,10,8,'17~159','13×9',1],
 ['IG-EX-1','act2multi_ex01','无声的默契','normal','advanced',6,10,8,'101','12×8'],
 ['IG-EX-2','act2multi_ex02','火热捉迷藏','normal','advanced',6,10,8,'110~202','12×8'],
 ['IG-EX-3','act2multi_ex03','暗夜微光','normal','advanced',6,10,8,'45~72','11×8'],
 ['IG-EX-4','act2multi_rm-ex01','逃离火线','normal','advanced',6,10,8,'77~109','12×9'],
 ['IG-EX-5','act2multi_ex04','聚光灯下','normal','advanced',6,10,8,'104~112','13×8'],
 ['IG-EX-6','act2multi_ex05','急速撤离','normal','advanced',6,10,8,'37~76','12×9'],
 ['IG-EX-7','act2multi_ex06','助威团之争','normal','advanced',6,15,8,'30~71','13×9'],
 ['IG-EX-8','act2multi_rm-ex02','当意外来敲门','normal','advanced',6,10,8,'52~84','13×9'],
 ['IG-EX-9','act2multi_ex07','爆炸性新闻','normal','advanced',6,15,8,'102~207','12×8'],
 ['IG-EX-10','act2multi_ex08','冰爽速递','normal','advanced',6,10,8,'28~64','12×9'],
 ['IG-EX-11','act2multi_rm-ex03','密探有专车接送','normal','advanced',6,10,8,'72~97','12×8'],
 ['IG-EX-12','act2multi_ex09','大巴扎巡礼','normal','advanced',6,10,8,'47~58','13×8'],
 ['IG-EX-13','act2multi_ex10','踏浪匪盗','normal','advanced',6,10,8,'68~112','15×9'],
 ['IG-EX-14','act2multi_rm-ex04','移动靶射击练习','normal','advanced',6,10,8,'17~159','13×9'],
 ['IG-S-1','act2multi_hard-01','甲板风云','normal','expert',6,10,3,'90~103','12×8'],
 ['IG-S-2','act2multi_hard-02','黄沙急行','normal','expert',6,10,3,'93~128','12×9'],
 ['IG-S-3','act2multi_hard-03','压轴大戏','normal','expert',6,10,3,'134','13×9'],
 // 障碍漂航：正式玩法是把 raftlevels 下的官方航段拼成航线（start-r-* → mid-* → end-l-*）。
 // 容器关卡 act2multi_raft_*_basic 里只有漂流艇本身（全手动推进器 / 基础浮板 / 涨潮控制），
 // 没有路线也没有出怪；所以每个比赛项目改成落在官方航段上
 //（航段自带 40×40 海图 + 12 格航道 + 35~48 条路线 + 71~120 个敌人）。
 ['IG-OR-1','act2multi_raft_start-r-1','全动力航行','boating','novice',9,30,300,'85','40×40'],
 ['IG-OR-2','act2multi_raft_mid-lr-1','全动力航行','boating','advanced',9,24,300,'71','40×40'],
 ['IG-S-4','act2multi_raft_hard_end-l-1','全动力航行','boating','expert',9,18,300,'113','40×40'],
 ['IG-DF-1','act2multi_fortress-01','小心踩踏','fortress','novice',2,20,10,'205','24×10'],
 ['IG-DF-2','act2multi_fortress-02','风洞实验室','fortress','novice',4,20,10,'231','20×15'],
 ['IG-DF-3','act2multi_fortress-rm01','湿地跨栏','fortress','novice',2,20,10,'189','22×14'],
 ['IG-DF-4','act2multi_fortress-ex-01','小心踩踏','fortress','advanced',2,20,10,'205','24×10'],
 ['IG-DF-5','act2multi_fortress-ex-02','风洞实验室','fortress','advanced',4,20,10,'231','20×15'],
 ['IG-DF-6','act2multi_fortress-ex-rm01','湿地跨栏','fortress','advanced',2,20,10,'189','22×14'],
 ['IG-S-5','act2multi_fortress-hard-01','无限制越野','fortress','expert',2,50,10,'341','27×12']
];
// #1 的阵地足球（#2 未复刻该玩法关卡，作为额外可玩内容保留）
const T1FB = [
 ['FT-1','act1multi_football','大力出奇迹','soccer','novice',4,30,99,'0','13×9'],
 ['FT-2','act1multi_ex-football','大力出奇迹','soccer','advanced',4,30,99,'0','13×9'],
 ['FT-S','act1multi_hard-football','大力出奇迹','soccer','expert',4,30,99,'0','13×9']
];
const TR = [
 ['IG-TR-1','act1multi_tr01','规则教学-常规项目','normal','train',6,30,3,'21','10×8'],
 ['IG-TR-2','act2multi_raft_tr_start-r','规则教学-障碍漂航','boating','train',9,18,300,'59','40×40'],
 ['IG-TR-3','act1multi_tr03','规则教学-堡垒守御','fortress','train',6,30,20,'15','20×9'],
 ['IG-TR-4','act1multi_tr02','规则教学-阵地足球','soccer','train',4,60,99,'11','13×9']
];

/* ---------- 三档目标（阶段一 / 阶段二 / 进阶） ---------- */
// 生存/清除/渗透/突击/占垒/护送/营救/分数/防守
const OBJ = {
 'IG-1':[['clear',46],['clear',45],['clear',55]],
 'IG-2':[['infiltrate',16,'特别行动队队长'],['infiltrate',20,'特别行动队队长'],['infiltrate',30,'特别行动队队长']],
 'IG-3':[['occupy',3,'留声机'],['occupy',4,'留声机'],['occupy',8,'留声机']],
 'IG-4':[['rescue',4,'平民'],['rescue',3,'平民'],['rescue',5,'平民']],
 'IG-5':[['clear',30],['clear',32],['clear',40]],
 'IG-6':[['rescue',3,'平民'],['rescue',4,'平民'],['rescue',9,'平民']],
 'IG-7':[['survive',150],['survive',150],['survive',180]],
 'IG-8':[['occupy',4,'留声机'],['occupy',4,'留声机'],['occupy',5,'留声机']],
 'IG-9':[['escort',17],['escort',14],['escort',21]],
 'IG-10':[['escort',10],['escort',6],['escort',10]],
 'IG-11':[['infiltrate',6,'密探'],['infiltrate',6,'密探'],['infiltrate',12,'密探']],
 'IG-12':[['assault','all','领袖'],['assault',0.5,'领袖'],['assault','all','领袖']],
 'IG-13':[['survive',150],['survive',150],['survive',180]],
 'IG-14':[['escort',15],['escort',15],['escort',25]],
 'IG-S-1':[['infiltrate',18,'密探'],['assault',0.7,'领袖'],['assault','all','领袖']],
 'IG-S-2':[['survive',150],['survive',180],['survive',210]],
 'IG-S-3':[['survive',210],['survive',160],['survive',190]],
 'IG-OR-1':[['score',1000],['score',2000],['score',4000]],
 'IG-OR-2':[['score',3000],['score',6000],['score',12000]],
 'IG-S-4':[['score',4000],['score',7000],['score',13000]],
 'IG-DF-1':[['defend',1],['defend',2],['defend',4]],
 'IG-DF-2':[['defend',1],['defend',2],['defend',4]],
 'IG-DF-3':[['defend',1],['defend',2],['defend',4]],
 'IG-DF-4':[['defend',3],['defend',5],['defend',7]],
 'IG-DF-5':[['defend',3],['defend',5],['defend',7]],
 'IG-DF-6':[['defend',3],['defend',5],['defend',7]],
 'IG-S-5':[['defend',3],['defend',5],['defend',7]],
 'FT-1':[['soccer',1],['soccer',2],['soccer',4]],
 'FT-2':[['soccer',1],['soccer',2],['soccer',4]],
 'FT-S':[['soccer',1],['soccer',2],['soccer',4]],
 'IG-TR-1':[['survive',90],['survive',90],['survive',120]],
 'IG-TR-2':[['score',400],['score',800],['score',1500]],
 'IG-TR-3':[['defend',1],['defend',2],['defend',3]],
 'IG-TR-4':[['soccer',1],['soccer',2],['soccer',3]]
};
/* 高级赛（IG-EX-N）的三档目标与同图初级赛**完全一致**。
   官方「项目一览」的高级赛页签把同一张图的目标原样再列一遍（raw/促融共竞_02.txt 高级赛表 L165-251，
   与初级赛表 L36-122 逐字段相同），只是敌人属性与目标点耐久按 FOUR_STAR 档位加强（见关卡 runes）。
   本表原来只有 IG-1..14 / IG-S-* / IG-DF-* 等，**没有 IG-EX-1..14**；emit() 的兜底
   [['clear',10],['clear',10],['clear',10]] 于是把 14 关的三档目标都写成了「清除10个敌人」——
   这正是「EX 关三档目标一模一样且都是 10」的来源。本轮按官方镜像补上，不再逐条手抄，避免两处漂移。 */
Object.keys(OBJ).forEach(function (k) {
  if (/^IG-\d+$/.test(k)) OBJ['IG-EX-' + k.slice(3)] = OBJ[k];
});
/* 官方没给「印章规则」目标的关卡：训练场（IG-TR-1..4）。
   项目一览的训练场一行只有关卡链接，没有第一档/第二档目标数值；本表里的数值是沿用同玩法的
   主线口径近似（常规=生存、漂航=分数、堡垒=波次、足球=净胜球），已在界面按［近似］标注。 */
const OBJ_APPROX = { 'IG-TR-1': 1, 'IG-TR-2': 1, 'IG-TR-3': 1, 'IG-TR-4': 1 };
/* 推荐等级例外：IG-S-4（官方关卡页 IG-S-4 全动力航行 = act2multi_hard-raft，推荐等级 精英二 LV.40）。
   该关在元数据里的 code 用的是航段 id（act2multi_raft_hard_end-l-1），按 code 查 wikitext 查不到，
   所以在这里显式补一条，其余一律取 PRTS 关卡页的「推荐等级」原文。 */
const REC_FIX = { 'IG-S-4': '精英二 LV.40' };
const TYPE_CN = { survive:'生存', rescue:'营救', clear:'清除', infiltrate:'渗透', assault:'突击', occupy:'占垒', escort:'护送', soccer:'足球', defend:'防守', score:'分数' };
const TYPE_EN = { survive:'SURVIVE', rescue:'RESCUE', clear:'CLEAR', infiltrate:'INFILTRATE', assault:'ASSAULT', occupy:'OCCUPY', escort:'ESCORT', soccer:'SOCCER', defend:'DEFEND', score:'SCORE' };
const TYPE_UNIT = { survive:'秒', rescue:'个', clear:'个', infiltrate:'个', assault:'', occupy:'个', escort:'格', soccer:'净胜球', defend:'波次', score:'分' };

function objText(o) {
  const t = o[0], n = o[1], tgt = o[2] || '';
  if (t === 'survive') return '生存 ' + n + ' 秒';
  if (t === 'assault') return (n === 'all' ? '突击 所有' : '突击 ' + Math.round(n * 100) + '%') + (tgt ? ' ' + tgt : '');
  if (t === 'escort') return '护送 炸弹' + n + ' 格';
  if (t === 'score')  return '获得 ' + n + ' 分';
  if (t === 'defend') return '坚守 ' + n + ' 波次';
  if (t === 'soccer') return '净胜球 ' + n + ' 个';
  const verb = t === 'infiltrate' ? '击倒' : t === 'rescue' ? '营救' : t === 'occupy' ? '占领' : '清除';
  return verb + n + '个' + (tgt || (t === 'clear' ? '敌人' : ''));
}
function objHud(o) {  // 顶栏常驻提示（"击倒尽量多的X"）
  const t = o[0], tgt = o[2] || '';
  if (t === 'survive') return '坚持尽可能久的时间';
  if (t === 'score')  return '获得尽量多的分数';
  if (t === 'defend') return '防守尽可能多的波次';
  if (t === 'soccer') return '争取更多净胜球';
  if (t === 'escort') return '将炸弹推进尽可能远';
  if (t === 'clear')  return '清除尽量多的敌人';
  return '击倒尽量多的' + (tgt || '目标');
}

/* ---------- 运行期口径（实战数值）：官方数据 + 关卡 runes ----------
   元数据的 life / enemies 是「项目一览 / 关卡页」上的**展示值**；真正进关以后还有两处官方修正：
     · 关卡 runes 的 life_point（高级赛把目标点耐久改小）与 enemy_attribute_mul（敌方 atk/def/maxHp/spd 倍率）；
     · 出怪里的「加时增援」条目（count≥8 且 interval≤10，构建期标 ot:1）——它们不进官方「敌人数量」，
       但运行期真的会刷出来，所以实战出怪数比展示值大。
   把这两类数算进元数据（lifeEff / mulEff / runEnemies），界面就能同时给出「官方展示值」与「实战值」，
   不必在 UI 里各写一份常量。来源全部是构建产物：data/level-runes.js（官方 runes）与 data/gd-levels.js
   （出怪时间轴，runTotal 已含加时增援）。 */
const DATA_DIR = 'F:/DSHtemporary/促融共竞复刻/游戏/data/';
function loadWin(p) { const w = {}; new Function('window', fs.readFileSync(p, 'utf8') + '; return window;')(w); return w; }
const CR_RUNES = (function () { try { return loadWin(DATA_DIR + 'level-runes.js').CR_RUNES || {}; } catch (e) { return {}; } })();
const GDL = (function () { try { return loadWin(DATA_DIR + 'gd-levels.js').GD_LEVELS || []; } catch (e) { return []; } })();
const GDR = (function () { try { return loadWin(DATA_DIR + 'gd-raft.js').GD_LEVELS_RAFT || []; } catch (e) { return []; } })();
const ALLGD = GDL.concat(GDR);
/* 与 游戏/js/ui/room.js 的 codeCands 逐条一致（元数据到官方关卡数据的映射） */
function codeCands(code) {
  var base = String(code).replace(/-/g, '_');
  var out2 = [code, base];
  function add(c) { if (c && out2.indexOf(c) < 0) out2.push(c); }
  add(base);
  add(base.replace(/_rm_ex(\d)/, '_rm$1'));
  add(base.replace(/_ex_(.+)$/, '_$1'));
  add(base.replace(/_ex(\d+)$/, '_$1'));
  add(base.replace(/_fortress_ex_/, '_fortress_'));
  add(base.replace(/_hard_raft$/, '_raft'));
  add(base.replace(/_ex_raft$/, '_raft'));
  add(base.replace(/_hard_football$/, '_football'));
  add(base.replace(/_ex_football$/, '_football'));
  add(base.replace(/_tr(\d+)$/, '_tr$1'));
  add(base + '_normal_basic');
  add(base.replace(/_raft$/, '_raft_normal_basic'));
  add(base.replace(/_ex_raft$/, '_raft_ex_basic'));
  add(base.replace(/_hard_raft$/, '_raft_hard_basic'));
  add(base.replace(/_tr02$/, '_raft_tr_basic'));
  add(base.replace(/^act2multi_raft$/, 'act2multi_raft_normal_basic'));
  out2.slice().forEach(function (c) { add(c.replace(/_/g, '-')); });
  return out2;
}
function resolve(code) {
  const cands = codeCands(code);
  for (const c of cands) for (const l of ALLGD) if (l.id === c) return l;
  for (const c of cands) { const n = c.replace(/-/g, '_'); for (const l of ALLGD) if (l.id.replace(/-/g, '_') === n) return l; }
  return null;
}
/** 取某关卡在某档难度下真正生效的 runes（ALL + NORMAL/FOUR_STAR），与 engine.mergeRunes 同规则 */
function runesOf(code, diff) {
  const gd = resolve(code);
  if (!gd) return null;
  const all = CR_RUNES[gd.id] || CR_RUNES[gd.code] || null;
  if (!all) return null;
  const mask = (diff === 'advanced' || diff === 'expert') ? 'FOUR_STAR' : 'NORMAL';
  const res = {};
  [all.ALL, all[mask]].forEach(function (g) { if (g) for (const k in g) res[k] = g[k]; });
  return res;
}
/** 实战口径三件套：耐久（runes.life 覆盖）、敌方倍率、运行期出怪总数 */
function runtimeOf(code, diff, life) {
  const gd = resolve(code);
  const r = runesOf(code, diff) || {};
  return {
    lifeEff: (r.life != null) ? r.life : life,
    mulEff: r.em || [1, 1, 1, 1],
    runEnemies: gd ? gd.runTotal : null
  };
}

/* ---------- 生成 ---------- */
const out = [];
function emit(row, extra) {
  const [id, code, name, project, diff, limit, initCost, life, enemies, size, day7] = row;
  const objs = OBJ[id] || [['clear',10],['clear',10],['clear',10]];
  const d = desc[code] || {};
  /* 推荐等级：一律取 PRTS 关卡页的「推荐等级」原文；查不到才按档位兜底（REC_FIX 是显式例外）。
     原来按档位硬算（特级赛一律 LV.1），与官方页对不上（IG-S-4 / FT-S 官方就是 LV.40）。 */
  const diffRec = { novice:'精英二 LV.1', advanced:'精英二 LV.40', expert:'精英二 LV.1', train:'—' }[diff];
  /* PRTS 关卡页没有推荐等级时写的是半角「-」，本工程展示口径统一用全角破折号 */
  const pageRec = ((WF[code] || {}).rec || '').replace(/^-$/, '—');
  const cert = { novice:[20,40,60], advanced:[25,60,100], expert:[25,60,100], train:[0,0,0] }[diff];
  const rt = runtimeOf(code, diff, life);
  out.push({
    id: id, code: code, name: name, project: project, diff: diff,
    limit: limit, initCost: initCost, maxCost: 99, life: life,
    enemies: enemies, size: size, cost: 0, rec: REC_FIX[id] || pageRec || diffRec, day7: !!day7,
    hud: objHud(objs[0]),
    desc: d.desc || '', info: d.info || '',
    cert: cert,
    lifeEff: rt.lifeEff, mulEff: rt.mulEff, runEnemies: rt.runEnemies,
    objApprox: !!OBJ_APPROX[id],
    objectives: objs.map(function (o, i) {
      return { type: o[0], n: o[1], target: o[2] || '', text: objText(o), cn: TYPE_CN[o[0]], en: TYPE_EN[o[0]], unit: TYPE_UNIT[o[0]], stage: i === 2 ? 2 : i + 1, adv: i === 2 };
    })
  });
}
T2.forEach(emit); T1FB.forEach(emit); TR.forEach(emit);

/* ---------- 未放出关卡（unreleased）----------
   这些关卡在 游戏/data/gd-levels.js 里有完整数据（共 28 个），但不在 #2 的项目一览里，
   因此原来的元数据表里没有它们、界面上也完全不可达。名称/描述一律来自真实 wikitext：
     raw/levels1 = 「促融共竞」#1 的 44 个关卡页，raw/levels = #2 的 44 个关卡页。
   取不到 wikitext 的关卡用官方关卡 id 当名字，并标 nameFrom:'id'。
   diff 一律 's1'：不复用 novice/advanced/expert/train，避免混进 #2 现有的难度页签。 */
// 障碍漂航容器关卡（act2multi_raft_*_basic）：GD 数据是 40×40 空海图（packWaves=0、无路线、无出怪）。
// 数值取**该容器自己的官方关卡 JSON**：options.characterLimit=4 / initialCost=30·24·18·18 / maxLifePoint=300
//（与 PRTS 的 IG-OR-1 / IG-OR-2 / IG-S-4 / IG-TR-2 关卡页「部署上限 4、初始COST 30/24/18/18、耐久 300」一致）。
// 原来这里写的是 9，是上一轮从「航段」GD（act2multi_raft_start-r-1 等，characterLimit=9）抄过来的；
// 容器页与航段页的部署上限本来就不同（官方容器 4 / 航段 9），容器关卡应按容器自己的官方值。
const RAFT_STATS = {
  act2multi_raft_normal_basic: [4, 30, 300],
  act2multi_raft_ex_basic:     [4, 24, 300],
  act2multi_raft_hard_basic:   [4, 18, 300],
  act2multi_raft_tr_basic:     [4, 18, 300]
};
// [官方关卡id, 名称来源 wikitext 关卡id（null=没有对应关卡页）, 项目, 档次,
//  数值来源 wikitext 关卡id（null=用 RAFT_STATS）, 三档目标]
// 三档目标逐条抄自 raw/促融共竞_01.txt（#1 项目一览：初级赛 / 高级赛 / 特级赛），
// 文字区间如“营救 3 → 5”按 #2 现有条目同样的约定拆成 阶段二=3、阶段三=5。
const NEW = [
  // ---- #1 常规项目：初级赛（IG-1~14）→ 官方关卡文件 ----
  ['act1multi_01','act1multi_01','normal','novice',null,[['rescue',4,'平民'],['rescue',3,'平民'],['rescue',5,'平民']]],
  ['act1multi_02','act1multi_02','normal','novice',null,[['infiltrate',6,'密探'],['infiltrate',6,'密探'],['infiltrate',12,'密探']]],
  ['act1multi_03','act1multi_03','normal','novice',null,[['assault','all','领袖'],['assault',0.5,'领袖'],['assault','all','领袖']]],
  ['act1multi_04','act1multi_04','normal','novice',null,[['escort',15],['escort',15],['escort',25]]],
  ['act1multi_05','act1multi_05','normal','novice',null,[['infiltrate',20,'凶豕兽'],['infiltrate',20,'猎食者'],['infiltrate',40,'猎食者']]],
  ['act1multi_06','act1multi_06','normal','novice',null,[['survive',150],['survive',150],['survive',180]]],
  ['act1multi_07','act1multi_07','normal','novice',null,[['occupy',4,'留声机'],['occupy',4,'留声机'],['occupy',5,'留声机']]],
  ['act1multi_rm01','act1multi_rm01','normal','novice',null,[['survive',120],['survive',120],['survive',180]]],
  ['act1multi_rm02','act1multi_rm02','normal','novice',null,[['infiltrate',7,'食腐使徒'],['infiltrate',7,'食腐使徒'],['infiltrate',10,'食腐使徒']]],
  ['act1multi_rm03','act1multi_rm03','normal','novice',null,[['escort',22],['escort',16],['escort',22]]],
  ['act1multi_rm04','act1multi_rm04','normal','novice',null,[['survive',150],['survive',150],['survive',180]]],
  ['act1multi_rm05','act1multi_rm05','normal','novice',null,[['occupy',1,'留声机'],['occupy',3,'留声机'],['occupy',5,'留声机']]],
  ['act1multi_rm06','act1multi_rm06','normal','novice',null,[['clear',30],['assault',0.75,'领袖'],['assault','all','领袖']]],
  ['act1multi_rm07','act1multi_rm07','normal','novice',null,[['survive',150],['survive',150],['survive',180]]],
  // ---- #1 常规项目：特级赛（IG-S-1~3）----
  ['act1multi_hard-01','act1multi_hard-01','normal','expert',null,[['survive',100],['assault',0.75,'领袖'],['assault','all','领袖']]],
  ['act1multi_hard-02','act1multi_hard-02','normal','expert',null,[['survive',120],['survive',180],['survive',210]]],
  ['act1multi_hard-03','act1multi_hard-03','normal','expert',null,[['survive',120],['survive',150],['survive',180]]],
  // ---- #1 堡垒守御（IG-DF-1~3、IG-S-5）：wikitext 里的关卡id 用连字符 ----
  ['act1multi_fortress_01','act1multi_fortress-01','fortress','novice',null,[['defend',3],['defend',5],['defend',7]]],
  ['act1multi_fortress_02','act1multi_fortress-02','fortress','novice',null,[['defend',3],['defend',5],['defend',7]]],
  ['act1multi_fortress_rm01','act1multi_fortress-rm01','fortress','novice',null,[['defend',3],['defend',5],['defend',7]]],
  ['act1multi_fortress_hard-01','act1multi_fortress-hard-01','fortress','expert',null,[['defend',3],['defend',5],['defend',7]]],
  // ---- #1 阵地足球：特级赛 IG-S-4（wikitext 关卡id = act1multi_hard-football）----
  ['act1multi_football_hard-01','act1multi_hard-football','soccer','expert',null,[['soccer',1],['soccer',2],['soccer',4]]],
  // ---- #2 障碍漂航容器关卡：名称取同名 PRTS 关卡页（room.js 的 codeCands 也把它们等价到航段条目）----
  ['act2multi_raft_normal_basic','act2multi_raft','boating','novice',null,[['score',1000],['score',2000],['score',4000]]],
  ['act2multi_raft_ex_basic','act2multi_ex-raft','boating','advanced',null,[['score',3000],['score',6000],['score',12000]]],
  ['act2multi_raft_hard_basic','act2multi_hard-raft','boating','expert',null,[['score',4000],['score',7000],['score',13000]]],
  ['act2multi_raft_tr_basic','act2multi_tr02','boating','train',null,[['score',400],['score',800],['score',1500]]],
  // ---- #2 内部教学关：PRTS 的 #2 教学关页沿用了 #1 的关卡id，这两个 id 没有任何 wikitext ----
  ['act2multi_tr01',null,'normal','train','act1multi_tr01',[['survive',90],['survive',90],['survive',120]]],
  ['act2multi_tr03',null,'fortress','train','act1multi_tr03',[['defend',1],['defend',2],['defend',3]]]
];
function emitNew(row) {
  const gd = row[0], wt = row[1], project = row[2], tier = row[3];
  const st = WF[row[4] || wt] || {};        // 数值来源
  const nm = wt ? (WF[wt] || {}) : {};      // 名称 / 描述 / 情报来源
  const rs = RAFT_STATS[gd];
  const recOf = { novice:'精英二 LV.1', advanced:'精英二 LV.40', expert:'精英二 LV.1', train:'—' };
  const certOf = { novice:[20,40,60], advanced:[25,60,100], expert:[25,60,100], train:[0,0,0] };
  const lifeV = rs ? rs[2] : st.life;
  const rt = runtimeOf(gd, 's1', lifeV);
  out.push({
    id: gd, code: gd, name: nm.name || gd, project: project, diff: 's1',
    limit: rs ? rs[0] : st.limit, initCost: rs ? rs[1] : st.initCost, maxCost: 99,
    life: lifeV, enemies: rs ? '0' : st.enemies, size: rs ? '40×40' : st.size,
    cost: 0, rec: REC_FIX[gd] || String(nm.rec || '').replace(/^-$/, '—') || recOf[tier], day7: false,
    hud: objHud(row[5][0]),
    desc: nm.desc || '', info: nm.info || '',
    cert: certOf[tier],
    lifeEff: rt.lifeEff, mulEff: rt.mulEff, runEnemies: rt.runEnemies,
    objApprox: !!OBJ_APPROX[gd],
    objectives: row[5].map(function (o, i) {
      return { type: o[0], n: o[1], target: o[2] || '', text: objText(o), cn: TYPE_CN[o[0]], en: TYPE_EN[o[0]], unit: TYPE_UNIT[o[0]], stage: i === 2 ? 2 : i + 1, adv: i === 2 };
    }),
    unreleased: true, nameFrom: nm.name ? 'wikitext' : 'id'
  });
}
NEW.forEach(emitNew);

const header = '/* 自动生成 by 构建/build_levelsmeta.js —— 促融共竞关卡元数据（来源 PRTS.wiki） */\n';
const body = 'window.CR_LEVELS=' + JSON.stringify(out) + ';\n' +
 'window.CR_LEVEL_BY_ID=(function(){var m={};window.CR_LEVELS.forEach(function(l){m[l.id]=l;});return m;})();\n' +
 'window.CR_LEVEL_BY_CODE=(function(){var m={};window.CR_LEVELS.forEach(function(l){m[l.code]=l;});return m;})();\n';
fs.writeFileSync(OUTF, header + body, 'utf8');
console.log('levels:', out.length, ' size', (fs.statSync(OUTF).size/1024).toFixed(1)+'KB');
console.log('with desc:', out.filter(function(x){return x.desc;}).length);
console.log(out.slice(0,2).map(function(x){return x.id+' '+x.name+' | '+x.objectives.map(function(o){return o.text;}).join(' / ') + ' | desc=' + x.desc.slice(0,40);}).join('\n'));

/* ---------- 自检 ---------- */
const N0 = 48;   // #2 正式放出的条目数（改动前 CR_LEVELS 的长度）
console.log('\n=== 自检 ===');
console.log('CR_LEVELS 总数:', out.length, '(既有 ' + N0 + ' + 新增 ' + (out.length - N0) + ')');

// 1) 新增条目字段齐全
const REQ = ['id','code','name','project','diff','limit','initCost','maxCost','life','enemies','size','cost','rec','day7','hud','desc','info','cert','objectives','unreleased','nameFrom'];
const bad = [];
out.slice(N0).forEach(function (x) {
  REQ.forEach(function (k) { if (x[k] === undefined || x[k] === null) bad.push(x.id + '.' + k); });
  if (!(x.limit > 0) || !(x.initCost >= 0) || !(x.life > 0) || !x.enemies || !x.size) bad.push(x.id + '(数值为空)');
  if (x.nameFrom === 'wikitext' && !x.name) bad.push(x.id + '(名称为空)');
  if (x.diff !== 's1') bad.push(x.id + '(diff 不是 s1)');
});
console.log('新增条目字段缺失:', bad.length ? bad.join(', ') : '0 条');
console.log('用官方关卡 id 当名字(nameFrom=id):', out.filter(function (x) { return x.nameFrom === 'id'; }).map(function (x) { return x.id; }).join(', ') || '无');

// 2) codeCands / resolve / loadWin / GDL / ALLGD 已在文件上方（运行期口径那一节）定义，这里直接复用：
//    同一份映射既要算 lifeEff/mulEff，又要做「元数据能否解析到官方关卡」的自检，避免两份实现漂移。
const unresolved = [];
out.forEach(function (m) { if (!resolve(m.code)) unresolved.push(m.id + ' / ' + m.code); });
console.log('codeCands 解析不到的关卡:', unresolved.length ? unresolved.join(', ') : '0 条');
const reach = {}; out.forEach(function (m) { const r = resolve(m.code); if (r) reach[r.id] = 1; });
const orphan = GDL.map(function (x) { return x.id; }).filter(function (id) { return !reach[id]; });
console.log('GD_LEVELS(53) 中仍无元数据的关卡:', orphan.length ? orphan.join(', ') : '0 条');

// 3) 两个索引与 CR_LEVELS 一致
const IDX = {}, IDXC = {};
out.forEach(function (l) { IDX[l.id] = l; IDXC[l.code] = l; });
const idxBad = [];
out.forEach(function (l) { if (IDX[l.id] !== l) idxBad.push('BY_ID:' + l.id); if (IDXC[l.code] !== l) idxBad.push('BY_CODE:' + l.code); });
console.log('CR_LEVEL_BY_ID/BY_CODE 一致性:', idxBad.length ? idxBad.join(', ') : 'OK (' + Object.keys(IDX).length + ' id / ' + Object.keys(IDXC).length + ' code)');

// 4) 三档目标 / 难度曲线自检（第 115 轮 · W4）
//    ① 不再出现「三档都是 10」的占位目标（这就是用户看到的「目标全是清除10个敌人」）；
//    ② IG-EX-N 与 IG-N 的目标逐字段一致（官方高级赛页签就是原样再列一遍）；
//    ③ 展示值 → 实战值的差（耐久被 runes 改小、敌方倍率>1、出怪含加时增援）逐关列出来。
console.log('\n=== 三档目标 · 难度曲线（展示值 -> 实战值） ===');
const byId = {}; out.forEach(function (x) { byId[x.id] = x; });
const placeholders = out.filter(function (x) {
  const o = x.objectives || [];
  return o.length === 3 && o.every(function (q) { return q.type === 'clear' && q.n === 10; });
});
console.log('三档目标仍是占位值(清除10/10/10)的关卡:', placeholders.length ? placeholders.map(function (x) { return x.id; }).join(', ') : '0 条');
const mirrorBad = [];
for (let i = 1; i <= 14; i++) {
  const a = byId['IG-' + i], b = byId['IG-EX-' + i];
  if (!a || !b) { mirrorBad.push('IG-' + i + '/IG-EX-' + i + ' 缺条目'); continue; }
  const s = function (x) { return x.objectives.map(function (o) { return o.type + ':' + o.n + ':' + o.target; }).join('|'); };
  if (s(a) !== s(b)) mirrorBad.push('IG-' + i + ' != IG-EX-' + i);
}
console.log('IG-EX-N 与 IG-N 目标一致:', mirrorBad.length ? mirrorBad.join(', ') : 'OK (14 对)');
const lifeBad = [], mulNotes = [], runNotes = [];
out.forEach(function (x) {
  if (x.lifeEff != null && x.life !== x.lifeEff) lifeBad.push(x.id + ' ' + x.life + '->' + x.lifeEff);
  const m = x.mulEff || [];
  if (m.some(function (v) { return v !== 1; })) mulNotes.push(x.id + ' ×' + m.join('/'));
  if (x.runEnemies != null && typeof x.enemies === 'string' && x.enemies.indexOf('~') < 0 && x.enemies !== '0' && x.runEnemies !== Number(x.enemies)) {
    runNotes.push(x.id + ' 展示' + x.enemies + ' / 实战' + x.runEnemies);
  }
});
console.log('耐久被 runes 改小的关卡:', lifeBad.length ? lifeBad.join(' ; ') : '无');
console.log('敌方属性倍率 >1 的关卡:', mulNotes.length ? mulNotes.join(' ; ') : '无');
console.log('展示敌人数 != 实战出怪数:', runNotes.length ? runNotes.join(' ; ') : '无');
console.log('\n逐关三档目标:');
out.forEach(function (x) {
  console.log('  ' + x.id.padEnd(9) + '[' + x.diff.padEnd(8) + '] 耐久 ' + String(x.life).padEnd(3) +
    '(实战 ' + (x.lifeEff == null ? '?' : x.lifeEff) + ')  敌 ' + String(x.enemies).padEnd(8) +
    '推荐 ' + String(x.rec).padEnd(11) +
    (x.objectives || []).map(function (o) { return o.text; }).join(' → '));
});

// 5) 新增清单
console.log('新增', out.length - N0, '条:');
out.slice(N0).forEach(function (x) {
  console.log('  ' + x.id + ' | ' + x.name + ' | ' + x.project + ' | ' + x.diff + ' | nameFrom=' + x.nameFrom +
    ' | limit=' + x.limit + ' cost=' + x.initCost + ' life=' + x.life + ' enemies=' + x.enemies + ' size=' + x.size +
    ' | ' + x.objectives.map(function (o) { return o.text; }).join(' / '));
});
