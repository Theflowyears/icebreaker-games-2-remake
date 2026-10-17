
(async()=>{
 const api=async(u)=>{ const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(30000)}); return r.ok? r.json(): null; };
 for(const d of ['models_enemies/10001_trslim','models/002_amiya']){
  const l=await api('https://api.github.com/repos/isHarryh/Ark-Models/contents/'+d+'?ref=main');
  console.log('=== '+d);
  if(l) l.forEach(x=>console.log('   '+x.name+'  '+(x.size/1024).toFixed(1)+'KB'));
 }
 // 敌人列表样本 + 找我们需要的几个
 const en=await api('https://api.github.com/repos/isHarryh/Ark-Models/contents/models_enemies?ref=main');
 if(en){
   const want=['1078_sotisc','1119_frostn','1064_lysmn','1007_slime_3','1120_vofwiz_2','1116_liprr'];
   want.forEach(w=>{ const hit=en.find(x=>x.name.includes(w)); console.log('  寻找 '+w+' → '+(hit? hit.name : '未找到')); });
 }
})();