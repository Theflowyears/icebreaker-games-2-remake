
const fs=require('fs'), path=require('path');
const GD='./gd', OUT='F:/DSHtemporary/促融共竞复刻/游戏/gd';
if(!fs.existsSync(OUT)) fs.mkdirSync(OUT,{recursive:true});
const load=(f)=>{ const p=path.join(GD,f); if(!fs.existsSync(p)) return null; try{ return JSON.parse(fs.readFileSync(p,'utf8')); }catch(e){ console.log('parse fail',f,e.message.slice(0,60)); return null; } };

const PROF={PIONEER:'先锋',WARRIOR:'近卫',TANK:'重装',SNIPER:'狙击',CASTER:'术师',MEDIC:'医疗',SUPPORT:'辅助',SPECIAL:'特种'};
const RAR={TIER_1:1,TIER_2:2,TIER_3:3,TIER_4:4,TIER_5:5,TIER_6:6};
const clean=(s)=> String(s==null?'':s)
  .replace(/<[^>]+>/g,'')
  .replace(/\{\{([^|}]*)\|([^}]*)\}\}/g,(m,a,b)=>b.split('|').pop())
  .replace(/\{@[^}]*\}/g,'')
  .replace(/\{([^{}]*)\}/g,'$1')
  .replace(/\$\{[^}]*\}/g,'')
  .trim();

// ---------- ranges ----------
const rt=load('excel__range_table.json')||{};
const ranges={};
for(const [id,r] of Object.entries(rt)) ranges[id]={ dir:r.direction, cells:(r.grids||[]).map(g=>[g.row,g.col]) };

// ---------- skills ----------
const st=load('excel__skill_table.json')||{};
const skills={};
for(const [id,s] of Object.entries(st)){
  const lv=(s.levels||[]).find(l=>l.name) || (s.levels||[])[0];
  if(!lv) continue;
  const bb={}; (lv.blackboard||[]).forEach(x=>{ bb[x.key]= (x.valueStr!=null&&x.valueStr!=='')? x.valueStr : x.value; });
  const fill=(t)=> String(t||'').replace(/<@[^>]*>/g,'').replace(/{{([^}]*)}}/g,'').replace(/([a-zA-Z_@][a-zA-Z0-9_@]*)/g,(mm)=>{ const v=bb[mm]; return v===undefined? mm : v; });
  skills[id]={ name:clean(lv.name||s.name), desc:fill(clean(lv.description||'')).replace(/\n/g,'\n'), raw:clean(lv.description||''),
    spCost:lv.spData?lv.spData.spCost:0, initSp:lv.spData?lv.spData.initSp:0,
    dur:lv.spData?lv.spData.duration:0, inc:lv.spData?lv.spData.increment:0,
    charge:lv.spData?lv.spData.spChargeType:'', trig:lv.spData?lv.spData.skillType:'',
    rangeId:lv.rangeId||null, black:lv.blackboard||null };
}

// ---------- operators ----------
const ct=load('excel__character_table.json')||{};
const ops=[];
for(const [id,c] of Object.entries(ct)){
  if(!c||!c.phases) continue;
  const rar=RAR[c.rarity]||0; if(!rar) continue;
  const prof=PROF[c.profession]||c.profession||'';
  const maxP=c.phases[c.phases.length-1];
  const kf=(maxP.attributesKeyFrames||[]);
  const a=(kf[kf.length-1]&&kf[kf.length-1].data)||{};
  const p0=((c.phases[0].attributesKeyFrames||[])[0]||{}).data||{};
  ops.push({ id, name:c.name, rar, cls:prof, sub:c.subProfessionId, pos:c.position,
    atkInt:a.baseAttackTime, hp:a.maxHp, atk:a.atk, def:a.def, res:a.magicResistance,
    cost:a.cost||p0.cost||0, costMax:a.cost||p0.cost||0, costE0:p0.cost||0,
    block:a.blockCnt, redeploy:a.respawnTime, atkSpd:a.attackSpeed, massLevel:a.massLevel,
    rangeId:maxP.rangeId, trait:clean(c.trait&&c.trait.candidates&&c.trait.candidates[0]&&c.trait.candidates[0].description||''),
    skills:(c.skills||[]).map((sk,i)=>({ sid:sk.skillId, idx:i+1, unlock:((sk.levelUpCostCond||[])[0]||{}).unlockCond? ((sk.levelUpCostCond||[])[0].unlockCond.phase||'') : '' })),
    talents:(c.talents||[]).map(t=>{ const cand=(t.candidates||[]).filter(x=>!x.isHideTalent).pop()||(t.candidates||[])[0]||{}; return { name:clean(cand.name), desc:clean(cand.description), black:cand.blackboard||null }; }).filter(t=>t.name||t.desc),
    potential:(c.potentialRanks||[]).length
  });
}
// 费用：character_table 不含；用 phases[].attributes? 实际在 char 的 "cost" 需从 levelUpCost/或单独表。回退用职业默认
const costFallback={ '先锋':10,'近卫':16,'重装':19,'狙击':14,'术师':19,'医疗':16,'辅助':14,'特种':14 };
ops.forEach(o=>{ if(!o.cost) o.cost=costFallback[o.cls]||14; if(!o.costMax) o.costMax=o.cost; });
// 仅保留可获取的正式干员
const playable=ops.filter(o=>!o.id.startsWith('token_')&&!o.id.startsWith('trap_')&&!o.name.includes('_')&&o.rar>=1&&o.hp>0&&o.atk>0);
console.log('playable',playable.length);

// ---------- enemies ----------
const ed=load('levels__enemydata__enemy_database.json');
const enemies={};
if(ed&&Array.isArray(ed.enemies)){
  const m=(o)=>o? (o.m_defined? o.m_value : (o.m_value||null)) : null;
  for(const rec of ed.enemies){
    const key=rec.Key; const arr=rec.Value||[];
    const lv0=arr.find(x=>x&&x.level===0)||arr[0]; if(!lv0) continue;
    const d=lv0.enemyData||{}; const a=d.attributes||{};
    enemies[key]={ name:clean(m(d.name)||key), hp:m(a.maxHp)||0, atk:m(a.atk)||0, def:m(a.def)||0, res:m(a.magicResistance)||0,
      spd:m(a.moveSpeed)||1, atkInt:m(a.baseAttackTime)||1, weight:m(a.weight)||0, block:m(a.blockCnt)||0,
      rangeId:d.rangeId||null, life:m(a.maxHp)||0, atkSpd:m(a.attackSpeed)||100, radius:m(a.rangeRadius)||0,
      desc:clean(m(d.description)||''), level:0,
      skills:(d.skills||[]).map(s=>({ prefab:s.prefabKey, cd:(s.cooldown!==undefined?s.cooldown:0), init:(s.initCooldown||0),
        bb:(s.blackboard||[]).map(x=>x.key+'='+x.value).join(',') })),
      talents:(d.talents||[]).map(t=>({ prefab:t.prefabKey, bb:(t.blackboard||[]).map(x=>x.key+'='+x.value).join(',') })),
      levels:arr.length
    };
  }
}
// ---------- levels ----------
const LEVELS=[];
const lvDir=path.join(GD);
for(const f of fs.readdirSync(lvDir)){
  if(!f.startsWith('levels__activities__act2multi__level_')&&!f.startsWith('levels__activities__act1multi__level_')) continue;
  const j=load(f); if(!j||!j.mapData) continue;
  const md=j.mapData; const tiles=md.tiles; const map=md.map;
  const grid=map.map(row=>row.map(idx=>{ const t=tiles[idx]||{}; return [ (t.tileKey||'').replace('tile_',''), t.heightType==='HIGHLAND'?1:0, t.buildableType==='NONE'?0:(t.buildableType==='ALL'?3:(t.buildableType==='MELEE'?1:2)), t.passableMask==='FLY_ONLY'?0:1 ]; }));
  const lvlId=f.replace('levels__activities__','').replace(/__/g,'/').replace('level_','').replace(/\.json$/,'');
  LEVELS.push({ file:f, id:lvlId, options:j.options, w:map[0].length, h:map.length, grid,
    routes:(j.routes||[]).map(r=>({ start:r.startPosition, end:r.endPosition, cps:(r.checkpoints||[]).map(c=>[c.row,c.col]), motion:r.motionMode })),
    waves:(j.waves||[]).length, dbRefs:(j.enemyDbRefs||[]).map(r=>r.id), enemies:(j.enemies||[]).length });
}
fs.writeFileSync(path.join(OUT,'ops.json'), JSON.stringify(playable));
fs.writeFileSync(path.join(OUT,'skills.json'), JSON.stringify(skills));
fs.writeFileSync(path.join(OUT,'ranges.json'), JSON.stringify(ranges));
fs.writeFileSync(path.join(OUT,'enemies.json'), JSON.stringify(enemies));
fs.writeFileSync(path.join(OUT,'levels.json'), JSON.stringify(LEVELS));
console.log('BUILD ok | ops',playable.length,'skills',Object.keys(skills).length,'ranges',Object.keys(ranges).length,'enemies',Object.keys(enemies).length,'levels',LEVELS.length);
console.log('sizes KB:', ['ops','skills','ranges','enemies','levels'].map(n=>n+':'+((fs.statSync(path.join(OUT,n+'.json')).size/1024)|0)).join(' '));
