global.window=global;
require('./gd/levels.js');
require('./gd/ranges.js'); require('./gd/enemies.js'); require('./gd/skills.js'); require('./gd/ops.js'); require('./js/engine.js');
const AK=global.AKBattle;
const L=AK.levels.find(l=>l.id==='act2multi_09');
const P=AK.prepareLevel('act2multi_09');
const early=L.spawns.filter(s=>s.t<1);
early.forEach(function(s){
  const raw=L.routes[s.ri]; const p=P.routePaths[s.ri];
  console.log(s.id.replace('enemy_','')+' 路'+s.ri+'  归属'+P.routeGoal[s.ri]);
  console.log('   原始: '+JSON.stringify(raw?raw.pts:null));
  console.log('   A*: '+JSON.stringify(p));
});
let short=0;
P.routePaths.forEach(function(p,i){ if(p&&p.length<=4){ const n=L.spawns.filter(s=>s.ri===i).reduce((a,s)=>a+s.n,0); if(n>0) short+=n; } });
console.log('短路径(<=4点)出怪数: '+short);