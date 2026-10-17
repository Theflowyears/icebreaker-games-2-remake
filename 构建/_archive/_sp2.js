
const https=require('https'), fs=require('fs');
function get(u){return new Promise(r=>{const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0'}},s=>{let d='';s.on('data',c=>d+=c);s.on('end',()=>r({code:s.statusCode,body:d}));});
 q.on('error',e=>r({code:0,body:String(e.message)}));q.setTimeout(25000,()=>{q.destroy();r({code:0,body:'timeout'});});});}
(async()=>{
  const B='https://ghproxy.net/https://raw.githubusercontent.com/sganggs/Stronghold-Protocol/master/';
  for(const f of ['README.md','index.html','package.json','src/main.js','src/game.js']){
    const r=await get(B+f);
    console.log(r.code, r.body.length, f);
    if(r.code===200) fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/构建/sp__'+f.split('/').pop(), r.body);
  }
})();
