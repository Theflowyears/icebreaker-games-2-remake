
const https=require('https'), fs=require('fs');
const BASE='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/activities/act2multi/';
const names=['level_act2multi_fortress_01','level_act2multi_fortress_02','level_act2multi_fortress_rm01','level_act2multi_fortress_ex_01','level_act2multi_fortress_ex_02','level_act2multi_fortress_ex_rm01','level_act2multi_raft','level_act2multi_ex_raft','level_act2multi_hard_raft','level_act2multi_tr02','level_act2multi_fortress_hard_01'];
const get=u=>new Promise(r=>{ const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0'}},s=>{ let d=''; s.on('data',c=>d+=c); s.on('end',()=>r({code:s.statusCode,body:d})); }); q.on('error',()=>r({code:0,body:''})); q.setTimeout(25000,()=>{q.destroy();r({code:0,body:''});}); });
(async()=>{ for(const n of names){ const r=await get(BASE+n+'.json'); if(r.code===200){ fs.writeFileSync('./gd/levels__activities__act2multi__'+n+'.json', r.body); console.log('OK', n, r.body.length); } else console.log('FAIL', n, r.code); } })();
