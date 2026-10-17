const fs=require('fs');
const st=JSON.parse(fs.readFileSync('gd/excel__skill_table.json','utf8'));
const m={};
Object.keys(st).forEach(function(k){
  var s=st[k];
  var icon = s.iconId || null;
  if(!icon && s.levels){ for(var i=0;i<s.levels.length;i++){ if(s.levels[i] && s.levels[i].iconId){ icon=s.levels[i].iconId; break; } } }
  if(!icon) icon = k.replace(/\[\d+\]$/, '');   // 通用技能：技能 id 本身就是图标名
  if(icon) m[k] = icon;
  if(m[k]) m[k.replace(/\[\d+\]$/, '')] = m[k];  // 同时登记去括号的键
});
fs.writeFileSync('F:/DSHtemporary/促融共竞复刻/游戏/data/skill-icons.js',
  '/* 自动生成：技能 → 图标名（来自官方 skill_table；通用技能用技能 id 自身） */\nwindow.CR_SKILL_ICON=' + JSON.stringify(m) + ';\n','utf8');
console.log('skill icon map entries:', Object.keys(m).length);
