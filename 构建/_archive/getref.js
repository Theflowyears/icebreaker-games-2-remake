
const fs=require('fs');
const dir='F:/DSHtemporary/促融共竞复刻/构建/ref'; if(!fs.existsSync(dir)) fs.mkdirSync(dir,{recursive:true});
const B='https://ghproxy.net/https://raw.githubusercontent.com/sganggs/Stronghold-Protocol/master/';
const files=['docs/img/combat.jpg','docs/img/prep.jpg','docs/img/facing-wheel.jpg','docs/img/room.jpg'];
(async()=>{
 for(const f of files){
  try{ const r=await fetch(B+f,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(60000)});
   if(!r.ok){ console.log('FAIL',f,r.status); continue; }
   const b=Buffer.from(await r.arrayBuffer());
   const n=f.split('/').pop(); fs.writeFileSync(dir+'/'+n,b); console.log('OK',n,(b.length/1024|0)+'KB');
  }catch(e){ console.log('ERR',f,e.message.slice(0,50)); }
  await new Promise(s=>setTimeout(s,700));
 }
})();