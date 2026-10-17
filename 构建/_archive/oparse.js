
function stripTpl(s){ let prev; do{prev=s; s=s.replace(/\{\{([^{}|]*)\|?[^{}]*\}\}/g,(m,name)=>{ if(['color','+','*','变动数值lite'].includes(name.trim())) { const parts=m.split('|'); return parts[2]!==undefined?parts[parts.length-1].replace(/\}\}$/,''):''; } return ''; }); }while(s!==prev); return s.replace(/[{}]/g,''); }
function paramsOf(block){ const p={}; const re=/^\s*\|\s*([^=]+?)\s*=\s*([\s\S]*?)(?=\n\s*\||\n\}\}|$)/gm; let m; while(m=re.exec(block)){ p[m[1].trim()]=m[2].trim(); } return p; }
function parseOpWikitext(w, name){
  const o = { name };
  const ci = w.indexOf('{{CharinfoV2'); 
  if(ci>=0){ const end=w.indexOf('\n}}', ci); const blk=w.slice(ci, end>0?end:w.indexOf('}}',ci)+2); const p=paramsOf(blk);
    o.id=p['干员id']; o.rarity=+p['稀有度']||0; o.class=p['职业']; o.branch=p['分支']; o.pos=p['位置']; o.trait=stripTpl(p['特性']||''); o.nation=p['所属国家']; o.coder=p['画师'];
  }
  const ai = w.indexOf('\n{{属性');
  if(ai>=0){ const blk=w.slice(ai, w.indexOf('\n}}', ai)); const p=paramsOf(blk);
    o.cost=(p['部署费用']||'').split('→'); o.block=p['阻挡数']; o.aspd=p['攻击速度'];
    o.stats={ e0:p['精英0_满级_生命上限'], e0a:p['精英0_满级_攻击'], e0d:p['精英0_满级_防御'], e0r:p['精英0_满级_法术抗性'],
      e1:p['精英1_满级_生命上限'], e1a:p['精英1_满级_攻击'], e1d:p['精英1_满级_防御'], e1r:p['精英1_满级_法术抗性'],
      e2:p['精英2_满级_生命上限'], e2a:p['精英2_满级_攻击'], e2d:p['精英2_满级_防御'], e2r:p['精英2_满级_法术抗性'] };
  }
  const ri = w.indexOf('{{干员攻击范围');
  if(ri>=0){ const blk=w.slice(ri, w.indexOf('}}', ri)); const p=paramsOf(blk); o.rangeE2=p['精英2范围']||p['精英1范围']; }
  // skills: sections '''技能N''' followed by {{技能 ... }} or {{技能2 ...}}
  o.skills=[];
  const skRe=/'''技能(\d+)（([^）]*)）'''[\s\S]*?\{\{技能2?[\s\S]*?\n\}\}/g; let sm;
  while((sm=skRe.exec(w))){
    const blk=sm[0].replace(/\n\}\}$/, ''); const p=paramsOf(blk);
    const clean=s=>stripTpl(String(s||'').replace(/<br\/>/g,' '));
    const lv=k=>p[k]||p[k.replace('专精3','7')]||'';
    o.skills.push({ idx:+sm[1], unlock:sm[2], name:p['技能名'], en:p['技能名en'], type:(p['技能类型1']||'')+(p['技能类型2']?'/'+p['技能类型2']:''),
      descM7:clean(p['技能专精3描述']||p['技能7描述']), init:p['技能专精3初始']||p['技能7初始'], cost:p['技能专精3消耗']||p['技能7消耗'], dur:p['技能专精3持续']||p['技能7持续'] });
  }
  // talents
  o.talents=[];
  const tRe=/\{\{天赋列表3[\s\S]*?\n\}\}/g; let tm;
  while((tm=tRe.exec(w))){ const p=paramsOf(tm[0]); if(p['天赋2效果']) o.talents.push({name:p['天赋2'],cond:p['天赋2条件'],eff:stripTpl(p['天赋2效果']).replace(/<br\/>/g,' ')}); else if(p['天赋1效果']) o.talents.push({name:p['天赋1'],cond:p['天赋1条件'],eff:stripTpl(p['天赋1效果']).replace(/<br\/>/g,' ')}); }
  return o;
}
module.exports = { parseOpWikitext };