
function mkEl(){ const e={ style:{}, classList:{_s:new Set(),add(){},remove(){},toggle(){},contains(){return false}}, dataset:{}, children:[], innerHTML:'', textContent:'', value:'', title:'', className:'', width:1600, height:900, appendChild(c){this.children.push(c);return c}, insertAdjacentHTML(){}, remove(){}, querySelector(){return mkEl()}, querySelectorAll(){return []}, addEventListener(){}, getBoundingClientRect(){return{left:0,top:0,width:1600,height:900}}, getContext(){return new Proxy({},{get:(t,k)=>k==='canvas'?{}:(()=>({addColorStop(){}}))})} }; return e; }
const reg={}; global.document={querySelector(s){if(!reg[s])reg[s]=mkEl();return reg[s]},querySelectorAll(){return[]},createElement(){return mkEl()},addEventListener(){},body:mkEl()};
global.window=global; global.Image=class{}; global.localStorage={getItem(){return null},setItem(){}}; global.navigator={};
global.location={hostname:'x',port:'1'}; global.performance={now:()=>Date.now()}; global.addEventListener=()=>{};
global.requestAnimationFrame=()=>0; global.setInterval=()=>0; global.setTimeout=()=>0; global.clearTimeout=()=>{}; global.clearInterval=()=>{}; global.WebSocket=class{send(){}};
require('../../data.js'); ['ops','skills','ranges','enemies','levels'].forEach(n=>require('../../gd/'+n+'.js'));
require('../../js/engine.js'); require('../../js/render.js'); require('../../js/net.js'); require('../../js/ui.js'); global.__boot();
const AK=global.AKBattle, UI=global.UI, D=global.CR_DATA;
const name = process.argv[2]||'IG-1';
const st = D.stages.novice.concat(D.stages.advanced,D.stages.expert).find(s=>s.id===name);
UI.startBattle({ stage: st, diff:'novice', seed: 222 });
const b = UI.battle;
b.onEvent = (ev) => { if (ev.type==='down') console.log('  >> 生命归零 side', ev.side, 't='+b.time.toFixed(0)); };
const _leak = b.leak.bind(b);
b.leak = (e) => { if (!e.friendly && !e.neutral) console.log('  漏怪 t='+b.time.toFixed(0), e.name, 'side', e.side, 'pathEnd', JSON.stringify(e.path[e.path.length-1]), 'flying', !!e.flying); _leak(e); };
console.log('level', b.levelId, 'totalEnemies', b.totalEnemies, 'A limit', b.p.A.limit, 'initCost', b.options.initialCost);
let last=0;
for (let i=0;i<120 && !b.over;i++){
  b.tick(1);
  if (b.time-last>=3){ last=b.time; b.autoDeploy('A',3); b.autoDeploy('B',3); }
  if (i%20===19) console.log('t='+b.time.toFixed(0), 'kills',b.stats.kills, 'atkMelee',b.stats.melee,'atkRanged',b.stats.ranged,
     'Aops',b.p.A.ops.length,'Bops',b.p.B.ops.length,'Aops cost',Math.floor(b.p.A.cost),'life',b.p.A.life+'/'+b.p.B.life,'enemies',b.enemies.length);
}
console.log('--- 干员状态 ---');
for (const o of b.p.A.ops.concat(b.p.B.ops)) {
  console.log(o.side, o.name.padEnd(8), o.pos, 'at',o.x+','+o.y,'face',o.facing,'rng',o.rangeId,'hp',Math.round(o.hp)+'/'+o.maxHp,'atk',Math.round(o.atk),'skill',o.skill&&o.skill.name,'sp',Math.round(o.sp));
}
const RC = AK.rangeCells;
for (const o of b.p.A.ops.slice(0,3)) console.log('range', o.name, o.rangeId, JSON.stringify(RC(o.rangeId,o.facing)));
console.log('--- 敌人前5 ---');
b.enemies.slice(0,5).forEach(e=>console.log(' ', e.name, e.x.toFixed(1)+','+e.y.toFixed(1), 'hp',Math.round(e.hp),'spd',e.spd.toFixed(2),'flying',!!e.flying,'stat',!!e.stat,'side',e.side,'blocker',e.blocker?e.blocker.name:'-'));
