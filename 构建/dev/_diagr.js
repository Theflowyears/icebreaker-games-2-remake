
function mkEl(){ const e={ style:{}, classList:{_s:new Set(),add(){},remove(){},toggle(){},contains(){return false}}, dataset:{}, children:[], innerHTML:'', textContent:'', value:'', title:'', className:'', width:1600, height:900, appendChild(c){this.children.push(c);return c}, insertAdjacentHTML(){}, remove(){}, querySelector(){return mkEl()}, querySelectorAll(){return []}, addEventListener(){}, getBoundingClientRect(){return{left:0,top:0,width:1600,height:900}}, getContext(){return new Proxy({},{get:(t,k)=>k==='canvas'?{}:(()=>({addColorStop(){}}))})} }; return e; }
const reg={}; global.document={querySelector(s){if(!reg[s])reg[s]=mkEl();return reg[s]},querySelectorAll(){return[]},createElement(){return mkEl()},addEventListener(){},body:mkEl()};
global.window=global; global.Image=class{}; global.localStorage={getItem(){return null},setItem(){}}; global.navigator={};
global.location={hostname:'x',port:'1'}; global.performance={now:()=>Date.now()}; global.addEventListener=()=>{};
global.requestAnimationFrame=()=>0; global.setInterval=()=>0; global.setTimeout=()=>0; global.clearTimeout=()=>{}; global.clearInterval=()=>{}; global.WebSocket=class{send(){}};
require('./data.js'); ['ops','skills','ranges','enemies','levels'].forEach(n=>require('./gd/'+n+'.js'));
require('./js/engine.js'); require('./js/render.js'); require('./js/net.js'); require('./js/ui.js'); global.__boot();
const AK=global.AKBattle, D=global.CR_DATA;
const ids = process.argv.slice(2);
const all = D.stages.novice.concat(D.stages.advanced, D.stages.expert);
const map = {'IG-1':'act2multi_01','IG-2':'act2multi_02','IG-3':'act2multi_03','IG-4':'act2multi_rm01','IG-5':'act2multi_04','IG-6':'act2multi_05','IG-7':'act2multi_06','IG-8':'act2multi_rm02','IG-9':'act2multi_07','IG-10':'act2multi_08','IG-11':'act2multi_rm03','IG-12':'act2multi_09','IG-13':'act2multi_10','IG-14':'act2multi_rm04'};
const ex=['act2multi_01','act2multi_02','act2multi_03','act2multi_rm01','act2multi_04','act2multi_05','act2multi_06','act2multi_rm02','act2multi_07','act2multi_08','act2multi_rm03','act2multi_09','act2multi_10','act2multi_rm04'];
const lv = JSON.parse(require('fs').readFileSync('./gd/levels.json','utf8'));
for (const q of ids) {
  let id = map[q]; let m;
  if(!id && (m=q.match(/^IG-EX-(\d+)$/))) id = ex[+m[1]-1];
  if(!id && /^IG-S-(\d)$/.test(q)) id='act2multi_hard-0'+q.slice(-1);
  if(!id) continue;
  const L = lv.find(x=>x.id===id); if(!L){console.log(q,'缺数据');continue;}
  const P = AK.prepareLevel(id);
  const goals = P.goals;
  let short=[];
  P.routePaths.forEach((p,ri)=>{ if(!p) return;
    let len=0; for(let k=0;k<p.length-1;k++) len+=Math.hypot(p[k+1][0]-p[k][0], p[k+1][1]-p[k][1]);
    if (len < 3.5) short.push({ri, len:+len.toFixed(2), n:p.length, start:p[0], end:p[p.length-1], goal:P.routeGoal[ri]});
  });
  // 哪些短路线真的被出怪用到
  const used = new Set(L.spawns.map(s=>s.ri));
  const bad = short.filter(s=>used.has(s.ri));
  console.log('==',q,id,'goals',JSON.stringify(goals),'路线',P.routePaths.filter(Boolean).length,'短路线',short.length,'被使用',bad.length);
  bad.slice(0,6).forEach(s=>console.log('    ri'+s.ri,'len'+s.len,'pts'+s.n,'start',JSON.stringify(s.start),'end',JSON.stringify(s.end),'goal',s.goal));
}
