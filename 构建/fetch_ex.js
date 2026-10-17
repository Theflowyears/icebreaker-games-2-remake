
const fs=require('fs'),path=require('path');
const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/';
const out='./gd';
const names=['ex01','ex02','ex03','ex04','ex05','ex06','ex07','ex08','ex09','ex10','rm-ex01','rm-ex02','rm-ex03','rm-ex04','hard-01','hard-02','hard-03','raft','ex-raft','hard-raft','tr02',
 'fortress-01','fortress-02','fortress-rm01','fortress-ex-01','fortress-ex-02','fortress-ex-rm01','fortress-hard-01'];
(async()=>{
 for(const n of names){
  const rel='levels/activities/act2multi/level_act2multi_'+n+'.json';
  const dest=path.join(out,rel.replace(/\//g,'__'));
  if(fs.existsSync(dest)&&fs.statSync(dest).size>500){ console.log('skip',n); continue; }
  let done=false;
  for(let a=0;a<6&&!done;a++){
   try{ const r=await fetch(B+rel,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(90000)});
    if(r.status===429){ await new Promise(s=>setTimeout(s,6000*(a+1))); continue; }
    if(!r.ok){ await new Promise(s=>setTimeout(s,3000)); continue; }
    const t=await r.text(); if(t.length<200){ await new Promise(s=>setTimeout(s,3000)); continue; }
    fs.writeFileSync(dest,t); console.log('OK',n,(t.length/1024|0)+'K'); done=true;
   }catch(e){ await new Promise(s=>setTimeout(s,4000)); }
  }
  if(!done) console.log('FAIL',n);
  await new Promise(s=>setTimeout(s,1500));
 }
 // 补下 act2multi_01 完整版与 tr
 for(const rel of ['levels/activities/act2multi/level_act2multi_01.json','levels/activities/act1multi/level_act1multi_tr01.json','levels/activities/act1multi/level_act1multi_tr03.json']){
  const dest=path.join(out,rel.replace(/\//g,'__'));
  try{ const r=await fetch(B+rel,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(90000)});
   if(r.ok){ const t=await r.text(); if(t.length>500){ fs.writeFileSync(dest,t); console.log('OK full',rel.split('/').pop(),(t.length/1024|0)+'K'); } } }catch(e){}
  await new Promise(s=>setTimeout(s,1200));
 }
 console.log('EX DONE');
})();