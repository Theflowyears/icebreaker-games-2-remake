
(async()=>{
 const repos=['yuanyan3060/ArknightsGameResource','Aceship/AN-EN-Tags','isHarryh/Ark-Unpacker'];
 for(const r2 of repos){
  try{ const r=await fetch('https://api.github.com/repos/'+r2,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(25000)});
   if(!r.ok){ console.log(r2, r.status); continue; }
   const j=await r.json();
   console.log('=== '+r2+'  size='+(j.size/1048576).toFixed(0)+'MB  desc='+(j.description||'').slice(0,60));
   const c=await fetch('https://api.github.com/repos/'+r2+'/contents/',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(25000)});
   if(c.ok){ const arr=await c.json(); console.log('   ' + arr.map(x=>x.name+(x.type==='dir'?'/':'')).slice(0,40).join('  ')); }
  }catch(e){ console.log(r2,'ERR',e.message.slice(0,50)); }
 }
})();