
const fs=require('fs');
(async()=>{
 const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/activities/act2multi/level_act2multi_01.json';
 for(let a=0;a<8;a++){
  try{ const r=await fetch(B,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(90000)});
   if(r.status===429){ await new Promise(s=>setTimeout(s,7000*(a+1))); console.log('429 retry',a); continue; }
   const t=await r.text();
   if(t.length>2000 && t.trim().endsWith('}')){ fs.writeFileSync('./gd/levels__activities__act2multi__level_act2multi_01.json', t); console.log('OK01', (t.length/1024|0)+'K'); return; }
   console.log('bad len',t.length);
  }catch(e){ console.log('err',e.message.slice(0,40)); }
  await new Promise(s=>setTimeout(s,5000));
 }
 console.log('FAIL01');
})();