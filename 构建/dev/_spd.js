
global.window=global;
require('./gd/ranges.js'); require('./gd/enemies.js'); require('./gd/skills.js'); require('./gd/ops.js'); require('./gd/levels.js'); require('./js/engine.js');
const AK=global.AKBattle;
const b=new AK.Battle('act2multi_01',{});
console.log('关卡 moveMultiplier =', b.options.moveMultiplier);
// 选一个敌人跟踪：记录它每秒走过的格数
const samples=[];
const origSpawn=b.spawn.bind(b);
b.spawn=function(s){ const r=origSpawn(s); const e=b.enemies[b.enemies.length-1];
  if(e && !samples.find(x=>x.name===e.name)) samples.push({ name:e.name, spd:e.spd, base:(AK.enemies[s.id]||[{}])[0].spd, rec:[] });
  return r; };
let last=b.enemies.map(e=>e.x+e.y);
for(let i=0;i<60*10;i++){
  b.tick(1/60);
  b.p.A.life=8; b.p.B.life=8; b.p.A.dead=false; b.p.B.dead=false;
  if(i%60===0 && b.enemies.length){
    const e=b.enemies[0]; const s=samples.find(x=>x.name===e.name);
    if(s) s.rec.push(+(e.spd).toFixed(3));
  }
}
samples.slice(0,5).forEach(s=>console.log('  '+s.name+': 文件spd='+s.base+' 实际spd='+s.spd+' (×'+b.options.moveMultiplier+')'));
// 直接测位移速度
const b2=new AK.Battle('act2multi_01',{});
let probe=null;
const o2=b2.spawn.bind(b2);
b2.spawn=function(s){ const r=o2(s); if(!probe && b2.enemies.length){ probe=b2.enemies[b2.enemies.length-1]; } return r; };
for(let i=0;i<60*3;i++){ b2.tick(1/60); b2.p.A.life=8; b2.p.B.life=8; b2.p.A.dead=false; b2.p.B.dead=false; }
if(probe){ const x0=probe.x, y0=probe.y, t0=b2.time; const seg0=probe.seg;
  for(let i=0;i<60*10;i++){ b2.tick(1/60); b2.p.A.life=8; b2.p.B.life=8; b2.p.A.dead=false; b2.p.B.dead=false; if(probe.dead) break; }
  const d=Math.hypot(probe.x-x0, probe.y-y0), dt=b2.time-t0;
  console.log('实测: '+probe.name+' 10秒移动 '+d.toFixed(2)+' 格 → '+(d/dt).toFixed(3)+' 格/秒（公式预期 '+(probe.spd).toFixed(3)+'）');
}
