const fs=require('fs');
const j=JSON.parse(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/gd/levels__activities__act2multi__level_act2multi_01.json','utf8'));
const w=j.waves[1];
console.log('wave1 完整字段: '+JSON.stringify(Object.keys(w)));
console.log('wave1 preDelay='+w.preDelay+' postDelay='+w.postDelay+' maxTimeWaitingForNextWave='+w.maxTimeWaitingForNextWave+' advancedWaveTag='+w.advancedWaveTag);
console.log('fragments='+w.fragments.length);
const fr=w.fragments[0];
console.log('fragment 字段: '+JSON.stringify(Object.keys(fr)));
console.log('fragment preDelay='+fr.preDelay+' actions='+fr.actions.length);
// 找寒霜 route 59 的动作
const a=fr.actions.find(x=>x.routeIndex===59 && /frostd/.test(x.key||''));
console.log('');
console.log('寒霜 route59 动作完整对象:');
console.log(JSON.stringify(a,null,1));
console.log('');
// 全部 wave 的 preDelay
j.waves.forEach((ww,i)=>console.log('wave'+i+' pre='+ww.preDelay+' post='+ww.postDelay+' frags='+ww.fragments.length+' actions='+ww.fragments.reduce((s,f)=>s+f.actions.length,0)));