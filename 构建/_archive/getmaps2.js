
const fs=require('fs');
const dir='F:/DSHtemporary/促融共竞复刻/构建/official'; if(!fs.existsSync(dir)) fs.mkdirSync(dir,{recursive:true});
const ids=["main_00-01","main_01-07","main_02-08","main_03-04","main_04-04","main_05-03","main_06-05","main_07-04","main_08-05","main_09-04","main_10-03"];
(async()=>{
 let ok=0;
 for(const id of ids){
  const f=dir+'/'+id+'.png';
  if(fs.existsSync(f)&&fs.statSync(f).size>10000){ ok++; continue; }
  try{ const r=await fetch('https://torappu.prts.wiki/assets/map_preview/'+id+'.png',{headers:{'User-Agent':'Mozilla/5.0','Referer':'https://prts.wiki/'},signal:AbortSignal.timeout(40000)});
   if(!r.ok){ console.log('FAIL',id,r.status); await new Promise(s=>setTimeout(s,1500)); continue; }
   fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); ok++; console.log('OK',id);
  }catch(e){ console.log('ERR',id,e.message.slice(0,40)); }
  await new Promise(s=>setTimeout(s,900));
 }
 console.log('MAPS DONE',ok,'/',ids.length);
})();