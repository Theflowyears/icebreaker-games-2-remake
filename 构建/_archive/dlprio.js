
const fs=require('fs'), path=require('path');
const IDX='F:/DSHtemporary/促融共竞复刻/素材工程/spine/models_data.json';
const OUT='F:/DSHtemporary/促融共竞复刻/游戏/assets/chibi';
const BASE='https://ghproxy.net/https://raw.githubusercontent.com/isHarryh/Ark-Models/main/';
const j=JSON.parse(fs.readFileSync(IDX,'utf8'));
const data=j.data, dirMap=j.storageDirectory;
// 优先：默认编队里常用的 6 星 + 本次用到的敌人
const prioOps=['103_angel','172_svrash','101_sora','202_demkni','181_flower','112_siege','4064_mlynar','263_skadi','171_silverash','010_chen','003_kalts','147_shining','179_night','230_siege'];
const byId={};
Object.keys(data).forEach(k=>{ const m=data[k]; if(m.type==='Operator'&&m.style==='BuildingDefault') byId['char_'+k.replace(/^(\d)/,'$1')]=m; });
const jobs=[];
Object.keys(data).forEach(key=>{
  const m=data[key]; if(!m||typeof m.assetId!=='string') return;
  let gid=null;
  if(m.type==='Operator'&&m.style==='BuildingDefault'){
    gid=m.assetId.replace(/^build_/,'');
    if(!prioOps.some(p=>gid.indexOf(p)>=0) && prioOps.length) return;
  } else if(m.type==='Enemy'){
    if(['enemy_1078_sotisc','enemy_1007_slime_3','enemy_1119_frostn','enemy_1116_liprr','enemy_1120_vofwiz_2','enemy_1004_mslime','enemy_1021_bslime'].indexOf(m.assetId)<0) return;
    gid=m.assetId;
  } else return;
  const dir=(m.type==='Operator')?dirMap.Operator:dirMap.Enemy;
  const al=m.assetList||{};
  ['\.skel','\.atlas','\.png'].forEach(()=>{});
  ['.skel','.atlas','.png'].forEach(ext=>{ let fn=al[ext]; if(Array.isArray(fn))fn=fn[0]; if(typeof fn!=='string'||!fn)return; jobs.push({ url:BASE+dir+'/'+key+'/'+encodeURIComponent(fn), dest:path.join(OUT,gid,fn) }); });
});
console.log('优先下载: '+jobs.length+' 个文件');
(async()=>{
 let ok=0,f=0;
 for(const t of jobs){
  if(fs.existsSync(t.dest)&&fs.statSync(t.dest).size>200){ ok++; continue; }
  try{ const r=await fetch(t.url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(60000)});
   if(!r.ok){ console.log('FAIL',t.url.split('/').pop(),r.status); f++; continue; }
   fs.mkdirSync(path.dirname(t.dest),{recursive:true});
   fs.writeFileSync(t.dest,Buffer.from(await r.arrayBuffer())); ok++;
  }catch(e){ f++; }
 }
 console.log('优先完成 ok'+ok+' fail'+f);
})();