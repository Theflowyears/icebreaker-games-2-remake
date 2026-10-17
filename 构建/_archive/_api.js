
const https=require('https');
function get(u){return new Promise(r=>{const q=https.get(u,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64)','Accept':'application/json'}},s=>{let d='';s.on('data',c=>d+=c);s.on('end',()=>r({code:s.statusCode,body:d}));});q.on('error',e=>r({code:0,body:String(e.message)}));q.setTimeout(30000,()=>{q.destroy();r({code:0,body:'timeout'});});});}
(async()=>{
  const page = encodeURIComponent('促融共竞/02');
  const u = 'https://prts.wiki/api.php?action=parse&page='+page+'&prop=images&format=json&formatversion=2';
  const r = await get(u);
  console.log('code', r.code, 'len', r.body.length);
  try {
    const j = JSON.parse(r.body);
    const imgs = (j.parse && j.parse.images) || [];
    console.log('图片数', imgs.length);
    imgs.filter(x=>/map|preview|地图/i.test(x)).slice(0,40).forEach(x=>console.log('  ', x));
    console.log('--- 全部前 30 ---');
    imgs.slice(0,30).forEach(x=>console.log('  ', x));
  } catch(e) { console.log(r.body.slice(0,400)); }
})();
