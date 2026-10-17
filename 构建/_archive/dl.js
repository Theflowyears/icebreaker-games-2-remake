
const fs=require('fs');
const out='F:/DSHtemporary/促融共竞复刻/素材工程/tools';
if(!fs.existsSync(out)) fs.mkdirSync(out,{recursive:true});
async function get(url,dest){
  for(let a=0;a<3;a++){
    try{ const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},redirect:'follow',signal:AbortSignal.timeout(300000)});
      if(!r.ok){ console.log('HTTP',r.status,url); await new Promise(s=>setTimeout(s,3000)); continue; }
      const b=Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(dest,b); console.log('OK',dest.split('/').pop(),(b.length/1048576).toFixed(1)+'MB'); return true;
    }catch(e){ console.log('ERR',e.message.slice(0,60)); await new Promise(s=>setTimeout(s,4000)); }
  }
  return false;
}
(async()=>{
  await get('https://github.com/aelurum/AssetStudioMod/releases/download/v0.19.0/AssetStudioModCLI_net472_win32_64.zip', out+'/AssetStudioModCLI.zip');
  await get('https://github.com/aelurum/AssetStudioMod/releases/download/v0.19.0/AssetStudioModGUI_net472_win32_64.zip', out+'/AssetStudioModGUI.zip');
})();