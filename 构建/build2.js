
const fs=require('fs'), path=require('path');
const GDREF='./gd', OUT='F:/DSHtemporary/促融共竞复刻/游戏/gd';
const load=f=>{ try{ return JSON.parse(fs.readFileSync(path.join(GDREF,f),'utf8')); }catch(e){ return null; } };
const clean=s=>String(s==null?'':s).replace(/<[^>]+>/g,'').replace(/\{@[^}]*\}/g,'').replace(/\{([^{}]*)\}/g,'$1').replace(/\$\{[^}]*\}/g,'').trim();
const strip=s=>String(s==null?'':s).replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
const PROF={PIONEER:'先锋',WARRIOR:'近卫',TANK:'重装',SNIPER:'狙击',CASTER:'术师',MEDIC:'医疗',SUPPORT:'辅助',SPECIAL:'特种'};
const RAR={TIER_1:1,TIER_2:2,TIER_3:3,TIER_4:4,TIER_5:5,TIER_6:6};

/* ============ 1. 技能：完整解析 blackboard ============ */
const st=load('excel__skill_table.json')||{};
const skills={};
// 数值语义：>1 视为倍率，<=1 视为加成百分比（0.7 => +70%）
const mul=(v,base)=>{ if(v==null) return base==null?1:base; const n=Number(v); if(!isFinite(n)) return base==null?1:base; return n>1? n : 1+n; };
for(const [id,s] of Object.entries(st)){
  const lv=(s.levels||[]).filter(l=>l.name).slice(-1)[0] || (s.levels||[]).slice(-1)[0];
  if(!lv) continue;
  const bb={}; (lv.blackboard||[]).forEach(x=>{ bb[x.key]= x.valueStr!=null&&x.valueStr!==''? x.valueStr : x.value; });
  const num=k=>{ const v=bb[k]; return v==null?null:Number(v); };
  const fmtExpr=(expr)=>{
    const parts=String(expr).split(':'); let k=parts[0].trim(); const f=parts[1]||'';
    let neg=false; if(k.charAt(0)==='-'){ neg=true; k=k.slice(1); }
    let v=bb[k]; if(v===undefined) return '{'+expr+'}'; let n=Number(v); if(!isFinite(n)) return String(v);
    if(neg) n=-n;
    if(f.indexOf('%')>=0){ const d=(f.match(/(\d+)/)||['0'])[0]|0; return (n*100).toFixed(d)+'%'; }
    if(f.indexOf('.')>=0){ const d=(f.match(/\.(\d+)/)||['','0'])[1]|0; return n.toFixed(d); }
    return String(n);
  };
  const fill=t=>{
    let s=String(t||'').replace(/<@[^>]*>/g,'').replace(/<\/[^>]*>/g,'');
    s=s.replace(/\{([^{}]+)\}/g,(m,expr)=>fmtExpr(expr));
    s=s.replace(/([a-zA-Z_@][a-zA-Z0-9_@]*)/g,(m)=>{ const v=bb[m]; return v===undefined? m : v; });
    return s;
  };
  const eff={
    atkMul: mul(num('attack@atk_scale')!=null?num('attack@atk_scale'):num('atk_scale'), 1),
    atkMul2: num('atk')!=null? mul(num('atk'),1) : 1,
    times: num('attack@times')||num('times')||1,
    maxTarget: num('attack@max_target')||num('max_target')||1,
    intervalDelta: (num('base_attack_time')||0) + (num('interval')||0),
    aspd: num('attack_speed')||0,
    defMul: num('def')!=null? (Math.abs(num('def'))<10? 1+num('def') : num('def')) : 1,
    resDelta: num('magic_resistance')||0,
    healMul: num('heal_scale')!=null? mul(num('heal_scale'),1) : 1,
    hpMul: num('max_hp')!=null? mul(num('max_hp'),1) : 1,
    blockDelta: num('block_cnt')||0,
    cost: num('cost')||0,
    sp: num('sp')||0,
    stun: num('stun')||num('attack@stun')||0,
    slow: num('sluggish')||num('attack@sluggish')||0,
    force: num('force')||0
  };
  eff.atkMul = Math.max(eff.atkMul, eff.atkMul2);
  skills[id]={ name:clean(lv.name||s.name), desc:strip(fill(lv.description||'')).replace(/\\n/g,'\n'), raw:strip(lv.description||''),
    spCost:lv.spData?lv.spData.spCost:0, initSp:lv.spData?lv.spData.initSp:0,
    dur:(lv.duration!=null? lv.duration : 0), inc:lv.spData?lv.spData.increment:0,
    charge:(lv.spData&&lv.spData.spType)||'INCREASE_WITH_TIME',
    trig:lv.skillType||'MANUAL', rangeId:lv.rangeId||null, bb:bb, eff:eff };
}

/* ============ 2. 干员：加入信赖加成，技能挂 eff ============ */
const ct=load('excel__character_table.json')||{};
const ops=[];
for(const [id,c] of Object.entries(ct)){
  if(!c||!c.phases) continue;
  const rar=RAR[c.rarity]||0; if(!rar) continue;
  const maxP=c.phases[c.phases.length-1];
  const kf=(maxP.attributesKeyFrames||[]);
  const a=(kf[kf.length-1]&&kf[kf.length-1].data)||{};
  const p0=((c.phases[0].attributesKeyFrames||[])[0]||{}).data||{};
  const fav=(c.favorKeyFrames||[]).slice(-1)[0];
  const fb=(fav&&fav.data)||{};
  ops.push({ id, name:c.name, rar, cls:PROF[c.profession]||c.profession, sub:c.subProfessionId, pos:c.position,
    atkInt:a.baseAttackTime, hp:a.maxHp, atk:a.atk, def:a.def, res:a.magicResistance,
    trustAtk:fb.atk||0, trustHp:fb.maxHp||0, trustDef:fb.def||0,
    cost:a.cost||p0.cost||0, costE0:p0.cost||0, block:a.blockCnt, redeploy:a.respawnTime||70,
    rangeId:maxP.rangeId, trait:clean((c.trait&&c.trait.candidates&&c.trait.candidates[0]&&c.trait.candidates[0].description)||''),
    skills:(c.skills||[]).map((sk,i)=>({ sid:sk.skillId, idx:i+1,
      unlock:((sk.levelUpCostCond||[])[0]||{}).unlockCond ? (((sk.levelUpCostCond||[])[0].unlockCond.phase)||'') : '' })).filter(s=>skills[s.sid]),
    talents:(c.talents||[]).map(t=>{ const cand=(t.candidates||[]).filter(x=>!x.isHideTalent).slice(-1)[0]||(t.candidates||[]).slice(-1)[0]||{};
      return { name:clean(cand.name), desc:clean(cand.description), bb:(cand.blackboard||[]).map(x=>x.key+'='+x.value) }; }).filter(t=>t.name||t.desc)
  });
}
const playable=ops.filter(o=>!o.id.startsWith('token_')&&!o.id.startsWith('trap_')&&o.rar>=1&&o.hp>0&&o.atk>0);

/* ============ 3. 敌人：按 level 变体 + 覆盖数据 ============ */
const ed=load('levels__enemydata__enemy_database.json');
/* 官方图鉴名：enemy_database 里有 196 条 d.name 直接就是 id（例 enemy_1000_gopro），
   必须用 excel__enemy_handbook_table.enemyData[id].name 兜底，否则界面显示占位串。
   （已用 构建/fix_enemy_names.js 对现有产物做过同样修补） */
const hbTbl=(load('excel__enemy_handbook_table.json'))||{};
const HB=(hbTbl&&hbTbl.enemyData)||{};
const enemies={};
if(ed&&Array.isArray(ed.enemies)){
  const m=o=>o? (o.m_defined? o.m_value : (o.m_value||null)) : null;
  for(const rec of ed.enemies){
    const arr=rec.Value||[];
    enemies[rec.Key]=arr.map(lv=>{
      const d=lv.enemyData||{}, at=d.attributes||{};
      const dn=m(d.name);
      const nmZh=(HB[rec.Key]&&HB[rec.Key].name)||(dn&&dn!==rec.Key?dn:'')||rec.Key;
      return { level:lv.level, name:clean(nmZh), hp:m(at.maxHp)||0, atk:m(at.atk)||0, def:m(at.def)||0,
        res:m(at.magicResistance)||0, spd:m(at.moveSpeed)||1, atkInt:m(at.baseAttackTime)||1,
        weight:m(at.weight)||0, block:m(at.blockCnt)||0, rangeId:d.rangeId||null,
        desc:clean(m(d.description)||''),
        skills:(d.skills||[]).map(s=>({prefab:s.prefabKey, cd:s.cooldown||0, init:s.initCooldown||0,
          bb:(s.blackboard||[]).map(x=>x.key+'='+x.value).join(',')})) };
    });
  }
}

/* ============ 4. 关卡：真实时间轴 + 官方逐类数量校准 + 血量覆盖 ============ */
const stageInfo=JSON.parse(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/stage_info.json','utf8'));
const stageDir='./stages';
const official={};   // 关卡id -> { roster:[{name,count,hp}], total }
if(fs.existsSync(stageDir)){
  for(const f of fs.readdirSync(stageDir)){
    const t=fs.readFileSync(path.join(stageDir,f),'utf8');
    const lid=(t.match(/\|关卡id=([^\n|]+)/)||[])[1]; if(!lid) continue;
    const roster=[]; const re=/\|敌人(\d+)=([^\n|]+)/g; let mm;
    const counts={}, hps={};
    [...t.matchAll(/\|敌人(\d+)数量=(\d+)/g)].forEach(x=>{ counts[x[1]]=+x[2]; });
    [...t.matchAll(/\|敌人(\d+)生命值=(\d+)/g)].forEach(x=>{ hps[x[1]]=+x[2]; });
    while((mm=re.exec(t))){ const n=mm[1]; const name=mm[2].trim(); if(!name) continue;
      roster.push({ name, count:counts[n]||0, hp:hps[n]||0 }); }
    if(roster.length) official[lid.replace(/\/.*/,'')]={ roster, total:roster.reduce((a,r)=>a+r.count,0) };
  }
}
const nameToId={}; Object.keys(enemies).forEach(k=>{ const e0=enemies[k][0]; if(e0) nameToId[e0.name]=nameToId[e0.name]||k; });
const levels=[];
for(const f of fs.readdirSync(GDREF).filter(x=>x.startsWith('levels__'))){
  let j; try{ j=JSON.parse(fs.readFileSync(path.join(GDREF,f),'utf8')); }catch(e){ continue; }
  if(!j.mapData) continue;
  const md=j.mapData, tiles=md.tiles;
  const grid=md.map.map(row=>row.map(i=>{ const t=tiles[i]||{}; return [ (t.tileKey||'').replace('tile_',''), t.heightType==='HIGHLAND'?1:0,
    t.buildableType==='NONE'?0:(t.buildableType==='ALL'?3:(t.buildableType==='MELEE'?1:2)), t.passableMask==='FLY_ONLY'?0:1 ]; }));
  const routes=(j.routes||[]).map(rt=>{ const pts=[]; const push=p=>{ if(p&&typeof p.row==='number') pts.push([p.col,p.row]); };
    push(rt.startPosition); (rt.checkpoints||[]).forEach(c=>{ if(c&&c.position&&(c.position.row!==0||c.position.col!==0)) push(c.position); }); push(rt.endPosition); return { pts }; });
  let spawns=[]; let t0=0;
  (j.waves||[]).forEach((w,wi)=>{
    let maxEnd=0;
    (w.fragments||[]).forEach(fr=>{
      const acts=(fr.actions||[]).filter(a=>a.actionType==='SPAWN'&&a.key&&!a.key.startsWith('trap_')&&!a.key.startsWith('token_'));
      const solo=[], packs={};
      acts.forEach(a=>{ const k=a.randomSpawnGroupPackKey; if(k){ (packs[k]=packs[k]||[]).push(a); } else solo.push(a); });
      const chosen=solo.slice();
      const keys=Object.keys(packs);
      if(keys.length){
        // 官方机制：每波按“包权重”随机选 1 个包，整包出怪（同包动作不是互斥）
        const wsum=k=>packs[k].reduce((t,a)=>t+Math.max(1, Number(a.weight)||1),0);
        const tot=keys.reduce((s2,k)=>s2+wsum(k),0);
        let r=Math.random()*tot, pick=keys[0];
        for(const k of keys){ r-=wsum(k); if(r<=0){ pick=k; break; } }
        chosen.push.apply(chosen, packs[pick]);
      }
      chosen.forEach(a=>{
        const n=a.count||1, iv=a.interval||1, pre=(a.preDelay||0);
        const start=t0+(w.preDelay||0)+(fr.preDelay||0)+pre;
        maxEnd=Math.max(maxEnd,(w.preDelay||0)+(fr.preDelay||0)+pre+Math.max(0,n-1)*iv);
        spawns.push({ w:wi, t:+start.toFixed(2), id:a.key, n, iv, ri:a.routeIndex||0 });
      });
    });
    t0 += maxEnd + (w.postDelay||0) + 0.6;
  });
  spawns.sort((a,b2)=>a.t-b2.t);
  const id=f.replace('levels__activities__','').replace('__','/').replace('level_','').replace('.json','').split('/').pop();
  const off=official[id];
  // 敌人等级变体：取该关卡 dbRefs 中引用的 level
  const refLevel={}; (j.enemyDbRefs||[]).forEach(r=>{ refLevel[r.id]=r.level||0; });
  let rosterUsed=null;
  if(off && off.roster.length) rosterUsed=null;   // 保留 PRTS 名单供参考，但不再用于校准数量
  const totalNow=spawns.reduce((a,s2)=>a+s2.n,0);
  levels.push({ id, officialTotal: null, runTotal: spawns.reduce((a,s2)=>a+s2.n,0), officialRoster: off? off.roster:null,
    refLevel, options:j.options, w:md.map[0].length, h:md.map.length, grid, routes, spawns });
}
levels.sort((a,b)=>a.id.localeCompare(b.id));
fs.writeFileSync(path.join(OUT,'ops.js'), 'window.GD_OPS='+JSON.stringify(playable)+';\n');
fs.writeFileSync(path.join(OUT,'skills.js'), 'window.GD_SKILLS='+JSON.stringify(skills)+';\n');
fs.writeFileSync(path.join(OUT,'enemies.js'), 'window.GD_ENEMIES='+JSON.stringify(enemies)+';\n');
fs.writeFileSync(path.join(OUT,'levels.js'), 'window.GD_LEVELS='+JSON.stringify(levels)+';\n');
const L=levels.find(l=>l.id==='act2multi_01');
let sum=0; L.spawns.forEach(s=>sum+=s.n);
console.log('BUILD2 干员'+playable.length+' 技能'+Object.keys(skills).length+' 敌人'+Object.keys(enemies).length+' 关卡'+levels.length);
console.log('IG-1: 官方'+(L.officialTotal||'-')+' → 校准后'+sum+' 事件'+L.spawns.length+'（血量覆盖字段已废弃，构建器不再输出）');
console.log('大小KB:', ['ops','skills','enemies','levels'].map(n=>n+':'+((fs.statSync(path.join(OUT,n+'.js')).size/1024)|0)).join(' '));
