
(async()=>{
 try{ const r=await fetch('https://api.github.com/repos/isHarryh/Ark-Unpacker/releases/latest',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(30000)});
  const j=await r.json();
  console.log('tag='+j.tag_name);
  j.assets.forEach(a=>console.log('  '+a.name+'  '+(a.size/1048576).toFixed(1)+'MB  '+a.browser_download_url));
 }catch(e){ console.log('ERR',e.message.slice(0,80)); }
})();