
const fs=require('fs');
(async()=>{
 const urls=[
  'https://torappu.prts.wiki/assets/map_preview/act2multi_01.png',
  'https://torappu.prts.wiki/assets/map_preview/act2multi_01.png?x=1',
  'https://prts.wiki/assets/map_preview/act2multi_01.png'
 ];
 for(const u of urls){
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36','Referer':'https://prts.wiki/','Accept':'image/avif,image/webp,image/png,*/*'},signal:AbortSignal.timeout(25000)});
   console.log(u.slice(0,60), r.status, r.headers.get('content-type'), r.headers.get('content-length'));
   if(r.ok){ const b=Buffer.from(await r.arrayBuffer()); if(b.length>1000){ fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/游戏/assets/maps/act2multi_01.png', b); console.log('SAVED', b.length); break; } }
  }catch(e){ console.log(u.slice(0,60),'ERR',e.message); }
 }
})();