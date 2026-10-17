const fs=require('fs'),path=require('path');
const OPS='F:/DSHtemporary/促融共竞复刻/游戏/assets/ops';
const CH=JSON.parse(fs.readFileSync('gd/excel__character_table.json','utf8'));
const files=new Set(fs.readdirSync(OPS));
const has={}, miss=[];
Object.keys(CH).forEach(function(id){
  const c=CH[id];
  if(!c || !c.name || c.profession==='TOKEN' || c.profession==='TRAP') return;
  const nm=String(c.name).trim();
  const art=files.has(nm+'_art.png'), icon=files.has(nm+'_icon.png');
  if(art||icon) has[id]=1; else miss.push(nm+'('+id+')');
});
fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/游戏/data/asset-index.js',
  '/* 自动生成：有立绘/头像的干员（用于默认编队过滤） */\nwindow.CR_HAS_ART=' + JSON.stringify(has) + ';\nwindow.CR_NO_ART=' + JSON.stringify(miss) + ';\n','utf8');
console.log('有素材', Object.keys(has).length, '无素材', miss.length, miss.join(','));
