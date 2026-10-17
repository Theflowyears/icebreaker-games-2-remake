global.window=global;
require('./gd/levels.js');
const L=global.GD_LEVELS.find(l=>l.id==='act2multi_01');
const early=L.spawns.filter(s=>s.t<3);
console.log('IG-1 本次随机到: 总敌 '+L.spawns.reduce((a,s)=>a+s.n,0)+'  事件 '+L.spawns.length);
console.log('t<3s: '+early.length+' 只: '+early.map(s=>s.id.replace('enemy_','')+'@'+s.t).join(' '));
const byT={}; L.spawns.forEach(s=>{ const k=Math.floor(s.t/30)*30; byT[k]=(byT[k]||0)+s.n; });
console.log('出怪分布(每30秒): '+JSON.stringify(byT));
// 多次随机看范围
const AK=null;
for(let i=0;i<6;i++){ delete require.cache[require.resolve('./gd/levels.js')]; }