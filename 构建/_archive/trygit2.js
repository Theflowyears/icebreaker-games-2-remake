
const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/';
(async()=>{
 const paths=[
  'levels/act2multi/level_act2multi_01.json',
  'levels/obt/activities/act2multi/level_act2multi_01.json',
  'levels/activities/act2multi/level_act2multi_01.json',
  'excel/character_table.json',
  'excel/skill_table.json',
  'excel/tile_table.json',
  'levels/enemydata/enemy_database.json',
  'excel/enemy_handbook_table.json'
 ];
 for(const p of paths){
  try{ const r=await fetch(B+p,{method:'HEAD',signal:AbortSignal.timeout(25000),headers:{'User-Agent':'Mozilla/5.0'}});
   console.log(r.status, (r.headers.get('content-length')||'?'), p);
  }catch(e){ console.log('ERR', e.message.slice(0,40), p); }
 }
})();