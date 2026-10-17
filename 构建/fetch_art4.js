
const fs=require('fs'),path=require('path');
const map={'森蚺':'立绘 森蚺 1.png','森西':'立绘 森西 1.png','莎草':'立绘 莎草 1.png','山':'立绘 山 1.png','珊比':'立绘 珊比 1.png','闪击':'立绘 闪击 1.png'};
const UA={'User-Agent':'Mozilla/5.0'};
(async()=>{
 const outDir='F:/DSHtemporary/促融共竞复刻/游戏/assets/ops';
 for(const [n,t] of Object.entries(map)){
   const safe=n.replace(/[\\/:*?"<>|]/g,'_');
   try{
     const r=await fetch('https://prts.wiki/api.php?action=query&titles='+encodeURIComponent('File:'+t)+'&prop=imageinfo&iiprop=url&format=json&redirects=1',{headers:UA});
     const d=await r.json();
     const p=Object.values(d.query.pages)[0];
     const url=p.imageinfo&&p.imageinfo[0].url;
     if(!url){console.log('NOURL',n,JSON.stringify(p).slice(0,120));continue;}
     const f=await fetch(url,{headers:UA,signal:AbortSignal.timeout(60000)});
     fs.writeFileSync(path.join(outDir,safe+'_art.png'),Buffer.from(await f.arrayBuffer()));
     console.log('OK',n,url.slice(-40));
   }catch(e){console.log('ERR',n,e.message);}
   await new Promise(r=>setTimeout(r,300));
 }
})();