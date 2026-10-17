
// image downloader: for each operator json, resolve 立绘_{name} 1.png + 头像_{name}.png via API batch, then download to assets/ops
const fs=require('fs'), path=require('path');
const names=JSON.parse(fs.readFileSync('./op_names.json','utf8'));
const outDir='F:/DSHtemporary/促融共竞复刻/游戏/assets/ops'; if(!fs.existsSync(outDir)) fs.mkdirSync(outDir,{recursive:true});
const UA={'User-Agent':'Mozilla/5.0'};
async function j(url){ const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(30000)}); return r.json(); }
async function resolveImages(titles){ // titles without File: prefix
  const map={};
  for(let i=0;i<titles.length;i+=40){
    const chunk=titles.slice(i,i+40).map(t=>'File:'+t).join('|');
    const q='https://prts.wiki/api.php?action=query&titles='+encodeURIComponent(chunk)+'&prop=imageinfo&iiprop=url|size&format=json&redirects=1';
    try{ const d=await j(q);
      for(const p of Object.values(d.query?.pages||{})){ if(p.imageinfo){ const norm=p.title.replace(/^文件:/,''); map[norm]={url:p.imageinfo[0].url,width:p.imageinfo[0].width}; } }
    }catch(e){ console.log('resolve fail chunk', i, e.message); }
    await new Promise(r=>setTimeout(r,200));
  }
  return map;
}
(async()=>{
  // build candidate file titles per op (fallback chain)
  const want=new Set(); const chains={};
  for(const n of names){
    const c1=['立绘 '+n+' 1.png','立绘 '+n+' 2.png','立绘 '+n+'.png','立绘 '+n+' skin1.png'];
    const c2=['头像_'+n+'.png','头像_新约'+n+'.png','头像_'+n+'_PNG.png'];
    chains[n]={art:c1,icon:c2};
    c1.forEach(x=>want.add(x)); c2.forEach(x=>want.add(x));
  }
  console.log('resolving', want.size, 'file titles...');
  const info=await resolveImages([...want]);
  fs.writeFileSync('./img_map.json', JSON.stringify(info));
  // pick best per op
  const picks=[];
  for(const n of names){
    const a=chains[n].art.map(t=>info[t]?{t,...info[t]}:null).find(Boolean);
    const ic=chains[n].icon.map(t=>info[t]?{t,...info[t]}:null).find(Boolean);
    picks.push({n, art:a&&a.url, icon:ic&&ic.url});
  }
  fs.writeFileSync('./picks.json', JSON.stringify(picks,null,1));
  console.log('with art:', picks.filter(p=>p.art).length, 'with icon:', picks.filter(p=>p.icon).length);
  // download concurrently (6 workers), skip existing
  let done=0, fail=0;
  async function get(url, dest){ if(fs.existsSync(dest)&&fs.statSync(dest).size>100){done++;return;}
    try{ const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(60000)}); if(!r.ok)throw new Error('HTTP '+r.status);
      const b=Buffer.from(await r.arrayBuffer()); fs.writeFileSync(dest,b); done++; }
    catch(e){ fail++; if(fail<15)console.log('dl fail',dest,e.message); } }
  const q=[];
  for(const p of picks){ const safe=p.n.replace(/[\\/:*?"<>|]/g,'_');
    if(p.art) q.push([p.art, path.join(outDir, safe+'_art.png')]);
    if(p.icon) q.push([p.icon, path.join(outDir, safe+'_icon.png')]); }
  async function worker(){ while(q.length){ const [u,d]=q.shift(); await get(u,d); if((done+fail)%100===0) console.log('dl',done+fail,'/',q.length+done+fail);} }
  await Promise.all([worker(),worker(),worker(),worker(),worker(),worker()]);
  console.log('IMAGES DONE ok',done,'fail',fail);
})();
