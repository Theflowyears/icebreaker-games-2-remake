
const fs=require('fs');
const out='F:/DSHtemporary/促融共竞复刻/素材工程/spine';
if(!fs.existsSync(out)) fs.mkdirSync(out,{recursive:true});
const files=[
 'https://ghproxy.net/https://raw.githubusercontent.com/Aceship/AN-EN-Tags/master/js/spine-widget.js',
 'https://ghproxy.net/https://raw.githubusercontent.com/Aceship/AN-EN-Tags/master/js/spine-skeleton-binary.js'
];
(async()=>{
 for(const u of files){
  const name=u.split('/').pop();
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(120000)});
   if(!r.ok){ console.log('FAIL',name,r.status); continue; }
   const b=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(out+'/'+name,b);
   console.log('OK',name,(b.length/1024).toFixed(0)+'KB');
  }catch(e){ console.log('ERR',name,e.message.slice(0,50)); }
  await new Promise(s=>setTimeout(s,600));
 }
})();