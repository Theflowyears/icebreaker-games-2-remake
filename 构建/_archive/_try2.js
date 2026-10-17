
const https=require('https'), fs=require('fs');
const BASE='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/activities/act2multi/';
const names=['level_act2multi_fortress-ex-01','level_act2multi_fortress-ex-02','level_act2multi_fortress-ex-rm01','level_act2multi_fortress_ex01','level_act2multi_fortress_ex1','level_act2multi-raft','level_act2multi-raft-ex','level_act2multi-raft-hard','level_act2multi_raft-ex','level_act2multi_raft-hard','level_act2multi_tr_02','level_act2multi-hard-01'];
const get=u=>new Promise(r=>{ const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0'}},s=>{ let d=''; s.on('data',c=>d+=c); s.on('end',()=>r({code:s.statusCode,body:d})); }); q.on('error',()=>r({code:0,body:''})); q.setTimeout(20000,()=>{q.destroy();r({code:0,body:''});}); });
(async()=>{ for(const n of names){ const r=await get(BASE+n+'.json'); if(r.code===200 && r.body.length>500){ fs.writeFileSync('./gd/levels__activities__act2multi__'+n+'.json', r.body); console.log('OK', n, r.body.length); } else console.log('FAIL', n, r.code); } })();
