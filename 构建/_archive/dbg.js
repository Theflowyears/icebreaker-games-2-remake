
const { parseOpWikitext } = require('./oparse.js');
(async()=>{
  const r = await fetch('https://prts.wiki/index.php?title='+encodeURIComponent('玛恩纳')+'&action=raw',{headers:{'User-Agent':'Mozilla/5.0'}});
  const w = await r.text();
  const i = w.indexOf('{{CharinfoV2');
  const end = w.indexOf('\n}}', i);
  console.log('ci=',i,'end=',end, 'blkHead=', JSON.stringify(w.slice(i, i+80)));
  // replicate paramsOf
  const blk = w.slice(i, end>0?end:w.indexOf('}}',i)+2);
  const re=/^\s*\|\s*([^=]+?)\s*=\s*([\s\S]*?)(?=\n\s*\||\n\}\}|$)/gm; let m; const p={};
  while(m=re.exec(blk)){ p[m[1].trim()]=m[2].trim(); }
  console.log('keys:', Object.keys(p).slice(0,14));
  console.log('稀有度 raw:', JSON.stringify(p['稀有度']), '职业:', JSON.stringify(p['职业']));
})();