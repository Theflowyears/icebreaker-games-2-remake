
const fs=require('fs'),path=require('path');
const used=JSON.parse(fs.readFileSync('./enemy_used.json','utf8'));
const outDir='F:/DSHtemporary/促融共竞复刻/游戏/assets/enemies'; if(!fs.existsSync(outDir)) fs.mkdirSync(outDir,{recursive:true});
const UA={'User-Agent':'Mozilla/5.0'};
const uniq=[...new Map(used.map(u=>[u.name,u])).values()];
(async()=>{
  // 1) 批量解析 File:头像_敌人_{name}.png
  const titles=uniq.map(u=>'File:头像_敌人_'+u.name.replace(/[\r\n]/g,'')+'.png');
  const info={};
  for(let i=0;i<titles.length;i+=40){
    const chunk=titles.slice(i,i+40).join('|');
    try{ const r=await fetch('https://prts.wiki/api.php?action=query&titles='+encodeURIComponent(chunk)+'&prop=imageinfo&iiprop=url&format=json&redirects=1',{headers:UA,signal:AbortSignal.timeout(40000)});
      const d=await r.json();
      for(const p of Object.values((d.query&&d.query.pages)||{})){ if(p.imageinfo&&p.imageinfo[0]){ const key=p.title.replace(/^文件:/,'').replace(/ /g,'_'); info[key]=p.imageinfo[0].url; } }
    }catch(e){ console.log('resolve fail',i); }
    await new Promise(s=>setTimeout(s,200));
  }
  console.log('resolved',Object.keys(info).length,'/',titles.length);
  const q=[]; let miss=0;
  for(const u of uniq){ const t=('头像_敌人_'+u.name+'.png').replace(/ /g,'_'); if(info[t]) q.push([info[t], path.join(outDir, u.name.replace(/[\\/:*?"<>|]/g,'_')+'.png'), u.name]); else miss++; }
  let done=0,fail=0;
  async function w(){ while(q.length){ const [url,dest]=q.shift();
    if(fs.existsSync(dest)&&fs.statSync(dest).size>200){done++;continue;}
    try{ const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(40000)}); if(!r.ok)throw 0;
      fs.writeFileSync(dest,Buffer.from(await r.arrayBuffer())); done++; }catch(e){fail++;} } }
  await Promise.all([w(),w(),w(),w(),w(),w()]);
  console.log('ENEMY ART DONE ok',done,'fail',fail,'missing',miss);
})();