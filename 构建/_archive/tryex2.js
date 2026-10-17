
(async()=>{
 const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/activities/';
 const cands=[
  'act2multi/level_act2multi_ex_01.json',
  'act2multi/level_act2multi_ex01.json',
  'act2multi/level_act2multi_fortress_01.json',
  'act2multi/level_act2multi_fortress-01.json',
  'act2multi/level_act2multi_raft.json',
  'act2multi/level_act2multi_raft_01.json',
  'act2multiraft/level_act2multiraft_01.json',
  'act2multifortress/level_act2multifortress_01.json',
  'act2multi/level_act2multi_hard_01.json',
  'act2multi/level_act2multi_hard-01.json'
 ];
 for(const p of cands){
  try{ const r=await fetch(B+p,{method:'HEAD',headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(25000)});
   console.log(r.status, p);
  }catch(e){ console.log('ERR',p); }
  await new Promise(s=>setTimeout(s,1200));
 }
})();