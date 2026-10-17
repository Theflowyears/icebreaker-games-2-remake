
(async()=>{
 const api=async(u)=>{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(30000)}); return r.ok? r.json(): null; };
 const list=await api('https://api.github.com/repos/isHarryh/Ark-Models/contents/models/002_amiya?ref=main');
 if(list) list.forEach(x=>console.log('  '+x.name+'  '+(x.size/1024).toFixed(1)+'KB  '+x.download_url));
 // 敌人模型目录
 const en=await api('https://api.github.com/repos/isHarryh/Ark-Models/contents/models_enemies?ref=main');
 if(en) console.log('敌人模型数: '+en.length+'  例: '+en.slice(0,10).map(x=>x.name).join('  '));
 const op=await api('https://api.github.com/repos/isHarryh/Ark-Models/contents/models?ref=main');
 if(op) console.log('干员模型数: '+op.length+'  例: '+op.slice(0,8).map(x=>x.name).join('  '));
})();