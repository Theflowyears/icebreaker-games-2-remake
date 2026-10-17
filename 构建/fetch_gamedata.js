
const fs=require('fs'),path=require('path');
const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/';
const out='./gd'; if(!fs.existsSync(out)) fs.mkdirSync(out,{recursive:true});
const stages=['01','02','03','04','05','06','07','08','09','10','rm01','rm02','rm03','rm04',
 'ex01','ex02','ex03','ex04','ex05','ex06','ex07','ex08','ex09','ex10','rm-ex01','rm-ex02','rm-ex03','rm-ex04',
 'hard-01','hard-02','hard-03','raft','ex-raft','hard-raft','tr02',
 'fortress-01','fortress-02','fortress-rm01','fortress-ex-01','fortress-ex-02','fortress-ex-rm01','fortress-hard-01'];
const files=[
 'excel/character_table.json','excel/skill_table.json','excel/range_table.json','excel/tile_table.json',
 'excel/enemy_handbook_table.json','excel/battle_equip_table.json','excel/char_patch_table.json',
 'levels/enemydata/enemy_database.json',
 ...stages.map(s=>'levels/activities/act2multi/level_act2multi_'+s+'.json'),
 'levels/activities/act1multi/level_act1multi_tr01.json',
 'levels/activities/act1multi/level_act1multi_tr03.json'
];
let ok=0,fail=[],skip=0;
async function get(p){
  const dest=path.join(out,p.replace(/\//g,'__'));
  if(fs.existsSync(dest)&&fs.statSync(dest).size>50){skip++;return;}
  for(let a=0;a<5;a++){
    try{ const r=await fetch(B+p,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(120000)});
      if(r.status===429||r.status===503){ await new Promise(s=>setTimeout(s,4000*(a+1))); continue; }
      if(!r.ok){ await new Promise(s=>setTimeout(s,2000)); continue; }
      const buf=Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(dest,buf); ok++; console.log('OK',p,(buf.length/1024|0)+'KB'); return;
    }catch(e){ await new Promise(s=>setTimeout(s,3000)); }
  }
  fail.push(p); console.log('FAIL',p);
}
(async()=>{ for(const f of files){ await get(f); await new Promise(s=>setTimeout(s,900)); }
  console.log('GD DONE ok',ok,'skip',skip,'fail',fail.length, fail.join(',')); })();
