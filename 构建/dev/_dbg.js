
global.window=global;
require('./gd/ranges.js'); require('./gd/enemies.js'); require('./gd/skills.js'); require('./gd/ops.js'); require('./gd/levels.js'); require('./js/engine.js');
const AK=global.AKBattle;
const P=AK.prepareLevel('act2multi_01');
const L=P.L;
console.log('目标点: '+JSON.stringify(P.goals)+'  敌人总数 '+L.spawns.reduce((a,s)=>a+s.n,0)+'  事件 '+L.spawns.length);
// 前 20 个出怪事件
console.log('前 20 个出怪事件:');
L.spawns.slice(0,20).forEach((s,i)=>{
  const p=P.routePaths[s.ri];
  const start=p?p[0]:null, end=p?p[p.length-1]:null;
  const g=(P.routeGoal[s.ri]==='A')?P.goals[0]:P.goals[1];
  const d = end ? Math.hypot(end[0]-g[0], end[1]-g[1]) : -1;
  console.log('  #'+i+' t='+s.t+'s n='+s.n+' iv='+s.iv+' 路'+s.ri+' 路径长'+(p?p.length:0)+' 起'+JSON.stringify(start)+' 终'+JSON.stringify(end)+' 距目标'+d.toFixed(1)+' 侧'+P.routeGoal[s.ri]);
});
// 模拟并记录泄漏
const b=new AK.Battle('act2multi_01',{});
const leaks=[];
const ol=b.leak.bind(b); b.leak=function(e){ leaks.push('t='+b.time.toFixed(1)+'s '+e.name+' 路径长'+e.path.length+' 起'+JSON.stringify(e.path[0])+' 终'+JSON.stringify(e.path[e.path.length-1])+' 侧'+e.side); return ol(e); };
for(let i=0;i<60*45 && !b.over;i++){ b.tick(1/60); b.p.A.life=8; b.p.B.life=8; b.p.A.dead=false; b.p.B.dead=false; }
console.log('前 45 秒泄漏 '+leaks.length+' 次:');
leaks.slice(0,12).forEach(l=>console.log('  '+l));
// 检查所有路径长度分布
const lens={};
P.routePaths.forEach(p=>{ if(!p) return; const k=Math.min(9,p.length); lens[k]=(lens[k]||0)+1; });
console.log('路径长度分布(<10): '+JSON.stringify(lens));
