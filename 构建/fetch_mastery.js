/* 促融共竞 · 拉取 PRTS 的技能专精角标素材
   来源：prts.wiki 文件「专精 N.png」（96x87 大图）与「专精 N 角标.png」（22x20 角标）
   产物：游戏/assets/ui/mastery/mastery_N.png、mastery_N_small.png
   用法：node 构建/fetch_mastery.js */
const https = require('https');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', '游戏', 'assets', 'ui', 'mastery');
const ITEMS = [
  ['mastery_1.png', 'https://media.prts.wiki/5/57/%E4%B8%93%E7%B2%BE_1.png'],
  ['mastery_2.png', 'https://media.prts.wiki/c/c2/%E4%B8%93%E7%B2%BE_2.png'],
  ['mastery_3.png', 'https://media.prts.wiki/4/48/%E4%B8%93%E7%B2%BE_3.png'],
  ['mastery_1_small.png', 'https://media.prts.wiki/5/51/%E4%B8%93%E7%B2%BE_1_%E8%A7%92%E6%A0%87.png'],
  ['mastery_2_small.png', 'https://media.prts.wiki/6/65/%E4%B8%93%E7%B2%BE_2_%E8%A7%92%E6%A0%87.png'],
  ['mastery_3_small.png', 'https://media.prts.wiki/6/68/%E4%B8%93%E7%B2%BE_3_%E8%A7%92%E6%A0%87.png']
];

function get(url, redirect) {
  return new Promise((res, rej) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://prts.wiki/' } }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && (redirect || 0) < 5) {
        r.resume();
        return get(r.headers.location, (redirect || 0) + 1).then(res, rej);
      }
      if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); }
      const chunks = [];
      r.on('data', c => chunks.push(c));
      r.on('end', () => res(Buffer.concat(chunks)));
    }).on('error', rej);
  });
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, url] of ITEMS) {
    try {
      const buf = await get(url);
      if (buf.length < 300) throw new Error('太小 ' + buf.length);
      fs.writeFileSync(path.join(OUT, name), buf);
      console.log('OK   ' + name + '  ' + buf.length + ' B');
    } catch (e) {
      console.log('FAIL ' + name + '  ' + e.message);
    }
  }
})();
