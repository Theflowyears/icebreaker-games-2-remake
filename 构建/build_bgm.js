/* 促融共竞 · BGM 表构建
   来源：_临时/_bgm_plan.json（关卡 bgmEvent → 官方 audio_data.json 的曲目路径）
         _临时/_bgm_table.json（已落到 游戏/assets/audio 的曲目）
   输出：游戏/data/bgm.js → window.CR_BGM = { sys, battle: { 事件名: {intro?, loop} }, fallback }
   说明：官方音频在客户端里是 UnityFS 包内的 FSB5，浏览器无法直接播放。取法：
         ① 资产包按需 Range 抽取（_临时/__ziprange.js → ak.hycdn.cn .../assets/<resVersion>/lpack_*.dat）
         ② ArkUnpacker.exe -m ab --audio 解出 wav
         ③ soundfile 转 44.1k 立体声 mp3，命名 <活动>__<曲名>_{intro,loop}.mp3
         （早期那批来自 PRTS.wiki 音乐库 static.prts.wiki/music/music/<与 audio_data.json 同路径>.mp3）

   ★★ 近似替代清单（显式声明，绝不静默回退）★★
     act1multifootball  —— IG-FT-1 / IG-FT-2 / IG-S-4「大力出奇迹」（足球）
       官方 audio_data.json 指向 Audio/Sound_Beta_2/Music/act1multi/m_bat_act1multi_loop，
       但该 .ab 在现网确实不存在：当前 resVersion(26-10-08-04-51-28-56071834) 的
       hot_update_list.json 15308 条 abInfos 里没有它，57 个 lpack_*.dat 逐个索引也都没有
       （同一目录下的 m_sys_act1multi.ab 在 lpack_music1，可证 act1multi 目录本身有资产）；
       PRTS.wiki 音乐库 act1multi/ 同样 404。→ 该曲现网拿不到。
       替代：用**同一活动 act1multi 的既有官方曲目 m_sys_act1multi**（活动主题曲，intro+loop 齐全），
             文件 assets/audio/act1multi__m_sys_act1multi_{intro,loop}.mp3。
       注意这是「活动主题曲」，不是官方原本的足球战斗曲，听感上与原曲不同。
     act2multiraft  —— IG-OR-1/2、IG-S-4「障碍漂航」的通用航段（act2multi_raft_*_basic）
       官方 audio_data.json 指向 Audio/Sound_Beta_2/Music/act2multiraft/m_bat_act2multiraft_loop，
       现网同样找不到（abInfos 无 act2multiraft 相关 ab，57 个 lpack 全索引无命中，PRTS.wiki 404）。
       替代：用 m_bat_captan —— 这不是随手挑的：官方**漂航子关卡**自己的关卡文件
             （构建/gd-extra/...raftlevels...json）写的 bgmEvent 就是 m_bat_captan，
             等于官方自己给漂航关卡指定的曲子，故按官方口径对齐。
     其余 battle 事件全部为官方原曲，无近似替代。
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const table = JSON.parse(fs.readFileSync(path.join(ROOT, '_临时', '_bgm_table.json'), 'utf8'));

/* 官方音频拿不到时的人工近似映射：显式写死路径，并在生成文件与构建日志里点名 */
const APPROX = {
  act1multifootball: {
    loop: 'assets/audio/act1multi__m_sys_act1multi_loop.mp3',
    intro: 'assets/audio/act1multi__m_sys_act1multi_intro.mp3',
    official: 'Audio/Sound_Beta_2/Music/act1multi/m_bat_act1multi_loop',
    used: 'Audio/Sound_Beta_2/Music/act1multi/m_sys_act1multi_loop',
    why: '官方 m_bat_act1multi.ab 不在现网 abInfos / 57 个 lpack 中，PRTS.wiki 亦 404；用同活动 act1multi 既有曲目替代'
  },
  act2multiraft: {
    loop: 'assets/audio/act12side__m_bat_captan_loop.mp3',
    intro: 'assets/audio/act12side__m_bat_captan_intro.mp3',
    official: 'Audio/Sound_Beta_2/Music/act2multiraft/m_bat_act2multiraft_loop',
    used: 'Audio/Sound_Beta_2/Music/act12side/m_bat_captan_loop',
    why: '官方 m_bat_act2multiraft.ab 现网不存在（abInfos 无、57 个 lpack 无、PRTS 404）；改用官方漂航子关卡自己在关卡数据里指定的 bgmEvent(m_bat_captan)'
  }
};

const battle = {};
table.forEach(function (t) {
  const rec = { loop: t.file };
  if (t.intro) rec.intro = 'assets/audio/' + t.intro;
  battle[t.ev] = rec;
});
const approxList = [];
Object.keys(APPROX).forEach(function (ev) {
  const a = APPROX[ev];
  const rec = { loop: a.loop };
  if (a.intro) rec.intro = a.intro;
  /* 在数据里留痕（运行期只读 intro/loop，多余字段无副作用），便于排查时一眼看出不是官方原曲 */
  rec.approx = 1;
  rec.approxOfficial = a.official;
  rec.approxUsed = a.used;
  battle[ev] = rec;
  approxList.push(ev + ' → ' + a.used + '（官方原本是 ' + a.official + '，' + a.why + '）');
});
const sysTrack = (battle['act2vmulti'] && battle['act2vmulti'].loop) ? battle['act2vmulti'].loop : 'assets/audio/m_sys_act2vmulti_loop.mp3';

/* 构建期自检：表里/近似映射里引用的文件必须真的存在，否则这里就报出来，不留到运行期 404 */
const miss = [];
function chk(ev, kind, p) { if (p && !fs.existsSync(path.join(ROOT, '游戏', p))) miss.push(ev + '.' + kind + ' ' + p); }
chk('<sys>', 'loop', sysTrack);
Object.keys(battle).forEach(function (ev) { chk(ev, 'intro', battle[ev].intro); chk(ev, 'loop', battle[ev].loop); });

const header = '/* 自动生成，勿手改：node 构建/build_bgm.js\n' +
  '   官方映射来源：gamedata/excel/audio_data.json 的 bgmBanks\n' +
  '   音频：官方资产包解包转码（部分早期曲目来自 PRTS.wiki 音乐库）\n' +
  '   battle 的键就是关卡的官方 bgmEvent 字段\n' +
  '   ★ 近似替代（非官方原曲，共 ' + approxList.length + ' 条）：\n' +
  approxList.map(function (s) { return '     · ' + s; }).join('\n') + '\n' +
  '   其余事件均为官方原曲。 */\n';
const js = header + 'window.CR_BGM=' + JSON.stringify({
  sys: { loop: sysTrack },
  battle: battle,
  fallback: 'warchaos',
  approx: Object.keys(APPROX)
}, null, 0) + ';\n';
fs.writeFileSync(path.join(ROOT, '游戏', 'data', 'bgm.js'), js, 'utf8');
console.log('[bgm] ' + Object.keys(battle).length + ' 个事件 → 曲目（其中近似替代 ' + approxList.length + '），共 ' +
  Math.round(fs.statSync(path.join(ROOT, '游戏', 'data', 'bgm.js')).size / 1024) + ' KB');
console.log('[bgm] sys = ' + sysTrack);
approxList.forEach(function (s) { console.log('[bgm] 近似替代: ' + s); });
if (miss.length) { console.log('[bgm] !! 缺文件 ' + miss.length + ' 项:'); miss.forEach(function (m) { console.log('        ' + m); }); process.exitCode = 1; }
else console.log('[bgm] 文件自检通过：' + (Object.keys(battle).length * 2 + 1) + ' 条路径全部存在');
console.log('[bgm] 事件: ' + Object.keys(battle).join(', '));
