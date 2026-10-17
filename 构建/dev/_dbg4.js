const fs=require('fs');
const j=JSON.parse(fs.readFileSync('F:/DSHtemporary/促融共竞复刻/构建/gd/levels__activities__act2multi__level_act2multi_01.json','utf8'));
// 1) 关卡里 寒霜 的引用
const ref=(j.enemyDbRefs||[]).filter(r=>/frostd/.test(r.id));
console.log('enemyDbRefs 里的寒霜条目: '+ref.length);
ref.forEach(r=>{
  const ov=r.overwrittenData||{};
  const keys=Object.keys(ov).filter(k=>ov[k]&&ov[k].m_defined);
  console.log('  level='+r.level+'  覆盖字段: '+(keys.length?keys.join(','):'无'));
  if(keys.length) keys.forEach(k=>console.log('     '+k+' = '+JSON.stringify(ov[k].m_value)));
});
// 2) 敌人数据库里寒霜的各等级属性
global.window=global;
require('./gd/enemies.js');
const arr=global.GD_ENEMIES['enemy_1042_frostd'];
console.log('');
console.log('敌人数值表的寒霜等级变体: '+(arr?arr.length:0));
if(arr) arr.forEach(v=>console.log('  level='+v.level+' hp='+v.hp+' atk='+v.atk+' def='+v.def+' res='+v.res+' spd='+v.spd));