
const fs=require('fs');
const out='F:/DSHtemporary/促融共竞复刻/素材工程/spine';
const cands=[
 ['spine-core.js','https://ghproxy.net/https://raw.githubusercontent.com/EsotericSoftware/spine-runtimes/3.8/spine-ts/build/spine-core.js'],
 ['spine-canvas.js','https://ghproxy.net/https://raw.githubusercontent.com/EsotericSoftware/spine-runtimes/3.8/spine-ts/build/spine-canvas.js'],
 ['spine-webgl.js','https://ghproxy.net/https://raw.githubusercontent.com/EsotericSoftware/spine-runtimes/3.8/spine-ts/build/spine-webgl.js']
];
(async()=>{
 for(const [n,u] of cands){
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(180000)});
   if(!r.ok){ console.log('FAIL',n,r.status); continue; }
   const b=Buffer.from(await r.arrayBuffer());
   fs.writeFileSync(out+'/'+n,b);
   const txt=b.toString('utf8');
   console.log('OK',n,(b.length/1024).toFixed(0)+'KB  SkeletonBinary:'+((txt.match(/SkeletonBinary/g)||[]).length));
  }catch(e){ console.log('ERR',n,e.message.slice(0,50)); }
  await new Promise(s=>setTimeout(s,700));
 }
})();