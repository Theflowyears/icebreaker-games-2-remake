
const fs = require('fs');
const path = require('path');
const { parseOpWikitext } = require('./oparse.js');
const names = JSON.parse(fs.readFileSync('./op_names.json','utf8'));
const outDir = './ops'; if(!fs.existsSync(outDir)) fs.mkdirSync(outDir);
let done = 0, fail = 0;
async function fetchRaw(title){
  const u = 'https://prts.wiki/index.php?title=' + encodeURIComponent(title) + '&action=raw';
  const r = await fetch(u, { headers:{'User-Agent':'Mozilla/5.0 (local fan wiki mirror test)'}, signal: AbortSignal.timeout(30000) });
  if(!r.ok) throw new Error('HTTP '+r.status);
  return r.text();
}
async function worker(q){
  while(q.length){
    const name = q.shift();
    const safe = name.replace(/[\\/:*?"<>|]/g,'_');
    try{
      const w = await fetchRaw(name);
      const o = parseOpWikitext(w, name);
      fs.writeFileSync(path.join(outDir, safe+'.json'), JSON.stringify(o));
      done++;
    }catch(e){ fail++; fs.writeFileSync(path.join(outDir, safe+'.err'), String(e.message)); }
    if((done+fail)%25===0) console.log('progress', done+fail, '/', names.length, 'ok', done, 'fail', fail);
    await new Promise(r=>setTimeout(r, 120)); // be polite
  }
}
(async()=>{
  const q = [...names];
  await Promise.all([worker(q),worker(q),worker(q)]); // 3 parallel
  console.log('ALL DONE ok', done, 'fail', fail);
})();
