
const fs=require('fs');
const dir='F:/DSHtemporary/促融共竞复刻/构建/official';
if(!fs.existsSync(dir)) fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const ids=['main_00-01','main_02-08','main_01-07','main_04-04'];
 for(const id of ids){
  try{ const r=await fetch('https://torappu.prts.wiki/assets/map_preview/'+id+'.png',{headers:{'User-Agent':'Mozilla/5.0','Referer':'https://prts.wiki/'},signal:AbortSignal.timeout(40000)});
   if(!r.ok){ console.log(id, r.status); continue; }
   const b=Buffer.from(await r.arrayBuffer());
   fs.writeFileSync(dir+'/'+id+'.png', b); console.log('OK',id,(b.length/1024|0)+'KB');
  }catch(e){ console.log(id,'ERR',e.message.slice(0,40)); }
  await new Promise(s=>setTimeout(s,800));
 }
})();