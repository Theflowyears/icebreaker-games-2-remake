
(async()=>{
 const repos=['aelurum/AssetStudioMod','Aloento/SuperSpineViewer'];
 for(const repo of repos){
  try{ const r=await fetch('https://api.github.com/repos/'+repo+'/releases/latest',{headers:{'User-Agent':'Mozilla/5.0','Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(30000)});
   if(!r.ok){ console.log(repo, r.status); continue; }
   const j=await r.json();
   console.log('=== '+repo+'  tag='+j.tag_name+'  assets='+j.assets.length);
   j.assets.slice(0,14).forEach(a=>console.log('   '+(a.name)+'  '+(a.size/1048576).toFixed(1)+'MB  '+a.browser_download_url));
  }catch(e){ console.log(repo,'ERR',e.message.slice(0,60)); }
 }
})();