
const fs=require('fs'), path=require('path');
const names=JSON.parse(fs.readFileSync('./op_names.json','utf8'));
const outDir='F:/DSHtemporary/促融共竞复刻/游戏/assets/ops';
const UA={'User-Agent':'Mozilla/5.0'};
async function j(u){ const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(40000)}); return r.json(); }
(async()=>{
  // build candidate list with space-separated naming + fallbacks
  const want=new Set(); const chains={};
  for(const n of names){
    const c=['头像 '+n+'.png','头像_'+n+'.png','头像 '+n+' 2.png','立绘 '+n+' 1.png'];
    chains[n]=c; c.forEach(x=>want.add(x));
  }
  const info={};
  const arr=[...want];
  for(let i=0;i<arr.length;i+=40){
    const chunk=arr.slice(i,i+40).map(t=>'File:'+t).join('|');
    try{ const d=await j('https://prts.wiki/api.php?action=query&titles='+encodeURIComponent(chunk)+'&prop=imageinfo&iiprop=url&format=json&redirects=1');
      for(const p of Object.values(d.query?.pages||{})){ if(p.imageinfo){ info[p.title.replace(/^文件:/,'')]=p.imageinfo[0].url; } } }catch(e){ console.log('chunk fail',i,e.message); }
    await new Promise(r=>setTimeout(r,150));
    if(i%800===0)console.log('resolve',i,'/',arr.length);
  }
  let done=0,fail=0,got=0;
  async function get(url,dest){ if(fs.existsSync(dest)&&fs.statSync(dest).size>100)return true; try{ const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(60000)}); if(!r.ok)throw 0; fs.writeFileSync(dest,Buffer.from(await r.arrayBuffer())); return true;}catch(e){return false;} }
  const q=[];
  for(const n of names){ const safe=n.replace(/[\\/:*?"<>|]/g,'_');
    for(const t of chains[n]){ if(info[t]){ q.push([info[t], path.join(outDir,safe+'_icon.png'), n]); break; } } }
  console.log('icons to download:', q.length);
  async function worker(){ while(q.length){ const [u,d,n]=q.shift(); const ok=await get(u,d); if(ok)done++; else {fail++; console.log('fail',n);} } }
  await Promise.all([worker(),worker(),worker(),worker(),worker(),worker()]);
  console.log('ICONS DONE ok',done,'fail',fail);
})();
