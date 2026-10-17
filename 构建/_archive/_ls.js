
const https=require('https');
const get=u=>new Promise(r=>{ const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0','Accept':'application/vnd.github+json'}},s=>{ let d=''; s.on('data',c=>d+=c); s.on('end',()=>r({code:s.statusCode,body:d})); }); q.on('error',e=>r({code:0,body:String(e)})); q.setTimeout(30000,()=>{q.destroy();r({code:0,body:'timeout'});}); });
(async()=>{
  for (const u of [
    'https://ghproxy.net/https://api.github.com/repos/Kengxxiao/ArknightsGameData/contents/zh_CN/gamedata/levels/activities/act2multi',
    'https://ghproxy.net/https://api.github.com/repos/Kengxxiao/ArknightsGameData/contents/zh_CN/gamedata/levels/activities'
  ]) {
    const r=await get(u);
    console.log('==',u.slice(0,80),'code',r.code);
    try { const j=JSON.parse(r.body); console.log((Array.isArray(j)?j.map(x=>x.name):j).slice?.(0,200).join('\n') || JSON.stringify(j).slice(0,500)); } catch(e){ console.log(r.body.slice(0,300)); }
  }
})();
