
(async()=>{
 const u="https://torappu.prts.wiki/assets/map_preview/main_00-01.png";
 console.log('URL:',u);
 try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0','Referer':'https://prts.wiki/'},signal:AbortSignal.timeout(20000)});
  console.log('status',r.status,r.headers.get('content-type'));
  if(r.ok){const b=Buffer.from(await r.arrayBuffer());console.log('bytes',b.length);}
 }catch(e){console.log('ERR',e.message);}
})();