
const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/';
const files=['obt/main/level_main_01-07.json','obt/main/level_main_00-01.json','obt/main/level_main_02-08.json','activities/act2multi/level_act2multi_01.json'];
(async()=>{
 for(const f of files){
  try{ const r=await fetch(B+f,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(60000)});
   if(!r.ok){ console.log(f, r.status); await new Promise(s=>setTimeout(s,2000)); continue; }
   const j=JSON.parse(await r.text());
   const o=j.options||{};
   console.log(f.replace('obt/main/level_','').replace('activities/act2multi/level_',''));
   console.log('   moveMultiplier='+o.moveMultiplier+' map='+j.mapData.map[0].length+'x'+j.mapData.map.length+' initCost='+o.initialCost+' maxCost='+o.maxCost+' costTime='+o.costIncreaseTime+' life='+o.maxLifePoint+' limit='+o.characterLimit);
   // 敌人基础速度样本
   const spd={};
   (j.enemyDbRefs||[]).forEach(x=>{});
   console.log('   波次='+((j.waves||[]).length));
  }catch(e){ console.log(f,'ERR',e.message.slice(0,40)); }
  await new Promise(s=>setTimeout(s,1500));
 }
})();