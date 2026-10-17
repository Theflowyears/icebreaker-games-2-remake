
function mkEl(){ const e={ style:{}, classList:{_s:new Set(),add(){},remove(){},toggle(){},contains(){return false}}, dataset:{}, children:[], innerHTML:'', textContent:'', value:'', title:'', className:'', width:1600, height:900, appendChild(c){this.children.push(c);return c}, insertAdjacentHTML(){}, remove(){}, querySelector(){return mkEl()}, querySelectorAll(){return []}, addEventListener(){}, getBoundingClientRect(){return{left:0,top:0,width:1600,height:900}}, getContext(){return new Proxy({},{get:(t,k)=>k==='canvas'?{}:(()=>({addColorStop(){}}))})} }; return e; }
const reg={}; global.document={querySelector(s){if(!reg[s])reg[s]=mkEl();return reg[s]},querySelectorAll(){return[]},createElement(){return mkEl()},addEventListener(){},body:mkEl()};
global.window=global; global.Image=class{}; global.localStorage={getItem(){return null},setItem(){}}; global.navigator={};
global.location={hostname:'x',port:'1'}; global.performance={now:()=>Date.now()}; global.addEventListener=()=>{};
global.requestAnimationFrame=()=>0; global.setInterval=()=>0; global.setTimeout=()=>0; global.clearTimeout=()=>{}; global.clearInterval=()=>{}; global.WebSocket=class{send(){}};
require('./data.js'); ['ops','skills','ranges','enemies','levels'].forEach(n=>require('./gd/'+n+'.js'));
require('./js/engine.js'); require('./js/render.js'); require('./js/net.js'); require('./js/ui.js'); global.__boot();
const AK=global.AKBattle;
for (const id of process.argv.slice(2)) {
  const P = AK.prepareLevel(id);
  const bs = P.botSpots;
  const top = (a,n)=>a.slice().sort((x,y)=>y.s-x.s).slice(0,n).map(o=>o.x+','+o.y+'('+o.s+')').join(' ');
  console.log(id, 'melee',bs.melee.length,'ranged',bs.ranged.length,'| 近战前5:', top(bs.melee,5), '| 远程前5:', top(bs.ranged,5));
}
