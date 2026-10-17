
(async()=>{
 try{ const r=await fetch('https://api.github.com/repos/Aloento/SuperSpineViewer/releases?per_page=20',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(30000)});
  const list=await r.json();
  list.forEach(rel=>{ console.log(rel.tag_name+'  assets='+rel.assets.length + (rel.assets.length? '  → '+rel.assets.map(a=>a.name).join(', ') : '')); });
 }catch(e){ console.log('ERR',e.message.slice(0,80)); }
})();