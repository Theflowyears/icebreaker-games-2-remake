global.window=global;
require('./gd/ranges.js'); require('./gd/enemies.js'); require('./gd/skills.js'); require('./gd/ops.js'); require('./gd/levels.js'); require('./js/engine.js');
const AK=global.AKBattle;
['act2multi_rm01','act2multi_09','act2multi_06'].forEach(function(id){
  const L=AK.levels.find(l=>l.id===id); const P=AK.prepareLevel(id);
  const lens=P.routePaths.filter(Boolean).map(p=>p.length);
  const early=L.spawns.filter(s=>s.t<12).map(s=>{ const p=P.routePaths[s.ri]; return {id:s.id.replace('enemy_',''), t:s.t, len:p?p.length:0, side:P.routeGoal[s.ri]}; });
  console.log('=== '+id+'  '+L.w+'x'+L.h+'  出怪'+L.spawns.reduce((a,s)=>a+s.n,0)+'  目标'+JSON.stringify(P.goals));
  console.log('   路径长度 min/中位/max = '+Math.min.apply(null,lens)+'/'+lens.sort((a,b)=>a-b)[Math.floor(lens.length/2)]+'/'+lens[lens.length-1]);
  console.log('   前12秒出怪 '+early.length+' 只:');
  early.slice(0,10).forEach(function(e){ console.log('      t='+e.t+' '+e.id+' 路径'+e.len+' 侧'+e.side); });
});