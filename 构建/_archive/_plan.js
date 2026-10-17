
const fs=require('fs');
const B='F:/DSHtemporary/促融共竞复刻/构建/';
const GD=B+'gd/';
const local=fs.readdirSync(GD).filter(x=>x.startsWith('levels__'));
const localSize={}; local.forEach(f=>localSize[f]=fs.statSync(GD+f).size);

// remote inventory from contents API dumps
const inv=[]; // {rel, name, size, url path}
function addDir(dirRel, file){
  const j=JSON.parse(fs.readFileSync(B+file,'utf8'));
  for(const x of j){ if(x.type==='file' && x.name.endsWith('.json')) inv.push({path:dirRel+'/'+x.name, size:x.size}); }
}
addDir('zh_CN/gamedata/levels/activities/act2multi','_list_act2multi.json');
addDir('zh_CN/gamedata/levels/activities/act2multi/raftlevels','_list_x0.json');
addDir('zh_CN/gamedata/levels/activities/act2multi/raftlevels/hard','_list_raft_hard.json');
addDir('zh_CN/gamedata/levels/activities/act2multi/raftlevels/training','_list_raft_training.json');
addDir('zh_CN/gamedata/levels/activities/act1multi','_list_act1multi.json');
addDir('zh_CN/gamedata/levels/activities/act2vmulti','_list_vmulti.json');

function toLocal(p){
  let s=p.replace('zh_CN/gamedata/levels/','');
  s=s.replace(/\//g,'__');
  return 'levels__'+s;
}
console.log('REMOTE INVENTORY', inv.length);
let miss=0, ok=0, mismatch=0;
const plan=[];
for(const e of inv){
  const lf=toLocal(e.path);
  const ls=localSize[lf];
  let st;
  if(ls===undefined){ st='MISSING'; miss++; }
  else if(ls!==e.size){ st='SIZE-DIFF('+ls+' vs '+e.size+')'; mismatch++; }
  else { st='ok'; ok++; }
  plan.push({...e, local:lf, st});
  console.log([st.padEnd(28), String(e.size).padStart(8), lf].join(' '));
}
console.log('\nSUMMARY ok='+ok+' missing='+miss+' size-diff='+mismatch);
fs.writeFileSync(B+'_plan.json', JSON.stringify(plan,null,1));
