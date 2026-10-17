
const fs=require('fs'),path=require('path');
const miss=['暮落(集成战略)','森蚺','森西','莎草','山','珊比','闪击'];
const UA={'User-Agent':'Mozilla/5.0'};
async function j(u){const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(40000)});return r.json();}
(async()=>{
 const outDir='F:/DSHtemporary/促融共竞复刻/游戏/assets/ops';
 for(const n of miss){
   const safe=n.replace(/[\\/:*?"<>|]/g,'_');
   try{
     const d=await j('https://prts.wiki/api.php?action=query&list=allimages&aiprefix='+encodeURIComponent('立绘 '+n)+'&aimlimit=8&prop=imageinfo&iiprop=url|size&format=json');
     const imgs=(d.query&&d.query.allimages)||[];
     let pick=imgs.find(x=>x.imageinfo&&x.imageinfo[0]&&/ 1\.png$/.test(x.title))||imgs.find(x=>x.imageinfo&&x.imageinfo[0]);
     if(pick){ const r=await fetch(pick.imageinfo[0].url,{headers:UA}); fs.writeFileSync(path.join(outDir,safe+'_art.png'),Buffer.from(await r.arrayBuffer())); console.log('OK',n,pick.title); }
     else console.log('NONE',n, JSON.stringify(imgs.map(x=>x.title)));
   }catch(e){console.log('ERR',n,e.message);}
   await new Promise(r=>setTimeout(r,300));
 }
})();