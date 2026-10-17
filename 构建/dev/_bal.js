
function mkEl(){ const e={ style:{}, classList:{_s:new Set(),add(c){this._s.add(c)},remove(c){this._s.delete(c)},toggle(c,f){f?this._s.add(c):this._s.delete(c)},contains(c){return this._s.has(c)}}, dataset:{}, children:[], childElementCount:0, innerHTML:'', textContent:'', value:'', title:'', className:'', width:1600, height:900, appendChild(c){this.children.push(c);return c}, insertAdjacentHTML(){}, remove(){}, querySelector(){return mkEl()}, querySelectorAll(){return []}, addEventListener(){}, getBoundingClientRect(){return{left:0,top:0,width:1600,height:900}}, getContext(){return new Proxy({},{get:(t,k)=>k==='canvas'?{}:(()=>({addColorStop(){}}))})}, setSelectionRange(){}, focus(){} }; return e; }
const reg={}; global.document={querySelector(s){if(!reg[s])reg[s]=mkEl();return reg[s]},querySelectorAll(){return[]},createElement(){return mkEl()},addEventListener(){},body:mkEl()};
global.window=global; global.Image=class{constructor(){this._ok=false}}; global.localStorage={_d:{},getItem(){return null},setItem(){}}; global.navigator={};
global.location={hostname:'x',port:'1'}; global.performance={now:()=>Date.now()}; global.addEventListener=()=>{};
global.requestAnimationFrame=()=>0; global.setInterval=()=>0; global.setTimeout=(f,t)=>0; global.clearTimeout=()=>{}; global.clearInterval=()=>{}; global.WebSocket=class{send(){}};
require('./data.js'); ['ops','skills','ranges','enemies','levels'].forEach(n=>require('./gd/'+n+'.js'));
require('./js/engine.js'); require('./js/render.js'); require('./js/net.js'); require('./js/ui.js'); global.__boot();
const AK=global.AKBattle, UI=global.UI, D=global.CR_DATA;

function autoDeploy(b, side){ /* side-aware */
  const occ = () => b.p.A.ops.concat(b.p.B.ops);
  const p = b.p[side];
  let any = false;
  // 按“能负担 + 攻击力高”排序，逐个尝试最优空位
  const ready = b.slots[side].filter(s => s.ready && !s._u);
  ready.sort((x,y) => (y.pos==='MELEE'?1:0) - (x.pos==='MELEE'?1:0) || y.atk - x.atk);
  for (const sl of ready) {
    if (p.cost < sl.cost) continue;
    if (p.ops.length >= p.limit) break;
    const prefA = b.p.A.life <= b.p.B.life;
    const pkey = sl.pos === 'MELEE' ? (prefA ? 'meleeA' : 'meleeB') : (prefA ? 'rangedA' : 'rangedB');
    const poolA = b.botSpots[pkey] || [];
    const pool2 = (poolA.length ? poolA : (sl.pos === 'MELEE' ? (b.botSpots.meleeMix||b.botSpots.melee) : (b.botSpots.rangedMix||b.botSpots.ranged)));
    let placed = false;
    for (const sp of pool2) {
      if (occ().some(o => o.x === sp.x && o.y === sp.y)) continue;
      if (b.deploy(side, sl, sp.x, sp.y, sp.f).ok) { sl._u = true; placed = true; any = true; break; }
    }
    if (placed && p.ops.length >= p.limit) break;
  }
  return any;
}
const cases = ['IG-1','IG-4','IG-7','IG-12'];
for (const name of cases) {
  const st = D.stages.novice.find(s=>s.id===name);
  UI.startBattle({ stage: st, diff:'novice' });
  const b = UI.battle;
  b.slots.A.forEach(s=>{ s._u=false; }); b.slots.B.forEach(s=>{ s._u=false; });
  for (let i=0;i<1200 && !b.over;i++){
    if (i % 10 === 0) { autoDeploy(b,'A'); autoDeploy(b,'B'); }
    b.tick(1);
    b.p.A.ops.concat(b.p.B.ops).forEach(o=>{ if(o.skill && o.sp>=o.skill.spCost && o.skillActive<=0 && o.skill.trig!=='MANUAL') b.castSkill(o); });
  }
  const g = b.goals2[b.phase-1] || {label:'-',target:'-'};
  console.log(name+' ['+b.levelId+'] 出怪'+b.totalEnemies);
  console.log('  ' + (b.win?'✅胜利':'❌失败') + '  用时'+Math.floor(b.time)+'s  阶段'+b.phase+' 完成['+b.phaseDone+']');
  console.log('  击杀 '+b.stats.kills+'  进度 '+Math.floor(b.progress)+'/'+g.target+'  目标单位 '+b.leadersKilled);
  console.log('  我方 '+b.p.A.ops.length+'/'+b.p.A.limit+'  协作者 '+b.p.B.ops.length+'/'+b.p.B.limit+'  生命 A'+b.p.A.life+' B'+b.p.B.life+'/'+b.p.A.maxLife+'  时限'+b.phaseLimit+'s');
  console.log('');
}
