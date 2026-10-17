/* 补齐 Ark-Models 小人素材：索引里 .png 是**多页数组**，旧下载脚本只取了第 0 页，
   导致多页图集的第 2 页起全部缺失（图集能解析但贴图缺文件）。这里把缺的文件全补上。 */
const fs=require('fs'), path=require('path');
const IDX='F:/DSHtemporary/促融共竞复刻/素材工程/spine/models_data.json';
const OUT='F:/DSHtemporary/促融共竞复刻/游戏/assets/chibi';
const BASES=[
  'https://ghproxy.net/https://raw.githubusercontent.com/isHarryh/Ark-Models/main/',
  'https://gh-proxy.com/https://raw.githubusercontent.com/isHarryh/Ark-Models/main/',
  'https://raw.githubusercontent.com/isHarryh/Ark-Models/main/'
];
const j=JSON.parse(fs.readFileSync(IDX,'utf8'));
const data=j.data, dirMap=j.storageDirectory;
const tasks=[];
Object.keys(data).forEach(key=>{
  const m=data[key]; if(!m) return;
  let gid=null, dir=null;
  if(m.type==='Enemy' && typeof m.assetId==='string'){ gid=m.assetId; dir=dirMap.Enemy; }
  else if(m.type==='Operator' && m.style==='BuildingDefault' && typeof m.assetId==='string'){ gid=m.assetId.replace(/^build_/,''); dir=dirMap.Operator; }
  else return;
  const dstDir=path.join(OUT, gid);
  if(!fs.existsSync(dstDir)) return;          // 只补游戏里已经在用的模型
  const al=m.assetList||{};
  Object.keys(al).forEach(ext=>{
    let v=al[ext]; if(v==null) return;
    const list=Array.isArray(v)?v:[v];
    list.forEach(fn=>{
      if(typeof fn!=='string'||!fn) return;
      if(/,\s*/.test(fn)) { fn.split(',').forEach(f2=>{ const t=f2.trim(); if(t){ tasks.push({url:BASES[0]+dir+'/'+key+'/'+encodeURIComponent(t), dest:path.join(dstDir,t), rel:dir+'/'+key+'/'+t}); } }); return; }
      tasks.push({ url:BASES[0]+dir+'/'+key+'/'+encodeURIComponent(fn), dest:path.join(dstDir, fn), rel:dir+'/'+key+'/'+fn });
    });
  });
});
const need=tasks.filter(t=>{ try{ return !fs.existsSync(t.dest) || fs.statSync(t.dest).size<200; }catch(e){ return true; } });
console.log('模型文件共 '+tasks.length+' 个，缺 '+need.length+' 个，开始补');
let ok=0, fail=0, bytes=0;
async function get(u){
  for(const b of BASES){
    const url=u.replace(BASES[0], b);
    try{ const r=await fetch(url); if(r.ok){ const ab=Buffer.from(await r.arrayBuffer()); if(ab.length>200) return ab; } }catch(e){}
  }
  return null;
}
(async()=>{
  const queue=need.slice();
  async function worker(){
    while(queue.length){
      const t=queue.shift();
      const ab=await get(t.url);
      if(!ab){ fail++; console.log('  FAIL '+t.rel); continue; }
      fs.mkdirSync(path.dirname(t.dest), {recursive:true});
      fs.writeFileSync(t.dest, ab);
      ok++; bytes+=ab.length;
      if(ok<=20 || ok%25===0) console.log('  OK '+t.rel+'  '+(ab.length/1024).toFixed(0)+'KB');
    }
  }
  await Promise.all([worker(),worker(),worker(),worker()]);
  console.log('补全完成: OK='+ok+' FAIL='+fail+'  共 '+(bytes/1048576).toFixed(1)+'MB');
})();
