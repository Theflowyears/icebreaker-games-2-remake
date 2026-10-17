const fs=require('fs');
const j=JSON.parse(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/gd/levels__activities__act2multi__level_act2multi_01.json','utf8'));
const packs={};
j.waves.forEach((w,wi)=>w.fragments.forEach(fr=>fr.actions.forEach(a=>{
  if(a.actionType!=='SPAWN'||!a.key||a.key.startsWith('trap_')) return;
  const k=a.randomSpawnGroupPackKey||'none';
  packs[k]=packs[k]||{actions:0,count:0,w:0,enemies:{}};
  packs[k].actions++; packs[k].count+=(a.count||1); packs[k].w+=(a.weight||0);
  packs[k].enemies[a.key]=(packs[k].enemies[a.key]||0)+(a.count||1);
})));
Object.keys(packs).forEach(k=>{
  const p=packs[k];
  console.log('包 '+k+': 动作'+p.actions+'  敌人数'+p.count+'  总权重'+p.w);
  console.log('   构成: '+Object.entries(p.enemies).map(([kk,v])=>kk.replace('enemy_','')+'×'+v).join(' '));
});
const ks=Object.keys(packs);
const combos=[];
const w1=ks.filter(k=>/1$/.test(k)), w3=ks.filter(k=>/2$/.test(k));
console.log('');
w1.forEach(a=>w3.forEach(b=>combos.push(packs[a].count+packs[b].count)));
console.log('每波各选一个包时，一局总敌人数可能值: '+[...new Set(combos)].sort((x,y)=>x-y).join(', '));
console.log('PRTS 标注的 敌人数量 = 101');