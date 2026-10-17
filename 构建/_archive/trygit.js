
(async()=>{
 const urls=[
  'https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/range_table.json',
  'https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/act2multi/level_act2multi_01.json',
  'https://cdn.jsdelivr.net/gh/Kengxxiao/ArknightsGameData@master/zh_CN/gamedata/excel/range_table.json',
  'https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/range_table.json',
  'https://raw.gitmirror.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/range_table.json'
 ];
 for(const u of urls){
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(20000)});
   console.log(r.status, (r.headers.get('content-length')||'?'), u.slice(0,80));
   if(r.ok){ const t=await r.text(); console.log('   head:', t.slice(0,100).replace(/\s+/g,' ')); }
  }catch(e){ console.log('ERR', e.message.slice(0,50), u.slice(0,80)); }
 }
})();