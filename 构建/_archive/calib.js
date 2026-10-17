
const fs=require('fs');
const B='https://ghproxy.net/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/obt/main/';
const ids=['00-01','01-07','02-08','03-04','04-04','05-03','06-05','07-04','08-05','09-04','10-03'];
(async()=>{
 const out=[];
 for(const id of ids){
  try{ const r=await fetch(B+'level_main_'+id+'.json',{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(45000)});
   if(!r.ok){ console.log('level',id,r.status); await new Promise(s=>setTimeout(s,2500)); continue; }
   const j=JSON.parse(await r.text()); const md=j.mapData;
   out.push({ id, w:md.map[0].length, h:md.map.length, mm:j.options.moveMultiplier, init:j.options.initialCost, life:j.options.maxLifePoint, limit:j.options.characterLimit });
   await new Promise(s=>setTimeout(s,1500));
  }catch(e){ console.log('ERR',id,e.message.slice(0,40)); }
 }
 fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/构建/main_maps.json', JSON.stringify(out,null,1));
 console.log(out.map(o=>'主线 '+o.id+'  '+o.w+'x'+o.h+'  初始'+o.init+' 上限'+o.limit+' 耐久'+o.life).join('\n'));
})();