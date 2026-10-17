
const fs=require('fs');
const base='https://ghproxy.net/https://raw.githubusercontent.com/isHarryh/Ark-Models/main/';
const jobs=[
 ['models_enemies/1078_sotisc','enemy_1078_sotisc'],
 ['models_enemies/1007_slime_3','enemy_1007_slime_3'],
 ['models/103_angel','build_char_103_angel'],
 ['models/172_svrash','build_char_172_svrash']
];
(async()=>{
 for(const [dir,pref] of jobs){
  const out='F:/DSHtemporary/促融共竞复刻/素材工程/spine/models/'+dir.replace('/','__');
  if(!fs.existsSync(out)) fs.mkdirSync(out,{recursive:true});
  for(const ext of ['atlas','png','skel']){
   const url=base+dir+'/'+pref+'.'+ext;
   const dest=out+'/'+pref+'.'+ext;
   if(fs.existsSync(dest)&&fs.statSync(dest).size>500){ continue; }
   try{ const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(120000)});
    if(!r.ok){ console.log('FAIL',pref+'.'+ext,r.status); continue; }
    fs.writeFileSync(dest,Buffer.from(await r.arrayBuffer()));
    console.log('OK',dir+'/'+pref+'.'+ext,(fs.statSync(dest).size/1024).toFixed(1)+'KB');
   }catch(e){ console.log('ERR',pref+'.'+ext,e.message.slice(0,40)); }
   await new Promise(s=>setTimeout(s,300));
  }
 }
})();