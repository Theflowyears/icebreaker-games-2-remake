
(async()=>{
 const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/activities/act2multi/level_act2multi_';
 for(const n of ['ex01','hard-01','raft','fortress-01']){
  try{ const r=await fetch(B+n+'.json',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(30000)});
   console.log(n, r.status, r.headers.get('content-length'));
  }catch(e){ console.log(n,'ERR',e.message.slice(0,60)); }
  await new Promise(s=>setTimeout(s,2500));
 }
})();