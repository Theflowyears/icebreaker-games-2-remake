const fs=require('fs'), path=require('path');
const IDX='F:/DSHtemporary/促融共竞复刻/素材工程/spine/models_data.json';
const OUT='F:/DSHtemporary/促融共竞复刻/游戏/assets/chibi';
const BASE='https://ghproxy.net/https://raw.githubusercontent.com/isHarryh/Ark-Models/main/';
const j=JSON.parse(fs.readFileSync(IDX,'utf8'));
const data=j.data, dirMap=j.storageDirectory;
global.window=global;
new Function(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/游戏/gd/enemies.js','utf8'))();
const used=new Set(Object.keys(global.GD_ENEMIES));
console.log('本作敌人表条数: '+used.size);
let opHit=0, enHit=0;
const jobs=[];
Object.keys(data).forEach(key=>{
  const m=data[key];
  if(m.type==='Operator'){
    if(typeof m.assetId !== 'string') return;
    if(m.style!=='BuildingDefault') return;
    opHit++;
    jobs.push({ gid:m.assetId.replace(/^build_/,''), dir:dirMap.Operator, key, al:m.assetList });
  } else if(m.type==='Enemy'){
    if(typeof m.assetId !== 'string') return;
    if(!used.has(m.assetId)) return;
    enHit++;
    jobs.push({ gid:m.assetId, dir:dirMap.Enemy, key, al:m.assetList });
  }
});
console.log('干员默认皮: '+opHit+'  命中敌人: '+enHit+'  合计模型: '+jobs.length);
const tasks=[];
jobs.forEach(jb=>{
  const gid = String(jb.gid);
  const dir = String(jb.dir), key = String(jb.key);
  ['.skel','.atlas','.png'].forEach(ext=>{
    let fn = jb.al[ext];
    if(Array.isArray(fn)) fn = fn[0];
    if(typeof fn !== 'string' || !fn) return;
    tasks.push({ url: BASE+dir+'/'+key+'/'+encodeURIComponent(fn), dest: path.join(OUT, gid, fn) });
  });
});
console.log('文件数: '+tasks.length);
let done=0, skip=0, fail=0, bytes=0;
async function worker(){
  while(tasks.length){
    const t=tasks.shift();
    if(fs.existsSync(t.dest) && fs.statSync(t.dest).size>200){ skip++; done++; continue; }
    let ok=false;
    for(let a=0;a<3 && !ok;a++){
      try{ const r=await fetch(t.url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(120000)});
        if(!r.ok){ if(r.status===404) break; await new Promise(s=>setTimeout(s,1500)); continue; }
        const b=Buffer.from(await r.arrayBuffer());
        fs.mkdirSync(path.dirname(t.dest),{recursive:true});
        fs.writeFileSync(t.dest,b); bytes+=b.length; ok=true;
      }catch(e){ await new Promise(s=>setTimeout(s,2000)); }
    }
    if(!ok) fail++;
    done++;
    if(done%150===0) console.log('  '+done+'/'+(done+tasks.length)+'  失败'+fail+'  '+(bytes/1048576).toFixed(1)+'MB');
  }
}
(async()=>{
  await Promise.all([worker(),worker(),worker(),worker(),worker(),worker()]);
  console.log('CHIBI DONE 完成'+done+' 跳过'+skip+' 失败'+fail+' 共'+(bytes/1048576).toFixed(1)+'MB');
})();