
(async()=>{
 const cands=[
  ['https://torappu.prts.wiki/assets/map_preview/0-1.png','main https'],
  ['http://torappu.prts.wiki/assets/map_preview/act2multi_01.png','http'],
  ['https://torappu.prts.wiki/assets/map_preview/act2multi_01.png','ua-full'],
  ['https://torappu.prts.wiki/assets/map/act2multi_01.png','map dir'],
  ['https://torappu.prts.wiki/assets/map_preview/act2multi_01.webp','webp'],
 ];
 for(const [u,label] of cands){
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36','Accept':'image/avif,image/webp,image/apng,image/*,*/*;q=0.8','Accept-Language':'zh-CN,zh;q=0.9','Referer':'https://prts.wiki/','Sec-Fetch-Dest':'image','Sec-Fetch-Mode':'no-cors','Sec-Fetch-Site':'cross-site'},redirect:'follow',signal:AbortSignal.timeout(20000)});
   console.log(label, r.status, r.headers.get('content-type'), r.headers.get('content-length'));
   if(r.ok){ const b=Buffer.from(await r.arrayBuffer()); console.log('  bytes',b.length); if(b.length>2000){ fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/游戏/assets/maps/act2multi_01.png',b); console.log('  SAVED'); break; } }
  }catch(e){ console.log(label,'ERR',e.message); }
 }
})();