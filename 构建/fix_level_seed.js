/* 用官方关卡 JSON 的 randomSeed 给现有数据补 seed 字段 */
const fs=require('fs');
const GD='F:/DSHtemporary/促融共竞复刻/构建/gd/';
const G='F:/DSHtemporary/促融共竞复刻/游戏/data/';
const files=fs.readdirSync(GD).filter(f=>/^levels__activities__/.test(f));
const seed={};
files.forEach(f=>{ const m=/level_([A-Za-z0-9_\-]+)\.json$/.exec(f); if(!m) return;
  try{ const j=JSON.parse(fs.readFileSync(GD+f,'utf8')); if(typeof j.randomSeed==='number'&&j.randomSeed>0) seed[m[1]]=j.randomSeed>>>0; }catch(e){} });
console.log('拿到官方种子的关卡 = '+Object.keys(seed).length);
const w={}; new Function('window', fs.readFileSync(G+'gd-levels.js','utf8'))(w);
const LV=w.GD_LEVELS||{};
let set=0, miss=[];
Object.keys(LV).forEach(k=>{ const it=LV[k]; if(!it||!it.id) return;
  if(seed[it.id]!=null){ it.seed=seed[it.id]; set++; } else miss.push(it.id); });
fs.writeFileSync(G+'gd-levels.js','window.GD_LEVELS='+JSON.stringify(LV)+';'+String.fromCharCode(10));
console.log('写入 seed 的关卡 = '+set+'   没有官方文件因而没有 seed 的 = '+miss.length);
console.log('  缺 seed 的关卡: '+miss.slice(0,10).join(', '));
