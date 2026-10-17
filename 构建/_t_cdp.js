const {run}=require('F:/DSHtemporary/促融共竞复刻/构建/cdp.js');
(async()=>{
 console.log('t0', Date.now());
 const r = await run('http://127.0.0.1:8899/index.html?screen=battle&project=normal&stage=IG-1&render3d=0','9000','JSON.stringify({ok:1, tiles:(window.__game&&window.__game.R)?window.__game.R._groundTiles:null})');
 console.log('t1', Date.now(), JSON.stringify(r.value).slice(0,200));
 if(r.logs.length) console.log('logs', r.logs.slice(0,5));
 process.exit(0);
})();
