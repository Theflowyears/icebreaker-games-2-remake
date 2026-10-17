
const fs=require('fs'),path=require('path');
const names=JSON.parse(fs.readFileSync('./op_names.json','utf8'));
const out='./raw'; if(!fs.existsSync(out)) fs.mkdirSync(out);
let done=0,fail=0;
async function worker(q){ while(q.length){ const n=q.shift();
  const safe=n.replace(/[\\/:*?"<>|]/g,'_'); const f=path.join(out,safe+'.txt');
  if(fs.existsSync(f)&&fs.statSync(f).size>200){done++;continue;}
  try{ const r=await fetch('https://prts.wiki/index.php?title='+encodeURIComponent(n)+'&action=raw',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(45000)});
    if(!r.ok)throw new Error('HTTP '+r.status); fs.writeFileSync(f,await r.text()); done++; }
  catch(e){ fail++; }
  if((done+fail)%80===0)console.log('raw',done+fail,'/',names.length); await new Promise(r=>setTimeout(r,60)); } }
(async()=>{ const q=[...names]; await Promise.all([worker(q),worker(q),worker(q),worker(q)]); console.log('RAW DONE ok',done,'fail',fail); })();
