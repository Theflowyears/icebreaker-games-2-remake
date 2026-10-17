
const fs=require('fs'),path=require('path');
const all=JSON.parse(fs.readFileSync('./enemy_used2.json','utf8'));
const outDir='F:/DSHtemporary/促融共竞复刻/游戏/assets/enemies';
const UA={'User-Agent':'Mozilla/5.0'};
(async()=>{
  const uniq=[...new Map(all.map(u=>[u.name,u])).values()];
  const info={};
  const titles=uniq.map(u=>'File:头像_敌人_'+u.name+'.png');
  for(let i=0;i<titles.length;i+=40){
    const chunk=titles.slice(i,i+40).join('|');
    try{ const r=await fetch('https://prts.wiki/api.php?action=query&titles='+encodeURIComponent(chunk)+'&prop=imageinfo&iiprop=url&format=json&redirects=1',{headers:UA,signal:AbortSignal.timeout(40000)});
      const d=await r.json();
      for(const p of Object.values((d.query&&d.query.pages)||{})){ if(p.imageinfo&&p.imageinfo[0]) info[p.title.replace(/^文件:/,'').replace(/ /g,'_')]=p.imageinfo[0].url; }
    }catch(e){}
    await new Promise(s=>setTimeout(s,200));
  }
  console.log('resolved',Object.keys(info).length,'/',titles.length);
  const q=[]; let miss=[];
  for(const u of uniq){ const key=('头像_敌人_'+u.name+'.png').replace(/ /g,'_');
    const dest=path.join(outDir,u.name.replace(/[\\/:*?"<>|]/g,'_')+'.png');
    if(fs.existsSync(dest)&&fs.statSync(dest).size>200) continue;
    if(info[key]) q.push([info[key],dest]); else miss.push(u.name); }
  console.log('待下载',q.length,'无资源',miss.length, miss.slice(0,20).join(','));
  let done=0,fail=0;
  async function w(){ while(q.length){ const [url,dest]=q.shift();
    try{ const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(40000)}); if(!r.ok)throw 0;
      fs.writeFileSync(dest,Buffer.from(await r.arrayBuffer())); done++; }catch(e){fail++;} } }
  await Promise.all([w(),w(),w(),w(),w(),w()]);
  console.log('ENEMY ART2 DONE ok',done,'fail',fail);
})();