
const { parseOpWikitext } = require('./oparse.js');
const fs=require('fs');
(async()=>{
  const r = await fetch('https://prts.wiki/index.php?title='+encodeURIComponent('玛恩纳')+'&action=raw',{headers:{'User-Agent':'Mozilla/5.0'}});
  const w = await r.text();
  const o = parseOpWikitext(w,'玛恩纳');
  console.log(JSON.stringify({rarity:o.rarity, class:o.class, e2a:o.stats&&o.stats.e2a, s3:o.skills[2]},null,1));
})();