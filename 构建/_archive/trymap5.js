
(async()=>{
 const ids=["act2multi_01","act2multi01","act2multi-01","act2multiple_01","act2multi_1","multi_01","act2multi_rm01","act2multi_ex01"];
 for(const id of ids){
  for(const pre of ["","main_"]){
   const u='https://torappu.prts.wiki/assets/map_preview/'+pre+id+'.png';
   try{ const r=await fetch(u,{method:'HEAD',headers:{'User-Agent':'Mozilla/5.0','Referer':'https://prts.wiki/'},signal:AbortSignal.timeout(12000)});
    if(r.status===200) console.log('FOUND',u); }catch(e){}
  }
 }
 console.log('done');
})();