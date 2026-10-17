
const https=require('https');
function get(u){return new Promise(r=>{const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0'}},s=>{
  if(s.statusCode>=300&&s.statusCode<400&&s.headers.location){s.resume();return r(get(s.headers.location));}
  let d='';s.on('data',c=>d+=c);s.on('end',()=>r({code:s.statusCode,body:d}));});
  q.on('error',e=>r({code:0,body:String(e.message)}));q.setTimeout(25000,()=>{q.destroy();r({code:0,body:'timeout'});});});}
(async()=>{
  const bases=[
   'https://ghproxy.net/https://raw.githubusercontent.com/sganggs/Stronghold-Protocol/main/',
   'https://ghproxy.net/https://raw.githubusercontent.com/sganggs/Stronghold-Protocol/master/'
  ];
  for(const b of bases){
    for(const f of ['README.md','readme.md','index.html','package.json']){
      const r=await get(b+f);
      console.log(r.code, r.body.length, b.slice(-6), f);
      if(r.code===200){ fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/构建/sp_'+f.replace(/\//g,'_'), r.body); }
    }
  }
})();
