
const fs=require('fs'), cp=require('child_process'), path=require('path');
const B='F:/DSHtemporary/促融共竞复刻/构建/';
const GD=B+'gd/';
const STAGE=B+'_staged/';
const plan=JSON.parse(fs.readFileSync(B+'_plan.json','utf8'));
const todo=plan.filter(p=>p.st==='MISSING');
const BASE='https://cdn.jsdelivr.net/gh/Kengxxiao/ArknightsGameData@master/';
// route: act1multi act2multi (non-raft) + raft *_basic -> gd ; raftlevels/* and act2vmulti -> staged
function dest(p){
  if(p.path.includes('/act2vmulti/')) return STAGE+p.local;
  if(p.path.includes('/raftlevels/')) return STAGE+p.local;
  return GD+p.local;
}
const J=6;
let i=0, results=[];
function run(){
  return new Promise(resolve=>{
    let done=0;
    const next=()=>{
      if(i>=todo.length){ if(done>=todo.length) resolve(); return; }
      const t=todo[i++];
      const destFile=dest(t);
      const url=BASE+t.path;
      const args=['-sSL','--retry','3','--retry-delay','2','-m','300','-o',destFile,url];
      cp.execFile('curl.exe',args,{maxBuffer:1<<20},(err,so,se)=>{
        const ok = !err && fs.existsSync(destFile) && fs.statSync(destFile).size===t.size;
        results.push({local:t.local,dest:destFile,path:t.path,expect:t.size,actual:fs.existsSync(destFile)?fs.statSync(destFile).size:0,ok,err:err?String(err.message).slice(0,200):''});
        if(!ok) console.log('FAIL '+t.local+' expect='+t.size+' actual='+(fs.existsSync(destFile)?fs.statSync(destFile).size:0)+' '+(err?err.message:''));
        done++;
        if(done>=todo.length) resolve(); else next();
      });
    };
    for(let k=0;k<J;k++) next();
  });
}
run().then(()=>{
  const okc=results.filter(r=>r.ok).length;
  console.log('DOWNLOADED ok='+okc+' fail='+(results.length-okc)+' total='+results.length);
  fs.writeFileSync(B+'_dl_results.json', JSON.stringify(results,null,1));
  const bad=results.filter(r=>!r.ok);
  if(bad.length) { console.log('FAILED LIST:'); bad.forEach(b=>console.log('  '+b.local+' '+b.err)); }
});
