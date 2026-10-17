
function mkEl(){ const e={ style:{}, classList:{_s:new Set(),add(c){this._s.add(c)},remove(c){this._s.delete(c)},toggle(c,f){f?this._s.add(c):this._s.delete(c)},contains(c){return this._s.has(c)}}, dataset:{}, children:[], childElementCount:0, innerHTML:'', textContent:'', value:'', title:'', className:'', width:1600, height:900, appendChild(c){this.children.push(c);return c}, insertAdjacentHTML(){}, remove(){}, querySelector(){return mkEl()}, querySelectorAll(){return []}, addEventListener(){}, getBoundingClientRect(){return{left:0,top:0,width:1600,height:900}}, getContext(){return new Proxy({},{get:(t,k)=>k==='canvas'?{}:(()=>({addColorStop(){}}))})}, setSelectionRange(){}, focus(){} }; return e; }
const reg={}; global.document={querySelector(s){if(!reg[s])reg[s]=mkEl();return reg[s]},querySelectorAll(){return[]},createElement(){return mkEl()},addEventListener(){},body:mkEl()};
global.window=global; global.Image=class{}; global.localStorage={getItem(){return null},setItem(){}}; global.navigator={};
global.location={hostname:'x',port:'1'}; global.performance={now:()=>Date.now()}; global.addEventListener=()=>{};
global.requestAnimationFrame=()=>0; global.setInterval=()=>0; global.setTimeout=()=>0; global.clearTimeout=()=>{}; global.clearInterval=()=>{}; global.WebSocket=class{send(){}};
require('./data.js'); ['ops','skills','ranges','enemies','levels'].forEach(n=>require('./gd/'+n+'.js'));
require('./js/engine.js'); require('./js/render.js'); require('./js/net.js'); require('./js/ui.js'); global.__boot();
const AK=global.AKBattle, UI=global.UI, D=global.CR_DATA;

// 自动玩家：直接调用引擎内的威胁感知 AI
function autoPlay(b){ b.autoDeploy('A', 3); b.autoDeploy('B', 3);
  for (const k of ['A','B']) for (const o of b.p[k].ops) if (o.skill && o.sp>=o.skill.spCost && o.skillActive<=0) b.castSkill(o); }
const names = process.argv.slice(2);
const list = names.length ? names : D.stages.novice.map(s=>s.id).concat(D.stages.advanced.map(s=>s.id)).concat(D.stages.expert.map(s=>s.id));
const all = D.stages.novice.concat(D.stages.advanced, D.stages.expert);
let win=0, tot=0;
for (const name of list) {
  const st = all.find(s=>s.id===name); if(!st){ console.log(name,'无此关卡'); continue; }
  const row=[];
  for (const seed of [11,222,3333]) {
    UI.startBattle({ stage: st, diff:'novice', seed });
    const b = UI.battle;
    b.slots.A.forEach(s=>s._u=false); b.slots.B.forEach(s=>s._u=false);
    let last=0;
    for (let i=0;i<1200 && !b.over;i++){ b.tick(1); if (b.time-last>=4){ last=b.time; autoPlay(b); } }
    tot++; if (b.win) win++;
    row.push((b.win?'胜':'负')+Math.floor(b.time)+'s/杀'+b.stats.kills+'/命A'+b.p.A.life+'B'+b.p.B.life);
  }
  console.log(name.padEnd(8), row.join('  |  '));
}
console.log('\n== 总胜率 '+win+'/'+tot+' ==');
