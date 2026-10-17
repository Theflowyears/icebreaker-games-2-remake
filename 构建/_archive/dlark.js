
const fs=require('fs');
(async()=>{
 const url='https://github.com/isHarryh/Ark-Unpacker/releases/download/v5.2.0/ArkUnpacker-v5.2.0.exe';
 const dest='F:/DSHtemporary/促融共竞复刻/素材工程/tools/ArkUnpacker.exe';
 if(fs.existsSync(dest)&&fs.statSync(dest).size>1000000){ console.log('已存在'); return; }
 for(let a=0;a<3;a++){
  try{ const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},redirect:'follow',signal:AbortSignal.timeout(600000)});
   if(!r.ok){ console.log('HTTP',r.status); await new Promise(s=>setTimeout(s,4000)); continue; }
   const b=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(dest,b);
   console.log('OK ArkUnpacker.exe '+(b.length/1048576).toFixed(1)+'MB'); return;
  }catch(e){ console.log('ERR',e.message.slice(0,60)); await new Promise(s=>setTimeout(s,5000)); }
 }
})();