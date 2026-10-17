
const fs=require('fs');
const pages=JSON.parse(fs.readFileSync('./stage_pages.json','utf8'));
const out='./stages'; if(!fs.existsSync(out)) fs.mkdirSync(out);
let done=0,fail=0;
async function w(q){ while(q.length){ const t=q.shift(); const safe=t.replace(/[\\/:*?"<>|]/g,'_'); const f=out+'/'+safe+'.txt';
  if(fs.existsSync(f)&&fs.statSync(f).size>100){done++;continue;}
  try{ const r=await fetch('https://prts.wiki/index.php?title='+encodeURIComponent(t)+'&action=raw',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(40000)});
    if(!r.ok)throw 0; fs.writeFileSync(f,await r.text()); done++; }catch(e){fail++;}
  await new Promise(r=>setTimeout(r,80)); } }
(async()=>{ const q=[...pages]; await Promise.all([w(q),w(q),w(q),w(q)]); console.log('STAGES DONE',done,'fail',fail); })();
