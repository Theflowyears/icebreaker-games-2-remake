
(async()=>{
 const urls=[
  'https://data.jsdelivr.com/v1/packages/gh/Kengxxiao/ArknightsGameData@master?structure=flat',
  'https://ghproxy.net/https://api.github.com/repos/Kengxxiao/ArknightsGameData/contents/zh_CN/gamedata/levels/activities/act2multi'
 ];
 for(const u of urls){
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(30000)});
   console.log(u.slice(0,60), r.status, (r.headers.get('content-length')||''));
   if(r.ok){ const t=await r.text(); 
     const m=[...new Set((t.match(/level_([a-zA-Z0-9_\-]+)\.json/g)||[]))];
     console.log('  found', m.length, m.slice(0,50).join(' '));
   }
  }catch(e){ console.log('ERR',u.slice(0,50),e.message.slice(0,50)); }
 }
})();