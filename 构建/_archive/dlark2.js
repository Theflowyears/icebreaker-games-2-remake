
const fs=require('fs');
const dest='F:/DSHtemporary/促融共竞复刻/素材工程/tools/ArkUnpacker.exe';
const urls=[
 'https://ghproxy.net/https://github.com/isHarryh/Ark-Unpacker/releases/download/v5.2.0/ArkUnpacker-v5.2.0.exe',
 'https://github.com/isHarryh/Ark-Unpacker/releases/download/v5.2.0/ArkUnpacker-v5.2.0.exe',
 'https://objects.githubusercontent.com/' 
];
(async()=>{
 for(const url of urls){
  if(url.endsWith('githubusercontent.com/')) continue;
  for(let a=0;a<2;a++){
   try{ const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},redirect:'follow',signal:AbortSignal.timeout(900000)});
    if(!r.ok){ console.log('HTTP',r.status,url.slice(0,60)); break; }
    const b=Buffer.from(await r.arrayBuffer());
    if(b.length<1000000){ console.log('太小',b.length); break; }
    fs.writeFileSync(dest,b); console.log('OK '+(b.length/1048576).toFixed(1)+'MB via '+url.slice(0,50)); return;
   }catch(e){ console.log('ERR',e.message.slice(0,50)); await new Promise(s=>setTimeout(s,5000)); }
  }
 }
 console.log('全部失败');
})();