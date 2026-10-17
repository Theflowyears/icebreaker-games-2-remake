
const fs=require('fs'), cp=require('child_process');
const B='F:/DSHtemporary/促融共竞复刻/构建/';
const STAGE=B+'_staged/';
const prev=JSON.parse(fs.readFileSync(B+'_dl_results.json','utf8'));
const bad=prev.filter(x=>!x.ok);
// remove zero/partial files first
for(const b of bad){ try{ if(fs.existsSync(b.dest)) fs.unlinkSync(b.dest); }catch(e){} }
const SOURCES=[
  p=>'https://cdn.jsdelivr.net/gh/Kengxxiao/ArknightsGameData@master/'+p,
  p=>'https://fastly.jsdelivr.net/gh/Kengxxiao/ArknightsGameData@master/'+p,
  p=>'https://gcore.jsdelivr.net/gh/Kengxxiao/ArknightsGameData@master/'+p,
  p=>'https://testingcf.jsdelivr.net/gh/Kengxxiao/ArknightsGameData@master/'+p,
];
let i=0; const results=[];
function run(){
  return new Promise(resolve=>{
    let done=0;
    const next=()=>{
      if(i>=bad.length){ if(done>=bad.length) resolve(); return; }
      const t=bad[i++];
      const destFile=t.dest;
      const trySrc=(si)=>{
        if(si>=SOURCES.length){
          results.push({...t, ok:false, actual:0, src:'all'});
          console.log('FAIL '+t.local);
          done++; if(done>=bad.length) resolve(); else next(); return;
        }
        const url=SOURCES[si](t.path);
        cp.execFile('curl.exe',['-sSL','--retry','2','--retry-delay','3','-m','300','-o',destFile,url],{maxBuffer:1<<20},(err)=>{
          const sz=fs.existsSync(destFile)?fs.statSync(destFile).size:0;
          if(!err && sz===t.expect){ results.push({...t, ok:true, actual:sz, src:'s'+si}); console.log('OK '+t.local+' s'+si); done++; if(done>=bad.length) resolve(); else next(); }
          else { try{ if(fs.existsSync(destFile)) fs.unlinkSync(destFile); }catch(e){} setTimeout(()=>trySrc(si+1), 1500); }
        });
      };
      trySrc(0);
    };
    for(let k=0;k<3;k++) next();
  });
}
run().then(()=>{
  const okc=results.filter(r=>r.ok).length;
  console.log('RETRY ok='+okc+' fail='+(results.length-okc)+' of '+results.length);
  fs.writeFileSync(B+'_dl_retry.json', JSON.stringify(results,null,1));
  const still=results.filter(r=>!r.ok); if(still.length) still.forEach(s=>console.log('  STILL-BAD '+s.local));
});
