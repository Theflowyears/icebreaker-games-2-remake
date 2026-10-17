/* 用官方图鉴（excel__enemy_handbook_table.enemyData[id].name）补齐敌人中文名。
   敌人数据库里 196 条 d.name 直接就是 id（例如 enemy_1000_gopro），UI 会显示占位串。 */
const fs=require('fs'), path=require('path');
const GD='F:/DSHtemporary/促融共竞复刻/构建/gd/';
const OUT='F:/DSHtemporary/促融共竞复刻/游戏/data/gd-enemies.js';
const hb=JSON.parse(fs.readFileSync(GD+'excel__enemy_handbook_table.json','utf8'));
const HB=(hb&&hb.enemyData)||{};
const w={}; new Function('window', fs.readFileSync(OUT,'utf8'))(w);
const EN=w.GD_ENEMIES||{};
let fixed=0, still=0, bogus=[];
Object.keys(EN).forEach(id=>{
  const arr=Array.isArray(EN[id])?EN[id]:[EN[id]];
  const nm=(arr[arr.length-1]||{}).name||'';
  if(nm!==id) return;
  const h=HB[id]&&HB[id].name;
  if(h && h!==id){ arr.forEach(lv=>{ lv.name=h; }); fixed++; }
  else { still++; if(bogus.length<10) bogus.push(id); }
});
fs.writeFileSync(OUT, 'window.GD_ENEMIES='+JSON.stringify(EN)+';'+String.fromCharCode(10));
console.log('补齐敌人名 '+fixed+' 条；仍无官方名的 '+still+' 条'+(bogus.length?('（例：'+bogus.join(', ')+'）'):''));
console.log('文件大小 '+(fs.statSync(OUT).size/1048576).toFixed(2)+'MB');
