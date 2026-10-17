
const fs=require('fs');
const j=JSON.parse(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/游戏/data/tile-atlas.json','utf8'));
for(const k of Object.keys(j.sources)){
  const s=j.sources[k];
  const p='F:/DSHtemporary/促融共竞复刻/游戏/'+s.path;
  let ok=false,sz=0;
  try{ sz=fs.statSync(p).size; ok=true; }catch(e){}
  console.log(k.padEnd(6), ok?'OK':'MISSING', String(sz).padStart(9), s.path, s.w+'x'+s.h);
}
