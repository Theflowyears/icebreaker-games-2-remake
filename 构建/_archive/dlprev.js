
const https=require('https'), fs=require('fs'), path=require('path');
const OUT='F:/DSHtemporary/促融共竞复刻/游戏/assets/maps';
fs.mkdirSync(OUT,{recursive:true});
const IDS=['act2multi_01','act2multi_02','act2multi_03','act2multi_rm01','act2multi_04','act2multi_05','act2multi_06','act2multi_rm02','act2multi_07','act2multi_08','act2multi_rm03','act2multi_09','act2multi_10','act2multi_rm04','act2multi_hard-01','act2multi_hard-02','act2multi_hard-03','act2multi_fortress-hard-01','act1multi_tr01','act1multi_tr03'];
function get(u, depth){ return new Promise(r=>{
  if (depth>5) return r(null);
  const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0','Referer':'https://prts.wiki/'}},s=>{
    if (s.statusCode>=300 && s.statusCode<400 && s.headers.location) { s.resume(); return r(get(s.headers.location, (depth||0)+1)); }
    if (s.statusCode!==200) { s.resume(); return r(null); }
    const chunks=[]; s.on('data',c=>chunks.push(c)); s.on('end',()=>r(Buffer.concat(chunks)));
  });
  q.on('error',()=>r(null)); q.setTimeout(25000,()=>{q.destroy();r(null);});
}); }
(async()=>{
  let ok=0, fail=[];
  for (const id of IDS) {
    const b = await get('https://torappu.prts.wiki/assets/map_preview/'+id+'.png',0);
    if (b && b.length>2000) { fs.writeFileSync(path.join(OUT,id+'.png'), b); ok++; }
    else fail.push(id);
  }
  console.log('OK '+ok+'  FAIL '+fail.length+(fail.length?('  '+fail.join(',')):''));
})();
