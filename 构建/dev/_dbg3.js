global.window=global;
require('./gd/levels.js');
const L=global.GD_LEVELS.find(l=>l.id==='act2multi_01');
const early=L.spawns.filter(s=>s.t<3);
console.log('IG-1 t<3s 的出怪事件: '+early.length+' 只 '+early.reduce((a,s)=>a+s.n,0));
early.forEach(s=>console.log('   t='+s.t+' '+s.id+' x'+s.n+' 路'+s.ri));
console.log('总敌人: '+L.spawns.reduce((a,s)=>a+s.n,0)+'  官方 '+L.officialTotal);