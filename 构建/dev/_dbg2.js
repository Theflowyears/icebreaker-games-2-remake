const fs=require('fs');
const j = JSON.parse(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/gd/levels__activities__act2multi__level_act2multi_01.json','utf8'));
const w = j.waves[1];
const acts = [];
w.fragments.forEach(fr => { (fr.actions||[]).forEach(a => { if(a.actionType==='SPAWN') acts.push(a); }); });
console.log('wave1 SPAWN 动作数: ' + acts.length);
console.log('前 20 个（按 preDelay 排序）:');
acts.slice().sort((a,b)=>(a.preDelay||0)-(b.preDelay||0)).slice(0,20).forEach(a => {
  console.log('  key=' + a.key + ' count=' + a.count + ' iv=' + a.interval + ' preDelay=' + a.preDelay + ' route=' + a.routeIndex + ' rand=' + a.randomType + ' grp=' + (a.randomSpawnGroupKey||'-') + ' hid=' + (a.hiddenGroup||'-'));
});
const byRoute = {};
acts.forEach(a => { byRoute[a.routeIndex] = (byRoute[a.routeIndex]||0)+1; });
const short = Object.keys(byRoute).filter(r => +r >= 33).sort((a,b)=>+a-+b);
console.log('');
console.log('用到 route>=33 的动作数: ' + short.reduce((s,r)=>s+byRoute[r],0) + '  路线: ' + short.join(','));
const pd = {};
acts.forEach(a => { if(a.routeIndex>=33) pd[a.preDelay||0] = (pd[a.preDelay||0]||0)+1; });
console.log('route>=33 的 preDelay 分布: ' + JSON.stringify(pd));