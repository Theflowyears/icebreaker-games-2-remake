const fs=require('fs');
const j=JSON.parse(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/gd/levels__activities__act2multi__level_act2multi_01.json','utf8'));
let tot=0, withPack=0, withGrp=0;
const packs={}, grps={};
j.waves.forEach((w,wi)=>w.fragments.forEach(fr=>fr.actions.forEach(a=>{
  if(a.actionType!=='SPAWN') return;
  tot++;
  if(a.randomSpawnGroupPackKey){ withPack++; packs[a.randomSpawnGroupPackKey]=(packs[a.randomSpawnGroupPackKey]||0)+1; }
  if(a.randomSpawnGroupKey){ withGrp++; grps[a.randomSpawnGroupKey]=(grps[a.randomSpawnGroupKey]||0)+1; }
})));
console.log('SPAWN 动作总数 '+tot+'  带 PackKey '+withPack+'  带 GroupKey '+withGrp);
console.log('不同 PackKey 数: '+Object.keys(packs).length+'  → '+JSON.stringify(packs).slice(0,300));
console.log('不同 GroupKey 数: '+Object.keys(grps).length+'  → '+JSON.stringify(grps).slice(0,300));
// 无 pack 的动作数
console.log('无任何分组键的动作数: '+(tot-withPack-withGrp+0));