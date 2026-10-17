
const fs=require('fs');
const out='F:/DSHtemporary/促融共竞复刻/素材工程/spine/model_test';
if(!fs.existsSync(out)) fs.mkdirSync(out,{recursive:true});
const base='https://ghproxy.net/https://raw.githubusercontent.com/isHarryh/Ark-Models/main/models_enemies/10001_trslim/';
const names=['build_enemy_10001_trslim.atlas','build_enemy_10001_trslim.png','build_enemy_10001_trslim.skel'];
(async()=>{
 for(const n of names){
  try{ const r=await fetch(base+n,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(120000)});
   if(!r.ok){ console.log('FAIL',n,r.status); continue; }
   const b=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(out+'/'+n,b);
   console.log('OK',n,(b.length/1024).toFixed(1)+'KB');
  }catch(e){ console.log('ERR',n,e.message.slice(0,50)); }
  await new Promise(s=>setTimeout(s,500));
 }
})();