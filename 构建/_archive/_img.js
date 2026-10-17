
const https=require('https'), fs=require('fs');
function get(u){return new Promise(r=>{const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0'}},s=>{
 if(s.statusCode>=300&&s.statusCode<400&&s.headers.location){s.resume();return r(get(s.headers.location));}
 const ch=[];s.on('data',c=>ch.push(c));s.on('end',()=>r({code:s.statusCode,buf:Buffer.concat(ch)}));});
 q.on('error',()=>r({code:0}));q.setTimeout(30000,()=>{q.destroy();r({code:0});});});}
(async()=>{
  const B='https://ghproxy.net/https://raw.githubusercontent.com/sganggs/Stronghold-Protocol/master/';
  for(const f of ['docs/img/combat.jpg','docs/img/facing-wheel.jpg','docs/img/prep.jpg','docs/img/room.jpg']){
    const r=await get(B+f);
    const out='F:/DSHtemporary/促融共竞复刻/游戏/assets/maps/official/sp_'+f.split('/').pop();
    if(r.code===200){ fs.writeFileSync(out, r.buf); console.log('OK', f, r.buf.length); } else console.log('FAIL', f, r.code);
  }
})();
