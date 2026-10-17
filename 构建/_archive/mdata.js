
const fs=require('fs');
(async()=>{
 const r=await fetch('https://ghproxy.net/https://raw.githubusercontent.com/isHarryh/Ark-Models/main/models_data.json',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(180000)});
 if(!r.ok){ console.log('FAIL',r.status); return; }
 const t=await r.text();
 fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/素材工程/spine/models_data.json', t);
 console.log('OK models_data.json '+(t.length/1024|0)+'KB');
 const j=JSON.parse(t);
 console.log('顶层键: '+Object.keys(j).slice(0,10).join(', '));
 const k0=Object.keys(j)[0];
 console.log('样本['+k0+']: '+JSON.stringify(j[k0]).slice(0,400));
})();