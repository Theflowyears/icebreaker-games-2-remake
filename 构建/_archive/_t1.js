
const https=require('https');
function get(u){return new Promise(r=>{const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0','Referer':'https://prts.wiki/'}},s=>{let n=0;s.on('data',c=>n+=c.length);s.on('end',()=>r({code:s.statusCode,len:n,ct:s.headers['content-type']}));});q.on('error',e=>r({code:0,err:String(e.message)}));q.setTimeout(20000,()=>{q.destroy();r({code:0,err:'timeout'});});});}
(async()=>{
  const urls=[
   'https://torappu.prts.wiki/assets/map_preview/main_01-01.png',
   'https://torappu.prts.wiki/assets/map_preview/act2multi_01.png',
   'https://torappu.prts.wiki/assets/map_preview/act25side_01.png',
   'https://prts.wiki/w/%E4%BF%83%E8%9E%8D%E5%85%B1%E7%AB%9E/02'
  ];
  for(const u of urls){ const r=await get(u); console.log(r.code, r.len, r.ct||r.err||'', u.slice(0,72)); }
})();
