
(async()=>{
 const api=async(u)=>{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(30000)}); return r.ok? r.json(): null; };
 const j=await api('https://api.github.com/repos/isHarryh/Ark-Models');
 if(j) console.log('size='+(j.size/1048576).toFixed(0)+'MB  default='+j.default_branch+'  stars='+j.stargazers_count);
 const br=j? j.default_branch:'main';
 const list=await api('https://api.github.com/repos/isHarryh/Ark-Models/contents/?ref='+br);
 if(list) console.log('顶层: '+list.map(x=>x.name+(x.type==='dir'?'/':' ('+(x.size/1024|0)+'KB)')).join('  '));
 // 深入一层
 if(list) for(const it of list.slice(0,6)){ if(it.type!=='dir') continue;
   const sub=await api('https://api.github.com/repos/isHarryh/Ark-Models/contents/'+encodeURIComponent(it.name)+'?ref='+br);
   if(sub) console.log('  '+it.name+'/ → '+sub.slice(0,12).map(x=>x.name+(x.type==='dir'?'/':'')).join('  '));
 }
})();