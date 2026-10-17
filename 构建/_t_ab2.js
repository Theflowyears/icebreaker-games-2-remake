const fs=require('fs');const {run}=require('F:/DSHtemporary/促融共竞复刻/构建/cdp.js');
(async()=>{ console.log('start',Date.now());
 const r=await run('http://127.0.0.1:8899/index.html?screen=battle&project=normal&stage=IG-1&render3d=0&ff=2','9000',fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/g_ab2.js','utf8'));
 console.log('done',Date.now(),JSON.stringify(r.value));
 if(r.logs.length)console.log('LOGS',r.logs.slice(0,8).join(' | ').slice(0,600));
 process.exit(0); })();