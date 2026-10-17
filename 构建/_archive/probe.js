
(async()=>{
 const urls=[
  'https://ghproxy.net/https://api.github.com/repos/aelurum/AssetStudio/releases/latest',
  'https://ghproxy.net/https://github.com/aelurum/AssetStudio/releases/latest',
  'https://api.github.com/repos/aelurum/AssetStudio/releases/latest',
  'https://github.com/aelurum/AssetStudio/releases/latest'
 ];
 for(const u of urls){
  try{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},redirect:'manual',signal:AbortSignal.timeout(25000)});
   console.log(r.status, (r.headers.get('location')||'').slice(0,80), '|', u.slice(0,70));
  }catch(e){ console.log('ERR', e.message.slice(0,40), '|', u.slice(0,70)); }
 }
})();