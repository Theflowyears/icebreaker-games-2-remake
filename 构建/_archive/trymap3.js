
(async()=>{
 const cands=['https://torappu.prts.wiki/','https://torappu.prts.wiki/assets/','https://torappu.prts.wiki/favicon.ico','https://torappu.prts.wiki/assets/map_preview/act2multi_01.png?'];
 for(const u of cands){
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0','Referer':'https://prts.wiki/'},signal:AbortSignal.timeout(15000)});
   console.log(u, r.status, r.headers.get('content-type'), r.headers.get('server'), (r.headers.get('content-length')||''));
  }catch(e){ console.log(u,'ERR',e.message.slice(0,60)); }
 }
})();