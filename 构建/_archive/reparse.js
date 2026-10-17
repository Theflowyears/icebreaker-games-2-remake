
// re-parse saved raw? we only saved parsed. Re-fetch the two failed + refetch all is costly; instead just fix rarity via stored raw cache if exists.
// Simplest robust path: full refetch with fixed parser (raw pages are cached by our polite rate).
const fs=require('fs'); const path=require('path');
const { parseOpWikitext } = require('./oparse.js');
const names=JSON.parse(fs.readFileSync('./op_names.json','utf8'));
const outDir='./ops'; let done=0,fail=0;
async function fetchRaw(t){ const r=await fetch('https://prts.wiki/index.php?title='+encodeURIComponent(t)+'&action=raw',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(45000)}); if(!r.ok)throw new Error('HTTP '+r.status); return r.text(); }
async function worker(q){ while(q.length){ const n=q.shift(); try{ const w=await fetchRaw(n); const o=parseOpWikitext(w,n); fs.writeFileSync(path.join(outDir,n.replace(/[\\/:*?"<>|]/g,'_')+'.json'),JSON.stringify(o)); done++; }catch(e){ fail++; console.log('FAIL',n,e.message);} if((done+fail)%50===0)console.log(done+fail,'/',names.length); await new Promise(r=>setTimeout(r,100)); } }
(async()=>{ const q=[...names]; await Promise.all([worker(q),worker(q),worker(q)]); console.log('REPARSE DONE ok',done,'fail',fail); })();
