global.window=global;
require('./gd/levels.js');
const L=global.GD_LEVELS.find(l=>l.id==='act2multi_01');
const early=L.spawns.filter(s=>s.t<3);
console.log('IG-1 t<3s: '+early.length+' 只');
early.forEach(s=>console.log('   t='+s.t+' '+s.id+' 路'+s.ri));
console.log('总敌人 '+L.spawns.reduce((a,s)=>a+s.n,0)+' / 官方 '+L.officialTotal+'  事件 '+L.spawns.length);
const byT={}; L.spawns.forEach(s=>{ const b=Math.floor(s.t/30)*30; byT[b]=(byT[b]||0)+s.n; });
console.log('出怪时间分布(每30秒): '+JSON.stringify(byT));